import { useEffect, useMemo, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import { getStream } from '../features/audioRecorder.js';
import { encodeWav } from '../features/audiobookExport.js';
import { addAudioClip } from '../state/storage.js';
import { subDir, subDirLabel, pickRoot } from '../features/tachyFolder.js';
import {
  rmsOf, adaptiveThreshold, cleanTake, expectedMs, shouldAdvance, sessionQueue,
} from '../features/readThrough.js';
import { takeQuality, sessionConsistency, buildNarrationLog } from '../features/narrationQuality.js';
import { shareSpeechLog } from '../features/sharedSpeech.js';
import { scoreSamples } from '../features/voice/voiceScore.js';
import { scoreReading } from '../features/speakAlign.js';
import { useApp } from '../state/AppContext.jsx';
import ChunkContext, { ContextPicker, ReadableText, useContextSize } from './ChunkContext.jsx';
import { setKeepAwake } from '../features/wakeLock.js';
import { t, fmtNum } from '../i18n.js';

// Read the whole book aloud in ONE sitting: a single mic session, chunk text on screen, and the
// app does the bookkeeping — trims each take to the speech, shortens mid-take dead air, saves the
// clip against the chunk, and moves to the next one. Pausing at the end of a chunk advances by
// itself (auto-advance); Space always works; breaks discard their audio entirely.
//
// Capture is a ScriptProcessorNode pulling raw PCM. ponytail: deprecated but universal and one
// line to set up — an AudioWorklet needs a separate module file; switch if glitches are ever heard.
const AC = () => new (window.AudioContext || window.webkitAudioContext)();
const BLOCK = 4096;
const MAX_TAKE_MIN = 15; // runaway guard: a forgotten mic shouldn't eat RAM forever

function micErr(e) {
  const n = e?.name || '';
  if (n === 'NotAllowedError' || n === 'SecurityError') return t('Microphone blocked — allow mic access for this site, then Start again.');
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return t('No microphone found.');
  if (n === 'NotReadableError') return t('The microphone is busy in another app. Close it and try again.');
  return t('Could not open the microphone: {error}', { error: e?.message || e });
}

// Coaching tips and the session label come from narrationQuality.js in English (they also go into the
// cross-app narration log), so they are translated here, where they are shown.
// i18n-keys: Clipping — back off the mic or lower the input gain. | Very quiet — move closer to the mic or speak up. | A little quiet. | Running hot — a touch more distance. | Volume swings a lot — keep a steady distance and delivery. | Slightly uneven volume. | Very steady | Steady | Uneven
const WPM_TIPS = [
  [/^Rushed \((\d+) wpm\) — audiobooks sit near 150\.$/, (wpm) => t('Rushed ({wpm} wpm) — audiobooks sit near 150.', { wpm })],
  [/^Brisk \((\d+) wpm\)\.$/, (wpm) => t('Brisk ({wpm} wpm).', { wpm })],
  [/^Slow \((\d+) wpm\) — pick up the pace a little\.$/, (wpm) => t('Slow ({wpm} wpm) — pick up the pace a little.', { wpm })],
];
function tipText(tip) {
  for (const [re, f] of WPM_TIPS) { const m = re.exec(tip); if (m) return f(m[1]); }
  return t(tip);
}

export default function ReadThroughWizard({ checksum, docName = '', chunks, isCovered, onClose, onDone, onTake, readMark }) {
  const voiceProfile = useApp().state.global.voiceProfile || 'neutral';
  const [ctxN, setCtxN] = useContextSize();
  const [phase, setPhase] = useState('setup'); // setup | requesting | reading | done
  const [err, setErr] = useState('');
  const [onlyUncovered, setOnlyUncovered] = useState(true);
  const [advanceMode, setAdvanceMode] = useState('relaxed'); // off | relaxed | eager
  const [qi, setQi] = useState(0);
  const [queue, setQueue] = useState([]);
  const [saved, setSaved] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [onBreak, setOnBreak] = useState(false);
  const [speaking, setSpeaking] = useState(false); // low-rate UI mirror of the live VAD
  const [liveLevel, setLiveLevel] = useState('');  // 'quiet' | 'good' | 'hot' while speaking
  const [lastQ, setLastQ] = useState(null);        // last committed take's quality readout
  const [consistency, setConsistency] = useState(null); // session-wide steadiness so far
  const [logDir, setLogDir] = useState(null);      // FileSystemDirectoryHandle for the training log
  const [logNote, setLogNote] = useState('');
  const [stt, setStt] = useState({ final: '', interim: '' }); // live speech-to-text of this take
  const [cleaned, setCleaned] = useState(0);       // dead air removed from the LAST take (ms)

  const ctxRef = useRef(null), srcRef = useRef(null), procRef = useRef(null);
  const meterRef = useRef(null);
  const takeRef = useRef([]);           // Float32Array blocks of the CURRENT take
  const rmsHistRef = useRef([]);        // recent block RMS values → adaptive threshold
  const lastSpeechAtRef = useRef(0);    // ms timestamp of the last block over threshold
  const speechMsRef = useRef(0);        // accumulated speech in this take
  const committingRef = useRef(false);
  const recogRef = useRef(null);        // webkitSpeechRecognition while the session runs
  const sttFullRef = useRef('');        // everything heard for the current take (commit scores it)
  const deadAirRef = useRef(0);         // session total of removed dead air (ms)
  const takesRef = useRef([]);          // quality of every committed take → session log + consistency
  const sessionStartRef = useRef(0);
  const logNameRef = useRef('');
  const liveRef = useRef({});           // advanceMode/onBreak/queue/qi mirrored for the audio callback
  liveRef.current = { advanceMode, onBreak, queue, qi };

  // The Tachyread folder's speech/ subfolder (or a previously linked log folder) is used automatically.
  const [logName, setLogName] = useState('');
  const loadLogDir = () => { subDir('speech').then((h) => h && setLogDir(h)).catch(() => {}); subDirLabel('speech').then(setLogName).catch(() => {}); };
  useEffect(loadLogDir, []);

  const uncoveredCount = useMemo(() => sessionQueue(chunks, isCovered, true).length, [chunks, isCovered]);
  const chunk = queue.length && qi < queue.length ? chunks[queue[qi]] : null;
  // Live: which of this chunk's words you've said so far (green), any you skipped past (flagged).
  const liveRead = useMemo(() => (chunk && stt.full ? scoreReading(chunk.text, stt.full) : null), [chunk, stt.full]);

  // Live speech-to-text: shows WHAT the recognizer heard, so a misread line is obvious before the
  // take commits. Display-only — assignment stays sequential; recognition never drives the cursor.
  // Chrome restarts recognition every minute or so; the onend handler just starts it again.
  const STT = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  function startStt() {
    if (!STT || recogRef.current) return;
    try {
      const r = new STT();
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        if (liveRef.current.onBreak) return; // break audio is discarded — its words are too
        let fin = '', interim = '';
        for (let i = 0; i < e.results.length; i++) {
          const txt = e.results[i][0].transcript;
          if (e.results[i].isFinal) fin += txt + ' ';
          else interim += txt;
        }
        // `full` = everything heard for this take (cleared on commit) → live progress + scoring.
        setStt({ final: fin.trim().split(/\s+/).slice(-24).join(' '), interim: interim.trim(), full: `${fin} ${interim}`.trim() });
        sttFullRef.current = `${fin} ${interim}`.trim();
      };
      r.onend = () => { if (recogRef.current === r) { try { r.start(); } catch { /* tab closing */ } } };
      r.onerror = () => { /* no-speech / network hiccups — onend restarts it */ };
      r.start();
      recogRef.current = r;
    } catch { /* recognition unavailable — the strip just doesn't render */ }
  }
  function stopStt() {
    const r = recogRef.current;
    recogRef.current = null; // clear FIRST so onend doesn't resurrect it
    try { r?.stop(); } catch { /* already stopped */ }
  }
  function clearStt() { sttFullRef.current = ''; setStt({ final: '', interim: '', full: '' }); try { recogRef.current?.abort(); } catch { /* restarts via onend */ } }

  function resetTake() {
    takeRef.current = [];
    speechMsRef.current = 0;
    lastSpeechAtRef.current = Date.now(); // a fresh take starts its silence clock now
  }

  async function start() {
    setErr('');
    const q = sessionQueue(chunks, isCovered, onlyUncovered);
    if (!q.length) { setErr(t('Nothing to read — every passage already has audio.')); return; }
    setPhase('requesting');
    let stream;
    try { stream = await getStream(); } catch (e) { setPhase('setup'); setErr(micErr(e)); return; }
    const ctx = AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(BLOCK, 1, 1);
    proc.onaudioprocess = (e) => onBlock(e.inputBuffer.getChannelData(0), ctx.sampleRate);
    src.connect(proc);
    proc.connect(ctx.destination); // required for the processor to run; it outputs silence
    ctxRef.current = ctx; srcRef.current = src; procRef.current = proc;
    setQueue(q); setQi(0); setSaved(0); setSkipped(0); setOnBreak(false);
    takesRef.current = [];
    deadAirRef.current = 0;
    setCleaned(0);
    startStt();
    sessionStartRef.current = Date.now();
    logNameRef.current = `tachyread-narration-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    setLastQ(null); setConsistency(null);
    // Re-ask for folder permission inside this user gesture; a denied folder just disables logging.
    if (logDir?.requestPermission) {
      try { if ((await logDir.requestPermission({ mode: 'readwrite' })) !== 'granted') setLogDir(null); } catch { setLogDir(null); }
    }
    resetTake();
    setKeepAwake(true); // a narration session is minutes of talking without touching the screen
    setPhase('reading');
  }

  async function pickLogDir() {
    try {
      await pickRoot();
      setLogDir(await subDir('speech', { ask: true }));
      setLogName(await subDirLabel('speech'));
      setLogNote('');
    } catch { /* cancelled */ }
  }

  // Rewrite the whole session log after every take (atomic via createWritable) — a crash mid-session
  // still leaves every finished take on disk for SpeechImprover to pick up.
  async function writeLog(dir) {
    if (!dir) return;
    try {
      const log = buildNarrationLog({ docName, startedAt: sessionStartRef.current, takes: takesRef.current });
      const fh = await dir.getFileHandle(logNameRef.current, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(log, null, 1));
      await w.close();
      setLogNote('');
    } catch (e) {
      setLogNote(t('Log write failed: {error}', { error: e?.message || e }));
    }
  }

  function onBlock(data, sampleRate) {
    const live = liveRef.current;
    const rms = rmsOf(data);
    if (meterRef.current) meterRef.current.style.width = `${Math.min(100, rms * 220)}%`;
    rmsHistRef.current.push(rms);
    if (rmsHistRef.current.length > 400) rmsHistRef.current.shift();
    if (live.onBreak || committingRef.current) return; // break audio is nobody's business — dropped
    const blockMs = (data.length / sampleRate) * 1000;
    // A take longer than the guard means the mic was left running — go on break, keep what we have.
    if (takeRef.current.length * BLOCK > sampleRate * 60 * MAX_TAKE_MIN) { setOnBreak(true); return; }
    takeRef.current.push(new Float32Array(data)); // copy — the engine reuses the buffer
    const th = adaptiveThreshold(rmsHistRef.current);
    if (rms >= th) { lastSpeechAtRef.current = Date.now(); speechMsRef.current += blockMs; }
    const ch = live.queue.length ? chunksAt(live) : null;
    if (ch && shouldAdvance({
      silenceMs: Date.now() - lastSpeechAtRef.current,
      speechMs: speechMsRef.current,
      expectedMs: expectedMs(wordCountOf(ch)),
      mode: live.advanceMode,
    })) commit();
  }
  const chunksAt = (live) => (live.qi < live.queue.length ? chunks[live.queue[live.qi]] : null);
  const wordCountOf = (c) => (c.endWordIndex >= 0 && c.startWordIndex >= 0 ? c.endWordIndex - c.startWordIndex + 1 : (c.text || '').split(/\s+/).length);

  // Save the current take against the current chunk, then advance. Serialised: an auto-advance
  // firing during a manual Space (or vice versa) must not double-save.
  async function commit() {
    if (committingRef.current) return;
    const live = liveRef.current;
    const ch = chunksAt(live);
    if (!ch) return;
    committingRef.current = true;
    const blocks = takeRef.current;
    resetTake(); // capture continues into the next take while we encode/save this one
    try {
      const total = blocks.reduce((a, b) => a + b.length, 0);
      const samples = new Float32Array(total);
      let o = 0;
      for (const b of blocks) { samples.set(b, o); o += b.length; }
      const sr = ctxRef.current?.sampleRate || 48000;
      const th = adaptiveThreshold(rmsHistRef.current);
      const clean = cleanTake(samples, sr, { threshold: th, maxPauseMs: 700 });
      if (clean) {
        const durationMs = Math.round((clean.length / sr) * 1000);
        // Dead air actually removed (edges trimmed + long pauses compressed) — shown, not silent.
        const removedMs = Math.max(0, Math.round((samples.length / sr) * 1000) - durationMs);
        deadAirRef.current += removedMs;
        setCleaned(removedMs);
        const q0 = takeQuality(clean, sr, { threshold: th, words: wordCountOf(ch) });
        // + SpeechImprover-style voice scores (depth, clarity, expressiveness…) on the same samples.
        // + accuracy (said words that were the text) / completeness (text words said) from the
        // recogniser's transcript of this take — absent when speech recognition isn't available.
        const rd = scoreReading(ch.text, sttFullRef.current);
        const q = q0 && { ...q0, voice: scoreSamples(clean, sr, { words: wordCountOf(ch), profile: voiceProfile }), ...(rd ? { accuracy: rd.accuracy, completeness: rd.completeness } : {}) };
        const blob = new Blob([encodeWav(clean, sr)], { type: 'audio/wav' });
        // tips are live coaching, not archive material — the stored clip keeps only the numbers
        await addAudioClip(checksum, ch.startLine, blob, {
          source: 'mic', durationMs, spanEndLine: ch.endLine,
          quality: q ? { ...q, tips: undefined } : null,
        });
        if (q) {
          takesRef.current.push(q);
          setLastQ(q);
          setConsistency(sessionConsistency(takesRef.current));
          writeLog(logDir); // fire-and-forget; failures surface in logNote
        }
        setSaved((n) => n + 1);
        onTake?.({ chunk: ch, wpm: q?.wpm });
        clearStt();
        advance();
      }
      // No speech in the take → stay on this chunk; an accidental Space saves nothing.
    } catch (e) {
      setErr(t('Saving failed: {error}', { error: e?.message || e }));
    } finally {
      committingRef.current = false;
    }
  }

  function advance() {
    setQi((i) => {
      const n = i + 1;
      // Not setState-in-updater: the finish is deferred out of React's reducer pass.
      if (n >= liveRef.current.queue.length) queueMicrotask(() => finish());
      return n;
    });
  }
  function redo() { resetTake(); clearStt(); }
  function skip() { resetTake(); clearStt(); setSkipped((n) => n + 1); advance(); }
  function toggleBreak() {
    setOnBreak((b) => {
      if (b) { lastSpeechAtRef.current = Date.now(); startStt(); } // resuming — break ≠ "done"
      else stopStt(); // break audio is discarded; don't transcribe it either
      return !b;
    });
  }
  function finish() {
    teardownAudio();
    // the whole session, once, into the reader's cloud for SpeechImprover (shared-speech.json)
    if (takesRef.current.some(Boolean)) shareSpeechLog(logNameRef.current, buildNarrationLog({ docName, startedAt: sessionStartRef.current, takes: takesRef.current }));
    setPhase('done');
  }

  function teardownAudio() {
    setKeepAwake(false);
    stopStt();
    try { procRef.current?.disconnect(); } catch { /* already gone */ }
    try { srcRef.current?.disconnect(); } catch { /* already gone */ }
    try { ctxRef.current?.close(); } catch { /* already gone */ }
    procRef.current = null; srcRef.current = null; ctxRef.current = null;
  }
  useEffect(() => () => teardownAudio(), []);

  // Low-rate mirror of the live VAD for the state chips (no per-block renders). Level coaching is
  // instant feedback: the last ~1s of speech blocks decide quiet / good / hot.
  useEffect(() => {
    if (phase !== 'reading') return undefined;
    const id = setInterval(() => {
      setSpeaking(Date.now() - lastSpeechAtRef.current < 800);
      const tail = rmsHistRef.current.slice(-12);
      const talk = tail.filter((v) => v >= adaptiveThreshold(rmsHistRef.current));
      if (!talk.length) { setLiveLevel(''); return; }
      const m = Math.max(...talk);
      setLiveLevel(m > 0.35 ? 'hot' : m < 0.03 ? 'quiet' : 'good');
    }, 300);
    return () => clearInterval(id);
  }, [phase]);

  // Session keys — capture phase so the reader's Space never reaches the app's play/pause.
  useEffect(() => {
    if (phase !== 'reading') return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key === ' ' ? 'space' : e.key.toLowerCase();
      const map = { space: () => commit(), enter: () => commit(), r: redo, s: skip, b: toggleBreak };
      if (!map[k]) return;
      e.preventDefault();
      e.stopPropagation();
      map[k]();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const done = () => { onDone?.({ saved, skipped }); onClose(); };

  return (
    <Dialog
      title={t('Read the book aloud')}
      onClose={() => { teardownAudio(); (phase === 'done' ? done : onClose)(); }}
      width={760}
      buttons={phase === 'reading'
        ? <button onClick={() => finish()}>■ {t('Finish session')}</button>
        : <button onClick={phase === 'done' ? done : onClose}>{t('Close')}</button>}
    >
      {phase === 'setup' && (
        <>
          <p className="settings-note">
            {t('One continuous recording session: the passage to read is shown big, you read it, pause, and it advances by itself — each take is trimmed to your speech, long mid-take gaps are shortened, and the clip is filed against its passage. Space also advances, R redoes a fumbled passage, S skips it, B takes a break (break audio is discarded).')}
          </p>
          <label className="inline-check">
            <input type="checkbox" checked={onlyUncovered} onChange={(e) => setOnlyUncovered(e.target.checked)} />
            <span>{t('Only passages without audio yet ({n} of {total})', { n: uncoveredCount, total: chunks.length })}</span>
          </label>
          <div className="field-row">
            <label>{t('Advance when I pause')}</label>
            <select value={advanceMode} onChange={(e) => setAdvanceMode(e.target.value)}>
              <option value="relaxed">{t('After a clear pause (~1.6s)')}</option>
              <option value="eager">{t('Quickly (~0.9s) — for steady readers')}</option>
              <option value="off">{t('Never — I’ll press Space')}</option>
            </select>
          </div>
          <div className="field-row">
            <label>{t('Speech training log')}</label>
            {logDir
              ? <span>📁 {t('Logging quality to {folder} — SpeechImprover can watch this folder (change it under Data → Cloud sync).', { folder: logName || logDir.name })}</span>
              : typeof window.showDirectoryPicker === 'function'
                ? <button onClick={pickLogDir} title={t("Each session writes a small JSON quality log to the Tachyread folder's speech/ subfolder; point SpeechImprover at it and narrations count as speech training")}>📁 {t('Choose the Tachyread folder…')}</button>
                : <span className="settings-note" style={{ margin: 0 }}>{t('Folder logging needs a Chromium browser.')}</span>}
          </div>
          {err && <p className="settings-note" style={{ color: 'var(--ox-bright, #b0413e)' }}>{err}</p>}
          <button className="toggle-on" onClick={start} disabled={phase === 'requesting'}>🎙 {t('Start reading')}</button>
        </>
      )}

      {phase === 'reading' && chunk && (
        <>
          <div className="rtw-head">
            <span>{t('Passage {n} / {total}', { n: qi + 1, total: queue.length })}</span>
            <span className={`rtw-chip${onBreak ? ' break' : speaking ? ' talk' : ''}`}>
              {onBreak ? `⏸ ${t('On a break — audio discarded')}` : speaking ? `🗣 ${t('Recording you')}` : `🎙 ${t('Listening…')}`}
            </span>
            {speaking && !onBreak && liveLevel && (
              <span className={`rtw-chip lvl-${liveLevel}`}>
                {liveLevel === 'hot' ? `🔥 ${t('Too loud')}` : liveLevel === 'quiet' ? `🤫 ${t('Too quiet')}` : `✅ ${t('Good level')}`}
              </span>
            )}
            <span className="settings-note" style={{ margin: 0 }}>{t('{saved} saved · {skipped} skipped', { saved, skipped })}</span>
            {readMark?.(chunk) && <span className="ab-readmark" title={t("You've read this passage as text before")}>📖 {t('read before')}</span>}
            <ContextPicker n={ctxN} onChange={setCtxN} />
          </div>
          <div className="rcw-meter"><div className="rcw-meter-fill" ref={meterRef} /></div>
          {/* The chunk being read, with its neighbours IN BOOK ORDER (full text unless “peek”). */}
          <ChunkContext chunks={chunks} chunk={chunk} n={ctxN} className="rtw-ctx" currentClass="rtw-text" dim={onBreak}
            current={<ReadableText text={chunk.text} done={liveRead?.done} upTo={liveRead?.upTo || 0} />} />
          {liveRead && (
            <div className="rtw-progress" title={t('From the speech recogniser: words of this passage said so far')}>
              <div className="imp-bar"><div className="imp-fill" style={{ width: `${liveRead.completeness}%` }} /></div>
              <span>{t('{said}% said · {accuracy}% accurate', { said: liveRead.completeness, accuracy: liveRead.accuracy })}</span>
            </div>
          )}
          {STT && !onBreak && (
            <div className="rtw-stt" title={t('What the speech recognizer is hearing — a misread line shows up here before you commit the take')}>
              <span className="rtw-stt-tag">🎧 {t('heard')}</span>
              {(stt.final || stt.interim)
                ? <>{stt.final} <i>{stt.interim}</i></>
                : <span className="rtw-stt-idle">{t('…waiting for speech')}</span>}
            </div>
          )}
          <div className="rtw-controls">
            <button className="toggle-on" onClick={() => commit()} title={t("Save this passage's take and move on (Space)")}>✔ {t('Next passage')}</button>
            <button onClick={redo} title={t("Discard this passage's take and read it again (R)")}>⟲ {t('Redo')}</button>
            <button onClick={skip} title={t('Move on without saving audio for this passage (S)')}>⏭ {t('Skip')}</button>
            <button onClick={toggleBreak} title={t('Pause the session — nothing is kept until you resume (B)')}>{onBreak ? `▶ ${t('Resume')}` : `⏸ ${t('Break')}`}</button>
          </div>
          {lastQ && (
            <div className="rtw-quality">
              <span className={`rtw-score s${lastQ.score >= 85 ? 'good' : lastQ.score >= 65 ? 'ok' : 'bad'}`}>★ {lastQ.score}</span>
              <span>{lastQ.wpm != null
                ? t('{wpm} wpm · {db} dB · steadiness {cv}', { wpm: lastQ.wpm, db: lastQ.rmsDb, cv: lastQ.volumeCv })
                : t('— wpm · {db} dB · steadiness {cv}', { db: lastQ.rmsDb, cv: lastQ.volumeCv })}</span>
              {lastQ.accuracy != null && <span title={t('Accuracy: words you said that were the text · Completeness: text words you said')}>· 🎯 {t('{accuracy}% accurate · ✓ {completeness}% complete', { accuracy: lastQ.accuracy, completeness: lastQ.completeness })}</span>}
              {cleaned >= 500 && <span title={t('Leading/trailing silence trimmed and long mid-take pauses compressed')}>· ✂ {t('{s}s dead air removed', { s: fmtNum(cleaned / 1000, 1, 1) })}</span>}
              {consistency && <span title={t("Pace and level consistency across this session's takes")}>· {t('session {label} ({score})', { label: t(consistency.label), score: consistency.score })}</span>}
              {lastQ.tips.length > 0 && <div className="rtw-tips">{lastQ.tips.map(tipText).join(' ')}</div>}
            </div>
          )}
          {(err || logNote) && <p className="settings-note" style={{ color: 'var(--ox-bright, #b0413e)' }}>{err || logNote}</p>}
        </>
      )}

      {phase === 'done' && (
        <>
          <p><b>{t('Session finished.')}</b> {skipped
            ? t.n('{n} passage recorded, {skipped} skipped.', '{n} passages recorded, {skipped} skipped.', saved, { skipped })
            : t.n('{n} passage recorded.', '{n} passages recorded.', saved)}</p>
          {takesRef.current.length > 0 && (
            <p>
              {t('Average quality')} <b>★ {Math.round(takesRef.current.reduce((a, tk) => a + tk.score, 0) / takesRef.current.length)}</b>
              {consistency && <> · {t('pace & level {label} across the session', { label: t(consistency.label).toLowerCase() })}</>}
              {deadAirRef.current >= 1000 && <> · ✂ {t('{s}s of dead air cleaned automatically', { s: fmtNum(deadAirRef.current / 1000, 1, 1) })}</>}
              {logDir && <> · {t('quality log saved to {folder}', { folder: logDir.name })}</>}
            </p>
          )}
          <p className="settings-note">
            {t('Every take was trimmed to your speech and filed against its passage — recordings outrank generated audio automatically. Play any passage in the manager to check a take; Rec… on a passage re-records just that one.')}
            {logDir && ` ${t('In SpeechImprover, watch the same folder (Settings → Tachyread narration) to count this as speech training.')}`}
          </p>

        </>
      )}
    </Dialog>
  );
}
