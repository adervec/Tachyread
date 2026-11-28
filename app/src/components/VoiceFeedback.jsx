import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createLiveAnalyzer } from '../features/voice/liveMetrics.js';
import { voiceScores, VOICE_ATTRS } from '../features/voice/voiceScore.js';
import { STRICTNESS, strictnessOf, speakParams } from '../features/speakAlign.js';
import { resizeRing, downsample } from '../features/voice/ringBuffer.js';
import { encodeWav } from '../features/audiobookExport.js';
import VideoReplay from './VideoReplay.jsx';
import { createKeeper } from '../features/voiceKeep.js';
import { audiobookChunks } from '../document/readerDocument.js';
import { takeQuality } from '../features/narrationQuality.js';
import { scoreSamples } from '../features/voice/voiceScore.js';
import { addAudioClip } from '../state/storage.js';
import { t, fmtNum } from '../i18n.js';

// The reading-aloud card: what the speech recogniser is hearing right now, what it expects next and
// how far it last moved the text (so a stall is visible, not a mystery), plus optional live
// voice-quality scores (SpeechImprover's acoustic attributes averaged over the session, with a
// trend). Draggable by its grip (position remembered per device), collapsible, and ✕ turns reading
// aloud off. The session's average scores go into the speech log (features/speechLog.js). The last
// replay minutes (slider, 0 = off) of your voice sit in a memory-only ring (oldest overwritten) so you can hear how you
// sound right now — nothing reaches disk unless you press Save. (Whole-book recording is the
// Audiobook Manager's self-narration, not this.)
const TICK_MS = 110;
const PUBLISH_EVERY = 5; // ticks → scores refresh ~every 0.5 s
const TREND_CAP = 120;   // ~1 min of trend
const POS_KEY = 'tachyread-vf-pos';
const REPLAY_RATE = 16000;
// ponytail: module-level so ✕ (which closes the card) doesn't throw away what you just read; reload clears it.
let ring = null;
// i18n-keys: you moved by hand | too few words matched | too short | too long | no speech heard | could not save
const KEEP_WHY = { moved: 'you moved by hand', mismatch: 'too few words matched', short: 'too short', long: 'too long', silence: 'no speech heard', save: 'could not save' };
const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const STATUS = {
  starting: `⏳ ${t('Starting…')}`,
  listening: `🎧 ${t('Listening')}`,
  restarting: `🔁 ${t('Reconnecting…')}`,
};
// Recogniser errors in plain words, with what to do about them.
const ERRORS = {
  'not-allowed': t('Microphone or speech recognition is blocked for this site — allow the mic, then turn Follow my voice off and on.'),
  'service-not-allowed': t('The browser’s speech service is switched off. In Edge, turn on Windows Settings → Privacy → Speech → Online speech recognition; Chrome needs to be online.'),
  network: t('Can’t reach the browser’s online speech service — check the connection (and in Edge, Windows “Online speech recognition”).'),
  'audio-capture': t('No microphone found, or another app is holding it.'),
  'language-not-supported': t('This language isn’t supported by the speech recogniser — change it in Settings → General → Document language.'),
  'bad-grammar': t('The speech recogniser rejected the request.'),
  'no-words': t('It hears you speaking but gets no words back — the browser’s online speech service isn’t answering. Check you’re online; in Edge turn on Windows Settings → Privacy → Speech → Online speech recognition; or try Chrome.'),
};

function useDragPos() {
  const [pos, setPos] = useState(() => { try { return JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch { return null; } });
  const save = (p) => { setPos(p); try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* private mode */ } };
  return [pos, save];
}
const clampPos = (x, y, el) => {
  const w = el?.offsetWidth || 250, h = el?.offsetHeight || 80;
  return { x: Math.max(0, Math.min(window.innerWidth - w, x)), y: Math.max(0, Math.min(window.innerHeight - h, y)) };
};

