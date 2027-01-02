import { createContext, useContext, useEffect, useReducer, useRef, useCallback } from 'react';
import { defaultFileSettings, defaultGlobalSettings, isSyncedGlobalKey, tabDefaultsFrom } from './settings.js';
import { loadGlobal, saveGlobal, loadFile, saveFile, loadReadState, saveReadState, saveDocPayload, loadDocPayload, loadSession, saveSession } from './storage.js';
import { rescueTypingRuns } from '../features/typingRescue.js';
import { parseFile, parseClipboardText } from '../document/parsers.js';
import { readerDocFromText, attachChecksum, releaseDoc } from '../document/readerDocument.js';
import { createReadingTracker } from '../engine/readingTracker.js';
import { groupForChecksum, bestGroupPercent } from '../features/bookGroups.js';
import { isCompactScreen } from './device.js';
import { t } from '../i18n.js';

const AppCtx = createContext(null);

// "Opened <file> (<n> words)", plus where a book group caught it up to (whole sentences, not glued).
function openedStatus(doc, caughtUp) {
  const count = doc.words.length;
  return caughtUp
    ? t.n('Opened {file} ({count} word) — caught up to {pct}% from “{group}”', 'Opened {file} ({count} words) — caught up to {pct}% from “{group}”', count, { count, file: doc.fileName, pct: caughtUp.pct, group: caughtUp.name })
    : t.n('Opened {file} ({count} word)', 'Opened {file} ({count} words)', count, { count, file: doc.fileName });
}

// A `skipIf` callback returns a reason CODE: 'finished', or anything else truthy = already tracked.
function skippedOneStatus(file, why) {
  return why === 'finished'
    ? t('“{file}” is already finished — not opened.', { file })
    : t('“{file}” is already in Trackyread — not opened.', { file });
}
function skippedManyStatus(count, why) {
  return why === 'finished'
    ? t.n('Skipped {n} finished document.', 'Skipped {n} finished documents.', count)
    : t.n('Skipped {n} document already in Trackyread.', 'Skipped {n} documents already in Trackyread.', count);
}

let nextTabId = 1;

function makeTab(doc, settings, tracker) {
  return {
    id: nextTabId++,
    doc,
    settings: { ...settings, totalWords: doc.words.length, contentChecksum: doc.contentChecksum },
    tracker,
    sessionStartTs: Date.now(),
    sessionLinesRead: new Set(),
    sessionNavLinesRead: new Set(),
    readLinesAllTime: new Set(),
    // dialog state etc.
    findQuery: '',
    findResults: [],
    findIndex: -1,
  };
}

// A not-yet-loaded restored tab: it knows its name + checksum + stored progress (for the tab strip)
// but hasn't built the heavy parsed document or reading tracker. hydrateTab() fills those in the
// first time it's opened. Used on compact screens to keep several restored books off the heap.
function makeLazyTab({ checksum, fileName, wordIndex = 0, totalWords = 0 }) {
  return {
    id: nextTabId++,
    lazy: true,
    checksum,
    fileName,
    doc: null,
    tracker: null,
    // Enough of a settings shell that the tab strip can show a name + progress without loading.
    settings: { wordIndex, totalWords, contentChecksum: checksum },
  };
}

// On phones / portrait tablets the panes stack, so opening with several is a long scroll. Start
// compact screens with just the reader + lines; the rest are one tap away in the menu bar. Evaluated
// at load (these view toggles aren't persisted), so a reload picks the right default after a resize.
const compactStart = isCompactScreen(); // touch + short-side aware, so a phone booting in landscape still counts

const init = {
  global: defaultGlobalSettings(),
  globalHydrated: false, // true once stored global settings have loaded (guards boot-once prompts)
  tabs: [],
  activeTabId: null,
  appStatus: t('Ready.'),
  // Dialogs come in two flavours. MODAL_KINDS (legal gate, confirmations, transient step-wizards)
  // stay as one blocking centered overlay in `modal`. Everything else opens as a dockable TAB in
  // `panels` — many can be open at once, shown leftmost in the tab bar, one focused (`activePanelId`)
  // as a non-blocking docked panel; null means all minimized (just reading).
  modal: null,        // { kind, ...props } — blocking overlay, one at a time
  panels: [],         // [{ id, kind, ...props }] — dialog tabs
  activePanelId: null,
  panelSeq: 0,        // monotonic id source for panels
  // Boot layout: Lines is the reader people live in, so it leads. Desktop adds the ToC; the Fast
  // Reader (RSVP) is opt-in from the View menu. Compact screens stay minimal — Lines only.
  showRsvp: false,
  showLines: true,
  showToc: !compactStart,
  showStats: !compactStart, // reading-stats panel (the avatar has its own app-wide switch: global.showAvatar)
  showSource: false,
  showIndex: false,
  showNotes: false, // notes beside the text
  showMaps: false,  // maps beside the text
  showCast: false,  // people and terms beside the text
  hideMode: 'None',
  // Incognito reading: when true, ALL tracking + persistence is paused — the app reads like a plain
  // text viewer and, from the reading history's point of view, was never even opened. Session-only.
  incognito: false,
  incognitoSnap: null, // { tabId: wordIndex } captured on entry, restored on exit (true "nothing happened")
};

// Dialogs that stay blocking modals rather than becoming tabs: the legal gate, quick confirmations,
// and step-wizards that act on a transient selection (leaving one half-done as a tab is worse than
// a modal). Everything else the menus open becomes a dockable dialog tab.
const MODAL_KINDS = new Set([
  'disclaimer', 'finished', 'save-tab', 'find', 'goto',
  'webcam-calib', 'hand-calib', 'grab', 'web-grab', 'html-structure', 'html-tools', 'toc-wizard', 'resource-wizard', 'api-usage',
]);

