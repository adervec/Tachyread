import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSessionState } from '../state/useSessionState.js';
import { textMatcher, inRange, inDates, anySet } from '../features/tableFilter.js';
import { TextF, RangeF, DateF } from '../components/ColFilter.jsx';
import { totalChars, chunkChars, etaSeconds, chunkHealth, fmtEta, previewText } from '../features/ttsProgress.js';
import Dialog from './Dialog.jsx';
import { t, fmtNum } from '../i18n.js';
// narrationQuality's consistency label stays English (it is written to the narration log); shown via t() — i18n-keys: Very steady | Steady | Uneven
import { fmtDateTime } from '../features/dateFmt.js';
import { useApp } from '../state/AppContext.jsx';
import {
  getAudiobookManifest, getAudioClip, getAudioClipById, entryClips,
  addAudioClip, deleteAudioClipById, deleteAudioChunk, reorderAudioClips,
  audiobookSize, clearAudiobook, exportAudiobook, importAudiobook, appendAppLog,
  setSectionExtra, deleteSectionExtra, getSectionExtraBlob,
  allAudiobookManifests, setAudiobookMeta, loadDocPayload, allFiles, getAbFolders, setAbFolders,
  getBinding, getLibraryBooks,
} from '../state/storage.js';
import { planTracks, trackFileName, buildM3u, sanitizeFilename, encodeWav } from '../features/audiobookExport.js';
import { hasNarrationTags, synthTagged } from '../features/narrationTags.js';
import { createLocalEngine, KOKORO_VOICES, isKokoro, kokoroLabel, blobDurationMs } from '../features/localTts.js';
import {
  diffSync, addFolder, removeFolder, patchFolder, assignBook, unassignBook, setFolderBook, foldersForBook, shelfFor,
} from '../features/audiobookSync.js';
import { defaultVoiceForLang, piperSupported, installedVoices, voiceLabel, ENGLISH_VOICES } from '../features/piperTts.js';
import { elevenVoices, elevenSynth, elevenConfigured } from '../features/elevenLabs.js';
import { audiobookChunks, readerDocFromText } from '../document/readerDocument.js';
import { averageVoice, voiceLine, VOICE_ATTRS } from '../features/voice/voiceScore.js';
import ChunkContext, { ContextPicker, useContextSize } from './ChunkContext.jsx';
import {
  JOB_KIND_LABEL, makeJob, addJob, removeJob, updateJob, moveJob, moveJobTo, clearFinished,
  isFinished, nextQueued, runningJob, queueTotals, queueEtaSeconds, addRun, runThroughput,
  throughputByVoice, bookRows, libraryTotals, sortRows,
} from '../features/audiobookQueue.js';
import { getTocEntries } from '../document/toc.js';
import { saveBlobToFile, pickFile, readFileText } from '../features/fileSystem.js';
import AudiobookExportWizard, { buildExportItems, allItemsMp3, assembleTrack } from './AudiobookExportWizard.jsx';
import RecordClipWizard from './RecordClipWizard.jsx';
import ReadThroughWizard from './ReadThroughWizard.jsx';
import { sessionConsistency, narrationMix } from '../features/narrationQuality.js';
import { bookTracker, chunkRange, creditNarration, textReadShare } from '../features/narrationRead.js';

