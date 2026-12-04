import assert from 'node:assert/strict';
import { newQueue, addToQueue, removeFromQueue, moveInQueue, moveToInQueue, queueBooks, queueStats, nextInQueue, sortQueueIds, deckMigration, addToDeck, deleteQueue, liveQueues, dedupeQueues, queueOf, moveQueue, splitFinished, moveInTodo, queuesOverview, mergeQueues, splitQueue, swapQueueId, recentPace, candidateRows, filterCandidates, queueRows } from './readingQueues.js';

const now = Date.parse('2026-10-11T12:00:00Z');
const day = (n) => new Date(now - n * 86400000).toISOString().slice(0, 10);
const books = [
  { id: 'a', title: 'A', words: 10000, completion: true, finishTime: day(10) },
  { id: 'b', title: 'B', words: 20000 },
  { id: 'c', title: 'C', words: 30000, shelf: 'abandoned' },
  { id: 'd', title: 'D', words: 40000 },
  { id: 'gone', title: 'X', words: 1, deleted: true },
];

// Membership edits: no duplicates, order kept, moves clamp at the ends.
let qs = [{ ...newQueue('AI lore', 1), ids: [] }];
const qid = qs[0].id;
for (const id of ['a', 'b', 'c', 'd', 'b', 'gone']) qs = addToQueue(qs, qid, id);
assert.deepEqual(qs[0].ids, ['a', 'b', 'c', 'd', 'gone']);
qs = moveInQueue(qs, qid, 'd', -1);
assert.deepEqual(qs[0].ids, ['a', 'b', 'd', 'c', 'gone']);
assert.deepEqual(moveInQueue(qs, qid, 'a', -1)[0].ids, qs[0].ids, 'moving the first item up is a no-op');
qs = removeFromQueue(qs, qid, 'c');
const qb = queueBooks(qs[0], books);
assert.deepEqual(qb.map((b) => b.id), ['a', 'b', 'd'], 'deleted books are skipped');

// Stats: A finished (10k), B half read (10k of 20k), D untouched.
const files = { b: { words: 20000, coverage: 0.5, activeSecs: 3600 } };
const st = queueStats(qb, { wpm: 250, fileOf: (b) => files[b.id] || null, wordsPerDay: 5000, now });
assert.equal(st.count, 3);
assert.equal(st.done, 1);
assert.equal(st.wordsTotal, 70000);
assert.equal(st.wordsRead, 20000);
assert.equal(st.pctWords, 29);
assert.equal(st.hoursLeft, Math.round((50000 / 250 / 60) * 10) / 10);
assert.equal(st.hoursSpent, 1);
assert.deepEqual(st.pctById, { a: 1, b: 0.5, d: 0 });
assert.equal(st.etaById.b, day(-2), 'B: 10k words left at 5k/day');
assert.equal(st.eta, day(-10), 'queue done after 50k words');
assert.equal(st.next.id, 'b');

// Next in queue: skips the just-finished book, finished/abandoned ones, and unavailable files.
const order = [books[0], books[1], books[2], books[3]];
assert.deepEqual(await nextInQueue(order, 'b', async (b) => b.id === 'd'), { book: books[3], skipped: 0 });
assert.deepEqual(await nextInQueue(order, 'x', async (b) => b.id === 'd'), { book: books[3], skipped: 1 });
assert.deepEqual(await nextInQueue(order, 'x', () => false), { book: null, skipped: 2 });

// Reorders: move to top/bottom; sorts by words left, progress; reverse.
assert.deepEqual(moveToInQueue(qs, qid, 'd', 0)[0].ids, ['d', 'a', 'b', 'gone']);
assert.deepEqual(moveToInQueue(qs, qid, 'a', 99)[0].ids, ['b', 'd', 'gone', 'a']);
const info = (b) => ({ pct: b.id === 'b' ? 0.5 : 0 });
assert.deepEqual(sortQueueIds(qb, 'shortest', info), ['a', 'b', 'd']); // a finished (0 left), b 10k, d 40k
assert.deepEqual(sortQueueIds(qb, 'progress', info), ['a', 'b', 'd']);
assert.deepEqual(sortQueueIds(qb, 'longest', info), ['d', 'b', 'a']);
assert.deepEqual(sortQueueIds(qb, 'reverse'), ['d', 'b', 'a']);