// Dialog-tab kinds whose subject is ONE document. Opening one stamps the active doc tab's id onto
// the panel: it stays locked to that file (switching doc tabs doesn't retarget it), shows the file's
// name in its title, renders grouped next to its file tab, and closes when the file tab closes.
// The Audiobook console is deliberately NOT here: narration is shelf-wide work, so it is one
// singleton tab that outlives any document and picks its book from its own Library view.
// One Settings window: [dialog kind, section label, needs an open document].
// i18n-keys: General | This tab | New-tab defaults | Fonts | Audio | Typing | Comfort & breaks | Biometric | Sync & data | Book groups
export const SETTINGS_SECTIONS = [
  ['app-settings', 'General'], ['tab-settings', 'This tab', true], ['def-settings', 'New-tab defaults'],
  ['font-manager', 'Fonts', true], ['audio-settings', 'Audio', true], ['typing-settings', 'Typing', true],
  ['comfort-settings', 'Comfort & breaks'], ['biometric-settings', 'Biometric'], ['data', 'Sync & data'], ['book-groups', 'Book groups'],
];
const SETTINGS_KINDS = new Set(SETTINGS_SECTIONS.map(([k]) => k));

export const DOC_SCOPED_KINDS = new Set([
  'tab-settings', 'typing-settings', 'audio-settings', 'font-manager', 'proper-names',
  'notes', 'tts-popup', 'regressions', 'progress-detail', 'attention',
]);

