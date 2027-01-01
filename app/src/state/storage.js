// IndexedDB-backed persistence using `idb`. Mirrors the WPF settings.json/global.json files
// but keyed by content checksum so renamed/moved files keep their progress.

import { openDB } from 'idb';
import { findInText } from '../features/fullTextSearch.js';
import { parseIfo, parseIdx, entryText, gunzip, pickStardictFiles } from '../features/stardict.js';
import { defaultGlobalSettings, defaultFileSettings, syncableGlobalSettings } from './settings.js';
import { mergePresence, presenceList } from '../features/presence.js';
import { writeBackup, readBackup, backupSkips, BACKUP_VERSION } from '../features/backupStream.js';
import { SPEECH_LOG_CAP } from '../features/speechLog.js';
import { compressClip } from '../features/clipCodec.js'; // (cycle: clipCodec reads clips back through this module — call-time only)
import { ownLocalKeys, withoutOurPortalEntry } from './ownKeys.js';

const DB_NAME = 'Tachyread';
const DB_VERSION = 14;

// A stable per-device id, kept in localStorage so it never syncs (each device must stay distinct).
// Drives cross-device "open files" presence.
export function getDeviceId() {
  try {
    let id = localStorage.getItem('tachyread-device-id');
    if (!id) { id = 'dev-' + (crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)); localStorage.setItem('tachyread-device-id', id); }
    return id;
  } catch { return 'dev-anon'; }
}

let _dbPromise = null;

function getDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = openDB(DB_NAME, DB_VERSION, {
    upgrade(db, _old, _new, tx) {
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'checksum' });
      }
      if (!db.objectStoreNames.contains('global')) {
        db.createObjectStore('global');
      }
      if (!db.objectStoreNames.contains('audiobook')) {
        // key: `${checksum}/${lineIndex}` → { blob, durationMs, createdAt }
        db.createObjectStore('audiobook');
      }
      if (!db.objectStoreNames.contains('audiobookManifest')) {
        db.createObjectStore('audiobookManifest'); // key: checksum → { lines: {idx: {durationMs, createdAt}} }
      }
      if (!db.objectStoreNames.contains('readstate')) {
        // key: checksum → { maskB64, lifetimeActiveMs, daily:[{date,words,ms}] }
        db.createObjectStore('readstate');
      }
      if (!db.objectStoreNames.contains('grabbed')) {
        // key: checksum → { checksum, name, createdAt, segments:[{text,image,regions,ocr}], ocr }
        // Lets grabbed/OCR'd documents reopen without repeating the capture + OCR.
        db.createObjectStore('grabbed', { keyPath: 'checksum' });
      }
      if (!db.objectStoreNames.contains('docs')) {
        // key: checksum → { checksum, fileName, fullText, source, wordToSegment, segmentCount }
        // Rebuildable doc payload so the previous session's tabs can be reopened on reconnect.
        db.createObjectStore('docs', { keyPath: 'checksum' });
      }
      // v14: file names by index, so listing the stored books never loads their text (allDocMeta).
      if (!tx.objectStore('docs').indexNames.contains('fileName')) tx.objectStore('docs').createIndex('fileName', 'fileName');
      if (!db.objectStoreNames.contains('dicts')) {
        // Imported offline StarDict dictionaries: { id, name, wordcount, type, offsetBits, idx, dict }
        // (raw .idx bytes + decompressed .dict). Reference files the user still has — left out of
        // backups (ALL_STORES) so a backup isn't dominated by a 30 MB dictionary.
        db.createObjectStore('dicts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('grabSessions')) {
        // In-progress (not-yet-opened) capture sessions, so an abandoned grab can be resumed
        // or explicitly discarded. key: id → { id, createdAt, updatedAt, step, voiceWord,
        // segments:[{text,image,layout,regions,ocrMode}], ocr, pageCount }
        db.createObjectStore('grabSessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('typingRuns')) {
        // Detailed typing-practice history (separate from reading): one record per completed run
        // { id, ts, netWpm, grossWpm, accuracy, chars, errors, words, durationMs, docName, errorKeys }
        db.createObjectStore('typingRuns', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('focusSessions')) {
        // Webcam look-away analytics: one record per reading session a camera guard was active.
        // { id, ts, watchedMs, awayMs, distractions, docName }
        db.createObjectStore('focusSessions', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('fsHandles')) {
        // File System Access handles (e.g. the chosen sync folder). Structured-cloneable but NOT
        // JSON, so this store is deliberately kept OUT of export/import. key string → handle.
        db.createObjectStore('fsHandles');
      }
      if (!db.objectStoreNames.contains('notes')) {
        // Per-document notes / annotations. key: checksum → { notes: [{ id, wordIndex, text,
        // color, createdAt, updatedAt, deleted }] }. Soft-deleted (tombstone) so deletes sync.
        db.createObjectStore('notes');
      }
      if (!db.objectStoreNames.contains('library')) {
        // The Literary Journey reading tracker (the user's own ~3.5k-book library, imported —
        // NOT bundled). Out-of-line string keys, one record each so cross-device merges are per
        // item: `book:<id>` → book + {updatedAt, deleted}; `refs:authors|genres|subgenres` and
        // `meta` → reference singletons; `binding` → {map:{checksum→bookId}}; `ai` → AI outputs +
        // the cowork instruction. In ALL_STORES since 2027-01: it used to be left out of the
        // backup for its size, and "Delete everything" after an export then erased it for good.
        db.createObjectStore('library');
      }
      if (!db.objectStoreNames.contains('translations')) {
        // Translation cache for the translate obscure mode / parallel view: key
        // `provider:source:target:hash(text)` → translated string. Pure cache (regenerable,
        // costs API quota to rebuild) — excluded from backups on purpose.
        db.createObjectStore('translations');
      }
      if (!db.objectStoreNames.contains('apiUsage')) {
        // API spend log: one record per Anthropic/ElevenLabs call, for the spend dashboard.
        // { id, ts, provider, model, source, inTokens, outTokens, chars, costUsd }. Local-only
        // (out of ALL_STORES / backups) — it's diagnostic, like appLog.
        db.createObjectStore('apiUsage', { keyPath: 'id', autoIncrement: true });
      }
    },
  });
  return _dbPromise;
}

// Per-document reading state: the bit-packed read mask + lifetime active ms + daily history.
// Kept out of the FileSettings record because the mask can be large; saved on a throttle.
export async function loadReadState(checksum) {
  if (!checksum) return null;
  const db = await getDB();
  return (await db.get('readstate', checksum)) || null;
}

// Once "Delete everything" or a restore has begun, what the running app still holds is the OLD
// data. Its timed saves, and the ones it makes as the page leaves, must not land on top of what was
// just wiped or restored (the caller reloads when it is done; a restore that fails lifts this).
// ponytail: only the saves a timer or a leaving page makes by themselves; a setting changed by hand
// in that last second goes through too (saveGlobal is sealed, the smaller stores are not).
let sealed = false;

export async function saveReadState(checksum, state) {
  if (!checksum || sealed) return;
  const db = await getDB();
  await db.put('readstate', state, checksum);
}

// ── Diagnostic log — a small, capped, clearable local event log (errors + notable events), so
// "it failed for unclear reasons" has somewhere to look. Stored under the `global` store (no schema
// bump); writes are serialized through a chain so concurrent appends can't clobber each other.
let _logChain = Promise.resolve();
export function appendAppLog(tag, message) {
  _logChain = _logChain
    .then(async () => {
      const db = await getDB();
      const arr = (await db.get('global', 'appLog')) || [];
      arr.push({ ts: Date.now(), tag, message: String(message ?? '').slice(0, 600) });
      while (arr.length > 500) arr.shift();
      await db.put('global', arr, 'appLog');
    })
    .catch(() => { /* logging must never throw */ });
  return _logChain;
}
export async function getAppLog() {
  const db = await getDB();
  return (await db.get('global', 'appLog')) || [];
}
export async function clearAppLog() {
  const db = await getDB();
  await db.delete('global', 'appLog');
}

// Reading-aloud session records (features/speechLog.js) — device-local, capped, in the full backup.
export function appendSpeechLog(rec) {
  _logChain = _logChain
    .then(async () => {
      const db = await getDB();
      const arr = (await db.get('global', 'speechLog')) || [];
      arr.push(rec);
      if (arr.length > SPEECH_LOG_CAP) arr.splice(0, arr.length - SPEECH_LOG_CAP);
      await db.put('global', arr, 'speechLog');
    })
    .catch(() => { /* logging must never throw */ });
  return _logChain;
}
export async function getSpeechLog() {
  const db = await getDB();
  return (await db.get('global', 'speechLog')) || [];
}

