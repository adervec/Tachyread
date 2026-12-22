// Reading-efficiency tracker.
//
// The old model equated "WPM" with the slider setpoint and counted every forward step as a
// word read. That misrepresents real reading. This tracker measures how efficiently a
// document is actually read by classifying every change of reading position and accounting
// active time honestly:
//
//   • Idle / background: time only accrues between position changes, capped per gap, and not
//     at all while the tab is hidden — so leaving the reader open does not inflate anything.
//   • Reading (auto-play or manual line-by-line): contiguous forward motion at a human pace
//     marks words read and counts toward speed.
//   • Skips (major forward jumps, TOC/Find/Go-to, or holding a key to blow past text faster
//     than a person could read): the spanned words are NOT marked read and add no speed.
//   • Re-reading (small backward then forward over the same words): adds active time but no
//     new coverage, so the session's net rate drops the way real re-reading lowers efficiency.
//   • Revisiting a far section then returning: the forward frontier is preserved, so resuming
//     is not mistaken for a skip of unread material.
//
// Two headline numbers fall out: a live "recent WPM" (eyes pace over a sliding window) and a
// "session/lifetime WPM" (unique new words read per active minute = reading efficiency). A
// per-word WPM trace + read mask back the coverage stat and the mountain-graph trendline.
import { t } from '../i18n.js';

const DEFAULT_IDLE_CAP_MS = 60000; // max active time credited to a single gap between moves.
// The cap is the AFK guard: a bathroom break can't tank WPM, because only this much of the gap is
// credited as active reading. Configurable (Application Settings → idle grace) via getIdleCapMs —
// slow line-by-line readers need a generous grace or every thoughtful pause reads as idle.
const SKIP_WORDS = 50; // forward jump larger than this (when not contiguous) is a skip
// Scroll-to-read accounting. Scroll reading inverts the timing model: the user reads the visible
// pane for a while (the dwell), THEN scrolls what they finished past the top edge in a burst of
// frame-sized advances. Per-move classification would see a skim (many words, tiny gaps) preceded
// by capped idle — so scroll advances aggregate into one "gesture" credited at the dwell pace.
const SCROLL_DWELL_CAP_MS = 180000; // a screenful can legitimately take this long to read (scrolling is bursty)
const SCROLL_GESTURE_GAP_MS = 600; // a pause this long between advances = the gesture ended
// A gesture claiming a faster sustained pace than this is a fling past unread text, not reading —
// without it, "read 45s, then fling 700 words" blends into a plausible-looking wpm and the whole
// flung span earns reading credit. Flings keep coverage (scroll contract) but no pace/efficiency.
const SCROLL_MAX_WPM = 900;
// Live-readout behaviour between scroll gestures. A gesture's event ages out of the 30s window
// during the (longer) dwell that follows it, which would read as 0 wpm mid-read — so the last
// committed gesture's pace is held while a dwell is plausibly still reading toward the next one.
const SCROLL_HOLD_MS = 180000;
// An in-flight gesture is only counted in the live readout once this many words have crossed —
// the first frames of a scroll pair a full dwell with a handful of words and read as ~5 wpm.
const SCROLL_LIVE_MIN_WORDS = 8;
const REVISIT_WORDS = 50; // backward jump larger than this is a far revisit, not a re-read
const WINDOW_MS = 30000; // sliding window for the live "recent WPM"
// Scroll reading arrives in irregular bursts (long dwell, then a burst of advances), so its live
// readout averages over a much longer window than continuous reading — otherwise the number whips
// around with every screenful.
const SCROLL_WINDOW_MS = 120000;
const MIN_MS_PER_WORD = 25; // faster than this (~2400 wpm) over a multi-word move = skim/skip
// No human reads above this — anything faster is a skim, a fling, or corrupt timing data. It is
// filtered EVERYWHERE: per-word paces above it are never recorded, and every derived readout
// (recent/session/lifetime WPM, aggregates) clamps to it.
export const MAX_REAL_WPM = 2000;
// Regression awareness: a backward saccade of ≤ this many words is a "short" regression — the kind
// that is frequently a habitual twitch rather than a deliberate comprehension repair, and the main
// target of regression-reduction training. Longer backward jumps usually mean genuine re-analysis.
const SHORT_REGRESSION = 2;
const REG_CAP = 400; // max recent regression events retained (session-only)

// LOCAL calendar day (not UTC) — daily buckets label the user's own activity, and consumers
// (Statistics "today", the reading-streak counter) anchor on local midnight. A UTC key rolled the
// day over at the wrong time and broke streaks for anyone not on UTC (e.g. a morning read in
// UTC+5:30 got bucketed under the previous UTC day, so "today" never counted → streak short by 1).
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin);
}

// ── bit-packed read-mask (de)serialization ──────────────────────────────────
function encodeMask(mask) {
  const bytes = new Uint8Array(Math.ceil(mask.length / 8));
  for (let i = 0; i < mask.length; i++) if (mask[i]) bytes[i >> 3] |= 1 << (i & 7);
  return toBase64(bytes);
}
function decodeMask(b64, wordCount) {
  const mask = new Uint8Array(wordCount);
  if (!b64) return mask;
  try {
    const bin = atob(b64);
    for (let i = 0; i < wordCount; i++) if ((bin.charCodeAt(i >> 3) || 0) & (1 << (i & 7))) mask[i] = 1;
  } catch {
    /* corrupt → fresh */
  }
  return mask;
}

