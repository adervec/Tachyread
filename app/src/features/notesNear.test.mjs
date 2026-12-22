import assert from 'node:assert/strict';
import { gatherNotes, splitNotes } from './notesNear.js';

const book = { id: 'b1', series: 'Made Up Saga', notes: ' my general note ', aiNotes: [{ type: 'summary', text: 'whole-book summary' }, { type: 'section-summary', sectionTitle: 'Chapter Two', text: 'about chapter two' }, { text: '  ' }] };
const items = gatherNotes({
  docNotes: [
    { id: 'n1', text: 'free note' },
    { id: 'n2', text: 'at word 150', wordIndex: 150 },
    { id: 'n3', text: 'on a section', section: { title: 'chapter two', start: 100 } },
    { id: 'n4', text: 'later', wordIndex: 950, section: { title: 'Chapter Two', start: 100 } },
    { id: 'n5', text: 'gone', deleted: true },
    { id: 'n6', text: '', quote: 'a highlighted line', wordIndex: 120 },
  ],
  book,
  crossNotes: [{ id: 'x1', text: 'spans two books', bookIds: ['b1', 'b2'] }, { id: 'x2', text: 'series note', series: 'made up saga' }, { id: 'x3', text: 'someone else', bookIds: ['b9'] }],
});
assert.equal(items.length, 10);
const s = splitNotes(items, { title: 'Chapter Two', start: 100, end: 300 });
assert.deepEqual(s.here.map((n) => n.key), ['d:n3', 'a:1', 'd:n6', 'd:n2'], 'this section: by title, or by position inside it');
assert.deepEqual(s.general.map((n) => n.key), ['d:n1', 'b', 'a:0', 'x:x1', 'x:x2']);
assert.deepEqual(s.other.map((n) => n.key), ['d:n4'], 'an anchored note goes by where it is, not by its section label');
const none = splitNotes(items, null);
assert.equal(none.here.length, 0);
assert.equal(none.other.length, 5);
assert.deepEqual(gatherNotes({}), []);
console.log('notesNear ok');