// ── API spend log — one record per Anthropic/ElevenLabs call, for the spend dashboard. Best-effort:
// recording must never break the API call itself. Capped so a heavy audiobook run can't grow it.
const API_USAGE_CAP = 5000;
export async function recordApiUsage(entry) {
  try {
    const db = await getDB();
    await db.add('apiUsage', { ts: Date.now(), ...entry });
    const keys = await db.getAllKeys('apiUsage');
    if (keys.length > API_USAGE_CAP) {
      const tx = db.transaction('apiUsage', 'readwrite');
      for (const k of keys.slice(0, keys.length - API_USAGE_CAP)) await tx.store.delete(k);
      await tx.done;
    }
  } catch { /* logging is best-effort */ }
}
export async function getApiUsage() {
  const db = await getDB();
  return (await db.getAll('apiUsage')).sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
export async function clearApiUsage() {
  const db = await getDB();
  await db.clear('apiUsage');
}

// ── Read-sections registry: a content fingerprint (see document/sectionHash) for every section a
// user has FINISHED, in any file. Lets a successive edition recognize chapters as already read even
// though the file checksum differs. Stored in the `global` store (map hash → { title, words, file,
// at }); capped. Local diagnostic-style data — kept out of ALL_STORES / backups.
const READ_SECTIONS_CAP = 8000;
export async function getReadSections() {
  const db = await getDB();
  return (await db.get('global', 'readSections')) || {};
}
// Writes are serialized through a chain: several sections often finish in the same poll cycle, and
// concurrent read-modify-write on the single map would otherwise clobber all but the last one.
let _readSecChain = Promise.resolve();
export function addReadSection(hash, meta = {}) {
  if (!hash) return _readSecChain;
  _readSecChain = _readSecChain
    .then(async () => {
      const db = await getDB();
      const map = (await db.get('global', 'readSections')) || {};
      if (!map[hash]) map[hash] = { title: meta.title || '', words: meta.words || 0, file: meta.file || '', at: Date.now() };
      const keys = Object.keys(map);
      if (keys.length > READ_SECTIONS_CAP) {
        keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
        for (const k of keys.slice(0, keys.length - READ_SECTIONS_CAP)) delete map[k];
      }
      await db.put('global', map, 'readSections');
    })
    .catch(() => { /* best-effort */ });
  return _readSecChain;
}

// Translation cache (see the `translations` store note above).
export async function getCachedTranslation(key) {
  const db = await getDB();
  return (await db.get('translations', key)) ?? null;
}
export async function putCachedTranslation(key, text) {
  const db = await getDB();
  try { await db.put('translations', text, key); } catch { /* quota — cache only */ }
}

// Audiobook download folders: [{ id, name, autoSync, handle, books: { checksum: syncState } }].
// The DIRECTORY HANDLES are structured-cloned into IndexedDB (they can't be JSON'd), so this lives
// under its own key in the `global` store rather than inside settings — and it is device-local by
// nature: a folder on this machine means nothing on another device.
export async function getAbFolders() {
  const db = await getDB();
  return (await db.get('global', 'abFolders')) || [];
}
export async function setAbFolders(list) {
  const db = await getDB();
  await db.put('global', list || [], 'abFolders');
}

export async function loadGlobal() {
  const db = await getDB();
  const data = (await db.get('global', 'settings')) || defaultGlobalSettings();
  return { ...defaultGlobalSettings(), ...data };
}

export async function saveGlobal(g) {
  if (sealed) return;
  const db = await getDB();
  await db.put('global', g, 'settings');
}

export async function loadFile(checksum) {
  if (!checksum) return null;
  const db = await getDB();
  return (await db.get('files', checksum)) || null;
}

// Counts this page's writes to the reading records, so a screen that has them all loaded can tell
// "nothing changed" without reading them again (Trackyread, on coming back to its tab).
let _filesRev = 0;
export const filesRev = () => _filesRev;

export async function saveFile(settings) {
  if (!settings.contentChecksum || sealed) return;
  _filesRev++;
  const db = await getDB();
  // updatedAt / posUpdatedAt / posDevice arrive from the caller (AppContext persist loop), which
  // stamps them only when the reusable settings / position ACTUALLY change — stamping here on
  // every save would let a fresh open clobber another device's customizations in the cloud LWW.
  await db.put('files', { ...settings, checksum: settings.contentChecksum });
}

export async function allFiles() {
  const db = await getDB();
  return await db.getAll('files');
}

export async function deleteFile(checksum) {
  const db = await getDB();
  _filesRev++;
  await db.delete('files', checksum);
}

// Lightweight {checksum, fileName} for every persisted doc payload — lets the reading history label
// books (even ones opened before names were stored in FileSettings) without holding every full text
// in memory at once (cursor walk, one record live at a time).
export async function allDocMeta() {
  const db = await getDB();
  const store = db.transaction('docs').store;
  const out = [];
  // The index holds just the names: reading cursor.value here would load every book's whole text
  // (and a PDF's bytes) to learn its name. A nameless record has nothing to list, so it is skipped.
  if (store.indexNames.contains('fileName')) {
    let cursor = await store.index('fileName').openKeyCursor();
    while (cursor) { out.push({ checksum: cursor.primaryKey, fileName: cursor.key }); cursor = await cursor.continue(); }
    return out;
  }
  let cursor = await store.openCursor(); // a database restored without the index: the slow walk
  while (cursor) {
    out.push({ checksum: cursor.value.checksum, fileName: cursor.value.fileName });
    cursor = await cursor.continue();
  }
  return out;
}

// Grabbed/OCR'd documents (text + original images + OCR config) so they reopen without
// repeating the capture + recognition. Keyed by the doc's content checksum.
export async function saveGrabbed(record) {
  if (!record?.checksum) return;
  const db = await getDB();
  await db.put('grabbed', { ...record });
}

export async function loadGrabbed(checksum) {
  if (!checksum) return null;
  const db = await getDB();
  return (await db.get('grabbed', checksum)) || null;
}

export async function allGrabbed() {
  const db = await getDB();
  return await db.getAll('grabbed');
}

export async function deleteGrabbed(checksum) {
  const db = await getDB();
  await db.delete('grabbed', checksum);
}

// In-progress grab sessions (resumable / discardable). Keyed by a generated id.
export async function saveGrabSession(rec) {
  if (!rec?.id) return;
  const db = await getDB();
  try {
    await db.put('grabSessions', { ...rec });
  } catch {
    /* images may exceed quota — fail quietly rather than break the wizard */
  }
}

export async function allGrabSessions() {
  const db = await getDB();
  return await db.getAll('grabSessions');
}

export async function deleteGrabSession(id) {
  if (!id) return;
  const db = await getDB();
  await db.delete('grabSessions', id);
}

// Rebuildable doc payloads (text + source) keyed by checksum — used to restore session tabs.
export async function saveDocPayload(rec) {
  if (!rec?.checksum || sealed) return;
  const db = await getDB();
  try {
    await db.put('docs', { ...rec });
  } catch {
    // Source (e.g. a large PDF's bytes) may exceed quota or be non-cloneable — keep the text.
    try { await db.put('docs', { checksum: rec.checksum, fileName: rec.fileName, fullText: rec.fullText }); } catch { /* give up */ }
  }
}

export async function loadDocPayload(checksum) {
  if (!checksum) return null;
  const db = await getDB();
  return (await db.get('docs', checksum)) || null;
}

// Whether this device holds the document at all, answered from the key alone: asking for the record
// would load the whole text (and a PDF's bytes) to say yes.
export async function hasDocPayload(checksum) {
  if (!checksum) return false;
  const db = await getDB();
  return (await db.getKey('docs', checksum)) !== undefined;
}

// ── Offline dictionaries (StarDict) ─────────────────────────────────────────────────────────────
export async function importStardict(files) {
  const { ifo, idx, dict, compressed } = pickStardictFiles(files);
  const info = parseIfo(await ifo.text());
  const idxBytes = new Uint8Array(await idx.arrayBuffer());
  const raw = new Uint8Array(await dict.arrayBuffer());
  const dictBytes = compressed ? await gunzip(raw) : raw;
  const words = parseIdx(idxBytes, info.offsetBits).size;
  if (!words) throw new Error('That .idx file has no entries');
  const rec = { id: `d_${Date.now().toString(36)}`, name: info.bookname, wordcount: words, type: info.type, offsetBits: info.offsetBits, idx: idxBytes, dict: dictBytes, createdAt: Date.now() };
  const db = await getDB();
  await db.put('dicts', rec);
  _dictCache = null;
  return { id: rec.id, name: rec.name, wordcount: words };
}
export async function listDicts() {
  const db = await getDB();
  return (await db.getAll('dicts')).map(({ id, name, wordcount, createdAt, dict }) => ({ id, name, wordcount, createdAt, bytes: dict?.byteLength || 0 }));
}
export async function deleteDict(id) {
  const db = await getDB();
  await db.delete('dicts', id);
  _dictCache = null;
}
// Word → [{ dict, text }] across every imported dictionary. Index maps are built once per session.
let _dictCache = null;
export async function lookupOffline(word) {
  const w = String(word || '').toLowerCase();
  if (!w) return [];
  if (!_dictCache) {
    const db = await getDB();
    _dictCache = (await db.getAll('dicts')).map((d) => ({ name: d.name, type: d.type, dict: d.dict, map: parseIdx(d.idx, d.offsetBits) }));
  }
  const out = [];
  for (const d of _dictCache) {
    const hit = d.map.get(w);
    if (hit) out.push({ dict: d.name, text: entryText(d.dict, hit[0], hit[1], d.type) });
  }
  return out;
}

// Search every stored document's text (see features/fullTextSearch.js). One record at a time off a
// cursor so a big library never sits in memory whole; `shouldStop()` lets a newer query cancel.
export async function searchAllDocs(query, { caseSensitive = false, perDoc = 3, shouldStop = () => false } = {}) {
  const db = await getDB();
  const out = [];
  let cursor = await db.transaction('docs').store.openCursor();
  while (cursor && !shouldStop()) {
    const rec = cursor.value;
    const r = findInText(rec?.fullText || '', query, { caseSensitive, max: perDoc });
    if (r.count) out.push({ checksum: rec.checksum, fileName: rec.fileName || rec.checksum.slice(0, 8), ...r });
    cursor = await cursor.continue();
  }
  return out.sort((a, b) => b.count - a.count);
}

export async function deleteDocPayload(checksum) {
  const db = await getDB();
  await db.delete('docs', checksum);
}

// The set of open tabs (ordered) + active tab, so a fresh load can reconnect to the last session.
export async function loadSession() {
  const db = await getDB();
  return (await db.get('global', 'session')) || null;
}

export async function saveSession(session) {
  if (sealed) return;
  const db = await getDB();
  await db.put('global', session, 'session');
}

export async function clearSession() {
  const db = await getDB();
  await db.delete('global', 'session');
}

// Typing-practice history (separate from reading history).
export async function saveTypingRun(run) {
  const db = await getDB();
  await db.add('typingRuns', { ...run });
}

export async function allTypingRuns() {
  const db = await getDB();
  return await db.getAll('typingRuns');
}

// Clearing is remembered (and synced, see mergeTypingDocs) so another device's copy of the old
// runs doesn't put them back.
const TYPING_CLEARED = 'tachyread-typing-cleared';
export function typingClearedAt() { try { return Number(localStorage.getItem(TYPING_CLEARED)) || 0; } catch { return 0; } }
export async function clearTypingRuns() {
  const db = await getDB();
  await db.clear('typingRuns');
  try { localStorage.setItem(TYPING_CLEARED, String(Date.now())); } catch { /* private mode */ }
}
// The merged cloud copy, brought into this device: runs it lacks are added, cleared ones removed.
export async function importTypingRuns(doc) {
  const db = await getDB();
  const cleared = Math.max(typingClearedAt(), Number(doc?.clearedBefore) || 0);
  const tx = db.transaction('typingRuns', 'readwrite');
  const have = new Set();
  for (let cur = await tx.store.openCursor(); cur; cur = await cur.continue()) {
    if (cur.value.ts <= cleared) await cur.delete(); else have.add(cur.value.ts);
  }
  for (const r of doc?.runs || []) if (r.ts > cleared && !have.has(r.ts)) await tx.store.add({ ...r });
  await tx.done;
  try { if (cleared) localStorage.setItem(TYPING_CLEARED, String(cleared)); } catch { /* private mode */ }
}

// Webcam look-away analytics (one record per camera-on reading session).
export async function saveFocusSession(rec) {
  const db = await getDB();
  await db.add('focusSessions', { ...rec });
}
export async function allFocusSessions() {
  const db = await getDB();
  return db.getAll('focusSessions');
}
export async function clearFocusSessions() {
  const db = await getDB();
  await db.clear('focusSessions');
}

// Audiobook clips — MULTIPLE per chunk, ordered by priority so the reader plays the top one and you
// can keep alternates. `source`: 'mic' (recorded voice, always outranks TTS) or 'tts' (Piper, with a
// `voiceId`). Blobs live in the `audiobook` store keyed by `${checksum}/${line}/${clipId}`; per-clip
// metadata (source/voice/time/duration/size) lives in the manifest's ordered `clips` array so the
// manager can list clips without reading the audio. Legacy single-clip books (blob at the un-suffixed
// key, scalar meta on the manifest entry) are read transparently as a one-element list.
const padLine = (n) => String(n).padStart(5, '0');
const legacyBlobKey = (cs, line) => `${cs}/${padLine(line)}`;
const clipBlobKey = (cs, line, id) => (id === 'legacy' ? legacyBlobKey(cs, line) : `${cs}/${padLine(line)}/${id}`);
// Section-boundary extras (intro/outro music, a spoken section title) live under a distinct key
// namespace so they never collide with a chunk's clips. Keyed by the section's first-chunk line.
const SEC_ROLES = ['intro', 'title', 'outro'];
const secBlobKey = (cs, firstLine, role, id) => `${cs}/S${padLine(firstLine)}/${role}/${id}`;
// Manifest line entry → ordered clip-metadata list (mic clips forced ahead of TTS, else insertion order).
export function entryClips(entry) {
  if (!entry) return [];
  let clips;
  if (Array.isArray(entry.clips)) clips = entry.clips;
  else if (entry.durationMs != null || entry.source || entry.voiceId) {
    clips = [{ id: 'legacy', source: entry.source || 'tts', voiceId: entry.voiceId || null, createdAt: entry.createdAt || 0, durationMs: entry.durationMs || 0, sizeBytes: entry.sizeBytes || 0 }];
  } else clips = [];
  return clips
    .map((c, i) => [c, i])
    .sort((a, b) => (a[0].source === 'mic' ? 0 : 1) - (b[0].source === 'mic' ? 0 : 1) || a[1] - b[1])
    .map((x) => x[0]);
}

// Add a clip for a chunk (does NOT replace existing ones). Returns the new clip id.
export async function addAudioClip(checksum, line, blob, meta = {}) {
  blob = await compressClip(blob); // WAV → Ogg Opus where the browser can (clipCodec.js); durationMs was measured on the original
  const db = await getDB();
  const source = meta.source || 'tts';
  const id = `${source}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  await db.put('audiobook', { blob, durationMs: meta.durationMs || 0, createdAt: now, source, voiceId: meta.voiceId || null, sizeBytes: blob.size }, clipBlobKey(checksum, line, id));
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  const entry = manifest.lines[line] || {};
  const clips = entryClips(entry);
  clips.unshift({ id, source, voiceId: meta.voiceId || null, createdAt: now, durationMs: meta.durationMs || 0, sizeBytes: blob.size, quality: meta.quality || null, tag: meta.tag || null }); // tag 'listen' = pocket-listening render, prunable once heard
  entry.clips = entryClips({ clips });
  entry.spanEndLine = meta.spanEndLine != null ? meta.spanEndLine : (entry.spanEndLine != null ? entry.spanEndLine : line);
  // shed any legacy scalar meta now that we track a clips[] array
  delete entry.durationMs; delete entry.source; delete entry.voiceId; delete entry.createdAt;
  manifest.lines[line] = entry;
  await db.put('audiobookManifest', manifest, checksum);
  return id;
}

// Back-compat shim (old callers pass durationMs positionally). Adds a clip.
export async function saveAudioClip(checksum, line, blob, durationMs, meta = {}) {
  return addAudioClip(checksum, line, blob, { ...meta, durationMs });
}

// The active (highest-priority) clip blob for a chunk — what the reader plays.
export async function getAudioClip(checksum, line) {
  const db = await getDB();
  const manifest = await db.get('audiobookManifest', checksum);
  const clips = entryClips(manifest?.lines?.[line]);
  if (!clips.length) return await db.get('audiobook', legacyBlobKey(checksum, line));
  return await db.get('audiobook', clipBlobKey(checksum, line, clips[0].id));
}

export async function getAudioClipById(checksum, line, id) {
  const db = await getDB();
  return await db.get('audiobook', clipBlobKey(checksum, line, id));
}

// Swap a clip's bytes (after compression); the manifest's sizeBytes follows.
export async function replaceAudioClipBlob(checksum, line, id, blob) {
  const db = await getDB();
  const key = clipBlobKey(checksum, line, id);
  const rec = await db.get('audiobook', key);
  if (!rec) return;
  await db.put('audiobook', { ...rec, blob, sizeBytes: blob.size }, key);
  const manifest = await db.get('audiobookManifest', checksum);
  const entry = manifest?.lines?.[line];
  if (!entry) return;
  manifest.lines[line] = { ...entry, clips: entryClips(entry).map((c) => (c.id === id ? { ...c, sizeBytes: blob.size } : c)) };
  await db.put('audiobookManifest', manifest, checksum);
}

// Delete one clip. Removes the chunk from the manifest if it was the last.
export async function deleteAudioClipById(checksum, line, id) {
  const db = await getDB();
  await db.delete('audiobook', clipBlobKey(checksum, line, id));
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  const entry = manifest.lines[line];
  if (!entry) return;
  const clips = entryClips(entry).filter((c) => c.id !== id);
  if (clips.length) manifest.lines[line] = { ...entry, clips, durationMs: undefined, source: undefined, voiceId: undefined, createdAt: undefined };
  else delete manifest.lines[line];
  await db.put('audiobookManifest', manifest, checksum);
}

// Delete every clip for a chunk.
export async function deleteAudioChunk(checksum, line) {
  const db = await getDB();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  for (const c of entryClips(manifest.lines[line])) await db.delete('audiobook', clipBlobKey(checksum, line, c.id));
  delete manifest.lines[line];
  await db.put('audiobookManifest', manifest, checksum);
}

// Set the priority order of a chunk's clips (mic clips stay ahead of TTS regardless).
export async function reorderAudioClips(checksum, line, orderedIds) {
  const db = await getDB();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  const entry = manifest.lines[line];
  if (!entry) return;
  const byId = new Map(entryClips(entry).map((c) => [c.id, c]));
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  manifest.lines[line] = { ...entry, clips: entryClips({ clips: ordered }) };
  await db.put('audiobookManifest', manifest, checksum);
}

// ── Your own audiobook, synced to the text (features/audioSync.js) ─────────────────────────────────
// The audio files live in the audiobook store under `${checksum}/sync/${i}`; the manifest's `sync`
// holds { files: [{ name, type, durationMs }], anchors: [[wordIndex, fileIndex, ms]], model, at }.
export async function saveAudioSync(checksum, { files, blobs, anchors, model }) {
  const db = await getDB();
  const old = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  for (let i = 0; i < (old.sync?.files?.length || 0); i++) await db.delete('audiobook', `${checksum}/sync/${i}`);
  for (let i = 0; i < blobs.length; i++) await db.put('audiobook', { blob: blobs[i] }, `${checksum}/sync/${i}`);
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  manifest.sync = { files, anchors, model, at: Date.now() };
  await db.put('audiobookManifest', manifest, checksum);
}
export async function getAudioSync(checksum) {
  if (!checksum) return null;
  const db = await getDB();
  return (await db.get('audiobookManifest', checksum))?.sync || null;
}
export async function getSyncFile(checksum, i) {
  const db = await getDB();
  return (await db.get('audiobook', `${checksum}/sync/${i}`))?.blob || null;
}
export async function deleteAudioSync(checksum) {
  const db = await getDB();
  const manifest = await db.get('audiobookManifest', checksum);
  if (!manifest?.sync) return;
  for (let i = 0; i < manifest.sync.files.length; i++) await db.delete('audiobook', `${checksum}/sync/${i}`);
  delete manifest.sync;
  await db.put('audiobookManifest', manifest, checksum);
}

export async function getAudiobookManifest(checksum) {
  const db = await getDB();
  return (await db.get('audiobookManifest', checksum)) || { lines: {} };
}

// Every book's manifest in one walk, for the Audiobook command centre's library + analytics. Reads
// only manifests (clip metadata), never blobs — a 2 GB library costs a few hundred KB here.
export async function allAudiobookManifests() {
  const db = await getDB();
  const out = [];
  let cursor = await db.transaction('audiobookManifest').store.openCursor();
  while (cursor) {
    out.push({ checksum: cursor.key, ...cursor.value });
    cursor = await cursor.continue();
  }
  return out;
}

// Stamp a book's identity + chunk count onto its manifest. Coverage is meaningless without knowing
// how many chunks the book HAS, and the manifest only records the ones already generated — so the
// count is written whenever something parses the document, and the library reads it back for free.
export async function setAudiobookMeta(checksum, meta = {}) {
  if (!checksum) return;
  const db = await getDB();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  if (meta.chunks != null) manifest.chunks = meta.chunks;
  if (meta.fileName) manifest.fileName = meta.fileName;
  if (meta.words != null) manifest.words = meta.words;
  await db.put('audiobookManifest', manifest, checksum);
}

// Total bytes of a book's audio clips (for the manager's storage readout).
export async function audiobookSize(checksum) {
  const manifest = await getAudiobookManifest(checksum);
  let bytes = 0, clips = 0;
  for (const line of Object.keys(manifest.lines)) {
    for (const c of entryClips(manifest.lines[line])) { bytes += c.sizeBytes || 0; clips++; }
  }
  for (const fl of Object.keys(manifest.sections || {})) {
    for (const role of SEC_ROLES) { const c = manifest.sections[fl][role]; if (c) { bytes += c.sizeBytes || 0; clips++; } }
  }
  return { bytes, clips, chunks: Object.keys(manifest.lines).length };
}

// ── Section-boundary extras: one clip per (section, role). role ∈ intro|title|outro. Music (intro/
// outro) is imported audio; the title is a spoken section title (TTS or recorded). One clip per slot
// (setting replaces the old one) — no priority list, unlike chunk clips. `firstLine` = the section's
// first-chunk start line (its stable identity for a given document).
export async function setSectionExtra(checksum, firstLine, role, blob, meta = {}) {
  if (!SEC_ROLES.includes(role)) throw new Error(`bad section role: ${role}`);
  const db = await getDB();
  const id = `${role}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  if (!manifest.sections) manifest.sections = {};
  const entry = manifest.sections[firstLine] || {};
  if (entry[role]?.id) { try { await db.delete('audiobook', secBlobKey(checksum, firstLine, role, entry[role].id)); } catch { /* */ } }
  await db.put('audiobook', { blob, durationMs: meta.durationMs || 0, createdAt: now, source: meta.source || 'music', voiceId: meta.voiceId || null, sizeBytes: blob.size }, secBlobKey(checksum, firstLine, role, id));
  entry[role] = { id, source: meta.source || 'music', voiceId: meta.voiceId || null, createdAt: now, durationMs: meta.durationMs || 0, sizeBytes: blob.size };
  if (role === 'title' && meta.titleText != null) entry.titleText = meta.titleText;
  manifest.sections[firstLine] = entry;
  await db.put('audiobookManifest', manifest, checksum);
  return id;
}

export async function deleteSectionExtra(checksum, firstLine, role) {
  const db = await getDB();
  const manifest = await db.get('audiobookManifest', checksum);
  const entry = manifest?.sections?.[firstLine];
  if (!entry?.[role]) return;
  try { await db.delete('audiobook', secBlobKey(checksum, firstLine, role, entry[role].id)); } catch { /* */ }
  delete entry[role];
  if (!SEC_ROLES.some((r) => entry[r])) delete manifest.sections[firstLine];
  await db.put('audiobookManifest', manifest, checksum);
}

export async function getSectionExtraBlob(checksum, firstLine, role, id) {
  const db = await getDB();
  const rec = await db.get('audiobook', secBlobKey(checksum, firstLine, role, id));
  return rec?.blob || null;
}

// ── Notes / annotations ─────────────────────────────────────────────────────────────────────
// Per-document, keyed by content checksum so the same book shares notes across devices. Each note is
// optionally anchored to a wordIndex (null = a general note on the whole document). Deletes are
// tombstones ({ deleted: true }) so they propagate through the union / last-write-wins cloud merge.
export async function getNotes(checksum, includeDeleted = false) {
  if (!checksum) return [];
  const db = await getDB();
  const rec = (await db.get('notes', checksum)) || { notes: [] };
  const list = rec.notes || [];
  return includeDeleted ? list : list.filter((n) => !n.deleted);
}

// Every live document note across every file — the all-notes manager's feed.
export async function allNotes() {
  const db = await getDB();
  const out = [];
  let cursor = await db.transaction('notes').store.openCursor();
  while (cursor) {
    for (const n of cursor.value?.notes || []) if (!n.deleted) out.push({ checksum: cursor.key, ...n });
    cursor = await cursor.continue();
  }
  return out;
}

export async function saveNote(checksum, note) {
  if (!checksum) return null;
  const db = await getDB();
  const rec = (await db.get('notes', checksum)) || { notes: [] };
  const now = Date.now();
  const id = note.id || `n_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const idx = rec.notes.findIndex((n) => n.id === id);
  const merged = {
    id, wordIndex: note.wordIndex ?? null, text: note.text || '', color: note.color || null,
    // Highlights: a word range plus the quoted text (kind 'highlight'); plain notes have neither.
    ...((note.kind || rec.notes[idx]?.kind) === 'highlight' ? {
      kind: 'highlight',
      endWordIndex: note.endWordIndex ?? rec.notes[idx]?.endWordIndex ?? note.wordIndex ?? null,
      quote: note.quote ?? rec.notes[idx]?.quote ?? '',
    } : {}),
    // Optional ToC-section attachment { title, start }. Kept verbatim: if the section is later
    // renamed/removed the note shows as orphaned, never deleted.
    section: note.section || (idx >= 0 ? rec.notes[idx].section : null) || null,
    createdAt: idx >= 0 ? rec.notes[idx].createdAt : now, updatedAt: now, deleted: !!note.deleted,
  };
  if (idx >= 0) rec.notes[idx] = merged; else rec.notes.push(merged);
  await db.put('notes', rec, checksum);
  notesChanged(checksum);
  return merged;
}

export async function deleteNote(checksum, id) {
  const db = await getDB();
  const rec = (await db.get('notes', checksum)) || { notes: [] };
  const i = rec.notes.findIndex((n) => n.id === id);
  if (i >= 0) { rec.notes[i] = { ...rec.notes[i], deleted: true, updatedAt: Date.now() }; await db.put('notes', rec, checksum); notesChanged(checksum); }
}
// The Lines pane draws highlights — tell it when a document's notes change.
function notesChanged(checksum) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tr-notes', { detail: checksum }));
}

// ── Literary Journey library (the reading tracker) ───────────────────────────────────────────────
// One record per key in the `library` store. Books are keyed `book:<id>` with a soft-delete tombstone
// so removals propagate through the same union / last-write-wins merge the cloud file uses. Reference
// data (authors/genres/subgenres/meta) are LWW singletons; `binding` links app documents (by content
// checksum) to tracker book ids; `ai` holds AI-generated recs/analysis/tree + the cowork instruction.
async function libraryCursor(fn) {
  const db = await getDB();
  let cursor = await db.transaction('library').store.openCursor();
  while (cursor) { fn(cursor.key, cursor.value); cursor = await cursor.continue(); }
}

export async function getLibraryBooks(includeDeleted = false) {
  const out = [];
  await libraryCursor((key, val) => {
    if (typeof key === 'string' && key.startsWith('book:') && (includeDeleted || !val.deleted)) out.push(val);
  });
  return out;
}

// One book by id — for callers that need a couple of specific books (the tab bar's ★) and would
// otherwise read the whole shelf to find them.
export async function getLibraryBook(id) {
  if (!id) return null;
  const db = await getDB();
  return (await db.get('library', `book:${id}`)) || null;
}

export async function saveLibraryBook(book) {
  if (!book?.id) return null;
  const db = await getDB();
  const rec = { ...book, updatedAt: Date.now(), deleted: !!book.deleted };
  try { await db.put('library', rec, `book:${book.id}`); } catch { /* quota — skip */ }
  await markLibraryChanged();
  return rec;
}

export async function deleteLibraryBook(id) {
  const db = await getDB();
  const rec = await db.get('library', `book:${id}`);
  if (rec) { await db.put('library', { ...rec, deleted: true, updatedAt: Date.now() }, `book:${id}`); await markLibraryChanged(); }
}

export async function getLibraryRef(kind) {
  const db = await getDB();
  return (await db.get('library', `refs:${kind}`))?.data || null;
}
export async function saveLibraryRef(kind, data) {
  const db = await getDB();
  await db.put('library', { data, updatedAt: Date.now() }, `refs:${kind}`);
  await markLibraryChanged();
}

export async function getBinding() {
  const db = await getDB();
  return (await db.get('library', 'binding'))?.map || {};
}

// ── Cross-device presence: which files are open on other devices (last-known, via sync). Stored in
// the `global` store under 'presence' = { self: {open, at}, peers: [{deviceId,name,at,open}] }. Its
// own key (not inside settings) so frequent self updates never race the settings writer.
export async function getPresence() {
  const db = await getDB();
  return (await db.get('global', 'presence')) || { self: null, peers: [] };
}
export async function getPresencePeers() {
  return (await getPresence()).peers || [];
}
// Record THIS device's currently-open file checksums (called whenever tabs open/close).
export async function setSelfPresence(openChecksums) {
  const db = await getDB();
  const pres = (await db.get('global', 'presence')) || { self: null, peers: [] };
  pres.self = { open: [...new Set((openChecksums || []).filter(Boolean))], at: Date.now() };
  await db.put('global', pres, 'presence');
}
// Merge an incoming presence list (from a synced bundle) into the known peers, and notify the UI.
export async function applyRemotePresence(incoming) {
  if (!Array.isArray(incoming) || !incoming.length) return;
  const db = await getDB();
  const pres = (await db.get('global', 'presence')) || { self: null, peers: [] };
  pres.peers = mergePresence(pres.peers, incoming, { selfId: getDeviceId() });
  await db.put('global', pres, 'presence');
  if (typeof window !== 'undefined') { try { window.dispatchEvent(new Event('tachyread-presence-changed')); } catch { /* non-DOM */ } }
}
export async function setBinding(checksum, bookId) {
  if (!checksum) return;
  const db = await getDB();
  const rec = (await db.get('library', 'binding')) || { map: {} };
  if (bookId) rec.map[checksum] = bookId; else delete rec.map[checksum];
  rec.updatedAt = Date.now();
  await db.put('library', rec, 'binding');
  await markLibraryChanged();
  try { window.dispatchEvent(new Event('tachyread-bindings-changed')); } catch { /* non-DOM */ }
  return rec.map;
}

// Anthology/collection support: a tracker book can bind to a SECTION of a document instead of the
// whole file — `sections: { [checksum]: { [bookId]: { title, start, end } } }` on the binding
// record (word-index span captured from the ToC at link time). Rides the same sync/export.
export async function getSectionBindings() {
  const db = await getDB();
  return (await db.get('library', 'binding'))?.sections || {};
}
export async function setSectionBinding(checksum, bookId, span) {
  if (!checksum || !bookId) return;
  const db = await getDB();
  const rec = (await db.get('library', 'binding')) || { map: {} };
  const sections = { ...(rec.sections || {}) };
  const forDoc = { ...(sections[checksum] || {}) };
  if (span) forDoc[bookId] = { title: span.title || '', start: span.start | 0, end: span.end | 0 };
  else delete forDoc[bookId];
  if (Object.keys(forDoc).length) sections[checksum] = forDoc; else delete sections[checksum];
  rec.sections = sections;
  rec.updatedAt = Date.now();
  await db.put('library', rec, 'binding');
  await markLibraryChanged();
  try { window.dispatchEvent(new Event('tachyread-bindings-changed')); } catch { /* non-DOM */ }
  return sections;
}

// Cross-book / series notes: one note spanning several books (bookIds) and/or a whole series
// (series name). Kept as a single keyed list with per-item LWW merge on import, tombstoned deletes.
export async function getCrossNotes(includeDeleted = false) {
  const db = await getDB();
  const list = (await db.get('library', 'crossNotes'))?.list || [];
  return includeDeleted ? list : list.filter((n) => !n.deleted);
}
export async function saveCrossNote(note) {
  const db = await getDB();
  const rec = (await db.get('library', 'crossNotes')) || { list: [] };
  const now = Date.now();
  const id = note.id || `xn_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const idx = rec.list.findIndex((n) => n.id === id);
  const merged = {
    id,
    bookIds: [...new Set(note.bookIds || [])],
    series: note.series || null,
    type: note.type || 'other',
    text: String(note.text || ''),
    source: note.source || 'user',
    createdAt: idx >= 0 ? rec.list[idx].createdAt : now,
    updatedAt: now,
    deleted: !!note.deleted,
  };
  if (idx >= 0) rec.list[idx] = merged; else rec.list.push(merged);
  rec.updatedAt = now;
  await db.put('library', rec, 'crossNotes');
  await markLibraryChanged();
  return merged;
}
export async function deleteCrossNote(id) {
  const db = await getDB();
  const rec = (await db.get('library', 'crossNotes')) || { list: [] };
  const i = rec.list.findIndex((n) => n.id === id);
  if (i >= 0) {
    rec.list[i] = { ...rec.list[i], deleted: true, updatedAt: Date.now() };
    await db.put('library', rec, 'crossNotes');
    await markLibraryChanged();
  }
}
// AI additions: dedupe by text against everything already there (incl. tombstones — a deleted note
// must not resurrect on the next apply).
export async function addCrossNotes(adds) {
  const existing = await getCrossNotes(true);
  const seen = new Set(existing.map((n) => n.text));
  let added = 0;
  for (const n of adds || []) {
    const text = String(n.text || '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    await saveCrossNote({ ...n, text, source: 'ai' });
    added++;
  }
  return added;
}

export async function getJourneyAi() {
  const db = await getDB();
  return (await db.get('library', 'ai')) || null;
}
export async function saveJourneyAi(ai) {
  const db = await getDB();
  await db.put('library', { ...ai, updatedAt: Date.now() }, 'ai');
  await markLibraryChanged();
}

// Rough on-disk footprint + live book count for the storage-details readout (cheap cursor walk).
export async function librarySize() {
  let bytes = 0, books = 0;
  await libraryCursor((key, val) => {
    bytes += (typeof key === 'string' ? key.length : 0);
    try { bytes += JSON.stringify(val).length; } catch { /* skip */ }
    if (typeof key === 'string' && key.startsWith('book:') && !val.deleted) books++;
  });
  return { books, bytes };
}

export async function clearLibrary() {
  const db = await getDB();
  await db.clear('library');
  await markLibraryChanged(); // a wipe is a change the next sync should push
}

// ── Diff-aware library sync bookkeeping ──────────────────────────────────────────────────────────
// `changedAt` stamps every local mutation; `syncState` remembers what the last sync saw (the remote
// file's stamp + the local change stamp it pushed). Steady-state sync then compares two numbers and
// moves NOTHING when neither side changed — instead of shipping ~3,000 books back and forth.
export async function markLibraryChanged() {
  try {
    const db = await getDB();
    await db.put('library', { at: Date.now() }, 'changedAt');
  } catch { /* bookkeeping only */ }
  // Anything showing tracker state outside the tracker (the tab bar's ★) needs to hear about a
  // status change. Listeners must tolerate a burst — an import fires this per book.
  if (typeof window !== 'undefined') { try { window.dispatchEvent(new Event('tachyread-library-changed')); } catch { /* non-DOM */ } }
}
export async function getLibraryChangedAt() {
  const db = await getDB();
  return (await db.get('library', 'changedAt'))?.at || 0;
}
export async function getLibrarySyncState() {
  const db = await getDB();
  return (await db.get('library', 'syncState')) || null;
}
export async function setLibrarySyncState(state) {
  const db = await getDB();
  await db.put('library', state, 'syncState');
}
// When each sync file last moved, and whose device wrote the copy we pulled — the sync status card.
// { progress | library: { pushedAt, pulledAt, pulledFrom, remoteAt } }. A direct put: must NOT bump
// the library change stamp, or every sync would make the library dirty again.
export async function getSyncStamps() {
  const db = await getDB();
  return (await db.get('library', 'syncStamps')) || {};
}
// This device's last merged copy of each cloud sync file (features/sync/mergeDocs.js): the next sync
// joins local changes into it, so a device never pushes an older view. In the `library` store, but
// never in a backup (backupSkips): it is only a copy of what the cloud holds.
export async function getSyncCache(kind) {
  const db = await getDB();
  return (await db.get('library', `syncCache:${kind}`)) || null;
}
export async function setSyncCache(kind, doc) {
  const db = await getDB();
  await db.put('library', doc, `syncCache:${kind}`);
}
export async function stampSync(kind, patch) {
  const db = await getDB();
  const cur = (await db.get('library', 'syncStamps')) || {};
  await db.put('library', { ...cur, [kind]: { ...(cur[kind] || {}), ...patch } }, 'syncStamps');
}

// A versioned bundle of the whole tracker. Defaults (full: tombstones + refs + ai + binding) feed the
// cloud Drive file; a filtered user export passes its own `books` and can drop deleted/ai/binding.
export async function exportLibraryData(opts = {}) {
  const { includeDeleted = true, includeAi = true, includeBinding = true, books = null } = opts;
  const db = await getDB();
  let bookList = books;
  if (!bookList) {
    bookList = [];
    await libraryCursor((key, val) => {
      if (typeof key === 'string' && key.startsWith('book:') && (includeDeleted || !val.deleted)) bookList.push(val);
    });
  }
  return {
    protocol: 'tachyread-journey', protocolVersion: 1, kind: 'library', generatedAt: Date.now(),
    device: ((await db.get('global', 'settings')) || {}).deviceName || '', // who wrote this copy (sync status card)
    meta: (await db.get('library', 'meta'))?.data || null,
    books: bookList,
    authors: (await db.get('library', 'refs:authors'))?.data || null,
    genres: (await db.get('library', 'refs:genres'))?.data || null,
    subgenres: (await db.get('library', 'refs:subgenres'))?.data || null,
    goals: (await db.get('library', 'refs:goals'))?.data || null,
    queues: (await db.get('library', 'refs:queues'))?.data || null, // named reading queues
    // when each list last changed, so a sync merge keeps the newer list rather than the newer file
    stamps: Object.fromEntries(await Promise.all(['meta', 'authors', 'genres', 'subgenres', 'goals', 'queues']
      .map(async (k) => [k, (await db.get('library', k === 'meta' ? 'meta' : `refs:${k}`))?.updatedAt || 0]))),
    crossNotes: (await db.get('library', 'crossNotes'))?.list || null,
    ai: includeAi ? (await db.get('library', 'ai')) || null : null,
    binding: includeBinding ? (await db.get('library', 'binding'))?.map || null : null,
    bindingSections: includeBinding ? (await db.get('library', 'binding'))?.sections || null : null,
  };
}

// Merge a tracker bundle (from a file or the Drive sync) into the store. Books union by id + LWW by
// updatedAt (tombstones win a delete); refs/meta/ai LWW; binding unions. The dialog normalizes a raw
// library.json into this envelope shape first (deriveId), so here we only require a books[] with ids.
export async function importLibraryData(bundle, opts = {}) {
  const { mode = 'merge', fromSync = false } = opts;
  if (!bundle || !Array.isArray(bundle.books)) throw new Error('Not a Tachyread library file.');
  const db = await getDB();
  const tx = db.transaction('library', 'readwrite');
  const store = tx.store;
  if (mode === 'replace') {
    let cur = await store.openCursor();
    while (cur) {
      if (typeof cur.key === 'string' && (cur.key.startsWith('book:') || cur.key.startsWith('refs:') || cur.key === 'meta')) await cur.delete();
      cur = await cur.continue();
    }
  }
  let added = 0, merged = 0;
  for (const b of bundle.books) {
    if (!b?.id) continue;
    const key = `book:${b.id}`;
    const existing = await store.get(key);
    const incoming = { ...b, updatedAt: b.updatedAt || Date.now(), deleted: !!b.deleted };
    if (!existing) { await store.put(incoming, key); added++; }
    else if ((incoming.updatedAt || 0) >= (existing.updatedAt || 0)) { await store.put(incoming, key); merged++; }
  }
  const fileStamp = bundle.generatedAt || Date.now();
  for (const [k, val] of [['meta', bundle.meta], ['refs:authors', bundle.authors], ['refs:genres', bundle.genres], ['refs:subgenres', bundle.subgenres], ['refs:goals', bundle.goals], ['refs:queues', bundle.queues]]) {
    if (val == null) continue;
    const stamp = bundle.stamps?.[k.replace('refs:', '')] || fileStamp; // a sync copy stamps each list
    const existing = await store.get(k);
    if (!existing || stamp >= (existing.updatedAt || 0)) await store.put({ data: val, updatedAt: stamp }, k);
  }
  if (bundle.ai) {
    const existing = await store.get('ai');
    if (!existing || (bundle.ai.updatedAt || 0) >= (existing.updatedAt || 0)) await store.put(bundle.ai, 'ai');
  }
  if (Array.isArray(bundle.crossNotes)) {
    const rec = (await store.get('crossNotes')) || { list: [] };
    const byId = new Map(rec.list.map((n) => [n.id, n]));
    for (const n of bundle.crossNotes) {
      if (!n?.id) continue;
      const cur = byId.get(n.id);
      if (!cur || (n.updatedAt || 0) >= (cur.updatedAt || 0)) byId.set(n.id, n);
    }
    await store.put({ list: [...byId.values()], updatedAt: Date.now() }, 'crossNotes');
  }
  if (bundle.binding || bundle.bindingSections) {
    const existing = (await store.get('binding')) || { map: {} };
    const sections = { ...(existing.sections || {}) };
    for (const [cs, byBook] of Object.entries(bundle.bindingSections || {})) sections[cs] = { ...(sections[cs] || {}), ...byBook };
    await store.put({ map: { ...existing.map, ...(bundle.binding || {}) }, sections, updatedAt: Date.now() }, 'binding');
  }
  await tx.done;
  // A user-driven import is a local change to push; a sync's own merge is not (it IS the remote).
  if (!fromSync) await markLibraryChanged();
  try { window.dispatchEvent(new Event('tachyread-bindings-changed')); } catch { /* non-DOM */ }
  return { added, merged, total: bundle.books.length };
}

// Wipe every clip + the manifest for one book (the manager's confirmation-guarded "delete all audio").
export async function clearAudiobook(checksum) {
  const db = await getDB();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  for (const line of Object.keys(manifest.lines)) {
    for (const c of entryClips(manifest.lines[line])) await db.delete('audiobook', clipBlobKey(checksum, Number(line), c.id));
    await db.delete('audiobook', legacyBlobKey(checksum, Number(line))); // any stray legacy blob
  }
  for (const fl of Object.keys(manifest.sections || {})) {
    for (const role of SEC_ROLES) { const c = manifest.sections[fl][role]; if (c?.id) await db.delete('audiobook', secBlobKey(checksum, Number(fl), role, c.id)); }
  }
  await db.delete('audiobookManifest', checksum);
}

// ── Audiobook transfer (one book's clips → a file → another device) ────────────────────────────
// Deliberately separate from the cloud progress-sync (which stays progress-only): audiobook audio is
// large binary, so it moves as an explicit file the user carries between devices. Clips are keyed by
// the book's content checksum, so the same book (same text) lines them up automatically on import.
// "Full or partial" falls out for free — it exports whatever clips exist (a half-generated book too).

export async function exportAudiobook(checksum, fileName = '') {
  if (!checksum) throw new Error('No book selected.');
  const db = await getDB();
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  const clips = [];
  for (const li of Object.keys(manifest.lines)) {
    const line = Number(li);
    for (const meta of entryClips(manifest.lines[li])) {
      const rec = await db.get('audiobook', clipBlobKey(checksum, line, meta.id));
      if (rec?.blob) clips.push({ li: line, id: meta.id, source: meta.source, voiceId: meta.voiceId, createdAt: meta.createdAt, durationMs: meta.durationMs, sizeBytes: meta.sizeBytes, blob: await packValue(rec.blob) });
    }
  }
  const sectionClips = [];
  for (const fl of Object.keys(manifest.sections || {})) {
    const firstLine = Number(fl);
    for (const role of SEC_ROLES) {
      const meta = manifest.sections[fl][role];
      if (!meta) continue;
      const rec = await db.get('audiobook', secBlobKey(checksum, firstLine, role, meta.id));
      if (rec?.blob) sectionClips.push({ fl: firstLine, role, id: meta.id, source: meta.source, voiceId: meta.voiceId, createdAt: meta.createdAt, durationMs: meta.durationMs, sizeBytes: meta.sizeBytes, titleText: manifest.sections[fl].titleText || null, blob: await packValue(rec.blob) });
    }
  }
  return { app: 'tachyread-audiobook', version: 3, checksum, fileName, exportedAt: Date.now(), manifest, clips, sectionClips };
}

// Merge an audiobook bundle into this device's store. Keyed by the bundle's own checksum (so it lands
// on the matching book whether or not it's the one currently open). Won't clobber a local mic
// recording. Returns { imported, skipped, checksum }.
export async function importAudiobook(bundle) {
  if (!bundle || bundle.app !== 'tachyread-audiobook' || !bundle.checksum) throw new Error('Not a Tachyread audiobook file.');
  const db = await getDB();
  const { checksum } = bundle;
  const manifest = (await db.get('audiobookManifest', checksum)) || { lines: {} };
  let imported = 0, skipped = 0;
  for (const c of bundle.clips || []) {
    const line = c.li;
    const entry = manifest.lines[line] || {};
    const existing = entryClips(entry);
    const id = c.id || `tts_import_${Math.random().toString(36).slice(2, 9)}`;
    if (existing.some((e) => e.id === id)) { skipped++; continue; } // already have this exact clip
    const now = c.createdAt || Date.now();
    await db.put('audiobook', { blob: unpackValue(c.blob), durationMs: c.durationMs || 0, createdAt: now, source: c.source || 'tts', voiceId: c.voiceId || null, sizeBytes: c.sizeBytes || 0 }, clipBlobKey(checksum, line, id));
    entry.clips = entryClips({ clips: [...existing, { id, source: c.source || 'tts', voiceId: c.voiceId || null, createdAt: now, durationMs: c.durationMs || 0, sizeBytes: c.sizeBytes || 0 }] });
    entry.spanEndLine = entry.spanEndLine != null ? entry.spanEndLine : line;
    delete entry.durationMs; delete entry.source; delete entry.voiceId; delete entry.createdAt;
    manifest.lines[line] = entry;
    imported++;
  }
  for (const c of bundle.sectionClips || []) {
    if (!SEC_ROLES.includes(c.role)) continue;
    if (!manifest.sections) manifest.sections = {};
    const entry = manifest.sections[c.fl] || {};
    if (entry[c.role]?.id === c.id) { skipped++; continue; }
    const now = c.createdAt || Date.now();
    await db.put('audiobook', { blob: unpackValue(c.blob), durationMs: c.durationMs || 0, createdAt: now, source: c.source || 'music', voiceId: c.voiceId || null, sizeBytes: c.sizeBytes || 0 }, secBlobKey(checksum, c.fl, c.role, c.id));
    entry[c.role] = { id: c.id, source: c.source || 'music', voiceId: c.voiceId || null, createdAt: now, durationMs: c.durationMs || 0, sizeBytes: c.sizeBytes || 0 };
    if (c.role === 'title' && c.titleText) entry.titleText = c.titleText;
    manifest.sections[c.fl] = entry;
    imported++;
  }
  await db.put('audiobookManifest', manifest, checksum);
  return { imported, skipped, checksum };
}

// Record count per object store — for the data-suite overview (cheap; no data read).
export async function storeCounts() {
  const db = await getDB();
  const out = {};
  for (const name of db.objectStoreNames) {
    try { out[name] = await db.count(name); } catch { out[name] = 0; }
  }
  return out;
}

// Clear one object store (e.g. typing runs, focus sessions, the OCR/grab cache).
export async function clearStore(name) {
  const db = await getDB();
  if (name === 'typingRuns') return clearTypingRuns();
  if (db.objectStoreNames.contains(name)) await db.clear(name);
}

// Wipe every store + the tachyread-* localStorage keys (keeps the instance lock). Used by the
// data suite's "delete everything" — the caller reloads afterward.
export async function wipeAllData() {
  _filesRev++; // every store may change: screens holding a loaded copy must read again
  const db = await getDB();
  sealed = true;
  for (const name of db.objectStoreNames) { try { await db.clear(name); } catch { /* skip */ } }
  // Only our own keys: every app shares this origin, so never localStorage.clear() (ownKeys.js).
  try {
    ownLocalKeys(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))).forEach((k) => localStorage.removeItem(k));
    const portal = withoutOurPortalEntry(localStorage.getItem('portal-installed'));
    if (portal) localStorage.setItem('portal-installed', portal);
  } catch { /* storage unavailable */ }
}