// On-deck migration: once, rec-score order; not again once a fromDeck queue exists.
const deckBooks = [{ id: 'x', title: 'X', shelf: 'queue', recScore: 1 }, { id: 'y', title: 'Y', shelf: 'queue', recScore: 5 }, books[1]];
const mig = deckMigration([], deckBooks, 2);
assert.equal(mig.length, 1);
assert.deepEqual([mig[0].name, mig[0].ids, mig[0].fromDeck], ['On deck', ['y', 'x'], true]);
assert.equal(deckMigration(mig, deckBooks), null);
assert.equal(deckMigration([], [books[1]]), null, 'nothing on deck → no queue');
assert.deepEqual(addToDeck(mig, deckBooks, 'b')[0].ids, ['y', 'x', 'b'], 'shelving on deck joins the deck queue');
assert.deepEqual(addToDeck([], deckBooks, 'x')[0].ids, ['y', 'x'], 'no deck queue yet → made from the whole deck');
// Deleting On deck sticks: no re-migration; the other queue is untouched; re-shelving revives it with one book.
const two = [...mig, { ...newQueue('Other', 3), ids: ['b'] }];
const del = deleteQueue(two, mig[0].id);
assert.deepEqual(liveQueues(del).map((q) => q.name), ['Other']);
assert.equal(deckMigration(del, deckBooks), null);
assert.deepEqual(liveQueues(addToDeck(del, deckBooks, 'x')).map((q) => [q.name, q.ids]), [['On deck', ['x']], ['Other', ['b']]]);

// Recent pace: recent days dominate; zero days count; wpm from active time.
const pace = recentPace([
  { date: day(60), wordsRead: 100, activeSecs: 3600 },  // old and slow — outside the window
  { date: day(1), wordsRead: 10000, activeSecs: 1800 },
  { date: day(0), wordsRead: 10000, activeSecs: 1800 },
], { now });
assert.ok(pace.wordsPerDay > 1000 && pace.wordsPerDay < 2000, `recent pace ${pace.wordsPerDay}`); // 20k over 2 days, spread over a 6-week window
assert.equal(pace.wpm, 333);
const slowNow = recentPace([{ date: day(30), wordsRead: 30000, activeSecs: 3600 }, { date: day(0), wordsRead: 30000, activeSecs: 3600 }], { now });
const fastNow = recentPace([{ date: day(30), wordsRead: 0, activeSecs: 0 }, { date: day(0), wordsRead: 60000, activeSecs: 3600 }], { now });
assert.ok(fastNow.wordsPerDay > slowNow.wordsPerDay, 'today weighs more than a month ago');
assert.deepEqual(recentPace([], { now }), { wordsPerDay: null, wpm: null });
// An occasional read-aloud session (slow: 1,300 words in 10 min) doesn't drag the reading speed down,
// and its minutes count toward words/day at reading speed.
const plain = recentPace([{ date: day(1), wordsRead: 10000, activeSecs: 1800 }, { date: day(0), wordsRead: 10000, activeSecs: 1800 }], { now });
const aloud = recentPace([
  { date: day(1), wordsRead: 10000, activeSecs: 1800 },
  { date: day(0), wordsRead: 11300, activeSecs: 2400, aloudWords: 1300, aloudSecs: 600 },
], { now });
assert.equal(aloud.wpm, plain.wpm, 'speaking time left out of the reading speed');
assert.ok(aloud.wordsPerDay > plain.wordsPerDay, 'the extra 10 minutes still count, valued at reading speed');
const naive = recentPace([{ date: day(1), wordsRead: 10000, activeSecs: 1800 }, { date: day(0), wordsRead: 11300, activeSecs: 2400 }], { now });
assert.ok(naive.wpm < plain.wpm - 20, `without the split, speaking drags the speed (${naive.wpm} vs ${plain.wpm})`);

