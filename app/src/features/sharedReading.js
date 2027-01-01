// Reading aloud in SpeechImprover from where the reader is in Tachyread (house standard 27).
// Two cloud files, each with ONE owner:
//   shared-reading-places.json        Tachyread writes, SpeechImprover reads: the recent books, each with
//                              its place and the next words from there, so "Just speak" can start
//                              at that place. { schema: 1, owner: 'tachyread', updated,
//                              books: [{ id: <checksum>, title, wordIndex, totalWords, posUpdatedAt,
//                              words: [<Tachyread's own words from wordIndex on>] }] }
//   shared-reading-moves.json  SpeechImprover writes, Tachyread reads: how far a session read.
//                              { schema: 1, owner: 'speechimprover', moves: [{ id, book, from, to, at }] }
// A move is applied only when it is newer than this device's own last move of that book and goes
// forward (standard 30: the newest change wins); then the progress sync carries it everywhere.
// The text stays in the reader's own private cloud folder, as pocket listening's already does.
export const SHARED_READING = 'shared-reading-places.json';
export const READING_MOVES = 'shared-reading-moves.json';
const APPLIED = 'tachyread-shared-reading-applied';
const BOOKS = 6; // the most recently read books
const AHEAD = 6000; // words from the reader's place: about 40 minutes read aloud
// ponytail: a session that reads past AHEAD words stops following; a longer window costs ~6 KB per 1000 words per book

const door = () => (typeof window !== 'undefined' ? window.appFont?.cloud || null : null);
const parse = (t) => (t ? (globalThis.window?.appFont?.parseJSON ? window.appFont.parseJSON(t, 30e6) : JSON.parse(t)) : null);
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

// Pure: two copies combined, one entry per book, the newer place wins, newest BOOKS kept.
export function mergeReading(a, b) {
  const byId = new Map();
  for (const e of [...(b?.books || []), ...(a?.books || [])]) {
    if (!e || typeof e.id !== 'string' || !Array.isArray(e.words)) continue;
    const have = byId.get(e.id);
    if (!have || (e.posUpdatedAt || 0) >= (have.posUpdatedAt || 0)) byId.set(e.id, e);
  }
  const books = [...byId.values()].sort((x, y) => (y.posUpdatedAt || 0) - (x.posUpdatedAt || 0) || x.id.localeCompare(y.id)).slice(0, BOOKS);
  return { schema: 1, owner: 'tachyread', updated: books.length ? books[0].posUpdatedAt || null : null, books };
}

// Pure: one book's entry from its progress record and its words.
export function readingEntry(rec, words, title) {
  const at = Math.max(0, Math.min(rec.wordIndex || 0, words.length));
  return { id: rec.checksum, title: title || rec.fileName || '', wordIndex: at, totalWords: words.length, posUpdatedAt: rec.posUpdatedAt || 0, words: words.slice(at, at + AHEAD) };
}

// Pure: which moves to apply. `files` maps checksum -> { wordIndex, posUpdatedAt }.
export function movesToApply(doc, files, applied = new Set()) {
  if (!doc || doc.owner !== 'speechimprover' || !Array.isArray(doc.moves)) return [];
  const out = [];
  for (const m of doc.moves) {
    if (!m || typeof m.id !== 'string' || applied.has(m.id) || typeof m.book !== 'string') continue;
    const to = Math.floor(Number(m.to)); const at = Date.parse(m.at);
    const rec = files.get(m.book);
    if (!rec || !Number.isFinite(to) || !Number.isFinite(at)) { out.push({ id: m.id, skip: true }); continue; }
    const ok = at > (rec.posUpdatedAt || 0) && to > (rec.wordIndex || 0);
    out.push(ok ? { id: m.id, book: m.book, wordIndex: to, at } : { id: m.id, skip: true });
    if (ok) { rec.wordIndex = to; rec.posUpdatedAt = at; } // a later move of the same book builds on this one
  }
  return out;
}

const cache = new Map(); // checksum -> { wordIndex, posUpdatedAt, entry }: a book is re-cut only when its place moved

// On every sync, signed in only. Never shows a sign-in window.
export async function syncSharedReading({ cloud = door(), storage, readerDocFromText } = {}) {
  if (!cloud?.syncDoc || !cloud.signedIn?.()) return false;
  const s = storage || await import('../state/storage.js');
  const toDoc = readerDocFromText || (await import('../document/readerDocument.js')).readerDocFromText;

  // 1. what SpeechImprover read: move the places on before the progress sync sends them
  const files = new Map((await s.allFiles()).map((r) => [r.checksum, { wordIndex: r.wordIndex || 0, posUpdatedAt: r.posUpdatedAt || 0 }]));
  let applied;
  try { applied = new Set(JSON.parse(store()?.getItem(APPLIED) || '[]')); } catch { applied = new Set(); }
  const todo = movesToApply(parse(await cloud.read(READING_MOVES).catch(() => null)), files, applied);
  for (const m of todo) {
    applied.add(m.id);
    if (m.skip) continue;
    await s.applySyncedPosition(m.book, m.wordIndex, 'SpeechImprover', m.at);
    try { window.dispatchEvent(new CustomEvent('tachyread-position-moved', { detail: { checksum: m.book, wordIndex: m.wordIndex } })); } catch { /* non-DOM */ }
  }
  if (todo.length) try { store()?.setItem(APPLIED, JSON.stringify([...applied].slice(-500))); } catch { /* the next sync skips them anyway: they are no longer newer */ }

  // 2. the recent books, from their (possibly just moved) places
  const recs = (await s.allFiles()).filter((r) => r.checksum && r.posUpdatedAt).sort((a, b) => b.posUpdatedAt - a.posUpdatedAt).slice(0, BOOKS);
  const books = [];
  for (const r of recs) {
    const hit = cache.get(r.checksum);
    if (hit && hit.wordIndex === r.wordIndex && hit.posUpdatedAt === r.posUpdatedAt) { books.push(hit.entry); continue; }
    const payload = await s.loadDocPayload(r.checksum);
    if (!payload?.fullText) continue; // a book known only from another device: its text is not here
    const entry = readingEntry(r, toDoc(payload.fullText, payload.fileName || '').words, r.fileName || payload.fileName);
    cache.set(r.checksum, { wordIndex: r.wordIndex, posUpdatedAt: r.posUpdatedAt, entry });
    books.push(entry);
  }
  const mine = mergeReading({ books }, null);
  await cloud.syncDoc(SHARED_READING, { load: async () => mine, merge: mergeReading, save: () => {} });
  return todo.some((m) => !m.skip);
}
