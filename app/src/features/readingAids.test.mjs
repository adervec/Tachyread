import assert from 'node:assert/strict';
import { stepBackIndex, previewLines, weakestSentences, highlightWords, troubleWords, aheadChunks, modeOf, modePatch, touch } from './readingAids.js';

const W = 'One two three. Four five six seven. Eight nine ten eleven twelve. Last one here now.'.split(' ');
// sentence starts: 0, 3, 7, 12
const MIN = 60000;
assert.equal(stepBackIndex(W, 9, MIN), 9, 'a short pause changes nothing');
assert.equal(stepBackIndex(W, 9, 5 * MIN), 7, 'a few minutes: this sentence again');
assert.equal(stepBackIndex(W, 9, 60 * MIN), 3, 'an hour: one more');
assert.equal(stepBackIndex(W, 14, 2 * 86400000), 0, 'days: four, stopping at the start');
assert.equal(stepBackIndex(W, 7, 5 * MIN), 3, 'at a sentence start it still goes back one');
assert.equal(stepBackIndex([], 0, 5 * MIN), 0);

assert.deepEqual(previewLines(W, 3, 12, [0, 3, 7, 12]).map((l) => l.wordIndex), [3, 7]);
assert.equal(previewLines(W, 3, 12, [0, 3, 7, 12])[0].text, 'Four five six seven.');
assert.deepEqual(previewLines(W, 0, 16, [0, 3, 7, 12], 2).map((l) => l.wordIndex), [3, 7], 'a 3-word paragraph opener is skipped, max is kept');

const q = new Map([[3, 1], [4, 1], [5, 1], [6, 1], [7, 0], [8, 0.5], [9, 0], [10, 1], [11, 0.5], [12, 0], [13, 0]]);
const weak = weakestSentences(W, q);
assert.deepEqual(weak.map((s) => [s.wordIndex, s.q]), [[7, 40]], 'well-read and barely-scored sentences are left out');
assert.equal(weak[0].text, 'Eight nine ten eleven twelve.');

const notes = [{ kind: 'highlight', wordIndex: 7, endWordIndex: 8 }, { wordIndex: 1, text: 'plain' }, { kind: 'highlight', wordIndex: 0, endWordIndex: 2 }, { kind: 'highlight', wordIndex: 12, deleted: true }];
assert.deepEqual(highlightWords(W, notes), ['One', 'two', 'three.', 'Eight', 'nine']);
assert.deepEqual(troubleWords(W, 4, ['SIX', 'now']), ['Four', 'five', 'six', 'seven.', 'Last', 'one', 'here', 'now.']);
assert.deepEqual(troubleWords(W, 0, []), []);

const chunks = [0, 4, 8, 12].map((s) => ({ startWordIndex: s, endWordIndex: s + 3, startLine: s }));
assert.deepEqual(aheadChunks(chunks, [{ wordIndex: 0 }, { wordIndex: 4 }, { wordIndex: 12 }], 1, 16).map((c) => c.startLine), [0, 4, 8], 'this section and the next');
assert.deepEqual(aheadChunks(chunks, [], 9, 16).map((c) => c.startLine), [8, 12], 'no contents: to the end');

assert.equal(modeOf({ typing: { enabled: true }, readAloud: true }), 'type');
assert.equal(modeOf({ readAloud: true }), 'listen');
assert.equal(modeOf({}), 'read');
assert.deepEqual(modePatch('speak', { speaking: { fuzz: 1 } }), { readAloud: false, typing: { enabled: false }, speaking: { fuzz: 1, enabled: true } });

let m = {};
for (let i = 0; i < 5; i++) m = touch(m, 'c' + i, { at: i }, 3);
assert.deepEqual(Object.keys(m), ['c2', 'c3', 'c4']);
assert.deepEqual(touch({ a: { at: 1, mode: 'read' } }, 'a', { at: 2 }).a, { at: 2, mode: 'read' });
console.log('readingAids ok');
