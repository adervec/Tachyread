// Live "how is the user reading right now" classifier. Every position change notes its input
// source (auto tick, word/line/para step, page, scroll advance, jump); the current mode is the
// majority source over a trailing window (ties → the newest), so one stray arrow-key press amid
// scrolling doesn't flap the label. States that aren't advancement events — peeking, read-aloud,
// auto-play — override live, since they describe the present, not the recent past.

import { t } from '../i18n.js';

export const WINDOW_MS = 10000;
const CAP = 60;

export const MODES = {
  peek: { icon: '👀', label: t('peeking'), hint: t('Previewing elsewhere — the progress tick is not moving') },
  listen: { icon: '🔊', label: t('listening'), hint: t('Read-aloud (TTS) is driving the pace') },
  auto: { icon: '⏩', label: t('auto'), hint: t('Auto-advance (word/line player) is driving the pace') },
  speak: { icon: '🎤', label: t('following your voice'), hint: t('Follow my voice: the text moves as you read aloud (speech recognition)') },
  word: { icon: '🔤', label: t('word-by-word'), hint: t('Stepping one word at a time') },
  line: { icon: '↩️', label: t('line-by-line'), hint: t('Advancing a line at a time') },
  para: { icon: '📃', label: t('by paragraph'), hint: t('Hopping paragraph to paragraph') },
  page: { icon: '📄', label: t('by page'), hint: t('Paging through the text') },
  scroll: { icon: '📜', label: t('scroll-reading'), hint: t('Scrolling the pane; text passing the top edge counts as read') },
  jump: { icon: '🧭', label: t('navigating'), hint: t('Jumping around (ToC / Find / clicks) — not counted as reading') },
  idle: { icon: '💤', label: t('idle'), hint: t('No reading activity in the last few seconds') },
};

export function createModeDetector(getWindowMs = () => WINDOW_MS) {
  const events = []; // {kind, ts}
  let lastTouch = 0; // last generic in-tab activity (clicks/keys/scroll) — holds off idle, votes for nothing

  function note(kind, now = Date.now()) {
    events.push({ kind: MODES[kind] ? kind : 'jump', ts: now });
    if (events.length > CAP) events.shift();
  }

  // Generic activity keep-alive: ANY in-tab interaction (a click, a keypress, a wheel tick, a pane
  // toggle) resets the idle clock without entering the mode vote — you're clearly THERE, even if
  // no reading position moved. The label keeps whatever you were last doing.
  function touch(now = Date.now()) {
    lastTouch = now;
  }

  function current({ playing = false, listening = false, peeking = false, now = Date.now() } = {}) {
    if (peeking) return 'peek';
    if (listening) return 'listen';
    if (playing) return 'auto';
    // Not playing → stale 'auto' ticks describe the player that just stopped, not the user.
    const cutoff = now - getWindowMs();
    const win = events.filter((e) => e.ts >= cutoff && e.kind !== 'auto');
    if (!win.length) {
      // No advancement events in the window — but recent generic activity still holds off idle,
      // carrying the last known mode label (or plain navigation when there's no history at all).
      if (lastTouch >= cutoff) {
        for (let i = events.length - 1; i >= 0; i--) if (events[i].kind !== 'auto') return events[i].kind;
        return 'jump';
      }
      return 'idle';
    }
    const counts = new Map();
    for (const e of win) counts.set(e.kind, (counts.get(e.kind) || 0) + 1);
    let best = win[win.length - 1].kind;
    let bestN = counts.get(best);
    for (let i = win.length - 1; i >= 0; i--) {
      const n = counts.get(win[i].kind);
      if (n > bestN) { best = win[i].kind; bestN = n; }
    }
    return best;
  }

  // Epoch-ms when the current activity drains to idle (newest non-auto event OR generic touch,
  // + WINDOW_MS), or null when there's nothing live — drives the mode chip's draining underline.
  function idleAt(now = Date.now()) {
    const win = getWindowMs();
    const cutoff = now - win;
    let ref = lastTouch >= cutoff ? lastTouch : null;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].kind === 'auto') continue;
      if (events[i].ts >= cutoff) ref = Math.max(ref ?? 0, events[i].ts);
      break;
    }
    return ref != null ? ref + win : null;
  }

  return { note, touch, current, idleAt };
}
