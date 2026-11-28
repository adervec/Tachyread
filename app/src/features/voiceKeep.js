// Follow my voice → audiobook. While the reader reads aloud and the text follows, the microphone is
// cut into one take per passage (audiobook chunk) and each good take is handed over to be saved as
// that passage's clip — so text read aloud once doesn't have to be read again for the audiobook.
//
// The follow-along knows WHICH word the reader is on, but a second or so late, so a take never ends
// at the moment the place crosses a passage boundary: it ends at the quietest stretch near it (the
// pause between passages). A take is kept only if it was read straight through from the passage's
// start, by voice (no jumping by hand), with most of its words matched and a plausible length.
// ponytail: energy-based cut and gate, no forced alignment; a passage read with no pause before the
// next one is cut at its quietest 1/20 s — fine for narration pace, upgrade to word timing if not.
import { cleanTake, expectedMs, rmsOf, adaptiveThreshold } from './readThrough.js';

const PRE_MS = 3500; // audio kept before "now" while no take is open (to find a cut behind us)
const MAX_TAKE_MS = 6 * 60_000; // a forgotten mic must not eat memory
const START_SLACK = 2; // words into a passage that still count as "from its start"

// Which block ends the take? `at` = the block when the place crossed the boundary. Landing exactly
// on the next passage's first word means the last word was just said: the pause is now or just
// ahead. Landing deeper means the pause is already behind us.
export function cutBlock(rms, at, blockMs, exact) {
  const b = (ms) => Math.round(ms / blockMs);
  const lo = Math.max(0, at - (exact ? b(1200) : b(2500)));
  const hi = Math.max(lo, Math.min(rms.length - 1, at + (exact ? b(1000) : -b(100))));
  let best = lo;
  for (let i = lo; i <= hi; i++) if (rms[i] < rms[best]) best = i;
  return best;
}

// Keep this take? why: 'moved' (jumped by hand) | 'partial' (not from the passage's start) |
// 'silence' | 'mismatch' (too few words matched) | 'short' | 'long'.
export function takeVerdict({ words, matched, ms, manual, fromStart }) {
  if (manual) return { keep: false, why: 'moved' };
  if (!fromStart) return { keep: false, why: 'partial' };
  if (!ms) return { keep: false, why: 'silence' };
  if (matched / Math.max(1, words) < 0.7) return { keep: false, why: 'mismatch' };
  const exp = expectedMs(words);
  if (ms < exp * 0.35) return { keep: false, why: 'short' };
  if (ms > exp * 2.5) return { keep: false, why: 'long' };
  return { keep: true };
}

// chunks: audiobookChunks(doc). onTake({ chunk, samples (cleaned, or null), rate, threshold, verdict }).
// Feed it: push(samples) for every mic block, word(wordIndex, byVoice) whenever the place moves
// (and once at the start), matchedWords([docWordIndex…]) for words the follow-along matched.
export function createKeeper({ rate, chunks, onTake, later = (f, ms) => setTimeout(f, ms) }) {
  const blocks = [], rms = [];
  const floor = []; // a longer rms history than the audio kept, for the noise floor
  let base = 0; // block number of blocks[0]
  let blockMs = 50;
  let take = null; // { k, start (block number), manual }
  let pending = false, lastWi = 0, movedWhilePending = false;
  let hold = Infinity; // start of a take waiting for its cut: its audio must not be trimmed yet
  const matched = new Set();
  const now = () => base + blocks.length;
  const chunkAt = (wi) => chunks.findIndex((c) => wi >= c.startWordIndex && wi <= c.endWordIndex);
  const atStart = (wi, k) => k >= 0 && wi - chunks[k].startWordIndex <= START_SLACK;

  function push(samples) {
    if (!samples.length) return;
    blockMs = (samples.length / rate) * 1000;
    blocks.push(samples.slice());
    const r = rmsOf(samples);
    rms.push(r); floor.push(r);
    if (floor.length > 4000) floor.splice(0, 2000);
    if (take && (now() - take.start) * blockMs > MAX_TAKE_MS) take = null;
    const keepFrom = Math.min(take ? take.start : Infinity, hold, now() - Math.round(PRE_MS / blockMs));
    while (base < keepFrom && blocks.length) { blocks.shift(); rms.shift(); base++; }
  }

  // By hand (or at the very start): the take begins now, with a clean slate for this passage.
  // By voice (read on into it from a passage that had no take): it began at the pause just behind.
  function open(k, wi, byVoice) {
    if (!byVoice) for (let i = chunks[k].startWordIndex; i <= chunks[k].endWordIndex; i++) matched.delete(i);
    take = { k, start: byVoice && rms.length ? base + cutBlock(rms, rms.length - 1, blockMs, wi === chunks[k].startWordIndex) : now(), manual: false };
  }

  function finish(wi) {
    const t = take, c = chunks[t.k], at = now(), exact = wi === c.endWordIndex + 1;
    take = null; pending = true; movedWhilePending = false; hold = t.start;
    later(() => {
      const cut = base + cutBlock(rms, Math.min(rms.length - 1, at - base), blockMs, exact);
      const parts = blocks.slice(t.start - base, Math.max(t.start, cut) - base + 1);
      const raw = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { raw.set(p, o); o += p.length; }
      const threshold = adaptiveThreshold(floor);
      const samples = raw.length ? cleanTake(raw, rate, { threshold }) : null;
      let n = 0;
      for (let i = c.startWordIndex; i <= c.endWordIndex; i++) if (matched.has(i)) n++;
      const verdict = takeVerdict({ words: c.endWordIndex - c.startWordIndex + 1, matched: n, ms: samples ? (samples.length / rate) * 1000 : 0, manual: t.manual, fromStart: true });
      onTake({ chunk: c, samples: verdict.keep ? samples : null, rate, threshold, verdict });
      pending = false; hold = Infinity;
      // Reading straight on into the next passage: its take starts where this one was cut.
      const k = chunkAt(lastWi);
      if (!movedWhilePending && k === t.k + 1) { take = { k, start: cut + 1, manual: false }; } else if (atStart(lastWi, k)) open(k, lastWi, !movedWhilePending);
    }, exact ? 1100 : 0);
  }

  function word(wi, byVoice) {
    lastWi = wi;
    if (pending) { if (!byVoice) movedWhilePending = true; return; }
    const k = chunkAt(wi);
    if (take) {
      const c = chunks[take.k];
      if (!byVoice) {
        // Moved by hand mid-passage: that take is off. (Reported only if reading had got going.)
        if (matched.size && [...matched].some((i) => i >= c.startWordIndex && i <= c.endWordIndex)) onTake({ chunk: c, samples: null, rate, verdict: { keep: false, why: 'moved' } });
        take = null;
      } else if (wi > c.endWordIndex) { finish(wi); return; } else return;
    }
    if (atStart(wi, k)) open(k, wi, byVoice);
  }

  // Reading stopped (a few seconds of no movement, or the session ended): the follow-along often
  // leaves the last word or two unconfirmed, so a passage all but finished counts as read.
  function settle() {
    if (!take || pending) return;
    const c = chunks[take.k];
    let n = 0;
    for (let i = c.startWordIndex; i <= c.endWordIndex; i++) if (matched.has(i)) n++;
    if (n / (c.endWordIndex - c.startWordIndex + 1) >= 0.9) finish(c.endWordIndex + 1);
  }

  return { push, word, settle, matchedWords: (ids) => { for (const i of ids) matched.add(i); }, open: () => !!take };
}