function reducer(state, action) {
  switch (action.type) {
    case 'SET_GLOBAL':
      return { ...state, global: action.global, globalHydrated: true };
    case 'SET_PANES': {
      // Restore the persisted pane layout (whitelisted view toggles only) — see global.paneLayout.
      const patch = {};
      for (const k of ['showRsvp', 'showLines', 'showToc', 'showStats', 'showSource', 'showIndex', 'showNotes', 'showMaps', 'showCast']) {
        if (typeof action.panes?.[k] === 'boolean') patch[k] = action.panes[k];
      }
      return { ...state, ...patch };
    }
    case 'ADD_TAB': {
      const tabs = [...state.tabs, action.tab];
      return { ...state, tabs, activeTabId: action.tab.id };
    }
    case 'RESTORE_TABS': {
      // Append a batch of (usually lazy) tabs and set the active tab in one shot, without the
      // per-add activation ADD_TAB does — so a restore can leave no tab active (landing page).
      const tabs = [...state.tabs, ...action.tabs];
      return { ...state, tabs, activeTabId: action.activeId ?? null };
    }
    case 'CLOSE_TAB': {
      const tabs = state.tabs.filter((tb) => tb.id !== action.id);
      const active = state.activeTabId === action.id
        ? (tabs[tabs.length - 1]?.id ?? null)
        : state.activeTabId;
      // A file's doc-scoped dialog tabs (its settings/audiobook/notes/…) close with the file.
      const panels = state.panels.filter((p) => p.docTabId !== action.id);
      const activePanelId = panels.some((p) => p.id === state.activePanelId) ? state.activePanelId : null;
      return { ...state, tabs, activeTabId: active, panels, activePanelId };
    }
    case 'CLOSE_TABS': {
      // Close a computed set of tabs at once (context-menu "close others / to the left / to the
      // right"). Same active-tab + doc-scoped-panel cleanup as CLOSE_TAB, done in one pass.
      const kill = new Set(action.ids);
      if (kill.size === 0) return state;
      const tabs = state.tabs.filter((tb) => !kill.has(tb.id));
      const active = kill.has(state.activeTabId)
        ? (tabs[tabs.length - 1]?.id ?? null)
        : state.activeTabId;
      const panels = state.panels.filter((p) => !kill.has(p.docTabId));
      const activePanelId = panels.some((p) => p.id === state.activePanelId) ? state.activePanelId : null;
      return { ...state, tabs, activeTabId: active, panels, activePanelId };
    }
    case 'CLOSE_ALL_TABS': {
      const panels = state.panels.filter((p) => p.docTabId == null);
      return { ...state, tabs: [], activeTabId: null, panels,
        activePanelId: panels.some((p) => p.id === state.activePanelId) ? state.activePanelId : null };
    }
    case 'REORDER_TABS': {
      const from = state.tabs.findIndex((tb) => tb.id === action.fromId);
      const to = state.tabs.findIndex((tb) => tb.id === action.toId);
      if (from < 0 || to < 0 || from === to) return state;
      const tabs = [...state.tabs];
      const [moved] = tabs.splice(from, 1);
      tabs.splice(to, 0, moved);
      return { ...state, tabs };
    }
    // Whole-strip reorder (tab sort). Ids not listed keep their relative order at the end.
    case 'SORT_TABS': {
      const byId = new Map(state.tabs.map((tb) => [tb.id, tb]));
      const tabs = action.ids.map((id) => byId.get(id)).filter(Boolean);
      for (const tb of state.tabs) if (!action.ids.includes(tb.id)) tabs.push(tb);
      return { ...state, tabs };
    }
    case 'SET_ACTIVE_TAB':
      // Going to read a document minimizes any focused dialog overlay (its tab stays in the strip).
      return { ...state, activeTabId: action.id, activePanelId: null };
    case 'PATCH_TAB': {
      const tabs = state.tabs.map((tb) =>
        tb.id === action.id ? { ...tb, ...action.patch } : tb
      );
      return { ...state, tabs };
    }
    case 'PATCH_SETTINGS': {
      const tabs = state.tabs.map((tb) =>
        tb.id === action.id ? { ...tb, settings: { ...tb.settings, ...action.patch } } : tb
      );
      return { ...state, tabs };
    }
    case 'SET_STATUS':
      // Bump a sequence number so the status bar's fade re-triggers even when the same message is
      // set twice in a row.
      return { ...state, appStatus: action.text, appStatusSeq: (state.appStatusSeq || 0) + 1 };
    case 'SET_IMPORT':
      return { ...state, importing: action.payload };
    case 'OPEN_DIALOG': {
      const d = action.dialog;
      if (!d) return state;
      if (MODAL_KINDS.has(d.kind)) return { ...state, modal: d };
      // Doc-scoped dialogs lock to the file they were opened for.
      const scoped = DOC_SCOPED_KINDS.has(d.kind);
      const docTabId = scoped ? state.activeTabId : undefined;
      // Dedupe: same kind refocuses (per FILE for doc-scoped kinds — Audiobook for book A and for
      // book B are two different tabs; there's still never two Audiobook tabs for the same book).
      // Settings sections share ONE Settings tab: opening any of them swaps that tab's section.
      const existing = state.panels.find((p) => (p.kind === d.kind && (!scoped || p.docTabId === docTabId))
        || (SETTINGS_KINDS.has(d.kind) && SETTINGS_KINDS.has(p.kind)));
      if (existing) {
        return { ...state, activePanelId: existing.id,
          panels: state.panels.map((p) => (p.id === existing.id ? { ...p, ...d, docTabId: p.kind === d.kind ? p.docTabId : docTabId } : p)) };
      }
      const id = state.panelSeq + 1;
      return { ...state, panels: [...state.panels, { ...d, id, docTabId }], activePanelId: id, panelSeq: id };
    }
    // The Settings window's section strip: swap what the open settings dialog shows, in place
    // (same tab, or the same modal), instead of opening one dialog tab per section.
    case 'SWITCH_DIALOG': {
      const d = action.dialog;
      const docTabId = DOC_SCOPED_KINDS.has(d.kind) ? state.activeTabId : undefined;
      if (state.modal) return { ...state, modal: d };
      if (state.activePanelId == null) return state;
      return { ...state, panels: state.panels
        .filter((p) => p.id === state.activePanelId || p.kind !== d.kind)
        .map((p) => (p.id === state.activePanelId ? { ...d, id: p.id, docTabId } : p)) };
    }
    case 'CLOSE_DIALOG': {
      // A dialog's own ×/Esc closes whatever is focused: a modal first, else the active panel tab.
      if (state.modal) return { ...state, modal: null };
      if (state.activePanelId == null) return state;
      return { ...state, activePanelId: null,
        panels: state.panels.filter((p) => p.id !== state.activePanelId) };
    }
    case 'SET_ACTIVE_PANEL':
      return { ...state, activePanelId: action.id };
    case 'CLOSE_PANEL':
      return { ...state, panels: state.panels.filter((p) => p.id !== action.id),
        activePanelId: state.activePanelId === action.id ? null : state.activePanelId };
    case 'TOGGLE_SHOW_RSVP':
      return { ...state, showRsvp: !state.showRsvp };
    case 'TOGGLE_LINES':
      return { ...state, showLines: !state.showLines };
    case 'TOGGLE_TOC':
      return { ...state, showToc: !state.showToc };
    case 'TOGGLE_STATS':
      return { ...state, showStats: !state.showStats };
    case 'TOGGLE_SOURCE':
      return { ...state, showSource: !state.showSource };
    case 'TOGGLE_INDEX':
      return { ...state, showIndex: !state.showIndex };
    case 'SESSION_READY':
      return { ...state, sessionReady: true };
    case 'TOGGLE_NOTES':
      return { ...state, showNotes: !state.showNotes };
    case 'TOGGLE_MAPS':
      return { ...state, showMaps: !state.showMaps };
    case 'TOGGLE_CAST':
      return { ...state, showCast: !state.showCast };
    case 'SET_HIDE_MODE':
      return { ...state, hideMode: action.mode };
    case 'TOGGLE_INCOGNITO': {
      if (!state.incognito) {
        // Entering: snapshot every open tab's reading position so it can be rewound on exit.
        const snap = {};
        for (const tb of state.tabs) if (!tb.lazy) snap[tb.id] = tb.settings.wordIndex;
        return { ...state, incognito: true, incognitoSnap: snap };
      }
      // Exiting: rewind each tab to where it was — incognito reading leaves no trace at all.
      const snap = state.incognitoSnap || {};
      const tabs = state.tabs.map((tb) =>
        (!tb.lazy && snap[tb.id] != null && snap[tb.id] !== tb.settings.wordIndex)
          ? { ...tb, settings: { ...tb.settings, wordIndex: snap[tb.id] } }
          : tb
      );
      return { ...state, incognito: false, incognitoSnap: null, tabs };
    }
    case 'SNAP_INCOGNITO_TAB': {
      // Capture a tab's position the first time it's loaded during incognito, so exit rewinds it too.
      if (!state.incognito) return state;
      const snap = { ...(state.incognitoSnap || {}) };
      if (snap[action.id] == null) snap[action.id] = action.wordIndex;
      return { ...state, incognitoSnap: snap };
    }
    default:
      return state;
  }
}

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, init);
  const stateRef = useRef(state);
  stateRef.current = state;
  const sessionReady = useRef(false); // gate session saves until the restore pass finishes
  const didRestore = useRef(false);

  // Load global settings on mount
  useEffect(() => {
    (async () => {
      const g = await loadGlobal();
      // Scroll-to-read PERSISTS across restarts as the user's intent — but crediting is gated by
      // App's `scrollArmed` state, which stays off until the session-restore scroll has settled and
      // the view has been snapped to the current word. That gate is what prevents phantom progress;
      // the setting itself no longer gets wiped here.
      dispatch({ type: 'SET_GLOBAL', global: g });
    })();
  }, []);

  // Persist tab settings on changes (debounced). Only tabs whose settings object actually changed
  // since the last save are written — during reading just the active tab changes, so this avoids
  // re-serialising every open document's settings to IndexedDB on each word step (a real cost with
  // several large books open on a phone).
  const saveTimer = useRef(null);
  const savedSettingsRef = useRef(new Map()); // tab.id -> last-saved settings reference
  // Sync stamps per tab: what was last persisted, so a change can be DATED. `updatedAt` dates the
  // reusable (appearance/behaviour) settings — without it the cloud LWW never accepts them on another
  // device (the reported "theme reset to default"); `posUpdatedAt`/`posDevice` date the reading
  // position so the cross-device merge can prefer the NEWEST progress, not just the furthest.
  const saveMetaRef = useRef(new Map()); // tab.id -> { wordIndex, reuse, updatedAt, posUpdatedAt, posDevice }
  // Write one tab's settings if they changed since its last save. Also called straight away for tabs
  // being CLOSED: the debounced pass below only sees open tabs, so a change made just before closing
  // (e.g. "Save, close & open next" recording a finish) was otherwise never written.
  // `counts`: what flushReadState has just sent to the app state, which tab.settings does not hold
  // until the next render. "Unchanged" is judged on the state's own settings object, so a second
  // call before that render (pagehide straight after beforeunload) cannot write the older counts back.
  function persistTab(tab, counts) {
    if (tab.lazy || (!counts && savedSettingsRef.current.get(tab.id) === tab.settings)) return; // placeholder / unchanged → skip
    savedSettingsRef.current.set(tab.id, tab.settings);
    const s = counts ? { ...tab.settings, ...counts } : tab.settings;
    let meta = saveMetaRef.current.get(tab.id);
    if (!meta) {
      // Seed from the loaded settings (stored stamps ride in via buildTabData's spread).
      meta = { wordIndex: s.wordIndex, reuse: JSON.stringify(tabDefaultsFrom(s)), updatedAt: s.updatedAt || 0, posUpdatedAt: s.posUpdatedAt || 0, posDevice: s.posDevice || '' };
    }
    const reuse = JSON.stringify(tabDefaultsFrom(s));
    if (reuse !== meta.reuse) { meta.updatedAt = Date.now(); meta.reuse = reuse; }
    if (s.wordIndex !== meta.wordIndex) { meta.posUpdatedAt = Date.now(); meta.posDevice = stateRef.current.global.deviceName || ''; meta.wordIndex = s.wordIndex; }
    // Source-page summary for the reading history (PDF pages / EPUB·HTML sections / grabbed
    // images). O(1) per save: the word→segment map is on the doc; the furthest page reached is a
    // running max so a rewind doesn't shrink it.
    let src = {};
    const w2s = tab.doc?.wordToSegment;
    if (w2s && tab.doc.segmentCount) {
      const curSeg = w2s[Math.min(s.wordIndex, w2s.length - 1)] || 0;
      if (meta.srcMax == null) meta.srcMax = s.sourceMaxSeg || 0;
      meta.srcMax = Math.max(meta.srcMax, curSeg);
      src = { sourcePages: tab.doc.segmentCount, sourceKind: tab.doc.source?.kind || '', sourceCurSeg: curSeg, sourceMaxSeg: meta.srcMax };
    }
    saveMetaRef.current.set(tab.id, meta);
    saveFile({ ...s, ...src, updatedAt: meta.updatedAt, posUpdatedAt: meta.posUpdatedAt, posDevice: meta.posDevice }).catch(() => {});
  }
  useEffect(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (stateRef.current.incognito) return; // incognito: don't persist tab settings / progress
      const live = new Set();
      for (const tab of state.tabs) {
        live.add(tab.id);
        if (tab.lazy) continue; // placeholder — its settings shell must not overwrite the stored record
        persistTab(tab);
      }
      for (const id of [...savedSettingsRef.current.keys()]) if (!live.has(id)) { savedSettingsRef.current.delete(id); saveMetaRef.current.delete(id); }
    }, 600);
    return () => clearTimeout(saveTimer.current);
  }, [state.tabs]);

  // Closing a tab frees its book. Older renders, timers and closures keep a closed tab, and with
  // it the whole document, reachable until the page is reloaded (six 150,000-word books: 60 MB
  // with all open and still 60 MB with five closed). So the document itself is emptied a second
  // after it has left the strip: long enough for what runs at the close (saving the place, ending
  // a typing run) to finish with it. From an effect, so the close is committed first; by document
  // and not by tab, because every patch makes a new tab object around the same document.
  const openDocsRef = useRef(new Set());
  useEffect(() => {
    const open = new Set();
    for (const tab of state.tabs) if (tab.doc) open.add(tab.doc);
    const gone = [...openDocsRef.current].filter((doc) => !open.has(doc));
    openDocsRef.current = open;
    if (!gone.length) return;
    setTimeout(() => {
      const still = new Set(stateRef.current.tabs.map((tab) => tab.doc?.contentChecksum || tab.checksum));
      for (const doc of gone) {
        releaseDoc(doc);
        // The Source panel keeps a PDF open by itself: that can go too, unless the file is open in another tab.
        if (!still.has(doc.contentChecksum)) window.dispatchEvent(new CustomEvent('tachyread-doc-closed', { detail: { checksum: doc.contentChecksum } }));
      }
    }, 1000);
  }, [state.tabs]);

  const activeTab = state.tabs.find((tb) => tb.id === state.activeTabId) || null;
  const hydratingRef = useRef(new Set()); // tab ids currently being hydrated (dedupe double-opens)

  // The heavy part of opening a document: merge stored settings, build the reading tracker, and
  // apply book-group catch-up. Shared by openDoc (new tab) and hydrateTab (lazy restore).
  const buildTabData = useCallback(async (doc) => {
    // Merge stored per-file settings (lookup by checksum)
    const stored = await loadFile(doc.contentChecksum);
    const baseSettings = {
      ...defaultFileSettings(),
      ...(stateRef.current.global.fileDefaults || {}),
      ...(stored || {}),
    };
    // Migrate the old 3000ms line long-press default (way too long — it just needs to reject
    // accidental taps) down to the new 450ms default. ponytail: also remaps a deliberate 3000, which
    // nobody sets; anyone wanting a different hold just uses the slider.
    if (baseSettings.lineLongPressMs === 3000) baseSettings.lineLongPressMs = 450;
    // Record the book's name on its settings so the reading history can label it without a payload load.
    baseSettings.fileName = doc.fileName || baseSettings.fileName || '';
    // Markdown/HTML parsing yields an EXACT TOC (the document's real headings). Seed it once for
    // files with no stored TOC, so the ToC pane doesn't fall back to text heuristics; after that
    // the persisted (possibly user-edited) entries win.
    if (doc.tocEntries?.length && !stored?.tocEntries?.length) baseSettings.tocEntries = doc.tocEntries;
    // Clamp wordIndex if it overruns the new doc length
    if (baseSettings.wordIndex >= doc.words.length)
      baseSettings.wordIndex = Math.max(0, doc.words.length - 1);
    // Reading tracker, seeded from the persisted read mask + lifetime active time.
    const rs = await loadReadState(doc.contentChecksum);
    // Paragraph boundaries (first word index of each paragraph) for the paragraph-resolution timeline.
    const paragraphStarts = [];
    { let inPara = false; for (const ln of doc.lines) { if (ln.isEmpty) { inPara = false; continue; } if (!inPara) { paragraphStarts.push(ln.startWordIndex); inPara = true; } } }
    const tracker = createReadingTracker({
      wordCount: doc.words.length,
      // Live AFK-guard cap: how much of a pause still counts as active reading (Application Settings).
      getIdleCapMs: () => Math.max(5, Math.min(600, Number(stateRef.current.global.idleGraceSecs) || 60)) * 1000,
      getAttention: () => { const g = stateRef.current.global; return g.attnCredit === false ? null : { holdMs: Math.max(5, Math.min(300, Number(g.attnHoldSecs) || 30)) * 1000, maxMs: Math.max(1, Math.min(60, Number(g.attnMaxMins) || 10)) * 60000 }; },
      maskB64: rs?.maskB64 || '',
      wpmB64: rs?.wpmB64 || '',
      srcB64: rs?.srcB64 || '',
      lifetimeActiveMs: rs?.lifetimeActiveMs || 0,
      daily: rs?.daily || [],
      sessions: rs?.sessions || [],
      paragraphStarts,
      paraTsB64: rs?.paraTsB64 || '',
    });
    // Book-group catch-up: if this file is grouped with other editions, resume at the furthest
    // percent any of them reached (progress shared as a fraction, since masks can't cross editions).
    let caughtUp = null;
    const group = groupForChecksum(stateRef.current.global.bookGroups, doc.contentChecksum);
    if (group && doc.words.length > 0) {
      const sibs = [];
      for (const m of group.members) {
        if (m === doc.contentChecksum) continue;
        const rec = await loadFile(m);
        if (rec) sibs.push(rec);
      }
      const best = bestGroupPercent(baseSettings.wordIndex / doc.words.length, sibs);
      const target = Math.min(doc.words.length - 1, Math.round(best * doc.words.length));
      if (target > baseSettings.wordIndex) {
        baseSettings.wordIndex = target;
        tracker.markPrefixRead(target); // keep "% read" consistent with the resumed position
        if (!stateRef.current.incognito) {
          saveReadState(doc.contentChecksum, {
            maskB64: tracker.serializeMask(), wpmB64: tracker.serializeWpm(), srcB64: tracker.serializeSrc(),
            lifetimeActiveMs: tracker.lifetimeActiveMs, daily: tracker.dailyArray(),
            paraTsB64: tracker.serializeParaTs(),
          }).catch(() => {});
        }
        caughtUp = { pct: Math.round(best * 100), name: group.name };
      }
    }
    return { baseSettings, tracker, caughtUp };
  }, []);

  const openDoc = useCallback(async (doc, opts = {}) => {
    const { silent = false, persist = true } = opts;
    const { baseSettings, tracker, caughtUp } = await buildTabData(doc);
    const tab = makeTab(doc, baseSettings, tracker);
    dispatch({ type: 'ADD_TAB', tab });
    if (!silent) dispatch({ type: 'SET_STATUS', text: openedStatus(doc, caughtUp) });
    // Persist a rebuildable payload so this tab can be reconnected next session (never in incognito).
    if (persist && !stateRef.current.incognito) {
      saveDocPayload({
        checksum: doc.contentChecksum,
        fileName: doc.fileName,
        fullText: doc.fullText,
        source: doc.source || null,
        wordToSegment: doc.wordToSegment || null,
        segmentCount: doc.segmentCount || 0,
      }).catch(() => {});
      // Record it in the Open-Recent list (most-recent first, deduped, capped). recentFiles is a data
      // key (not a synced setting), so save directly without stamping the settings-sync clock.
      const g = stateRef.current.global;
      const recentFiles = [{ name: doc.fileName, checksum: doc.contentChecksum, lastOpened: Date.now() },
        ...(g.recentFiles || []).filter((r) => r.checksum !== doc.contentChecksum)].slice(0, 20);
      // Opening a file no longer clears the scroll-to-read SETTING — App drops its armed gate on the
      // doc-opened event below, so the new document's initial scroll still can't count as reading.
      const ng = { ...g, recentFiles };
      dispatch({ type: 'SET_GLOBAL', global: ng });
      saveGlobal(ng).catch(() => {});
      // Let App offer to add this document to Trackyread if it isn't tracked yet. Interactive,
      // persisted opens only (not session restore, not incognito) — the listener checks the binding.
      try { window.dispatchEvent(new CustomEvent('tachyread-doc-opened', { detail: { checksum: doc.contentChecksum, fileName: doc.fileName, words: doc.words.length } })); } catch { /* non-DOM */ }
    }
    return tab;
  }, [buildTabData]);

  // Turn a lazy placeholder into a real tab, in place (same id/position), the first time it's
  // opened. Builds the parsed doc from the stored payload + the tracker, then patches the tab.
  const hydrateTab = useCallback(async (id) => {
    const tab = stateRef.current.tabs.find((tb) => tb.id === id);
    if (!tab || !tab.lazy || hydratingRef.current.has(id)) return;
    hydratingRef.current.add(id);
    dispatch({ type: 'SET_STATUS', text: t('Opening {file}…', { file: tab.fileName }) });
    try {
      const rec = await loadDocPayload(tab.checksum);
      if (!rec?.fullText) {
        dispatch({ type: 'SET_STATUS', text: t('Couldn’t load {file} — its saved copy is missing.', { file: tab.fileName }) });
        return;
      }
      const doc = readerDocFromText(rec.fullText, rec.fileName || tab.fileName || 'Document');
      if (rec.source) doc.source = rec.source;
      if (rec.wordToSegment) doc.wordToSegment = rec.wordToSegment;
      if (rec.segmentCount) doc.segmentCount = rec.segmentCount;
      await attachChecksum(doc);
      const { baseSettings, tracker, caughtUp } = await buildTabData(doc);
      dispatch({
        type: 'PATCH_TAB',
        id,
        patch: {
          lazy: false,
          doc,
          settings: { ...baseSettings, totalWords: doc.words.length, contentChecksum: doc.contentChecksum },
          tracker,
          sessionStartTs: Date.now(),
          sessionLinesRead: new Set(),
          sessionNavLinesRead: new Set(),
          readLinesAllTime: new Set(),
          findQuery: '', findResults: [], findIndex: -1,
        },
      });
      if (stateRef.current.incognito) dispatch({ type: 'SNAP_INCOGNITO_TAB', id, wordIndex: baseSettings.wordIndex });
      dispatch({ type: 'SET_STATUS', text: openedStatus(doc, caughtUp) });
    } catch (e) {
      dispatch({ type: 'SET_STATUS', text: t('Couldn’t open {file}: {error}', { file: tab.fileName, error: e?.message || e }) });
    } finally {
      hydratingRef.current.delete(id);
    }
  }, [buildTabData]);

  // Open a file from the Open-Recent list: focus it if already open/restored, else rebuild it from
  // the persisted doc payload. Returns silently if the saved copy is gone. (Declared after hydrateTab
  // because it calls it.)
  const openRecent = useCallback(async (checksum) => {
    const existing = stateRef.current.tabs.find((tb) => (tb.lazy ? tb.checksum : tb.doc?.contentChecksum) === checksum);
    if (existing) { dispatch({ type: 'SET_ACTIVE_TAB', id: existing.id }); if (existing.lazy) await hydrateTab(existing.id); return true; }
    const rec = await loadDocPayload(checksum);
    if (!rec?.fullText) { dispatch({ type: 'SET_STATUS', text: t('That file’s saved copy is no longer available.') }); return false; }
    const doc = readerDocFromText(rec.fullText, rec.fileName || 'Document');
    if (rec.source) doc.source = rec.source;
    if (rec.wordToSegment) doc.wordToSegment = rec.wordToSegment;
    if (rec.segmentCount) doc.segmentCount = rec.segmentCount;
    await attachChecksum(doc);
    await openDoc(doc);
    return true;
  }, [openDoc, hydrateTab]);

  // Throttled persistence of reading state: mask → readstate store, counters/daily → settings
  // (so the Statistics / History dialogs, which read FileSettings, see real data).
  // Returns the counts it sent to the app state (null when there was nothing to write), so a caller
  // that is about to lose the tab can put them in the stored record itself (saveTabNow).
  const flushReadState = useCallback((tab) => {
    if (stateRef.current.incognito) return null; // incognito: never write reading state
    const tr = tab?.tracker;
    if (!tr || !tr.dirty) return null;
    saveReadState(tab.doc.contentChecksum, {
      maskB64: tr.serializeMask(),
      wpmB64: tr.serializeWpm(),
      srcB64: tr.serializeSrc(),
      lifetimeActiveMs: tr.lifetimeActiveMs,
      daily: tr.dailyArray(),
      sessions: tr.sessionsArray(),
      paraTsB64: tr.serializeParaTs(),
    }).catch(() => {});
    const patch = {
      persistentWordsRead: tr.readCount,
      persistentPacedWords: tr.pacedCount, // minus ticked-only words — what WPM figures divide by
      persistentActiveTimeSecs: Math.round(tr.lifetimeActiveMs / 1000),
      dailyHistory: tr.dailyHistory(),
      sessionLog: tr.sessionsArray().slice(-200), // reading sessions (start/end/words/method) — for the cowork snapshot
    };
    dispatch({ type: 'PATCH_SETTINGS', id: tab.id, patch });
    tr.markSaved();
    return patch;
  }, []);

  // Write everything pending for one tab now: the read mask, then its record with the place and the
  // counts that flush just produced. Those counts reach the app state only on the next render, which
  // a closing tab or a page that is going away never gets.
  const saveTabNow = (tab) => {
    if (!stateRef.current.incognito) persistTab(tab, flushReadState(tab));
  };

  // Every 5 seconds, and when the page is hidden or leaving. The 600 ms save above never fires
  // while words keep coming (at 250 wpm a word lasts 240 ms), so without this a page that dies
  // during auto-play or read-aloud comes back at the last pause. Phones skip beforeunload, and a
  // write started there may not finish: the 5-second save is the one that counts.
  useEffect(() => {
    const saveAll = () => { for (const tab of stateRef.current.tabs) saveTabNow(tab); };
    const onHidden = () => { if (document.visibilityState === 'hidden') saveAll(); };
    const id = setInterval(saveAll, 5000);
    window.addEventListener('beforeunload', saveAll);
    window.addEventListener('pagehide', saveAll);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      clearInterval(id);
      window.removeEventListener('beforeunload', saveAll);
      window.removeEventListener('pagehide', saveAll);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- saveTabNow reads only refs

  // Reconnect to the previous session: reopen the tabs that were open last time. Runs once,
  // only in the primary instance (a duplicate tab never mounts this provider).
  useEffect(() => {
    if (didRestore.current) return;
    didRestore.current = true;
    (async () => {
      await rescueTypingRuns().catch(() => {}); // typing runs cut off by the page going away last time
      try {
        // Read the persisted globals directly so the restore decision doesn't race the separate
        // global-load effect. startOnLanding: leave no tab active (don't reveal text on launch).
        // lazyTabsMobile + compact screen: build placeholders and defer the heavy parse until open.
        const g = await loadGlobal();
        const startLanding = g.startOnLanding !== false;
        const lazy = g.lazyTabsMobile !== false && isCompactScreen();
        const sess = await loadSession();
        if (!sess || !Array.isArray(sess.open) || !sess.open.length) return;

        if (lazy) {
          const placeholders = [];
          for (const entry of sess.open) {
            if (!entry?.checksum) continue;
            const stored = await loadFile(entry.checksum); // small settings record only — no doc parse
            placeholders.push(makeLazyTab({
              checksum: entry.checksum,
              fileName: entry.fileName || stored?.fileName || 'Document',
              wordIndex: stored?.wordIndex || 0,
              totalWords: stored?.totalWords || 0,
            }));
          }
          if (!placeholders.length) return;
          let activeId = null;
          if (!startLanding) {
            const act = placeholders.find((p) => p.checksum === sess.active) || placeholders[placeholders.length - 1];
            activeId = act?.id ?? null; // App hydrates this lazy tab on render
          }
          dispatch({ type: 'RESTORE_TABS', tabs: placeholders, activeId });
          dispatch({ type: 'SET_STATUS', text: t.n('Reconnected — {n} file ready. Open a tab to load it.', 'Reconnected — {n} files ready. Open a tab to load it.', placeholders.length) });
          return;
        }

        const opened = [];
        for (const entry of sess.open) {
          try {
            const rec = await loadDocPayload(entry.checksum);
            if (!rec?.fullText) continue;
            const doc = readerDocFromText(rec.fullText, rec.fileName || 'Document');
            if (rec.source) doc.source = rec.source;
            if (rec.wordToSegment) doc.wordToSegment = rec.wordToSegment;
            if (rec.segmentCount) doc.segmentCount = rec.segmentCount;
            await attachChecksum(doc);
            const tab = await openDoc(doc, { silent: true, persist: false });
            opened.push({ checksum: doc.contentChecksum, id: tab.id });
          } catch { /* skip a doc that can't be rebuilt */ }
        }
        if (opened.length) {
          if (startLanding) {
            dispatch({ type: 'SET_ACTIVE_TAB', id: null }); // openDoc activated each — reset to landing
            dispatch({ type: 'SET_STATUS', text: t.n('Reconnected — restored {n} file. Pick a tab to start.', 'Reconnected — restored {n} files. Pick a tab to start.', opened.length) });
          } else {
            const act = opened.find((o) => o.checksum === sess.active) || opened[opened.length - 1];
            dispatch({ type: 'SET_ACTIVE_TAB', id: act.id });
            dispatch({ type: 'SET_STATUS', text: t.n('Reconnected — restored {n} file.', 'Reconnected — restored {n} files.', opened.length) });
          }
        }
      } finally {
        sessionReady.current = true;
        dispatch({ type: 'SESSION_READY' }); // last session's tabs are back: an address may open its panel now
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the open-tab session whenever it changes (after the restore pass completes, so the
  // initial empty state can't wipe a saved session before it's read back).
  useEffect(() => {
    if (!sessionReady.current) return;
    if (state.incognito) return; // incognito: don't record the open-tab session
    const open = state.tabs.map((tb) => (
      tb.lazy ? { checksum: tb.checksum, fileName: tb.fileName } : { checksum: tb.doc.contentChecksum, fileName: tb.doc.fileName }
    ));
    const activeT = state.tabs.find((tb) => tb.id === state.activeTabId) || null;
    const active = activeT ? (activeT.lazy ? activeT.checksum : activeT.doc.contentChecksum) : null;
    saveSession({ open, active }).catch(() => {});
  }, [state.tabs, state.activeTabId]);

  // `skipIf(doc)` (File → Open untracked / unfinished only) gets the parsed document and returns a
  // reason to drop it, or null. A checksum is needed to judge it, and only a parse yields one — so
  // the document is read, then dropped without ever becoming a tab.
  const openFile = useCallback(async (file, { skipIf = null } = {}) => {
    dispatch({ type: 'SET_STATUS', text: t('Parsing {file}…', { file: file.name }) });
    // Import wizard: stream parser phases into state.importing; end on a summary card with the
    // detected structure + suggested next steps (or clear on failure).
    dispatch({ type: 'SET_IMPORT', payload: { fileName: file.name, phase: t('Reading file') } });
    try {
      const doc = await parseFile(file, (p) => dispatch({ type: 'SET_IMPORT', payload: { fileName: file.name, ...p } }));
      if (skipIf) {
        if (!doc.contentChecksum) await attachChecksum(doc);
        const why = await skipIf(doc);
        if (why) {
          dispatch({ type: 'SET_IMPORT', payload: null });
          dispatch({ type: 'SET_STATUS', text: skippedOneStatus(file.name, why) });
          return;
        }
      }
      dispatch({ type: 'SET_IMPORT', payload: { fileName: file.name, phase: t('Opening tab') } });
      await openDoc(doc);
      const exactToc = !!doc.tocEntries?.length;
      dispatch({
        type: 'SET_IMPORT',
        payload: {
          fileName: file.name,
          complete: true, // NOT `done` — parsers report page/section progress as { done: n, total },
          words: doc.words.length,
          lines: doc.lines.length,
          tocCount: exactToc ? doc.tocEntries.length : 0,
          exactToc,
          hasSource: !!doc.source,
          sections: doc.segmentCount || 0,
        },
      });
    } catch (e) {
      console.error(e);
      dispatch({ type: 'SET_IMPORT', payload: null });
      dispatch({ type: 'SET_STATUS', text: t('Failed to open {file}: {error}', { file: file.name, error: e.message }) });
    }
  }, [openDoc]);

  // Open one or many files. A single file keeps the full import wizard (structure summary + suggested
  // processing). Multiple files open as their own tabs behind one combined progress bar — no per-file
  // summary card to click through — then activate the first opened tab.
  const openFilesNow = useCallback(async (fileList, { skipIf = null } = {}) => {
    const files = (fileList instanceof File ? [fileList] : [...(fileList || [])]).filter(Boolean);
    if (files.length === 0) return;
    if (files.length === 1) { await openFile(files[0], { skipIf }); return; }
    let firstTab = null, opened = 0, skipped = 0, why = '';
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const prog = (p) => dispatch({ type: 'SET_IMPORT', payload: { fileName: f.name, phase: t('{i}/{total} · {phase}', { i: i + 1, total: files.length, phase: (p && p.phase) || f.name }), done: i, total: files.length } });
      prog(null);
      try {
        const doc = await parseFile(f, prog);
        if (skipIf) {
          if (!doc.contentChecksum) await attachChecksum(doc);
          const reason = await skipIf(doc);
          if (reason) { skipped++; why = reason; continue; }
        }
        const tab = await openDoc(doc, { silent: true });
        if (!firstTab) firstTab = tab;
        opened++;
      } catch (e) { console.error(e); }
    }
    dispatch({ type: 'SET_IMPORT', payload: null });
    if (firstTab) dispatch({ type: 'SET_ACTIVE_TAB', id: firstTab.id });
    dispatch({
      type: 'SET_STATUS',
      text: t.n('Opened {opened} of {n} document.', 'Opened {opened} of {n} documents.', files.length, { opened })
        + (skipped ? ' ' + skippedManyStatus(skipped, why) : ''),
    });
  }, [openFile, openDoc]);
  const openFiles = useCallback((fileList, opts) => {
    const work = openFilesNow(fileList, opts);
    if (window.appFont?.busy) window.appFont.busy(work, t('Opening')); // the moving bar at the top: working, not stuck (standard 34)
    return work;
  }, [openFilesNow]);

  const openClipboard = useCallback(async () => {
    try {
      const doc = await parseClipboardText();
      await openDoc(doc);
    } catch (e) {
      console.error(e);
      dispatch({ type: 'SET_STATUS', text: t('Clipboard read failed: {error}', { error: e.message }) });
    }
  }, [openDoc]);

  // Save what's pending for tabs about to close (reading mask + settings) — see persistTab.
  const flushClosing = (keep) => {
    for (const tb of stateRef.current.tabs) if (keep(tb)) saveTabNow(tb);
  };
  const closeTab = useCallback((id) => {
    flushClosing((tb) => tb.id === id);
    dispatch({ type: 'CLOSE_TAB', id });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const closeAllTabs = useCallback(() => {
    flushClosing(() => true);
    dispatch({ type: 'CLOSE_ALL_TABS' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const closeTabs = useCallback((ids) => {
    flushClosing((tb) => ids.includes(tb.id));
    dispatch({ type: 'CLOSE_TABS', ids });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setActiveTab = useCallback(async (id) => {
    const tab = stateRef.current.tabs.find((tb) => tb.id === id);
    if (tab?.lazy) await hydrateTab(id); // build the document the first time this tab is opened
    dispatch({ type: 'SET_ACTIVE_TAB', id });
  }, [hydrateTab]);

  const patchSettings = useCallback((id, patch) => {
    dispatch({ type: 'PATCH_SETTINGS', id, patch });
  }, []);

  const patchTab = useCallback((id, patch) => {
    dispatch({ type: 'PATCH_TAB', id, patch });
  }, []);

  const setStatus = useCallback((text) => dispatch({ type: 'SET_STATUS', text }), []);

  const openDialog = useCallback((dialog) => dispatch({ type: 'OPEN_DIALOG', dialog }), []);
  const closeDialog = useCallback(() => dispatch({ type: 'CLOSE_DIALOG' }), []);
  const switchDialog = useCallback((dialog) => dispatch({ type: 'SWITCH_DIALOG', dialog }), []);
  const setActivePanel = useCallback((id) => {
    // Clicking the already-focused tab minimizes it (back to reading); otherwise focus it.
    dispatch({ type: 'SET_ACTIVE_PANEL', id: stateRef.current.activePanelId === id ? null : id });
  }, []);
  const closePanel = useCallback((id) => dispatch({ type: 'CLOSE_PANEL', id }), []);
  const reorderTabs = useCallback((fromId, toId) => dispatch({ type: 'REORDER_TABS', fromId, toId }), []);
  const sortTabs = useCallback((ids) => dispatch({ type: 'SORT_TABS', ids }), []);

  const updateGlobal = useCallback(async (patch) => {
    // A write that lands BEFORE stored settings hydrate must not use the in-memory defaults as its
    // base — saveGlobal writes the whole object, so that would reset every stored setting to
    // factory (this is exactly how the boot-time keyboard probe kept wiping the saved pane layout).
    // Merge onto the stored copy instead.
    const base = stateRef.current.globalHydrated
      ? stateRef.current.global
      : await loadGlobal();
    const g = { ...base, ...patch };
    // Stamp the settings-sync clock only when a synced setting actually changed (not on sync metadata
    // or data-library churn) — otherwise lastSync writes would keep this device "newest" forever and
    // it would never adopt another device's settings.
    if (Object.keys(patch).some(isSyncedGlobalKey)) g.settingsUpdatedAt = Date.now();
    dispatch({ type: 'SET_GLOBAL', global: g });
    await saveGlobal(g);
  }, []);

  const value = {
    state,
    activeTab,
    dispatch,
    openFile,
    openFiles,
    openClipboard,
    openDoc,
    openRecent,
    hydrateTab,
    closeTab,
    closeAllTabs,
    closeTabs,
    setActiveTab,
    patchSettings,
    patchTab,
    setStatus,
    openDialog,
    switchDialog,
    closeDialog,
    setActivePanel,
    closePanel,
    reorderTabs,
    sortTabs,
    updateGlobal,
    flushReadState,
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const v = useContext(AppCtx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