// Candidates: excludes queue members, finished hidden by default, per-column regex, bad regex → literal.
const lib = [
  { id: 'p', title: 'Dune', author: 'Frank Herbert', genre: 'SF' },
  { id: 'q', title: 'Emma', author: 'Jane Austen', completion: true },
  { id: 'r', title: 'Dracula (1897)', author: 'Bram Stoker' },
  { id: 's', title: 'In queue', author: 'Someone' },
];
const rows = candidateRows(lib, [{ id: 'z', ids: ['s'] }, { id: 'gone', deleted: true, ids: ['p'] }], (b) => ({ pct: b.id === 'p' ? 0.4 : 0, file: b.id === 'r' ? 'gothic/dracula.epub' : '', open: b.id === 'r' }));
assert.deepEqual(filterCandidates(rows).rows.map((r) => r.book.id), ['r', 'p'], 'open first; finished and queued hidden');
assert.deepEqual(filterCandidates(rows, { state: 'all' }).rows.map((r) => r.book.id).sort(), ['p', 'q', 'r']);
assert.deepEqual(filterCandidates(rows, { state: 'finished' }).rows.map((r) => r.book.id), ['q']);
assert.deepEqual(filterCandidates(rows, { state: 'started' }).rows.map((r) => r.book.id), ['p']);
assert.deepEqual(filterCandidates(rows, { state: 'unstarted' }).rows.map((r) => r.book.id), ['r']);
assert.deepEqual(filterCandidates(rows, { cols: { title: '^d', author: 'herb' } }).rows.map((r) => r.book.id), ['p']);
assert.deepEqual(filterCandidates(rows, { cols: { folder: '^gothic$' } }).rows.map((r) => r.book.id), ['r']);
assert.deepEqual(filterCandidates(rows, { cols: { file: '^dracula' } }).rows.map((r) => r.book.id), ['r']);
// Length bounds, and keepOrder leaves the given order alone (the queue table).
const sized = candidateRows([{ id: 'x1', title: 'Short', words: 30000 }, { id: 'x2', title: 'Mid', words: 90000 }, { id: 'x3', title: 'Huge', words: 400000 }], []);
assert.deepEqual(filterCandidates(sized, { minWords: 50000, maxWords: 200000 }).rows.map((r) => r.book.id), ['x2']);
assert.deepEqual(filterCandidates(sized, { maxWords: 100000, keepOrder: true }).rows.map((r) => r.book.id), ['x1', 'x2']);
const bad = filterCandidates(rows, { cols: { title: '(1897' } });
assert.deepEqual([bad.rows.map((r) => r.book.id), bad.bad], [['r'], ['title']]);

// One queue per book: adding elsewhere moves it; duplicates from old data are dropped (first place wins).
const pair = [{ id: 'q1', name: 'One', ids: ['a', 'b'] }, { id: 'q2', name: 'Two', ids: ['c'] }];
assert.deepEqual(addToQueue(pair, 'q2', 'a').map((q) => q.ids), [['b'], ['c', 'a']]);
assert.deepEqual(addToQueue(pair, 'q1', 'a').map((q) => q.ids), [['a', 'b'], ['c']], 'already there → unchanged');
assert.deepEqual(dedupeQueues([{ id: 'q1', ids: ['a', 'b', 'a'] }, { id: 'q2', ids: ['b', 'c'] }]).map((q) => q.ids), [['a', 'b'], ['c']]);
assert.equal(dedupeQueues(pair), null);
assert.equal(queueOf(pair, 'c').id, 'q2');
assert.deepEqual(addToDeck([{ id: 'q1', ids: ['x'] }], deckBooks, 'x'), [{ id: 'q1', ids: ['x'] }], 'shelving On deck leaves an already-queued book alone');
assert.deepEqual(deckMigration([{ id: 'q1', ids: ['y'] }], deckBooks).at(-1).ids, ['x'], 'migration skips books already queued');

// Pill order: moves among live queues, skipping tombstones.
const three = [{ id: 'q1', ids: [] }, { id: 'dead', deleted: true, ids: [] }, { id: 'q3', ids: [] }];
assert.deepEqual(moveQueue(three, 'q3', -1).map((q) => q.id), ['q3', 'dead', 'q1']);
assert.deepEqual(moveQueue(three, 'q1', -1), three);

// Finished on top, in finish order; moves only reorder the unfinished part.
const mix = [{ id: 'u1', title: 'U1' }, { id: 'f2', title: 'F2', completion: true, finishTime: '2026-10-02' }, { id: 'u2', title: 'U2' }, { id: 'f1', title: 'F1', completion: true, finishTime: '2026-10-01' }];
const sp = splitFinished(mix);
assert.deepEqual([sp.fin.map((b) => b.id), sp.todo.map((b) => b.id)], [['f1', 'f2'], ['u1', 'u2']]);
assert.deepEqual(moveInTodo(mix, 'u2', 0), ['f1', 'f2', 'u2', 'u1']);

