// node src/features/sharedReading.test.mjs — merge, the move rules, and one sync against a pretend cloud.
import assert from 'node:assert/strict';
import { mergeReading, readingEntry, movesToApply, syncSharedReading, SHARED_READING, READING_MOVES } from './sharedReading.js';

const words = Array.from({ length: 20 }, (_, i) => `w${i}`);
const e = readingEntry({ checksum: 'aa', wordIndex: 5, posUpdatedAt: 10, fileName: 'Dune.epub' }, words);
assert.deepEqual([e.wordIndex, e.totalWords, e.words[0], e.title], [5, 20, 'w5', 'Dune.epub'], 'the words start at the place');
const older = { ...e, wordIndex: 2, posUpdatedAt: 5 };
assert.equal(mergeReading({ books: [older] }, { books: [e] }).books[0].wordIndex, 5, 'the newer place wins, from either side');
assert.equal(mergeReading({ books: [e, { id: 'bb', words: [], posUpdatedAt: 20 }] }, null).books[0].id, 'bb', 'newest first');

const files = () => new Map([['aa', { wordIndex: 5, posUpdatedAt: Date.parse('2026-12-01T10:00:00Z') }]]);
const doc = { owner: 'speechimprover', moves: [
  { id: 'm1', book: 'aa', from: 5, to: 50, at: '2026-12-01T11:00:00Z' },
  { id: 'm2', book: 'aa', from: 50, to: 30, at: '2026-12-01T12:00:00Z' }, // backwards: never
  { id: 'm3', book: 'aa', from: 5, to: 90, at: '2026-12-01T09:00:00Z' }, // older than Tachyread's own move
  { id: 'm4', book: 'zz', from: 0, to: 9, at: '2026-12-01T11:00:00Z' }, // a book this device does not have
] };
const got = movesToApply(doc, files());
assert.deepEqual(got.filter((m) => !m.skip).map((m) => [m.id, m.wordIndex]), [['m1', 50]], 'only a newer, forward move applies');
assert.equal(got.length, 4, 'every move is settled once');
const after = new Map([['aa', { wordIndex: 50, posUpdatedAt: Date.parse('2026-12-01T11:00:00Z') }]]);
assert.equal(movesToApply(doc, after, new Set(['m1'])).filter((m) => !m.skip).length, 0, 'an applied move is never applied again');
assert.equal(movesToApply({ ...doc, owner: 'someone' }, files()).length, 0, 'only SpeechImprover writes moves');

// one sync: the move is applied with its own time, then the book goes up from the new place
const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
const rec = { checksum: 'aa', wordIndex: 5, posUpdatedAt: Date.parse('2026-12-01T10:00:00Z'), fileName: 'Dune.epub' };
const storage = {
  allFiles: async () => [{ ...rec }],
  loadDocPayload: async () => ({ fullText: words.join(' '), fileName: 'Dune.epub' }),
  applySyncedPosition: async (cs, wi, dev, at) => { rec.wordIndex = wi; rec.posUpdatedAt = at; },
};
const cloudFiles = { [READING_MOVES]: JSON.stringify(doc) };
const cloud = {
  signedIn: () => true,
  read: async (n) => cloudFiles[n] ?? null,
  syncDoc: async (n, h) => { cloudFiles[n] = JSON.stringify(h.merge(await h.load(), cloudFiles[n] ? JSON.parse(cloudFiles[n]) : null)); },
};
const toDoc = (t) => ({ words: t.split(' ') });
const words50 = Array.from({ length: 80 }, (_, i) => `w${i}`);
storage.loadDocPayload = async () => ({ fullText: words50.join(' '), fileName: 'Dune.epub' });
assert.equal(await syncSharedReading({ cloud, storage, readerDocFromText: toDoc }), true);
const shared = JSON.parse(cloudFiles[SHARED_READING]);
assert.equal(rec.posUpdatedAt, Date.parse('2026-12-01T11:00:00Z'), 'the move keeps the time it was read');
assert.deepEqual([shared.books[0].wordIndex, shared.books[0].words[0]], [50, 'w50'], 'the shared book starts from the moved place');
assert.equal(await syncSharedReading({ cloud, storage, readerDocFromText: toDoc }), false, 'a second sync applies nothing new');
console.log('sharedReading: ok');