export async function exportDatabase() {
  const db = await getDB();
  const out = { files: await db.getAll('files'), global: await db.get('global', 'settings') };
  return JSON.stringify(out, null, 2);
}

// ── Full data export / import (local backup, and the unit the sync layer pushes) ──────────────
// Every store, plus the tachyread-* localStorage keys (minus the volatile instance lock). Binary
// values (audiobook clips, doc sources) are base64-tagged so the whole thing is plain JSON.

// [storeName, inlineKey?] — inline stores carry their key in the record (keyPath); the rest are
// out-of-line and exported as {key,value} pairs.
const ALL_STORES = [
  ['files', true], ['global', false], ['audiobook', false], ['audiobookManifest', false],
  ['readstate', false], ['grabbed', true], ['docs', true], ['grabSessions', true], ['typingRuns', true],
  ['focusSessions', true], ['notes', false], ['library', false],
];

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin);
}
function b64ToBuf(b64) {
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function packValue(v) {
  if (v == null) return v;
  if (v instanceof Blob) return { __bin: 'blob', mime: v.type, b64: bufToB64(await v.arrayBuffer()) };
  if (v instanceof ArrayBuffer) return { __bin: 'ab', b64: bufToB64(v) };
  if (ArrayBuffer.isView(v)) return { __bin: 'ta', ctor: v.constructor.name, b64: bufToB64(v.buffer) };
  if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await packValue(x)); return out; }
  if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = await packValue(v[k]); return o; }
  return v;
}
function unpackValue(v) {
  if (v == null || typeof v !== 'object') return v;
  if (v.__bin === 'blob') return new Blob([b64ToBuf(v.b64)], { type: v.mime || '' });
  if (v.__bin === 'ab') return b64ToBuf(v.b64);
  if (v.__bin === 'ta') { const C = globalThis[v.ctor] || Uint8Array; return new C(b64ToBuf(v.b64)); }
  if (Array.isArray(v)) return v.map(unpackValue);
  const o = {};
  for (const k of Object.keys(v)) o[k] = unpackValue(v[k]);
  return o;
}

