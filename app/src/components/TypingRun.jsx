import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playLineSound, playTick, TYPING_SOUNDS } from '../features/clickSound.js';
import { getLineIndex, getParagraphRange } from '../document/readerDocument.js';
import { deviceKind } from '../state/device.js';
import { activeKeyboard } from '../features/keyboards.js';
import { buildPassage, passageWordsFor, TYPING_MODES, TYPING_MODE_BY_ID } from '../engine/typingModes.js';
import { LAYOUTS, emulateKey, keyFor, courseStep, COURSE_ORDER, COURSE_START } from '../engine/keyboardLayouts.js';
import { transformToken, displayCells, isExotic, ghostCharsAt } from '../engine/typingText.js';
import { letterGrade, playGradeSound, GRADE_STATEMENTS } from '../features/gradeChime.js';
import { createReadAloud } from '../features/readAloud.js';
import { rateFromIndex } from '../features/tts.js';
import { fmtTime } from '../features/dateFmt.js';
import { allTypingRuns, getNotes } from '../state/storage.js';
import { applyTheme, THEME_NAMES } from '../state/themes.js';
import { passesMarks } from '../engine/typingPlans.js';
import { encodeChallenge } from '../features/typingChallenge.js';
import { weakSpots, updateMissDeck, dueMissWords, windowWpm, windowSeries, consistencyPct, pbFlags, bestNet, typingStreak, problemWords, buildCum, paceChars, paceWordIndex, runProgress, penaltyRewind } from '../features/typingUpgrades.js';
import { currentSession, sessionStats, bookForecast, typingStart } from '../features/typingSession.js';
import { splitRun, splitsFor } from '../features/typingSplits.js';
import { typingEyeColor } from '../features/avatarMood.js';
import Avatar from './Avatar.jsx';
import { t, fmtNum } from '../i18n.js';

const DEFAULT_SOUNDS = {
  charCorrect: 'off', charWrong: 'off', wordPerfect: 'click', wordCorrected: 'wood', wordError: 'hiss',
  linePerfect: 'off', sentencePerfect: 'off', paragraphPerfect: 'off',
};

// Typing practice as self-contained "runs". A run types the document text forward from the
// reading position WITHOUT moving the reading index mid-run — so the reading panes don't jump
// and you can Discard (return to where you were) or Continue (count what you typed as read).
// Monkeytype-style per-character colouring; the passage scrolls by line, not per word.

function sameChar(a, b, caseSensitive) {
  return caseSensitive ? a === b : a?.toLowerCase() === b?.toLowerCase();
}


// Net-WPM tiers from the Typing Speed Field Guide. The English value is stored with the run;
// it is translated only where it is shown.
// i18n-keys: Exceptional | Advanced | Fast | Proficient | Average | Improving | Beginner
function netTier(net) {
  if (net >= 110) return 'Exceptional';
  if (net >= 90) return 'Advanced';
  if (net >= 70) return 'Fast';
  if (net >= 50) return 'Proficient';
  if (net >= 40) return 'Average';
  if (net >= 30) return 'Improving';
  return 'Beginner';
}

const IDLE_END_MS = 5000;    // auto-end after this much inactivity
const ENDLESS_SECS = 99999;
// Cap how many typed-past-the-end characters render (stats still count them all). Together with
// the container's end-of-line slack (.tr-lines padding-right) this stops the last word of a line
// from reflowing onto the next line while it's being typed.
const OVERTYPE_MAX = 4;

const freshStats = () => ({ start: 0, endAt: 0, chars: 0, correct: 0, errors: 0, words: 0, perfect: 0, corrected: 0, okChars: 0, errorKeys: {}, keys: {} });

// Pending words further ahead than this aren't rendered — they're below the viewport fold anyway,
// and skipping their DOM is what keeps long timed/endless passages (up to 600 words) light.
const PENDING_WINDOW = 160;
// Committed words far above the active line are dropped from the DOM too: every keystroke's
// layout read (line scroll, caret) costs time proportional to the rendered passage, so a long
// run used to slow down word by word (~1.7 → 7.7 ms/key over 1,500 words). Once this many words
// are committed past the first rendered one, rendering restarts at the line above the active one.
const TRIM_AFTER = 300;

const charOkWith = (typedCh, targetCh, caseSensitive, bypassSym) =>
  (bypassSym && isExotic(targetCh)) || sameChar(typedCh, targetCh, caseSensitive);

// Display cells when a word should RENDER differently from the typed target — "as written"
// capitals over a lowercased target, and/or the noSpecial-stripped characters as dim auto-skipped
// ghosts. null = plain rendering (options off, or the alignment invariant failed on an exotic
// token). The REQUIRED typing is identical either way.
function cellsFor(orig, w, { bypassSym, noSpecial, wantCaps, wantGhosts }) {
  if ((!wantCaps && !wantGhosts) || !orig) return null;
  const all = displayCells(orig, { bypassNonQwerty: bypassSym, noSpecial });
  const kept = all.filter((c) => c.t != null);
  if (kept.length !== w.length) return null;
  return wantGhosts ? all : kept;
}

// Committed and pending words only change when a word commits (or a voice/pace marker crosses
// them) — memo() lets every keystroke re-render JUST the active word instead of reconciling
// thousands of per-char spans across the whole passage. This is the typing-lag fix.
const CommittedWord = memo(function CommittedWord({ w, orig, typed, perfect, stains, vc, caseSensitive, bypassSym, noSpecial, wantCaps, wantGhosts }) {
  const cells = cellsFor(orig, w, { bypassSym, noSpecial, wantCaps, wantGhosts });
  const chars = [];
  if (cells) {
    cells.forEach((c, ci) => {
      if (c.t == null) { chars.push(<span key={`g${ci}`} className="trc ghost">{c.ch}</span>); return; }
      const j = c.t;
      const cls = j >= typed.length ? 'trc missed'
        : charOkWith(typed[j], w[j], caseSensitive, bypassSym) ? `trc correct${stains?.includes(j) ? ' stain' : ''}` : 'trc wrong';
      chars.push(<span key={ci} className={cls}>{wantCaps ? c.ch : w[j]}</span>);
    });
    const extra = Math.min(typed.length, w.length + OVERTYPE_MAX);
    for (let j = w.length; j < extra; j++) chars.push(<span key={`x${j}`} className="trc extra">{typed[j]}</span>);
  } else {
    const len = Math.max(w.length, Math.min(typed.length, w.length + OVERTYPE_MAX));
    for (let j = 0; j < len; j++) {
      const cls = j >= w.length ? 'trc extra'
        : j >= typed.length ? 'trc missed'
          : charOkWith(typed[j], w[j], caseSensitive, bypassSym) ? `trc correct${stains?.includes(j) ? ' stain' : ''}` : 'trc wrong';
      chars.push(<span key={j} className={cls}>{j >= w.length ? typed[j] : w[j]}</span>);
    }
  }
  return <span className={`trw ${perfect ? 'done' : 'imperfect'}${vc}`}>{chars} </span>;
});
const PendingWord = memo(function PendingWord({ w, orig, vc, bypassSym, noSpecial, wantCaps, wantGhosts }) {
  const cells = cellsFor(orig, w, { bypassSym, noSpecial, wantCaps, wantGhosts });
  return (
    <span className={`trw pending${vc}`}>
      {cells
        ? cells.map((c, ci) => (c.t == null
          ? <span key={ci} className="trc ghost">{c.ch}</span>
          : <span key={ci}>{wantCaps ? c.ch : w[c.t]}</span>))
        : w}
      {' '}
    </span>
  );
});

const HOT_GUARD_MS = 2000; // how recently you must have typed for shortcuts to be held back

