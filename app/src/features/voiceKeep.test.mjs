import assert from 'node:assert/strict';
import { createKeeper, cutBlock, takeVerdict } from './voiceKeep.js';

// The cut goes to the quietest block near the crossing: behind it when the place is already into
// the next passage, at/after it when it landed exactly on the boundary.
const rms = Array.from({ length: 100 }, () => 0.2);
rms[40] = 0.001; rms[88] = 0.002;
assert.equal(cutBlock(rms, 80, 50, false), 40, 'already past: the pause behind');
assert.equal(cutBlock(rms, 80, 50, true), 88, 'landed on the boundary: the pause at or just ahead, not one 2 s back');

assert.deepEqual(takeVerdict({ words: 20, matched: 18, ms: 8000, fromStart: true }), { keep: true });
assert.equal(takeVerdict({ words: 20, matched: 18, ms: 8000, manual: true, fromStart: true }).why, 'moved');
assert.equal(takeVerdict({ words: 20, matched: 10, ms: 8000, fromStart: true }).why, 'mismatch');
assert.equal(takeVerdict({ words: 20, matched: 18, ms: 1000, fromStart: true }).why, 'short');
assert.equal(takeVerdict({ words: 20, matched: 18, ms: 60000, fromStart: true }).why, 'long');
assert.equal(takeVerdict({ words: 20, matched: 18, ms: 0, fromStart: true }).why, 'silence');

// A simulated sitting: three 20-word passages, 8 s of "speech" each with a 0.6 s pause between,
// the follow-along reporting each word about a second after it was said.
const RATE = 8000, BLOCK = 400; // 50 ms blocks
const chunks = [0, 1, 2].map((k) => ({ startLine: k * 2, endLine: k * 2, startWordIndex: k * 20, endWordIndex: k * 20 + 19 }));
function sitting({ manualAt = null, startWord = 0, mishear = 0 } = {}) {
  const takes = [];
  const timers = [];
  let clock = 0; // ms of audio pushed
  const keeper = createKeeper({ rate: RATE, chunks, onTake: (t) => takes.push(t), later: (f, ms) => timers.push([clock + ms, f]) });
  const speechAt = (ms) => { const p = ms % 8600; return p < 8000; }; // 8 s on, 0.6 s off
  const events = []; // [ms, wordIndexAfter]
  for (let w = startWord; w < 60; w++) { const k = Math.floor(w / 20); events.push([k * 8600 + ((w % 20) + 1) * 400 + 1000 - startWord * 0, w + 1]); }
  keeper.word(startWord, false);
  let e = 0, seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (; clock < 3 * 8600 + 3000; clock += 50) {
    const s = new Float32Array(BLOCK);
    const amp = speechAt(clock) ? 0.2 : 0.0005;
    for (let i = 0; i < BLOCK; i++) s[i] = amp * (rnd() * 2 - 1);
    keeper.push(s);
    while (e < events.length && events[e][0] <= clock) {
      const wi = events[e][1];
      if (rnd() >= mishear) keeper.matchedWords([wi - 1]);
      keeper.word(wi, true);
      if (manualAt === wi) keeper.word(wi + 3, false);
      e++;
    }
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i][0] <= clock) { const [, f] = timers.splice(i, 1)[0]; f(); }
  }
  return takes;
}

const clean = sitting();
assert.deepEqual(clean.map((t) => [t.chunk.startLine, t.verdict.keep]), [[0, true], [2, true], [4, true]], 'three passages read straight through: three takes kept');
for (const t of clean) {
  const ms = (t.samples.length / RATE) * 1000;
  assert.ok(ms > 7000 && ms < 9000, `each take is its own passage’s 8 s of speech (got ${Math.round(ms)} ms)`);
}
// Jumping by hand in the middle of passage 2 drops that take; passage 1 was already kept.
const jumped = sitting({ manualAt: 30 });
assert.deepEqual(jumped.filter((t) => t.verdict.keep).map((t) => t.chunk.startLine), [0, 4], 'the interrupted passage is dropped; the ones read through are kept');
assert.ok(jumped.some((t) => t.chunk.startLine === 2 && t.verdict.why === 'moved'), 'the interrupted one is reported as moved');
// Starting in the middle of passage 1: nothing for it, the next two are kept.
assert.deepEqual(sitting({ startWord: 8 }).filter((t) => t.verdict.keep).map((t) => t.chunk.startLine), [2, 4], 'a passage joined halfway is not kept');
// Half the words not matched: nothing is kept.
assert.equal(sitting({ mishear: 0.5 }).filter((t) => t.verdict.keep).length, 0, 'poorly matched reading is not kept');
// Stopping with the last word or two of a passage unconfirmed: settling keeps it; half-read, not.
function stopped(upTo) {
  const takes = [], timers = [];
  const k = createKeeper({ rate: RATE, chunks, onTake: (t) => takes.push(t), later: (f) => timers.push(f) });
  k.word(0, false);
  for (let ms = 0; ms < 9000; ms += 50) { const s = new Float32Array(BLOCK); for (let i = 0; i < BLOCK; i++) s[i] = (ms < 8000 ? 0.2 : 0.0005) * Math.sin(i * 0.7 + ms); k.push(s); }
  k.matchedWords(Array.from({ length: upTo }, (_, i) => i)); k.word(upTo, true);
  k.settle(); timers.forEach((f) => f());
  return takes;
}
assert.equal(stopped(18).filter((t) => t.verdict.keep).length, 1, '18 of 20 words confirmed when reading stopped: kept');
assert.equal(stopped(10).length, 0, 'stopped halfway: nothing saved, nothing reported');
console.log('voiceKeep: all cases pass');