// Heard words vs the text, side by side: each heard word green when it matched a text word, struck
// through when it matched nothing, grey when it was already behind you; the text from where you
// were, with matched words green, words it let you skip dimmed, and the words still ahead plain.
function Lineup({ info, docWords, wordIndex }) {
  const tr = info.trace;
  const matched = new Set((tr?.pairs || []).map((p) => p.i).filter((i) => i != null));
  const from = tr ? tr.from : wordIndex;
  const upTo = Math.max(wordIndex, tr?.to ?? 0) + 10;
  const text = [];
  for (let i = from; i < Math.min(docWords.length, upTo); i++) {
    const cls = matched.has(i) ? 'ok' : i < wordIndex ? 'skip' : i === wordIndex ? 'here' : 'ahead';
    text.push(<span key={i} className={`vf-w ${cls}`}>{docWords[i]}</span>, ' ');
  }
  return (
    <div className="vf-lineup">
      <div className="vf-row">
        <span className="vf-k">{t('Heard')}</span>
        <span className="vf-heard" title={t('What the speech recogniser hears')}>
          {tr?.pairs
            ? tr.pairs.map((p, k) => <span key={k} className={`vf-w ${p.stale ? 'stale' : p.i != null ? 'ok' : 'miss'}`}>{p.w} </span>)
            : info.heard ? (info.final ? info.heard : <i>{info.heard}</i>) : <span className="vf-dim">{t('…nothing yet — read the highlighted text aloud')}</span>}
          {tr?.pairs && !info.final && info.heard && <i className="vf-dim"> {t('(listening…)')}</i>}
        </span>
      </div>
      <div className="vf-row">
        <span className="vf-k">{t('Text')}</span>
        <span className="vf-text" title={t('Green: matched · dim: skipped over · underlined: where you are now')}>{text}</span>
      </div>
    </div>
  );
}