// Dashboard totals over all live queues.
const ov = queuesOverview([{ id: 'q1', name: 'One', ids: ['a', 'b'] }, { id: 'q2', name: 'Two', ids: ['d'] }, { id: 'x', deleted: true, ids: ['c'] }], books, { wpm: 250, wordsPerDay: 10000, now });
assert.deepEqual([ov.total.queues, ov.total.count, ov.total.done, ov.total.wordsLeft], [2, 3, 1, 60000]);
assert.equal(ov.total.eta, day(-6));
const ovl = queuesOverview([{ id: 'q1', name: 'One', ids: ['a', 'b'] }], books, { isLinked: (b) => b.id === 'b', now });
assert.deepEqual([ovl.rows[0].linked.count, ovl.rows[0].linked.wordsTotal], [1, 20000], 'linked-only stats cover just the linked books');

// Merge: books in pill order, no duplicates, the others retired; split: by position or property.
const mq = mergeQueues([{ id: 'q1', name: 'One', ids: ['a', 'b'] }, { id: 'q2', name: 'Two', ids: ['b', 'd'] }, { id: 'q3', name: 'Three', ids: ['c'] }], ['q1', 'q2'], 'Both');
assert.deepEqual(mq.map((q) => [q.name, q.ids, !!q.deleted]), [['Both', ['a', 'b', 'd'], false], ['Two', [], true], ['Three', ['c'], false]]);
const sAt = splitQueue([{ id: 'q1', name: 'One', ids: ['a', 'b', 'd'] }], 'q1', books, 'at', 1, 5);
assert.deepEqual(sAt.map((q) => [q.name, q.ids]), [['One', ['a']], ['One · part 2', ['b', 'd']]]);
const sFin = splitQueue([{ id: 'q1', name: 'One', ids: ['b', 'a', 'd'] }], 'q1', books, 'finished', 0, 5);
assert.deepEqual(sFin.map((q) => [q.name, q.ids]), [['One', ['b', 'd']], ['One · finished', ['a']]]);
{ const one = [{ id: 'q1', name: 'One', ids: ['b', 'd'] }]; assert.equal(splitQueue(one, 'q1', books, 'finished'), one, 'one group → unchanged'); }

// Swapping a merged duplicate's id: takes its place, or keeps the earlier place when both queued.
const sw1 = swapQueueId([{ id: 'q1', name: 'One', ids: ['a', 'quick', 'd'] }], 'quick', 'keep');
assert.deepEqual(sw1.queues[0].ids, ['a', 'keep', 'd']);
assert.match(sw1.note, /takes the quick entry’s place: “One” #2/);
const sw2 = swapQueueId([{ id: 'q1', name: 'One', ids: ['quick'] }, { id: 'q2', name: 'Two', ids: ['keep', 'x'] }], 'quick', 'keep');
assert.deepEqual(sw2.queues.map((q) => q.ids), [['keep'], ['x']]);
assert.match(sw2.note, /both were queued — one entry left, at the earlier place: “One” #1/);
assert.match(swapQueueId([{ id: 'q1', name: 'One', ids: ['keep'] }], 'quick', 'keep').note, /stays in “One” #1/);

// One tab row per queue: loose tabs first, then a row per live queue that has an open tab, in queue
// order; tabs keep their own order; a deleted queue and an unbound tab both fall to the first row.
{
  const qs = [{ id: 'q1', name: 'Morning', ids: ['b1', 'b2'] }, { id: 'qx', name: 'Gone', ids: ['b9'], deleted: true }, { id: 'q2', name: 'Novels', ids: ['b3'] }, { id: 'q3', name: 'Empty', ids: ['b7'] }];
  const tabs = [{ id: 't3', book: 'b3' }, { id: 't0' }, { id: 't2', book: 'b2' }, { id: 't9', book: 'b9' }, { id: 't1', book: 'b1' }];
  const rows = queueRows(tabs, (tb) => tb.book, qs);
  assert.deepEqual(rows.map((r) => [r.queue?.name || null, r.tabs.map((tb) => tb.id)]), [[null, ['t0', 't9']], ['Morning', ['t2', 't1']], ['Novels', ['t3']]]);
  assert.deepEqual(queueRows([], (tb) => tb.book, qs), [{ queue: null, tabs: [] }], 'the first row is always there');
  assert.deepEqual(queueRows(tabs, (tb) => tb.book, null).map((r) => r.tabs.length), [5], 'no queues: one row');
  // a book in two queues sits in the earlier one
  assert.equal(queueRows([{ id: 't', book: 'b' }], (tb) => tb.book, [{ id: 'a', ids: ['b'] }, { id: 'c', ids: ['b'] }])[1].queue.id, 'a');
}
console.log('readingQueues: all cases pass');