export async function exportAllData() {
  const db = await getDB();
  const out = { app: 'tachyread', version: 1, dbVersion: DB_VERSION, exportedAt: Date.now(), db: {}, local: {} };
  for (const [store, inline] of ALL_STORES) {
    if (!db.objectStoreNames.contains(store)) continue;
    if (inline) {
      const rows = await db.getAll(store);
      const packed = [];
      for (const r of rows) packed.push(await packValue(r));
      out.db[store] = { inline: true, rows: packed };
    } else {
      const keys = await db.getAllKeys(store);
      const vals = await db.getAll(store);
      const entries = [];
      for (let i = 0; i < keys.length; i++) if (!backupSkips(store, keys[i])) entries.push({ key: keys[i], value: await packValue(vals[i]) });
      out.db[store] = { inline: false, entries };
    }
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('tachyread-') && k !== 'tachyread-instance-lock') out.local[k] = localStorage.getItem(k);
    }
  } catch { /* storage unavailable */ }
  return out;
}

// Empty a store that a backup is about to refill. The phone's list of downloaded listening passages
// (a sync cache, so it is not in a backup) goes with the audio: it is kept when the file brings no
// audio of its own, since that audio stays on the device and the Listen window plays from the list.
// `store` belongs to the caller's transaction, so a restore that fails part-way undoes the clearing.
async function clearForRestore(store, audio) {
  const listen = store.name === 'library' && !audio ? await store.get('syncCache:listen') : undefined;
  await store.clear();
  if (listen !== undefined) await store.put(listen, 'syncCache:listen');
}

