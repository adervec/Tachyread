import assert from 'node:assert/strict';
import { alignMap, scrollFor } from './sourceSync.js';

const sp = (s) => s.split(' ');
// Same text: one to one.
assert.deepEqual(alignMap(sp('the quick brown fox'), sp('The quick, brown fox.')), [0, 1, 2, 3]);
// A word split by markup takes its tokens (marks the longer piece) and the rest stay in step.
assert.deepEqual(alignMap(sp('the Hello brown fox'), sp('the H ello brown fox')), [0, 2, 3, 4]);
// A token the reader split in two.
assert.deepEqual(alignMap(sp('well known fact'), sp('well-known fact')), [0, 0, 1]);
// Extra tokens in the source (a footnote mark) and a word the source lacks: both recover.
assert.deepEqual(alignMap(sp('one two three four'), sp('one 17 two three four')), [0, 2, 3, 4]);
assert.deepEqual(alignMap(sp('one extra two three'), sp('one two three')), [0, 1, 1, 2]); // the stray word waits on the next one
// Drift does not build up over a long section.
const para = (i) => `Para${i} the G eese went down stream past marker${i}`;
const read = (i) => `Para${i} the Geese went downstream past marker${i}`;
const T = [], W = [];
for (let i = 0; i < 200; i++) { T.push(...sp(para(i))); W.push(...sp(read(i))); }
const m = alignMap(W, T);
assert.equal(T[m[W.length - 1]], 'marker199');
assert.equal(T[m[W.indexOf('Para150')]], 'Para150');
assert.equal(T[m[W.indexOf('Para150') + 2]], 'eese');
// Nothing to match, or nothing at all: still an index per word, never out of range.
assert.deepEqual(alignMap(sp('a b c'), sp('x y')), [0, 1, 1]);
assert.deepEqual(alignMap(sp('a b'), []), [0, 0]);
assert.deepEqual(alignMap([], sp('x')), []);

// In the band: hold still. Below or above it: bring the marker a third of the way down.
assert.equal(scrollFor(200, 220, 600, 1000), null);
assert.equal(scrollFor(560, 580, 600, 1000), 1000 + 560 - 198);
assert.equal(scrollFor(-300, -280, 600, 1000), 1000 - 300 - 198);
assert.equal(scrollFor(10, 30, 600, 0), null);           // already at the top: nowhere to go
assert.equal(scrollFor(10, 30, 0, 50), null);
assert.equal(new Function(`return (${scrollFor.toString()})`)()(560, 580, 600, 1000), 1362);
console.log('sourceSync ok');
