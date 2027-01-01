// A voice that fails must stop read-aloud where it is, not race to the end of the book and report
// the book finished. Runs the real driver against a pretend speech engine (no sound is made).
import assert from 'node:assert/strict';

let plan = () => 'end'; // what the pretend engine does with utterance number n: 'end' | an error code
let spoken = 0;
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
globalThis.window = {
  speechSynthesis: {
    paused: false,
    getVoices: () => [],
    cancel() {},
    resume() {},
    speak(u) {
      const what = plan(spoken++);
      queueMicrotask(() => {
        if (what !== 'end') { u.onerror({ error: what }); return; }
        u.onboundary({ name: 'word', charIndex: 0 });
        u.onend();
      });
    },
  },
};
const { createReadAloud, MAX_FAILS } = await import('./readAloud.js');

const words = Array.from({ length: 400 }, (_, i) => (i % 10 === 9 ? `w${i}.` : `w${i}`)); // 40 sentences
// jump: { after: n utterances, to: word } moves the place by hand once, as the reader would.
async function run(start, planFn, jump = null) {
  plan = (n) => { if (jump && n === jump.after) { const j = jump; jump = null; queueMicrotask(() => { index = j.to; r.resync(); }); } return planFn(n); };
  spoken = 0;
  let index = start;
  const seen = { ended: 0, failed: [], moves: [] };
  const r = createReadAloud({
    getWords: () => words, getIndex: () => index,
    setIndex: (wi) => { index = wi; seen.moves.push(wi); },
    onEnd: () => seen.ended++, onFail: (why) => seen.failed.push(why),
  });
  r.start();
  await new Promise((done) => setTimeout(done, 20));
  const active = r.isActive();
  r.stop(); // clears the driver's keep-alive timer so the check can exit
  return { ...seen, index, active, spoken };
}

// Every sentence fails (an online voice with no connection): stop after MAX_FAILS, place unmoved, no "end".
let r = await run(50, () => 'network');
assert.equal(r.spoken, MAX_FAILS, 'gives up after MAX_FAILS tries');
assert.deepEqual([r.index, r.moves.length, r.ended, r.active], [50, 0, 0, false], 'place kept, nothing finished, stopped');
assert.deepEqual(r.failed, ['network'], 'the failure is reported once, with its reason');

// One bad sentence does not stop a book: it is skipped and the rest is read to the end.
r = await run(0, (n) => (n === 2 ? 'synthesis-failed' : 'end'));
assert.deepEqual([r.ended, r.failed.length, r.active], [1, 0, false], 'reads on to a real end');
assert.ok(r.index >= words.length - 10, 'reached the last sentence');

// Failing sentences that run into the end of the book are a failure, not a finish.
r = await run(words.length - 15, () => 'network');
assert.deepEqual([r.ended, r.failed.length, r.index], [0, 1, words.length - 15], 'no finish recorded at the end');

// …and so is a single failing sentence when it is all that is left and nothing was spoken.
r = await run(words.length - 8, () => 'network');
assert.deepEqual([r.ended, r.failed.length, r.index], [0, 1, words.length - 8], 'a dead voice on the last sentence finishes nothing');

// But the book's last sentence failing once, after the voice has been speaking, is skipped like any
// other single sentence: otherwise a book with a bad ending could never be finished by listening.
r = await run(words.length - 25, (n) => (n === 2 ? 'synthesis-failed' : 'end'));
assert.deepEqual([r.ended, r.failed.length], [1, 0], 'a bad last sentence still lets the book end');

// A jump by hand clears the count: two failures before it and two after are not three in a row.
r = await run(0, (n) => (n < 2 || n === 3 || n === 4 ? 'network' : 'end'), { after: 2, to: 200 });
assert.deepEqual([r.failed.length, r.ended], [0, 1], 'failures on either side of a jump do not add up');
assert.ok(r.moves.every((wi) => wi >= 200), 'and nothing moves the place back before the jump');

// Being cut off by other speech is not a failure.
r = await run(50, () => 'interrupted');
assert.deepEqual([r.spoken, r.failed.length, r.ended, r.index], [1, 0, 0, 50], 'an interruption is left alone');

console.log('readAloud: all cases pass');