// ── Streamed full backup (features/backupStream.js): one record at a time, so a library with
// audiobook audio never has to fit in one string (the browser caps that at ~512 MB).
export const AUDIO_STORES = ['audiobook', 'audiobookManifest']; // clips + the manifests that index them
export async function exportBackup(write, { includeAudio = true } = {}) {
  const db = await getDB();
  const local = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('tachyread-') && k !== 'tachyread-instance-lock') local[k] = localStorage.getItem(k);
    }
  } catch { /* storage unavailable */ }
  // Keys first, then each value in its own read — packing a blob awaits, and an IndexedDB
  // transaction can't stay open across that.
  const recordsOf = async function* (store, inline) {
    const keys = await db.getAllKeys(store);
    for (const key of keys) {
      if (backupSkips(store, key)) continue;
      const v = await db.get(store, key);
      if (v === undefined) continue;
      yield inline ? await packValue(v) : { key, value: await packValue(v) };
    }
  };
  const stores = ALL_STORES
    .filter(([store]) => db.objectStoreNames.contains(store) && (includeAudio || !AUDIO_STORES.includes(store)))
    .map(([name, inline]) => ({ name, inline, records: recordsOf(name, inline) }));
  return writeBackup({ header: { app: 'tachyread', version: BACKUP_VERSION, dbVersion: DB_VERSION, exportedAt: Date.now(), includeAudio, local }, stores, write });
}