// Rough clip duration from the blob: mp3 (~128 kbps, ElevenLabs) vs 16-bit 22.05 kHz WAV (Piper).
const estMs = blobDurationMs;
const fmtBytes = (b) => (b >= 1048576 ? `${fmtNum(b / 1048576, 1, 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDur = (ms) => `${fmtNum(Math.round((ms || 0) / 100) / 10, 1, 1)}s`;
const fmtWhen = (ts) => (ts ? fmtDateTime(ts) : '—');

// Remove what an earlier sync wrote at <root>/<shelf>/<album> (no shelf = the pre-shelf flat layout):
// only OUR files, then the directories if that emptied them — non-recursive, so anything added by
// hand keeps its directory alive.
async function dropAlbum(root, shelf, album, names) {
  try {
    const parent = shelf ? await root.getDirectoryHandle(shelf) : root;
    const dir = await parent.getDirectoryHandle(album);
    for (const n of names) { try { await dir.removeEntry(n); } catch { /* already gone */ } }
    await parent.removeEntry(album);
    if (shelf) await root.removeEntry(shelf);
  } catch { /* not there, or something else lives in it — leave it */ }
}

// A tiny oscilloscope of one clip's waveform (decodes the WAV blob → downsamples → draws).
function ClipWave({ checksum, line, clipId }) {
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rec = await getAudioClipById(checksum, line, clipId);
        if (!rec?.blob || !alive || !ref.current) return;
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const audio = await ctx.decodeAudioData(await rec.blob.arrayBuffer());
        ctx.close();
        if (!alive || !ref.current) return;
        const data = audio.getChannelData(0);
        const cv = ref.current, g = cv.getContext('2d');
        const W = cv.width, H = cv.height, mid = H / 2;
        g.clearRect(0, 0, W, H);
        g.strokeStyle = getComputedStyle(cv).getPropertyValue('color') || '#3a86ff';
        g.beginPath();
        const step = Math.max(1, Math.floor(data.length / W));
        for (let x = 0; x < W; x++) {
          let min = 1, max = -1;
          for (let j = 0; j < step; j++) { const v = data[x * step + j] || 0; if (v < min) min = v; if (v > max) max = v; }
          g.moveTo(x, mid + min * mid); g.lineTo(x, mid + max * mid);
        }
        g.stroke();
      } catch { /* undecodable */ }
    })();
    return () => { alive = false; };
  }, [checksum, line, clipId]);
  return <canvas ref={ref} className="clip-wave" width={200} height={30} />;
}

// Group a book's chunks into ToC sections (front matter first) — each with its own coverage.
// Module-scope because BOTH the book editor and the folder-sync engine plan tracks with it.
function sectionsOf(tabLike, fileName, chunks) {
  const entries = getTocEntries(tabLike) || [];
  if (!entries.length) return [{ id: 'all', title: fileName || 'Document', chunks }];
  const secs = entries.map((e, i) => ({ id: 't' + i, title: e.title, start: e.wordIndex, chunks: [] }));
  const lead = { id: 'lead', title: t('Front matter'), start: -1, chunks: [] };
  for (const c of chunks) {
    let target = lead;
    for (let i = secs.length - 1; i >= 0; i--) { if (c.startWordIndex >= secs[i].start) { target = secs[i]; break; } }
    target.chunks.push(c);
  }
  return [lead, ...secs].filter((s) => s.chunks.length);
}

// Audiobook Manager: narration clips per natural CHUNK (sentence/paragraph), grouped by the book's
// ToC so you can see which parts are generated. Each chunk can hold MULTIPLE clips (mic recordings +
// Piper renders in different voices); the top-priority one plays. Manage clips, voices, and generation
// from here — everything stays on-device (browser storage; use Export to save a real file).
export default function AudiobookDialog({ onClose }) {
  const { state, updateGlobal, openRecent } = useApp();
  // The queue is one long call that outlives the render it started in: it looks books up in today's tabs.
  const tabsRef = useRef(state.tabs);
  useEffect(() => { tabsRef.current = state.tabs; });
  // Command-centre views. Narration is batch work across a shelf of books, not a per-tab errand, so
  // this console is a SINGLETON that belongs to no document: Queue is the work list, Library is
  // every book's coverage, Analytics is how it is actually going. The chunk-by-chunk editor is a
  // drill-down from the Library — you pick the book here rather than inheriting whichever tab
  // happened to open the panel, so one console covers the whole shelf.
  const [view, setView] = useState('queue');
  const [sel, setSel] = useState(null); // { checksum, fileName, doc, tabLike } — book open in the editor
  const [manifest, setManifest] = useState({ lines: {} });
  const [recWiz, setRecWiz] = useState(null); // chunk whose record/import wizard is open
  const [readThru, setReadThru] = useState(false); // continuous read-the-book-aloud session
  const [secWiz, setSecWiz] = useState(null); // { firstLine, role, previewText, dlgTitle } — section extra wizard
  const [secBusy, setSecBusy] = useState(''); // `${firstLine}:${role}` while a section-title TTS runs
  const [gen, setGen] = useState(null); // { done, total, charsDone, charsTotal, runStart, current } while generating
  // The generation loop only sets state between chunks, so a long (or hung) chunk would leave the
  // panel frozen — exactly the case the reader needs to see. This ticks independently.
  const [genTick, setGenTick] = useState(0);
  useEffect(() => {
    if (!gen) return undefined;
    const tick = setInterval(() => setGenTick((n) => n + 1), 1000);
    return () => clearInterval(tick);
  }, [!!gen]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const abort = useRef(false);
  const checksum = sel?.checksum || null;

  const [voiceId, setVoiceId] = useState(state.global.offlineVoiceId || defaultVoiceForLang(state.global.language || 'en'));
  const [voices, setVoices] = useState([]); // installed Piper voice ids
  const [elVoices, setElVoices] = useState([]); // ElevenLabs voices [{ id, name }]
  const elMap = useMemo(() => new Map(elVoices.map((v) => [v.id, v.name])), [elVoices]);
  // A voice id is either a Piper id or `el:<elevenVoiceId>`; label both.
  const labelVoice = (vid) => (vid && vid.startsWith('el:') ? `☁ ${elMap.get(vid.slice(3)) || vid.slice(3)}` : isKokoro(vid) ? kokoroLabel(vid) : voiceLabel(vid));
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [confirmJob, setConfirmJob] = useState(null); // { kind, targets, sections, words }
  const [clipMgr, setClipMgr] = useState(null); // chunk whose clip manager is open
  const [fullText, setFullText] = useState(null); // chunk whose full text is shown
  const [ctxN, setCtxN] = useContextSize();        // neighbouring chunks shown around it
  // "I narrate myself": hides the voice-generation controls so recording your own voice is the
  // whole screen. Remembered across sessions (app setting).
  const selfMode = !!state.global.abSelfNarrate;
  const [size, setSize] = useState({ bytes: 0, clips: 0, chunks: 0 });
  const [wipeArm, setWipeArm] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [playingKey, setPlayingKey] = useState(''); // `${line}` or `${line}:${clipId}` currently playing
  const playRef = useRef(null); // { audio, url, key }

  // ── cross-book queue + history (device-local: generation is work THIS machine does) ──
  // A job left 'running' by a reload never resumes itself, so it is put back in the queue on load.
  // Resuming is safe and needs no checkpoint: a 'fill' pass only targets chunks that have no audio,
  // so whatever landed before the interruption is simply skipped the second time round.
  const [queue, setQueue] = useState(() =>
    (state.global.abQueue || []).map((j) => (j.status === 'running' ? { ...j, status: 'queued' } : j)));
  const [runs, setRuns] = useState(() => state.global.abRuns || []);
  const [library, setLibrary] = useState([]);      // bookRows(), every book with a manifest
  const [otherBooks, setOtherBooks] = useState([]); // known files with no audio yet
  const [libBusy, setLibBusy] = useState(false);
  // Library table controls: column sort, a name filter, and whether never-narrated books show.
  const [libSort, setLibSort] = useState({ key: 'lastAt', dir: -1 });
  const [libQ, setLibQ] = useSessionState('tr-ab-libq', '');
  // Library table column filters (regex text · min/max numbers · from/to dates).
  const NO_ABF = { coverage: ['', ''], chunks: ['', ''], clips: ['', ''], size: ['', ''], length: ['', ''], words: ['', ''], voices: '', folders: '', last: ['', ''] };
  const [abF, setAbF] = useSessionState('tr-ab-libf', NO_ABF);
  const setAb = (k) => (v) => setAbF((f) => ({ ...f, [k]: v }));
  // Stats tab filters: throughput-by-voice and recent-runs tables.
  const NO_VF = { voice: '', runs: ['', ''], chars: ['', ''], rate: ['', ''], ok: ['', ''], failed: ['', ''] };
  const NO_RF = { when: ['', ''], book: '', pass: '', voice: '', chunks: ['', ''], rate: ['', ''], status: 'all' };
  const [vf, setVf] = useState(NO_VF);
  const [rf, setRf] = useState(NO_RF);
  // Per-chunk clips table filters (hidden rows keep their real priority numbers).
  const NO_CF = { source: '', length: ['', ''], size: ['', ''], added: ['', ''], quality: ['', ''] };
  const [cf, setCf] = useState(NO_CF);
  // Narration-queue and download-folder table filters (hidden queue rows keep their real order).
  const NO_QF = { status: 'all', book: '', pass: '', voice: '', pct: ['', ''], chunks: ['', ''], chars: ['', ''], queued: ['', ''], finished: ['', ''] };
  const NO_FF = { book: '', shelf: '', tracks: ['', ''], format: '', synced: ['', ''] };
  const [qf, setQf] = useState(NO_QF);
  const [fldF, setFldF] = useState(NO_FF);
  const [fAddQ, setFAddQ] = useState({}); // folder id → "add a book" search text
  const [moreF, setMoreF] = useState(false); // the per-column filter row
  const [notMine, setNotMine] = useState(false); // book view: only passages with no clip in my voice
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const drainingRef = useRef(false);   // a drain loop is live
  const stopAllRef = useRef(false);    // user asked the whole queue to stop
  const [seq, setSeq] = useState(0);   // makes ids unique without a clock or randomness

  // Persist structural changes only. Per-chunk progress stays in memory — writing the whole global
  // settings object once per chunk would hammer IndexedDB for a number that is re-derivable.
  const commitQueue = (q) => { setQueue(q); updateGlobal({ abQueue: q }); };
  const liveQueue = (q) => { setQueue(q); queueRef.current = q; };

  // ── download folders (device-local: a directory on THIS machine; handles live in IndexedDB) ──
  const [folders, setFolders] = useState([]);
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const [perm, setPerm] = useState({});     // folder id → 'granted' | 'prompt' | 'missing'
  const [trk, setTrk] = useState({ binding: {}, books: [] }); // Trackyread links + books, for the Shelf column
  useEffect(() => {
    const load = () => Promise.all([getBinding(), getLibraryBooks()]).then(([binding, books]) => setTrk({ binding, books })).catch(() => {});
    load();
    window.addEventListener('tachyread-bindings-changed', load);
    return () => window.removeEventListener('tachyread-bindings-changed', load);
  }, []);
  const [fsync, setFsync] = useState(null); // { folder, book, done, total, label } while writing tracks
  const syncStopRef = useRef(false);
  const canPickDir = typeof window.showDirectoryPicker === 'function';
  const commitFolders = (list) => { setFolders(list); foldersRef.current = list; setAbFolders(list); };

  async function permOf(f) {
    const h = f.handle;
    // A handle that went through a JSON backup round-trip is an empty object — 'missing', re-pick.
    if (!h || typeof h.getDirectoryHandle !== 'function') return 'missing';
    try { return typeof h.queryPermission === 'function' ? await h.queryPermission({ mode: 'readwrite' }) : 'granted'; }
    catch { return 'missing'; }
  }
  async function refreshPerms(list) {
    const out = {};
    for (const f of list) out[f.id] = await permOf(f);
    setPerm(out);
  }
  useEffect(() => { getAbFolders().then((list) => { setFolders(list); foldersRef.current = list; refreshPerms(list); }); /* eslint-disable-next-line */ }, []);

  // Pick a directory — as a NEW folder, or as the replacement handle for a dead one.
  async function pickFolder(existingId = null) {
    try {
      const handle = await window.showDirectoryPicker({ id: 'tachyread-ab-sync', mode: 'readwrite' });
      for (const f of foldersRef.current) {
        if (f.id !== existingId && typeof f.handle?.isSameEntry === 'function'
            && await f.handle.isSameEntry(handle).catch(() => false)) {
          setMsg(t('“{name}” is already registered as a download folder.', { name: handle.name }));
          return;
        }
      }
      if (existingId) commitFolders(patchFolder(foldersRef.current, existingId, { handle, name: handle.name }));
      else {
        commitFolders(addFolder(foldersRef.current, { id: `fld${seq}-${handle.name}`, name: handle.name, handle }));
        setSeq((n) => n + 1);
      }
      refreshPerms(foldersRef.current);
    } catch (e) { if (e?.name !== 'AbortError') setMsg(t('Could not open a folder: {error}', { error: e?.message || e })); }
  }
  async function reconnectFolder(f) {
    // A dead handle can't be re-permissioned — only re-picked (its book assignments are kept).
    if (!f.handle || typeof f.handle.requestPermission !== 'function') return pickFolder(f.id);
    try { await f.handle.requestPermission({ mode: 'readwrite' }); } catch { /* denied */ }
    refreshPerms(foldersRef.current);
  }

  // Write one book's tracks into one folder — INCREMENTALLY. A track is rewritten only when the
  // clips it is assembled from changed (diffSync on clip ids), so regenerating one chapter rewrites
  // one file, not the shelf. Layout: <folder>/<Trackyread shelf>/<book>/NN Title.ext + a playlist;
  // a status change moves the book (rewrite into the new shelf, then drop the old copy).
  async function syncBookToFolder(folder, cs, { quiet = false } = {}) {
    const stateRec = folder.books?.[cs];
    try {
      const book = await resolveBook(cs);
      if (!book) throw new Error('saved text unavailable');
      const man = await getAudiobookManifest(cs);
      const list = audiobookChunks(book.doc);
      const items = buildExportItems(sectionsOf(book.tabLike, book.fileName, list), man);
      if (!items.length) { if (!quiet) setMsg(t('“{book}” has no generated audio to sync yet.', { book: book.fileName })); return 0; }
      const format = allItemsMp3(items) ? 'mp3' : 'wav';
      const tracks = planTracks(items);
      const names = tracks.map((tr) => trackFileName(tr, tracks.length, format));
      // Fresh tracker state every time: a book finished while the queue was running still lands right.
      const shelf = shelfFor(await getBinding(), await getLibraryBooks(), cs);
      // A shelf change is a move; a format flip renames every file. Either way it's a first sync
      // rather than a diff across it. ponytail: a move reassembles instead of copying the old files —
      // it happens once per status change; copy them across if that ever feels slow.
      const moved = !!stateRec?.syncedAt && stateRec.shelf !== shelf;
      const prevMap = stateRec && stateRec.format === format && !moved ? stateRec.tracks || {} : {};
      const { write, remove, next } = diffSync(tracks, names, prevMap);
      const album = sanitizeFilename((book.fileName || 'Audiobook').replace(/\.[a-z0-9]+$/i, ''));
      if (write.length || remove.length) {
        const dir = await (await folder.handle.getDirectoryHandle(shelf, { create: true })).getDirectoryHandle(album, { create: true });
        for (let k = 0; k < write.length; k++) {
          if (syncStopRef.current) return 0;
          const i = write[k];
          setFsync({ folder: folder.name, book: book.fileName, done: k, total: write.length, label: tracks[i].title });
          const tags = { title: tracks[i].title, album, artist: 'Tachyread', track: i + 1, trackTotal: tracks.length };
          const blob = await assembleTrack(cs, tracks[i], format, tags);
          if (!blob) continue;
          const fh = await dir.getFileHandle(names[i], { create: true });
          const w = await fh.createWritable(); await w.write(blob); await w.close();
        }
        for (const n of remove) { try { await dir.removeEntry(n); } catch { /* already gone */ } }
        const fh = await dir.getFileHandle(`${album}.m3u`, { create: true });
        const w = await fh.createWritable();
        await w.write(new Blob([buildM3u(tracks, names, album)], { type: 'audio/x-mpegurl' }));
        await w.close();
      }
      if (moved) await dropAlbum(folder.handle, stateRec.shelf, album, [...Object.keys(stateRec.tracks || {}), `${album}.m3u`]);
      commitFolders(setFolderBook(foldersRef.current, folder.id, cs, { fileName: book.fileName, tracks: next, format, shelf, syncedAt: Date.now() }));
      return write.length;
    } catch (e) {
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
        setMsg('📁 ' + t('“{folder}” needs reconnecting before it can be written — use Reconnect in the Folders view.', { folder: folder.name }));
        refreshPerms(foldersRef.current);
      } else if (!quiet) setMsg(t('Sync to “{folder}” failed: {error}', { folder: folder.name, error: e?.message || e }));
      appendAppLog('audiobook-sync', `${folder.name}/${cs}: ${e?.message || e}`);
      return 0;
    } finally { setFsync(null); }
  }

  async function syncFolder(folder) {
    syncStopRef.current = false;
    let wrote = 0;
    const books = Object.keys(folder.books || {});
    for (const cs of books) {
      // Re-find each pass: the previous book's sync just stamped a fresh record onto this folder.
      const f = foldersRef.current.find((x) => x.id === folder.id);
      if (!f || syncStopRef.current) break;
      wrote += await syncBookToFolder(f, cs);
    }
    setMsg(wrote
      ? '📁 ' + t.n('“{folder}”: wrote {n} track file across {books}.', '“{folder}”: wrote {n} track files across {books}.', wrote, { folder: folder.name, books: t.n('{n} book', '{n} books', books.length) })
      : '📁 ' + t('“{folder}” is up to date — nothing needed rewriting.', { folder: folder.name }));
  }
  async function syncOneBook(folderId, cs) {
    syncStopRef.current = false;
    const f = foldersRef.current.find((x) => x.id === folderId);
    if (!f) return;
    const wrote = await syncBookToFolder(f, cs);
    if (wrote) setMsg('📁 ' + t.n('“{folder}”: wrote {n} track file.', '“{folder}”: wrote {n} track files.', wrote, { folder: f.name }));
  }
  // Forget what was written so the next sync rewrites every track — for a folder emptied by hand.
  async function resyncBook(folderId, cs) {
    const f = foldersRef.current.find((x) => x.id === folderId);
    if (!f?.books?.[cs]) return;
    commitFolders(setFolderBook(foldersRef.current, folderId, cs, { ...f.books[cs], tracks: {} }));
    await syncOneBook(folderId, cs);
  }
  // Assignment is bookkeeping only; the tracks land on the next Sync now / auto-sync.
  function addToFolders(cs, name, ids) {
    let list = foldersRef.current;
    for (const id of ids) list = assignBook(list, id, cs, name);
    commitFolders(list);
    setMsg('📁 ' + t.n('“{name}” added to {n} folder — Sync now, or the next generation, writes its tracks.', '“{name}” added to {n} folders — Sync now, or the next generation, writes its tracks.', ids.length, { name }));
  }
  function addAllToFolder(f, options) {
    let list = foldersRef.current;
    for (const o of options) list = assignBook(list, f.id, o.cs, o.name);
    commitFolders(list);
    setMsg('📁 ' + t.n('Added {n} book to “{folder}”.', 'Added {n} books to “{folder}”.', options.length, { folder: f.name }));
  }
  function removeAllFromFolder(f) {
    let list = foldersRef.current;
    for (const cs of Object.keys(f.books || {})) list = unassignBook(list, f.id, cs);
    commitFolders(list);
  }

  // The generation hook: once a queue job lands new clips, push that book to every auto-sync
  // folder holding it. Quiet per book (a long queue shouldn't spam); failures still surface.
  async function autoSyncBook(cs) {
    for (const f of foldersForBook(foldersRef.current, cs, { auto: true })) {
      if ((await permOf(f)) !== 'granted') {
        setMsg('📁 ' + t('“{folder}” needs reconnecting (Folders view) before auto-sync can write.', { folder: f.name }));
        continue;
      }
      syncStopRef.current = false;
      await syncBookToFolder(f, cs, { quiet: true });
    }
  }

  const chunks = useMemo(() => (sel ? audiobookChunks(sel.doc) : []), [sel]);
  const sections = useMemo(() => (sel ? sectionsOf(sel.tabLike, sel.fileName, chunks) : []), [sel, chunks]);

  async function refresh() {
    if (!checksum) return;
    setManifest(await getAudiobookManifest(checksum));
    setSize(await audiobookSize(checksum));
  }
  useEffect(() => { refresh(); void loadVoices(); return () => stopPlay(); /* eslint-disable-next-line */ }, [checksum]);
  async function loadVoices() {
    const list = await installedVoices();
    setVoices(list);
    if (list.length && !voiceId.startsWith('el:') && !isKokoro(voiceId) && !list.includes(voiceId)) setVoiceId(list[0]);
    if (elevenConfigured(state.global.elevenLabsKey)) {
      try { setElVoices(await elevenVoices(state.global.elevenLabsKey)); } catch { setElVoices([]); }
    }
  }

  const clipsFor = (li) => entryClips(manifest.lines[li]);

  // ── library ──
  async function refreshLibrary() {
    setLibBusy(true);
    try {
      const [mans, files] = await Promise.all([allAudiobookManifests(), allFiles()]);
      const names = {};
      for (const f of files) if (f.checksum) names[f.checksum] = f.fileName || names[f.checksum];
      let rows = bookRows(mans, names);
      setLibrary(rows);
      // A book that was narrated but never queued or opened here has no passage count yet, so its
      // coverage read "?": count once (stamped on the manifest, so later loads are instant).
      const blank = rows.filter((r) => r.coverage == null);
      if (blank.length) {
        for (const r of blank) {
          const book = await resolveBook(r.checksum).catch(() => null);
          if (book) await setAudiobookMeta(r.checksum, { chunks: audiobookChunks(book.doc).length, fileName: book.fileName, words: book.doc.words.length });
        }
        rows = bookRows(await allAudiobookManifests(), names);
        setLibrary(rows);
      }
      const have = new Set(rows.map((r) => r.checksum));
      setOtherBooks(files.filter((f) => f.checksum && !have.has(f.checksum) && (f.totalWords || 0) > 0)
        .sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0)));
    } catch (e) { setMsg(t('Could not read the audiobook library: {error}', { error: e?.message || e })); }
    setLibBusy(false);
  }
  useEffect(() => { refreshLibrary(); /* eslint-disable-next-line */ }, []);

  // A book's document: from an open reading tab when there is one (so a hand-edited ToC is
  // respected) and from the saved payload otherwise — this is what lets the console work on books
  // that aren't open. `tabLike` is only what getTocEntries needs; a payload-loaded book has no
  // stored ToC, so it falls back to auto-detection.
  async function resolveBook(cs) {
    // Only a tab that still has its text: a closed tab's document is emptied a second later
    // (AppContext). And a copy of it, which keeps its own hold on the text: a book closed while it
    // is open in the editor here, or while the queue is working on it, stays whole.
    const open = tabsRef.current.find((tab) => !tab.lazy && tab.doc?.contentChecksum === cs && tab.doc.words.length);
    if (open) { const doc = { ...open.doc }; return { doc, fileName: doc.fileName || 'Document', tabLike: { ...open, doc } }; }
    const rec = await loadDocPayload(cs);
    if (!rec?.fullText) return null;
    const doc = readerDocFromText(rec.fullText, rec.fileName || 'Document');
    return { doc, fileName: rec.fileName || 'Document', tabLike: { doc, settings: {} } };
  }

  // Which books are open for READING — only used for a badge and the 'open in a tab' button. The
  // console itself never follows the active tab.
  const openChecksums = useMemo(
    () => new Set(state.tabs.filter((tab) => !tab.lazy && tab.doc?.contentChecksum).map((tab) => tab.doc.contentChecksum)),
    [state.tabs]);

  // Drill into one book's chunk editor. Nothing else in the console cares which book this is.
  async function openBook(cs) {
    setLibBusy(true);
    const book = await resolveBook(cs);
    setLibBusy(false);
    if (!book) { setMsg(t('That book’s saved text is no longer available — open it once and it will be restored.')); return; }
    stopPlay();
    setSel({ checksum: cs, ...book });
    setView('book');
  }
  function closeBook() { stopPlay(); setSel(null); setView('library'); }

  // Which chunks a pass covers, against any book's manifest (not just the open tab's).
  function targetsFor(kind, list, man, vid) {
    const clips = (li) => entryClips(man?.lines?.[li]);
    const top = (li) => clips(li)[0] || null;
    if (kind === 'fill') return list.filter((c) => (c.text || '').trim() && !clips(c.startLine).length);
    if (kind === 'all') return list.filter((c) => (c.text || '').trim() && top(c.startLine)?.source !== 'mic');
    return list.filter((c) => { const tp = top(c.startLine); return tp && tp.source === 'tts' && tp.voiceId !== vid; });
  }

  // ── queue ──
  // `quiet` is for the bulk buttons: they report once at the end instead of flashing N messages.
  async function enqueue(cs, kind, { start = true, lines = null, quiet = false } = {}) {
    const book = await resolveBook(cs);
    if (!book) { if (!quiet) setMsg(t('That book’s saved text is no longer available — open it once and it will be restored.')); return false; }
    const list = audiobookChunks(book.doc);
    // Stamp the chunk count so the library can show coverage without re-parsing every book.
    await setAudiobookMeta(cs, { chunks: list.length, fileName: book.fileName, words: book.doc.words.length });
    const man = await getAudiobookManifest(cs);
    const targets = lines ? list.filter((c) => lines.includes(c.startLine)) : targetsFor(kind, list, man, voiceId);
    if (!targets.length) { if (!quiet) { setMsg(t('Nothing to do for “{book}” — that pass matches no passages.', { book: book.fileName })); refreshLibrary(); } return false; }
    const job = makeJob({
      checksum: cs, fileName: book.fileName, kind, voiceId, voiceLabel: labelVoice(voiceId), lines,
      total: targets.length, charsTotal: totalChars(targets), seq, queuedAt: Date.now(),
    });
    setSeq((n) => n + 1);
    const q = addJob(queueRef.current, job);
    if (q === queueRef.current) { if (!quiet) setMsg(t('“{book}” is already waiting for that pass.', { book: book.fileName })); return false; }
    commitQueue(q);
    queueRef.current = q;
    if (!quiet) { setMsg('➕ ' + t.n('Queued {n} passage of “{book}” ({voice}).', 'Queued {n} passages of “{book}” ({voice}).', targets.length, { book: book.fileName, voice: labelVoice(voiceId) })); refreshLibrary(); }
    if (start) drainQueue();
    return true;
  }

  // Bulk: one pass for every book showing in the Library table — the filter and the "no narration"
  // toggle decide the set, so what you see is what gets queued. Started once, at the end.
  async function enqueueAll(kind) {
    let n = 0;
    for (const r of libRows) {
      if (r.noAudio) continue; // the bulk buttons are for books already being narrated: a silent book is started from its own row
      if (await enqueue(r.checksum, kind, { start: false, quiet: true })) n++;
    }
    setMsg(n
      ? '➕ ' + (kind === 'fill'
        ? t.n('Queued a gaps pass for {n} book ({voice}).', 'Queued a gaps pass for {n} books ({voice}).', n, { voice: labelVoice(voiceId) })
        : t.n('Queued a voice match for {n} book ({voice}).', 'Queued a voice match for {n} books ({voice}).', n, { voice: labelVoice(voiceId) }))
      : t('Nothing to queue — every book already matches that pass or is waiting for it.'));
    refreshLibrary();
    if (n) drainQueue();
  }

  // Put a finished job back through enqueue rather than flipping its status: the pass is re-planned
  // against the manifest as it is NOW, so a retried "gaps" job covers only what still has no audio.
  async function requeue(j) {
    const q = removeJob(queueRef.current, j.id);
    commitQueue(q);
    queueRef.current = q;
    await enqueue(j.checksum, j.kind, { lines: j.lines });
  }

  const patchJob = (id, patch) => { const q = updateJob(queueRef.current, id, patch); liveQueue(q); return q; };

  // ── playback (toggle: a second click stops) ──
  function stopPlay() {
    const p = playRef.current;
    if (p) { try { p.audio.pause(); } catch { /* */ } try { URL.revokeObjectURL(p.url); } catch { /* */ } playRef.current = null; }
    setPlayingKey('');
  }
  async function playClip(line, clipId) {
    const key = clipId ? `${line}:${clipId}` : `${line}`;
    if (playRef.current?.key === key) { stopPlay(); return; }
    stopPlay();
    const rec = clipId ? await getAudioClipById(checksum, line, clipId) : await getAudioClip(checksum, line);
    if (!rec?.blob) return;
    const url = URL.createObjectURL(rec.blob);
    const audio = new Audio(url);
    audio.onended = stopPlay; audio.onerror = stopPlay;
    playRef.current = { audio, url, key };
    setPlayingKey(key);
    audio.play().catch(() => {});
  }

  // ── recording / import: handled by RecordClipWizard (mic + level meter + pause + trim + file import) ──

  // ── section boundary extras (intro/outro music + a spoken section title) ──
  const secExtras = (firstLine) => manifest.sections?.[firstLine] || {};
  async function playSec(firstLine, role, clipId) {
    const key = `sec:${firstLine}:${role}`;
    if (playRef.current?.key === key) { stopPlay(); return; }
    stopPlay();
    const blob = await getSectionExtraBlob(checksum, firstLine, role, clipId);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url); audio.onended = stopPlay; audio.onerror = stopPlay;
    playRef.current = { audio, url, key }; setPlayingKey(key);
    audio.play().catch(() => {});
  }
  async function delSec(firstLine, role) {
    if (playRef.current?.key === `sec:${firstLine}:${role}`) stopPlay();
    await deleteSectionExtra(checksum, firstLine, role); refresh();
  }
  // Narrate a section's title with the current voice (Piper offline or ElevenLabs cloud).
  async function genTitle(sec) {
    const firstLine = sec.chunks[0].startLine;
    const title = (sec.title || '').trim();
    if (!title) { setMsg(t('This section has no title text to narrate.')); return; }
    setSecBusy(`${firstLine}:title`); setMsg('');
    try {
      const isEl = voiceId.startsWith('el:');
      let blob;
      if (isEl) blob = await elevenSynth(title, voiceId.slice(3), state.global.elevenLabsKey, { modelId: state.global.elevenModel || 'eleven_multilingual_v2' });
      else { const engine = createLocalEngine(); try { blob = await engine.synth(title, voiceId); } finally { engine.dispose(); } }
      await setSectionExtra(checksum, firstLine, 'title', blob, { source: 'tts', voiceId, durationMs: await estMs(blob), titleText: title });
      setMsg('🔊 ' + t('Narrated the title “{title}”.', { title: title.slice(0, 40) })); refresh();
    } catch (e) { setMsg(t('Title narration failed: {error}', { error: e?.message || e })); appendAppLog('audiobook', `section title @ ${firstLine + 1}: ${e?.message || e}`); }
    setSecBusy('');
  }
  function openSecWiz(sec, role) {
    const firstLine = sec.chunks[0].startLine;
    const kindLabel = role === 'intro' ? t('Intro music') : role === 'outro' ? t('Outro music') : t('Section title');
    setSecWiz({ firstLine, role, previewText: role === 'title' ? sec.title : '', dlgTitle: `${kindLabel} — ${(sec.title || '').slice(0, 40)}` });
  }

  // ── generation ──
  // Every pass now goes through the QUEUE, including the buttons for the open book: one engine, one
  // code path, and a long run keeps going while you look at another book's chunk list.
  function askGenerate(kind) {
    const targets = targetsFor(kind, chunks, manifest, voiceId);
    if (!targets.length) { setMsg(t('Nothing matches that — no passages to (re)generate.')); return; }
    const secHit = sections.filter((s) => s.chunks.some((c) => targets.includes(c))).map((s) => s.title);
    const words = targets.reduce((n, c) => n + (c.text || '').split(/\s+/).filter(Boolean).length, 0);
    setConfirmJob({ kind, targets, sections: secHit, words });
  }

  // Generation loop for ONE job. Every failure's reason is kept and surfaced (nothing is swallowed),
  // each chunk gets ONE retry after a short pause (rides out a transient rate-limit), and a job that
  // keeps failing aborts early after 6 failures in a row — no point grinding (and spending quota)
  // through 200 chunks once the voice/key/quota is dead. The queue then moves on to the next book.
  const CONSEC_ABORT = 6;
  async function runOneJob(job) {
    const book = await resolveBook(job.checksum);
    if (!book) {
      patchJob(job.id, { status: 'error', error: t('saved text unavailable'), finishedAt: Date.now() });
      appendAppLog('audiobook', `job ${job.fileName}: saved text unavailable, skipped`);
      return;
    }
    const list = audiobookChunks(book.doc);
    const man = await getAudiobookManifest(job.checksum);
    const targets = job.lines ? list.filter((c) => job.lines.includes(c.startLine)) : targetsFor(job.kind, list, man, job.voiceId);
    const runStart = Date.now();
    if (!targets.length) { patchJob(job.id, { status: 'done', total: 0, finishedAt: Date.now() }); return; }

    abort.current = false;
    const vid = job.voiceId;
    const isEl = String(vid || '').startsWith('el:');
    const key = state.global.elevenLabsKey, modelId = state.global.elevenModel || 'eleven_multilingual_v2';
    const charsTotal = totalChars(targets);
    patchJob(job.id, { status: 'running', startedAt: runStart, total: targets.length, charsTotal, charsDone: 0, done: 0, ok: 0, failed: 0 });
    setGen({ done: 0, total: targets.length, charsTotal, charsDone: 0, runStart, current: null, jobId: job.id, fileName: job.fileName });
    setMsg('');
    let ok = 0, consecutive = 0, charsDone = 0;
    const errors = [];
    // Piper runs in a recycled worker: the ONNX WASM heap only grows, so long runs died around
    // chunk ~50 with "Can't create a session / failed to allocate a buffer". Recycling the worker
    // every batch (and before any retry) frees the heap; OPFS keeps the voice cached.
    const PIPER_BATCH = 16;
    const engine = isEl ? null : createLocalEngine({ onKokoroProgress: (p) => setMsg(p < 100 ? t('Downloading the Kokoro voice model (once, ~90 MB)… {pct}%', { pct: p }) : '') });
    // Any voice, either engine: [voice:…] tags can switch engines mid-chunk.
    let piperForTags = null;
    const synthOne = (text, v) => (String(v).startsWith('el:') ? elevenSynth(text, v.slice(3), key, { modelId }) : (engine || (piperForTags ||= createLocalEngine())).synth(text, v));
    const candidates = [...ENGLISH_VOICES.map((v) => ({ id: v.id, label: v.label })), ...KOKORO_VOICES, ...elVoices.map((v) => ({ id: `el:${v.id}`, label: v.name }))];
    const synth = (c) => (hasNarrationTags(c.text)
      ? synthTagged(c.text, { synth: synthOne, voiceId: vid, candidates, encodeWav }) // pauses + voice changes stitched into one clip
      : (isEl ? elevenSynth(c.text.trim(), vid.slice(3), key, { modelId }) : engine.synth(c.text.trim(), vid)));
    try {
      for (let i = 0; i < targets.length; i++) {
        if (abort.current || stopAllRef.current) break;
        const c = targets[i];
        // Publish WHAT is happening, not just how far along — a silent freeze used to be
        // indistinguishable from slow synthesis. Each phase updates before it begins.
        const cChars = chunkChars(c);
        const setPhase = (phase) => setGen((g) => (g ? { ...g, current: { ...(g.current || {}), index: i, line: c.startLine, chars: cChars, preview: previewText(c.text), phase, startedAt: g.current?.index === i ? g.current.startedAt : Date.now() } } : g));
        setPhase('synthesizing');
        try {
          let blob;
          try { blob = await synth(c); }
          catch { // one retry — with a fresh engine for Piper, after a pause for cloud rate limits
            setPhase('retrying');
            if (engine) engine.recycle(); else await new Promise((r) => setTimeout(r, 1000));
            blob = await synth(c);
          }
          setPhase('saving');
          await addAudioClip(job.checksum, c.startLine, blob, { source: 'tts', voiceId: vid, durationMs: await estMs(blob), spanEndLine: c.endLine });
          ok++; consecutive = 0;
          if (engine && ok % PIPER_BATCH === 0) engine.recycle(); // fresh heap for the next batch
        } catch (e) {
          errors.push(e?.message || String(e));
          console.warn(`Audiobook: ${job.fileName} chunk @ line ${c.startLine + 1} failed:`, e);
          appendAppLog('audiobook', `${job.fileName} chunk @ line ${c.startLine + 1} (${job.voiceLabel}): ${e?.message || e}`);
          consecutive++;
        }
        // charsDone counts ATTEMPTED characters: a failed chunk still consumed its synthesis time,
        // so excluding it would make the rate — and the ETA — optimistic.
        charsDone += cChars;
        setGen((g) => (g ? { ...g, done: i + 1, charsDone } : g));
        patchJob(job.id, { done: i + 1, ok, failed: errors.length, charsDone });
        if ((i & 7) === 0 && job.checksum === checksum) await refresh();
        if (consecutive >= CONSEC_ABORT) break;
      }
    } finally { engine?.dispose(); piperForTags?.dispose(); }

    const stopped = abort.current || stopAllRef.current;
    const bailed = consecutive >= CONSEC_ABORT;
    const status = bailed ? 'error' : stopped ? 'stopped' : 'done';
    const reasons = [...new Set(errors)].slice(0, 2).join(' · ');
    patchJob(job.id, { status, ok, failed: errors.length, charsDone, finishedAt: Date.now(), error: bailed ? reasons : '' });
    // One history record per pass — this is what makes the ETA and the analytics real rather than
    // guessed, so it is written even for a stopped run (the work it DID do still measures the rate).
    const rec = {
      checksum: job.checksum, fileName: job.fileName, kind: job.kind,
      voiceId: vid, voiceLabel: job.voiceLabel, at: runStart, ms: Date.now() - runStart,
      charsDone, ok, failed: errors.length, total: targets.length, status,
    };
    setRuns((prev) => { const next = addRun(prev, rec); updateGlobal({ abRuns: next }); return next; });
    setGen(null);
    if (job.checksum === checksum) refresh();
    if (!errors.length) {
      setMsg(stopped
        ? '■ ' + t.n('Stopped — {ok} of {n} passage of “{book}” generated.', 'Stopped — {ok} of {n} passages of “{book}” generated.', targets.length, { ok, book: job.fileName })
        : '✓ ' + t.n('“{book}”: generated {n} passage with {voice}.', '“{book}”: generated {n} passages with {voice}.', ok, { book: job.fileName, voice: job.voiceLabel }));
    } else if (bailed) setMsg('⚠ ' + t('“{book}” stopped after {max} failures in a row ({ok} generated, {failed} failed): {reasons}. See Data Management → Diagnostic log.', { book: job.fileName, max: CONSEC_ABORT, ok, failed: errors.length, reasons }));
    else setMsg(t('“{book}”: {ok} generated, {failed} failed: {reasons}. See Data Management → Diagnostic log.', { book: job.fileName, ok, failed: errors.length, reasons }));
    if (errors.length) appendAppLog('audiobook', `${job.fileName}: ${ok} ok, ${errors.length} failed of ${targets.length} (${job.voiceLabel})`);
  }

  // Work the queue one job at a time. Synthesis is CPU- or quota-bound, so running two jobs at once
  // would only make both slower and have two Piper workers fighting over the same heap.
  async function drainQueue() {
    if (drainingRef.current) return;
    drainingRef.current = true;
    stopAllRef.current = false;
    try {
      for (;;) {
        if (stopAllRef.current) break;
        const job = nextQueued(queueRef.current);
        if (!job) break;
        await runOneJob(job);
        // Auto-sync BETWEEN jobs: whatever this job just generated lands in its download folders
        // before the next book starts hogging the synthesis engine.
        const fin = queueRef.current.find((j) => j.id === job.id);
        if (fin && fin.ok > 0) await autoSyncBook(job.checksum);
      }
    } finally {
      drainingRef.current = false;
      setGen(null);
      commitQueue(queueRef.current);
      refreshLibrary();
    }
  }
  function stopQueue() { stopAllRef.current = true; abort.current = true; }
  // Closing the console stops the queue rather than leaving a zombie loop synthesising into an
  // unmounted component (clips would still be written, but nothing would show progress or be able
  // to stop it). Dock this dialog as a tab if you want a long run to grind while you read; the
  // queue itself is persisted either way, so reopening picks up exactly where it left off.
  useEffect(() => () => { stopAllRef.current = true; abort.current = true; syncStopRef.current = true; }, []);
  // Stop just the running job; the queue carries on with the next book.
  function skipCurrent() { abort.current = true; }

  // ── transfer + wipe ──
  async function doExport() {
    setBusy(true); setMsg(t('Gathering audiobook clips…'));
    try {
      const bundle = await exportAudiobook(checksum, sel.fileName);
      if (!bundle.clips.length) { setMsg(t('Nothing to export yet.')); setBusy(false); return; }
      const text = JSON.stringify(bundle);
      const safe = (sel.fileName || 'book').replace(/[^\w.-]+/g, '_').slice(0, 40);
      const res = await saveBlobToFile(new Blob([text], { type: 'application/json' }), `tachyread-audiobook-${safe}.json`, [{ description: t('Tachyread audiobook'), accept: { 'application/json': ['.json'] } }]);
      setMsg(res.canceled ? t('Save canceled.')
        : res.method === 'download'
          ? t.n('Exported {n} clip ({size}) to your downloads.', 'Exported {n} clips ({size}) to your downloads.', bundle.clips.length, { size: fmtBytes(text.length) })
          : t.n('Exported {n} clip ({size}) to {name}.', 'Exported {n} clips ({size}) to {name}.', bundle.clips.length, { size: fmtBytes(text.length), name: res.name }));
    } catch (e) { setMsg(t('Export failed: {error}', { error: e?.message || e })); }
    setBusy(false);
  }
  async function doImport() {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    setBusy(true); setMsg(t('Reading file…'));
    try {
      const r = await importAudiobook(JSON.parse(await readFileText(f)));
      await refresh();
      setMsg((r.skipped
        ? t.n('Imported {n} clip, skipped {skipped} already present.', 'Imported {n} clips, skipped {skipped} already present.', r.imported, { skipped: r.skipped })
        : t.n('Imported {n} clip.', 'Imported {n} clips.', r.imported))
        + (r.checksum === checksum ? '' : ' ' + t('(They belong to a different book.)')));
    } catch (e) { setMsg(t('Import failed: {error}', { error: e?.message || e })); }
    setBusy(false);
  }
  async function doWipe() { await clearAudiobook(checksum); setWipeArm(false); stopPlay(); setMsg(t('Deleted all audio for this book.')); refresh(); }

  const toggleSec = (id) => setCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const covered = (secChunks) => secChunks.filter((c) => clipsFor(c.startLine).length).length;
  const totalCovered = chunks.filter((c) => clipsFor(c.startLine).length).length;
  const pct = chunks.length ? Math.round((totalCovered / chunks.length) * 100) : 0;
  // Who narrated what, and how well (your recordings' quality / accuracy / completeness / voice).
  // Reading progress for this book (open tab's tracker, or the saved one): chunks you've already
  // read as TEXT get a subtle 📖 — familiar enough to narrate well. Reloaded after each take.
  const [readTr, setReadTr] = useState(null);
  const [readVer, setReadVer] = useState(0);
  useEffect(() => {
    let live = true;
    if (sel?.doc) bookTracker(sel.doc, state.tabs).then(({ tracker }) => { if (live) setReadTr(tracker); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, readVer]);
  const readShareOf = (chunk) => (readTr && sel?.doc ? textReadShare(readTr, chunkRange(sel.doc, chunk)) : 0);
  const readMark = (chunk) => readShareOf(chunk) >= 0.8;
  // A saved narration take counts as having read that chunk (coverage, time, history, Trackyread).
  const credit = (chunk, wpm) => creditNarration({ doc: sel?.doc, chunk, wpm, tabs: state.tabs, incognito: state.incognito })
    .then(() => setReadVer((v) => v + 1)).catch(() => {});
  const mixOf = (secChunks) => narrationMix(secChunks.map((c) => clipsFor(c.startLine)[0] || null));
  // Stacked bar: your recordings, generated voice, nothing yet.
  const mixBar = (m, className = '') => (
    <div className={`ab-mix ${className}`} role="img" aria-label={t('{human} by you, {bot} by a generated voice, {none} without audio', { human: m.human, bot: m.bot, none: m.none })}
      title={t('🎤 {human} by you · 🤖 {bot} generated · {none} missing', { human: m.human, bot: m.bot, none: m.none })}>
      {m.total > 0 && <>
        <span className="ab-mix-human" style={{ width: `${(m.human / m.total) * 100}%` }} />
        <span className="ab-mix-bot" style={{ width: `${(m.bot / m.total) * 100}%` }} />
      </>}
    </div>
  );
  // One chunk's scores, compact: ★ quality · 🎯 accuracy · ✓ completeness · 🗣 voice.
  const scoreCell = (top) => {
    if (!top) return null;
    if (top.source !== 'mic') return <span className="ab-sc-bot" title={t('Generated voice')}>🤖</span>;
    const q = top.quality;
    if (!q) return <span className="ab-dim" title={t('Recorded before scoring existed')}>🎤 —</span>;
    const band = (v) => (v >= 85 ? 'good' : v >= 65 ? 'ok' : 'bad');
    return (
      <span className="ab-sc" title={[
        t('Quality ★{score}', { score: q.score }),
        ...(q.accuracy != null
          ? [t('accuracy {pct}% (words said that were the text)', { pct: q.accuracy }), t('completeness {pct}% (text words said)', { pct: q.completeness })]
          : [t('accuracy/completeness need speech recognition while recording')]),
        q.voice ? t('voice {score}', { score: q.voice.overall }) : '',
      ].filter(Boolean).join(' · ')}>
        <span className={`s${band(q.score)}`}>★{q.score}</span>
        {q.accuracy != null && <span className={`s${band(q.accuracy)}`}>🎯{q.accuracy}</span>}
        {q.completeness != null && <span className={`s${band(q.completeness)}`}>✓{q.completeness}</span>}
        {q.voice && <span>🗣{q.voice.overall}</span>}
      </span>
    );
  };
  const remote = (state.global.remoteAudiobooks || []).find((r) => r.checksum === checksum);
  const remoteHasMore = remote && remote.chunks > totalCovered;

  // ── command-centre derived values ──
  const totals = queueTotals(queue);
  const thr = runThroughput(runs);
  const byVoice = throughputByVoice(runs);
  const libTotals = libraryTotals(library);
  const queueEta = queueEtaSeconds(queue, thr.msPerChar);
  const active = runningJob(queue);

  // One table for the whole shelf: narrated books (bookRows) plus, when asked, the ones with no
  // audio yet — normalised to the same row shape so sorting, filtering and the bulk buttons treat
  // them alike. A book with no manifest has nothing to measure, so its numbers are blank, not 0.
  // ponytail: recomputed per render — a shelf is hundreds of rows at most, and the compiler
  // refused to keep a manual memo here.
  const libT = textMatcher(libQ).test, voiceT = textMatcher(abF.voices).test, folderT = textMatcher(abF.folders).test;
  const abOk = (r) => (!libT || libT(r.fileName || ''))
    && inRange(r.coverage == null ? null : r.coverage * 100, ...abF.coverage) && inRange(r.chunksWithAudio, ...abF.chunks)
    && inRange(r.clips, ...abF.clips) && inRange(r.bytes == null ? null : r.bytes / 1048576, ...abF.size)
    && inRange(r.durationMs == null ? null : r.durationMs / 60000, ...abF.length) && inRange(r.words, ...abF.words, 1000)
    && (!voiceT || voiceT(r.voices.map((v) => labelVoice(v.voice)).join(', ')))
    && (!folderT || folderT(foldersForBook(folders, r.checksum).map((f) => f.name).join(', ')))
    && inDates(r.lastAt ? new Date(r.lastAt).toISOString() : '', ...abF.last);
  const sortedRows = sortRows(
    [
      ...library,
      ...otherBooks.map((f) => ({
        checksum: f.checksum, fileName: f.fileName || 'Document', words: f.totalWords || 0, noAudio: true,
        chunks: null, chunksWithAudio: null, coverage: null, clips: null, bytes: null, durationMs: null, lastAt: null, mic: 0, voices: [],
      })),
    ].filter(abOk),
    libSort.key, libSort.dir,
  );
  // Books with no narration yet are always listed, after the narrated ones whatever the sort.
  const libRows = [...sortedRows.filter((r) => !r.noAudio), ...sortedRows.filter((r) => r.noAudio)];
  const narratedRows = libRows.filter((r) => !r.noAudio);
  // A sortable column header. Names sort A→Z first; every numeric column starts biggest-first.
  const sortTh = (key, label, title) => {
    const on = libSort.key === key;
    return (
      <th aria-sort={on ? (libSort.dir > 0 ? 'ascending' : 'descending') : undefined}>
        <button className="ab-sort" title={title || t('Sort by {column}', { column: label })}
          onClick={() => setLibSort((s) => ({ key, dir: s.key === key ? -s.dir : (key === 'fileName' ? 1 : -1) }))}>
          {label}{on ? (libSort.dir > 0 ? ' ▴' : ' ▾') : ''}
        </button>
      </th>
    );
  };

  const VIEWS = [
    ['queue', `📋 ${t('Queue')}${totals.queued + totals.running ? ` (${totals.queued + totals.running})` : ''}`, t('The work list — every book waiting to be narrated')],
    ['library', `📚 ${t('Library')}${library.length ? ` (${library.length})` : ''}`, t('Every book’s narration coverage, and what to queue next')],
    ['folders', `📁 ${t('Folders')}${folders.length ? ` (${folders.length})` : ''}`, t('Download folders that receive ready-to-play tracks, kept in sync as narration is generated')],
    ['stats', `📈 ${t('Analytics')}`, t('How generation is actually going: throughput, voices, recent runs')],
    // The editor tab exists only while a book is open IN it — the console has no "current book".
    ...(sel ? [['book', `📖 ${sel.fileName.length > 20 ? sel.fileName.slice(0, 19) + '…' : sel.fileName}`, t('Passage-by-passage editor for “{book}”', { book: sel.fileName })]] : []),
  ];

  // The live generation panel — shared by the Queue view and the per-book toolbar so a run reads the
  // same wherever you are watching it from. A plain function, NOT a nested component: a component
  // declared during render is a new type every render, so React would remount it (and drop focus)
  // on every keystroke elsewhere in the dialog.
  function genLive() {
    if (!gen) return null;
    const elapsedMs = Date.now() - (gen.runStart || Date.now());
    const eta = etaSeconds({ elapsedMs, charsDone: gen.charsDone || 0, charsTotal: gen.charsTotal || 0 });
    const msPerChar = gen.charsDone > 0 ? elapsedMs / gen.charsDone : 0;
    const cur = gen.current;
    const curMs = cur?.startedAt ? Date.now() - cur.startedAt : 0;
    const health = cur ? chunkHealth({ chunkElapsedMs: curMs, chunkChars: cur.chars, msPerChar }) : 'ok';
    const PHASE = { synthesizing: '🎙 ' + t('synthesising'), retrying: '↻ ' + t('retrying after a failure'), saving: '💾 ' + t('saving clip') };
    return (
      <div className={`ab-gen-live gh-${health}`} data-tick={genTick}>
        <div className="abg-line">
          {t('{eta} left in “{book}”', { eta: fmtEta(eta), book: gen.fileName })} · {t('{pct}% of the text', { pct: Math.round((gen.charsDone / Math.max(1, gen.charsTotal)) * 100) })}
          {msPerChar > 0 && <> · {t('{rate} chars/s', { rate: Math.round(1000 / msPerChar) })}</>}
        </div>
        {cur && (
          <>
            <div className="abg-line">
              {PHASE[cur.phase] || cur.phase} · {t('passage {i}/{total} @ line {line}', { i: cur.index + 1, total: gen.total, line: cur.line + 1 })} · {t('{chars} chars', { chars: cur.chars })} · {fmtNum(curMs / 1000, 1, 1)}s
            </div>
            <div className="abg-text" title={cur.preview}>“{cur.preview}”</div>
            {health !== 'ok' && (
              <div className="abg-warn" role="status">
                {health === 'stalled'
                  ? '⚠ ' + t('This passage is far past its expected time — the voice engine may have stalled. Skip this book or stop the queue; a Piper run recycles its worker on restart.')
                  : '⏳ ' + t('Taking longer than this run’s usual pace for a passage this size.')}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // Voice picker — shared by the queue header and the per-book toolbar (same reason it is a plain
  // function, see above). The voice is chosen at ENQUEUE time and stored on the job, so changing it
  // here never rewrites work already queued.
  function voicePicker() {
    return (
      <label>{t('Voice')}
        <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} title={t('Voice used for the next job you queue (offline Piper, or ElevenLabs cloud if a key is set in Audio Settings). Jobs already queued keep the voice they were queued with.')}>
          <optgroup label={t('Offline (Piper)')}>
            {(voices.length ? voices : (voiceId.startsWith('el:') || isKokoro(voiceId) ? [] : [voiceId])).map((v) => <option key={v} value={v}>{voiceLabel(v)}</option>)}
          </optgroup>
          <optgroup label={t('Offline (Kokoro · higher quality · ~90 MB once)')}>
            {KOKORO_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </optgroup>
          {elVoices.length > 0 && (
            <optgroup label={t('ElevenLabs (cloud · your quota)')}>
              {elVoices.map((v) => <option key={v.id} value={`el:${v.id}`}>☁ {v.name}</option>)}
            </optgroup>
          )}
        </select>
      </label>
    );
  }

  const canTTS = piperSupported() || elVoices.length > 0;

  return (
    <Dialog title={t('Audiobook Command Centre')} onClose={() => { stopPlay(); onClose(); }} width={960}>
      <div className="ab-views" role="tablist" aria-label={t('Audiobook views')}>
        {VIEWS.map(([id, label, help]) => (
          <button
            key={id}
            role="tab"
            aria-selected={view === id}
            className={`ab-view-tab${view === id ? ' on' : ''}`}
            title={help}
            onClick={() => setView(id)}
          >{label}</button>
        ))}
        {/* The queue keeps running whichever view you are on, so its state belongs in the header. */}
        <span className="grow" />
        {active
          ? <span className="ab-run-pill" title={t('Generating “{book}”', { book: active.fileName })}>● {active.fileName.slice(0, 22)}</span>
          : totals.queued > 0 ? <span className="ab-run-pill idle" title={t('Jobs are waiting — press Start')}>◌ {t.n('{n} waiting', '{n} waiting', totals.queued)}</span> : null}
      </div>
      {msg && <p className="settings-note ab-toolbar-msg">{msg}</p>}

      {/* ───────────────────────── QUEUE ───────────────────────── */}
      {view === 'queue' && (
        <div className="ab-view">
          <div className="ab-queue-head">
            {voicePicker()}
            {active || drainingRef.current
              ? <>
                  <button className="grab-trash" onClick={stopQueue} title={t('Stop after the current passage and leave the rest queued')}>■ {t('Stop queue')}</button>
                  <button onClick={skipCurrent} title={t('Abandon the book being generated and move on to the next job')}>⏭ {t('Skip book')}</button>
                </>
              : <button className="toggle-on" disabled={!totals.queued || !canTTS} onClick={drainQueue} title={t('Work through the queue, one book at a time')}>▶ {t('Start queue')}</button>}
            <span className="grab-sep" />
            <button disabled={!queue.some(isFinished)} onClick={() => commitQueue(clearFinished(queue))} title={t('Remove finished, stopped and failed jobs from the list')}>🧹 {t('Clear finished')}</button>
          </div>

          <div className="ab-queue-stats">
            <div className="ab-stat"><b>{totals.queued + totals.running}</b><span>{t.n('job outstanding', 'jobs outstanding', totals.queued + totals.running)}</span></div>
            <div className="ab-stat"><b>{fmtNum(totals.chunks - totals.chunksDone)}</b><span>{t.n('passage to go', 'passages to go', totals.chunks - totals.chunksDone)}</span></div>
            <div className="ab-stat"><b>{queueEta != null ? fmtEta(queueEta) : '—'}</b><span>{thr.runs ? t('whole queue') : t('whole queue (needs a run first)')}</span></div>
            <div className="ab-stat"><b>{thr.charsPerSec ? Math.round(thr.charsPerSec) : '—'}</b><span>{t('chars/s measured')}</span></div>
          </div>

          {genLive()}

          {!queue.length ? (
            <p className="settings-note">
              {t('Nothing queued. Add books from 📚 Library — you can line up as many as you like and leave them to grind; one generates at a time, and the rest wait their turn.')}
            </p>
          ) : (
            <div className="ab-scroll">
              <table className="ab-table ab-queue-table">
                <thead>
                  <tr>
                    <th title={t('Status')}></th><th>{t('Book')}</th><th>{t('Pass')}</th><th>{t('Voice')}</th><th>{t('Progress')}</th><th>{t('Passages')}</th>
                    <th>{t('Chars')}</th><th title={t('Time left at the measured rate')}>{t('ETA')}</th><th>{t('Queued')}</th><th>{t('Finished')}</th><th>{anySet(qf) && <button className="ab-clearf" onClick={() => setQf(NO_QF)} title={t('Clear these filters')}>✕</button>}</th>
                  </tr>
                  <tr className="ab-filter-row">
                    <th>
                      <select value={qf.status} onChange={(e) => setQf({ ...qf, status: e.target.value })} aria-label={t('Filter by status')}>
                        <option value="all">{t('all')}</option><option value="queued">◌</option><option value="running">●</option><option value="done">✓</option><option value="error">⚠</option><option value="stopped">■</option>
                      </select>
                    </th>
                    <th><TextF value={qf.book} onChange={(v) => setQf({ ...qf, book: v })} label={t('book')} /></th>
                    <th><TextF value={qf.pass} onChange={(v) => setQf({ ...qf, pass: v })} label={t('pass')} /></th>
                    <th><TextF value={qf.voice} onChange={(v) => setQf({ ...qf, voice: v })} label={t('voice')} /></th>
                    <th><RangeF value={qf.pct} onChange={(v) => setQf({ ...qf, pct: v })} label={t('progress %')} /></th>
                    <th><RangeF value={qf.chunks} onChange={(v) => setQf({ ...qf, chunks: v })} label={t('passages')} /></th>
                    <th><RangeF value={qf.chars} onChange={(v) => setQf({ ...qf, chars: v })} label={t('characters')} unit="k" /></th>
                    <th />
                    <th><DateF value={qf.queued} onChange={(v) => setQf({ ...qf, queued: v })} label={t('Queued')} /></th>
                    <th><DateF value={qf.finished} onChange={(v) => setQf({ ...qf, finished: v })} label={t('Finished')} /></th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {queue.map((j, i) => {
                    const pctJ = j.charsTotal ? Math.round((j.charsDone / j.charsTotal) * 100) : 0;
                    const tq = (k) => textMatcher(qf[k]).test;
                    const iso = (ts) => (ts ? new Date(ts).toISOString() : '');
                    if ((qf.status !== 'all' && j.status !== qf.status) || (tq('book') && !tq('book')(j.fileName || ''))
                      || (tq('pass') && !tq('pass')(j.lines ? t('1 passage @ line {line}', { line: j.lines[0] + 1 }) : JOB_KIND_LABEL[j.kind] || j.kind || ''))
                      || (tq('voice') && !tq('voice')(j.voiceLabel || '')) || !inRange(pctJ, ...qf.pct) || !inRange(j.total, ...qf.chunks)
                      || !inRange(j.charsTotal, ...qf.chars, 1000) || !inDates(iso(j.queuedAt), ...qf.queued) || !inDates(iso(j.finishedAt), ...qf.finished)) return null;
                    const ICON = { queued: '◌', running: '●', done: '✓', error: '⚠', stopped: '■' };
                    const STATUS = { queued: t('queued'), running: t('running'), done: t('done'), error: t('error'), stopped: t('stopped') };
                    const fin = isFinished(j);
                    const eta = !fin && thr.msPerChar ? (Math.max(0, j.charsTotal - j.charsDone) * thr.msPerChar) / 1000 : null;
                    const pinned = j.status === 'running';
                    return (
                      <Fragment key={j.id}>
                        <tr className={`st-${j.status}`}>
                          <td className="ab-st" title={STATUS[j.status] || j.status}>{ICON[j.status] || '·'}</td>
                          <td className="ab-td-name" title={j.fileName}>{j.fileName}</td>
                          <td className="ab-td-name">{j.lines ? t('1 passage @ line {line}', { line: j.lines[0] + 1 }) : JOB_KIND_LABEL[j.kind] || j.kind}</td>
                          <td className="ab-td-name" title={t('Voice this job was queued with: {voice}', { voice: j.voiceLabel })}>{j.voiceLabel}</td>
                          <td className="ab-td-bar"><div className="imp-bar ab-job-bar" title={`${pctJ}%`}><div className="imp-fill" style={{ width: `${pctJ}%` }} /></div>{pctJ}%</td>
                          <td>{j.done}/{j.total}{j.failed > 0 && <> · <span className="ab-job-fail">{j.failed}✗</span></>}</td>
                          <td>{fmtNum(j.charsDone || 0)}/{fmtNum(j.charsTotal || 0)}</td>
                          <td>{eta != null ? fmtEta(eta) : '—'}</td>
                          <td>{j.queuedAt ? fmtWhen(j.queuedAt) : '—'}</td>
                          <td>{j.finishedAt ? fmtWhen(j.finishedAt) : '—'}</td>
                          <td className="ab-actions">
                            <button disabled={i === 0 || pinned} onClick={() => commitQueue(moveJobTo(queue, j.id, 'top'))} title={t('Do this one next')}>⤒</button>
                            <button disabled={i === 0 || pinned} onClick={() => commitQueue(moveJob(queue, j.id, -1))} title={t('Do this one sooner')}>↑</button>
                            <button disabled={i === queue.length - 1 || pinned} onClick={() => commitQueue(moveJob(queue, j.id, 1))} title={t('Do this one later')}>↓</button>
                            <button disabled={i === queue.length - 1 || pinned} onClick={() => commitQueue(moveJobTo(queue, j.id, 'bottom'))} title={t('Do this one last')}>⤓</button>
                            {fin && <button disabled={!canTTS} onClick={() => requeue(j)} title={t('Queue this pass again — re-planned against what the book has now')}>↻ {t('Re-queue')}</button>}
                            <button onClick={() => openBook(j.checksum)} title={t('Open this book’s passage-by-passage editor')}>📖</button>
                            <button className="grab-trash" onClick={() => { if (pinned) skipCurrent(); commitQueue(removeJob(queue, j.id)); }} title={pinned ? t('Abandon this job and drop it from the queue') : t('Remove from the queue')}>✕</button>
                          </td>
                        </tr>
                        {j.error && <tr className="ab-err-row"><td></td><td colSpan={10}>⚠ {j.error}</td></tr>}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!canTTS && <p className="settings-note">{t('No voice engine available: install an offline Piper voice, or add an ElevenLabs key in Audio Settings.')}</p>}
        </div>
      )}

      {/* ───────────────────────── LIBRARY ───────────────────────── */}
      {view === 'library' && (
        <div className="ab-view">
          <div className="ab-queue-head">
            {voicePicker()}
            <input type="search" className="ab-filter" placeholder={t('Filter books…')} aria-label={t('Filter books by name')} value={libQ} onChange={(e) => setLibQ(e.target.value)} />
            <button aria-expanded={moreF || anySet(abF)} className={moreF || anySet(abF) ? 'toggle-on' : ''} onClick={() => setMoreF((v) => !v)} title={t('Filter by coverage, size, length, voice, folder or date')}>{t('More filters')}</button>
            <span className="grow" />
            <button disabled={!canTTS || !narratedRows.length} onClick={() => enqueueAll('fill')} title={t('Queue the passages with no audio yet, for every book below that already has some narration')}>🎙 {t('Fill gaps in all ({n})', { n: narratedRows.length })}</button>
            <button disabled={!canTTS || !narratedRows.length} onClick={() => enqueueAll('othervoice')} title={t('Queue a voice-match pass for every narrated book in the table below')}>🎚 {t('Match voice in all')}</button>
            <button onClick={refreshLibrary} disabled={libBusy} title={t('Re-read every book’s manifest')}>{libBusy ? '…' : `↻ ${t('Refresh')}`}</button>
          </div>

          <div className="ab-queue-stats">
            <div className="ab-stat"><b>{libTotals.booksStarted}</b><span>{t.n('book with audio', 'books with audio', libTotals.booksStarted)}</span></div>
            <div className="ab-stat"><b>{libTotals.booksComplete}</b><span>{t('fully narrated')}</span></div>
            <div className="ab-stat"><b>{fmtBytes(libTotals.bytes)}</b><span>{t('on this device')}</span></div>
            <div className="ab-stat"><b>{fmtEta(libTotals.durationMs / 1000)}</b><span>{t('of narration')}</span></div>
          </div>

          {(libRows.length > 0 || libQ || anySet(abF)) && (
            <div className="ab-scroll">
              <table className="ab-table ab-lib-table">
                <thead>
                  <tr>
                    {sortTh('fileName', t('Book'))}
                    {sortTh('coverage', t('Coverage'), t('Sort by share of passages narrated'))}
                    {sortTh('chunksWithAudio', t('Passages'), t('Sort by passages with audio'))}
                    {sortTh('clips', t('Clips'))}
                    {sortTh('bytes', t('Size'))}
                    {sortTh('durationMs', t('Length'), t('Sort by narration length'))}
                    {sortTh('words', t('Words'))}
                    <th>{t('Voices')}</th>
                    <th>{t('Folders')}</th>
                    {sortTh('lastAt', t('Last'), t('Sort by when audio was last added'))}
                    <th></th>
                  </tr>
                  {(moreF || anySet(abF)) && <tr className="ab-filter-row">
                    <th><TextF value={libQ} onChange={setLibQ} label={t('book name')} /></th>
                    <th><RangeF value={abF.coverage} onChange={setAb('coverage')} label={t('coverage %')} /></th>
                    <th><RangeF value={abF.chunks} onChange={setAb('chunks')} label={t('passages with audio')} /></th>
                    <th><RangeF value={abF.clips} onChange={setAb('clips')} label={t('clips')} /></th>
                    <th><RangeF value={abF.size} onChange={setAb('size')} label={t('size')} unit=" MB" /></th>
                    <th><RangeF value={abF.length} onChange={setAb('length')} label={t('length')} unit=" min" /></th>
                    <th><RangeF value={abF.words} onChange={setAb('words')} label={t('words')} unit="k" /></th>
                    <th><TextF value={abF.voices} onChange={setAb('voices')} label={t('voices')} /></th>
                    <th><TextF value={abF.folders} onChange={setAb('folders')} label={t('folders')} /></th>
                    <th><DateF value={abF.last} onChange={setAb('last')} label={t('Last audio added')} /></th>
                    <th>{(libQ || anySet(abF)) && <button onClick={() => { setLibQ(''); setAbF(NO_ABF); }} title={t('Clear every column filter')}>✕</button>}</th>
                  </tr>}
                </thead>
                <tbody>
                  {libRows.map((r) => {
                    const cpct = r.coverage == null ? null : Math.round(r.coverage * 100);
                    const inFolders = foldersForBook(folders, r.checksum);
                    const missing = folders.filter((f) => !f.books?.[r.checksum]);
                    return (
                      <tr key={r.checksum} className={r.checksum === checksum ? 'current' : ''}>
                        <td className="ab-td-name" title={r.fileName}>
                          <strong>{r.fileName}</strong>
                          {openChecksums.has(r.checksum) && <span className="ab-lib-tag" title={t('This book is open in a reading tab')}>{t('open')}</span>}
                          {cpct === 100 && <span className="ab-lib-tag done">{t('complete')}</span>}
                        </td>
                        <td className="ab-td-bar" title={r.noAudio ? t('No audio yet') : cpct == null ? t('Passage count unknown until this book is queued or opened') : `${cpct}%`}>
                          {r.noAudio ? <span className="ab-dim">{t('none')}</span> : <><div className="imp-bar ab-lib-bar"><div className="imp-fill" style={{ width: `${cpct ?? 0}%` }} /></div>{cpct == null ? '?' : `${cpct}%`}</>}
                        </td>
                        <td data-label={t('Passages')}>{r.noAudio ? '—' : `${r.chunksWithAudio} / ${cpct == null ? '?' : r.chunks}`}</td>
                        <td data-label={t('Clips')}>{r.noAudio ? '—' : r.clips}{r.mic > 0 && <span title={t.n('{n} recorded by you', '{n} recorded by you', r.mic)}> · 🎤{r.mic}</span>}</td>
                        <td data-label={t('Size')}>{r.noAudio ? '—' : fmtBytes(r.bytes)}</td>
                        <td data-label={t('Length')}>{r.noAudio ? '—' : fmtEta(r.durationMs / 1000)}</td>
                        <td data-label={t('Words')}>{r.words ? fmtNum(r.words) : '—'}</td>
                        <td data-label={t('Voices')} className="ab-td-name" title={r.voices.map((v) => `${labelVoice(v.voice)} ×${v.n}`).join('\n')}>
                          {r.voices.slice(0, 2).map((v) => labelVoice(v.voice)).join(', ')}{r.voices.length > 2 ? ` +${r.voices.length - 2}` : ''}{!r.voices.length && '—'}
                        </td>
                        <td data-label={t('Folders')} className="ab-td-name ab-td-folders" title={inFolders.map((f) => f.name).join('\n')}>
                          {inFolders.map((f) => f.name).join(', ') || (folders.length ? '' : '—')}
                          {missing.length > 0 && (
                            <select value="" aria-label={t('Add “{book}” to a download folder', { book: r.fileName })} title={t('Add this book to a download folder (or every folder at once)')}
                              onChange={(e) => { const v = e.target.value; if (v) addToFolders(r.checksum, r.fileName, v === '*' ? missing.map((f) => f.id) : [v]); }}>
                              <option value="">📁 +</option>
                              {missing.length > 1 && <option value="*">{t('All folders ({n})', { n: missing.length })}</option>}
                              {missing.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                            </select>
                          )}
                        </td>
                        <td data-label={t('Last')}>{r.lastAt ? fmtWhen(r.lastAt) : '—'}</td>
                        <td className="ab-actions">
                          <button className={r.noAudio ? 'toggle-on' : ''} disabled={!canTTS} onClick={() => enqueue(r.checksum, 'fill')} title={r.noAudio ? t('Queue the whole book for narration') : t('Queue every passage that has no audio yet')}>🎙 {r.noAudio ? t('Narrate') : t('Fill gaps')}</button>
                          <button onClick={() => openBook(r.checksum)} title={t('Open this book here: passage by passage, your own recordings, section music and export')}>📖 {t('Open')}</button>
                          <select value="" aria-label={t('More actions for “{book}”', { book: r.fileName })} title={t('More actions')}
                            onChange={(e) => { const v = e.target.value; if (v === 'read') openRecent(r.checksum); else if (v) enqueue(r.checksum, v); }}>
                            <option value="">⋯</option>
                            <option value="othervoice" disabled={!canTTS || r.noAudio}>{t('Match the selected voice')}</option>
                            <option value="all" disabled={!canTTS || r.noAudio}>{t('Generate everything again')}</option>
                            {!openChecksums.has(r.checksum) && <option value="read">{t('Open in the reader')}</option>}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {(libQ || anySet(abF)) && !libRows.length && <p className="settings-note">{t('No book matches these filters.')}</p>}
        </div>
      )}

      {/* ───────────────────────── FOLDERS ───────────────────────── */}
      {view === 'folders' && (
        <div className="ab-view">
          {!canPickDir ? (
            <p className="settings-note">
              {t('This browser can’t grant write access to folders (File System Access API). Use a Chromium browser (Chrome / Edge) to sync audiobooks into download folders — the per-book Export still works everywhere.')}
            </p>
          ) : (
            <>
              <div className="ab-queue-head">
                <button className="toggle-on" disabled={!!fsync} onClick={() => pickFolder()}>➕ {t('Add download folder…')}</button>
                <span className="settings-note" style={{ margin: 0 }}>
                  {t('Each book syncs as ready-to-play tracks + a playlist into folder/shelf/book/, where the shelf is its Trackyread status (Reading, On deck, To read, Finished, Abandoned — or Untracked). Only changed tracks are rewritten; a status change moves the book on its next sync.')}
                </span>
              </div>

              {fsync && (
                <div className="lj-inline">
                  <div className="imp-bar" style={{ flex: '1 1 160px', maxWidth: 320 }}><div className="imp-fill" style={{ width: `${fsync.total ? (fsync.done / fsync.total) * 100 : 0}%` }} /></div>
                  <span className="settings-note" style={{ margin: 0 }}>📁 {fsync.folder}: {t('“{book}” track {n}/{total} — {label}…', { book: fsync.book, n: fsync.done + 1, total: fsync.total, label: fsync.label })}</span>
                  <button onClick={() => { syncStopRef.current = true; }}>{t('Stop')}</button>
                </div>
              )}

              {!folders.length && (
                <p className="settings-note">
                  {t('No folders yet. Add your phone-sync directory, a NAS share, a cloud-drive folder — each keeps its own set of books, written as playable tracks the moment generation finishes.')}
                </p>
              )}

              {folders.map((f) => {
                const st = perm[f.id] || 'prompt';
                const assigned = Object.keys(f.books || {});
                const options = [
                  ...library.map((r) => ({ cs: r.checksum, name: r.fileName })),
                  ...otherBooks.map((b) => ({ cs: b.checksum, name: b.fileName || 'Document' })),
                ].filter((o) => !f.books?.[o.cs]);
                return (
                  <div key={f.id} className="ab-folder">
                    <div className="ab-folder-head">
                      <span className={`ab-perm p-${st}`} title={st === 'granted' ? t('Connected — this folder can be written') : st === 'missing' ? t('The saved folder handle is gone (moved, deleted, or restored from a backup) — Reconnect picks it again, keeping its books') : t('The browser needs you to re-allow access — press Reconnect')} />
                      <strong title={f.name}>📁 {f.name}</strong>
                      <label className="inline-check" title={t('After a generation job finishes, write this folder’s copy of that book without being asked')}>
                        <input type="checkbox" checked={f.autoSync !== false} onChange={(e) => commitFolders(patchFolder(folders, f.id, { autoSync: e.target.checked }))} /> {t('Auto-sync')}
                      </label>
                      <span className="grow" />
                      {st !== 'granted' && <button onClick={() => reconnectFolder(f)} title={t('Re-allow access to this folder')}>🔓 {t('Reconnect')}</button>}
                      <button disabled={!assigned.length || !!fsync} onClick={() => syncFolder(f)} title={t('Write anything missing or changed, for every book in this folder')}>⟳ {t('Sync now')}</button>
                      <button className="grab-trash" onClick={() => commitFolders(removeFolder(folders, f.id))} title={t('Forget this folder — files already written stay on disk')}>✕</button>
                    </div>
                    {assigned.length > 0 && (
                      <table className="ab-table ab-folder-table">
                        <thead>
                          <tr><th>{t('Book')}</th><th>{t('Shelf')}</th><th>{t('Tracks')}</th><th>{t('Format')}</th><th>{t('Synced')}</th><th>{anySet(fldF) && <button className="ab-clearf" onClick={() => setFldF(NO_FF)} title={t('Clear these filters (they apply to every folder)')}>✕</button>}</th></tr>
                          <tr className="ab-filter-row">
                            <th><TextF value={fldF.book} onChange={(v) => setFldF({ ...fldF, book: v })} label={t('book')} /></th>
                            <th><TextF value={fldF.shelf} onChange={(v) => setFldF({ ...fldF, shelf: v })} label={t('shelf')} /></th>
                            <th><RangeF value={fldF.tracks} onChange={(v) => setFldF({ ...fldF, tracks: v })} label={t('tracks')} /></th>
                            <th><TextF value={fldF.format} onChange={(v) => setFldF({ ...fldF, format: v })} label={t('format')} /></th>
                            <th><DateF value={fldF.synced} onChange={(v) => setFldF({ ...fldF, synced: v })} label={t('Synced')} /></th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {assigned.map((cs) => {
                            const b = f.books[cs];
                            const n = Object.keys(b.tracks || {}).length;
                            const live = shelfFor(trk.binding, trk.books, cs);
                            const ft = (k) => textMatcher(fldF[k]).test;
                            if ((ft('book') && !ft('book')(b.fileName || '')) || (ft('shelf') && !ft('shelf')(live || '')) || !inRange(b.syncedAt ? n : null, ...fldF.tracks)
                              || (ft('format') && !ft('format')(b.format || '')) || !inDates(b.syncedAt ? new Date(b.syncedAt).toISOString() : '', ...fldF.synced)) return null;
                            return (
                              <tr key={cs}>
                                <td className="ab-td-name" title={b.fileName}>📖 {b.fileName}</td>
                                <td className="ab-td-shelf" title={t('Sub-folder, from the book’s Trackyread status — a change moves it on the next sync')}>{b.syncedAt && b.shelf !== live ? `${b.shelf || '—'} → ${live}` : live}</td>
                                <td>{b.syncedAt ? n : '—'}</td>
                                <td>{b.syncedAt && b.format ? b.format.toUpperCase() : '—'}</td>
                                <td>{b.syncedAt ? fmtWhen(b.syncedAt) : t('never')}</td>
                                <td className="ab-actions">
                                  <button disabled={!!fsync} onClick={() => syncOneBook(f.id, cs)} title={t('Write anything missing or changed for this book')}>⟳ {t('Sync')}</button>
                                  <button disabled={!!fsync || !b.syncedAt} onClick={() => resyncBook(f.id, cs)} title={t('Rewrite every track of this book from scratch — for a folder that was emptied by hand')}>⟲ {t('Rewrite')}</button>
                                  <button onClick={() => openBook(cs)} title={t('Open this book’s passage-by-passage editor')}>📖</button>
                                  <button className="grab-trash" onClick={() => commitFolders(unassignBook(folders, f.id, cs))} title={t('Stop syncing this book here — its files stay on disk')}>✕</button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                    <div className="ab-fbook-add">
                      <form className="ab-fbook-pick" onSubmit={(e) => {
                        e.preventDefault();
                        const m = /\[([^\]]+)\]$/.exec(String(fAddQ[f.id] || '').trim());
                        const o = m && options.find((x) => x.cs === m[1]);
                        if (!o) return;
                        commitFolders(assignBook(foldersRef.current, f.id, o.cs, o.name));
                        setFAddQ((q) => ({ ...q, [f.id]: '' }));
                      }}>
                        <input list={`ab-fbooks-${f.id}`} value={fAddQ[f.id] || ''} onChange={(e) => setFAddQ((q) => ({ ...q, [f.id]: e.target.value }))}
                          placeholder={'➕ ' + t('Add a book to this folder — type to search…')} aria-label={t('Add a book to {folder}', { folder: f.name })} />
                        <button type="submit" disabled={!/\[[^\]]+\]$/.test(String(fAddQ[f.id] || '').trim())}>{t('Add')}</button>
                        <datalist id={`ab-fbooks-${f.id}`}>{options.map((o) => <option key={o.cs} value={`${o.name} [${o.cs}]`} />)}</datalist>
                      </form>
                      <button disabled={!options.length} onClick={() => addAllToFolder(f, options)} title={t('Add every book not already in this folder')}>➕ {t('Add all ({n})', { n: options.length })}</button>
                      {assigned.length > 1 && <button className="grab-trash" onClick={() => removeAllFromFolder(f)} title={t('Stop syncing every book here — files already written stay on disk')}>✕ {t('Remove all ({n})', { n: assigned.length })}</button>}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* ───────────────────────── ANALYTICS ───────────────────────── */}
      {view === 'stats' && (
        <div className="ab-view">
          <div className="ab-queue-stats">
            <div className="ab-stat"><b>{thr.runs}</b><span>{t.n('run recorded', 'runs recorded', thr.runs)}</span></div>
            <div className="ab-stat"><b>{thr.charsPerSec ? Math.round(thr.charsPerSec) : '—'}</b><span>{t('chars/s overall')}</span></div>
            <div className="ab-stat"><b>{fmtEta(thr.ms / 1000)}</b><span>{t('time spent generating')}</span></div>
            <div className="ab-stat"><b>{fmtNum(libTotals.chunksWithAudio)}</b><span>{t.n('passage narrated', 'passages narrated', libTotals.chunksWithAudio)}</span></div>
          </div>

          {!thr.runs ? (
            <p className="settings-note">
              {t('No generation runs recorded yet. Once a job finishes, its measured rate lands here and the queue starts giving real estimates instead of a dash.')}
            </p>
          ) : (
            <>
              <div className="field-section">{t('Throughput by voice')}</div>
              <p className="settings-note" style={{ marginTop: 0 }}>
                {t('An offline voice and a cloud voice differ by an order of magnitude, so the queue estimates with the rate for the voice you actually picked rather than a blended average.')}
              </p>
              <table className="ab-table">
                <thead>
                  <tr><th>{t('Voice')}</th><th>{t('Runs')}</th><th>{t('Chars')}</th><th>{t('Chars/s')}</th><th>{t('Generated')}</th><th>{t('Failed')}{anySet(vf) && <button className="ab-clearf" onClick={() => setVf(NO_VF)} title={t('Clear these filters')}>✕</button>}</th></tr>
                  <tr className="ab-filter-row">
                    <th><TextF value={vf.voice} onChange={(v) => setVf({ ...vf, voice: v })} label={t('voice')} /></th>
                    <th><RangeF value={vf.runs} onChange={(v) => setVf({ ...vf, runs: v })} label={t('runs')} /></th>
                    <th><RangeF value={vf.chars} onChange={(v) => setVf({ ...vf, chars: v })} label={t('characters')} unit="k" /></th>
                    <th><RangeF value={vf.rate} onChange={(v) => setVf({ ...vf, rate: v })} label={t('chars per second')} /></th>
                    <th><RangeF value={vf.ok} onChange={(v) => setVf({ ...vf, ok: v })} label={t('generated')} /></th>
                    <th><RangeF value={vf.failed} onChange={(v) => setVf({ ...vf, failed: v })} label={t('failed')} /></th>
                  </tr>
                </thead>
                <tbody>
                  {byVoice.filter((v) => { const vt = textMatcher(vf.voice).test; return (!vt || vt(labelVoice(v.voice))) && inRange(v.runs, ...vf.runs) && inRange(v.chars, ...vf.chars, 1000) && inRange(v.charsPerSec, ...vf.rate) && inRange(v.ok, ...vf.ok) && inRange(v.failed, ...vf.failed); }).map((v) => {
                    const share = byVoice[0].charsPerSec ? (v.charsPerSec / Math.max(...byVoice.map((x) => x.charsPerSec))) * 100 : 0;
                    return (
                      <tr key={v.voice}>
                        <td className="ab-td-name">{labelVoice(v.voice)}</td>
                        <td>{v.runs}</td>
                        <td>{fmtNum(v.chars)}</td>
                        <td>
                          <span className="ab-rate">{Math.round(v.charsPerSec)}</span>
                          <span className="ab-rate-bar"><span style={{ width: `${share}%` }} /></span>
                        </td>
                        <td>{v.ok}</td>
                        <td className={v.failed ? 'ab-job-fail' : ''}>{v.failed}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="field-section">{t('Recent runs')}</div>
              <table className="ab-table">
                <thead>
                  <tr><th>{t('When')}</th><th>{t('Book')}</th><th>{t('Pass')}</th><th>{t('Voice')}</th><th>{t('Passages')}</th><th>{t('Rate')}</th><th>{anySet(rf) && <button className="ab-clearf" onClick={() => setRf(NO_RF)} title={t('Clear these filters')}>✕</button>}</th></tr>
                  <tr className="ab-filter-row">
                    <th><DateF value={rf.when} onChange={(v) => setRf({ ...rf, when: v })} label={t('Run date')} /></th>
                    <th><TextF value={rf.book} onChange={(v) => setRf({ ...rf, book: v })} label={t('book')} /></th>
                    <th><TextF value={rf.pass} onChange={(v) => setRf({ ...rf, pass: v })} label={t('pass')} /></th>
                    <th><TextF value={rf.voice} onChange={(v) => setRf({ ...rf, voice: v })} label={t('voice')} /></th>
                    <th><RangeF value={rf.chunks} onChange={(v) => setRf({ ...rf, chunks: v })} label={t('passages generated')} /></th>
                    <th><RangeF value={rf.rate} onChange={(v) => setRf({ ...rf, rate: v })} label={t('chars per second')} /></th>
                    <th>
                      <select value={rf.status} onChange={(e) => setRf({ ...rf, status: e.target.value })} aria-label={t('Filter by outcome')}>
                        <option value="all">{t('all')}</option><option value="done">✓</option><option value="stopped">■</option><option value="other">⚠</option>
                      </select>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {/* Unfiltered: the latest 20. Filtered: searches every logged run (up to 200 shown). */}
                  {[...runs].reverse().filter((r) => {
                    const tm = (k) => textMatcher(rf[k]).test;
                    const st = r.status === 'done' || r.status === 'stopped' ? r.status : 'other';
                    return inDates(r.at ? new Date(r.at).toISOString() : '', ...rf.when) && (!tm('book') || tm('book')(r.fileName || ''))
                      && (!tm('pass') || tm('pass')(r.lines ? t('1 passage') : (JOB_KIND_LABEL[r.kind] || r.kind || ''))) && (!tm('voice') || tm('voice')(labelVoice(r.voiceId)))
                      && inRange(r.ok, ...rf.chunks) && inRange(r.ms > 0 ? (r.charsDone / r.ms) * 1000 : null, ...rf.rate) && (rf.status === 'all' || st === rf.status);
                  }).slice(0, anySet(rf) ? 200 : 20).map((r, i) => (
                    <tr key={i}>
                      <td>{fmtWhen(r.at)}</td>
                      <td className="ab-td-name" title={r.fileName}>{r.fileName}</td>
                      <td>{r.lines ? t('1 passage') : (JOB_KIND_LABEL[r.kind] || r.kind)}</td>
                      <td className="ab-td-name">{labelVoice(r.voiceId)}</td>
                      <td>{r.ok}/{r.total}{r.failed ? <> · <span className="ab-job-fail">{r.failed}✗</span></> : null}</td>
                      <td>{r.ms > 0 ? `${Math.round((r.charsDone / r.ms) * 1000)}/s` : '—'}</td>
                      <td>{r.status === 'done' ? '✓' : r.status === 'stopped' ? '■' : '⚠'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <div className="field-section">{t('Storage')}</div>
          <p className="settings-note" style={{ marginTop: 0 }}>
            {t.n('{size} across {count} clip in {books}, in this browser’s storage.', '{size} across {count} clips in {books}, in this browser’s storage.', libTotals.clips,
              { size: fmtBytes(libTotals.bytes), count: fmtNum(libTotals.clips), books: t.n('{n} book', '{n} books', libTotals.booksStarted) })}{' '}
            {t('There is no file path to open — open a book from 📚 Library and use its “Record & export” group to save real audio files.')}
          </p>
        </div>
      )}

      {/* ─────────── BOOK EDITOR — a drill-down from the Library, not a fixed tab ─────────── */}
      {view === 'book' && !sel && (
        <p className="settings-note">{t('No book open here. Pick one in 📚 Library — any book, whether or not it is open in a reading tab.')}</p>
      )}
      {view === 'book' && sel && (
      <>
      <div className="ab-crumb">
        <button onClick={() => setView('library')} title={t('Back to the library list (this book stays open here)')}>‹ {t('Library')}</button>
        <strong title={sel.fileName}>{sel.fileName}</strong>
        <span className="grow" />
        <button className={selfMode ? 'toggle-on' : ''} aria-pressed={selfMode} onClick={() => updateGlobal({ abSelfNarrate: !selfMode })}
          title={t('Narrating it yourself? Hide the voice-generation controls and lead with recording')}>🎤 {t('I narrate myself')}</button>
        <button onClick={closeBook} title={t('Close this book’s editor')}>✕ {t('Close book')}</button>
      </div>
      {/* Every action lives in ONE sticky toolbar, so the controls stay reachable however far down
          a 141-section book you have scrolled — previously Delete sat at the very bottom and
          Generate at the very top. Groups are native <details>, so each collapses independently and
          the browser remembers nothing we have to manage. */}
      <div className="ab-toolbar">
      {/* coverage + voice */}
      {(() => {
        const m = mixOf(chunks);
        return (
          <div className="ab-coverage">
            {totalCovered >= chunks.length && chunks.length
              ? <span className="ab-cov-done">✓ {t.n('Fully narrated — {n} passage', 'Fully narrated — {n} passages', chunks.length)}</span>
              : <span>{t.n('{covered} / {n} passage has audio ({pct}%)', '{covered} / {n} passages have audio ({pct}%)', chunks.length, { covered: totalCovered, pct })}</span>}
            {mixBar(m, 'ab-cov-bar')}
            <div className="ab-mix-legend">
              <span><i className="ab-mix-human" /> 🎤 {t('{n} by you', { n: m.human })}</span>
              <span><i className="ab-mix-bot" /> 🤖 {t('{n} generated', { n: m.bot })}</span>
              <span><i /> {t('{n} missing', { n: m.none })}</span>
              {m.human > 0 && (
                <span className="ab-mix-avg" title={t('Averages over your recordings')}>
                  · {t('your takes:')} {m.avg.score != null ? `★${m.avg.score}` : '—'}
                  {m.avg.accuracy != null && ` · 🎯 ${t('{pct}% accurate', { pct: m.avg.accuracy })}`}
                  {m.avg.completeness != null && ` · ✓ ${t('{pct}% complete', { pct: m.avg.completeness })}`}
                  {m.avg.voice != null && ` · 🗣 ${m.avg.voice}`}
                </span>
              )}
            </div>
          </div>
        );
      })()}

      {remoteHasMore && (
        <div className="ab-remote">
          🔊 {remote.device
            ? t.n('A more complete audiobook — {n} passage — exists on {device}.', 'A more complete audiobook — {n} passages — exists on {device}.', remote.chunks, { device: remote.device })
            : t.n('A more complete audiobook — {n} passage — exists on another device.', 'A more complete audiobook — {n} passages — exists on another device.', remote.chunks)}{' '}
          {t('Export it there and Import here to skip regenerating.')}
        </div>
      )}

      {!selfMode && <details className="ab-group" open={totalCovered < chunks.length || undefined}>
        <summary>🎙 {t('Generate narration')}</summary>
      {canTTS ? (
        <div className="ab-genbar">
          {voicePicker()}
          {gen ? (
            <>
              <div className="imp-bar" style={{ flex: '1 1 160px', maxWidth: 280 }}><div className="imp-fill" style={{ width: `${gen.charsTotal ? (gen.charsDone / gen.charsTotal) * 100 : 0}%` }} /></div>
              <span className="settings-note" style={{ margin: 0 }}>{t('Generating {done}/{total}…', { done: gen.done, total: gen.total })}</span>
              <button onClick={skipCurrent}>{t('Stop')}</button>
              {genLive()}
            </>
          ) : (
            <>
              <button className="toggle-on" onClick={() => askGenerate('fill')} title={t('Queue every passage that has no audio yet')}>🎙 {t('Generate gaps')}</button>
              <button onClick={() => askGenerate('all')} title={t('Queue a fresh render for every non-recorded passage')}>↻ {t('Regenerate all')}</button>
              <button onClick={() => askGenerate('othervoice')} title={t('Queue only passages whose current audio uses a different voice')}>🎚 {t('Match this voice')}</button>
            </>
          )}
        </div>
      ) : <p className="settings-note">{t('Offline Piper voice isn’t available in this browser. Add an ElevenLabs key in Audio Settings to generate in the cloud instead.')}</p>}
      </details>}

      <details className="ab-group" key={selfMode ? 'self' : 'gen'} open={selfMode || undefined}>
        <summary>📖 {t('Record & export')}</summary>
      <div className="ab-genbar">
        <button className="toggle-on" onClick={() => setReadThru(true)} title={t('Narrate it yourself in one sitting: read passage after passage, pause to advance — each take is trimmed, cleaned and filed automatically')}>📖 {t('Read it aloud yourself…')}</button>
        <button className="toggle-on" onClick={() => setShowExport(true)} disabled={!totalCovered} title={t('Save the generated narration as standalone audio tracks (WAV/MP3 + playlist) to play on your phone')}>🎧 {t('Export as audiobook…')}</button>
        <button onClick={doExport} disabled={busy || !size.clips} title={t('Save this book’s clips as a Tachyread transfer file for another device')}>⬆ {t('Transfer file…')}</button>
        <button onClick={doImport} disabled={busy} title={t('Load an exported Tachyread audiobook transfer file')}>⬇ {t('Import…')}</button>
      </div>
      </details>

      {/* Collapse / expand controls — handy for long books; "completed" = fully-generated sections. */}
      <details className="ab-group">
        <summary>🗂 {t('Sections')}</summary>
      {sections.length > 1 && (() => {
        const doneIds = sections.filter((s) => s.chunks.length && covered(s.chunks) >= s.chunks.length).map((s) => s.id);
        return (
          <div className="ab-sec-tools">
            <span className="settings-note" style={{ margin: 0 }}>{t.n('{n} section', '{n} sections', sections.length)}</span>
            <span className="grab-sep" />
            <button onClick={() => setCollapsed(new Set())} disabled={collapsed.size === 0} title={t('Expand every section')}>▾ {t('Expand all')}</button>
            <button onClick={() => setCollapsed(new Set(sections.map((s) => s.id)))} disabled={collapsed.size >= sections.length} title={t('Collapse every section')}>▸ {t('Collapse all')}</button>
            <button onClick={() => setCollapsed(new Set(doneIds))} disabled={!doneIds.length} title={t('Collapse only the fully-generated sections, leaving the ones that still need audio open')}>✓ {t('Collapse completed')}{doneIds.length ? ` (${doneIds.length})` : ''}</button>
          </div>
        );
      })()}
      </details>

      <details className="ab-group ab-group-danger">
        <summary>💾 {t('Storage & delete')}</summary>
        <p className="settings-note" style={{ margin: 0 }}>
          {t.n('{n} clip across {passages} · {size} in this browser’s storage (IndexedDB — there’s no file path to open; use Export above to save a real file).',
            '{n} clips across {passages} · {size} in this browser’s storage (IndexedDB — there’s no file path to open; use Export above to save a real file).',
            size.clips, { passages: t.n('{n} passage', '{n} passages', size.chunks), size: fmtBytes(size.bytes) })}
        </p>
        <div className="data-row" style={{ marginTop: 6 }}>
          {!wipeArm
            ? <button className="grab-trash" disabled={!size.clips} onClick={() => setWipeArm(true)}>🗑 {t('Delete all audio for this book…')}</button>
            : <>
                <button className="grab-trash" onClick={doWipe}>⚠ {t.n('Confirm — delete {n} clip ({size})', 'Confirm — delete {n} clips ({size})', size.clips, { size: fmtBytes(size.bytes) })}</button>
                <button onClick={() => setWipeArm(false)}>{t('Cancel')}</button>
              </>}
        </div>
      </details>
      </div>

      {/* ToC-grouped chunk list */}
      {(() => { const n = chunks.filter((c) => clipsFor(c.startLine)[0]?.source !== 'mic').length; return (
        <label className="inline-check ab-mine" title={t('Hide the passages already recorded in your own voice — what is left is what Follow my voice did not keep, or you have not read aloud yet')}>
          <input type="checkbox" checked={notMine} onChange={(e) => setNotMine(e.target.checked)} /> {t('Only passages not in my voice yet ({n})', { n })}
        </label>
      ); })()}
      <div className="ab-sections">
        {sections.map((sec) => {
          if (notMine && sec.chunks.every((c) => clipsFor(c.startLine)[0]?.source === 'mic')) return null;
          const cov = covered(sec.chunks), tot = sec.chunks.length, spct = tot ? Math.round((cov / tot) * 100) : 0;
          const open = !collapsed.has(sec.id);
          return (
            <div key={sec.id} className="ab-section">
              <div className="ab-sec-head" onClick={() => toggleSec(sec.id)}>
                <span className="ab-sec-caret">{open ? '▾' : '▸'}</span>
                <span className="ab-sec-title">{sec.title}</span>
                <span className={`ab-sec-cov${cov >= tot ? ' full' : ''}`}>{cov}/{tot} · {spct}%</span>
                {(() => { const m = mixOf(sec.chunks); return <>
                  {mixBar(m, 'ab-sec-bar')}
                  {m.avg.score != null && <span className="ab-sec-q" title={t('Average over your recordings in this section')}>★{m.avg.score}{m.avg.accuracy != null ? ` 🎯${m.avg.accuracy}` : ''}{m.avg.completeness != null ? ` ✓${m.avg.completeness}` : ''}</span>}
                </>; })()}
              </div>
              {open && (() => {
                const firstLine = sec.chunks[0].startLine;
                const ex = secExtras(firstLine);
                const canTts = piperSupported() || elVoices.length > 0;
                const slot = (role) => {
                  const isTitle = role === 'title';
                  const c = ex[role];
                  const pk = `sec:${firstLine}:${role}`;
                  const busyTitle = isTitle && secBusy === `${firstLine}:title`;
                  return (
                    <div className="ab-slot" key={role}>
                      <span className="ab-slot-label">{role === 'intro' ? `🎵 ${t('Intro')}` : isTitle ? `🔊 ${t('Title')}` : `🎵 ${t('Outro')}`}</span>
                      {c ? (
                        <>
                          <button className={playingKey === pk ? 'toggle-on' : ''} onClick={() => playSec(firstLine, role, c.id)} title={playingKey === pk ? t('Stop') : t('Play')}>{playingKey === pk ? '■' : '▶'}</button>
                          <span className="ab-slot-meta">{fmtDur(c.durationMs)}{c.source === 'tts' ? ' · 🤖' : c.source === 'mic' ? ' · 🎤' : ' · 🎵'}</span>
                          {isTitle && canTts && <button disabled={busyTitle} onClick={() => genTitle(sec)} title={t('Re-narrate the title with the current voice')}>{busyTitle ? '…' : '↻'}</button>}
                          <button className="grab-trash" onClick={() => delSec(firstLine, role)} title={t('Remove')}>🗑</button>
                        </>
                      ) : (
                        <>
                          {isTitle && canTts && <button disabled={busyTitle} onClick={() => genTitle(sec)} title={t('Narrate the section title with the current voice')}>{busyTitle ? '…' : t('Generate')}</button>}
                          <button onClick={() => openSecWiz(sec, role)} title={isTitle ? t('Record or import a spoken title') : t('Import a music file')}>{isTitle ? t('Record / import…') : t('Add music…')}</button>
                        </>
                      )}
                    </div>
                  );
                };
                return (
                  <>
                    <div className="ab-secaudio" title={t('Audio played at the section boundaries (in the exported audiobook): intro music, a spoken title, then the narration, then outro music.')}>
                      {slot('intro')}{slot('title')}{slot('outro')}
                    </div>
                    <table className="history-table ab-table">
                      <tbody>
                        {sec.chunks.filter((c) => !notMine || clipsFor(c.startLine)[0]?.source !== 'mic').map((chunk) => {
                      const li = chunk.startLine;
                      const cl = clipsFor(li);
                      const top = cl[0];
                      const lineLabel = chunk.endLine > chunk.startLine ? `${chunk.startLine + 1}–${chunk.endLine + 1}` : `${chunk.startLine + 1}`;
                      const isPlaying = playingKey === `${li}`;
                      return (
                        <tr key={li}>
                          <td className="ab-lines">{lineLabel}{readMark(chunk) && <span className="ab-readmark" title={t('You’ve read this passage as text ({pct}%) — it should be familiar', { pct: Math.round(readShareOf(chunk) * 100) })}> 📖</span>}</td>
                          <td className="ab-preview" title={t('Click to read the full passage text')} onClick={() => setFullText(chunk)}>{chunk.text.slice(0, 80)}{chunk.text.length > 80 ? '…' : ''}</td>
                          <td className="ab-voice">{top ? (top.source === 'mic' ? `🎤 ${t('you')}` : (top.voiceId?.startsWith('el:') ? <span title={labelVoice(top.voiceId)}>{labelVoice(top.voiceId)}</span> : <span title={voiceLabel(top.voiceId)}>🤖 {voiceLabel(top.voiceId).split(' · ')[0]}</span>)) : ''}{cl.length > 1 ? <span className="ab-clipcount"> ·{cl.length}</span> : ''}</td>
                          <td className="ab-dur">{top ? fmtDur(top.durationMs) : ''}</td>
                          <td className="ab-scores">{scoreCell(top)}</td>
                          <td className="ab-actions">
                            {top && <button className={isPlaying ? 'toggle-on' : ''} onClick={() => playClip(li)} title={isPlaying ? t('Stop') : t('Play')}>{isPlaying ? '■' : '▶'}</button>}{' '}
                            {!selfMode && (piperSupported() || elVoices.length > 0) && <button onClick={() => setConfirmJob({ kind: 'one', targets: [chunk], sections: [sec.title], words: (chunk.text || '').split(/\s+/).filter(Boolean).length })} title={t('Generate this passage')}>{t('Gen')}</button>}{' '}
                            <button className={selfMode ? 'toggle-on' : ''} onClick={() => setRecWiz(chunk)} title={t('Record with your mic or import an audio file for this passage')}>🎙 {t('Rec…')}</button>{' '}
                            {cl.length > 0 && <button onClick={() => setClipMgr(chunk)} title={t('Manage the clips for this passage')}>{t('Clips ({n})', { n: cl.length })}</button>}
                          </td>
                        </tr>
                      );
                        })}
                      </tbody>
                    </table>
                  </>
                );
              })()}
            </div>
          );
        })}
      </div>

      {/* stored narration-quality feedback: every recorded clip that carries metrics */}
      {(() => {
        const qs = Object.values(manifest.lines || {}).flatMap((e) => entryClips(e)).map((c) => c.quality).filter(Boolean);
        if (!qs.length) return null;
        const avg = Math.round(qs.reduce((a, q) => a + (q.score || 0), 0) / qs.length);
        const cons = sessionConsistency(qs);
        return (
          <p className="settings-note" style={{ margin: '2px 0 0' }}>
            🎙 {t.n('Narration quality: ★ {avg} average across {n} recorded take', 'Narration quality: ★ {avg} average across {n} recorded takes', qs.length, { avg })}
            {cons && <> · {t('pace & level {level}', { level: t(cons.label).toLowerCase() })}</>} — {t('per-take details in each passage’s clip list.')}
            {(() => {
              const v = averageVoice(qs.map((q) => q.voice));
              return v && (
                <span className="ab-voice-sum" title={t.n('SpeechImprover-style voice scores (0–100), averaged over {n} take. Estimates from the audio, not clinical measurements.', 'SpeechImprover-style voice scores (0–100), averaged over {n} takes. Estimates from the audio, not clinical measurements.', v.takes)}>
                  <br />🗣 {t('Voice {score}:', { score: v.overall })} {voiceLine(v)}
                  {v.weakest && <> · {t('work on {skill}:', { skill: VOICE_ATTRS[v.weakest][0].toLowerCase() })} {VOICE_ATTRS[v.weakest][3]}</>}
                </span>
              );
            })()}
          </p>
        );
      })()}
      </>
      )}

      {/* Generate confirmation */}
      {confirmJob && (
        <Dialog title={t('Confirm generation')} onClose={() => setConfirmJob(null)} width={460}
          buttons={<>
            <button className="toggle-on" onClick={() => {
              const j = confirmJob; setConfirmJob(null);
              enqueue(checksum, j.kind, { lines: j.kind === 'one' ? j.targets.map((c) => c.startLine) : null });
            }}>{t.n('Queue {n} passage', 'Queue {n} passages', confirmJob.targets.length)}</button>
            <button onClick={() => setConfirmJob(null)}>{t('Cancel')}</button>
          </>}>
          <p>{confirmJob.kind === 'othervoice'
            ? t.n('Generate {n} passage (~{words} words) with {voice} (replacing other-voice renders).', 'Generate {n} passages (~{words} words) with {voice} (replacing other-voice renders).', confirmJob.targets.length, { words: fmtNum(confirmJob.words), voice: labelVoice(voiceId) })
            : t.n('Generate {n} passage (~{words} words) with {voice}.', 'Generate {n} passages (~{words} words) with {voice}.', confirmJob.targets.length, { words: fmtNum(confirmJob.words), voice: labelVoice(voiceId) })}</p>
          {confirmJob.sections?.length ? (
            <p className="settings-note" style={{ marginTop: 0 }}>{t('Sections: {list}', { list: confirmJob.sections.slice(0, 8).join(' · ') + (confirmJob.sections.length > 8 ? ' ' + t('+{n} more', { n: confirmJob.sections.length - 8 }) : '') })}</p>
          ) : null}
          {voiceId.startsWith('el:')
            ? <p className="settings-note" style={{ color: 'var(--ox-bright, #b0413e)' }}>☁ {t('Sends ~{words} words to ElevenLabs — spends your API quota. Existing clips are kept; recordings are never touched.', { words: fmtNum(confirmJob.words) })}</p>
            : <p className="settings-note">{t('Runs on-device — budget a few seconds per passage. Existing clips are kept (a new one is added); recordings are never touched.')}</p>}
        </Dialog>
      )}

      {/* Full-text preview */}
      {fullText && (
        (() => {
          const fi = chunks.findIndex((c) => c.startLine === fullText.startLine);
          return (
            <Dialog title={t('Passage {lines}', { lines: `${fullText.startLine + 1}${fullText.endLine > fullText.startLine ? `–${fullText.endLine + 1}` : ''}` })} onClose={() => setFullText(null)} width={560}
              buttons={<>
                <button disabled={fi <= 0} onClick={() => setFullText(chunks[fi - 1])}>◀ {t('Previous passage')}</button>
                <button disabled={fi < 0 || fi >= chunks.length - 1} onClick={() => setFullText(chunks[fi + 1])}>{t('Next passage')} ▶</button>
                <button onClick={() => { setRecWiz(fullText); setFullText(null); }}>🎙 {t('Record this…')}</button>
                <button onClick={() => setFullText(null)}>{t('Close')}</button>
              </>}>
              <ContextPicker n={ctxN} onChange={setCtxN} />
              <ChunkContext chunks={chunks} chunk={fullText} n={ctxN} className="ab-ctx" currentClass="rcw-text" />
            </Dialog>
          );
        })()
      )}

      {/* Per-chunk clip manager */}
      {clipMgr && (() => {
        const li = clipMgr.startLine;
        const cl = clipsFor(li);
        const move = async (id, dir) => {
          const ids = cl.map((c) => c.id); const i = ids.indexOf(id); const j = i + dir;
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          await reorderAudioClips(checksum, li, ids); await refresh();
        };
        // Straight to the front of its own kind: recordings outrank renders, so a render can only
        // become the top RENDER, never jump above a recording.
        const toFront = async (id) => {
          const ids = cl.map((c) => c.id); const i = ids.indexOf(id);
          let j = i;
          while (j > 0 && cl[j - 1].source === cl[i].source) j--;
          if (j === i) return;
          ids.splice(i, 1); ids.splice(j, 0, id);
          await reorderAudioClips(checksum, li, ids); await refresh();
        };
        const firstOfKind = (i) => i === 0 || cl[i - 1].source !== cl[i].source;
        return (
          <Dialog title={t('Clips — passage {n}', { n: li + 1 })} onClose={() => setClipMgr(null)} width={680} buttons={<button onClick={() => setClipMgr(null)}>{t('Close')}</button>}>
            <p className="settings-note" style={{ marginTop: 0 }}>{t('The top clip plays. Recordings (🎤) always outrank Piper renders. Reorder or delete stale clips.')}</p>
            {cl.length > 0 && (
              <table className="ab-table ab-clip-table">
                <thead>
                  <tr><th>#</th><th>{t('Source')}</th><th>{t('Wave')}</th><th>{t('Length')}</th><th>{t('Size')}</th><th>{t('Added')}</th><th title={t('Narration-quality score for recorded takes')}>{t('Quality')}</th><th>{anySet(cf) && <button className="ab-clearf" onClick={() => setCf(NO_CF)} title={t('Clear these filters')}>✕</button>}</th></tr>
                  <tr className="ab-filter-row">
                    <th /><th><TextF value={cf.source} onChange={(v) => setCf({ ...cf, source: v })} label={t('source / voice')} /></th><th />
                    <th><RangeF value={cf.length} onChange={(v) => setCf({ ...cf, length: v })} label={t('length')} unit=" s" /></th>
                    <th><RangeF value={cf.size} onChange={(v) => setCf({ ...cf, size: v })} label={t('size')} unit=" KB" /></th>
                    <th><DateF value={cf.added} onChange={(v) => setCf({ ...cf, added: v })} label={t('Added')} /></th>
                    <th><RangeF value={cf.quality} onChange={(v) => setCf({ ...cf, quality: v })} label={t('quality score')} /></th><th />
                  </tr>
                </thead>
                <tbody>
                  {cl.map((c, i) => {
                    const srcLabel = c.source === 'mic' ? `🎤 ${t('recording')}` : (c.voiceId?.startsWith('el:') ? labelVoice(c.voiceId) : `🤖 ${voiceLabel(c.voiceId)}`);
                    const st = textMatcher(cf.source).test;
                    if ((st && !st(srcLabel)) || !inRange(c.durationMs / 1000, ...cf.length) || !inRange(c.sizeBytes / 1024, ...cf.size)
                      || !inDates(c.createdAt ? new Date(c.createdAt).toISOString() : '', ...cf.added) || !inRange(c.quality?.score, ...cf.quality)) return null;
                    return (
                    <tr key={c.id} className={i === 0 ? 'ab-top' : ''}>
                      <td className="clip-pri">{i === 0 ? '★' : i + 1}</td>
                      <td className="ab-td-name">{srcLabel}</td>
                      <td><ClipWave checksum={checksum} line={li} clipId={c.id} /></td>
                      <td>{fmtDur(c.durationMs)}</td>
                      <td>{fmtBytes(c.sizeBytes)}</td>
                      <td>{fmtWhen(c.createdAt)}</td>
                      <td>
                        {c.quality ? (
                          <span
                            className={`rtw-score s${c.quality.score >= 85 ? 'good' : c.quality.score >= 65 ? 'ok' : 'bad'}`}
                            title={[
                              c.quality.wpm != null ? t('{n} wpm', { n: c.quality.wpm }) : '',
                              t('{n} dB RMS', { n: c.quality.rmsDb }),
                              t('peak {n} dB', { n: c.quality.peakDb }),
                              t('volume CV {n}', { n: c.quality.volumeCv }),
                              c.quality.clippingPct ? t('clipping {n}%', { n: c.quality.clippingPct }) : '',
                            ].filter(Boolean).join(' · ')}
                          >★ {c.quality.score}</span>
                        ) : '—'}
                        {c.quality?.accuracy != null && <span className="ab-voice-badge" title={t('Accuracy (words said that were the text) · completeness (text words said)')}> 🎯{c.quality.accuracy} ✓{c.quality.completeness}</span>}
                        {c.quality?.voice && <span className="ab-voice-badge" title={t('Voice: {details}', { details: voiceLine(c.quality.voice) })}> 🗣 {c.quality.voice.overall}</span>}
                      </td>
                      <td className="ab-actions">
                        <button className={playingKey === `${li}:${c.id}` ? 'toggle-on' : ''} onClick={() => playClip(li, c.id)} title={playingKey === `${li}:${c.id}` ? t('Stop') : t('Play')}>{playingKey === `${li}:${c.id}` ? '■' : '▶'}</button>
                        <button disabled={firstOfKind(i)} onClick={() => toFront(c.id)} title={t('Make this the top clip of its kind')}>⤒</button>
                        <button disabled={i === 0 || c.source !== cl[i - 1]?.source} onClick={() => move(c.id, -1)} title={t('Higher priority')}>↑</button>
                        <button disabled={i === cl.length - 1 || c.source !== cl[i + 1]?.source} onClick={() => move(c.id, 1)} title={t('Lower priority')}>↓</button>
                        <button className="grab-trash" onClick={async () => { if (playingKey === `${li}:${c.id}`) stopPlay(); await deleteAudioClipById(checksum, li, c.id); await refresh(); if (clipsFor(li).length === 0) setClipMgr(null); }} title={t('Delete this clip')}>🗑</button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {cl.length === 0 && <p className="settings-note">{t('No clips.')}</p>}
            <div className="data-row" style={{ marginTop: 8 }}>
              <button className="toggle-on" onClick={() => setRecWiz(clipMgr)}>🎙 {t('Record / import a clip…')}</button>
              {cl.length > 0 && <button className="grab-trash" onClick={async () => { stopPlay(); await deleteAudioChunk(checksum, li); await refresh(); setClipMgr(null); }}>{t('Delete all clips for this passage')}</button>}
            </div>
          </Dialog>
        );
      })()}

      {showExport && (
        <AudiobookExportWizard
          checksum={checksum}
          fileName={sel.fileName}
          sections={sections}
          manifest={manifest}
          onClose={() => setShowExport(false)}
        />
      )}

      {readThru && (
        <ReadThroughWizard
          checksum={checksum}
          docName={sel.fileName}
          chunks={chunks}
          isCovered={(c) => clipsFor(c.startLine).length > 0}
          onClose={() => setReadThru(false)}
          onTake={({ chunk, wpm }) => credit(chunk, wpm)}
          readMark={readMark}
          onDone={({ saved, skipped }) => { setMsg('📖 ' + (skipped ? t.n('Read-through: {n} passage recorded, {skipped} skipped.', 'Read-through: {n} passages recorded, {skipped} skipped.', saved, { skipped }) : t.n('Read-through: {n} passage recorded.', 'Read-through: {n} passages recorded.', saved))); refresh(); }}
        />
      )}

      {recWiz && (
        <RecordClipWizard
          checksum={checksum}
          chunk={recWiz}
          chunks={chunks}
          onClose={() => setRecWiz(null)}
          onSaved={({ recorded } = {}) => { if (recorded) credit(recWiz); setRecWiz(null); setMsg('🎤 ' + (recorded ? t('Clip saved — counted as read.') : t('Clip saved.'))); refresh(); }}
        />
      )}

      {secWiz && (
        <RecordClipWizard
          checksum={checksum}
          dlgTitle={secWiz.dlgTitle}
          previewText={secWiz.previewText}
          commit={async (blob, durationMs) => {
            await setSectionExtra(checksum, secWiz.firstLine, secWiz.role, blob, {
              source: secWiz.role === 'title' ? 'mic' : 'music',
              durationMs,
              titleText: secWiz.role === 'title' ? secWiz.previewText : undefined,
            });
          }}
          onClose={() => setSecWiz(null)}
          onSaved={() => { setSecWiz(null); setMsg(t('Section audio saved.')); refresh(); }}
        />
      )}
    </Dialog>
  );
}