// ── per-word WPM trace (Uint16, little-endian) ──────────────────────────────
function encodeWpm(arr) {
  const bytes = new Uint8Array(arr.length * 2);
  for (let i = 0; i < arr.length; i++) {
    bytes[i * 2] = arr[i] & 0xff;
    bytes[i * 2 + 1] = (arr[i] >> 8) & 0xff;
  }
  return toBase64(bytes);
}
function decodeWpm(b64, wordCount) {
  const arr = new Uint16Array(wordCount);
  if (!b64) return arr;
  try {
    const bin = atob(b64);
    for (let i = 0; i < wordCount; i++) arr[i] = (bin.charCodeAt(i * 2) || 0) | ((bin.charCodeAt(i * 2 + 1) || 0) << 8);
  } catch {
    /* corrupt → fresh */
  }
  return arr;
}

// ── per-paragraph first-read timestamp trace (Uint32 seconds since epoch, little-endian) ──
// Tracking the reading timeline per PARAGRAPH rather than per word keeps it ~50-100× smaller (a few
// KB/book vs hundreds): one timestamp per paragraph instead of per word.
function encodeU32(arr) {
  const bytes = new Uint8Array(arr.length * 4);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] >>> 0;
    bytes[i * 4] = v & 0xff; bytes[i * 4 + 1] = (v >>> 8) & 0xff;
    bytes[i * 4 + 2] = (v >>> 16) & 0xff; bytes[i * 4 + 3] = (v >>> 24) & 0xff;
  }
  return toBase64(bytes);
}
function decodeU32(b64, n) {
  const arr = new Uint32Array(n);
  if (!b64) return arr;
  try {
    const bin = atob(b64);
    for (let i = 0; i < n; i++) {
      arr[i] = (((bin.charCodeAt(i * 4) || 0)) | ((bin.charCodeAt(i * 4 + 1) || 0) << 8)
        | ((bin.charCodeAt(i * 4 + 2) || 0) << 16) | ((bin.charCodeAt(i * 4 + 3) || 0) << 24)) >>> 0;
    }
  } catch {
    /* corrupt → fresh */
  }
  return arr;
}

function popcount(mask) {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
  return n;
}

// ── per-word read-SOURCE trace: HOW each word was first read ────────────────
// Sources change rarely along the text, so run-length encoding ((value, count16) triples) keeps a
// whole book to a few hundred bytes instead of one byte per word.
const SESSION_GAP_MS = 5 * 60000; // a pause longer than this starts a new reading session
const MAX_SESSIONS = 300;
export const READ_SRC = { auto: 1, word: 2, line: 3, para: 4, page: 5, scroll: 6, listen: 7, speak: 8, typing: 9, marked: 10 };
export const READ_SRC_INFO = {
  1: { label: t('auto-play'), color: '#5e60ce' },
  2: { label: t('word-by-word'), color: '#3a86ff' },
  3: { label: t('line-by-line'), color: '#2a9d8f' },
  4: { label: t('by paragraph'), color: '#90be6d' },
  5: { label: t('by page'), color: '#f4a261' },
  6: { label: t('scroll-reading'), color: '#e76f51' },
  7: { label: t('listening (TTS)'), color: '#b5179e' },
  8: { label: t('speaking'), color: '#ff5c8a' },
  9: { label: t('typing'), color: '#ffd166' },
  10: { label: t('marked read'), color: '#8d99ae' },
};
function encodeRuns(arr) {
  const bytes = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let n = 1;
    while (i + n < arr.length && arr[i + n] === v && n < 0xffff) n++;
    bytes.push(v & 0xff, n & 0xff, (n >> 8) & 0xff);
    i += n;
  }
  return toBase64(Uint8Array.from(bytes));
}
function decodeRuns(b64, count) {
  const arr = new Uint8Array(count);
  if (!b64) return arr;
  try {
    const bin = atob(b64);
    let i = 0;
    for (let p = 0; p + 2 < bin.length && i < count; p += 3) {
      const v = bin.charCodeAt(p);
      const n = bin.charCodeAt(p + 1) | (bin.charCodeAt(p + 2) << 8);
      if (v) for (let k = 0; k < n && i + k < count; k++) arr[i + k] = v;
      i += n;
    }
  } catch { /* corrupt → fresh */ }
  return arr;
}