// Restore a streamed backup. Only stores present in the file are replaced — a backup made without
// audio leaves this device's audio alone. Records are written in small batches (one transaction
// each) so memory stays flat however big the file is.
export async function importBackupStream(lines, { replace = true, onProgress } = {}) {
  _filesRev++; // every store may change: screens holding a loaded copy must read again
  const db = await getDB();
  sealed = true;
  const known = new Map(ALL_STORES);
  let batch = [], batchStore = null, written = 0, audio = false;
  const flush = async () => {
    if (!batch.length) return;
    const tx = db.transaction(batchStore, 'readwrite');
    for (const [rec, key] of batch) { if (key === undefined) tx.store.put(rec); else tx.store.put(rec, key); }
    await tx.done;
    written += batch.length;
    batch = [];
    onProgress?.(written);
  };
  const header = await readBackup(lines, {
    onStore: async (name) => {
      await flush();
      batchStore = name;
      if (AUDIO_STORES.includes(name)) audio = true; // the audio stores come before the library in a backup
      if (replace && known.has(name) && db.objectStoreNames.contains(name)) {
        const tx = db.transaction(name, 'readwrite');
        await clearForRestore(tx.store, audio);
        await tx.done;
      }
    },
    onRecord: async (name, inline, rec) => {
      if (!known.has(name) || !db.objectStoreNames.contains(name) || (!inline && backupSkips(name, rec.key))) return;
      batch.push(inline ? [unpackValue(rec), undefined] : [unpackValue(rec.value), rec.key]);
      if (batch.length >= 100) await flush();
    },
  }).catch((e) => { sealed = false; throw e; });
  await flush().catch((e) => { sealed = false; throw e; });
  try {
    for (const [k, v] of Object.entries(header.local || {})) if (k !== 'tachyread-instance-lock') localStorage.setItem(k, v);
  } catch { /* storage unavailable */ }
  return { written, header };
}