export default function TypingRun({ tab, avatarFace = null, onPatch, onCredit, onExitDiscard, onExitContinue, onSaveRun, sessionRuns, endFanfare = true, plan = null, onPlanNext, onPlanExit, globalCfg = null, onPatchCfg = null, challenge = null }) {
  const { doc, settings } = tab;
  // Typing OPTIONS are APP-LEVEL (global.typingCfg): they persist across tabs and launches. Only
  // `enabled` lives per-tab. Old per-tab options act as fallback defaults beneath the global
  // layer; in plan mode the plan's pushed per-tab step config (mode/runMode/runLimit) wins.
  const cfg = plan || challenge
    ? { ...(globalCfg || {}), ...(settings.typing || {}) }
    : { ...(settings.typing || {}), ...(globalCfg || {}) };
  // ALL option writes go through here → the app-level store when wired, per-tab otherwise.
  const patchCfg = (p) => (onPatchCfg ? onPatchCfg(p) : onPatch?.({ typing: { ...cfg, ...p } }));
  // Typing's own theme (app-wide typing option): its palette is applied to this overlay only, so every
  // typing run looks the same whichever document the text came from. '' = follow the document.
  const runRef = useRef(null);
  useLayoutEffect(() => {
    const el = runRef.current;
    if (!el) return;
    el.removeAttribute('style');
    el.classList.remove('theme-dark', 'theme-light');
    if (!cfg.theme) return;
    const root = getComputedStyle(document.documentElement); // keep the user's chosen fonts
    applyTheme(cfg.theme, root.getPropertyValue('--serif-family').trim(), root.getPropertyValue('--sans-family').trim(), el);
  }, [cfg.theme]);
  // Case behaviour is BINARY and explicit: 'as written' MATCHES case (a lowercase letter no
  // longer satisfies a capital); cfg.caseFold opts into case-agnostic; the lowercase transforms
  // are inherently agnostic (typing caps still counts, per the Aa-shown display mode).
  const caseSensitive = !cfg.lowercase && !cfg.caseFold;
  const oneWord = !!cfg.oneWord; // show one word at a time; it must be typed perfectly to advance
  const raceVoice = !!cfg.raceVoice; // race the TTS voice: it reads the passage; get caught if it passes you
  const stopOnError = !!cfg.stopOnError; // a wrong key is refused (still costs an error) — accuracy discipline
  const confidence = !!cfg.confidence;   // no backspace — errors cost accuracy, not time
  // Whole-word corrections only: plain Backspace is refused, Ctrl+Backspace (Option on a Mac, or
  // the on-screen "⌫ word" key) wipes the word you're on — or, on an empty word, reopens and wipes
  // the previous one — so a mistake means retyping the word, not nibbling a letter.
  const wordBackOnly = !!cfg.wordBackOnly && !confidence;
  const fixErrors = !!cfg.fixErrors;     // middle ground: errors land, backspace works, but space only advances a CORRECT word
  // Read-ahead: how many words past the current one stay visible (null = all); memory hides the
  // current word's letters once you start typing it.
  const readAhead = cfg.readAhead == null ? null : Math.max(0, Math.min(3, Number(cfg.readAhead)));
  const memoryMode = !!cfg.memoryMode;
  // Keyboard aids: on-screen keyboard showing the next key, and layout emulation (Colemak/Dvorak
  // typed on a QWERTY board). Course: how many letters are unlocked and the speed to unlock more.
  const showKeyboard = !!cfg.showKeyboard;
  const layout = LAYOUTS[cfg.layout] ? cfg.layout : 'qwerty';
  const courseLevel = Math.max(COURSE_START, Math.min(COURSE_ORDER.length, Number(cfg.courseLevel) || COURSE_START));
  const courseTarget = Number(cfg.courseTarget) || 35;
  const missDeckRef = useRef(cfg.missDeck); // endRun is memoised — read the deck as it is NOW
  missDeckRef.current = cfg.missDeck;
  // Weak spots serve the missed words that are DUE first, then history's most-missed.
  const withDue = (w) => ({ ...w, words: [...new Set([...dueMissWords(cfg.missDeck, Date.now()), ...w.words])].slice(0, 40) }); // eslint-disable-line react-hooks/purity
  const blind = !!cfg.blind;             // hide per-char verdicts while running; the numbers tell the tale at the end
  const penaltyWords = Math.max(0, Math.min(9, Number(cfg.penaltyWords) || 0)); // setback mode: words erased per mistyped word
  // Display-only variants of the transforms (the REQUIRED typing is identical either way):
  const wantCaps = !!cfg.showCaps;         // under lowercase: show the capitals as written
  // under no-special: show the stripped chars as dim auto-skipped ghosts. Gated on noSpecial so a
  // stale ghostSpecials flag can't ghost standalone symbol tokens (" & ") once punctuation is shown.
  const wantGhosts = !!cfg.noSpecial && !!cfg.ghostSpecials;
  const volume = cfg.soundVolume ?? 0.4;
  const sounds = { ...DEFAULT_SOUNDS, ...(cfg.sounds || {}) };
  const tickClock = !!cfg.tickClock;
  // Play an event cue ('off' / falsy = silent).
  const ping = (id) => { if (id && id !== 'off') playLineSound(id, volume); };
  const setSound = (k, v) => patchCfg({ sounds: { ...sounds, [k]: v } });
  // One labelled sound dropdown for the on-screen panel; changing it previews the sound.
  // One sound as a sidebar tile: icon, event name, and a compact picker whose choice previews
  // itself. (21 sounds is far too many to cycle through with a click, so the tile keeps a select.)
  const soundRow = (icon, label, k) => (
    <div className={`tt-tile tt-sound${sounds[k] && sounds[k] !== 'off' ? ' on' : ''}`} key={k}>
      <span className="tt-ico" aria-hidden="true">{icon}</span>
      <span className="tt-txt">
        <span className="tt-lbl">{label}</span>
        <select
          className="tt-pick" value={sounds[k]} disabled={locked} aria-label={t('{label} sound', { label })}
          onChange={(e) => { setSound(k, e.target.value); if (e.target.value !== 'off') playLineSound(e.target.value, volume); }}
        >
          <option value="off">{t('off')}</option>
          {TYPING_SOUNDS.map((o) => <option key={o.id} value={o.id}>{t(o.label)}</option>)}
        </select>
      </span>
    </div>
  );

  // Where typing starts, captured once when it opened: the reading position (Discard returns
  // there), or where a cut-short sitting got to (settings.typingAt).
  const startIndex = useRef(typingStart(settings.wordIndex, settings.typingAt, doc.words.length));
  const resumed = useRef(startIndex.current !== settings.wordIndex).current;
  // Latest callbacks for endRun, which must keep one identity (the run's timers depend on it).
  const cb = useRef(null);
  cb.current = { onCredit, onPatch, readAt: settings.wordIndex };
  // Source-doc index of the last committed word — for exact forward continuation / "count as read"
  // when bypassed symbol tokens make the passage shorter than the doc span it covers.
  const lastGiRef = useRef(null);
  // Typing game mode: 'passage' (from the book) is the Monkeytype baseline; the rest are
  // Mavis-Beacon-style drills generated independently of the document. `seed` varies drills on
  // reattempt. 'review' only makes sense right after a run mined problem words — never restored.
  const [gameMode, setGameMode] = useState(cfg.mode === 'review' ? 'passage' : (cfg.mode || 'passage'));
  const [seed, setSeed] = useState(() => challenge?.seed ?? 0); // a challenge link pins the drill's seed
  // The last run's problem words, feeding the 🎯 Review-misses drill (Amphetype-style).
  const reviewRef = useRef([]);
  // Persisted run history, loaded once: personal-best detection, the 👻 pace ghost's
  // last-run/PB speeds, and the daily-streak line on the results screen.
  const pastRunsRef = useRef(null);
  const [pastLoaded, setPastLoaded] = useState(0); // bumps once history loads, so the weak-spot drill rebuilds from it
  useEffect(() => { allTypingRuns().then((r) => { pastRunsRef.current = r || []; setPastLoaded((n) => n + 1); }).catch(() => { pastRunsRef.current = []; }); }, []);
  const isDocMode = (TYPING_MODE_BY_ID[gameMode]?.kind || 'doc') === 'doc';
  // Show the book's own line/paragraph breaks instead of a flowing wall — visual only.
  const showBreaks = !!cfg.showBreaks && isDocMode && !oneWord && !cfg.ticker;
  // Ticker display: the passage as ONE horizontal line — the active word holds a fixed point
  // (~35% in) while committed words slide off left and pending words stream in from the right.
  const ticker = !!cfg.ticker && !oneWord;
  // Auto-bypass characters a QWERTY keyboard can't make (default on): normalize typographic look-
  // alikes and drop purely-decorative tokens so the drill never asks you to type a "•" or a "¶".
  const bypassSym = cfg.bypassNonQwerty !== false;
  // Text transforms — the drill shows exactly what you type. `lowercase` and `noSpecial` (no
  // punctuation/symbols) are opt-in; `bypassSym` (non-typeable chars → removed) is folded in here too.
  const lowercase = !!cfg.lowercase;
  const noSpecial = !!cfg.noSpecial;
  // Prepared passage: `prepared` entries are { text, gi } where gi is the source-doc word index (for
  // line/sentence cues and forward continuation), with transformed-away tokens filtered out; `passage`
  // is the text-only array the run/render use. Built in one memo so the two stay in lockstep.
  // Declared above the passage memo because the passage has to be long enough for the run: pulling
  // a fixed 600 words ahead ended a "1000 words" run at whatever survived the transform (~500).
  const [mode, setMode] = useState(cfg.runMode || 'seconds'); // 'seconds' | 'words' | 'endless'
  const [limit, setLimit] = useState(cfg.runLimit || 60);
  const passageMax = passageWordsFor(mode, limit);

  // The Highlights mode types this document's highlighted passages (features/readingAids.js).
  const [hlNotes, setHlNotes] = useState(null);
  useEffect(() => { if (gameMode === 'highlights') getNotes(doc.contentChecksum).then(setHlNotes).catch(() => setHlNotes([])); }, [gameMode, doc.contentChecksum]);

  const { prepared, passage } = useMemo(() => {
    const raw = buildPassage(gameMode, { docWords: doc.words, startIndex: startIndex.current, max: passageMax, seed, reviewWords: reviewRef.current, courseLevel, notes: hlNotes, missed: gameMode === 'trouble' ? (missDeckRef.current || []).map((c) => c.word) : null, weak: gameMode === 'weakspot' ? withDue(weakSpots(pastRunsRef.current || [])) : null });
    const base = isDocMode ? startIndex.current : 0;
    const prep = [];
    let pre = null; // fully-skipped decorative tokens ahead of the next kept word (ghost display)
    for (let i = 0; i < raw.length; i++) {
      const orig = String(raw[i] ?? '');
      const { text, skip } = transformToken(raw[i], { bypassNonQwerty: bypassSym, lowercase, noSpecial });
      if (skip) { (pre ||= []).push(orig); continue; }
      prep.push({ text, gi: base + i, orig, pre });
      pre = null;
    }
    return { prepared: prep, passage: prep.map((p) => p.text) };
  }, [doc, gameMode, seed, bypassSym, lowercase, noSpecial, isDocMode, passageMax, gameMode === 'weakspot' && pastLoaded, gameMode === 'course' && courseLevel, gameMode === 'highlights' && hlNotes]);
  // A typed char matches its target when it's equal (case rule) or the target is exotic (auto-accepted).
  const charOk = (typedCh, targetCh) => (bypassSym && isExotic(targetCh)) || sameChar(typedCh, targetCh, caseSensitive);
  // Exact-match test for fix-errors mode: same length, every char passing the run's own char rule.
  const wordOk = (typed, target) => typed.length === (target || '').length && [...typed].every((c, i) => charOk(c, target[i]));

  // Which passage indices end a line / sentence / paragraph — for the "segment complete, no errors"
  // cues. Only doc-backed modes (the passage runs consecutive document words from startIndex) map to
  // the book's structure; generated drills have no line/sentence/paragraph layout, so this is null.
  // ponytail: assumes the passage is consecutive doc words; off by a boundary at most if a mode reorders.
  const segEnds = useMemo(() => {
    if (!isDocMode) return null;
    const lineOf = (gi) => getLineIndex(doc, gi);
    const paraOf = (gi) => getParagraphRange(doc, lineOf(gi)).startLine;
    const line = [], sent = [], para = [];
    for (let i = 0; i < prepared.length; i++) {
      const gi = prepared[i].gi, gj = prepared[i + 1]?.gi ?? gi + 1, last = i === prepared.length - 1;
      line[i] = last || lineOf(gi) !== lineOf(gj);
      sent[i] = last || doc.wordToSentence?.[gi] !== doc.wordToSentence?.[gj];
      para[i] = last || paraOf(gi) !== paraOf(gj);
    }
    return { line, sent, para };
  }, [doc, isDocMode, prepared]);
  const seg = useRef({ line: true, sent: true, para: true }); // stays true while the current segment is error-free

  const [phase, setPhase] = useState('idle'); // idle | countdown | running | done
  // A run in progress holds background sync and keeps the screen on (house standards 34 and 37).
  useEffect(() => {
    if (phase !== 'running' && phase !== 'countdown') return undefined;
    const cloud = window.appFont?.cloud;
    return cloud?.hold ? cloud.hold('typing run') : undefined;
  }, [phase]);
  const [count, setCount] = useState(null);   // 'Ready' | 'Set' | 'Go!' during the countdown
  const countTimers = useRef([]);
  const [pos, setPos] = useState(0);          // index into passage of the active word
  const [buf, setBuf] = useState('');
  const [results, setResults] = useState([]); // per completed word: { typed, perfect }
  const [, setTick] = useState(0);
  const [trend, setTrend] = useState([]);     // {t, gross, net, acc, burst}
  const trendRef = useRef([]);                // mirror for endRun (avoids a stale closure)
  const snapsRef = useRef([]);                // recent {ts, chars, ok} snapshots → burst + sprint WPM
  const [sprint, setSprint] = useState(0);    // net WPM over the trailing sprintSecs
  const [summary, setSummary] = useState(null);
  const [voicePos, setVoicePos] = useState(-1); // word the racing voice is currently speaking

  const stats = useRef(freshStats());
  const wordErrors = useRef(0);
  const stainRef = useRef(new Set()); // letter positions of the current word that were ever typed wrong
  const intervalsRef = useRef([]);  // inter-key gaps (ms) → the consistency % at run end
  const lastKeyTsRef = useRef(0);
  const wordStartRef = useRef(0);   // when the current word's first char landed → per-word ms
  const resultsRef = useRef([]);    // mirror of `results` incl. per-word ms (endRun reads it)
  const [pacePos, setPacePos] = useState(-1); // word the 👻 pace ghost is on (-1 = off)
  const inputRef = useRef(null);
  const idleTimer = useRef(null);
  const tickTimer = useRef(null);
  const linesRef = useRef(null);
  const activeRef = useRef(null);
  const [capsOn, setCapsOn] = useState(false);
  const [shareMsg, setShareMsg] = useState(''); // ⇪ warning, read off each keystroke
  const caretRef = useRef(null);
  // Esc-during-run guard: first press arms (hint shows), second within 2.5s actually ends.
  const escArmRef = useRef(0);
  const escArmTimer = useRef(0);
  const [escArmed, setEscArmed] = useState(false);
  // Hotkey guard: mid-run, while you're actively typing (a key within HOT_GUARD_MS), shortcuts with
  // Ctrl/Alt/⌘ and the F-keys are swallowed — app ones (Help, tab switching…) and the browser ones a
  // page can block (reload, find, print, bookmark). A slip of the finger mid-flow no longer derails
  // the run. Ctrl/Alt+Backspace (word delete) and AltGr characters still pass; pause briefly and
  // every shortcut works again. ponytail: no setting — add one if someone wants hotkeys mid-run.
  const lastTypedAt = useRef(0);
  const [hotBlocked, setHotBlocked] = useState(false);
  const hotTimer = useRef(0);
  // Setback flash: names how much progress a mistake just cost.
  const [penalty, setPenalty] = useState(null);
  const penaltyTimer = useRef(0);
  // Stop-on-error "pain": a refused key flashes the passage (and, at 'strong', shakes the word and
  // buzzes a phone). painAt remounts the flash so repeated mistakes restart it rather than stack.
  const painFx = cfg.painFx || 'subtle'; // shown through t(painFx) — i18n-keys: off | subtle | strong
  const [painAt, setPainAt] = useState(0);
  function pain() {
    if (painFx === 'off') return;
    setPainAt(Date.now());
    if (painFx !== 'strong') return;
    try { navigator.vibrate?.(40); } catch { /* unsupported */ }
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      activeRef.current?.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 160 });
    }
  }
  const lineH = useRef(0);
  // First passage index rendered (see TRIM_AFTER). `from` falls back to 0 if a setback/back-word
  // rewinds above it; the next trim pass catches up.
  const [trim, setTrim] = useState(0);
  const from = pos < trim ? 0 : trim;
  const fromRef = useRef(0);
  // Voice-race state. posRef mirrors `pos` so the speech callbacks (which close over a stale render)
  // can read your live typing position; the rest track the racing voice.
  const posRef = useRef(0);
  const voiceRef = useRef(0);       // voice's current word index
  const racerRef = useRef(null);    // active read-aloud "racer"
  const caughtRef = useRef(false);  // did the voice pass you this run
  const racedRef = useRef(false);   // was a race actually running (speech available)
  const raceStartRef = useRef(0);   // race start time — a short grace ignores instant speech errors
  useEffect(() => { posRef.current = pos; }, [pos]);

  const effLimitSecs = mode === 'endless' ? ENDLESS_SECS : limit;

  // 👻 Pace ghost (Monkeytype's pace caret): a marker moving through the passage at a steady WPM —
  // your last run, your personal best, or a custom speed. Resolved per run start (phase dep) so the
  // async history load and fresh session runs are picked up.
  const paceMode = cfg.pace || 'off';
  const sprintSecs = Math.min(15, Math.max(2, Number(cfg.sprintSecs) || 5));
  const paceWpmVal = useMemo(() => {
    if (challenge?.wpm) return challenge.wpm; // race the challenger
    if (paceMode === 'off') return 0;
    if (paceMode === 'custom') return Math.max(10, Math.min(400, Number(cfg.paceWpm) || 60));
    const all = [...(pastRunsRef.current || []), ...(sessionRuns || [])];
    if (paceMode === 'pb') return bestNet(all) || 0;
    const last = [...all].sort((a, b) => (a.ts || 0) - (b.ts || 0)).at(-1);
    return last?.netWpm || 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paceMode, cfg.paceWpm, sessionRuns, phase, challenge]);
  const paceCum = useMemo(() => buildCum(passage), [passage]);

  const focus = () => inputRef.current?.focus();
  useEffect(() => { focus(); }, [phase]);
  useEffect(() => {
    if (phase !== 'running') return undefined;
    const guard = (e) => {
      if (Date.now() - lastTypedAt.current > HOT_GUARD_MS) return;
      const altGr = e.getModifierState?.('AltGraph');
      const mod = (e.ctrlKey || e.metaKey || e.altKey) && !altGr;
      if (!mod && !/^F\d{1,2}$/.test(e.key)) return;
      if (['Backspace', 'Control', 'Alt', 'Meta', 'Shift', 'AltGraph'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setHotBlocked(true);
      clearTimeout(hotTimer.current);
      hotTimer.current = setTimeout(() => setHotBlocked(false), 1800);
    };
    window.addEventListener('keydown', guard, true); // capture: before the app's own shortcut handler
    return () => { window.removeEventListener('keydown', guard, true); clearTimeout(hotTimer.current); };
  }, [phase]);
  // "Just start typing" must work no matter where focus wandered — opening via the menu leaves it
  // on the menu button, toggling a tile leaves it on the tile. A capture-phase grab redirects any
  // printable key to the sink BEFORE the browser delivers the text, so the very first letter both
  // starts the run and counts. Real text fields (run limit, pace WPM) and dialogs keep their keys.
  useEffect(() => {
    const grab = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1 && e.key !== 'Backspace') return;
      const el = inputRef.current;
      if (!el || document.activeElement === el) return;
      const tgt = e.target;
      if (tgt?.closest?.('.dialog')) return;
      const tag = tgt?.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT' || tgt?.isContentEditable) return;
      if (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'color', 'button'].includes(tgt.type)) return;
      if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return; // keyboard button activation stays
      el.focus();
    };
    document.addEventListener('keydown', grab, true);
    return () => document.removeEventListener('keydown', grab, true);
  }, []);

  // ── live metrics ──
  const metrics = useCallback(() => {
    const s = stats.current;
    // The clock freezes at endAt — otherwise every re-render of the results screen recomputes
    // elapsed time from Date.now() and the "timer" visibly keeps counting after the run ended.
    const secs = s.start ? ((s.endAt || Date.now()) - s.start) / 1000 : 0;
    const mins = secs / 60;
    const gross = mins > 0 ? (s.chars / 5) / mins : 0;
    // Net counts only letters of words that ended up right (Monkeytype's convention): fixing a
    // typo costs the time it took, but a fixed word is no longer scored as an error. Accuracy
    // still records every wrong key.
    const net = mins > 0 ? (s.okChars / 5) / mins : 0;
    const acc = s.chars ? (s.correct / s.chars) * 100 : 100;
    return { secs, gross, net, acc };
  }, []);

  // The doc-word frontier typed so far (exact even with bypassed symbol tokens).
  const frontier = () => (lastGiRef.current != null ? lastGiRef.current + 1 : startIndex.current + stats.current.words);

  // `quiet`: the run is being ended for you (typing closed, the page hidden) — no fanfare.
  const endRun = useCallback(({ quiet = false } = {}) => {
    if (tickTimer.current) { clearInterval(tickTimer.current); tickTimer.current = null; }
    if (idleTimer.current) { clearTimeout(idleTimer.current); idleTimer.current = null; }
    if (racerRef.current) { racerRef.current.stop(); racerRef.current = null; }
    const s = stats.current;
    // No word finished (a countdown left to idle out): not a run. Saving it would put a 0 WPM
    // entry into every average and chart — back to the start line instead.
    if (!s.words) { setBuf(''); setPhase('idle'); return; }
    if (!s.endAt) s.endAt = Date.now(); // freeze the run clock — the results screen must not keep counting
    const m = metrics();
    const net = Math.round(m.net);
    // Close the trend on the exact final totals so the last split isn't cut short by up to a tick.
    trendRef.current = [...trendRef.current, { t: m.secs, gross: m.gross, net: m.net, acc: m.acc, burst: 0, chars: s.chars, ok: s.okChars, correct: s.correct }];
    const run = {
      ts: Date.now(),
      netWpm: net,
      grossWpm: Math.round(m.gross),
      accuracy: Math.round(m.acc * 10) / 10,
      chars: s.chars,
      errors: s.errors,
      words: s.words,
      perfect: s.perfect,
      corrected: s.corrected,
      durationMs: Math.round(m.secs * 1000),
      docName: doc.fileName || 'text',
      errorKeys: { ...s.errorKeys },
      keys: { ...s.keys },        // per-key attempts+errors → the Typing Progress heatmap
      consistency: consistencyPct(intervalsRef.current), // keystroke-rhythm % (null on tiny runs)
      tier: netTier(net),
      grade: letterGrade(net),
      device: deviceKind(), // 'Mobile' | 'Desktop' — which device this run was typed on
      keyboard: activeKeyboard()?.id || 'unknown',      // which physical keyboard it was typed on
      keyboardLabel: activeKeyboard()?.label || '',     // snapshot, so a deleted board still reads back
      mode: gameMode,       // which typing mode/drill this run used
      raced: racedRef.current,    // was this a voice race
      caught: caughtRef.current,  // did the voice catch you
      trend: trendRef.current,    // per-half-second samples for the results chart (not persisted)
      // Book typing: which words of which document this run covered (and where the reader stood).
      ...(isDocMode ? { span: { cs: doc.contentChecksum, from: startIndex.current, to: frontier(), readAt: cb.current.readAt } } : {}),
    };
    // Problem words (missed or unusually slow) → the 🎯 review drill; PBs judged against history.
    run.problemWords = problemWords(passage, resultsRef.current);
    run.pb = pbFlags(pastRunsRef.current || [], run);
    // Missed-word deck (spaced repetition) — updated after every run.
    patchCfg({ missDeck: updateMissDeck(missDeckRef.current, passage, resultsRef.current, run.problemWords, Date.now()) });
    if (gameMode === 'course') {
      run.course = { level: courseLevel, ...courseStep(courseLevel, s.keys, run.accuracy, { target: courseTarget }) };
      if (run.course.unlock) patchCfg({ courseLevel: courseLevel + 1 });
    }
    pastRunsRef.current = [...(pastRunsRef.current || []), run];
    setSummary(run);
    setPhase('done');
    onSaveRun?.(run);
    // Typed book text counts as read the moment the run ends — not only on leaving typing — and the
    // spot is remembered, so a reload, a closed tab or a crash can't lose the sitting.
    if (isDocMode) {
      cb.current.onCredit?.(startIndex.current, frontier());
      cb.current.onPatch?.({ typingAt: { from: cb.current.readAt, to: frontier() } });
    }
    if (endFanfare && !quiet) playGradeSound(run.grade);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metrics, doc, onSaveRun, gameMode, endFanfare, passage, courseLevel, courseTarget]);

  const armIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => endRun(), IDLE_END_MS);
  }, [endRun]);

  // Run timer / live sampling. Burst WPM = your rate over just the trailing ~2s window — the
  // "how fast are my fingers right now" line, vs gross (raw) and net (effective) over the run.
  useEffect(() => {
    if (phase !== 'running') return undefined;
    tickTimer.current = setInterval(() => {
      const m = metrics();
      const now = Date.now();
      const snaps = snapsRef.current;
      snaps.push({ ts: now, chars: stats.current.chars, ok: stats.current.okChars });
      while (snaps.length > 1 && snaps[0].ts < now - 15500) snaps.shift(); // the slider's max window
      const b0 = snaps.find((x) => x.ts >= now - 2200);
      const dt = (now - b0.ts) / 1000;
      const burst = dt >= 0.4 ? ((stats.current.chars - b0.chars) / 5) / (dt / 60) : 0;
      setSprint(windowWpm(snaps, now, sprintSecs));
      setTick((n) => n + 1);
      const st = stats.current;
      setTrend((tr) => {
        // Running totals ride along so the results screen can split the run into parts. Past 600
        // samples every other one is dropped (not the oldest), so a long run keeps its start.
        let next = [...tr, { t: m.secs, gross: m.gross, net: m.net, acc: m.acc, burst, chars: st.chars, ok: st.okChars, correct: st.correct }];
        if (next.length > 600) next = next.filter((_, i) => i % 2 === 0 || i === next.length - 1);
        trendRef.current = next;
        return next;
      });
      // 👻 pace ghost: where a steady paceWpmVal typist would be by now.
      if (paceWpmVal > 0) setPacePos(paceWordIndex(paceCum, paceChars(paceWpmVal, m.secs)));
      if (mode !== 'endless' && mode !== 'words' && m.secs >= effLimitSecs) endRun();
    }, 500);
    return () => { if (tickTimer.current) { clearInterval(tickTimer.current); tickTimer.current = null; } };
  }, [phase, mode, effLimitSecs, metrics, endRun, paceWpmVal, paceCum, sprintSecs]);

  // Countdown clock: tick once a second in a timed run, then accelerate + sharpen over the final ~10s.
  useEffect(() => {
    if (phase !== 'running' || !tickClock || mode !== 'seconds') return undefined;
    let to;
    const loop = () => {
      const remaining = effLimitSecs - metrics().secs;
      if (remaining <= 0) return;
      const urgency = remaining > 10 ? 0 : Math.min(1, (10 - remaining) / 10);
      playTick(volume, urgency);
      const next = remaining > 10 ? 1000 : remaining > 5 ? 500 : remaining > 3 ? 333 : remaining > 1 ? 200 : 120;
      to = setTimeout(loop, next);
    };
    to = setTimeout(loop, 1000);
    return () => clearTimeout(to);
  }, [phase, tickClock, mode, effLimitSecs, volume, metrics]);

  // Line-by-line scroll: keep the active word's line pinned near the top (updates only when the
  // active word moves to a new visual line, so the text doesn't jitter per word). In TICKER mode
  // the passage is one horizontal line instead: pin the active word's left edge ~35% in and slide
  // the whole line left as words commit (same transition, horizontal).
  useLayoutEffect(() => {
    const lines = linesRef.current;
    const active = activeRef.current;
    if (!lines || !active) return;
    if (ticker) {
      const hold = (lines.parentElement?.clientWidth || 800) * 0.35;
      lines.style.transform = `translate(${-Math.max(0, active.offsetLeft - hold)}px, 0px)`;
      return;
    }
    if (!lineH.current) {
      const lh = parseFloat(getComputedStyle(lines).lineHeight);
      lineH.current = isFinite(lh) && lh > 0 ? lh : 40;
    }
    const lineIdx = Math.round(active.offsetTop / lineH.current);
    // A trim removes whole lines above AND moves the translate by the same amount — apply that
    // one without the slide transition so nothing visibly moves.
    const trimmed = fromRef.current !== from;
    fromRef.current = from;
    if (trimmed) lines.style.transition = 'none';
    lines.style.transform = `translateY(${-Math.max(0, lineIdx - 1) * lineH.current}px)`;
    if (trimmed) { void lines.offsetHeight; lines.style.transition = ''; }
    if (!oneWord && pos - from > TRIM_AFTER && lineIdx >= 2) {
      // The k-th real word span is passage index from + k (ghost/skip spans are extras).
      const ws = lines.querySelectorAll('.trw:not(.ghostw):not(.skipw)');
      for (let k = 0; k < ws.length; k++) {
        if (Math.round(ws[k].offsetTop / lineH.current) >= lineIdx - 1) { if (k > 0) setTrim(from + k); break; }
      }
    }
  }, [pos, buf, ticker, from, oneWord]);

  // Floating cursor (monkeytype-style): a single absolutely-positioned bar that GLIDES to the
  // zero-width anchor rendered at the typing position, instead of a caret that pops per keystroke.
  // Uses layout offsets + the FINAL line-scroll translate — client rects are mid-transition here
  // (the passage scroll animates), so a rect-based target would land on a moving line.
  useLayoutEffect(() => {
    const caret = caretRef.current;
    const lines = linesRef.current;
    const anchor = activeRef.current?.querySelector('.caret-anchor');
    if (!caret || !lines || !anchor) return;
    const tf = lines.style.transform || '';
    const my = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(tf);
    const mx = /translate\((-?\d+(?:\.\d+)?)px/.exec(tf); // ticker's horizontal slide
    const shiftY = my ? parseFloat(my[1]) : 0;
    const shiftX = mx ? parseFloat(mx[1]) : 0;
    const fs = parseFloat(getComputedStyle(lines).fontSize) || 26;
    // The anchor's CSS box (1.12em, dipped below the baseline) IS the caret's geometry. Its
    // offsetParent is .tr-lines directly — the inline-block word is NOT positioned, so it never
    // becomes an offset ancestor (adding word offsets here would double-count).
    caret.style.height = `${anchor.offsetHeight || Math.round(fs * 1.1)}px`;
    caret.style.transform = `translate(${anchor.offsetLeft + shiftX}px, ${anchor.offsetTop + shiftY + lines.offsetTop}px)`;
  }, [pos, buf, phase, oneWord, ticker]);

  function stopRace() { racerRef.current?.stop(); racerRef.current = null; }
  // Start the voice racer: it reads the passage aloud and reports the word it's speaking. You're
  // "caught" the instant the voice is on a word PAST the one you're typing. The 400ms grace gives a
  // fair head start and ignores an immediate onerror (so a missing/broken voice can't insta-catch you).
  // ponytail: needs word-boundary events; voices that don't emit them just never advance (you win).
  function startRace() {
    stopRace();
    if (typeof window === 'undefined' || !window.speechSynthesis) { racedRef.current = false; return; }
    voiceRef.current = 0; setVoicePos(0); caughtRef.current = false; racedRef.current = true;
    raceStartRef.current = Date.now();
    const racer = createReadAloud({
      getWords: () => passage,
      getIndex: () => voiceRef.current,
      setIndex: (wi) => {
        voiceRef.current = wi; setVoicePos(wi);
        if (wi > posRef.current && Date.now() - raceStartRef.current > 400) { caughtRef.current = true; endRun(); }
      },
      getVoiceName: () => settings.annunciateVoice,
      getRate: () => rateFromIndex(settings.annunciateRate || 0),
      onEnd: () => {}, // voice reached the end without passing you — you outran it
    });
    racerRef.current = racer;
    racer.start();
  }

  function start() {
    stats.current = freshStats();
    stats.current.start = Date.now();
    wordErrors.current = 0;
    seg.current = { line: true, sent: true, para: true };
    setPhase('running');
    setTrend([]);
    trendRef.current = [];
    snapsRef.current = [];
    armIdle();
    if (raceVoice) startRace();
  }

  const clearCount = () => { countTimers.current.forEach(clearTimeout); countTimers.current = []; };

  // Run starts on an explicit "Start" (or a done-screen "Onward/Reattempt") with a Ready·Set·Go.
  // Focus the input synchronously inside the originating tap so the mobile keyboard opens during the
  // count and is ready the instant we hit "Go!".
  // Clear all per-run state back to the start of the passage.
  function resetRunState() {
    clearCount();
    stopRace(); setVoicePos(-1); voiceRef.current = 0; caughtRef.current = false; racedRef.current = false;
    setPos(0); setTrim(0); setBuf(''); setResults([]); setSummary(null); setTrend([]);
    stats.current = freshStats(); wordErrors.current = 0; stainRef.current = new Set(); lastGiRef.current = null;
    resultsRef.current = []; intervalsRef.current = []; lastKeyTsRef.current = 0; wordStartRef.current = 0;
    setPacePos(-1);
    seg.current = { line: true, sent: true, para: true };
    if (linesRef.current) linesRef.current.style.transform = 'translateY(0)';
  }

  function beginCountdown() {
    resetRunState();
    setPhase('countdown');
    // shown through t() — 'Set' is shown as 'Get set' (the plain word is the verb elsewhere) — i18n-keys: Ready | Get set | Go!
    setCount('Ready');
    focus();
    countTimers.current = [
      setTimeout(() => setCount('Set'), 600),
      setTimeout(() => setCount('Go!'), 1200),
      setTimeout(() => { setCount(null); start(); focus(); }, 1700),
    ];
  }

  // Stage a run without starting it: reset and show the passage idle. It begins on the first
  // keystroke (or ▶ Start) — so Onward / Reattempt don't jump straight into a countdown.
  function stageRun() {
    resetRunState();
    setPhase('idle');
    focus();
  }

  useEffect(() => () => { clearCount(); racerRef.current?.stop(); }, []); // clear timers / silence voice on unmount

  // A run still in flight when typing closes some other way (another tab, the menu toggle), or when
  // the page is hidden or going away, is ended and saved on the spot so it still counts. (Left idle
  // it would end 5 s later anyway — unless the page is gone by then.)
  const endRunRef = useRef(null);
  useEffect(() => { endRunRef.current = phase === 'running' ? endRun : null; }, [phase, endRun]);
  useEffect(() => {
    const end = () => { const f = endRunRef.current; endRunRef.current = null; f?.({ quiet: true }); };
    const hid = () => { if (document.hidden) end(); };
    document.addEventListener('visibilitychange', hid);
    window.addEventListener('pagehide', end);
    return () => { document.removeEventListener('visibilitychange', hid); window.removeEventListener('pagehide', end); end(); };
  }, []);
  function discardExit() { onExitDiscard?.(discardCreditWi()); }

  // Fresh drill text (no-op for the document passage mode), staged not started — used on mode change.
  function reattempt() {
    setSeed((s) => s + 1);
    stageRun();
  }

  // Advance to the passage beginning where the just-finished run stopped (passage mode walks forward
  // through the book; drills get fresh text), then stage it — the user starts it when ready.
  function nextRun() {
    // Resume at the doc word after the last one committed (exact even with bypassed symbol tokens).
    if (isDocMode) {
      startIndex.current = Math.min(doc.words.length, frontier());
    }
    setSeed((s) => s + 1); // force passage rebuild (doc: from the new startIndex; drill: fresh text)
    stageRun();
  }

  function commitWord(typed = buf) {
    const target = passage[pos] || '';
    // One-word mode gates advancement on an exact match (case rule applied). A wrong word stays put:
    // clear the buffer and let them retype. A mistyped-then-fixed word still matches, so it advances.
    if (oneWord) {
      const exact = typed.length === target.length && [...typed].every((c, j) => charOk(c, target[j]));
      if (!exact) { ping(sounds.wordError); wordErrors.current = 0; stainRef.current = new Set(); setBuf(''); return; }
    }
    const perfect = wordErrors.current === 0 && typed.length === target.length;
    // Corrected: reads right in the end, but a wrong key landed on the way.
    const corrected = !perfect && wordOk(typed, target);
    const s = stats.current;
    s.words += 1;
    if (perfect || corrected) s.okChars += target.length;
    if (perfect) { s.perfect += 1; ping(sounds.wordPerfect); }
    else if (corrected) { s.corrected += 1; ping(sounds.wordCorrected); }
    else ping(sounds.wordError);
    // Segment-complete cues: a segment is "clean" only if every word in it was perfect.
    seg.current.line = seg.current.line && perfect;
    seg.current.sent = seg.current.sent && perfect;
    seg.current.para = seg.current.para && perfect;
    if (segEnds) {
      if (segEnds.line[pos]) { if (seg.current.line) ping(sounds.linePerfect); seg.current.line = true; }
      if (segEnds.sent[pos]) { if (seg.current.sent) ping(sounds.sentencePerfect); seg.current.sent = true; }
      if (segEnds.para[pos]) { if (seg.current.para) ping(sounds.paragraphPerfect); seg.current.para = true; }
    }
    wordErrors.current = 0;
    const stains = stainRef.current.size ? [...stainRef.current] : undefined;
    stainRef.current = new Set();
    lastGiRef.current = prepared[pos]?.gi ?? lastGiRef.current;
    // Per-word time (first char → commit) feeds the problem-word mining ("unusually slow" words).
    const ms = wordStartRef.current ? Date.now() - wordStartRef.current : 0;
    wordStartRef.current = 0;
    const entry = { typed, perfect, corrected, okLen: perfect || corrected ? target.length : 0, ms, stains };
    resultsRef.current = [...resultsRef.current, entry];
    setResults((r) => [...r, entry]);
    setBuf('');
    // SETBACK mode: a word still WRONG when committed erases progress — you're knocked back and have
    // to retype your way forward. A word you fixed before committing (green when you hit space)
    // isn't a mistake here: only the final result counts. Runs BEFORE the limit checks so a
    // penalised word can't also end the run, and the char stats stand (you really typed those keys).
    if (penaltyWords > 0 && !perfect && !corrected) {
      const back = penaltyRewind(resultsRef.current, pos + 1, penaltyWords);
      if (back.dropped > 0) {
        const lost = resultsRef.current.slice(back.kept.length);
        resultsRef.current = back.kept;
        setResults(back.kept);
        setPos(back.pos);
        posRef.current = back.pos;
        s.words = Math.max(0, s.words - back.dropped);
        s.perfect = Math.max(0, s.perfect - back.perfectLost);
        s.corrected -= lost.filter((r) => r.corrected).length;
        s.okChars -= lost.reduce((a, r) => a + (r.okLen || 0), 0);
        lastGiRef.current = back.pos > 0 ? (prepared[back.pos - 1]?.gi ?? null) : null;
        wordStartRef.current = 0;
        setPenalty({ n: back.dropped, at: Date.now() });
        clearTimeout(penaltyTimer.current);
        penaltyTimer.current = setTimeout(() => setPenalty(null), 1200);
        return;
      }
    }
    const nextPos = pos + 1;
    setPos(nextPos);
    if (mode === 'words' && s.words >= limit) { endRun(); return; }
    if (nextPos >= passage.length) { endRun(); }
  }

  // Monkeytype-style: Backspace at the START of the current word reopens the PREVIOUS word so you can
  // fix and retry it — its committed result is dropped and its typed text restored into the buffer.
  // ponytail: char stats aren't rewound (same "every keystroke counts" model as retyping within a
  // word); the word/perfect tally IS rewound so the run count stays right. Off in one-word mode.
  function goBackWord() {
    const prevPos = pos - 1;
    if (prevPos < 0) return;
    const prev = results[prevPos];
    setResults((r) => r.slice(0, prevPos));
    resultsRef.current = resultsRef.current.slice(0, prevPos);
    setPos(prevPos);
    posRef.current = prevPos;
    setBuf(prev?.typed ?? '');
    wordStartRef.current = Date.now(); // the reopened word's clock restarts
    const s = stats.current;
    s.words = Math.max(0, s.words - 1);
    if (prev?.perfect) s.perfect = Math.max(0, s.perfect - 1);
    if (prev?.corrected) s.corrected -= 1;
    s.okChars -= prev?.okLen || 0;
    wordErrors.current = 0;
    stainRef.current = new Set(prev?.stains || []); // reopened word keeps its stains
    lastGiRef.current = prevPos - 1 >= 0 ? (prepared[prevPos - 1]?.gi ?? null) : null;
  }

  // Score the characters of `str` from index `fromLen` onward against the current target word.
  // Also feeds the rhythm clock (inter-key intervals → consistency %), the per-key profile
  // (attempts + errors per target key → the Typing Progress heatmap), and the per-word timer.
  function scoreChars(fromLen, str) {
    const s = stats.current;
    const target = passage[pos] || '';
    let keyDt = 0; // time to reach the first new key of this event (per-key speed)
    if (str.length > fromLen) {
      const now = Date.now();
      if (lastKeyTsRef.current) { keyDt = now - lastKeyTsRef.current; intervalsRef.current.push(keyDt); }
      lastKeyTsRef.current = now;
      if (fromLen === 0 && !wordStartRef.current) wordStartRef.current = now;
    }
    for (let p = fromLen; p < str.length; p++) {
      const ch = target[p];
      s.chars += 1;
      const key = ch ? (caseSensitive ? ch : ch.toLowerCase()) : null;
      const kk = key ? (s.keys[key] ||= { n: 0, err: 0, ms: 0, t: 0 }) : null;
      if (kk) kk.n += 1;
      // Timed only when it's a single fresh keystroke after a short gap — pastes, multi-char mobile
      // events and pauses over 2 s would smear the key's speed.
      if (kk && p === fromLen && str.length - fromLen === 1 && keyDt > 0 && keyDt < 2000) { kk.ms += keyDt; kk.t += 1; }
      if (ch !== undefined && charOk(str[p], ch)) {
        s.correct += 1;
        ping(sounds.charCorrect);
      } else {
        s.errors += 1;
        wordErrors.current += 1;
        if (p < target.length) stainRef.current.add(p);
        ping(sounds.charWrong);
        if (kk) kk.err += 1;
        if (key) s.errorKeys[key] = (s.errorKeys[key] || 0) + 1;
      }
    }
  }

  // Ghost punctuation typed FOR REAL is accepted: the drill auto-skips ghosts, but a user who
  // types one anyway gets a correct keystroke, absorbed out of the buffer so the target text is
  // untouched. Ghost chars are punctuation and targets are letters/numbers under noSpecial, so the
  // two sets can never collide. Runs before stop-on-error, which would otherwise refuse the key.
  function absorbGhosts(val) {
    if (!noSpecial || !wantGhosts || val.length <= buf.length) return val;
    const orig = prepared[pos]?.orig;
    const w = passage[pos] || '';
    if (!orig || !cellsFor(orig, w, { bypassSym, noSpecial, wantCaps, wantGhosts })) return val; // alignment invariant failed → plain scoring
    let out = buf;
    for (let p = buf.length; p < val.length; p++) {
      const ch = val[p];
      if (!/\s/.test(ch) && ghostCharsAt(orig, out.length, { bypassNonQwerty: bypassSym }).has(ch)) {
        const s = stats.current;
        s.chars += 1; s.correct += 1;
        ping(sounds.charCorrect);
        continue; // accepted and absorbed — never lands in the buffer
      }
      out += ch;
    }
    return out;
  }

  // Letters, space (commit) and backspace flow through the input's value here instead of keydown so
  // that mobile soft keyboards work — many of them don't emit usable keydown events (key:"Unidentified",
  // keyCode 229). The input holds the in-progress word (value={buf}); we diff each change. Enter and
  // Escape stay on keydown since a single-line input doesn't surface them as value changes.
  // Stop-on-error: refuse the first wrong key of an input event — it still costs an error (and a
  // per-key mark against the TARGET letter), but never enters the buffer, so the buffer is always
  // a correct prefix. Returns the accepted value.
  function refuseWrong(val) {
    const target = passage[pos] || '';
    let accept = buf;
    for (let p = buf.length; p < val.length; p++) {
      if (/\s/.test(val[p])) { accept += val[p]; break; } // space flows to the commit path
      if (charOk(val[p], target[p])) { accept += val[p]; continue; }
      const s = stats.current;
      s.chars += 1;
      s.errors += 1;
      wordErrors.current += 1;
      if (p < target.length) stainRef.current.add(p);
      ping(sounds.charWrong);
      pain();
      const ch = target[p];
      if (ch) {
        const k = caseSensitive ? ch : ch.toLowerCase();
        s.errorKeys[k] = (s.errorKeys[k] || 0) + 1;
        const kk = (s.keys[k] ||= { n: 0, err: 0 });
        kk.n += 1;
        kk.err += 1;
      }
      break; // drop the wrong key and anything after it in this event
    }
    return accept;
  }

  async function copyChallenge() {
    const code = encodeChallenge({ mode: gameMode, runMode: mode, limit, seed, wpm: summary?.netWpm || 0 });
    const url = `${window.location.origin}${window.location.pathname}#challenge=${code}`;
    try { await navigator.clipboard.writeText(url); setShareMsg(t('Challenge link copied.')); }
    catch { setShareMsg(url); } // clipboard blocked: show it to copy by hand
  }

  function continueExit() {
    onExitContinue?.(frontier());
  }

  function onChange(e) {
    lastTypedAt.current = Date.now();
    let val = e.target.value;
    if (phase !== 'running') {
      // Typing the first letter starts the run from idle (monkeytype-style), and mid-countdown it
      // skips the rest of the Ready·Set·Go — the ▶ Start button and just-typing both always work.
      if ((phase === 'idle' || phase === 'countdown') && val.trim()) {
        if (phase === 'countdown') { clearCount(); setCount(null); }
        val = val.trim();
        start();
      } else if (phase === 'done' && val.trim()) {
        // Typing on the results screen stages the next run (onward through the book when there's
        // more ahead, else the same passage) — then keep typing to begin it.
        if (moreAhead) nextRun(); else stageRun();
        return;
      } else {
        if (buf) setBuf('');
        return;
      }
    }
    val = absorbGhosts(val); // typed ghost punctuation → accepted + absorbed before any scoring
    // Confidence mode: no corrections — a shrinking value (backspace/autocorrect) is ignored and
    // the controlled input snaps back to the buffer.
    if (confidence && val.length < buf.length) return;
    // Whole-word mode: a partial delete from a phone keyboard / autocorrect is refused too (the
    // "⌫ word" key below clears the word instead).
    if (wordBackOnly && val.length < buf.length && val !== '') return;
    if (stopOnError && val.length > buf.length) val = refuseWrong(val);
    const sp = val.search(/\s/);
    if (sp >= 0) {
      const typed = val.slice(0, sp);
      // Stop-on-error also refuses an EARLY space: the word must be complete before it commits.
      // The correct chars typed in this same event still score before the space is dropped.
      if (stopOnError && typed.length < (passage[pos] || '').length) {
        scoreChars(buf.length, typed);
        ping(sounds.charWrong);
        pain();
        setBuf(typed);
        armIdle();
        return;
      }
      // Fix-errors mode: the space is refused until the word reads EXACTLY right — mistakes stay
      // on screen and must be backspaced away first. (Chars typed in this event still score.)
      if (fixErrors && !wordOk(typed, passage[pos])) {
        scoreChars(buf.length, typed);
        ping(sounds.charWrong);
        setBuf(typed);
        armIdle();
        return;
      }
      scoreChars(buf.length, typed);
      armIdle();
      if (typed.length > 0) commitWord(typed); else setBuf('');
      return;
    }
    armIdle();
    if (val.length > buf.length) scoreChars(buf.length, val);
    setBuf(val);
  }

  // Clear the current word (or reopen + clear the previous one when this one is empty).
  function clearWord() {
    if (phase !== 'running') return;
    if (buf) setBuf('');
    else if (!oneWord && pos > 0) { goBackWord(); setBuf(''); }
    armIdle();
    focus();
  }
  function onKeyDown(e) {
    const caps = !!e.getModifierState?.('CapsLock');
    if (caps !== capsOn) setCapsOn(caps);
    // Layout emulation: the physical key types the chosen layout's letter, through the same input path.
    if (layout !== 'qwerty' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = emulateKey(e.code, e.shiftKey !== caps, layout);
      if (ch) { e.preventDefault(); onChange({ target: { value: buf + ch } }); return; }
    }
    if (wordBackOnly && e.key === 'Backspace' && phase === 'running') {
      e.preventDefault();
      if (e.ctrlKey || e.altKey || e.metaKey) clearWord();
      else ping(sounds.charWrong); // single-letter backspace is off in this mode
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (phase === 'countdown') { clearCount(); setCount(null); setPhase('idle'); return; }
      if (phase === 'running') {
        // A single stray Esc must not kill a run in flight — arm, and only a second Esc within
        // the window ends it (the armed hint shows). Progress is never lost either way: the run
        // saves on end, and even a discard credits the typed words as read.
        const now = Date.now();
        if (now - escArmRef.current < 2500) { escArmRef.current = 0; setEscArmed(false); endRun(); }
        else { escArmRef.current = now; setEscArmed(true); clearTimeout(escArmTimer.current); escArmTimer.current = setTimeout(() => setEscArmed(false), 2500); }
        return;
      }
      // Esc out of typing = Continue (count as read) when typing your book; drills just exit.
      if (isDocMode) continueExit(); else discardExit();
      return;
    }
    // Confidence mode: backspace is off entirely — within the word AND back into the previous one.
    if (confidence && e.key === 'Backspace' && phase === 'running') {
      e.preventDefault();
      ping(sounds.charWrong);
      return;
    }
    if (e.key === 'Backspace' && phase === 'running' && !oneWord && !e.target.value && pos > 0) {
      // Empty buffer + Backspace → step back a word (the input value is the live source of truth).
      e.preventDefault();
      goBackWord();
      armIdle();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (phase !== 'running') return; // a run is started with the Start button, not Enter
      if (buf.length === 0) return;
      if (fixErrors && !wordOk(buf, passage[pos])) { ping(sounds.charWrong); return; } // Enter can't sneak past the fix gate
      armIdle();
      commitWord(buf);
    }
  }

  // The doc-word frontier actually typed this session. A discarding exit (Esc, the Discard
  // button) passes it up so App can still CREDIT the typed words as read — only the reading
  // position stays put. Quitting never throws typed progress away.
  const discardCreditWi = () => (isDocMode && stats.current.words > 0 ? frontier() : undefined);

  // On the done screen: is there more book ahead to walk into with "Onward"?
  const moreAhead = !!summary && isDocMode && startIndex.current + (summary.words || 0) < doc.words.length;
  const m = metrics();
  const live = {
    gross: Math.round(m.gross),
    net: Math.round(m.net),
    acc: m.acc.toFixed(1),
    secs: m.secs,
  };
  const progressLabel =
    mode === 'words' ? t('{n} / {limit} words', { n: stats.current.words, limit })
      : mode === 'endless' ? t('{secs}s · endless', { secs: fmtNum(live.secs, 0, 0) })
        : t('{secs} / {limit}s', { secs: fmtNum(live.secs, 0, 0), limit });

  // ── Options sidebar: toggle tiles — always visible, LOCKED (not hidden) while a run is live ──
  const locked = phase === 'running' || phase === 'countdown';
  const sideVisible = !plan;
  // Cycles: punctuation shown → hidden → dim auto-skipped ghosts; case match → any-case →
  // all-lowercase → lowercase-but-capitals-shown. Display-only states never change the required typing.
  const punctState = !noSpecial ? t('shown') : wantGhosts ? `${t('ghosts')} 👻` : t('hidden');
  const cyclePunct = () => patchCfg(!noSpecial
    ? { noSpecial: true, ghostSpecials: false }
    : !wantGhosts ? { noSpecial: true, ghostSpecials: true } : { noSpecial: false, ghostSpecials: false });
  const caseState = !lowercase ? (caseSensitive ? t('match case') : t('any case')) : wantCaps ? t('lower · Aa shown') : t('lowercase');
  const cycleCase = () => patchCfg(!lowercase && caseSensitive ? { caseFold: true }
    : !lowercase ? { lowercase: true, caseFold: false, showCaps: false }
      : !wantCaps ? { lowercase: true, showCaps: true }
        : { lowercase: false, caseFold: false, showCaps: false });
  const paceState = paceMode === 'off' ? t('off') : paceMode === 'last' ? t('last run') : paceMode === 'pb' ? t('personal best') : t('custom · {wpm} wpm', { wpm: cfg.paceWpm ?? 60 });
  // A plan's pass marks, e.g. "40 wpm & 95%".
  const passMarks = plan ? [plan.passWpm > 0 && t('{n} wpm', { n: plan.passWpm }), plan.passAcc > 0 && `${plan.passAcc}%`].filter(Boolean).join(' & ') : '';
  const cyclePace = () => patchCfg({ pace: { off: 'last', last: 'pb', pb: 'custom', custom: 'off' }[paceMode] || 'off' });

  return (
    <div className="type-run" ref={runRef} onPointerDown={focus}>
      <input
        ref={inputRef}
        className="type-sink"
        autoFocus
        value={buf}
        onChange={onChange}
        onKeyDown={onKeyDown}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        inputMode="text"
        aria-label={t('Typing run input')}
      />

      {plan && (
        <div className="tr-plan-bar">
          📋 {plan.name} · {t('Step {step}/{steps} · Set {set}/{sets}', { step: plan.step, steps: plan.steps, set: plan.set, sets: plan.sets })}
          {(plan.passWpm > 0 || plan.passAcc > 0) && <> · {t('pass mark {marks}', { marks: passMarks })}</>}
        </div>
      )}
      {challenge && (
        <div className="tr-plan-bar">🔗 {challenge.wpm ? t('Challenge — beat {wpm} wpm (the 👻 ghost runs at their pace)', { wpm: challenge.wpm }) : t('Challenge')}</div>
      )}

      <div className="tr-bar">
        <div className="tr-stats">
          {avatarFace && (() => {
            // The avatar joins the typing screen. Its EYES grade the live net WPM against consensus typing standards:
            // gray beginner → green → cyan → blue → purple → gold → fire at 110+.
            const eye = typingEyeColor(live.net);
            return (
              <div className="tr-avatar" title={t('Eye colour = how impressive the pace is (consensus WPM tiers) — currently {tier}', { tier: t(eye.tier) })}>
                <Avatar
                  size={52}
                  wpm={Math.max(200, live.net * 4)}
                  lineProgress={0.5}
                  faceStyle={avatarFace}
                  stage={phase === 'idle' ? 'drowsy' : 'awake'}
                  irisOverride={eye.color}
                />
              </div>
            );
          })()}
          <Stat v={live.net} l={t('net wpm')} hero />
          <div className="tr-stat tr-sprint" title={t('Net WPM over just the last few seconds — how fast this sprint is, inside the longer run')}>
            <span className="tr-v">{phase === 'running' ? Math.round(sprint) : '—'}</span>
            <span className="tr-l">{t('{n}s wpm', { n: sprintSecs })}</span>
            <input type="range" min={2} max={15} step={1} value={sprintSecs} onChange={(e) => patchCfg({ sprintSecs: Number(e.target.value) })}
              aria-label={t('Sprint window (seconds)')} aria-valuetext={t.n('{n} second', '{n} seconds', sprintSecs)} />
          </div>
          <Stat v={live.gross} l={t('gross wpm')} />
          <Stat v={`${fmtNum(m.acc, 1, 1)}%`} l={t('accuracy')} />
          <Stat v={progressLabel} l={t('run')} />
          {phase === 'running' && paceWpmVal > 0 && <Stat v={paceWpmVal} l={`👻 ${t('pace')}`} />}
        </div>
        <div className="tr-controls">
          {!plan && (
            <>
              <select
                value={gameMode}
                disabled={locked}
                title={t('Typing mode — Passage types your book; the rest are drills')}
                onChange={(e) => { setGameMode(e.target.value); if (e.target.value !== 'review') patchCfg({ mode: e.target.value }); reattempt(); }}
              >
                {TYPING_MODES.filter((tm) => tm.id !== 'review' || reviewRef.current.length > 0).map((tm) => <option key={tm.id} value={tm.id}>{tm.label}</option>)}
              </select>
              <select value={mode} disabled={locked} onChange={(e) => { setMode(e.target.value); patchCfg({ runMode: e.target.value }); }}>
                <option value="seconds">{t('Seconds')}</option>
                <option value="words">{t('Words')}</option>
                <option value="endless">{t('Endless')}</option>
              </select>
              {mode !== 'endless' && (
                <input type="number" min={1} max={9999} value={limit}
                  onChange={(e) => { const v = Math.max(1, Number(e.target.value) || 1); setLimit(v); patchCfg({ runLimit: v }); }} disabled={locked}
                  style={{ width: 64 }} />
              )}
            </>
          )}
          {phase === 'idle' && <button className="toggle-on" onClick={beginCountdown} title={t('Start the run (Ready·Set·Go)')}>▶ {t('Start')}</button>}
          {phase === 'running' && wordBackOnly && (
            <button onPointerDown={(e) => e.preventDefault()} onClick={clearWord} title={t("Wipe the word you're on (same as Ctrl+Backspace)")}>⌫ {t('word')}</button>
          )}
          {phase === 'running'
            ? <button className="toggle-on" onClick={endRun}>■ {t('End run')}</button>
            : <button onClick={discardExit} title={t('Close typing — anything you typed still counts as read; only the reading position stays put')}>{plan ? t('Exit plan') : t('Discard')}</button>}
        </div>
      </div>

      {/* Completion bar: how much of THIS run is done — the clock for timed runs, the word count
          for word runs, the passage for endless. The pace ghost's position rides along as a tick
          so you can see at a glance whether you're ahead of it. */}
      {phase !== 'done' && (() => {
        const frac = runProgress(mode, { secs: live.secs, limit, words: stats.current.words, pos, total: passage.length });
        const ghost = phase === 'running' && paceWpmVal > 0 && passage.length
          ? Math.max(0, Math.min(1, (mode === 'seconds' ? frac : pacePos / passage.length)))
          : null;
        return (
          <div className="tr-progress" title={t('{label} — {pct}% complete', { label: progressLabel, pct: Math.round(frac * 100) })}>
            <div className="tr-progress-fill" style={{ width: `${frac * 100}%` }} />
            {ghost != null && mode !== 'seconds' && <span className="tr-progress-ghost" style={{ left: `${ghost * 100}%` }} aria-hidden="true" />}
            <span className="tr-progress-label">{progressLabel} · {Math.round(frac * 100)}%</span>
          </div>
        );
      })()}

      <div className="tr-body">
        {/* While a run is live the option tiles are all disabled anyway — that flank becomes the
            book/session dashboard: progress through the whole document, and this SITTING's numbers
            (today's runs, split from an earlier sitting by a multi-hour break, live run included). */}
        {locked && (() => {
          const liveRun = { netWpm: live.net, accuracy: live.acc, words: stats.current.words, durationMs: live.secs * 1000 };
          const sessRuns = currentSession(pastRunsRef.current || [], Date.now());
          const sess = sessionStats(sessRuns, liveRun);
          const todayCount = (pastRunsRef.current || []).filter((r) => r?.ts && new Date(r.ts).toDateString() === new Date().toDateString()).length;
          const wi = lastGiRef.current != null ? lastGiRef.current + 1 : startIndex.current + stats.current.words;
          const book = isDocMode && doc?.words?.length ? bookForecast({ totalWords: doc.words.length, throughWord: wi, avgNet: sess?.avgNet || live.net }) : null;
          const fmtMin = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);
          return (
            <aside className="tr-side tr-side-info" aria-label={t('Book and session progress')}>
              {book && (
                <>
                  <div className="tt-group">📖 {t('This book')}</div>
                  <div className="tr-info-bar" title={t('{pct}% of the document typed through', { pct: book.pct })}>
                    <div className="tr-info-fill" style={{ width: `${Math.min(100, book.pct)}%` }} />
                  </div>
                  <div className="tr-info-row"><b>{book.pct}%</b> · {t('word {n} of {total}', { n: fmtNum(book.through, 0), total: fmtNum(doc.words.length, 0) })}</div>
                  <div className="tr-info-row">{t.n('{count} word left', '{count} words left', book.left, { count: fmtNum(book.left, 0) })}{book.etaMin != null && <> · {t('~{time} at this pace', { time: fmtMin(book.etaMin) })}</>}</div>
                </>
              )}
              <div className="tt-group">⏱ {t('This sitting')}</div>
              {sess ? (
                <>
                  <div className="tr-info-row">{t.n('{n} run', '{n} runs', sess.runs)} · {t.n('{count} word', '{count} words', sess.words, { count: fmtNum(sess.words, 0) })} · {fmtMin(Math.max(1, Math.round(sess.ms / 60000)))}</div>
                  <div className="tr-info-row">{t('avg {avg} wpm · best {best} · {acc}% acc', { avg: sess.avgNet, best: sess.best, acc: sess.avgAcc })}</div>
                  {sessRuns.length === 0 && <div className="tr-info-row dim">{t('First run of this sitting')}</div>}
                  {todayCount > sessRuns.length && <div className="tr-info-row dim">{t.n('{n} run today across sittings', '{n} runs today across sittings', todayCount)}</div>}
                </>
              ) : <div className="tr-info-row dim">{t('Warming up…')}</div>}
            </aside>
          );
        })()}
        {sideVisible && !locked && (
          <aside className="tr-side" aria-label={t('Typing options')}>
            <label className="tr-theme" title={t("Typing's own look, the same for every typing run — or follow the document the text came from")}>
              <span>🎨 {t('Theme')}</span>
              <select value={cfg.theme || ''} onChange={(e) => patchCfg({ theme: e.target.value })} aria-label={t('Typing theme')}>
                <option value="">{t('Same as the document')}</option>
                {THEME_NAMES.map((n) => <option key={n} value={n}>{t(n)}</option>)}
              </select>
            </label>
            <div className="tt-group">{t('Text')}</div>
            <Tile icon="#" label={t('Punctuation')} state={punctState} on={noSpecial} onClick={cyclePunct} disabled={locked}
              title={t('Cycle: shown → hidden → dim auto-skipped ghosts. Ghosts are never required — but typing one anyway is accepted, never an error.')} />
            <Tile icon="Aa" label={t('Case')} state={caseState} on={lowercase || !caseSensitive} onClick={cycleCase} disabled={locked}
              title={t('Cycle: match case (capitals must be typed) → any case → all lowercase → lowercase but capitals SHOWN. Lowercase modes are inherently case-agnostic.')} />
            {isDocMode && (
              <Tile icon="¶" label={t('Line breaks')} state={cfg.showBreaks ? t('book layout') : t('flowing wall')} on={!!cfg.showBreaks}
                onClick={() => patchCfg({ showBreaks: !cfg.showBreaks })} disabled={locked || oneWord || !!cfg.ticker}
                title={t("Show the book's own line and paragraph breaks — visual only, the words you type are identical")} />
            )}
            <Tile icon="⌨" label={t('Keyboard')} state={showKeyboard ? t('shown') : t('hidden')} on={showKeyboard}
              onClick={() => patchCfg({ showKeyboard: !showKeyboard })} disabled={locked}
              title={t('Show an on-screen keyboard that lights up the next key')} />
            <Tile icon="🔀" label={t('Layout')} state={LAYOUTS[layout].label} on={layout !== 'qwerty'}
              onClick={() => patchCfg({ layout: { qwerty: 'colemak', colemak: 'dvorak', dvorak: 'qwerty' }[layout] })} disabled={locked}
              title={t("Practise another layout on your QWERTY keyboard — each physical key types that layout's letter (QWERTY → Colemak → Dvorak)")} />
            {gameMode === 'course' && (
              <Tile icon="🎓" label={t('Course target')} state={t('{wpm} wpm · {n} letters', { wpm: courseTarget, n: courseLevel })} on
                onClick={() => patchCfg({ courseTarget: { 25: 35, 35: 45, 45: 60, 60: 25 }[courseTarget] || 35 })} disabled={locked}
                title={t('Speed every unlocked letter must reach before the next unlocks (25 → 35 → 45 → 60 wpm)')} />
            )}
            <Tile icon="📟" label={t('Ticker')} state={cfg.ticker ? t('single line') : t('off')} on={!!cfg.ticker}
              onClick={() => patchCfg({ ticker: !cfg.ticker })} disabled={locked || oneWord}
              title={t('Show the passage as one horizontal ticker line — the active word holds a fixed point while committed words stream off to the left')} />
            <Tile icon="👁" label={t('Read-ahead')} state={readAhead == null ? t('all words') : readAhead === 0 ? t('current only') : t('next {n}', { n: readAhead })} on={readAhead != null}
              onClick={() => patchCfg({ readAhead: readAhead == null ? 3 : readAhead === 0 ? null : readAhead - 1 })} disabled={locked}
              title={t("Only show this many words past the one you're typing — trains reading ahead while you type (all → 3 → 2 → 1 → current only)")} />
            <Tile icon="🧠" label={t('Memory')} state={memoryMode ? t('on') : t('off')} on={memoryMode}
              onClick={() => patchCfg({ memoryMode: !memoryMode })} disabled={locked}
              title={t("The word you're typing vanishes as soon as you start it — glance, then type it from memory")} />
            <div className="tt-group">{t('Discipline')}</div>
            <Tile icon="①" label={t('One word')} state={oneWord ? t('on') : t('off')} on={oneWord}
              onClick={() => patchCfg({ oneWord: !oneWord })} disabled={locked}
              title={t('One word at a time — each word must be typed perfectly to advance')} />
            <Tile icon="🛑" label={t('Stop on error')} state={stopOnError ? t('on') : t('off')} on={stopOnError}
              onClick={() => patchCfg({ stopOnError: !stopOnError })} disabled={locked}
              title={t('A wrong key is refused (it still costs an error), and space only commits a complete word — the classic accuracy-discipline mode')} />
            {stopOnError && (
              <Tile icon="💢" label={t('Pain effect')} state={t(painFx)} on={painFx !== 'off'} disabled={locked}
                onClick={() => patchCfg({ painFx: painFx === 'off' ? 'subtle' : painFx === 'subtle' ? 'strong' : 'off' })}
                title={t('Cycle off → subtle → strong: a refused key flashes the passage red; strong also shakes the word and vibrates phones')} />
            )}
            <Tile icon="🔧" label={t('Fix errors')} state={fixErrors ? t('on') : t('off')} on={fixErrors}
              onClick={() => patchCfg({ fixErrors: !fixErrors, ...(fixErrors ? {} : { confidence: false }) })} disabled={locked}
              title={t("Mistakes land on screen and backspace works, but space won't advance until the word is typed exactly right — repair before you move on")} />
            <Tile icon="⌫" label={t('No backspace')} state={confidence ? t('on') : t('off')} on={confidence}
              onClick={() => patchCfg({ confidence: !confidence, ...(confidence ? {} : { fixErrors: false, wordBackOnly: false }) })} disabled={locked}
              title={t('Confidence mode — backspace is disabled entirely; errors cost accuracy, not time')} />
            <Tile icon="⌫w" label={t('Word backspace only')} state={wordBackOnly ? t('on') : t('off')} on={wordBackOnly}
              onClick={() => patchCfg({ wordBackOnly: !wordBackOnly, ...(wordBackOnly ? {} : { confidence: false }) })} disabled={locked}
              title={t('Plain Backspace is off; Ctrl+Backspace (Option+Backspace on a Mac, or the ⌫ word key) wipes the whole word so you retype it. Needs a keyboard shortcut or the on-screen key.')} />
            <Tile icon="🙈" label={t('Blind')} state={blind ? t('on') : t('off')} on={blind}
              onClick={() => patchCfg({ blind: !blind })} disabled={locked}
              title={t('No per-character verdicts while you type — trust your fingers and let the numbers tell the tale at the end')} />
            <Tile
              icon="💥" label={t('Setback')} state={penaltyWords ? t.n('−{n} word', '−{n} words', penaltyWords) : t('off')}
              on={penaltyWords > 0} disabled={locked}
              onClick={() => patchCfg({ penaltyWords: { 0: 1, 1: 3, 3: 5 }[penaltyWords] ?? 0 })}
              title={t('Mistakes ERASE progress: a word still wrong when you commit it knocks you back and you retype your way forward (fixing it before space is fine). Click to cycle off → 1 → 3 → 5 words.')} />
            <div className="tt-group">{t('Extras')}</div>
            <Tile icon="🏁" label={t('Race voice')} state={raceVoice ? t('on') : t('off')} on={raceVoice}
              onClick={() => patchCfg({ raceVoice: !raceVoice })} disabled={locked}
              title={t("The TTS voice reads the passage aloud; if it passes the word you're typing, you're caught. Lower the read-aloud rate in Settings to make it easier.")} />
            <Tile icon="👻" label={t('Pace ghost')} state={paceState} on={paceMode !== 'off'} onClick={cyclePace} disabled={locked}
              title={t('A marker moves through the passage at a steady speed (your last run, your best, or a custom WPM) — try to stay ahead of it. Click to cycle.')} />
            {paceMode === 'custom' && (
              <input className="tt-wpm" type="number" min={10} max={400} value={cfg.paceWpm ?? 60} disabled={locked}
                onChange={(e) => patchCfg({ paceWpm: Math.max(10, Math.min(400, Number(e.target.value) || 60)) })}
                title={t('Pace ghost speed (WPM)')} aria-label={t('Pace ghost speed (WPM)')} />
            )}
            <Tile icon="📋" label={t('Error log')} state={cfg.errorLog ? t('on') : t('off')} on={!!cfg.errorLog}
              onClick={() => patchCfg({ errorLog: !cfg.errorLog })} disabled={locked}
              title={t('A separate area listing every error entry as it happens — the target word vs what you actually typed')} />
            <div className="tt-group">{t('Sound')}</div>
            <div className="tt-tile tt-vol" title={t('Master volume for the typing sound effects')}>
              <span className="tt-ico" aria-hidden="true">{volume > 0 ? '🔊' : '🔇'}</span>
              <span className="tt-txt">
                <span className="tt-lbl">{t('Volume')}</span>
                <input
                  type="range" min={0} max={1} step={0.05} value={volume} aria-label={t('Sound volume')}
                  onChange={(e) => patchCfg({ soundVolume: Number(e.target.value) })}
                />
              </span>
            </div>
            {soundRow('⌨', t('Key ✓'), 'charCorrect')}
            {soundRow('✗', t('Key ✗'), 'charWrong')}
            {soundRow('✔', t('Word ✓'), 'wordPerfect')}
            {soundRow('🩹', t('Word fixed'), 'wordCorrected')}
            {soundRow('⚠', t('Word ✗'), 'wordError')}
            {isDocMode && soundRow('↩', t('Line ✓'), 'linePerfect')}
            {isDocMode && soundRow('•', t('Sentence ✓'), 'sentencePerfect')}
            {isDocMode && soundRow('¶', t('Paragraph ✓'), 'paragraphPerfect')}
            {mode === 'seconds' && (
              <Tile icon="⏱" label={t('Countdown tick')} state={tickClock ? t('on') : t('off')} on={tickClock} disabled={locked}
                onClick={() => patchCfg({ tickClock: !tickClock })}
                title={t('Ticking clock that speeds up in the final seconds')} />
            )}
          </aside>
        )}
        <div className="tr-main">
      <Trend trend={trend} sprintSecs={sprintSecs} />

      {/* The passage hides on the done screen so the results (chart included) get the room —
          otherwise they overflow beneath the bottom dock, which also swallows chart hovers. */}
      <div dir="auto" className={`tr-viewport${ticker ? ' ticker-vp' : ''}`} style={{ display: phase === 'done' ? 'none' : undefined, ...(settings.fontFamily ? { fontFamily: settings.fontFamily } : null) }}>
        {phase === 'countdown' && <div className="tr-countdown" key={count} aria-live="assertive">{t(count === 'Set' ? 'Get set' : count)}</div>}
        {escArmed && phase === 'running' && <div className="tr-esc-hint" role="status">{t('Esc again to end the run')}</div>}
        {capsOn && !escArmed && <div className="tr-esc-hint tr-caps" role="status">⇪ {t('Caps Lock is on')}</div>}
        {hotBlocked && phase === 'running' && !escArmed && <div className="tr-esc-hint" role="status">{t('Shortcut ignored while you’re typing — pause a moment to use it')}</div>}
        {painAt > 0 && stopOnError && phase === 'running' && <div className={`tr-pain ${painFx}`} key={painAt} aria-hidden="true" />}
        {penalty && <div className="tr-penalty" role="status" key={penalty.at}>💥 {t.n('−{n} word', '−{n} words', penalty.n)}</div>}
        <div className={`tr-cursor${phase === 'running' ? '' : ' waiting'}`} ref={caretRef} style={{ opacity: phase === 'done' ? 0 : 1 }} />
        <div className={`tr-lines${oneWord ? ' one-word' : ''}${blind ? ' blind' : ''}${ticker ? ' ticker' : ''}`} ref={linesRef}>
          {/* Sliced, not just skipped inside the loop: a long run's passage is now thousands of
              words and this re-runs on every keystroke. Slicing from 0 keeps `i` a passage index. */}
          {passage.slice(from, pos + PENDING_WINDOW + 1).map((w, k) => {
            const i = from + k;
            if (oneWord && i !== pos) return null; // one-word mode shows only the current word
            if (ticker && i < pos - 12) return null; // ticker: far-committed words have slid off left
            const vc = (i === voicePos ? ' voice' : '') // word the racing voice is speaking…
              + (i === pacePos && phase === 'running' && paceWpmVal > 0 ? ' pace' : '') // …and the 👻 ghost's word
              + (readAhead != null && i > pos + readAhead ? ' ra-hidden' : ''); // beyond the read-ahead: kept in layout, not shown
            // Display-only extras: fully-skipped decorative tokens ahead of this word render as
            // ghost words, and the book's own line breaks can show — the typed words are identical.
            // With punctuation shown they can't be typed either (no letter/digit), so they read as
            // plain dimmed text instead of vanishing.
            const preEl = !oneWord && prepared[i]?.pre && (wantGhosts || !noSpecial)
              ? <span className={`trw ${wantGhosts ? 'ghostw' : 'skipw'}`}>{prepared[i].pre.join(' ')} </span> : null;
            const brkEl = showBreaks && segEnds
              ? (segEnds.para[i] ? <><br /><br /></> : segEnds.line[i] ? <br /> : null) : null;
            let wordEl;
            if (i < pos) {
              // Committed words keep their per-character verdict (monkeytype-style): what you
              // actually typed stays visible — wrong chars, chars you never typed, and (capped)
              // extra chars beyond the word.
              const r = results[i];
              wordEl = <CommittedWord w={w} orig={prepared[i]?.orig} typed={r?.typed ?? w} perfect={!r || !!r.perfect} stains={r?.stains} vc={vc} caseSensitive={caseSensitive} bypassSym={bypassSym} noSpecial={noSpecial} wantCaps={wantCaps} wantGhosts={wantGhosts} />;
            } else if (i > pos) {
              wordEl = <PendingWord w={w} orig={prepared[i]?.orig} vc={vc} bypassSym={bypassSym} noSpecial={noSpecial} wantCaps={wantCaps} wantGhosts={wantGhosts} />;
            } else {
              // Active word — per-char colouring + a zero-width caret anchor the floating cursor
              // tracks. Overtyped chars render capped so the word can't balloon past the line slack.
              const shownBuf = buf.length > w.length + OVERTYPE_MAX ? buf.slice(0, w.length + OVERTYPE_MAX) : buf;
              const chars = [];
              const cells = cellsFor(prepared[i]?.orig, w, { bypassSym, noSpecial, wantCaps, wantGhosts });
              if (cells) {
                let anchored = false;
                cells.forEach((c, ci) => {
                  if (c.t == null) { chars.push(<span key={`g${ci}`} className="trc ghost">{c.ch}</span>); return; }
                  if (c.t === shownBuf.length) { chars.push(<span key={`k${ci}`} className="trc caret-anchor" />); anchored = true; }
                  const typedHere = c.t < shownBuf.length;
                  const cls = !typedHere ? 'trc pending'
                    : charOk(shownBuf[c.t], w[c.t]) ? `trc correct${stainRef.current.has(c.t) ? ' stain' : ''}` : 'trc wrong';
                  chars.push(<span key={ci} className={cls}>{wantCaps ? c.ch : w[c.t]}</span>);
                });
                for (let j = w.length; j < shownBuf.length; j++) chars.push(<span key={`x${j}`} className="trc extra">{shownBuf[j]}</span>);
                if (!anchored) chars.push(<span key="ce" className="trc caret-anchor" />);
              } else {
                const len = Math.max(w.length, shownBuf.length);
                for (let j = 0; j < len; j++) {
                  if (j === shownBuf.length) chars.push(<span key={`k${j}`} className="trc caret-anchor" />);
                  const typed = j < shownBuf.length;
                  const cls = !typed ? 'trc pending'
                    : j >= w.length ? 'trc extra'
                      : charOk(shownBuf[j], w[j]) ? `trc correct${stainRef.current.has(j) ? ' stain' : ''}` : 'trc wrong';
                  chars.push(<span key={j} className={cls}>{j >= w.length ? shownBuf[j] : w[j]}</span>);
                }
                if (shownBuf.length >= len) chars.push(<span key="ce" className="trc caret-anchor" />);
              }
              wordEl = <span className={`trw active${vc}${memoryMode && buf ? ' mem' : ''}`} ref={activeRef}>{chars}{' '}</span>;
            }
            return <Fragment key={i}>{preEl}{wordEl}{brkEl}</Fragment>;
          })}
        </div>
        {showKeyboard && phase !== 'done' && !blind && <OnScreenKeyboard layout={layout} next={(passage[pos] || '')[buf.length] ?? ' '} />}
      </div>
      {gameMode === 'course' && phase !== 'done' && (
        <div className="tr-course" aria-label={t('Course letters')}>
          {[...COURSE_ORDER].map((ch, i) => <span key={ch} className={i < courseLevel ? (i === courseLevel - 1 ? 'focus' : 'on') : 'off'}>{ch}</span>)}
          <span className="lj-qdim"> · {t('unlock at {wpm} wpm & 95% on every letter', { wpm: courseTarget })}</span>
        </div>
      )}

      {phase === 'idle' && resumed && isDocMode && <div className="tr-hint" role="status">{t('Picking up where your typing stopped last time. Discard goes back to the reading position.')}</div>}
      {phase === 'idle' && <div className="tr-hint">{t('Just start typing — the run begins on your first letter (or press ▶ Start for a Ready·Set·Go). It ends at your limit, on “End run”, or after 5s idle. Esc discards.')}</div>}

      {/* Error log: every imperfect commit as target → typed, wrong/missed chars marked. Live while
          running (hidden in blind mode until the end), and kept on the done screen for review. */}
      {cfg.errorLog && phase !== 'idle' && phase !== 'countdown' && (!blind || phase === 'done') && (() => {
        const entries = results
          .map((r, i) => ({ i, target: passage[i] || '', typed: r?.typed ?? '', perfect: !r || !!r.perfect }))
          .filter((e) => !e.perfect);
        return (
          <div className="tr-errlog">
            <div className="tr-errlog-head">📋 {t('Errors · {n}', { n: entries.length })}</div>
            {entries.length === 0
              ? <div className="tr-errlog-empty">{t('none yet — clean so far')}</div>
              : (
                <div className="tr-errlog-list">
                  {entries.map((e) => {
                    const fixed = e.typed.length === e.target.length && [...e.typed].every((c, j) => charOk(c, e.target[j]));
                    return (
                      <div key={e.i} className="tr-err-row">
                        <span className="tr-err-target">{e.target}</span>
                        <span className="tr-err-arrow">→</span>
                        <span className="tr-err-typed">
                          {[...e.typed].map((ch, j) => (
                            <span key={j} className={j < e.target.length && charOk(ch, e.target[j]) ? 'trc correct' : 'trc wrong'}>{ch}</span>
                          ))}
                          {e.typed.length < e.target.length && <span className="trc missed">{e.target.slice(e.typed.length)}</span>}
                          {fixed && <span className="tr-err-fixed">{t('(corrected)')}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
          </div>
        );
      })()}

      {phase === 'done' && summary && (
        <div className="tr-results">
          {endFanfare && summary.grade && (
            <div className={`tr-grade tr-grade-${summary.grade}`}>
              <span className="tr-grade-letter">{summary.grade}</span>
              <span className="tr-grade-statement">{GRADE_STATEMENTS[summary.grade]}</span>
            </div>
          )}
          {summary.raced && (
            <div className={`tr-race-result${summary.caught ? ' caught' : ''}`}>
              {summary.caught ? `🔊 ${t('The voice caught you!')}` : `🏁 ${t('You outran the voice!')}`}
            </div>
          )}
          {summary.course && (
            <div className={`tr-pb${summary.course.unlock ? '' : ' tr-course-wait'}`} role="status">
              {summary.course.unlock ? `🔓 ${t('New letter unlocked: “{letter}”', { letter: summary.course.next })}`
                : !summary.course.accuracyOk ? `🎓 ${t('Keep going — accuracy needs 95% to unlock the next letter')}`
                  : `🎓 ${t('Keep going — under {wpm} wpm on: {letters}', { wpm: courseTarget, letters: summary.course.slow.join(' ') })}`}
            </div>
          )}
          {(summary.pb?.allTime || summary.pb?.mode) && (
            <div className="tr-pb">
              {summary.pb.allTime ? `🏆 ${t('New all-time personal best!')}`
                : `🥇 ${TYPING_MODE_BY_ID[summary.mode]?.label ? t('New personal best for {mode}!', { mode: TYPING_MODE_BY_ID[summary.mode].label }) : t('New personal best for this mode!')}`}
            </div>
          )}
          <div className="tr-results-head">
            <strong>{t('{n} net WPM', { n: summary.netWpm })}</strong> · {t('{n} gross', { n: summary.grossWpm })} · {t('{n}% acc', { n: summary.accuracy })}
            {summary.consistency != null ? ` · ${t('{n}% consistency', { n: summary.consistency })}` : ''} · {t(summary.tier)}
          </div>
          {summary.words > 0 && (
            <div className="tr-word-outcomes">
              {t('{perfect} perfect · {fixed} fixed · {wrong} wrong', { perfect: summary.perfect, fixed: summary.corrected || 0, wrong: summary.words - summary.perfect - (summary.corrected || 0) })}
            </div>
          )}
          {(() => {
            const stk = typingStreak(pastRunsRef.current || [], Date.now());
            return stk.days > 0 && (
              <div className="tr-streak">
                🔥 {t('{days}-day typing streak · {words} words today', { days: stk.days, words: fmtNum(stk.todayWords, 0) })}
              </div>
            );
          })()}
          <RunChart trend={summary.trend} sprintSecs={sprintSecs} />
          <RunSplits trend={summary.trend} secs={summary.durationMs / 1000} />
          {shareMsg && <p className="settings-note tr-share-msg" role="status">{shareMsg}</p>}
          <div className="tr-results-actions">
            {plan ? (
              <>
                {!passesMarks(plan, summary) && (
                  <span className="tr-pass-fail" role="status">{t('Below the pass mark ({marks}) — redo the set to move on', { marks: passMarks })}</span>
                )}
                <button className={passesMarks(plan, summary) ? '' : 'toggle-on'} onClick={beginCountdown}>↻ {t('Redo set')}</button>
                <button className={passesMarks(plan, summary) ? 'toggle-on' : ''} disabled={!passesMarks(plan, summary)} onClick={onPlanNext}>{plan.step >= plan.steps && plan.set >= plan.sets ? `🏁 ${t('Finish plan')}` : `${t('Next set')} →`}</button>
                <button onClick={onPlanExit}>{t('Exit plan')}</button>
              </>
            ) : (
              <>
                {moreAhead && (
                  <button className="toggle-on" onClick={nextRun} title={t('New run starting where this one ended')}>{t('Onward')} →</button>
                )}
                {summary.problemWords?.length >= 3 && (
                  <button
                    onClick={() => { reviewRef.current = summary.problemWords; setGameMode('review'); reattempt(); }}
                    title={t("A quick drill built from this run's missed and unusually slow words")}
                  >
                    🎯 {t('Drill the misses ({n})', { n: summary.problemWords.length })}
                  </button>
                )}
                <button className={moreAhead ? '' : 'toggle-on'} onClick={stageRun} title={t('Re-type the exact same passage (starts when you type)')}>↻ {t('Reattempt')}</button>
                {!isDocMode && gameMode !== 'review' && (mode === 'seconds' || mode === 'words') && (
                  <button onClick={copyChallenge} title={t('Copy a link to this exact drill — whoever opens it races a ghost at your speed')}>🔗 {t('Challenge link')}</button>
                )}
                {isDocMode && (
                  <button onClick={continueExit} title={t('Close typing and move the reading position past what you typed (Esc)')}>{t('Continue (count as read)')}</button>
                )}
                <button onClick={discardExit} title={isDocMode ? t('Close typing — the typed words still count as read; only the reading position stays put') : undefined}>{isDocMode ? t('Discard') : t('Exit')}</button>
              </>
            )}
          </div>
        </div>
      )}

      {sessionRuns && sessionRuns.length > 0 && (
        <div className="tr-runs-wrap">
          <table className="tr-runs">
            <caption>🏁 {t('Runs this session')}</caption>
            <thead><tr><th>#</th><th>{t('Time')}</th><th>{t('Net')}</th><th>{t('Gross')}</th><th>{t('Acc')}</th><th>{t('Grade')}</th><th>{t('Words')}</th><th>{t('Errors')}</th><th>{t('Length')}</th><th>{t('Mode')}</th></tr></thead>
            <tbody>
              {sessionRuns.map((r, i) => ({ r, n: i + 1 })).reverse().map(({ r, n }) => (
                <tr key={n}>
                  <td>{n}</td>
                  <td>{fmtTime(r.ts, true)}</td>
                  <td className="tr-runs-net">{r.netWpm}</td>
                  <td>{r.grossWpm ?? '—'}</td>
                  <td>{r.accuracy}%</td>
                  <td>{r.grade || '—'}</td>
                  <td>{r.words ?? '—'}</td>
                  <td>{r.errors ?? '—'}</td>
                  <td>{r.durationMs ? t('{n}s', { n: Math.round(r.durationMs / 1000) }) : '—'}</td>
                  <td>{r.mode || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}

// On-screen keyboard: the layout's three letter rows plus space, with the next key lit (and Shift
// when the next character needs it).
function OnScreenKeyboard({ layout, next }) {
  const k = keyFor(next, layout);
  const rows = LAYOUTS[layout].rows;
  return (
    <div className="tr-osk" aria-hidden="true">
      {rows.map((row, r) => (
        <div key={r} className="tr-osk-row" style={{ paddingInlineStart: r * 14 }}>
          {r === 2 && <span className={`tr-osk-key wide${k?.shift ? ' next' : ''}`}>⇧</span>}
          {[...row].map((ch, c) => <span key={c} className={`tr-osk-key${k && k.row === r && k.col === c ? ' next' : ''}${r === 1 && (c === 3 || c === 6) ? ' home' : ''}`}>{ch}</span>)}
        </div>
      ))}
      <div className="tr-osk-row"><span className={`tr-osk-key space${k?.space ? ' next' : ''}`}>{t('space')}</span></div>
    </div>
  );
}

// One option tile in the typing sidebar: icon, label, and a small caption naming the current
// state — a plain on/off for toggles, the active mode for tri-state cycle tiles.
function Tile({ icon, label, state, on, onClick, title, disabled }) {
  return (
    <button type="button" className={`tt-tile${on ? ' on' : ''}`} title={title} aria-pressed={!!on}
      onClick={onClick} disabled={disabled}>
      <span className="tt-ico" aria-hidden="true">{icon}</span>
      <span className="tt-txt">
        <span className="tt-lbl">{label}</span>
        <span className="tt-state">{state}</span>
      </span>
    </button>
  );
}

function Stat({ v, l, hero }) {
  return (
    <div className={`tr-stat${hero ? ' tr-stat-hero' : ''}`}>
      <span className="tr-v">{v}</span>
      <span className="tr-l">{l}</span>
    </div>
  );
}

// Long runs: the same run cut into halves / thirds / quarters — each part's own net, gross,
// accuracy and grade — plus how well the pace held from the first part to the last.
function RunSplits({ trend, secs }) {
  const options = splitsFor(secs);
  const [n, setN] = useState(options[0] || 2);
  const sp = options.length ? splitRun(trend, options.includes(n) ? n : options[0]) : null;
  if (!sp) return null;
  const name = { 2: t('Halves'), 3: t('Thirds'), 4: t('Quarters') };
  return (
    <div className="tr-splits">
      <div className="tr-splits-head">
        {options.map((k) => (
          <button key={k} type="button" className={k === n ? 'toggle-on' : ''} aria-pressed={k === n} onClick={() => setN(k)}>{name[k]}</button>
        ))}
        <span className={`tr-split-diff g-${sp.diffGrade}`} title={t("Pace held: last part's net WPM against the first's. Within 5% (or faster) is an A.")}>
          {t('Pace held')} <b>{sp.diffGrade}</b> ({sp.diffPct > 0 ? '+' : ''}{sp.diffPct}%)
        </span>
      </div>
      <table className="tr-splits-table">
        <thead><tr><th>{t('Part')}</th><th>{t('Net')}</th><th>{t('Gross')}</th><th>{t('Acc')}</th><th>{t('Grade')}</th></tr></thead>
        <tbody>
          {sp.parts.map((p, i) => (
            <tr key={i}><td>{i + 1}</td><td>{p.net}</td><td>{p.gross}</td><td>{p.acc}%</td><td className={`g-${p.grade}`}>{p.grade}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Monkeytype-style results chart: raw (gross), effective (net) and burst WPM over the run, with
// accuracy overlaid on a 0–100 scale. Move the mouse (or finger) across it to inspect the exact
// values at any moment of the run.
function RunChart({ trend: raw, sprintSecs = 5 }) {
  const [hover, setHover] = useState(null); // nearest sample index
  const svgRef = useRef(null);
  if (!raw || raw.length < 3) return null;
  const sp = windowSeries(raw, sprintSecs);
  const trend = raw.map((p, i) => ({ ...p, sprint: sp[i] }));
  const W = 760;
  const H = 210;
  const PAD = { l: 38, r: 12, t: 12, b: 20 };
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const maxT = trend[trend.length - 1].t || 1;
  const maxW = Math.max(60, ...trend.map((p) => Math.max(p.gross || 0, p.net || 0, p.burst || 0, p.sprint))) * 1.06;
  const x = (sec) => PAD.l + (sec / maxT) * iw;
  const yW = (v) => PAD.t + ih - Math.min(1, Math.max(0, v) / maxW) * ih;
  const yA = (v) => PAD.t + ih - (Math.min(100, v) / 100) * ih;
  const path = (key, yFn) => trend.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${yFn(p[key] || 0).toFixed(1)}`).join(' ');
  const wStep = maxW > 240 ? 100 : maxW > 120 ? 50 : 25;
  const wTicks = [];
  for (let v = wStep; v < maxW; v += wStep) wTicks.push(v);

  function onMove(e) {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const at = ((e.clientX - r.left) / r.width * W - PAD.l) / iw * maxT;
    let best = 0;
    for (let i = 1; i < trend.length; i++) if (Math.abs(trend[i].t - at) < Math.abs(trend[best].t - at)) best = i;
    setHover(best);
  }
  const h = hover != null ? trend[hover] : null;

  return (
    <div className="tr-chart-wrap">
      <svg
        ref={svgRef}
        className="tr-chart"
        viewBox={`0 0 ${W} ${H}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        onTouchMove={(e) => e.touches[0] && onMove(e.touches[0])}
      >
        {wTicks.map((v) => (
          <g key={v}>
            <line className="trch-grid" x1={PAD.l} x2={W - PAD.r} y1={yW(v)} y2={yW(v)} />
            <text className="trch-label" x={PAD.l - 6} y={yW(v) + 3} textAnchor="end">{v}</text>
          </g>
        ))}
        <text className="trch-label" x={PAD.l} y={H - 6}>{t('{n}s', { n: 0 })}</text>
        <text className="trch-label" x={W - PAD.r} y={H - 6} textAnchor="end">{t('{n}s', { n: Math.round(maxT) })}</text>
        <path d={path('burst', yW)} className="trend-burst" />
        <path d={path('gross', yW)} className="trend-gross" />
        <path d={path('net', yW)} className="trend-net" />
        <path d={path('sprint', yW)} className="trend-sprint" />
        <path d={path('acc', yA)} className="trend-acc" />
        {h && (
          <g>
            <line className="trch-cursor" x1={x(h.t)} x2={x(h.t)} y1={PAD.t} y2={PAD.t + ih} />
            <circle className="trch-dot dot-burst" cx={x(h.t)} cy={yW(h.burst || 0)} r={3} />
            <circle className="trch-dot dot-gross" cx={x(h.t)} cy={yW(h.gross || 0)} r={3} />
            <circle className="trch-dot dot-net" cx={x(h.t)} cy={yW(h.net || 0)} r={3} />
            <circle className="trch-dot dot-sprint" cx={x(h.t)} cy={yW(h.sprint)} r={3} />
          </g>
        )}
      </svg>
      <div className="tr-chart-legend">
        <span className="lg lg-net">{t('effective')} {h ? Math.round(h.net) : ''}</span>
        <span className="lg lg-gross">{t('raw')} {h ? Math.round(h.gross) : ''}</span>
        <span className="lg lg-sprint" title={t('Net WPM over the trailing window set by the slider above')}>{t('{n}s sprint', { n: sprintSecs })} {h ? Math.round(h.sprint) : ''}</span>
        <span className="lg lg-burst">{t('burst')} {h ? Math.round(h.burst || 0) : ''}</span>
        <span className="lg lg-acc">{t('accuracy')} {h ? `${fmtNum(h.acc, 0, 0)}%` : ''}</span>
        <span className="lg lg-t">{h ? t('at {n}s', { n: fmtNum(h.t, 1, 1) }) : t('hover to inspect')}</span>
      </div>
    </div>
  );
}

// Tiny live trendline: gross WPM, net (effective) WPM, and accuracy over the run.
function Trend({ trend: raw, sprintSecs = 5 }) {
  if (raw.length < 2) return <div className="tr-trend tr-trend-empty" />;
  const sp = windowSeries(raw, sprintSecs);
  const trend = raw.map((p, i) => ({ ...p, sprint: sp[i] }));
  const W = 600, H = 54;
  const maxT = trend[trend.length - 1].t || 1;
  const maxW = Math.max(40, ...trend.map((p) => Math.max(p.gross, p.net, p.sprint)));
  const line = (key, scaleMax) =>
    trend
      .map((p, i) => `${i ? 'L' : 'M'} ${((p.t / maxT) * W).toFixed(1)} ${(H - Math.min(1, p[key] / scaleMax) * H).toFixed(1)}`)
      .join(' ');
  return (
    <svg className="tr-trend" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" title={t('WPM · effective WPM · accuracy')}>
      <path d={line('gross', maxW)} className="trend-gross" />
      <path d={line('net', maxW)} className="trend-net" />
      <path d={line('sprint', maxW)} className="trend-sprint" />
      <path d={line('acc', 100)} className="trend-acc" />
    </svg>
  );
}
