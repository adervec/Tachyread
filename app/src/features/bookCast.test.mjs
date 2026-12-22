import assert from 'node:assert/strict';
import { cleanCast, sameCast, castBooksForDataset } from './bookCast.js';

assert.deepEqual(cleanCast({ name: '  Telemachus ', kind: 'person', note: 'Son of\n Odysseus', sectionTitle: 'Book 1', html: '<b>' }), { name: 'Telemachus', kind: 'person', note: 'Son of Odysseus', sectionTitle: 'Book 1' });
assert.equal(cleanCast({ name: 'Xenia', kind: 'spell' }).kind, 'term', 'an unknown kind becomes a term');
assert.equal(cleanCast({ note: 'no name' }), null);
assert.equal(cleanCast('x'), null);
assert.equal(cleanCast({ name: 'a'.repeat(200) }).name.length, 80);
assert.ok(sameCast({ name: 'Ithaca' }, { name: 'ithaca ' }));
assert.ok(!sameCast({ name: 'Ithaca', sectionTitle: 'Book 1' }, { name: 'Ithaca' }));

const books = [
  { id: 'a', title: 'A', status: 'reading', cast: [{ name: 'Nestor' }], mapSections: ['One'] },
  { id: 'b', title: 'B', castWanted: 1, locked: true },
  { id: 'c', title: 'C', castWanted: 1 },
];
const ds = castBooksForDataset(books);
assert.deepEqual(ds.map((b) => b.id).slice(0, 1), ['c'], 'asked-for first, locked never');
assert.ok(!ds.some((b) => b.id === 'b'));
const a = ds.find((b) => b.id === 'a');
if (a) { assert.deepEqual(a.have, ['Nestor']); assert.deepEqual(a.sections, ['One']); }
console.log('bookCast ok');