export default function VoiceFeedback({ info = {}, docWords = [], wordIndex = 0, speakCfg = {}, onTune, onStop, showScores = true, wordsRef, sessionRef, profile = 'neutral', replayMins = 3, onReplayMins, replayVideo = false, onReplayVideo, feedShown = false, speakFace = false, onSpeakFace, doc = null }) {
  const strict = strictnessOf(speakParams(speakCfg));
  const [v, setV] = useState(null);
  const [trend, setTrend] = useState([]);
  const [micErr, setMicErr] = useState('');
  const [open, setOpen] = useState(true);
  const [pos, setPos] = useDragPos();
  const cardRef = useRef(null);
  const drag = useRef(null);
  const voicedSince = useRef(0); // when our own mic analysis first heard a voice
  const [kept, setKept] = useState(() => Math.floor(ring?.seconds() || 0));
  const [clip, setClip] = useState(null); // object URL of the replay WAV
  const replaying = useRef(false); // don't record our own playback back into the ring
  const replayRef = useRef(replayMins); // read by the audio tap without restarting the mic
  // Keep as audiobook: each passage read straight through becomes that passage's clip (voiceKeep.js).
  const keepOn = !!speakCfg.keep && !!doc?.contentChecksum;
  const chunks = useMemo(() => (keepOn ? audiobookChunks(doc) : null), [keepOn, doc]);
  const [keepStat, setKeepStat] = useState({ kept: 0, skipped: 0, why: '' });
  const keeper = useRef(null);
  const keepCtx = useRef(null); // what the audio tap needs to start a keeper, read without restarting the mic
  const wiRef = useRef(wordIndex);
  useEffect(() => { wiRef.current = wordIndex; });
  useEffect(() => {
    keeper.current = null;
    if (!chunks) { keepCtx.current = null; return; }
    const checksum = doc.contentChecksum;
    keepCtx.current = {
      chunks,
      onTake: async ({ chunk, samples, rate, threshold, verdict }) => {
        if (!verdict.keep) { setKeepStat((s) => ({ ...s, skipped: s.skipped + 1, why: verdict.why })); return; }
        try {
          const words = chunk.endWordIndex - chunk.startWordIndex + 1;
          const q0 = takeQuality(samples, rate, { threshold, words });
          const q = q0 ? { ...q0, voice: scoreSamples(samples, rate, { words, profile }), tips: undefined } : null;
          await addAudioClip(checksum, chunk.startLine, new Blob([encodeWav(samples, rate)], { type: 'audio/wav' }),
            { source: 'mic', durationMs: Math.round((samples.length / rate) * 1000), spanEndLine: chunk.endLine, quality: q });
          setKeepStat((s) => ({ ...s, kept: s.kept + 1 }));
        } catch { setKeepStat((s) => ({ ...s, skipped: s.skipped + 1, why: 'save' })); }
      },
    };
  }, [chunks, doc, profile]);
  // Words the follow-along matched, then where the place is now (by voice, or moved by hand).
  useEffect(() => { keeper.current?.matchedWords((info.trace?.pairs || []).filter((p) => p.i != null).map((p) => p.i)); }, [info.trace]);
  useEffect(() => { keeper.current?.word(wordIndex, info.trace?.to === wordIndex); }, [wordIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stopped reading (3 s without the place moving, or the card closing): settle the open passage.
  useEffect(() => { const id = setTimeout(() => keeper.current?.settle(), 3000); return () => clearTimeout(id); }, [wordIndex, info.heard]);
  useEffect(() => () => keeper.current?.settle(), []);
  useEffect(() => {
    replayRef.current = replayMins;
    if (!replayMins) { ring = null; setKept(0); } // off = forget what was kept
    else if (ring && ring.seconds() > replayMins * 60) { ring = resizeRing(ring, replayMins * 60, ring.rate); setKept(Math.floor(ring.seconds())); }
  }, [replayMins]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip); }, [clip]);
  const makeClip = () => {
    if (!ring?.seconds()) return;
    setClip(URL.createObjectURL(new Blob([encodeWav(ring.read(), ring.rate)], { type: 'audio/wav' })));
  };

  useEffect(() => {
    let stream, ctx, timer, tap, dead = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (dead) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const la = createLiveAnalyzer(ctx.sampleRate);
        const an = ctx.createAnalyser();
        an.fftSize = la.win;
        const src = ctx.createMediaStreamSource(stream);
        src.connect(an);
        // Rolling replay: ScriptProcessor is deprecated but universal and this is one tiny tap.
        const k = Math.max(1, Math.round(ctx.sampleRate / REPLAY_RATE));
        tap = ctx.createScriptProcessor(4096, 1, 1);
        tap.onaudioprocess = (e) => {
          if (keepCtx.current && !replaying.current) {
            if (!keeper.current) { keeper.current = createKeeper({ rate: ctx.sampleRate, ...keepCtx.current }); keeper.current.word(wiRef.current, false); }
            keeper.current.push(e.inputBuffer.getChannelData(0));
          }
          const secs = replayRef.current * 60;
          if (!secs || replaying.current) return;
          if (!ring || ring.rate !== ctx.sampleRate / k || Math.abs(ring.capacity() - secs) > 0.01) ring = resizeRing(ring, secs, ctx.sampleRate / k);
          ring.push(downsample(e.inputBuffer.getChannelData(0), k));
          setKept(Math.floor(ring.seconds()));
        };
        src.connect(tap); tap.connect(ctx.destination); // outputs silence; connected so it runs
        if (!showScores) return;
        const buf = new Float32Array(la.win);
        let n = 0;
        const t0 = performance.now();
        timer = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          la.pushWindow(buf, ctx.currentTime);
          if (++n % PUBLISH_EVERY) return;
          const snap = la.snapshot();
          if (!snap.voicedSamples) return;
          const speechMins = ((performance.now() - t0) / 60000) * (1 - snap.silenceRatio);
          const wpm = wordsRef?.current && speechMins > 0.05 ? wordsRef.current / speechMins : 0;
          const next = voiceScores({ ...snap, wpm }, profile);
          if (!next) return;
          if (!voicedSince.current) voicedSince.current = performance.now();
          setV(next);
          sessionRef?.current?.voice(next); // session average → the speech log
          setTrend((tr) => [...tr.slice(-(TREND_CAP - 1)), next.overall]);
        }, TICK_MS);
      } catch (e) {
        setMicErr(e?.name === 'NotAllowedError' ? t('Microphone blocked — voice scores and replay are off.') : t('No voice scores / replay: {error}', { error: e?.message || e }));
      }
    })();
    return () => {
      dead = true;
      clearInterval(timer);
      if (tap) tap.onaudioprocess = null;
      stream?.getTracks().forEach((tr) => tr.stop());
      ctx?.close().catch(() => {});
    };
  }, [showScores, wordsRef, sessionRef, profile]);

  // Drag by the grip (pointer), or nudge it with the arrow keys when the grip has focus.
  const onGripDown = (e) => {
    const r = cardRef.current.getBoundingClientRect();
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e) => {
    if (!drag.current) return;
    setPos(clampPos(e.clientX - drag.current.dx, e.clientY - drag.current.dy, cardRef.current));
  };
  const onGripUp = () => { drag.current = null; };
  const onGripKey = (e) => {
    const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (!d) return;
    e.preventDefault();
    const r = cardRef.current.getBoundingClientRect();
    setPos(clampPos(r.left + d[0], r.top + d[1], cardRef.current));
  };

  // Our analysis hears a voice but the recogniser has returned nothing for a while: the speech
  // service is the problem, not the mic — say so (some browsers never even report speechstart).
  // eslint-disable-next-line react-hooks/purity -- re-evaluated on each ~0.5 s score update
  const silentService = !info.heard && !info.error && v && voicedSince.current && performance.now() - voicedSince.current > 12000;
  const errKey = info.error || (silentService ? 'no-words' : '');
  const errText = errKey ? (ERRORS[errKey] || t('Speech recognition error: {code}', { code: errKey })) : '';
  const W = 120, H = 22;
  const path = trend.length > 1
    ? trend.map((y, i) => `${i ? 'L' : 'M'}${((i / (trend.length - 1)) * W).toFixed(1)} ${(H - (y / 100) * H).toFixed(1)}`).join(' ')
    : '';
  // Portalled to <body>: it floats over everything, and the phone layout hides the reading column
  // it would otherwise sit in.
  return createPortal(
    <div ref={cardRef} className={`vf-card${feedShown ? ' below-feed' : ''}`} role="region" aria-label={t('Follow my voice')} style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}>
      <div className="vf-head">
        <button type="button" className="vf-grip" aria-label={t('Move this card (drag, or use the arrow keys)')} title={t('Drag to move')}
          onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp} onKeyDown={onGripKey}>⠿</button>
        <span className="vf-title">🗣 {t('Follow my voice')}{showScores && v ? <> · <b>{v.overall}</b></> : ''}</span>
        {path && open && <svg className="vf-trend" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('Overall voice score trend')}><path d={path} /></svg>}
        <button type="button" className="vf-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={open ? t('Collapse') : t('Expand')}>{open ? '▾' : '▸'}</button>
        <button type="button" className="vf-btn" onClick={onStop} aria-label={t('Stop following my voice')} title={t('Stop following my voice')}>✕</button>
      </div>
      <div className={`vf-status${errKey ? ' err' : ''}`} role="status" aria-live="polite">
        {errText || STATUS[info.status] || STATUS.starting}{info.lang ? <span className="vf-lang"> · {info.lang}</span> : ''}
        {info.move && !errKey && <span className={`vf-move${info.move.startsWith('+') ? ' ok' : ''}`}> · {info.move}</span>}
        {info.fillers > 0 && !errKey && (() => {
          const mins = Math.max(1, (Date.now() - (info.since || Date.now())) / 60000); // eslint-disable-line react-hooks/purity
          return <span className="vf-fillers" title={t("Filler words heard that aren't in the text (um, uh, er, like, you know…) — kept in the speech log")}> · {t.n('{n} filler ({rate}/min)', '{n} fillers ({rate}/min)', info.fillers, { rate: fmtNum(info.fillers / mins, 1, 1) })}</span>;
        })()}
      </div>
      <Lineup info={info} docWords={docWords} wordIndex={wordIndex} />
      {onTune && (
        <label className="vf-strict" title={t('How exactly you must read: forgiving lets misheard and skipped words through; strict needs longer exact runs')}>
          <span>{t('Strictness')}</span>
          <input type="range" min={1} max={STRICTNESS.length - 1} step={1} value={strict ?? 3}
            onChange={(e) => { const { label, ...p } = STRICTNESS[Number(e.target.value)]; onTune(p); }} // eslint-disable-line no-unused-vars
            aria-valuetext={strict ? STRICTNESS[strict].label : t('custom')} />
          <span className="vf-strict-v">{strict ? STRICTNESS[strict].label : t('custom')}</span>
        </label>
      )}
      {onTune && open && (
        <label className="vf-strict" title={t('Words the text moves past flash — brighter the better they were read; skipped ones flash faint red')}>
          <span>{t('Word effect')}</span>
          <select value={speakCfg.wordFx || 'glow'} onChange={(e) => onTune({ wordFx: e.target.value })}>
            <option value="glow">{t('glow')}</option>
            <option value="pop">{t('glow + flash perfect')}</option>
            <option value="off">{t('off')}</option>
          </select>
          <span />
        </label>
      )}
      {open && micErr && <div className="vf-note">{micErr}</div>}
      {open && !micErr && (
        <div className="vf-replay">
          {onReplayMins && (
            <label className="vf-strict vf-replay-len" title={t('How much of your voice to keep for replay — memory only, oldest overwritten. 0 turns it off and forgets what was kept.')}>
              <span>{t('Replay')}</span>
              <input type="range" min={0} max={10} step={0.5} value={replayMins} onChange={(e) => onReplayMins(Number(e.target.value))}
                aria-valuetext={replayMins ? t('{n} minutes', { n: replayMins }) : t('off')} />
              <span className="vf-strict-v">{replayMins ? t('{m} min', { m: replayMins }) : t('off')}</span>
            </label>
          )}
          {!!replayMins && <span title={t.n('Your last {n} minute is kept in memory only, oldest overwritten', 'Your last {n} minutes are kept in memory only, oldest overwritten', replayMins)}>⏺ {t('last {time} kept', { time: fmtSecs(kept) })}</span>}
          <button type="button" className="vf-btn" disabled={!kept} onClick={makeClip} title={t('Hear the last few minutes (recording pauses while it plays)')}>▶ {t('Listen')}</button>
          {clip && <a className="vf-btn" href={clip} download={`reading-aloud-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.wav`} title={t('Save this replay as a WAV file')}>💾 {t('Save')}</a>}
          {clip && <audio className="vf-audio" src={clip} controls autoPlay
            onPlay={() => { replaying.current = true; }} onPause={() => { replaying.current = false; }} onEnded={() => { replaying.current = false; }} />}
          {onReplayVideo && !!replayMins && (
            <label className="vf-vidtoggle" title={t('Also keep the last few minutes of camera video (with sound) to see how you look while reading — memory only, same length as the slider')}>
              <input type="checkbox" checked={replayVideo} onChange={(e) => onReplayVideo(e.target.checked)} /> 📹 {t('Video')}
            </label>
          )}
        </div>
      )}
      {open && onTune && doc?.contentChecksum && (
        <div className="vf-keep">
          <label className="vf-check" title={t('Each passage you read straight through, from its start, is saved as that passage’s audiobook clip in your voice. A passage you skip into, jump out of by hand, or that the follow-along could not match is left alone. Nothing is deleted: a new take goes on top of older ones.')}>
            <input type="checkbox" checked={!!speakCfg.keep} onChange={(e) => { setKeepStat({ kept: 0, skipped: 0, why: '' }); onTune({ keep: e.target.checked }); }} /> 🎙 {t('Keep as audiobook')}
          </label>
          {keepOn && <span className="vf-keep-stat" role="status">
            {t.n('{n} passage kept', '{n} passages kept', keepStat.kept)}
            {keepStat.skipped > 0 && <> · {t('{n} not kept ({why})', { n: keepStat.skipped, why: t(KEEP_WHY[keepStat.why] || keepStat.why) })}</>}
          </span>}
        </div>
      )}
      {/* kept mounted while collapsed so recording carries on */}
      {replayVideo && !!replayMins && <div hidden={!open}><VideoReplay mins={replayMins} hideLive={feedShown} /></div>}
      {open && showScores && (
        <>
          {v && (
            <div className="vf-bars">
              {Object.entries(VOICE_ATTRS).map(([k, [label]]) => (v.scores[k] == null ? null : (
                <div key={k} className="vf-bar" title={t('{label}: {score} / 100', { label, score: v.scores[k] })}>
                  <span className="vf-lbl">{label}</span>
                  <span className="vf-track"><span className="vf-fill" style={{ width: `${v.scores[k]}%` }} /></span>
                  <span className="vf-num">{v.scores[k]}</span>
                </div>
              )))}
            </div>
          )}
          {v?.weakest && <div className="vf-note">{t('Work on {skill}: {tip}', { skill: VOICE_ATTRS[v.weakest][0].toLowerCase(), tip: VOICE_ATTRS[v.weakest][3] })}</div>}

        </>
      )}
      {/* Everything else about following your voice, in one fold (it used to be spread over Tab
          Settings, Audio Settings and Biometric Controls). */}
      {open && onTune && (() => {
        const sp = { ...speakCfg, ...speakParams(speakCfg) };
        const slider = (k, label, min, max, step, fmt, hint) => (
          <label className="vf-strict" title={hint}>
            <span>{label}</span>
            <input type="range" min={min} max={max} step={step} value={sp[k]} onChange={(e) => onTune({ [k]: Number(e.target.value) })} />
            <span className="vf-strict-v">{fmt(sp[k])}</span>
          </label>
        );
        return (
          <details className="vf-more">
            <summary>{t('More settings')}</summary>
            {slider('minRun', t('Words to match before moving'), 1, 5, 1, (x) => t.n('{n} word', '{n} words', x), t('Higher = random sounds and single stray words can’t move the text'))}
            {slider('fuzz', t('How closely words must match'), 0.5, 1, 0.05, (x) => (x >= 1 ? t('exact') : t('{pct}% alike', { pct: Math.round(x * 100) })), t('Lower = accents and mishearings still count'))}
            {slider('skip', t('Words you may skip between matches'), 0, 4, 1, (x) => String(x), t('How many text words can be missed or misheard between two words that were heard'))}
            {slider('window', t('How far ahead you can start reading'), 2, 20, 1, (x) => t.n('{n} word', '{n} words', x), t('Lets you skip ahead a little without it losing track'))}
            {slider('density', t('Evidence needed to move'), 0.2, 0.9, 0.05, (x) => t('{pct}% of words moved', { pct: Math.round(x * 100) }), t('Matched words needed per word the text moves — higher stops one right word carrying it through a sentence'))}
            <label className="vf-check"><input type="checkbox" checked={speakCfg.feedback !== false} onChange={(e) => onTune({ feedback: e.target.checked })} /> {t('Live voice scores (depth, clarity, pace… not recorded)')}</label>
            {onSpeakFace && <label className="vf-check" title={t('Eye contact, head steadiness, expressiveness, articulation (0–100, saved with the session; nothing is recorded)')}><input type="checkbox" checked={speakFace} onChange={(e) => onSpeakFace(e.target.checked)} /> {t('Presenting score — watch my face with the camera too')}</label>}
          </details>
        );
      })()}
    </div>,
    document.body,
  );
}