// Per-store record counts for the UI / confirmation, without touching the DB.
export function exportSummary(bundle) {
  const counts = {};
  let total = 0;
  for (const [store] of ALL_STORES) {
    const s = bundle?.db?.[store];
    const n = !s ? 0 : s.inline ? (s.rows?.length || 0) : (s.entries?.length || 0);
    counts[store] = n;
    total += n;
  }
  counts.localStorage = Object.keys(bundle?.local || {}).length;
  return { counts, total };
}

export async function importAllData(bundle, { replace = true } = {}) {
  _filesRev++; // every store may change: screens holding a loaded copy must read again
  if (!bundle || bundle.app !== 'tachyread' || !bundle.db) throw new Error('Not a Tachyread backup file.');
  const db = await getDB();
  sealed = true;
  let written = 0;
  try {
    for (const [store, inline] of ALL_STORES) {
      const s = bundle.db[store];
      if (!s || !db.objectStoreNames.contains(store)) continue;
      const tx = db.transaction(store, 'readwrite');
      if (replace) await clearForRestore(tx.store, AUDIO_STORES.some((a) => bundle.db[a]));
      if (inline) {
        for (const row of (s.rows || [])) { await tx.store.put(unpackValue(row)); written++; }
      } else {
        for (const e of (s.entries || [])) { if (backupSkips(store, e.key)) continue; await tx.store.put(unpackValue(e.value), e.key); written++; }
      }
      await tx.done;
    }
  } catch (e) { sealed = false; throw e; }
  try {
    for (const [k, v] of Object.entries(bundle.local || {})) {
      if (k !== 'tachyread-instance-lock') localStorage.setItem(k, v);
    }
  } catch { /* storage unavailable */ }
  return { written };
}

// ── Progress-only sync bundle ─────────────────────────────────────────────────────────────────
// What the CLOUD sync layer pushes — deliberately NOT a full backup. It carries only reading
// HISTORY/PROGRESS, keyed by each processed file's content checksum, so the same file opened on two
// devices shares progress. It never carries file bodies, document text, or grab images: a grab made
// on another device travels only as a lightweight marker (checksum + name + when), so other devices
// can SEE that a grab exists elsewhere without receiving its contents. Book groups (Feature 4) ride
// along so the same "these editions are one book" grouping applies everywhere.
//
// Merge is union/max — commutative and monotonic, so bidirectional sync needs no clocks and never
// double-counts: read masks OR together, counters/positions take the max, daily history merges per
// date by max. Progress only moves forward.

// Reading-progress fields lifted out of a FileSettings record (cosmetic per-file prefs stay local).
const PROGRESS_FILE_FIELDS = [
  'wordIndex', 'totalWords', 'persistentWordsRead', 'persistentPacedWords', 'persistentActiveTimeSecs',
  'persistentTotalTimeSecs', 'dailyHistory', 'sessionLog', 'completions', 'rating', 'tocReadStats',
  'posUpdatedAt', 'posDevice', // when + where the reading position last moved (newest-wins merge)
];

// Bitwise-OR two bit-packed read masks (base64) — a word read on EITHER device stays read.
function orMaskB64(a, b) {
  if (!a) return b || '';
  if (!b) return a || '';
  const ba = new Uint8Array(b64ToBuf(a));
  const bb = new Uint8Array(b64ToBuf(b));
  const n = Math.max(ba.length, bb.length);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (ba[i] || 0) | (bb[i] || 0);
  return bufToB64(out.buffer);
}
// Merge tracker daily arrays ({date,words,ms}) by date, taking the max of each (no double-count).
function mergeDaily(a = [], b = []) {
  const m = new Map();
  for (const d of a || []) if (d?.date) m.set(d.date, { date: d.date, words: d.words || 0, ms: d.ms || 0 });
  for (const d of b || []) {
    if (!d?.date) continue;
    const cur = m.get(d.date);
    if (!cur) m.set(d.date, { date: d.date, words: d.words || 0, ms: d.ms || 0 });
    else { cur.words = Math.max(cur.words, d.words || 0); cur.ms = Math.max(cur.ms, d.ms || 0); }
  }
  return [...m.values()];
}
// Merge FileSettings dailyHistory ({date,wordsRead,activeTimeSecs}) by date, by max.
function mergeDailyHistory(a = [], b = []) {
  const m = new Map();
  const one = (d) => ({ date: d.date, wordsRead: d.wordsRead || 0, activeTimeSecs: d.activeTimeSecs || 0, ...(d.aloudWords || d.aloudSecs ? { aloudWords: d.aloudWords || 0, aloudSecs: d.aloudSecs || 0 } : {}), ...(d.hours ? { hours: { ...d.hours } } : {}), ...(d.methods ? { methods: { ...d.methods } } : {}), ...(d.regressions ? { regressions: d.regressions } : {}) });
  // Per-key max, like the totals (each device's record of the same day is a lower bound).
  const maxMerge = (a = {}, b = {}) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = Math.max(o[k] || 0, v || 0); return o; };
  for (const d of a || []) if (d?.date) m.set(d.date, one(d));
  for (const d of b || []) {
    if (!d?.date) continue;
    const cur = m.get(d.date);
    if (!cur) m.set(d.date, one(d));
    else {
      cur.wordsRead = Math.max(cur.wordsRead, d.wordsRead || 0); cur.activeTimeSecs = Math.max(cur.activeTimeSecs, d.activeTimeSecs || 0);
      if (d.aloudWords || d.aloudSecs) { cur.aloudWords = Math.max(cur.aloudWords || 0, d.aloudWords || 0); cur.aloudSecs = Math.max(cur.aloudSecs || 0, d.aloudSecs || 0); }
      if (d.hours) cur.hours = maxMerge(cur.hours, d.hours);
      if (d.methods) cur.methods = maxMerge(cur.methods, d.methods);
      if (d.regressions) cur.regressions = Math.max(cur.regressions || 0, d.regressions);
    }
  }
  return [...m.values()];
}
function unionCompletions(a = [], b = []) {
  const seen = new Set();
  const out = [];
  for (const c of [...(a || []), ...(b || [])]) { const k = JSON.stringify(c); if (!seen.has(k)) { seen.add(k); out.push(c); } }
  return out;
}
// Merge book groups by id: members union (grouping is additive across devices), name = most recent.
export function mergeBookGroups(a = [], b = []) {
  const m = new Map();
  for (const g of a || []) if (g?.id) m.set(g.id, { ...g, members: [...new Set(g.members || [])] });
  for (const g of b || []) {
    if (!g?.id) continue;
    const cur = m.get(g.id);
    if (!cur) { m.set(g.id, { ...g, members: [...new Set(g.members || [])] }); continue; }
    cur.members = [...new Set([...(cur.members || []), ...(g.members || [])])];
    if (g.name && (g.createdAt || 0) >= (cur.createdAt || 0)) cur.name = g.name;
    if (g.master && (g.createdAt || 0) >= (cur.createdAt || 0)) cur.master = g.master;
    if (!cur.master) cur.master = (cur.members || [])[0];
  }
  return [...m.values()];
}

export async function exportProgressData() {
  const db = await getDB();
  const g = (await db.get('global', 'settings')) || {};
  const nameByChecksum = new Map((g.recentFiles || []).map((r) => [r.checksum, r.name]));
  const out = {
    app: 'tachyread-progress', version: 2, exportedAt: Date.now(),
    device: g.deviceName || '', readstate: {}, files: {}, grabMarkers: {}, audiobookMarkers: {}, notes: {}, bookGroups: g.bookGroups || [],
    // Settings half of the sync (added in v2): the syncable application settings (prefs + Default Tab
    // Settings) and per-file tab settings, each with a last-write-wins timestamp.
    global: { settings: syncableGlobalSettings(g), updatedAt: g.settingsUpdatedAt || 0 },
    fileSettings: {},
  };
  const rsKeys = await db.getAllKeys('readstate');
  const rsVals = await db.getAll('readstate');
  for (let i = 0; i < rsKeys.length; i++) {
    const v = rsVals[i] || {};
    out.readstate[rsKeys[i]] = { maskB64: v.maskB64 || '', wpmB64: v.wpmB64 || '', srcB64: v.srcB64 || '', lifetimeActiveMs: v.lifetimeActiveMs || 0, daily: v.daily || [], paraTsB64: v.paraTsB64 || '' };
  }
  // Notes / annotations — the whole list (tombstones included) so deletes sync too.
  const noteKeys = await db.getAllKeys('notes');
  const noteVals = await db.getAll('notes');
  for (let i = 0; i < noteKeys.length; i++) {
    const list = noteVals[i]?.notes || [];
    if (list.length) out.notes[noteKeys[i]] = list;
  }
  for (const f of await db.getAll('files')) {
    if (!f?.checksum) continue;
    const rec = { name: f.fileName || nameByChecksum.get(f.checksum) || '' };
    for (const k of PROGRESS_FILE_FIELDS) if (f[k] !== undefined) rec[k] = f[k];
    out.files[f.checksum] = rec;
    // Per-file tab settings are DEVICE-LOCAL and deliberately NOT exported: a phone's reading font
    // and sizes must not follow the desktop's (and vice versa). Only progress travels per file;
    // reading/display DEFAULTS still follow you via fileDefaults in the global slice above.
  }
  for (const gr of await db.getAll('grabbed')) {
    if (!gr?.checksum) continue;
    out.grabMarkers[gr.checksum] = { name: gr.name || 'Grab', createdAt: gr.createdAt || 0, pageCount: gr.segments?.length || 0, device: g.deviceName || '' };
  }
  // Audiobook markers: a lightweight note that this device has generated/recorded narration for a
  // book (how many chunks, mic vs Piper, when) — NOT the audio itself (that moves as an explicit
  // file). Lets another device see "an audiobook exists over there" and prompt to import it.
  const abKeys = await db.getAllKeys('audiobookManifest');
  const abVals = await db.getAll('audiobookManifest');
  for (let i = 0; i < abKeys.length; i++) {
    const lines = abVals[i]?.lines || {};
    const chunkKeys = Object.keys(lines);
    if (!chunkKeys.length) continue;
    let mic = 0, tts = 0, updatedAt = 0;
    // Count by each chunk's ACTIVE (top-priority) clip so the remote comparison stays chunk-based.
    for (const k of chunkKeys) { const top = entryClips(lines[k])[0]; if (!top) continue; if (top.source === 'mic') mic++; else tts++; updatedAt = Math.max(updatedAt, top.createdAt || 0); }
    out.audiobookMarkers[abKeys[i]] = { chunks: chunkKeys.length, mic, tts, updatedAt, device: g.deviceName || '', name: nameByChecksum.get(abKeys[i]) || '' };
  }
  // Cross-device "open files" presence: my current open files + every known fresh peer (so the shared
  // file carries the union of devices). Read for the tab indicator on the receiving end.
  const pres = (await db.get('global', 'presence')) || { self: null, peers: [] };
  out.presence = presenceList(pres.self, pres.peers, { selfId: getDeviceId(), name: g.deviceName || '' });
  return out;
}