export function createReadingTracker({ wordCount, maskB64 = '', wpmB64 = '', srcB64 = '', lifetimeActiveMs = 0, daily = [], sessions: savedSessions = [], paragraphStarts = [], paraTsB64 = '', getIdleCapMs = () => DEFAULT_IDLE_CAP_MS, getAttention = () => null } = {}) {
  const mask = decodeMask(maskB64, wordCount); // 1 = read (cumulative, all sessions)
  const wpm = decodeWpm(wpmB64, wordCount); // per-word recorded reading pace
  const srcTrace = decodeRuns(srcB64, wordCount); // per-word READ_SRC code — how it was FIRST read
  // Paragraph-resolution reading timeline: first-read clock time per paragraph (0 = unread).
  const paraStart = paragraphStarts && paragraphStarts.length ? paragraphStarts : [0];
  const paraCount = paraStart.length;
  const paraTs = decodeU32(paraTsB64, paraCount);
  const sessionMask = new Uint8Array(wordCount); // words touched this session (transient)
  let readCount = popcount(mask);
  // "Free" words: ticked read (ToC checkbox, section scan, edition catch-up) with no time and no pace —
  // read elsewhere, maybe years ago. They count for coverage but NOT for WPM (which would otherwise
  // spike: words with no minutes). Actually reading one later turns it into normal reading.
  // Typed-through text is the same: covered, but the tracker has no reading time for it.
  const MARKED = READ_SRC.marked, TYPED = READ_SRC.typing;
  const isFree = (i) => mask[i] === 1 && (srcTrace[i] === MARKED || srcTrace[i] === TYPED) && !wpm[i];
  let freeCount = 0;
  for (let i = 0; i < wordCount; i++) if (isFree(i)) freeCount++;
  let sessionNewWords = 0;
  let sessionActiveMs = 0;
  let lifetimeMs = lifetimeActiveMs;
  let lastTs = null;
  let hidden = false;
  let dirty = false;
  let regressionCount = 0; // session-only: backward saccades over already-read text
  let shortRegressions = 0; // of those, jumps of ≤ SHORT_REGRESSION words
  let longRegressions = 0;
  const regress = []; // capped recent regressions: {at, back, ms, ts}
  const events = []; // {ts, processed, activeMs}
  // Per day: words + active ms, and the part of that read ALOUD (sw/sms — speaking pace is far slower
  // than reading, so pace estimates can set it aside instead of being dragged down by it).
  // Also per day: `hr` {localHour: words} — WHEN you read — and `by` {method: words} — HOW (auto-play,
  // scroll, line-by-line, aloud…; READ_SRC names, 'other' for untagged moves). Both feed the cowork
  // snapshot so an agent can see time-of-day and reading-method patterns.
  const dayMap = new Map(daily.map((d) => [d.date, { date: d.date, words: d.words || 0, ms: d.ms || 0, sw: d.sw || 0, sms: d.sms || 0, hr: { ...(d.hr || {}) }, by: { ...(d.by || {}) }, rg: d.rg || 0 }]));
  // Reading SESSIONS: stretches of real reading with no gap over SESSION_GAP_MS — start/end, words,
  // active ms and words by method. Capped; persisted with the read state and the file record.
  const sessions = (savedSessions || []).map((x) => ({ ...x, by: { ...(x.by || {}) } }));

  function noteSession(words, ms, method) {
    const now = Date.now();
    const cur = sessions[sessions.length - 1];
    if (cur && now - cur.end <= SESSION_GAP_MS) {
      cur.end = now; cur.words += words; cur.ms += ms;
      if (words) cur.by[method] = (cur.by[method] || 0) + words;
    } else if (words > 0) {
      sessions.push({ start: now - ms, end: now, words, ms, by: { [method]: words } });
      if (sessions.length > MAX_SESSIONS) sessions.shift();
    }
  }
  function bumpDay(words, ms, aloud = false, method = '', live = true) {
    const d = today();
    const cur = dayMap.get(d) || { date: d, words: 0, ms: 0, sw: 0, sms: 0, hr: {}, by: {} };
    cur.words += words;
    cur.ms += ms;
    if (aloud) { cur.sw = (cur.sw || 0) + words; cur.sms = (cur.sms || 0) + ms; }
    if (words > 0) {
      const h = new Date().getHours();
      cur.hr = { ...(cur.hr || {}), [h]: ((cur.hr || {})[h] || 0) + words };
      const m = READ_SRC[method] ? method : 'other';
      cur.by = { ...(cur.by || {}), [m]: ((cur.by || {})[m] || 0) + words };
    }
    dayMap.set(d, cur);
    if (live) noteSession(words, ms, READ_SRC[method] ? method : 'other'); // imputed time (credit at a pace) isn't a session
  }

  function paraLowerBound(x) { // first paragraph index whose start >= x
    let lo = 0, hi = paraCount;
    while (lo < hi) { const m = (lo + hi) >> 1; if (paraStart[m] < x) lo = m + 1; else hi = m; }
    return lo;
  }
  // Stamp the first-read time onto every paragraph overlapping the forward span [from,to). Only sets
  // unstamped paragraphs, so re-reading never rewrites when a paragraph was first reached.
  function stampParas(from, to, nowMs) {
    if (to <= from) return;
    const ts = Math.floor(nowMs / 1000);
    let i = Math.max(0, paraLowerBound(from + 1) - 1); // paragraph containing `from`
    for (; i < paraCount && paraStart[i] < to; i++) if (!paraTs[i]) { paraTs[i] = ts; dirty = true; }
  }

  // Mark [from,to) as read at the given pace; record per-word wpm + session flag + first-read source.
  // Returns { added: newly covered words, fresh: added + ticked-only words now actually read (these
  // count as today's reading and toward WPM, though coverage already had them) }.
  function markReading(from, to, pace, srcCode = 0) {
    let added = 0, unfreed = 0;
    for (let i = Math.max(0, from); i < Math.min(wordCount, to); i++) {
      if (!mask[i]) {
        mask[i] = 1;
        added++;
      } else if (isFree(i)) {
        unfreed++;
        freeCount--;
        srcTrace[i] = 0; // it was only ticked — record how it was really read
      }
      if (pace > 0 && pace <= MAX_REAL_WPM) wpm[i] = pace; // impossible paces are noise, not reading
      if (srcCode && !srcTrace[i]) srcTrace[i] = srcCode; // how it was FIRST read; re-reads keep it
      sessionMask[i] = 1;
    }
    return { added, fresh: added + unfreed };
  }

  function trim(now) {
    const cutoff = now - SCROLL_WINDOW_MS; // keep events for the longest window; recentWpm sub-filters
    while (events.length && events[0].ts < cutoff) events.shift();
  }

  // ── attention: the pointer moving over still text is evidence of reading ──
  // Without it a pause is credited only up to a cap (idle grace, or the scroll dwell cap), so a long
  // read of one screen is under-counted. Each noteAttention ping (the caller filters by distance
  // moved) vouches for up to holdMs of the time before it; the vouched time, at most maxMs per
  // pause, may lift the cap. getAttention() returns { holdMs, maxMs }, or null when switched off.
  let attnMs = 0, attnTs = null; // vouched time since lastTs, and the last ping
  function attended(now) {
    const a = getAttention();
    return a && attnTs != null ? Math.min(a.maxMs, attnMs + Math.min(Math.max(0, now - attnTs), a.holdMs)) : 0;
  }
  // The credited part of the pause since lastTs; clears the pings (the caller moves lastTs).
  function takeGap(now, cap) {
    const raw = Math.max(0, now - lastTs);
    const g = Math.min(raw, Math.max(Math.min(raw, cap), attended(now)));
    attnMs = 0; attnTs = null;
    return g;
  }
  function noteAttention(now = Date.now()) {
    const a = getAttention();
    if (!a || hidden || lastTs == null) return;
    attnMs += Math.min(Math.max(0, now - (attnTs ?? lastTs)), a.holdMs);
    attnTs = now;
  }
  // A pause that ends with no move at all (the tab is hidden, the document closed): credit what
  // the pings vouched for as reading time with no words. Never the unvouched cap.
  function settleAttention(now = Date.now()) {
    if (attnTs == null || hidden || lastTs == null) return;
    const ms = Math.min(Math.max(0, now - lastTs), attended(now));
    attnMs = 0; attnTs = null; lastTs = now;
    if (ms <= 0) return;
    sessionActiveMs += ms;
    lifetimeMs += ms;
    bumpDay(0, ms, false, lastScroll ? 'scroll' : '');
    events.push({ ts: now, processed: 0, activeMs: ms });
    dirty = true;
  }

  function recordMove(prev, next, now = Date.now(), srcKind = '') {
    if (next === prev || prev == null || next == null) {
      attnMs = 0; attnTs = null;
      lastTs = now;
      return;
    }
    let activeMs = 0;
    if (lastTs != null && !hidden) activeMs = takeGap(now, getIdleCapMs());
    lastTs = now;
    if (hidden) return;

    const d = next - prev;
    let processed = 0;
    let newWords = 0, freshWords = 0;

    if (d > 0) {
      const msPerWord = activeMs > 0 ? activeMs / d : Infinity;
      const isSkim = d <= SKIP_WORDS && activeMs > 0 && msPerWord < MIN_MS_PER_WORD;
      if (d <= SKIP_WORDS && !isSkim) {
        const pace = activeMs > 0 ? Math.round((60000 * d) / activeMs) : 0;
        const r = markReading(prev, next, pace, READ_SRC[srcKind] || 0);
        newWords = r.added; freshWords = r.fresh;
        processed = d;
      }
    } else {
      const back = -d;
      if (back <= REVISIT_WORDS) {
        processed = back; // re-read: eyes pace only
        // Regression bookkeeping (a near backward move over text just read). Classify by distance.
        regressionCount++;
        { const d = today(); const cur = dayMap.get(d) || { date: d, words: 0, ms: 0, sw: 0, sms: 0, hr: {}, by: {}, rg: 0 }; cur.rg = (cur.rg || 0) + 1; dayMap.set(d, cur); } // per-day backtracks (persisted)
        if (back <= SHORT_REGRESSION) shortRegressions++;
        else longRegressions++;
        regress.push({ at: next, back, ms: activeMs, ts: now });
        if (regress.length > REG_CAP) regress.shift();
      }
    }

    sessionActiveMs += activeMs;
    lifetimeMs += activeMs;
    sessionNewWords += freshWords;
    readCount += newWords;
    if (activeMs > 0 || freshWords > 0) bumpDay(freshWords, activeMs, srcKind === 'speak', srcKind);
    if (activeMs > 0 || processed > 0) events.push({ ts: now, processed, activeMs });
    trim(now);
    dirty = true;
  }

  // ── scroll-to-read gesture aggregation ─────────────────────────────────────
  let scrollPend = null; // { from, to, ms } — the in-flight gesture (span + accrued dwell)
  let lastScroll = null; // { ts, pace } of the last committed gesture, for the between-dwells hold

  // Commit the aggregated gesture: the span is credited as read at the dwell pace, unless the
  // implied pace exceeds SCROLL_MAX_WPM — then it's coverage only (matching the mode's "whatever
  // passes the top edge counts as read" contract) with no pace/efficiency credit. A dwell followed
  // by a fling forfeits that dwell's read credit: the tracker can't tell which words were read.
  function commitScroll(now = Date.now()) {
    const g = scrollPend;
    scrollPend = null;
    if (!g) return;
    const d = g.to - g.from;
    const ms = g.ms;
    let newWords = 0, freshWords = 0;
    let processed = 0;
    if (d > 0) {
      if (ms > 0 && (60000 * d) / ms <= SCROLL_MAX_WPM) {
        const pace = Math.round((60000 * d) / ms);
        const r = markReading(g.from, g.to, pace, READ_SRC.scroll);
        newWords = r.added; freshWords = r.fresh;
        stampParas(g.from, g.to, now);
        processed = d;
        lastScroll = { ts: now, pace };
      } else {
        markRangeRead(g.from, g.to, 'scroll'); // fling: covered, not "read at a pace"
        lastScroll = { ts: now, pace: 0 }; // a fling honestly zeroes the live readout
      }
    }
    sessionActiveMs += ms;
    lifetimeMs += ms;
    sessionNewWords += freshWords;
    readCount += newWords;
    if (ms > 0 || freshWords > 0) bumpDay(freshWords, ms, false, 'scroll');
    if (ms > 0 || processed > 0) events.push({ ts: now, processed, activeMs: ms });
    trim(now);
    dirty = true;
  }

  // Record one scroll-mode frontier advance (forward only). Frame-sized advances chain into the
  // current gesture; a real pause commits it. The pane's two scroll signals (line-granular and
  // word-interpolated) can race within a frame and report overlapping/stale frontiers — those
  // extend or no-op rather than splitting the gesture (a split would re-count the overlap).
  function noteScrollAdvance(prev, next, now = Date.now()) {
    const prevTs = lastTs;
    const gap = prevTs != null && !hidden ? takeGap(now, SCROLL_DWELL_CAP_MS) : 0;
    lastTs = now;
    if (hidden || prev == null || next == null || next <= prev) return;
    // Continuation = quick succession AND prev inside the gesture's covered span. A prev beyond
    // pend.to is a relocation (clicked ahead, then scrolled) — extending would credit the jump.
    if (scrollPend && gap <= SCROLL_GESTURE_GAP_MS && prev <= scrollPend.to) {
      if (next > scrollPend.to) { scrollPend.to = next; scrollPend.ms += gap; dirty = true; }
      return; // next <= pend.to: a stale overlapping report — nothing new to account
    }
    // Pause or relocation ended the previous gesture — it ended at its LAST advance (prevTs),
    // not now; stamping now would smear the event/hold timeline forward by a whole dwell.
    if (scrollPend) commitScroll(prevTs ?? now);
    scrollPend = { from: prev, to: next, ms: gap };
    dirty = true;
  }

  // Commit a gesture that ended without a successor (no scroll for a while). Called from the
  // polled readouts so pending credit lands without a timer.
  function flushScroll(now = Date.now()) {
    if (scrollPend && lastTs != null && now - lastTs > SCROLL_GESTURE_GAP_MS) commitScroll(lastTs);
  }

  // Mark a contiguous prefix [0, n) as read without crediting any time/pace. Used by book-group
  // catch-up: when a grouped edition resumes at another edition's further position, the coverage
  // mask is advanced to match the new cursor so "% read" stays consistent with "% position".
  function markPrefixRead(n) {
    const to = Math.min(wordCount, Math.max(0, n | 0));
    for (let i = 0; i < to; i++) {
      const was = isFree(i);
      if (!mask[i]) { mask[i] = 1; readCount++; }
      if (!srcTrace[i]) srcTrace[i] = MARKED;
      if (isFree(i) !== was) freeCount += was ? -1 : 1;
    }
    if (to > 0) dirty = true;
  }

  // Mark an arbitrary forward span [from,to) read for COVERAGE only — no active time, no pace, no
  // WPM/efficiency credit. Used when the user deliberately navigates forward (end of line/paragraph,
  // page down, a short forward jump) and counts that text as read. recordMove still runs alongside to
  // account dwell time honestly; this only ensures the spanned words show as read in "% read".
  // `srcKind` tags HOW ('line'/'page'/'typing'/…); untagged bulk credits read as 'marked'.
  function markRangeRead(from, to, srcKind = 'marked') {
    const a = Math.max(0, from | 0);
    const b = Math.min(wordCount, to | 0);
    const code = READ_SRC[srcKind] || READ_SRC.marked;
    for (let i = a; i < b; i++) {
      const was = isFree(i);
      if (!mask[i]) { mask[i] = 1; readCount++; sessionMask[i] = 1; }
      if (!srcTrace[i]) srcTrace[i] = code;
      if (isFree(i) !== was) freeCount += was ? -1 : 1;
    }
    // A ticked section wasn't read NOW (maybe years ago) — don't date its paragraphs to today.
    if (b > a) { if (code !== MARKED) stampParas(a, b, Date.now()); dirty = true; }
  }

  // Impute reading of a span's UNREAD words at a chosen pace: mark them read, tag their per-word wpm,
  // and credit the implied active time (words ÷ wpm) to lifetime + today — for finishing a section you
  // covered elsewhere at a known speed (e.g. the audiobook at 1.5×). Already-read words keep their real
  // recorded pace. Crediting the time is the point: it keeps lifetime WPM honest instead of spiking.
  function markRangeReadAtPace(from, to, pace, srcKind = 'marked') {
    const a = Math.max(0, from | 0);
    const b = Math.min(wordCount, to | 0);
    const p = Math.min(MAX_REAL_WPM, Math.max(1, Math.round(pace) || 1));
    let added = 0;
    for (let i = a; i < b; i++) {
      const was = isFree(i);
      if (!mask[i]) { mask[i] = 1; readCount++; wpm[i] = Math.min(65535, p); added++; }
      if (!srcTrace[i]) srcTrace[i] = READ_SRC[srcKind] || MARKED;
      if (isFree(i) !== was) freeCount += was ? -1 : 1;
    }
    if (added <= 0) return { added: 0, ms: 0 };
    const ms = Math.round((added / p) * 60000);
    lifetimeMs += ms;
    bumpDay(added, ms, srcKind === 'speak', srcKind, false);
    stampParas(a, b, Date.now());
    dirty = true;
    return { added, ms };
  }

  // Un-mark a span's coverage (the inverse of markRangeRead) — e.g. a ToC section credited as
  // "read on paper" being toggled back off. Clears the mask and per-word pace; session counters
  // are untouched (they record this session's activity, not coverage).
  function unmarkRangeRead(from, to) {
    const a = Math.max(0, from | 0);
    const b = Math.min(wordCount, to | 0);
    for (let i = a; i < b; i++) {
      if (isFree(i)) freeCount--;
      if (mask[i]) { mask[i] = 0; readCount--; }
      wpm[i] = 0;
      srcTrace[i] = 0;
      sessionMask[i] = 0;
    }
    if (b > a) dirty = true;
  }

  function setHidden(h, now = Date.now()) {
    if (h === hidden) return;
    if (h) { commitScroll(lastTs ?? now); settleAttention(now); } // don't let a pending gesture absorb hidden time
    hidden = h;
    if (!h) lastTs = now;
  }

  function recentWpm(now = Date.now()) {
    flushScroll(now);
    trim(now);
    // Scroll mode smooths over a 4× longer window (bursty gestures); continuous reading keeps 30s.
    const scrolling = !!scrollPend || (lastScroll && now - lastScroll.ts < SCROLL_HOLD_MS);
    const winCut = now - (scrolling ? SCROLL_WINDOW_MS : WINDOW_MS);
    let p = 0;
    let ms = 0;
    for (const e of events) {
      if (e.ts < winCut) continue;
      p += e.processed;
      ms += e.activeMs;
    }
    if (scrollPend) { // live scroll gesture: count as if committed now, for a live readout
      const d = scrollPend.to - scrollPend.from;
      if (d >= SCROLL_LIVE_MIN_WORDS && scrollPend.ms > 0 && (60000 * d) / scrollPend.ms <= SCROLL_MAX_WPM) {
        p += d;
        ms += scrollPend.ms;
      }
    }
    // The OPEN dwell since the last movement counts as active time with no new words (you're reading
    // the current word/screen right now). Without it the readout froze at its pre-pause value for the
    // whole window; with it a pause visibly drags the number down, capped at the idle grace (past
    // that you're AFK, which the mode chip reports as idle anyway).
    if (!scrolling && lastTs != null && !hidden && p > 0) {
      ms += Math.min(Math.max(0, now - lastTs), getIdleCapMs());
    }
    if (ms >= 400) return Math.min(MAX_REAL_WPM, Math.round((p / ms) * 60000));
    // Scroll mode between gestures: the window is empty while a long dwell is still reading
    // toward the next scroll — hold the last screenful's pace instead of flapping to 0.
    if (lastScroll && now - lastScroll.ts < SCROLL_HOLD_MS) return Math.min(MAX_REAL_WPM, lastScroll.pace);
    return 0;
  }

  // Live-readout metadata for the UI: the averaging window (seconds) and mode behind recentWpm().
  function recentWpmDetail(now = Date.now()) {
    const scrolling = !!(scrollPend || (lastScroll && now - lastScroll.ts < SCROLL_HOLD_MS));
    return { wpm: recentWpm(now), windowSecs: Math.round((scrolling ? SCROLL_WINDOW_MS : WINDOW_MS) / 1000), scrolling };
  }

  const wpmFrom = (words, ms) => (ms > 1000 ? Math.min(MAX_REAL_WPM, Math.round((words / ms) * 60000)) : 0);

  // Downsample the per-word trace into `cols` buckets for the mountain-graph trendline.
  // Each bucket: { wpm: avg read pace, readFrac, sessionFrac }.
  function sampleTrend(cols) {
    const out = new Array(cols);
    if (wordCount === 0) {
      for (let c = 0; c < cols; c++) out[c] = { wpm: 0, readFrac: 0, sessionFrac: 0 };
      return out;
    }
    for (let c = 0; c < cols; c++) {
      const a = Math.floor((c * wordCount) / cols);
      const b = Math.max(a + 1, Math.floor(((c + 1) * wordCount) / cols));
      let sum = 0;
      let read = 0;
      let sess = 0;
      let n = 0;
      for (let i = a; i < b && i < wordCount; i++) {
        n++;
        if (mask[i]) {
          read++;
          sum += wpm[i];
        }
        if (sessionMask[i]) sess++;
      }
      out[c] = {
        wpm: read ? sum / read : 0,
        readFrac: n ? read / n : 0,
        sessionFrac: n ? sess / n : 0,
      };
    }
    return out;
  }

  // Per-section stats for the TOC: fraction of [from,to) actually read + the average recorded
  // reading pace over the words that were read.
  function rangeStats(from, to) {
    const a = Math.max(0, Math.min(wordCount, from | 0));
    const b = Math.max(a, Math.min(wordCount, to | 0));
    let read = 0;
    let sum = 0;
    let paced = 0;
    for (let i = a; i < b; i++) {
      if (mask[i]) {
        read++;
        if (wpm[i]) { sum += wpm[i]; paced++; }
      }
    }
    const n = b - a;
    return { total: n, readWords: read, readFrac: n ? read / n : 0, wpm: paced ? Math.round(sum / paced) : 0 };
  }

  // Contiguous read runs within [from, to) as absolute [start, end) ranges — for transferring one
  // file's per-word read state onto a content-identical section of another file (edition overlap).
  function readRuns(from, to) {
    const a = Math.max(0, Math.min(wordCount, from | 0));
    const b = Math.max(a, Math.min(wordCount, to | 0));
    const runs = [];
    let s = -1;
    for (let i = a; i < b; i++) {
      if (mask[i]) { if (s < 0) s = i; }
      else if (s >= 0) { runs.push([s, i]); s = -1; }
    }
    if (s >= 0) runs.push([s, b]);
    return runs;
  }

  // Session regression summary. `ratePer100` is regressions per 100 words of forward progress this
  // session; `recent` is the newest-first list (each {at, back, ms, ts}) for a jump-to-spot report.
  function regressionStats() {
    return {
      count: regressionCount,
      short: shortRegressions,
      long: longRegressions,
      ratePer100: sessionNewWords > 0 ? (regressionCount / sessionNewWords) * 100 : 0,
      recent: regress.slice(-60).reverse(),
    };
  }
  function resetRegressions() {
    regressionCount = 0;
    shortRegressions = 0;
    longRegressions = 0;
    regress.length = 0;
  }

  // Regressions whose timestamp falls in the trailing window — a "burst" signal for attention.
  function recentRegressionCount(windowMs = 20000, now = Date.now()) {
    const cutoff = now - windowMs;
    let n = 0;
    for (let i = regress.length - 1; i >= 0; i--) {
      if (regress[i].ts < cutoff) break;
      n++;
    }
    return n;
  }

  // Coefficient of variation (std/mean) of recent per-move active dwell — a pace-instability signal.
  function recentPaceCv() {
    const xs = [];
    for (const e of events) if (e.activeMs > 0) xs.push(e.activeMs);
    if (xs.length < 3) return 0;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    if (mean <= 0) return 0;
    const variance = xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / xs.length;
    return Math.sqrt(variance) / mean;
  }

  // Start of the first unread run (skipped ranges excluded — their words are invisible to the scan).
  // If `fromIdx` already sits on a boundary, returns the NEXT one (wrapping), so repeated clicks
  // cycle through every read/unread boundary — the backfill tour of patchy sections.
  // ponytail: O(words × ranges) scan per click; interval-walk it if books get huge.
  function nextUnreadBoundary(fromIdx, ranges = []) {
    const inSkip = (i) => ranges.some((r) => i >= r.start && i < Math.max(r.start, r.end));
    const starts = [];
    let prevRead = true; // doc start counts as a boundary when word 0 is unread
    for (let i = 0; i < wordCount; i++) {
      if (inSkip(i)) continue; // skipped words neither open nor close a run
      const unread = !mask[i];
      if (unread && prevRead) starts.push(i);
      prevRead = !unread;
    }
    if (!starts.length) return -1;
    const atIdx = starts.findIndex((s) => Math.abs(s - fromIdx) <= 1);
    if (atIdx === -1) return starts[0];
    return starts[(atIdx + 1) % starts.length];
  }

  return {
    recordMove,
    noteScrollAdvance,
    noteAttention,
    settleAttention,
    setHidden,
    nextUnreadBoundary,
    markPrefixRead,
    markRangeRead,
    markRangeReadAtPace,
    unmarkRangeRead,
    recentWpm,
    recentWpmDetail,
    sampleTrend,
    rangeStats,
    readRuns,
    // First unread word AFTER the furthest word ever read — the "latest unread" jump target.
    frontierIndex: () => { for (let i = wordCount - 1; i >= 0; i--) if (mask[i]) return Math.min(wordCount - 1, i + 1); return 0; },
    regressionStats,
    resetRegressions,
    recentRegressionCount,
    recentPaceCv,
    sessionWpm: (now = Date.now()) => {
      flushScroll(now);
      return wpmFrom(sessionNewWords, sessionActiveMs);
    },
    lifetimeWpm: () => wpmFrom(readCount - freeCount, lifetimeMs), // ticked-only words have no minutes — left out
    coverage: () => (wordCount ? readCount / wordCount : 0),
    // Completion fraction with some word ranges excluded from BOTH numerator and denominator —
    // front/back matter flagged "skip" doesn't count toward % read (but reading it still credits
    // WPM, which this doesn't touch). Iterates only the (small) skipped ranges, not the whole doc.
    coverageExcluding: (ranges) => {
      if (!ranges || !ranges.length) return wordCount ? readCount / wordCount : 0;
      let skipRead = 0;
      let skipTotal = 0;
      for (const r of ranges) {
        const a = Math.max(0, Math.min(wordCount, r.start | 0));
        const b = Math.max(a, Math.min(wordCount, r.end | 0));
        for (let i = a; i < b; i++) { skipTotal++; if (mask[i]) skipRead++; }
      }
      const effTotal = wordCount - skipTotal;
      const effRead = readCount - skipRead;
      return effTotal > 0 ? Math.max(0, Math.min(1, effRead / effTotal)) : 1;
    },
    isRead: (i) => !!mask[i],
    srcAt: (i) => srcTrace[i] || 0, // how word i was first read (READ_SRC code; 0 = unread/untagged)
    get sessionNewWords() {
      return sessionNewWords;
    },
    get sessionActiveMs() {
      return sessionActiveMs;
    },
    get lifetimeActiveMs() {
      return lifetimeMs;
    },
    // Words actually read here (coverage minus ticked-only) — the WPM numerator.
    get pacedCount() {
      return readCount - freeCount;
    },
    get readCount() {
      return readCount;
    },
    get wordCount() {
      return wordCount;
    },
    get dirty() {
      return dirty;
    },
    markSaved() {
      dirty = false;
    },
    serializeMask: () => encodeMask(mask),
    serializeWpm: () => encodeWpm(wpm),
    serializeSrc: () => encodeRuns(srcTrace),
    serializeParaTs: () => encodeU32(paraTs),
    // Dominant read-source per bucket for the progress bar's mode strip (0 = untagged/unread).
    sampleSrc: (cols) => {
      const out = new Array(cols).fill(0);
      if (!wordCount) return out;
      for (let c = 0; c < cols; c++) {
        const a = Math.floor((c * wordCount) / cols);
        const b = Math.max(a + 1, Math.floor(((c + 1) * wordCount) / cols));
        const counts = {};
        for (let i = a; i < b && i < wordCount; i++) if (srcTrace[i]) counts[srcTrace[i]] = (counts[srcTrace[i]] || 0) + 1;
        let best = 0, bestN = 0;
        for (const [k, n] of Object.entries(counts)) if (n > bestN) { best = Number(k); bestN = n; }
        out[c] = best;
      }
      return out;
    },
    // Paragraph-resolution reading timeline: [{ para, startWord, ts(ms) }] for paragraphs read,
    // oldest first by paragraph order. Backs the "when & where" session view.
    paraTimeline: () => {
      const out = [];
      for (let p = 0; p < paraCount; p++) if (paraTs[p]) out.push({ para: p, startWord: paraStart[p], ts: paraTs[p] * 1000 });
      return out;
    },
    get paraCount() { return paraCount; },
    dailyArray: () => [...dayMap.values()],
    sessionsArray: () => sessions.map((x) => ({ ...x, by: { ...x.by } })),
    // The file record's dailyHistory shape (aloud part only when there is one).
    dailyHistory: () => [...dayMap.values()].map((d) => ({
      date: d.date, wordsRead: d.words, activeTimeSecs: Math.round(d.ms / 1000),
      ...(d.sw || d.sms ? { aloudWords: d.sw, aloudSecs: Math.round(d.sms / 1000) } : {}),
      ...(d.hr && Object.keys(d.hr).length ? { hours: d.hr } : {}),
      ...(d.by && Object.keys(d.by).length ? { methods: d.by } : {}),
      ...(d.rg ? { regressions: d.rg } : {}),
    })),
  };
}