export async function importProgressData(bundle) {
  if (!bundle || bundle.app !== 'tachyread-progress') throw new Error('Not a Tachyread progress-sync file.');
  const db = await getDB();
  let merged = 0;
  // Reading state (mask/time/daily) — union/max merge.
  for (const [checksum, inc] of Object.entries(bundle.readstate || {})) {
    const tx = db.transaction('readstate', 'readwrite');
    const cur = (await tx.store.get(checksum)) || {};
    await tx.store.put({
      maskB64: orMaskB64(cur.maskB64, inc.maskB64),
      wpmB64: cur.wpmB64 || inc.wpmB64 || '',
      // Preserve the local per-word "how it was first read" source mask — the record is REPLACED, not
      // merged into, so any field not carried here is wiped on every pull (bug: srcB64 was dropped).
      srcB64: cur.srcB64 || inc.srcB64 || '',
      lifetimeActiveMs: Math.max(cur.lifetimeActiveMs || 0, inc.lifetimeActiveMs || 0),
      daily: mergeDaily(cur.daily, inc.daily),
      paraTsB64: cur.paraTsB64 || inc.paraTsB64 || '',
    }, checksum);
    await tx.done;
    merged++;
  }
  // Notes / annotations — union by note id, last-write-wins by updatedAt (a tombstone wins if newer).
  for (const [checksum, incList] of Object.entries(bundle.notes || {})) {
    const tx = db.transaction('notes', 'readwrite');
    const cur = (await tx.store.get(checksum))?.notes || [];
    const byId = new Map(cur.map((n) => [n.id, n]));
    for (const n of incList || []) {
      const prev = byId.get(n.id);
      if (!prev || (n.updatedAt || 0) >= (prev.updatedAt || 0)) byId.set(n.id, n);
    }
    await tx.store.put({ notes: [...byId.values()] }, checksum);
    await tx.done;
    merged++;
  }
  // File progress (resume cursor + persistent counters). The POSITION merges newest-stamp-wins (a
  // rewind or re-read on the most recently used device must win — furthest-wins lost those); when
  // neither side carries a stamp (legacy records) the old furthest-wins stands. A significant
  // disagreement where the NEWER position is BEHIND the older one is genuinely ambiguous (deliberate
  // rewind vs. missed progress?) — the newest is applied so sync never stalls, and the conflict is
  // surfaced (returned + a window event) for the UI to offer a one-click override.
  const conflicts = [];
  for (const [checksum, inc] of Object.entries(bundle.files || {})) {
    _filesRev++;
    const tx = db.transaction('files', 'readwrite');
    const cur = (await tx.store.get(checksum)) || { ...defaultFileSettings() };
    cur.contentChecksum = checksum; cur.checksum = checksum;
    const curPos = cur.wordIndex || 0, incPos = inc.wordIndex || 0;
    const curT = cur.posUpdatedAt || 0, incT = inc.posUpdatedAt || 0;
    const curDev = cur.posDevice || 'this device'; // capture BEFORE the merge overwrites it
    const total = cur.totalWords || inc.totalWords || 0;
    const significant = Math.abs(curPos - incPos) > Math.max(200, total * 0.02);
    if (!curT && !incT) {
      cur.wordIndex = Math.max(curPos, incPos); // legacy: no stamps on either side
    } else if (incT > curT) {
      cur.wordIndex = incPos; cur.posUpdatedAt = incT; cur.posDevice = inc.posDevice || bundle.device || '';
      if (significant && curT && incPos < curPos) {
        conflicts.push({ checksum, name: inc.name || cur.fileName || '', total,
          applied: { pos: incPos, at: incT, device: inc.posDevice || bundle.device || '' },
          other: { pos: curPos, at: curT, device: curDev } });
      }
    } else {
      // local is newest (or tie) — keep it, but flag when the remote was significantly FURTHER.
      if (significant && incT && curPos < incPos) {
        conflicts.push({ checksum, name: inc.name || cur.fileName || '', total,
          applied: { pos: curPos, at: curT, device: curDev },
          other: { pos: incPos, at: incT, device: inc.posDevice || bundle.device || '' } });
      }
    }
    if (!cur.fileName && inc.name) cur.fileName = inc.name; // names travel with progress
    if (!cur.totalWords) cur.totalWords = inc.totalWords || 0;
    cur.persistentWordsRead = Math.max(cur.persistentWordsRead || 0, inc.persistentWordsRead || 0);
    if (cur.persistentPacedWords != null || inc.persistentPacedWords != null) cur.persistentPacedWords = Math.max(cur.persistentPacedWords || 0, inc.persistentPacedWords || 0);
    cur.persistentActiveTimeSecs = Math.max(cur.persistentActiveTimeSecs || 0, inc.persistentActiveTimeSecs || 0);
    cur.persistentTotalTimeSecs = Math.max(cur.persistentTotalTimeSecs || 0, inc.persistentTotalTimeSecs || 0);
    cur.dailyHistory = mergeDailyHistory(cur.dailyHistory, inc.dailyHistory);
    if (cur.sessionLog || inc.sessionLog) { // union of both devices' sessions (by start time), capped
      const m = new Map([...(cur.sessionLog || []), ...(inc.sessionLog || [])].map((x) => [x.start, x]));
      cur.sessionLog = [...m.values()].sort((a, b) => a.start - b.start).slice(-200);
    }
    cur.completions = unionCompletions(cur.completions, inc.completions);
    cur.rating = Math.max(cur.rating || 0, inc.rating || 0);
    cur.tocReadStats = { ...(inc.tocReadStats || {}), ...(cur.tocReadStats || {}) };
    await tx.store.put(cur);
    await tx.done;
    merged++;
  }
  // Per-file tab settings are device-local now: `bundle.fileSettings` from older builds or other
  // devices is deliberately IGNORED — applying it was exactly how a desktop font stomped a phone's.
  // Global: remote-grab markers (only for grabs we DON'T already have locally) + book groups.
  const g = (await db.get('global', 'settings')) || defaultGlobalSettings();
  // Application settings (prefs + Default Tab Settings) — last-write-wins by the settings clock.
  if (bundle.global && bundle.global.settings && (bundle.global.updatedAt || 0) > (g.settingsUpdatedAt || 0)) {
    Object.assign(g, syncableGlobalSettings(bundle.global.settings));
    g.settingsUpdatedAt = bundle.global.updatedAt || 0;
  }
  const localGrabKeys = new Set(await db.getAllKeys('grabbed'));
  const remoteMap = new Map((g.remoteGrabs || []).map((r) => [r.checksum, r]));
  for (const [checksum, inc] of Object.entries(bundle.grabMarkers || {})) {
    if (localGrabKeys.has(checksum)) { remoteMap.delete(checksum); continue; } // it's local here — not "elsewhere"
    const prev = remoteMap.get(checksum);
    if (!prev || (inc.createdAt || 0) >= (prev.createdAt || 0)) remoteMap.set(checksum, { checksum, name: inc.name, createdAt: inc.createdAt || 0, pageCount: inc.pageCount || 0, device: inc.device || bundle.device || '', seenAt: Date.now() });
  }
  g.remoteGrabs = [...remoteMap.values()];
  // Remote audiobook markers: track, per book, the most-complete narration that exists on ANY other
  // device (so the Audiobook Manager can prompt an import when it's more than we have locally). We
  // compare to the local clip count at display time, so a book we've fully generated here shows no
  // prompt even though our own marker synced out.
  const remoteAb = new Map((g.remoteAudiobooks || []).map((r) => [r.checksum, r]));
  for (const [checksum, inc] of Object.entries(bundle.audiobookMarkers || {})) {
    const prev = remoteAb.get(checksum);
    if (!prev || (inc.chunks || 0) >= (prev.chunks || 0)) {
      remoteAb.set(checksum, { checksum, chunks: inc.chunks || 0, mic: inc.mic || 0, tts: inc.tts || 0, updatedAt: inc.updatedAt || 0, device: inc.device || bundle.device || '', name: inc.name || prev?.name || '', seenAt: Date.now() });
    }
  }
  g.remoteAudiobooks = [...remoteAb.values()];
  g.bookGroups = mergeBookGroups(g.bookGroups, bundle.bookGroups);
  await db.put('global', g, 'settings');
  // Merge other devices' open-files presence (its own store key + a change event for the tab bar).
  await applyRemotePresence(bundle.presence);
  // Surface position conflicts wherever the sync was triggered from (App listens and shows a
  // deconflict prompt); also PERSISTED because the manual "Restore from sync" path reloads the
  // page right after import — App re-raises any pending ones on boot.
  if (conflicts.length) {
    try { await db.put('global', conflicts, 'syncConflicts'); } catch { /* best-effort */ }
    if (typeof window !== 'undefined') {
      try { window.dispatchEvent(new CustomEvent('tachyread-sync-conflicts', { detail: conflicts })); } catch { /* non-DOM */ }
    }
  }
  return { merged, conflicts };
}

export async function getPendingSyncConflicts() {
  const db = await getDB();
  return (await db.get('global', 'syncConflicts')) || [];
}
export async function clearPendingSyncConflicts() {
  const db = await getDB();
  await db.delete('global', 'syncConflicts');
}

// Resolve a sync position conflict: set the position with a FRESH stamp so the choice wins the next
// merge on every device. Returns the updated record.
// `at`: when the move really happened (a session in another app), so the newest change still wins.
export async function applySyncedPosition(checksum, wordIndex, device = '', at = 0) {
  const db = await getDB();
  const rec = (await db.get('files', checksum)) || { ...defaultFileSettings(), checksum, contentChecksum: checksum };
  rec.wordIndex = wordIndex;
  rec.posUpdatedAt = at || Date.now();
  rec.posDevice = device;
  _filesRev++;
  await db.put('files', rec);
  return rec;
}

// File System Access handles (sync folder, etc.). Kept out of export (not JSON-serializable).
export async function getFsHandle(key) {
  const db = await getDB();
  return (await db.get('fsHandles', key)) || null;
}
export async function setFsHandle(key, handle) {
  const db = await getDB();
  if (handle == null) await db.delete('fsHandles', key);
  else await db.put('fsHandles', handle, key);
}
