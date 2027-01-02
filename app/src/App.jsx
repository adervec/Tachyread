import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppProvider, useApp } from './state/AppContext.jsx';
import MenuBar from './components/MenuBar.jsx';
import TabBar from './components/TabBar.jsx';
import RsvpPane from './components/RsvpPane.jsx';
import FxCanvas from './components/FxCanvas.jsx';
import PaneGrid from './components/PaneGrid.jsx';
import Floaty, { ReaderLook } from './components/Floaty.jsx';
import { loadPlaces, savePlaces, setPlace, cleanPlaces } from './features/panePlace.js';
import { loadLayouts } from './features/paneLayouts.js';
import { saveGrid } from './features/paneGrid.js';
import { cleanFx, legacyFx, fxOff } from './features/cursorFx.js';
import { useWorkTheme } from './features/useWorkTheme.js';
import { cursorCss, PREMADE_BY_ID } from './features/cursors.js';
import { resolveCursorCss } from './features/cursors.js';
import DashboardPane from './components/DashboardPane.jsx';
import FloatingFace from './components/FloatingFace.jsx';
import FloatingStats from './components/FloatingStats.jsx';
import FloatingGoal from './components/FloatingGoal.jsx';
import SourcePane from './components/SourcePane.jsx';
import LinePane from './components/LinePane.jsx';
import ControlsBar from './components/ControlsBar.jsx';
import TocPane from './components/TocPane.jsx';
import ChapterHeading from './components/ChapterHeading.jsx';
import PaneLayout from './components/PaneLayout.jsx';
import ReaderRotator from './components/ReaderRotator.jsx';
import FocusPanels from './components/FocusPanels.jsx';
import PerfMonitor, { MemMeter } from './components/PerfMonitor.jsx';
import { useIsCompact, deviceKind, isCompactScreen } from './state/device.js';
import BiometricFeed from './components/BiometricFeed.jsx';
import TypingRun from './components/TypingRun.jsx';
import FindDialog from './dialogs/FindDialog.jsx';
import GoToLineDialog from './dialogs/GoToLineDialog.jsx';
import OpdsDialog from './dialogs/OpdsDialog.jsx';
import PronounceDialog from './dialogs/PronounceDialog.jsx';
import AudioSyncDialog from './dialogs/AudioSyncDialog.jsx';
import CompanionPane from './components/CompanionPane.jsx';
import SettingsDialog from './dialogs/SettingsDialog.jsx';
import StatisticsDialog from './dialogs/StatisticsDialog.jsx';
import ProperNamesDialog from './dialogs/ProperNamesDialog.jsx';
import AudiobookDialog from './dialogs/AudiobookDialog.jsx';
import NotesDialog from './dialogs/NotesDialog.jsx';
import FootnoteOverlay from './dialogs/FootnoteOverlay.jsx';
import TtsPopupDialog from './dialogs/TtsPopupDialog.jsx';
import CursorManagerDialog from './dialogs/CursorManagerDialog.jsx';
import CrosshairDialog from './dialogs/CrosshairDialog.jsx';
import BulkAddWizard from './dialogs/BulkAddWizard.jsx';
import TypingProgressDialog from './dialogs/TypingProgressDialog.jsx';
import AppSettingsDialog from './dialogs/AppSettingsDialog.jsx';
import BookFinishedDialog from './dialogs/BookFinishedDialog.jsx';
import GrabWizard from './dialogs/GrabWizard.jsx';
import WebGrabWizard from './dialogs/WebGrabWizard.jsx';
import HtmlStructureWizard from './dialogs/HtmlStructureWizard.jsx';
import HtmlToolsDialog from './dialogs/HtmlToolsDialog.jsx';
import ApiUsageDialog from './dialogs/ApiUsageDialog.jsx';
import TocWizard from './dialogs/TocWizard.jsx';
import ResourceWizard from './dialogs/ResourceWizard.jsx';
import IndexPane from './components/IndexPane.jsx';
import NotesPane from './components/NotesPane.jsx';
import MapsPane from './components/MapsPane.jsx';
import CastPane from './components/CastPane.jsx';
import AidCard from './components/AidCard.jsx';
import { stepBackIndex, previewLines, weakestSentences, sentenceEnd, paragraphStartsOf, modeOf, modePatch, lastUse, noteUse, RECAP_AFTER_MS } from './features/readingAids.js';
import { renderAhead } from './features/renderAhead.js';
import { gatherNotes, splitNotes } from './features/notesNear.js';
import { buildProperNamesFromList } from './document/resourceWizard.js';
import { createEngine, wordDurationMs, chunkLen, rampFactor } from './engine/rsvpEngine.js';
import { createModeDetector } from './engine/readingMode.js';
import { startMediaSession, updateMediaSession, stopMediaSession, nudgeMediaKeepAlive, getSpeechAudio } from './features/mediaSession.js';
import DisclaimerDialog from './dialogs/DisclaimerDialog.jsx';
import AdaptiveProbe from './components/AdaptiveProbe.jsx';
import { computeSurprisalWeights } from './engine/surprisal.js';
import SpanDrillDialog from './dialogs/SpanDrillDialog.jsx';
import EyeWarmupDialog from './dialogs/EyeWarmupDialog.jsx';
import TypingSettingsDialog from './dialogs/TypingSettingsDialog.jsx';
import AudioSettingsDialog from './dialogs/AudioSettingsDialog.jsx';
import BiometricControlsDialog from './dialogs/BiometricControlsDialog.jsx';
import ComfortSettingsDialog from './dialogs/ComfortSettingsDialog.jsx';
import ImportDialog from './dialogs/ImportDialog.jsx';
import FontManagerDialog from './dialogs/FontManagerDialog.jsx';
import HelpDialog from './dialogs/HelpDialog.jsx';
import FlowWriterDialog from './dialogs/FlowWriterDialog.jsx';
import VocabDialog from './dialogs/VocabDialog.jsx';
import RegressionDialog from './dialogs/RegressionDialog.jsx';
import ProgressDetailDialog from './dialogs/ProgressDetailDialog.jsx';
import { fmtTime, fmtDateTime } from './features/dateFmt.js';
import { startCoworkScheduler } from './features/coworkScheduler.js';
import { startListenAgent } from './features/listenAgent.js';
import ListenDialog from './dialogs/ListenDialog.jsx';
import { SettingsNav } from './dialogs/Dialog.jsx';
import { SETTINGS_SECTIONS } from './state/AppContext.jsx';
import BottomNav from './components/BottomNav.jsx';
import { promptInstall, installState, installHelp, runningStandalone } from './features/pwaInstall.js';
import { revealFile, rememberFile, revealSupported } from './features/revealFile.js';
import { openFilterContext, skipOpen } from './features/openFilter.js';

// Everything the document parsers handle — shared by Ctrl+D and the filtered File-menu opens.
const DOC_EXTS = '.docx,.pdf,.epub,.txt,.md,.markdown,.html,.htm';
import { detectKeyboard, setActiveKeyboard, upsertKeyboard } from './features/keyboards.js';
import DictationDialog from './dialogs/DictationDialog.jsx';
import AttentionDialog from './dialogs/AttentionDialog.jsx';
import AmbientDialog from './dialogs/AmbientDialog.jsx';
import DataDialog from './dialogs/DataDialog.jsx';
import BookGroupsDialog from './dialogs/BookGroupsDialog.jsx';
import LiteraryJourneyDialog from './dialogs/LiteraryJourneyDialog.jsx';
import ComfortMonitor from './components/ComfortMonitor.jsx';
import { getLineIndex, getParagraphRange, detectProperNames, audiobookChunks } from './document/readerDocument.js';
import { getTocEntries, sectionSpan, mergeSkipRanges, currentChapter } from './document/toc.js';
import { defaultFileSettings, tabDefaultsFrom, idleGraceMs } from './state/settings.js';
import { cancelSpeech, speak, setPreferredLanguage } from './features/tts.js';
import { getLanguage } from './state/languages.js';
import TypingPlanDialog from './dialogs/TypingPlanDialog.jsx';
import SaveTabDialog from './dialogs/SaveTabDialog.jsx';
import { createReadAloud } from './features/readAloud.js';
import { createOfflineReadAloud } from './features/offlineReadAloud.js';
import { completionEntry, finishBoundBook, nextListenBook } from './features/listenQueue.js';
import { openBookFile } from './features/openBook.js';
import { parkRun, unparkRun, ledgerRun } from './features/typingRescue.js';
import { playButtonView } from './features/playButtonMode.js';
import { defaultVoiceForLang, voiceLabel } from './features/piperTts.js';
import { enterFocus, exitFocus, repaintCovers } from './features/focusMode.js';
import { createRecognizer, speechRecognitionSupported } from './features/speechRecognition.js';
import { alignOrResync, speakParams, moveQuality, strictnessOf } from './features/speakAlign.js';
import { speechSession, keepSession, countFillers } from './features/speechLog.js';
import { presentingScorer } from './features/voice/presenting.js';
import { speakingLog, speakingLogName } from './features/speakingBridge.js';
import { shareSpeechLog } from './features/sharedSpeech.js';
import { playWordFx } from './features/wordFx.js';
import VoiceFeedback from './components/VoiceFeedback.jsx';
import { recordClip } from './features/audioRecorder.js';
import { saveAudioClip, clearSession, saveSession, saveTypingRun, saveFocusSession, getAudiobookManifest, entryClips, applySyncedPosition, getPendingSyncConflicts, clearPendingSyncConflicts, addReadSection, getBinding, setBinding, saveLibraryBook, setSelfPresence, loadGlobal, saveGlobal, allFiles, loadFile, saveFile, appendSpeechLog } from './state/storage.js';
import { activitySummary } from './features/activitySummary.js';
import { dockMiniIds } from './features/dockMini.js';
import { cameraOffPatch } from './features/cameraOff.js';
import { shouldKeepAwake, setKeepAwake } from './features/wakeLock.js';
import { ghostIndexAt, raceState, ghostRunFrom, ghostResetReason, ghostAtGoal, goalRace, leadGhostStep } from './features/paceGhost.js';
import { goalTargetIndex } from './engine/goals.js';
import { bookFromOpenedDoc } from './features/trackyreadAdd.js';
import { sectionChecksum } from './document/sectionHash.js';
import { acquireInstance } from './state/singleInstance.js';
import { startVoiceCommands, startClapDetector } from './features/audioControl.js';
import { startMicScope, micScopeSupported } from './features/micScope.js';
import { playLineClick } from './features/clickSound.js';
import { createMetronome } from './features/metronome.js';
import { saveTextToFile, saveBlobToFile } from './features/fileSystem.js';
import { challengeFromHash } from './features/typingChallenge.js';
import { sharedPayload, shareFileName } from './features/shareTarget.js';
import { overlayStep, addressOf } from './features/backNav.js';
import { buildEpub, docChapters } from './features/bionicEpub.js';
const SHARE_INBOX = 'tachyread-share-inbox';
import { buildTabPdf } from './features/exportPdf.js';
import { ambient } from './features/ambient.js';
import { createAttentionMonitor } from './features/webcamAttention.js';
import { createEyeGestureDetector, eyeMappingsUsable, ALL_KINDS } from './features/eyeGestures.js';
import { createHoldPause } from './features/holdPause.js';
import { createHoldScroll, holdScrollOwns } from './features/holdScroll.js';
import { idleStage, avatarOn, avatarFace } from './features/avatarMood.js';
import { publishHandPose } from './features/avatarBus.js';
import { createEyeCue } from './features/eyeCue.js';
import { createGestureMonitor, DEFAULT_HAND_CALIB, DEFAULT_GESTURES, GESTURE_INFO } from './features/handGestures.js';
import { runCommand, actionLabel, matchVoice, matchVoiceRow, COMMANDS, DEFAULT_GESTURE_MAP, DEFAULT_VOICE_COMMANDS, DEFAULT_CLAP_MAP } from './features/commandRegistry.js';
import { createSequenceMatcher } from './features/triggerSequences.js';
import HandCalibrationDialog from './dialogs/HandCalibrationDialog.jsx';
import WebcamCalibrationDialog from './dialogs/WebcamCalibrationDialog.jsx';
import { createAlarm } from './features/alarm.js';
import { t } from './i18n.js';

const WEBCAM_LABEL = {
  starting: t('starting camera…'), watching: t('watching'), away: t('looked away — paused'), drowsy: t('drowsy'),
  unsupported: t('face detection not supported here'), denied: t('camera blocked'), error: t('camera error'), off: '',
};
const HAND_LABEL = {
  starting: t('starting camera…'), watching: t('show a hand'), hand: `${t('hand')} ✋`, 'scroll-up': t('scroll ↑'), 'scroll-down': t('scroll ↓'),
  unsupported: t('hand tracking not supported here'), denied: t('camera blocked'), error: t('camera error'), off: '',
};
import { getSyncProvider, getDriveProfile } from './features/sync/syncProviders.js';
import { backupToProvider, syncWithProvider, syncLibraryWithProvider, syncTypingWithProvider } from './features/sync/syncManager.js';
import { applyTheme, tabThemeName, systemPrefersDark, houseThemeId } from './state/themes.js';
import { ensureFamilyLoaded } from './state/fonts.js';
import './App.css';
import { markDue } from './features/coworkActions.js';
import { getJourneyAi, saveJourneyAi, getNotes, getCrossNotes, getLibraryBook } from './state/storage.js';

// A word at index i starts a new sentence if it's the first word or the previous word ends with
// sentence-terminating punctuation (allowing trailing quotes / brackets). Used by the "first word"
// TTS progress marker.
function isSentenceStart(doc, i) {
  if (i <= 0) return true;
  const prev = doc.words[i - 1] || '';
  return /[.!?…][)"'”’\]]*$/.test(prev);
}

// Status-bar message that fades out after it's been up a while, so the last thing that happened
// doesn't sit there forever. Each new message (tracked by seq, so identical repeats re-trigger)
// snaps back to full opacity and restarts the timer; hovering the bar holds it visible to read.
const STATUS_HOLD_MS = 6000;
// Splash-screen activity line: recent reading volume + week-over-week direction, worded by
// features/activitySummary.js (facts only — no cheering, no guilt). Renders nothing on a quiet
// fortnight or while history is still loading, so the hero never flashes a zero.
function SplashActivity() {
  const [line, setLine] = useState(null);
  useEffect(() => {
    let alive = true;
    allFiles().then((files) => { if (alive) setLine(activitySummary(files)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!line) return null;
  return <p className="splash-activity">{line}</p>;
}

function StatusText({ text, seq }) {
  const [faded, setFaded] = useState(false);
  // Stamp each message with the wall-clock time it appeared, so a glance tells you how long ago the
  // last thing happened. Captured on change (not render) so it doesn't drift.
  const [stamp, setStamp] = useState('');
  useEffect(() => {
    if (!text) { setStamp(''); return undefined; }
    const d = new Date();
    setStamp(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setFaded(false);
    const timer = setTimeout(() => setFaded(true), STATUS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [text, seq]);
  return (
    <span className={`app-status-text${faded ? ' faded' : ''}`}>
      {text && stamp && <span className="app-status-time">{stamp}</span>}
      {text}
    </span>
  );
}

function AppInner() {
  const { state, activeTab: rawActiveTab, hydrateTab, openFiles, openClipboard, openRecent, setStatus, patchSettings, patchTab, openDialog, closeDialog, switchDialog, setActiveTab, setActivePanel, dispatch, updateGlobal, flushReadState, closeAllTabs, closeTab } = useApp();
  // A lazy (restored, not-yet-loaded) tab has no parsed document — treat it as "no active reader"
  // until it hydrates, so nothing downstream touches activeTab.doc before it exists.
  const activeTab = rawActiveTab && !rawActiveTab.lazy ? rawActiveTab : null;
  const isCompact = useIsCompact();
  // Chip mode: face/stats/goal/timer float as transparent draggable chips instead of sitting in the
  // dock. Always on for compact screens; opt-in on desktop via state.global.chipMode.
  const chips = isCompact || !!state.global.chipMode;
  const [mobileView, setMobileView] = useState('rsvp'); // compact-screen single reading view: 'rsvp' | 'lines'
  const [recenterKey, setRecenterKey] = useState(0); // bump to snap the Lines pane back to the current word
  const [bioFeedPos, setBioFeedPos] = useState(() => state.global.bioFeedPos || null); // draggable Biometric Control Feed
  const [controlsCollapsed, setControlsCollapsed] = useState(false); // minimize the bottom dock for text room
  const [settingsQuery, setSettingsQuery] = useState(''); // the Settings window's filter (dialogs/Dialog.jsx)
  const [chromeHidden, setChromeHidden] = useState(false); // mobile: hide menu+tabs above the reader for text room
  const [immersive, setImmersive] = useState(false);
  // Teleprompter: full-screen Lines restyled (huge centred text, black stage, optional mirror for
  // prompter glass). Pair it with Advance by reading aloud so the text follows your voice.
  const [prompter, setPrompter] = useState(null); // null | 'plain' | 'mirror'
  useEffect(() => { if (!immersive) setPrompter(null); }, [immersive]); // reading area fills the whole screen (tiny ⛶ overlay / Esc to exit)
  const immersiveRef = useRef(false);
  immersiveRef.current = immersive;
  const touchRef = useRef(null); // swipe-gesture start point
  const engineRef = useRef(null);
  if (!engineRef.current) engineRef.current = createEngine();
  const playStartIdxRef = useRef(null); // word Play started on (start ramp / resume hold)
  const [playing, setPlaying] = useState(false);
  const [aid, setAid] = useState(null);   // the reading-helper card on screen (components/AidCard.jsx)
  const aidRef = useRef(null);
  aidRef.current = aid;
  const aidSeen = useRef(new Set());      // cards already shown this session (one recap a book, one preview a section)

  // Document language (Application Settings) → speech recognition + TTS voice matching.
  const docLang = getLanguage(state.global.language);
  useEffect(() => { setPreferredLanguage(docLang.bcp); }, [docLang.bcp]);

  // The read-aloud keep-alive is deliberately NOT armed at mount any more. Priming it played the
  // (inaudible) tone on the first tap of every session, and a page that plays audio takes the
  // phone's audio focus — so merely opening the app ducked whatever you were listening to, even
  // if you never used read-aloud. It is now armed only when read-aloud actually starts
  // (startMediaSession plays within the toggle's user activation, and re-arms if that is refused).

  // Live reading-mode detection: every advancement notes its input source; the chip in the
  // controls bar shows how the app currently thinks you're reading (see engine/readingMode.js).
  // Idle grace (AFK guard) as a live ref, so the tracker's active-time cap and the mode chip's
  // idle window both follow the Application Settings value without rebuilding anything.
  const graceMsRef = useRef(60000);
  graceMsRef.current = idleGraceMs(state.global);
  const modeDetRef = useRef(null);
  if (!modeDetRef.current) modeDetRef.current = createModeDetector(() => graceMsRef.current);
  const [readingMode, setReadingMode] = useState('idle');
  const [modeIdleFrac, setModeIdleFrac] = useState(null); // 1→0 as a stepping mode drains to idle
  // Draggable floating-chip positions (seeded from the last-saved spot; persisted on drop).
  const [facePos, setFacePos] = useState(() => state.global.mobileFacePos || null);
  const [statsPos, setStatsPos] = useState(() => state.global.mobileStatsPos || null);
  const [goalPos, setGoalPos] = useState(() => state.global.mobileGoalPos || null);
  // The saved spots arrive after the first render (settings load asynchronously), so the seeds above
  // are empty on a fresh page: take each spot when it arrives. Without this every chip was back at
  // its default place after a reload.
  useEffect(() => { if (state.global.mobileFacePos) setFacePos(state.global.mobileFacePos); }, [state.global.mobileFacePos]);
  useEffect(() => { if (state.global.mobileStatsPos) setStatsPos(state.global.mobileStatsPos); }, [state.global.mobileStatsPos]);
  useEffect(() => { if (state.global.mobileGoalPos) setGoalPos(state.global.mobileGoalPos); }, [state.global.mobileGoalPos]);
  // Epoch-ms the read-aloud auto-stop fires (0 = none), so the timer chip can count down.
  const [autoStopAt, setAutoStopAt] = useState(0);
  // Scroll-to-read: the SETTING persists across sessions; CREDITING is gated by `scrollArmed`,
  // which starts off so a boot's session-restore scroll (or a fresh document's initial scroll)
  // can never count as reading. The gate re-arms a moment later, aligned to the current word.
  const [scrollArmed, setScrollArmed] = useState(false);
  const scrollActive = !!state.global.scrollAdvances && scrollArmed;
  const scrollBootRef = useRef(true);
  useEffect(() => {
    if (!state.globalHydrated) return undefined;
    if (!state.global.scrollAdvances) { setScrollArmed(false); scrollBootRef.current = false; return undefined; }
    if (!scrollBootRef.current) { setScrollArmed(true); return undefined; } // a live toggle is a real gesture — arm now
    // Booted with it on: let the restore scroll settle, snap to the current word, then arm.
    scrollBootRef.current = false;
    const t2 = { current: 0 };
    const t1 = setTimeout(() => {
      kbdRef.current.jumpToCurrent?.();
      t2.current = setTimeout(() => {
        setScrollArmed(true);
        setStatus(`📜 ${t('Scroll-to-read re-armed — view aligned to your current word.')}`);
      }, 700); // the jump's own scroll must not be credited either
    }, 2500);
    return () => { clearTimeout(t1); clearTimeout(t2.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.globalHydrated, state.global.scrollAdvances]);
  // Opening a document mid-session drops the gate and re-arms the same way.
  useEffect(() => {
    const timers = { t1: 0, t2: 0 };
    const onOpened = () => {
      setScrollArmed(false);
      clearTimeout(timers.t1); clearTimeout(timers.t2);
      timers.t1 = setTimeout(() => {
        if (!scrollPrefRef.current) return; // setting off — stay off
        kbdRef.current.jumpToCurrent?.();
        timers.t2 = setTimeout(() => setScrollArmed(true), 700);
      }, 2000);
    };
    window.addEventListener('tachyread-doc-opened', onOpened);
    return () => { window.removeEventListener('tachyread-doc-opened', onOpened); clearTimeout(timers.t1); clearTimeout(timers.t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const scrollPrefRef = useRef(false);
  scrollPrefRef.current = !!state.global.scrollAdvances;
  // Live ACTIVE flag for closures (Space keydown) that would otherwise read a stale value.
  const scrollAdvancesRef = useRef(false);
  scrollAdvancesRef.current = scrollActive;

  // When the active tab is a lazy placeholder (e.g. selected via a restored tab strip, or auto-
  // selected after closing another tab), build its document on demand.
  useEffect(() => {
    if (rawActiveTab?.lazy) hydrateTab(rawActiveTab.id);
  }, [rawActiveTab?.id, rawActiveTab?.lazy, hydrateTab]);

  // Incognito: a live ref so the move-recording paths read the current value without re-subscribing.
  const incognitoRef = useRef(state.incognito);
  incognitoRef.current = state.incognito;
  // The pointer moving over the text is evidence of reading: tell the tracker once it has
  // travelled far enough (Settings → Reading guard). The tracker decides what that is worth.
  const attnTracker = state.global.attnCredit === false ? null : activeTab?.tracker;
  const attnMinPx = Math.max(5, Math.min(500, Number(state.global.attnMinPx) || 40));
  useEffect(() => {
    if (!attnTracker) return undefined;
    let far = 0, last = null;
    const on = (e) => {
      if (!e.target.closest?.('.main-area')) { last = null; return; }
      // One movement = continuous travel (events under 0.4 s apart); slow drift and jitter never add up.
      if (last && e.timeStamp - last[2] < 400) far += Math.abs(e.clientX - last[0]) + Math.abs(e.clientY - last[1]); else far = 0;
      last = [e.clientX, e.clientY, e.timeStamp];
      if (far < attnMinPx) return;
      far = 0;
      if (!incognitoRef.current) attnTracker.noteAttention(Date.now());
    };
    document.addEventListener('pointermove', on, { passive: true });
    return () => document.removeEventListener('pointermove', on);
  }, [attnTracker, attnMinPx]);
  const prevIncog = useRef(state.incognito);
  useEffect(() => {
    if (prevIncog.current === state.incognito) return;
    prevIncog.current = state.incognito;
    setStatus(state.incognito
      ? `🕶 ${t('Incognito on — nothing is being recorded; your reading history is untouched.')}`
      : t('Incognito off — your place was rewound and tracking resumed. Nothing was saved.'));
  }, [state.incognito, setStatus]);
  const [dragOver, setDragOver] = useState(false);
  const [closing, setClosing] = useState(null); // null | 'disconnect' | 'shutdown'
  const [goalKills, setGoalKills] = useState([]); // session-only killfeed of completed goals
  const onGoalComplete = useCallback((label) => {
    setGoalKills((k) => [...k, { label, time: fmtTime(Date.now(), true) }]);
    publishHandPose({ emoji: '🎉', ts: Date.now(), cheer: true }); // the avatar cheers
  }, []);
  // Typing challenge from a #challenge= link: the drill to type and the sender's speed to beat.
  const [challenge, setChallenge] = useState(null);
  const [pendingChallenge, setPendingChallenge] = useState(() => challengeFromHash(window.location.hash));
  const [typingRuns, setTypingRuns] = useState([]); // session killfeed of completed typing runs
  const typingSyncTimer = useRef(null);
  const onSaveTypingRun = useCallback((run0) => {
    const run = incognitoRef.current ? { ...run0, span: undefined } : run0; // incognito keeps no trace of what was read
    setTypingRuns((r) => [...r, run]);
    parkRun(run);
    saveTypingRun(run).then(() => {
      unparkRun(run.ts); sessionEnded();
      // To the cloud a little after the last run of a burst, so the other devices have it.
      clearTimeout(typingSyncTimer.current);
      typingSyncTimer.current = setTimeout(() => { if (stateGlobalRef.current.sync?.auto) syncTypingWithProvider({ silent: true }).catch(() => {}); }, 20000);
    }).catch((e) => setStatus(t('Couldn’t save that typing run: {error}', { error: e?.message || e })));
    ledgerRun(run);
  }, []);
  // Typed-through book text counts as read (tagged as typing: no pace or efficiency credit), fills
  // the Lines area the way a deliberate forward read does, and is written out at once.
  const creditTyped = (tab, from, to) => {
    if (!tab?.tracker || !(to > from) || incognitoRef.current) return;
    tab.tracker.markRangeRead(from, to, 'typing');
    const l1 = getLineIndex(tab.doc, Math.min(to, tab.doc.words.length - 1));
    for (let li = getLineIndex(tab.doc, from); li < l1; li++) { tab.sessionLinesRead.add(li); tab.readLinesAllTime.add(li); }
    // Fresh Set identities: the row memo compares these by reference.
    tab.sessionLinesRead = new Set(tab.sessionLinesRead);
    tab.readLinesAllTime = new Set(tab.readLinesAllTime);
    flushReadState(tab);
  };
  const [planState, setPlanState] = useState(null); // running typing plan: { plan, step, set } | null
  const planStateRef = useRef(null);
  const setPlan = useCallback((ps) => { planStateRef.current = ps; setPlanState(ps); }, []);
  const [showFootnote, setShowFootnote] = useState(false);
  // Comfort/calibration: voluntary-break trigger token, and a rolling log of recent comprehension
  // outcomes (1 = passed an adaptive probe, 0 = missed) that feeds the fatigue estimate.
  const [breakSignal, setBreakSignal] = useState(0);
  const probeScoresRef = useRef([]);
  // Peek: preview a line without moving the reading position. The Lines pane scrolls to it (list
  // view) or shows it in the bottom zone (split view), reverting once normal reading resumes.
  const [peek, setPeek] = useState({ line: -1, token: 0 });
  const [scrollCmd, setScrollCmd] = useState(null); // scroll-mode nav command for LinePane {token, kind}
  // Cross-device position conflicts surfaced by a progress-sync merge (see importProgressData) —
  // the newest position was applied; this modal lets the user override per book.
  const [syncConflicts, setSyncConflicts] = useState(null);
  useEffect(() => {
    // Manual "Restore from sync" reloads right after import, so conflicts are also persisted —
    // re-raise any pending ones here, then listen for live ones (auto boot-sync doesn't reload).
    getPendingSyncConflicts().then((c) => { if (c.length) setSyncConflicts((prev) => [...(prev || []), ...c]); }).catch(() => {});
    const onConf = (e) => setSyncConflicts((prev) => [...(prev || []), ...(e.detail || [])]);
    window.addEventListener('tachyread-sync-conflicts', onConf);
    return () => window.removeEventListener('tachyread-sync-conflicts', onConf);
  }, []);
  // A book read aloud in SpeechImprover moved on (sharedReading.js): an open tab follows, or its
  // in-memory place would be saved over the move.
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;
  useEffect(() => {
    const onMoved = (e) => {
      const { checksum, wordIndex } = e.detail || {};
      const tab = tabsRef.current.find((tt) => (tt.lazy ? tt.settings?.contentChecksum : tt.doc?.contentChecksum) === checksum);
      if (tab && !tab.lazy) patchSettings(tab.id, { wordIndex });
    };
    window.addEventListener('tachyread-position-moved', onMoved);
    return () => window.removeEventListener('tachyread-position-moved', onMoved);
  }, [patchSettings]);
  function dismissSyncConflicts() {
    setSyncConflicts(null);
    clearPendingSyncConflicts().catch(() => {});
  }
  async function resolveSyncConflict(c, useOther) {
    const pos = useOther ? c.other.pos : c.applied.pos;
    await applySyncedPosition(c.checksum, pos, state.global.deviceName || '');
    const tab = state.tabs.find((tt) => (tt.lazy ? tt.settings?.contentChecksum : tt.doc?.contentChecksum) === c.checksum);
    if (tab && !tab.lazy) patchSettings(tab.id, { wordIndex: pos });
    setSyncConflicts((list) => {
      const n = (list || []).filter((x) => x !== c);
      if (!n.length) clearPendingSyncConflicts().catch(() => {});
      return n.length ? n : null;
    });
  }
  const [tocFlash, setTocFlash] = useState({ index: -1, token: 0 });
  const peekToLine = useCallback((line) => setPeek((s) => ({ line, token: s.token + 1 })), []);
  const clearPeek = useCallback(() => setPeek((s) => (s.line < 0 ? s : { line: -1, token: s.token + 1 })), []);
  // Revert any active peek once the reader actually moves or starts playing.
  useEffect(() => { clearPeek(); }, [activeTab?.settings.wordIndex, playing, clearPeek]);
  const onTocIcon = useCallback((index) => {
    if (!state.showToc) dispatch({ type: 'TOGGLE_TOC' });
    setTocFlash((s) => ({ index, token: s.token + 1 }));
  }, [dispatch, state.showToc]);

  // A pause is not idleness: when playback stops (a key, a voice command, the look-away guard, a
  // break, the end of the text) that counts as activity, so the idle countdown starts at the pause
  // instead of having already run out (the avatar used to fall asleep the instant a hands-free pause
  // landed). Declared before the poll below so its first reading already sees it.
  const wasPlaying = useRef(false);
  useEffect(() => { if (wasPlaying.current && !playing) modeDetRef.current?.touch?.(); wasPlaying.current = playing; }, [playing]);
  // Poll the mode detector (1 Hz + immediately on state flips) into a stable string for the chip,
  // plus the time-until-idle fraction that drives the chip's countdown underline (null when the
  // mode is idle / a live override like auto/TTS/peek, which don't drain to idle).
  useEffect(() => {
    const listening = playing && !!activeTab?.settings.readAloud;
    const peeking = peek.line >= 0;
    const compute = () => {
      const m = modeDetRef.current.current({ playing, listening, peeking });
      setReadingMode(m);
      const at = ['idle', 'auto', 'listen', 'peek'].includes(m) ? null : modeDetRef.current.idleAt();
      setModeIdleFrac(at ? Math.max(0, Math.min(1, (at - Date.now()) / graceMsRef.current)) : null);
    };
    compute();
    const id = setInterval(compute, 1000);
    return () => clearInterval(id);
  }, [playing, activeTab?.settings.readAloud, peek.line]);
  // ANY in-tab activity holds off idle — clicks, keys, wheel ticks, scrolls, touches — not just
  // advancing a word. Throttled to 1/s; feeds the detector's keep-alive only (no mode vote, and
  // deliberately NOT the reading tracker's active-time clock, which would inflate WPM).
  useEffect(() => {
    let last = 0;
    const touch = () => {
      const now = Date.now();
      if (now - last < 1000) return;
      last = now;
      modeDetRef.current?.touch?.(now);
    };
    const evs = ['pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    for (const e of evs) window.addEventListener(e, touch, { passive: true, capture: true });
    return () => { for (const e of evs) window.removeEventListener(e, touch, { capture: true }); };
  }, []);
  // Blur-when-idle: an AFK screen on the same window as the guard that stops crediting active time,
  // so scroll reading can't quietly run on through uncounted minutes. Its own timer rather than the
  // reading-mode chip, because a keep-alive event holds off idle WITHOUT voting a new mode — the
  // chip can still read 'idle' right after you touch something, which would re-blur instantly.
  const [idleTimedOut, setIdleTimedOut] = useState(false);
  // Derived, so turning the option off never has to reset the timer's state.
  const idleBlurred = !!state.global.blurWhenIdle && idleTimedOut;
  useEffect(() => {
    if (!state.global.blurWhenIdle) return undefined;
    const graceMs = idleGraceMs(state.global);
    let timer = setTimeout(() => setIdleTimedOut(true), graceMs);
    const wake = () => {
      setIdleTimedOut(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdleTimedOut(true), graceMs);
    };
    // Same events as the mode detector's keep-alive, so the veil and the AFK guard agree on what
    // "still here" means. Deliberately not pointermove: a jittering mouse is not reading.
    const evs = ['pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    for (const e of evs) window.addEventListener(e, wake, { passive: true, capture: true });
    return () => { clearTimeout(timer); for (const e of evs) window.removeEventListener(e, wake, { capture: true }); };
  }, [state.global.blurWhenIdle, state.global.idleGraceSecs]);

  // ── Pace ghost (manual reading) ──────────────────────────────────────────────────────────────
  // A marker walking the text at the tab's WPM so there's something to race while YOU drive the
  // position. Auto-play already moves at that speed, so a run only exists while playback is off.
  // The run is two numbers (where + when it started); the position is derived per tick, so nothing
  // drifts and a re-render can't advance it.
  const [ghostRun, setGhostRun] = useState(null);
  const [ghostIdx, setGhostIdx] = useState(null);
  // Scroll-mode LEAD ghost (setting scrollGhost): a guide running ahead of your scrolled word,
  // restarted by every forward scroll, kept going while you don't scroll (features/paceGhost.js).
  const leadGhost = scrollActive && !!activeTab?.settings.scrollGhost;
  const ghostOn = !!activeTab?.settings.paceGhost || leadGhost;
  const leadLastRef = useRef(null);
  const ghostWpm = activeTab?.settings.wpm || 250;
  const ghostTotal = activeTab?.doc?.words?.length || 0;
  const resetGhost = useCallback(() => {
    const wi = activeTabRef.current?.settings?.wordIndex || 0;
    setGhostRun(ghostRunFrom(wi, Date.now()));
    setGhostIdx(wi);
  }, []);
  // Start / tear down a run. Playing hands the pace back to auto-play; idle means you stopped.
  useEffect(() => {
    if (!ghostOn || !activeTab) { setGhostRun(null); setGhostIdx(null); return undefined; }
    // The lead ghost keeps running while you're still (you're following it), so idle doesn't end it.
    const reason = ghostResetReason({ playing, idle: !leadGhost && readingMode === 'idle' });
    if (reason) { setGhostRun(null); setGhostIdx(null); return undefined; }
    if (!ghostRun) resetGhost();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghostOn, leadGhost, playing, readingMode, activeTab?.id]);
  // With a goal set, its target is the race's FINISH LINE: the ghost stops there instead of
  // wandering off, so "who gets to the goal first" is a real question rather than a moving one.
  const ghostGoalTarget = useMemo(() => {
    const g = activeTab?.settings?.goal;
    if (!ghostOn || !activeTab || !g || g.type === 'None') return null;
    try { return goalTargetIndex(activeTab, g)?.index ?? null; } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghostOn, activeTab?.settings?.goal, activeTab?.settings?.wordIndex, activeTab?.id]);
  const ghostGoalRef = useRef(null);
  ghostGoalRef.current = ghostGoalTarget;

  // Walk it. 250ms is smooth for a word marker and costs one multiply per tick.
  useEffect(() => {
    if (!ghostOn || !ghostRun) return undefined;
    const step = () => {
      if (leadGhost) {
        const wi = activeTabRef.current?.settings?.wordIndex || 0;
        const r = leadGhostStep({ run: ghostRun, readerIdx: wi, lastReaderIdx: leadLastRef.current, now: Date.now(), wpm: ghostWpm, totalWords: ghostTotal });
        leadLastRef.current = wi;
        if (r.reset) { resetGhost(); return; }
        setGhostIdx(r.idx);
        return;
      }
      const raw = ghostIndexAt({ ...ghostRun, now: Date.now(), wpm: ghostWpm, totalWords: ghostTotal });
      const idx = ghostAtGoal(raw, ghostGoalRef.current)?.idx ?? raw;
      setGhostIdx(idx);
      // A jump (chapter skip, search hit, big rewind) makes the comparison meaningless — restart
      // level with the reader rather than showing a nonsense lead.
      const wi = activeTabRef.current?.settings?.wordIndex || 0;
      // Skip the jump check once the ghost is parked on the goal — a big remaining gap there is the
      // race being lost, not a navigation jump, and restarting would erase the result.
      const parked = ghostGoalRef.current != null && idx >= ghostGoalRef.current;
      if (!parked && ghostResetReason({ readerIdx: wi, ghostIdx: idx }) === 'jump') resetGhost();
    };
    step();
    const timer = setInterval(step, 250);
    return () => clearInterval(timer);
  }, [ghostOn, leadGhost, ghostRun, ghostWpm, ghostTotal, resetGhost]);
  // A guide isn't a race — no ahead/behind readout while the lead ghost is on.
  const ghostRace = ghostOn && !leadGhost && ghostIdx != null ? raceState(activeTab?.settings.wordIndex ?? 0, ghostIdx) : null;
  // Goal verdict: reader's MEASURED pace against the ghost's SET pace, both to the goal target.
  const ghostGoal = ghostOn && ghostIdx != null && ghostGoalTarget != null
    ? goalRace({
      readerIdx: activeTab?.settings.wordIndex ?? 0,
      ghostIdx,
      targetIdx: ghostGoalTarget,
      readerWpm: (activeTab?.tracker && (activeTab.tracker.recentWpm() || activeTab.tracker.sessionWpm())) || 0,
      ghostWpm,
    })
    : null;

  // Keep the screen awake while something is running that you aren't touching the screen for.
  // Reconciled on every change (the helper is idempotent) and released when the app unmounts.
  useEffect(() => {
    setKeepAwake(shouldKeepAwake({
      enabled: state.global.keepAwake !== false,
      playing,
      readAloud: !!activeTab?.settings?.readAloud,
      recording: !!state.global.narrationRecording,
    }));
  }, [state.global.keepAwake, playing, activeTab?.settings?.readAloud, state.global.narrationRecording]);
  useEffect(() => () => setKeepAwake(false), []);
  // While the reader is running, background sync waits (house standard 34): nothing pulled from
  // another device lands mid-read. The screen is kept awake above, by this app's own setting.
  useEffect(() => {
    if (!playing) return undefined;
    const cloud = window.appFont?.cloud;
    return cloud?.hold ? cloud.hold('reading', { awake: false }) : undefined;
  }, [playing]);

  const [paneWidths, setPaneWidths] = useState({ toc: 320, dash: 260, rsvp: 420, source: 380 });
  const resizePane = (id, w) => setPaneWidths((prev) => ({ ...prev, [id]: w }));
  // Panels out of their usual place: floating windows and slide-ins, and where the tabs and the
  // controls sit (features/panePlace.js). Desktop only, kept on this device.
  const [places, setPlaces] = useState(loadPlaces);
  const onPlace = useCallback((id, patch) => setPlaces((p) => { const n = id == null ? cleanPlaces(patch) : setPlace(p, id, patch); savePlaces(n); return n; }), []);
  const [gridKey, setGridKey] = useState(0); // a saved layout picked from the menu: the grid starts over from storage
  const [arranging, setArranging] = useState(false); // desktop: the panes wear tiles to drag into a new layout (PaneGrid)
  // Filled by the Lines pane: page(dir) → the top/bottom currently-visible line index (excluding
  // blurred / unrevealed lines). Drives the PgUp/PgDn buttons + keys.
  const linesVisibleRef = useRef(null);
  const dialogSlotRef = useRef(null); // mount point (inside .content-area) a docked dialog tab portals into
  const kbdRef = useRef({}); // latest context for the mount-once global key handler (refreshed each render)
  const lastDownRef = useRef(null); // where the pointer last went down: what the browser scrolls with the arrow keys
  const recognizerRef = useRef(null);
  const speakRef = useRef(null);      // latest tab + stepWord for the long-lived recogniser callbacks
  const speechSessRef = useRef(null);  // the reading-aloud session being logged (VoiceFeedback feeds it voice scores)
  const presentingRef = useRef(null);  // …and its face-camera presenting scorer (the attention monitor feeds it frames)
  const spokenWordsRef = useRef(0);   // words advanced by reading aloud this session → live pace
  // What the reading-aloud card shows: recogniser status/error, the phrase heard, the last move.
  const [speakInfo, setSpeakInfo] = useState({});
  const audioRecRef = useRef({ rec: null, lineIndex: -1 });
  const audioCtrlRef = useRef(null);
  const clapRef = useRef(null);
  const micScopeRef = useRef(null);
  const [micScope, setMicScope] = useState(null); // live mic analyser for the oscilloscope (or null)
  // Read-aloud (integrated TTS) plumbing.
  const activeTabRef = useRef(null);
  activeTabRef.current = activeTab;
  const stateGlobalRef = useRef(state.global);
  stateGlobalRef.current = state.global;
  const readAloudRef = useRef(null);
  const readAloudModeRef = useRef(null); // false = native Web Speech, true = offline Piper
  const [ttsStatus, setTtsStatus] = useState('idle'); // offline read-aloud state: idle | playing | native | error
  const [abCoverage, setAbCoverage] = useState(null); // { pct, generated, total } audiobook coverage of the active doc
  // Live read-aloud speed (0.5–2.0), read via a ref so the driver closures always see the latest.
  const ttsSpeedRef = useRef(1);
  ttsSpeedRef.current = Math.max(0.5, Math.min(2, state.global.ttsSpeed || 1));
  // Set when the user manually navigates during read-aloud, so speech resyncs to the new spot.
  // NOT set on read-aloud's own boundary advances — that distinction is what stops each sentence
  // from being cancelled and re-spoken (the "reads every sentence twice" bug).
  const ttsNavResyncRef = useRef(false);
  const metronomeRef = useRef(null); // rhythmic auditory pace cue (Web Audio)

  // Run proper-name detection lazily when enabled on a tab (it's opt-in due to memory cost). If the
  // wizard located a cast list (properNameSeed), build precisely from that; otherwise fall back to
  // the blind capitalisation heuristic.
  useEffect(() => {
    if (!activeTab?.settings.enableProperNames) return;
    const doc = activeTab.doc;
    if (doc.properNames && doc.properNames.size > 0) return;
    const seed = activeTab.settings.properNameSeed;
    if (seed && seed.length) doc.properNames = buildProperNamesFromList(doc, seed);
    else detectProperNames(doc);
    // Nudge a re-render so the line pane / RSVP engine pick up the new Map.
    patchTab(activeTab.id, { _propNamesGen: (activeTab._propNamesGen || 0) + 1 });
    // eslint-disable-next-line
  }, [activeTab?.id, activeTab?.settings.enableProperNames, activeTab?.settings.properNameSeed]);

  // Apply the active tab's theme (one of ~30 named palettes) via CSS custom properties.
  // Falls back to the legacy darkMode flag, then to the device's light/dark setting (tabThemeName).
  const [sysDark, setSysDark] = useState(() => systemPrefersDark());
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setSysDark(!!q?.matches);
    q?.addEventListener?.('change', on);
    return () => q?.removeEventListener?.('change', on);
  }, []);
  useEffect(() => {
    const name = tabThemeName(activeTab?.settings, sysDark);
    applyTheme(name, state.global.defaultSerifFamily, state.global.defaultSansFamily);
    // Keep font.js's per-app theme (its own notices, the --t-* palette) in step with the active tab.
    window.appFont?.setTheme?.(activeTab?.settings?.themeName ? houseThemeId(name) : 'system');
  }, [
    sysDark,
    activeTab?.settings?.themeName,
    activeTab?.settings?.darkMode,
    state.global.defaultSerifFamily,
    state.global.defaultSansFamily,
  ]);

  // Make sure the configured reading fonts are actually loadable. Bundled families register their
  // own @font-face (and only fetch the woff2 when rendered); a Google family is fetched from the CDN
  // only when the user has opted in (state.global.enableGoogleFonts).
  useEffect(() => {
    const en = !!state.global.enableGoogleFonts;
    ensureFamilyLoaded(state.global.defaultSerifFamily, en);
    ensureFamilyLoaded(state.global.defaultSansFamily, en);
  }, [state.global.defaultSerifFamily, state.global.defaultSansFamily, state.global.enableGoogleFonts]);

  // Pause visual playback and stop counting reading time while the tab is hidden (the user is
  // doing something else). Read-aloud is EXEMPT: it's audio, so it should keep playing with the
  // screen off / phone locked (a Media Session keeps it alive — see the read-aloud effect).
  useEffect(() => {
    function onVis() {
      const hidden = document.visibilityState === 'hidden';
      const listening = !!activeTab?.settings?.readAloud;
      if (hidden && !listening) {
        setPlaying(false);
        cancelSpeech();
      } else if (hidden && listening) {
        // Screen locking / tab hiding tends to pause the keep-alive audio — re-kick it so the
        // audio session (and thus background speech) survives.
        nudgeMediaKeepAlive();
      }
      // While listening, keep crediting the words TTS reads out — they're being consumed even
      // with the screen off. Otherwise pause time accounting for the backgrounded tab.
      activeTab?.tracker?.setHidden(hidden && !listening);
    }
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [activeTab]);

  // Per-section reading timestamps for the TOC: record when each section was first reached
  // (started) and when it became fully read (completed). Polled so it's independent of whether
  // the TOC pane is open; only writes when something actually changes.
  useEffect(() => {
    if (!activeTab) return;
    const id = setInterval(() => {
      if (incognitoRef.current) return; // incognito: don't record per-section reading timestamps
      const tab = activeTabRef.current;
      if (!tab?.tracker) return;
      const entries = getTocEntries(tab);
      if (!entries.length) return;
      const total = tab.doc.words.length || 1;
      const wi = tab.settings.wordIndex;
      const stats = { ...(tab.settings.tocReadStats || {}) };
      let changed = false;
      // started: deepest section the cursor is currently inside
      let curStart = null;
      for (const e of entries) { if (e.wordIndex <= wi) curStart = e.wordIndex; else break; }
      if (curStart != null && !stats[curStart]?.started) {
        stats[curStart] = { ...(stats[curStart] || {}), started: Date.now() };
        changed = true;
      }
      // completed: any section now fully read
      entries.forEach((e, i) => {
        const span = sectionSpan(entries, i, total);
        const rs = tab.tracker.rangeStats(span.start, span.end);
        if (rs.readFrac >= 0.999 && !stats[e.wordIndex]?.completed) {
          stats[e.wordIndex] = { ...(stats[e.wordIndex] || {}), started: stats[e.wordIndex]?.started || Date.now(), completed: Date.now() };
          changed = true;
          // Fingerprint the finished section's content so a successive edition can recognize it.
          const hash = sectionChecksum(tab.doc.words, span.start, span.end);
          if (hash) {
            addReadSection(hash, { title: e.title, words: span.end - span.start, file: tab.doc.fileName });
            // Hub session ledger (house standard 25): one 'read' per finished section; the section's
            // fingerprint is the id, so re-reading it never counts twice. Amount: 1 per ~2,500 words.
            window.appFont?.logSession?.({ kind: 'read', amount: Math.max(1, Math.round((span.end - span.start) / 2500)), id: `section:${hash}` });
          }
        }
      });
      if (changed) patchSettings(tab.id, { tocReadStats: stats });
    }, 2500);
    return () => clearInterval(id);
    // eslint-disable-next-line
  }, [activeTab?.id]);

  // Surprisal-weighted dwell: per-word time weights (mean-normalized so average pace is preserved).
  // Recomputed only when the doc or the setting changes; the driver multiplies each word's duration by it.
  const surprisalWeights = useMemo(
    () => (activeTab?.settings.surprisalDwell && activeTab.doc
      ? computeSurprisalWeights(activeTab.doc.words, activeTab.settings.surprisalStrength ?? 1)
      : null),
    [activeTab?.doc, activeTab?.settings.surprisalDwell, activeTab?.settings.surprisalStrength],
  );

  // RSVP playback driver. Reschedules on each settings.wordIndex change while playing.
  // When read-aloud is on, speech drives advancement instead of this timer (see below).
  useEffect(() => {
    if (!activeTab || !playing || activeTab.settings.readAloud || activeTab.settings.typing?.enabled) {
      engineRef.current.cancel();
      playStartIdxRef.current = null; // next Play ramps in again
      return;
    }
    const { doc, settings } = activeTab;
    const idx = settings.wordIndex;
    if (idx >= doc.words.length - 1) {
      engineRef.current.pause();
      setPlaying(false);
      return;
    }
    // Phrase chunking: a flash of n words lasts as long as those words would one by one.
    const n = chunkLen(doc.words, idx, Math.max(1, Math.min(3, settings.rsvpChunk || 1)), (i) => getLineIndex(doc, i));
    let wordsMs = 0;
    for (let i = idx; i < idx + n; i++) {
      const word = doc.words[i];
      const lineIdx = getLineIndex(doc, i);
      const nextLine = i + 1 < doc.words.length ? getLineIndex(doc, i + 1) : lineIdx;
      const atLineEnd = nextLine !== lineIdx;
      const isHF = doc.headerFooterLines.has(lineIdx);
      // Paragraph end = sentence end + next line is empty
      const atParaEnd =
        atLineEnd && nextLine < doc.lines.length && doc.lines[nextLine].isEmpty;
      const isProperName = doc.properNames?.has?.((word || '').toLowerCase().replace(/[^\p{L}\p{N}]+$/u, ''));
      wordsMs += wordDurationMs(word, settings, isProperName, isHF, atParaEnd, atLineEnd) * (surprisalWeights ? (surprisalWeights[i] || 1) : 1);
    }
    // Start ramp + resume hold: the first words after Play ease in, and the word you resume on
    // stays up a beat longer so the eye can find it.
    if (playStartIdxRef.current == null) playStartIdxRef.current = idx;
    const since = idx - playStartIdxRef.current;
    const ramp = settings.rsvpRamp === false ? 1 : rampFactor(since);
    const hold = since === 0 ? (settings.rsvpResumeHoldMs ?? 300) : 0;
    // Optional sinusoidal breathing: pace speeds up and slows down around the setpoint so the eye
    // gets brief rests. Averages to 1 over a cycle, so the mean WPM is unchanged. Divides the delay
    // (higher effective WPM = shorter gap).
    let wave = 1;
    if (settings.wpmWave) {
      const depth = Math.max(0, Math.min(0.6, settings.wpmWaveDepth ?? 0.25));
      const period = Math.max(4, settings.wpmWavePeriodSec || 18);
      wave = 1 + depth * Math.sin((Date.now() / 1000) * (2 * Math.PI / period));
    }
    const ms = (wordsMs / wave) / ramp + hold;

    engineRef.current.scheduleNext(ms, () => {
      stepWord(n);
    });
    return () => engineRef.current.cancel();
    // eslint-disable-next-line
  }, [activeTab?.settings.wordIndex, playing, activeTab?.id, activeTab?.settings.readAloud, activeTab?.settings.typing?.enabled]);

  // Read-aloud driver: while playing + readAloud, speak forward from the current position and
  // advance the reading index in sync via boundary events (counts as reading at the spoken
  // pace). Manual line/word jumps resync the speech to wherever you moved.
  function ttsSetIndex(wi) {
    const tab = activeTabRef.current;
    if (!tab) return;
    const cur = tab.settings.wordIndex;
    if (wi === cur) return;
    const inc = incognitoRef.current;
    if (!inc) tab.tracker?.recordMove(cur, wi, Date.now(), 'listen');
    const prevLine = getLineIndex(tab.doc, cur);
    const newLine = getLineIndex(tab.doc, wi);
    if (!inc && wi > cur && newLine !== prevLine) {
      tab.sessionLinesRead.add(prevLine);
      tab.readLinesAllTime.add(prevLine);
    }
    patchSettings(tab.id, { wordIndex: wi });
  }

  // Listen mode (global.listenQueue): at the end of a book, record the finish the Book Finished popup
  // would have recorded and carry on with the next book of that queue this device can open — pocket
  // listening without touching the screen. Off, or nothing left → read-aloud just stops. The driver
  // keeps the first render's onEnd, so it calls through a ref to the current closure.
  const pendingListenRef = useRef(false);
  const listenNextRef = useRef(null);
  // finish: record the completion (the book ended) — false for a lock-screen skip to the next /
  // previous (dir) book, which only changes books.
  listenNextRef.current = async function listenNext({ finish = true, dir = 1 } = {}) {
    const tab = activeTabRef.current;
    const cs = tab?.doc?.contentChecksum;
    if (!cs) return false;
    if (finish) {
      patchSettings(tab.id, { completions: [...(tab.settings.completions || []), completionEntry(tab.tracker)] });
      await finishBoundBook(cs).catch(() => {});
      publishHandPose({ emoji: '📗', ts: Date.now(), cheer: true }); // a book finished: the avatar cheers
    }
    const n = await nextListenBook(stateGlobalRef.current.listenQueue, cs, [], { dir }).catch(() => null);
    if (!n) { setStatus(`🎧 ${finish ? t('Queue finished — nothing more to listen to on this device.') : t('No other book of this queue is on this device.')}`); return false; }
    pendingListenRef.current = true;
    const r = await openBookFile({ cs: n.cs, name: n.book.title, dirs: n.dirs, openRecent, openFiles }).catch((e) => ({ ok: false, msg: e?.message || String(e) }));
    if (!r.ok) { pendingListenRef.current = false; setStatus(r.msg); return false; }
    closeTab(tab.id);
    const title = n.book.title;
    setStatus(`🎧 ${finish ? t('Up next: {title}', { title }) : dir > 0 ? t('Skipped ahead to: {title}', { title }) : t('Back to: {title}', { title })}`);
    return true;
  };
  // Lock-screen skips while listening through a queue: next/previous CHUNK (the narration unit);
  // past the last chunk counts as the book's end.
  const skipChunkRef = useRef(null);
  skipChunkRef.current = (dir) => {
    const tab = activeTabRef.current;
    if (!tab?.doc) return;
    const chunks = audiobookChunks(tab.doc);
    const idx = tab.settings.wordIndex || 0;
    const i = chunks.findIndex((c) => c.endWordIndex >= idx);
    const target = chunks[(i < 0 ? chunks.length : i) + dir];
    if (target) jumpWord(target.startWordIndex);
    else if (dir > 0) onReadAloudEnd();
    else jumpWord(0);
  };
  const onReadAloudEnd = () => {
    if (!stateGlobalRef.current.listenQueue) { setPlaying(false); return; }
    listenNextRef.current().then((ok) => { if (!ok) setPlaying(false); });
  };
  // The voice failed several times in a row (features/readAloud.js MAX_FAILS) and the driver has
  // stopped. Not an end: no finish is recorded and the listen queue does not move on.
  const onReadAloudFail = (error) => {
    setPlaying(false);
    setStatus(t('Read-aloud stopped: the voice is not working ({error}). Your place is kept.', { error: error || 'error' }));
  };
  // The next book's tab is active (and hydrated): turn its read-aloud on so the running playback
  // carries straight into it.
  useEffect(() => {
    if (!pendingListenRef.current || !activeTab || activeTab.lazy) return;
    pendingListenRef.current = false;
    if (!activeTab.settings.readAloud) patchSettings(activeTab.id, { readAloud: true });
    // eslint-disable-next-line
  }, [activeTab?.id, activeTab?.lazy]);

  useEffect(() => {
    // Pick the read-aloud backend: offline Piper (real audio → survives screen lock) or the native
    // Web Speech engine. Rebuild the driver when the mode flips.
    const offline = !!state.global.offlineVoice;
    if (!readAloudRef.current || readAloudModeRef.current !== offline) {
      readAloudRef.current?.stop();
      readAloudModeRef.current = offline;
      readAloudRef.current = offline
        ? createOfflineReadAloud({
            getDoc: () => activeTabRef.current?.doc,
            getIndex: () => activeTabRef.current?.settings.wordIndex || 0,
            setIndex: ttsSetIndex,
            getVoiceName: () => activeTabRef.current?.settings.annunciateVoice, // native fallback voice
            getRate: () => ttsSpeedRef.current,
            onEnd: onReadAloudEnd,
            onFail: onReadAloudFail,
            onStatus: (s) => setTtsStatus(s),
            getLiveVoice: () => stateGlobalRef.current.kokoroLive || null, // fill gaps with Kokoro
          })
        : createReadAloud({
            getWords: () => activeTabRef.current?.doc.words || [],
            getIndex: () => activeTabRef.current?.settings.wordIndex || 0,
            setIndex: ttsSetIndex,
            getVoiceName: () => activeTabRef.current?.settings.annunciateVoice,
            getRate: () => ttsSpeedRef.current,
            onEnd: onReadAloudEnd,
            onFail: onReadAloudFail,
          });
    }
    const on = playing && !!activeTab?.settings?.readAloud;
    if (on) {
      readAloudRef.current.start();
      // Lock-screen controls. Native mode needs the inaudible keep-alive tone; offline mode's real
      // synthesized speech IS the session, so skip the tone there.
      startMediaSession(mediaMeta(), {
        onPlay: () => { if (!playingRef.current) playPauseRef.current?.(); },
        onPause: () => { if (playingRef.current) playPauseRef.current?.(); },
        // Listening through a queue: track buttons = chunk, seek buttons = book (a skip, no finish).
        onNext: () => (stateGlobalRef.current.listenQueue ? skipChunkRef.current?.(1) : navRef.current?.('nextPara')),
        onPrev: () => (stateGlobalRef.current.listenQueue ? skipChunkRef.current?.(-1) : navRef.current?.('prevPara')),
        onSeekForward: () => (stateGlobalRef.current.listenQueue ? listenNextRef.current?.({ finish: false, dir: 1 }) : navRef.current?.('nextLine')),
        onSeekBackward: () => (stateGlobalRef.current.listenQueue ? listenNextRef.current?.({ finish: false, dir: -1 }) : navRef.current?.('prevLine')),
      }, { keepAlive: !offline && stateGlobalRef.current.bgKeepAlive !== false });
    } else {
      readAloudRef.current.stop();
      stopMediaSession();
      setTtsStatus('idle');
    }
    return () => { readAloudRef.current?.stop(); stopMediaSession(); };
    // eslint-disable-next-line
  }, [playing, activeTab?.settings?.readAloud, activeTab?.id, state.global.offlineVoice]);

  useEffect(() => {
    if (state.global.offlineVoice && ttsStatus === 'error') setStatus(t('Offline voice unavailable — download its model in Listen → Audio Settings.'));
  }, [ttsStatus, state.global.offlineVoice]);

  // Audiobook coverage of the active doc while read-aloud is on — for the status badge (nudges you to
  // pre-generate more in the manager for lock-screen playback). Static during a run (no auto-synth).
  useEffect(() => {
    const on = playing && !!activeTab?.settings?.readAloud && !!activeTab?.doc?.contentChecksum;
    if (!on) { setAbCoverage(null); return undefined; }
    let alive = true;
    (async () => {
      const cks = audiobookChunks(activeTab.doc);
      const manifest = await getAudiobookManifest(activeTab.doc.contentChecksum);
      if (!alive) return;
      const g = cks.filter((c) => entryClips(manifest.lines[c.startLine]).length).length;
      setAbCoverage({ pct: cks.length ? Math.round((g / cks.length) * 100) : 0, generated: g, total: cks.length });
    })();
    return () => { alive = false; };
  }, [playing, activeTab?.settings?.readAloud, activeTab?.id]);

  // Keep the lock-screen metadata current as reading moves — refresh the track name when the whole-
  // number percent (or chapter) changes, so it shows live progress without churning every word.
  const mediaKeyRef = useRef('');
  useEffect(() => {
    if (!(playing && activeTab?.settings?.readAloud)) return;
    const meta = mediaMeta();
    const key = `${meta.pct}|${meta.title}`;
    if (key !== mediaKeyRef.current) {
      mediaKeyRef.current = key;
      updateMediaSession(meta);
    }
    // eslint-disable-next-line
  }, [activeTab?.settings.wordIndex, playing, activeTab?.settings?.readAloud]);

  // Live playback-speed change applies immediately to the currently-playing offline clip; native
  // TTS picks up the new rate on its next (short) chunk.
  useEffect(() => {
    const a = getSpeechAudio();
    if (a) a.playbackRate = ttsSpeedRef.current;
  }, [state.global.ttsSpeed]);

  // Manual navigation while reading aloud → resync speech to the new position. Runs after the new
  // index has committed, but only when the move came from the user (flag set by stepWord/jumpWord),
  // so read-aloud's own per-word advances never trigger a resync (which would restart the sentence).
  useEffect(() => {
    if (!playing || !activeTab?.settings?.readAloud) return;
    if (ttsNavResyncRef.current) {
      ttsNavResyncRef.current = false;
      readAloudRef.current?.resync();
    }
    // eslint-disable-next-line
  }, [activeTab?.settings.wordIndex]);

  // Rhythmic pacing: an optional Web-Audio metronome that ticks at the current reading pace while
  // playing — a steady cadence cue to read along with. Tempo is read live from settings.wpm, so it
  // tracks the adaptive pacer with no restart. Silenced during read-aloud / typing (those drive
  // their own rhythm).
  useEffect(() => {
    if (!metronomeRef.current) metronomeRef.current = createMetronome();
    const m = metronomeRef.current;
    const cfg = activeTab?.settings.metronome;
    const on =
      !!cfg?.enabled && playing && !activeTab?.settings.readAloud && !activeTab?.settings.typing?.enabled;
    if (on) {
      m.start({
        getWpm: () => activeTabRef.current?.settings.wpm || 300,
        subdivision: cfg.subdivision || 1,
        accentEvery: cfg.accentEvery || 0,
        volume: cfg.volume ?? 0.25,
      });
    } else {
      m.stop();
    }
    return () => m.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playing,
    activeTab?.id,
    activeTab?.settings.metronome?.enabled,
    activeTab?.settings.metronome?.subdivision,
    activeTab?.settings.metronome?.accentEvery,
    activeTab?.settings.metronome?.volume,
    activeTab?.settings.readAloud,
    activeTab?.settings.typing?.enabled,
  ]);

  function stepWord(delta, opts = {}) {
    if (!activeTab) return;
    const cur = activeTab.settings.wordIndex;
    let next = Math.max(0, Math.min(activeTab.doc.words.length - 1, cur + delta));
    // Skip header/footer lines if enabled (only when advancing forward)
    if (delta > 0 && activeTab.settings.autoSkipHeaders) {
      const doc = activeTab.doc;
      while (next < doc.words.length - 1) {
        const li = getLineIndex(doc, next);
        if (!doc.headerFooterLines.has(li)) break;
        next++;
      }
    }
    if (next === cur) return;
    const srcKind = opts.src || 'auto'; // untagged steps come from the playback engine
    modeDetRef.current.note(srcKind);
    const inc = incognitoRef.current;
    // Reading-efficiency tracking (classifies read / skip / re-read / revisit + active time).
    if (!inc) activeTab.tracker?.recordMove(cur, next, Date.now(), srcKind);
    // Forward motion (playback, a forward word step, scrolling forward) means you read the text you
    // passed — credit those words for coverage even on a multi-word step the move-classifier treats
    // as a skim/skip. recordMove above keeps the time/WPM accounting honest.
    if (!inc && next > cur) activeTab.tracker?.markRangeRead(cur, next, srcKind);
    // Line status coloring for the right pane.
    const prevLine = getLineIndex(activeTab.doc, cur);
    const newLine = getLineIndex(activeTab.doc, next);
    if (newLine !== prevLine && activeTab.settings.lineAdvanceSound) playLineClick(0.16, activeTab.settings.lineSoundKind);
    if (!inc) {
      if (next > cur) {
        // Mark every line we left behind as read (covers single steps and multi-line scroll jumps).
        for (let li = prevLine; li < newLine; li++) {
          activeTab.sessionLinesRead.add(li);
          activeTab.readLinesAllTime.add(li);
        }
      } else if (opts.nav) {
        activeTab.sessionNavLinesRead.add(newLine);
      }
    }
    // Non-driving "follow" TTS: speak as normal forward reading moves, without setting the pace.
    //   firstWord — the first word of each sentence reached (a spoken progress marker)
    //   line      — the whole current line; cut off by the next line, since TTS lags fast reading
    const followMode = activeTab.settings.ttsFollowMode || (activeTab.settings.firstWordTts ? 'firstWord' : 'off');
    if (followMode !== 'off' && next > cur && !opts.nav && !activeTab.settings.readAloud) {
      const voice = { voiceName: activeTab.settings.annunciateVoice, rate: ttsSpeedRef.current };
      if (followMode === 'firstWord' && isSentenceStart(activeTab.doc, next) && !window.speechSynthesis?.speaking) {
        const w = (activeTab.doc.words[next] || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (w) speak(w, voice);
      } else if (followMode === 'line' && newLine !== prevLine) {
        cancelSpeech(); // cut off the previous line so each new line starts speaking immediately
        const lt = (activeTab.doc.lines[newLine]?.text || '').trim();
        if (lt) speak(lt, voice);
      }
    }
    if (opts.nav) ttsNavResyncRef.current = true; // manual step during read-aloud → resync speech
    patchSettings(activeTab.id, { wordIndex: next });
  }

  function jumpWord(wi, opts = { nav: true }) {
    if (!activeTab) return;
    const cur = activeTab.settings.wordIndex;
    const next = Math.max(0, Math.min(activeTab.doc.words.length - 1, wi));
    if (next === cur) return;
    modeDetRef.current.note(opts.src || 'jump'); // untagged jumps are TOC/Find/click navigation
    const inc = incognitoRef.current;
    // opts.read marks a DELIBERATE forward navigation (end of line/paragraph, page down) as reading
    // the text passed — unlike a jump to elsewhere (TOC/Find/Go-to), which stays a skip.
    const fwdRead = opts.read && next > cur;
    if (!inc) {
      if (opts.src === 'scroll') {
        // Scroll-to-read: frame-sized frontier advances aggregate into a gesture credited at the
        // dwell pace (see readingTracker.noteScrollAdvance) — recordMove would misread them as
        // skims (burst of tiny gaps) after an idle-capped dwell.
        activeTab.tracker?.noteScrollAdvance(cur, next, Date.now());
      } else {
        activeTab.tracker?.recordMove(cur, next, Date.now(), opts.src);
        if (fwdRead) activeTab.tracker?.markRangeRead(cur, next, opts.src);
      }
    }
    const prevLine = getLineIndex(activeTab.doc, cur);
    const newLine = getLineIndex(activeTab.doc, next);
    if (newLine !== prevLine && activeTab.settings.lineAdvanceSound) playLineClick(0.16, activeTab.settings.lineSoundKind);
    if (!inc) {
      if (fwdRead) {
        for (let li = prevLine; li < newLine; li++) {
          activeTab.sessionLinesRead.add(li);
          activeTab.readLinesAllTime.add(li);
        }
      } else if (opts.nav) {
        activeTab.sessionNavLinesRead.add(newLine);
      }
    }
    if (opts.nav) ttsNavResyncRef.current = true; // manual jump during read-aloud → resync speech
    patchSettings(activeTab.id, { wordIndex: next });
    // A deliberate jump-to-elsewhere (ToC/Find/Go-to/Index/line tap — src 'jump' or untagged, same
    // rule as the mode detector above) recenters the Lines pane on the EXACT target word. Line-level
    // centering alone can't: a wall-of-text block is one huge "line", so the line often doesn't
    // even change. Word-step/line/para/page/scroll moves keep their own follow behaviour.
    if ((opts.src || 'jump') === 'jump') setRecenterKey((k) => k + 1);
  }

  // Set "finish this section" (start→end words) as the active goal — used by the TOC pane.
  function setSectionGoal(start, end, label) {
    if (!activeTab) return;
    patchSettings(activeTab.id, { goal: { type: 'Section', start, end, label, baseline: start, set: true } });
  }

  // Scroll the Lines-pane scroller directly by a number of "ticks" (each tick = the scrollTickLines
  // setting × the line height), the same predictable, uniform motion a wheel notch gives. Used by
  // the biometric-mappable scroll commands, and — when scrollNavTicks is on — by the nav buttons in
  // scroll mode so they behave like the keyboard's plain scrolling rather than a semantic jump.
  function scrollReaderTicks(dir, ticks = 1) {
    const wrap = document.querySelector('.line-pane-list');
    if (!wrap) return;
    const scroller = [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)) || wrap;
    if (!scroller) return;
    const row = wrap.querySelector('.line-row');
    const lineH = row ? row.getBoundingClientRect().height : 26;
    const per = Math.max(1, state.global.scrollTickLines || 2);
    scroller.scrollBy({ top: Math.sign(dir) * ticks * per * lineH, behavior: 'smooth' });
  }

  function nav(kind) {
    if (!activeTab) return;
    // In scroll-to-read the nav buttons drive the SCROLL, not the index: snap the current line to
    // the configured read point, then scroll by the corresponding amount (LinePane executes it).
    if (state.global.scrollAdvances && state.showLines !== false) {
      // Optional: make the buttons/biometrics scroll by uniform ticks (like the keyboard's plain
      // scroll) instead of the semantic per-kind amount, so all three inputs feel identical.
      if (state.global.scrollNavTicks) {
        const tick = { prevWord: [-1, 0.5], nextWord: [1, 0.5], prevLine: [-1, 1], nextLine: [1, 1], prevPara: [-1, 3], nextPara: [1, 3] }[kind];
        if (kind === 'restart') { scrollReaderTicks(-1, 100000); return; }
        if (tick) { scrollReaderTicks(tick[0], tick[1]); return; }
      }
      setScrollCmd((c) => ({ token: (c?.token || 0) + 1, kind }));
      return;
    }
    const doc = activeTab.doc;
    const cur = activeTab.settings.wordIndex;
    const curLine = getLineIndex(doc, cur);
    if (kind === 'prevWord') return stepWord(-1, { nav: true, src: 'word' });
    if (kind === 'nextWord') return stepWord(1, { nav: true, src: 'word' });
    if (kind === 'prevLine') {
      for (let li = curLine - 1; li >= 0; li--) {
        if (!doc.lines[li].isEmpty) {
          jumpWord(doc.lines[li].startWordIndex, { nav: true, src: 'line' });
          return;
        }
      }
      jumpWord(0, { nav: true, src: 'line' });
      return;
    }
    if (kind === 'nextLine') {
      for (let li = curLine + 1; li < doc.lines.length; li++) {
        if (!doc.lines[li].isEmpty) {
          jumpWord(doc.lines[li].startWordIndex, { nav: true, read: true, src: 'line' });
          return;
        }
      }
      jumpWord(doc.words.length - 1, { nav: true, read: true, src: 'line' });
      return;
    }
    if (kind === 'prevPara') {
      const rng = getParagraphRange(doc, curLine);
      if (cur > doc.lines[rng.startLine].startWordIndex) {
        jumpWord(doc.lines[rng.startLine].startWordIndex, { nav: true, src: 'para' });
        return;
      }
      // Previous paragraph
      let li = rng.startLine - 1;
      while (li >= 0 && doc.lines[li].isEmpty) li--;
      if (li < 0) {
        jumpWord(0, { nav: true, src: 'para' });
        return;
      }
      const prng = getParagraphRange(doc, li);
      jumpWord(doc.lines[prng.startLine].startWordIndex, { nav: true, src: 'para' });
      return;
    }
    if (kind === 'nextPara') {
      const rng = getParagraphRange(doc, curLine);
      let li = rng.endLine + 1;
      while (li < doc.lines.length && doc.lines[li].isEmpty) li++;
      if (li >= doc.lines.length) {
        jumpWord(doc.words.length - 1, { nav: true, read: true, src: 'para' });
        return;
      }
      jumpWord(doc.lines[li].startWordIndex, { nav: true, read: true, src: 'para' });
      return;
    }
    if (kind === 'restart') {
      jumpWord(0);
      return;
    }
  }

  // Page by exactly one screen of the Lines pane (features/pageTurn.js). The older line-based paging
  // stays as the fallback: the current line becomes the line that was at the top (PgUp) / bottom
  // (PgDn) of the visible area, and blurred and unrevealed lines don't count as visible. Paragraph
  // paging when the Lines pane isn't mounted (e.g. mobile Fast-Reader view) or can't report a range.
  function pageLines(dir) {
    if (!activeTab) return;
    if (state.global.scrollAdvances && state.showLines !== false) {
      setScrollCmd((c) => ({ token: (c?.token || 0) + 1, kind: dir > 0 ? 'pageDown' : 'pageUp' }));
      return;
    }
    // An exact screen, with the place on its first word (LinePane turn). Where there is nothing to
    // turn by (split view, the last screen, the Lines pane not showing), page by lines as before.
    if (linesVisibleRef.current?.turn?.(dir)) return;
    const target = linesVisibleRef.current?.page?.(dir);
    if (target == null) { nav(dir > 0 ? 'nextPara' : 'prevPara'); return; }
    const doc = activeTab.doc;
    const li = Math.max(0, Math.min(doc.lines.length - 1, target));
    const wi = doc.lines[li].startWordIndex;
    if (wi === activeTab.settings.wordIndex) { nav(dir > 0 ? 'nextPara' : 'prevPara'); return; }
    // Paging DOWN counts as reading the text you paged past; paging up is just navigation.
    jumpWord(wi, dir > 0 ? { nav: true, read: true, src: 'page' } : { nav: true, src: 'page' });
  }

  // ── Pause when the reader isn't engaged ─────────────────────────────────────────────────────
  // Two guards pause NON-TTS reading (read-aloud / typing are exempt): the text scrolling off-screen,
  // and — with the webcam feature — the user looking away. An auto-pause is remembered and resumed
  // when the blocker clears, so a brief glance away doesn't lose your place.
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const blockRef = useRef({ offscreen: false, away: false });
  const autoPausedRef = useRef(false);
  const offscreenTimer = useRef(null);
  const paneVis = useRef({ rsvp: false, lines: false });
  const pauseTextHiddenRef = useRef(state.global.pauseWhenTextHidden);
  pauseTextHiddenRef.current = state.global.pauseWhenTextHidden;
  const [webcamState, setWebcamState] = useState('off');
  // Back at the screen after looking away (only while a guard that judges "away" is on): the avatar
  // greets you. The moment you return is the one moment of the look-away you can actually see.
  const wasAway = useRef(false);
  useEffect(() => {
    const away = webcamState === 'away' && (state.global.webcamAttention || state.global.webcamAwayAlarm);
    if (wasAway.current && webcamState === 'watching') publishHandPose({ emoji: '👋', ts: Date.now(), cheer: true });
    wasAway.current = !!away;
  }, [webcamState, state.global.webcamAttention, state.global.webcamAwayAlarm]);
  // "Looked away" / "drowsy" are judgements the ATTENTION guards make. With only eye gestures on
  // the camera is simply watching — reporting "looked away — paused" would claim a pause that isn't
  // happening. Raw state still drives the guards; this is only what we show.
  const webcamShownState = (s) => (
    (s === 'away' && !state.global.webcamAttention && !state.global.webcamAwayAlarm)
    || (s === 'drowsy' && !state.global.webcamDoze) ? 'watching' : s);
  const [webcamStream, setWebcamStream] = useState(null);
  const [gestureStream, setGestureStream] = useState(null); // hand-gesture camera stream (for the popup)
  const webcamRef = useRef(null);
  // Unified Biometric Control Feed log — camera events (away/back, doze, gestures) and voice/clap
  // commands interleaved, time-ordered. Each entry carries source: 'camera' | 'voice'.
  const [bioLog, setBioLog] = useState([]);
  const bioLogId = useRef(0);
  const pushBioLog = useCallback((e) => {
    setBioLog((l) => [...l.slice(-49), { id: ++bioLogId.current, time: fmtTime(Date.now(), true), ...e }]);
  }, []);

  const evalBlock = useCallback(() => {
    const tab = activeTabRef.current;
    if (!tab) return;
    const nonTts = !tab.settings.readAloud && !tab.settings.typing?.enabled;
    const blocked = blockRef.current.offscreen || blockRef.current.away;
    if (blocked) {
      if (playingRef.current && nonTts) {
        autoPausedRef.current = true;
        engineRef.current.pause();
        setPlaying(false);
      }
    } else if (autoPausedRef.current && !playingRef.current && nonTts) {
      autoPausedRef.current = false;
      engineRef.current.start();
      setPlaying(true);
    }
  }, []);

  const reportPaneVisible = useCallback((id, v) => {
    paneVis.current[id] = v;
    if (offscreenTimer.current) { clearTimeout(offscreenTimer.current); offscreenTimer.current = null; }
    const anyVisible = paneVis.current.rsvp || paneVis.current.lines;
    if (!pauseTextHiddenRef.current || anyVisible) {
      blockRef.current.offscreen = false;
      evalBlock();
    } else {
      // brief delay so a pane unmount / view switch / re-layout isn't mistaken for "hidden"
      offscreenTimer.current = setTimeout(() => { blockRef.current.offscreen = true; evalBlock(); }, 500);
    }
  }, [evalBlock]);
  const onRsvpVisible = useCallback((v) => reportPaneVisible('rsvp', v), [reportPaneVisible]);
  const onLinesVisible = useCallback((v) => reportPaneVisible('lines', v), [reportPaneVisible]);

  // Webcam monitor (opt-in). The camera runs if EITHER guard is on; each behaviour is gated live so
  // toggling one doesn't restart the camera. attention → pause non-TTS reading; doze → stop read-aloud.
  const webcamAttentionRef = useRef(state.global.webcamAttention);
  webcamAttentionRef.current = state.global.webcamAttention;
  const webcamDozeRef = useRef(state.global.webcamDoze);
  webcamDozeRef.current = state.global.webcamDoze;
  const awayAlarmRef = useRef(state.global.webcamAwayAlarm);
  awayAlarmRef.current = state.global.webcamAwayAlarm;
  const awayAlarmSecRef = useRef(state.global.webcamAwayAlarmSec);
  awayAlarmSecRef.current = state.global.webcamAwayAlarmSec;
  const escalatingRef = useRef(state.global.webcamEscalatingAlarm);
  escalatingRef.current = state.global.webcamEscalatingAlarm;
  const distanceNudgeRef = useRef(state.global.webcamDistanceNudge);
  distanceNudgeRef.current = state.global.webcamDistanceNudge;
  const focusStatsRef = useRef(state.global.webcamFocusStats);
  focusStatsRef.current = state.global.webcamFocusStats;
  const focusRef = useRef(null); // current camera-on focus session accumulator
  const alarmEngineRef = useRef(null);
  const alarmDismissedRef = useRef(false);
  const [awayAlarmActive, setAwayAlarmActive] = useState(false);
  const [tooClose, setTooClose] = useState(false);
  const dismissAwayAlarm = useCallback(() => {
    alarmEngineRef.current?.stop();
    setAwayAlarmActive(false);
    alarmDismissedRef.current = true; // suppress until attention returns
  }, []);
  // Front-camera attention/gesture features are disabled on mobile (battery/CPU, and small screens
  // rarely face the user squarely) — only OCR/Grab (which uses the rear/document camera) runs there.
  const camGuardsOn = state.global.webcamAttention || state.global.webcamDoze || state.global.webcamAwayAlarm
    || state.global.webcamDistanceNudge || state.global.webcamFocusStats
    || (!!state.global.speakFace && !!activeTab?.settings.speaking?.enabled); // presenting score while reading aloud
  // Eye GESTURES are the exception to the no-front-camera-on-mobile rule: they're a deliberate
  // hands-free control the user switched on, and on a phone propped up while reading they're the
  // most useful input there is. Everything else camera-driven stays desktop-only.
  const eyeGestureCfg = state.global.eyeGestures;
  const eyeGesturesOn = !!eyeGestureCfg?.on && eyeMappingsUsable(eyeGestureCfg.rows || []);
  // Front-camera features default to desktop-only (battery/CPU, and a phone rarely faces you
  // squarely) but that's now a preference, not a law — `mobileCamera` lets a phone run them all.
  // Eye gestures are their own opt-in and bring the camera up regardless of it.
  const camAllowed = !isCompact || !!state.global.mobileCamera;
  const camOn = (camAllowed && camGuardsOn) || eyeGesturesOn;
  const handGesturesOn = camAllowed && !!state.global.handGestures;
  const audioCtrlOn = !!activeTab?.settings?.audioCtrl;
  // Eye rotoscope (display-only eye graphics on the self-view): live iris positions + config ref.
  const eyeFxOn = !!state.global.camEyeFx?.on;
  const camEyeFxRef = useRef(null);
  camEyeFxRef.current = state.global.camEyeFx;
  const [camEyes, setCamEyes] = useState(null);
  useEffect(() => { if (!eyeFxOn || !camOn) setCamEyes(null); }, [eyeFxOn, camOn]);
  useEffect(() => {
    if (!camOn) {
      webcamRef.current?.stop();
      webcamRef.current = null;
      blockRef.current.away = false;
      evalBlock();
      return undefined;
    }
    focusRef.current = { startTs: Date.now(), lastTs: Date.now(), attentive: true, watchedMs: 0, awayMs: 0, distractions: 0 };
    const mon = createAttentionMonitor({
      blinkThreshold: state.global.webcamCalib?.threshold ?? 0.5,
      // MediaPipe FaceLandmarker is battery/CPU-heavy on phones — sample at half the rate there
      // (still well inside the doze/away grace windows) to keep the reader responsive. Eye gestures
      // MEASURE durations, so they need a much finer clock: at 250ms a 700ms hold could read as
      // anything from 500 to 1000ms and no window would be hittable.
      // The eye ROTOSCOPE also wants a fine clock — at 250ms the graphics visibly trail the eyes.
      intervalMs: (eyeGesturesOn || eyeFxOn)
        ? (deviceKind() === 'Mobile' ? 90 : 60)
        : (deviceKind() === 'Mobile' ? 500 : 250),
      onSample: (s) => {
        eyeDetectorRef.current?.push(s);
        // Eye-rotoscope overlay: track the detected iris centres while the fx is on.
        if (camEyeFxRef.current?.on) setCamEyes(s.eyes || null);
      },
      onFrame: (f) => presentingRef.current?.frame(f),
      onStream: (s) => setWebcamStream(s),
      onState: (s) => setWebcamState(s),
      onAttention: (attentive) => {
        // visual reading pause — only when the attention guard is on
        blockRef.current.away = webcamAttentionRef.current ? !attentive : false;
        evalBlock();
        // look-away analytics: tally watched vs away time + distraction count
        const f = focusRef.current;
        if (f) {
          const now = Date.now();
          if (f.attentive) f.watchedMs += now - f.lastTs; else f.awayMs += now - f.lastTs;
          f.lastTs = now;
          if (!attentive) f.distractions += 1;
          // Only narrate look-aways for the guards the user actually switched on. Eye gestures keep
          // the camera running without them, and a feed full of "Looked away" from a guard you never
          // enabled is noise.
          if (f.attentive !== attentive && (webcamAttentionRef.current || focusStatsRef.current)) pushBioLog(attentive ? { source: 'camera', icon: '👀', text: t('Back — watching'), tone: 'ok' } : { source: 'camera', icon: '🙈', text: t('Looked away'), tone: 'warn' });
          f.attentive = attentive;
        }
      },
      onDoze: (dozing) => {
        // doze → stop read-aloud (it's otherwise exempt from the guards). No auto-resume: if you
        // nodded off, it just stops, like the wind-down timer.
        if (dozing && webcamDozeRef.current) pushBioLog({ source: 'camera', icon: '💤', text: t('Drowsy — eyes shut'), tone: 'warn' });
        if (dozing && webcamDozeRef.current && playingRef.current && activeTabRef.current?.settings.readAloud) {
          engineRef.current.pause();
          setPlaying(false);
          cancelSpeech();
          if (activeTabRef.current) flushReadState(activeTabRef.current);
          setStatus(t('Read-aloud stopped — you seemed to nod off.'));
        }
      },
      onAway: (awayMs) => {
        // Escalating alarm: sound an alert once you've been away longer than the configured delay.
        const running = alarmEngineRef.current?.isRunning?.();
        if (!awayAlarmRef.current || awayMs === 0) {
          if (awayMs === 0) alarmDismissedRef.current = false; // attention back → re-arm
          if (running) { alarmEngineRef.current.stop(); setAwayAlarmActive(false); }
          return;
        }
        if (!alarmDismissedRef.current && awayMs >= (awayAlarmSecRef.current || 15) * 1000) {
          if (!alarmEngineRef.current) alarmEngineRef.current = createAlarm();
          if (!alarmEngineRef.current.isRunning()) { alarmEngineRef.current.start({ escalate: !!escalatingRef.current }); setAwayAlarmActive(true); }
        }
      },
      onProximity: (close) => {
        setTooClose(distanceNudgeRef.current ? close : false);
        if (close && distanceNudgeRef.current) pushBioLog({ source: 'camera', icon: '↔', text: t('Too close to the screen'), tone: 'warn' });
      },
    });
    webcamRef.current = mon;
    mon.start();
    return () => {
      mon.stop();
      webcamRef.current = null;
      blockRef.current.away = false;
      alarmEngineRef.current?.stop();
      setAwayAlarmActive(false);
      setTooClose(false);
      alarmDismissedRef.current = false;
      // finalize the focus session
      const f = focusRef.current;
      focusRef.current = null;
      if (f && focusStatsRef.current) {
        const now = Date.now();
        if (f.attentive) f.watchedMs += now - f.lastTs; else f.awayMs += now - f.lastTs;
        if (f.watchedMs + f.awayMs > 30000) {
          saveFocusSession({ ts: f.startTs, watchedMs: f.watchedMs, awayMs: f.awayMs, distractions: f.distractions, docName: activeTabRef.current?.doc?.fileName || '' }).catch(() => {});
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOn, eyeGesturesOn, eyeFxOn]);

  // ── Eye gestures ────────────────────────────────────────────────────────────────────────────
  // The camera monitor above pushes every frame into this detector; it decides what was deliberate
  // and how long you held it, then resolves the mapping to a command. Rows come from a ref so
  // editing them in the dialog takes effect without rebuilding the detector mid-blink.
  const eyeDetectorRef = useRef(null);
  const eyeCueRef = useRef(null);
  const eyeRowsRef = useRef([]);
  eyeRowsRef.current = eyeGestureCfg?.rows || [];
  const [eyeHold, setEyeHold] = useState(null); // { kind, ms, inWindow } — live meter for the dialog
  useEffect(() => {
    if (!eyeGesturesOn) {
      eyeDetectorRef.current = null;
      eyeCueRef.current?.close();
      eyeCueRef.current = null;
      setEyeHold(null);
      return undefined;
    }
    if (!eyeCueRef.current) eyeCueRef.current = createEyeCue();
    const cueOn = () => !!state.global.eyeGestures?.cue;
    const cueVol = () => state.global.eyeGestures?.cueVolume ?? 1;
    eyeDetectorRef.current = createEyeGestureDetector({
      getRows: () => eyeRowsRef.current,
      onHold: (h) => setEyeHold(h.ms >= 200 ? h : null),
      onCue: (c) => { if (cueOn()) eyeCueRef.current?.play(c, cueVol()); },
      onGesture: ({ kind, ms, row }) => {
        setEyeHold(null);
        if (cueOn()) eyeCueRef.current?.play('fired', cueVol());
        const cmd = COMMANDS.find((c) => c.id === row.commandId);
        const label = ALL_KINDS.find((k) => k.id === kind)?.label || kind;
        pushBioLog({ source: 'eyes', icon: '👁', text: `${label} ${Math.round(ms)}ms → ${cmd?.label || row.commandId}`, tone: 'ok' });
        cmd?.run(cmdCtx());
      },
      onIgnored: ({ kind, ms, why }) => {
        setEyeHold(null);
        // Telling you the hold you DID make is how you learn the windows; silence just feels broken.
        if (why === 'no window') setStatus(`👁 ${t('{gesture} held {ms}ms — no action mapped to that length.', { gesture: ALL_KINDS.find((k) => k.id === kind)?.label || kind, ms: Math.round(ms) })}`);
      },
    });
    return () => { eyeDetectorRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eyeGesturesOn]);

  function playPause(opts) {
    if (!activeTab) return;
    // Scroll-to-read owns the pace — auto-play would fight the scroll. Block starting playback
    // (the play button is disabled too); pausing an already-running player still works. Read from a
    // ref: the document keydown (Space) handler holds a stale closure that predates the mode flip.
    if (scrollAdvancesRef.current && !playing) {
      setStatus(`📜 ${t('Scroll-to-read is on — scroll the Lines pane to read (auto-play is off).')}`);
      return;
    }
    autoPausedRef.current = false; // manual control overrides any auto-pause memory
    if (playing) {
      engineRef.current.pause();
      setPlaying(false);
      cancelSpeech();
      flushReadState(activeTab);
    } else {
      // Reading helpers: a card may come first (recap, section preview). A second press, or the
      // card's own button, starts.
      const go = opts?.go === true || !!aidRef.current;
      if (aidRef.current) { aidRef.current = null; setAid(null); }
      if (!go && readingAid()) return;
      const s = activeTab.settings;
      const to = state.global.resumeStepBack && !incognitoRef.current && !s.typing?.enabled && !s.speaking?.enabled
        ? stepBackIndex(activeTab.doc.words, s.wordIndex, gapFor(activeTab)) : s.wordIndex;
      const start = () => { engineRef.current.start(); setPlaying(true); };
      if (to < s.wordIndex) { jumpWord(to); setStatus(`↩ ${t('Stepped back a little to pick up the thread.')}`); setTimeout(start, 50); } // after the jump has landed
      else start();
    }
  }
  const gapFor = (tab) => { const at = lastUse()[tab.doc.contentChecksum]?.at; return at ? Date.now() - at : 0; };
  // What to show before playback starts, if a helper is on and has something to say.
  function readingAid() {
    const g = state.global, tab = activeTab, s = tab.settings, cs = tab.doc.contentChecksum;
    if (incognitoRef.current || s.typing?.enabled || s.speaking?.enabled) return false;
    const words = tab.doc.words, wi = s.wordIndex;
    const entries = getTocEntries(tab);
    const cur = entries.length ? currentChapter(entries, wi, words.length) : null;
    const gap = gapFor(tab);
    if (g.recapOnReturn && gap >= RECAP_AFTER_MS && wi > 0 && !aidSeen.current.has(`recap:${cs}`)) {
      aidSeen.current.add(`recap:${cs}`);
      const from = stepBackIndex(words, wi, gap);
      const base = {
        go: true, title: t('Welcome back'), goLabel: t('Carry on'),
        sub: `${t.n('{n} day away', '{n} days away', Math.floor(gap / 86400000))}${cur && cur.index >= 0 ? ` · ${cur.title}` : ''}`,
        lines: [{ label: t('Where you stopped'), text: words.slice(from, sentenceEnd(words, wi) + 1).join(' '), wordIndex: from }],
      };
      setAid(base);
      // this section's notes (yours and the AI's) go above it once they are read from storage
      Promise.all([getNotes(cs), getBinding().catch(() => ({})), getCrossNotes().catch(() => [])]).then(async ([docNotes, map, crossNotes]) => {
        const book = map[cs] ? await getLibraryBook(map[cs]).catch(() => null) : null;
        const parts = splitNotes(gatherNotes({ docNotes, book: book && !book.deleted ? book : null, crossNotes }), cur);
        const more = (parts.here.length ? parts.here : parts.general).filter((n) => n.text).slice(-3).map((n) => ({ label: n.sectionTitle || t('Note'), text: n.text }));
        if (more.length) setAid((a) => (a === base ? { ...base, lines: [...more, ...base.lines] } : a));
      }).catch(() => {});
      return true;
    }
    if (g.previewPass && cur && cur.index >= 0 && wi - cur.start <= 2 && !aidSeen.current.has(`pre:${cs}:${cur.start}`)) {
      const lines = previewLines(words, cur.start, cur.end, paragraphStartsOf(tab.doc.lines));
      if (lines.length >= 3) {
        aidSeen.current.add(`pre:${cs}:${cur.start}`);
        setAid({ go: true, title: cur.title, sub: t('Preview: how each paragraph opens'), goLabel: t('Start reading'), seconds: 30, lines });
        return true;
      }
    }
    return false;
  }
  // Turning on scroll-to-read while playing stops the player — the two paces can't coexist.
  useEffect(() => {
    if (state.global.scrollAdvances && playing) {
      engineRef.current.pause();
      setPlaying(false);
      cancelSpeech();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.global.scrollAdvances]);
  const playPauseRef = useRef(null);
  playPauseRef.current = playPause;
  const navRef = useRef(null);
  navRef.current = nav;

  // Lock-screen / notification metadata for the current read-aloud: the book title + the chapter
  // being read (so the phone's media controls show where you are).
  function mediaMeta() {
    const tab = activeTabRef.current;
    if (!tab) return { title: t('Reading'), artist: '', album: 'Tachyread', pct: 0 };
    const book = tab.doc?.fileName || t('Reading');
    const total = tab.doc?.words?.length || 1;
    const pct = Math.min(100, Math.round((tab.settings.wordIndex / total) * 100));
    let chapter = '';
    try {
      const entries = getTocEntries(tab);
      const ch = currentChapter(entries, tab.settings.wordIndex, tab.doc.words.length);
      if (ch?.title) chapter = ch.title;
    } catch { /* no toc */ }
    // The track name (title) leads with progress so the lock screen shows where you are.
    return { title: `${pct}% · ${chapter || book}`, artist: book, album: t('Tachyread — read-aloud'), pct };
  }

  // Typing practice pauses ALL biometric control: gestures/wave, the scroll joystick and
  // hold-to-scroll, hold-to-pause, voice commands, claps and trigger sequences are ignored while
  // the typing overlay is up — the camera/mic stay warm so nothing re-initializes afterwards.
  const typingOnRef = useRef(false);
  typingOnRef.current = !!activeTab?.settings.typing?.enabled;

  // Small action bag the command registry runs against (shared by gestures, voice, and claps).
  // Everything here goes through call-time closures, so triggers always see the live handlers.
  const cmdCtx = () => ({
    playPause: () => playPauseRef.current?.(),
    setPlaying,
    nav,
    adjustWpm,
    page: pageLines,
    jumpToCurrent: () => jumpToCurrent(),
    jumpToFrontier: () => jumpToFrontier(),
    jumpToGap: () => jumpToGap(),
    toggleReadAloud: () => toggleReadAloud(),
    toggleScroll: () => toggleScrollRead(),
    toggleFocus: () => toggleFocusMode(),
    toggleFaces: () => toggleAvatar(),
    toggleStats: () => dispatch({ type: 'TOGGLE_STATS' }),
    switchTab: (d) => cycleTabs(d),
    sourcePage: (d) => jumpSourcePage(d),
    scrollTicks: (dir, ticks) => scrollReaderTicks(dir, ticks),
    setWpmValue: (wpm) => { const tab = activeTabRef.current; if (tab) patchSettings(tab.id, { wpm: Math.max(50, Math.min(2000, Math.round(wpm))) }); },
  });
  // Latest voice-command phrase list, read live by the recognizer's matcher (so edits in Biometric
  // Controls take effect without toggling voice off/on).
  const voiceCommandsRef = useRef(DEFAULT_VOICE_COMMANDS);
  voiceCommandsRef.current = state.global.voiceCommands?.length ? state.global.voiceCommands : DEFAULT_VOICE_COMMANDS;
  // Clap config via a ref too, so remaps/disables apply without toggling listening off/on.
  const clapCfgRef = useRef({ map: DEFAULT_CLAP_MAP, off: {} });
  clapCfgRef.current = { map: { ...DEFAULT_CLAP_MAP, ...(state.global.clapMap || {}) }, off: state.global.clapOff || {} };
  // Custom trigger SEQUENCES (gesture/phrase/clap chains → one command). Every hands-free event
  // feeds the matcher; a completed chain runs its command. Rows live in global.triggerSeqs.
  const seqMatcherRef = useRef(null);
  if (!seqMatcherRef.current) seqMatcherRef.current = createSequenceMatcher();
  const triggerSeqsRef = useRef([]);
  triggerSeqsRef.current = state.global.triggerSeqs || [];
  const seqFeedRef = useRef(null);
  seqFeedRef.current = (eventKey) => {
    if (typingOnRef.current) return;
    const cmdId = seqMatcherRef.current.feed(eventKey, Date.now(), triggerSeqsRef.current);
    if (cmdId) {
      runCommand(cmdId, cmdCtx());
      setStatus(`⛓ ${actionLabel(cmdId)}`);
      pushBioLog({ source: 'voice', icon: '⛓', text: t('Sequence complete'), action: actionLabel(cmdId), tone: 'valid' });
    }
  };

  // Discrete hand gestures (and the wave) → whatever command the user mapped them to. Each gesture is
  // individually enabled in settings; the map decides the action (gestureMap; falls back to defaults).
  // A per-hand override (`kind:L` / `kind:R` in the map) wins over the any-hand mapping when set.
  const handleGestureRef = useRef(null);
  handleGestureRef.current = (kind, hand) => {
    if (!activeTab || typingOnRef.current) return;
    // A gesture used by hold-to-scroll is OWNED by it: its one-shot mapping (and sequence feed)
    // must not fire mid-hold, or every hold would also run the mapped command. The profile
    // checker on the Biometric Controls page flags this ownership on the mapping.
    if (holdScrollOwns(state.global.holdScroll, kind)) {
      pushBioLog({ source: 'camera', icon: GESTURE_INFO[kind]?.icon || '🖐', text: t('{gesture} — hold to scroll', { gesture: GESTURE_INFO[kind]?.label || kind }), tone: 'gesture' });
      return;
    }
    const gmap = { ...DEFAULT_GESTURE_MAP, ...(state.global.gestureMap || {}) };
    const cmdId = (hand && gmap[`${kind}:${hand}`]) || gmap[kind];
    const info = GESTURE_INFO[kind];
    publishHandPose({ emoji: info?.icon || '🖐', ts: Date.now() }); // its emoji pops up beside the avatar
    if (cmdId) {
      runCommand(cmdId, cmdCtx());
      setStatus(`${info?.icon || '🖐'} ${actionLabel(cmdId)}`);
    }
    pushBioLog({ source: 'camera', icon: info?.icon || '🖐', text: hand ? (hand === 'L' ? t('{gesture} (left)', { gesture: info?.label || kind }) : t('{gesture} (right)', { gesture: info?.label || kind })) : (info?.label || kind), action: cmdId ? actionLabel(cmdId) : null, tone: 'gesture' });
    seqFeedRef.current?.(`g:${kind}${hand ? `:${hand}` : ''}`);
  };

  // Hold-to-pause: while a chosen gesture is held up, autoplay pauses; it resumes the moment you drop
  // it. Driven by the raw per-frame gesture (not the fire-once path); the grace/state logic is the
  // pure controller from features/holdPause.js. Momentary — distinct from a mapped toggle.
  const holdPauseCtl = useRef(null);
  if (!holdPauseCtl.current) holdPauseCtl.current = createHoldPause();
  const holdPauseRef = useRef(null);
  holdPauseRef.current = (rawGesture) => {
    if (typingOnRef.current) return;
    const action = holdPauseCtl.current.feed({
      want: state.global.holdPauseGesture, raw: rawGesture, playing: playingRef.current, now: Date.now(),
    });
    if (action === 'pause') {
      engineRef.current.pause();
      setPlaying(false);
      cancelSpeech();
      if (activeTabRef.current) flushReadState(activeTabRef.current);
      setStatus(`✋ ${t('Holding — paused')}`);
    } else if (action === 'resume' && !scrollAdvancesRef.current && activeTabRef.current) {
      engineRef.current.start();
      setPlaying(true);
      setStatus(`▶ ${t('Released — resumed')}`);
    }
  };

  // Hand-gesture controls (opt-in): open palm = scroll joystick over the Lines pane (raise/lower
  // = direction, distance from your calibrated rest = speed); a wave toggles play/pause. Any held
  // pose can additionally be a hold-to-scroll trigger ("hold X for > Y seconds" → steady scroll
  // until released) — its velocity merges with the joystick's in the same pump.
  const [handState, setHandState] = useState('off');
  const handRef = useRef(null);
  const handVelRef = useRef(0);
  const holdScrollVelRef = useRef(0);
  const holdScrollCtl = useRef(null);
  if (!holdScrollCtl.current) holdScrollCtl.current = createHoldScroll();
  const holdScrollCfgRef = useRef(null);
  holdScrollCfgRef.current = state.global.holdScroll || [];
  useEffect(() => {
    if (!handGesturesOn) {
      handRef.current?.stop();
      handRef.current = null;
      handVelRef.current = 0;
      holdScrollVelRef.current = 0;
      holdScrollCtl.current.reset();
      setHandState('off');
      setGestureStream(null);
      return undefined;
    }
    const mon = createGestureMonitor({
      calib: state.global.handCalib || DEFAULT_HAND_CALIB,
      gestures: state.global.handGestureSet || DEFAULT_GESTURES,
      holdMs: state.global.handHoldMs || null,
      intervalMs: deviceKind() === 'Mobile' ? 150 : 100,
      onState: setHandState,
      onStream: (s) => setGestureStream(s),
      onGesture: (kind, hand) => handleGestureRef.current?.(kind, hand),
      onHand: ({ present, v, gesture, kind }) => {
        const hv = holdScrollCtl.current.feed({ rows: holdScrollCfgRef.current, kind: present ? kind : null, now: Date.now() });
        holdScrollVelRef.current = hv;
        const ev = v || hv; // joystick wins the indicator; hold-scroll shows the same way
        setHandState(!present ? 'watching' : ev < 0 ? 'scroll-up' : ev > 0 ? 'scroll-down' : 'hand');
        holdPauseRef.current?.(present ? gesture : null);
      },
      onScroll: (v) => {
        // Joystick engaging (0 → moving) shows a palm beside the avatar.
        if (v && !handVelRef.current) publishHandPose({ emoji: v < 0 ? '🤚' : '🖐', ts: Date.now() });
        handVelRef.current = v;
      },
      onWave: (hand) => handleGestureRef.current?.('wave', hand),
    });
    handRef.current = mon;
    mon.start();
    // Smooth scroll pump: apply the joystick + hold-to-scroll velocity to the Lines pane scroller
    // every frame (joystick deflection wins while both are somehow active).
    let scroller = null;
    let raf;
    const pump = () => {
      raf = requestAnimationFrame(pump);
      const v = typingOnRef.current ? 0 : (handVelRef.current || holdScrollVelRef.current);
      if (!v) return;
      if (!scroller || !scroller.isConnected) {
        const wrap = document.querySelector('.line-pane-list');
        scroller = wrap
          ? [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)) || wrap
          : null;
      }
      scroller?.scrollBy(0, v * 9); // full deflection ≈ half a screen per second
    };
    raf = requestAnimationFrame(pump);
    return () => {
      cancelAnimationFrame(raf);
      mon.stop();
      handRef.current = null;
      handVelRef.current = 0;
      holdScrollVelRef.current = 0;
      holdScrollCtl.current.reset();
      setHandState('off');
      setGestureStream(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handGesturesOn]);
  // Clear the unified feed once no biometric source (camera, gestures, or voice) is running.
  useEffect(() => { if (!camOn && !handGesturesOn && !audioCtrlOn) setBioLog([]); }, [camOn, handGesturesOn, audioCtrlOn]);
  // Turn off every front-camera feature at once (the popup's × does this).
  const turnOffCamera = useCallback(() => {
    // EYE GESTURES have to go too. They bring the camera up on their own (camOn ORs them in), so
    // clearing only the guards left the feed's ✕ doing nothing visible — the popup closed and
    // instantly re-rendered. Its own `on` flag is nested, so patch the object, not a bare key.
    updateGlobal(cameraOffPatch(stateGlobalRef.current));
  }, [updateGlobal]);
  // Calibration / gesture toggles saved while running → apply live without restarting the camera.
  useEffect(() => {
    handRef.current?.setCalib(state.global.handCalib || DEFAULT_HAND_CALIB);
  }, [state.global.handCalib]);
  useEffect(() => {
    handRef.current?.setGestures(state.global.handGestureSet || DEFAULT_GESTURES);
  }, [state.global.handGestureSet]);
  useEffect(() => {
    handRef.current?.setHoldMs(state.global.handHoldMs || null);
  }, [state.global.handHoldMs]);

  // Auto-stop timer: after this many minutes of continuous playback, pause and silence speech.
  // Handy for winding down to read-aloud without it running all night. Restarts on each Play.
  useEffect(() => {
    const mins = state.global.ttsAutoStopMin || 0;
    if (!playing || mins <= 0) { setAutoStopAt(0); return undefined; }
    setAutoStopAt(Date.now() + mins * 60000);
    const id = setTimeout(() => {
      engineRef.current.pause();
      setPlaying(false);
      cancelSpeech();
      setAutoStopAt(0);
      if (activeTabRef.current) flushReadState(activeTabRef.current);
      setStatus(t('Auto-stopped after {mins} min.', { mins }));
    }, mins * 60000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, state.global.ttsAutoStopMin]);

  // Duck the ambient bed while read-aloud is actively speaking, so it never competes with the voice.
  useEffect(() => {
    ambient.setDucked(playing && !!activeTab?.settings?.readAloud);
  }, [playing, activeTab?.settings?.readAloud]);

  // Mobile text-maximise effect lives further down, after `hideWord` is computed (it depends on it).

  // Optional swipe gestures over the reading area: horizontal swipe = prev/next line, a long swipe
  // = prev/next paragraph. Off by default (vertical scroll/selection are left untouched either way).
  const gestureHandlers = state.global.gestureControls
    ? {
        onTouchStart: (e) => { const touch = e.touches[0]; touchRef.current = { x: touch.clientX, y: touch.clientY }; },
        onTouchEnd: (e) => {
          const s = touchRef.current;
          touchRef.current = null;
          if (!s) return;
          const touch = e.changedTouches[0];
          const dx = touch.clientX - s.x;
          const dy = touch.clientY - s.y;
          if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.3) return; // need a clear horizontal swipe
          const far = Math.abs(dx) > 170;
          if (dx < 0) nav(far ? 'nextPara' : 'nextLine');
          else nav(far ? 'prevPara' : 'prevLine');
        },
      }
    : {};

  // Scroll-to-read lives in the Lines pane itself now (see LinePane's onRowsRendered): the list
  // scrolls normally and whatever scrolls off the TOP is marked read — rather than tying scroll
  // deltas to word steps. Gated by state.global.scrollAdvances and passed in as `scrollRead`.

  // Focus mode: fullscreen the app + (Chromium) black out other monitors with cover windows. Must run
  // straight from the toggle click — the user gesture is what unlocks fullscreen / window-management /
  // pop-ups, so this can't live in an effect.
  // Blue-light reduction is its OWN first-class control (bottom bar + B key + View menu) — independent
  // of focus mode; it just flips the global warm-overlay flag.
  function toggleBlueLight() { updateGlobal({ nightShift: !state.global.nightShift }); }

  const focusCoversRef = useRef([]);
  // The cover windows also live in state so <FocusPanels> can portal widgets into them; the ref stays
  // the imperative source of truth for the teardown/poll effects (no stale-closure surprises).
  const [focusCovers, setFocusCovers] = useState([]);
  const setCovers = (arr) => { focusCoversRef.current = arr; setFocusCovers(arr); };
  async function toggleFocusMode() {
    if (state.global.focusMode) {
      // Unmount the widget portals (setCovers([])) BEFORE closing the windows, so React never
      // reconciles portal-child removal against an already-closed document.
      const cv = focusCoversRef.current; setCovers([]); exitFocus(cv);
      updateGlobal({ focusMode: false });
      return;
    }
    const res = await enterFocus(document.documentElement, state.global.focusDim ?? 0.92);
    setCovers(res.covers);
    updateGlobal({ focusMode: true });
    const msg = {
      unsupported: t('Focus on. Multi-monitor blackout needs Chrome or Edge — app is fullscreen only.'),
      denied: t('Focus on. Allow “window management” to black out other monitors.'),
      single: t('Focus on. Only one monitor detected.'),
      blocked: t('Focus on. Allow pop-ups to black out other monitors.'),
      ok: t.n('Focus on. Blacked out {n} other monitor.', 'Focus on. Blacked out {n} other monitors.', res.covers.length),
    }[res.reason];
    if (msg) setStatus(msg);
  }
  // Keep cover dimness live as the slider moves; tear focus down if the user Escapes fullscreen.
  useEffect(() => {
    if (state.global.focusMode) repaintCovers(focusCoversRef.current, state.global.focusDim ?? 0.92);
  }, [state.global.focusDim, state.global.focusMode]);
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && state.global.focusMode) {
        const cv = focusCoversRef.current; setCovers([]); exitFocus(cv);
        updateGlobal({ focusMode: false });
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [state.global.focusMode, updateGlobal]);
  // Closing the blackout (cover) windows directly should also end focus mode — otherwise the chrome
  // keeps fading. They're separate windows that can't notify us, so poll: once they're all gone, tear
  // focus down (exit fullscreen, drop focus-on).
  useEffect(() => {
    if (!state.global.focusMode) return undefined;
    if (!focusCoversRef.current?.length) return undefined; // single monitor / pop-ups blocked: nothing to watch
    const id = setInterval(() => {
      const all = focusCoversRef.current || [];
      const live = all.filter((w) => w && !w.closed);
      if (live.length === all.length) return; // nothing closed since last check
      if (!live.length) {
        // Last cover closed → end focus (unmount portals first, then close/exit fullscreen).
        setCovers([]); exitFocus(all); updateGlobal({ focusMode: false });
      } else {
        // Some (not all) covers closed → drop them from state so their portals unmount and we stop
        // rendering into a dead document each tick (leak). Focus stays on for the remaining monitors.
        setCovers(live);
      }
    }, 800);
    return () => clearInterval(id);
  }, [state.global.focusMode, updateGlobal]);
  // Never leave orphaned cover windows behind if the app tab goes away.
  useEffect(() => {
    const onHide = () => exitFocus(focusCoversRef.current);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  // Shared to the app (Web Share Target, installed PWA): text opens as a document; a link opens Grab
  // from Web URL pre-filled. The query is cleared so a reload doesn't re-open it.
  // Three ways a share arrives: this page's own URL (nothing was open), the installed app's
  // launchQueue (Chrome focuses the open window — launch_handler focus-existing — instead of loading
  // the URL), or a second browser tab that hit the single-instance guard and posted it via storage.
  const openShared = (sh) => {
    if (!sh) return;
    if (sh.kind === 'text') openFiles([new File([sh.title && sh.title !== 'Shared text' ? `${sh.title}

${sh.text}` : sh.text], shareFileName(sh.title, ''), { type: 'text/plain' })]);
    else openDialog({ kind: 'web-grab', url: sh.url });
  };
  const openSharedRef = useRef(openShared);
  openSharedRef.current = openShared;
  const [shared] = useState(() => sharedPayload(window.location.search));
  // Back closes what is open instead of leaving the app, and a panel has an address (standard 39).
  const overlay = state.modal ? (state.modal.kind === 'disclaimer' ? null : state.modal.kind) : (state.panels.find((p) => p.id === state.activePanelId)?.kind || null);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = !!state.modal;
  const [landed] = useState(() => addressOf(window.location.hash));
  const navReady = useRef(false);
  useEffect(() => {
    if (!state.globalHydrated || !state.sessionReady) return undefined; // restoring tabs would put the panel away again
    const bare = window.location.pathname + window.location.search;
    if (!navReady.current) {
      navReady.current = true;
      // A reload keeps the old entry's state: start clean, then reopen the panel the address names.
      if (window.history.state?.trOverlay) window.history.replaceState(null, '', bare);
      if (landed && !overlay) { openDialog(landed); return undefined; }
    }
    const step = overlayStep(window.history.state?.trOverlay, overlay);
    if (step === 'push') window.history.pushState({ trOverlay: overlay }, '', `${bare}#/${overlay}`);
    else if (step === 'replace') window.history.replaceState({ trOverlay: overlay }, '', `${bare}#/${overlay}`);
    else if (step === 'back') window.history.back();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay, state.globalHydrated, state.sessionReady]);
  useEffect(() => {
    const pop = () => {
      if (window.history.state?.trOverlay || !overlayRef.current) return;
      // A modal closes; a panel is put away (its tab stays), so Back never loses work.
      if (modalOpenRef.current) closeDialog(); else setActivePanel(null);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!state.globalHydrated) return; // after settings load, or the restore would sweep it away
    if (shared) { window.history.replaceState(null, '', window.location.pathname + window.location.hash); openShared(shared); }
    window.launchQueue?.setConsumer?.((params) => { try { openSharedRef.current(sharedPayload(new URL(params.targetURL).search)); } catch { /* not a share */ } });
    const onStorage = (e) => {
      if (e.key !== SHARE_INBOX || !e.newValue) return;
      try { openSharedRef.current(JSON.parse(e.newValue)); localStorage.removeItem(SHARE_INBOX); } catch { /* bad payload */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.globalHydrated]);

  // A challenge link opens straight into its drill — on the active tab (drills don't use its text),
  // or on a small placeholder document when nothing is open. The fragment is cleared so a reload
  // doesn't re-run it.
  useEffect(() => {
    const c = pendingChallenge;
    if (!c) return;
    if (window.location.hash.includes('challenge=')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (!activeTab) {
      if (!state.tabs.length) openFiles([new File([t('Typing challenge. The drill is generated from the link, so this page only hosts it.')], 'Typing challenge.txt', { type: 'text/plain' })]);
      return; // re-runs once the tab is active
    }
    patchSettings(activeTab.id, {
      typing: { ...activeTab.settings.typing, enabled: true, mode: c.mode, runMode: c.runMode, runLimit: c.limit },
      readAloud: false,
      speaking: { ...activeTab.settings.speaking, enabled: false },
    });
    setChallenge(c);
    setPendingChallenge(null);
    const cp = { limit: c.limit, mode: c.mode, wpm: c.wpm };
    const challengeMsg = c.runMode === 'words'
      ? (c.wpm ? t('Typing challenge: {limit} words of {mode} — beat {wpm} wpm.', cp) : t('Typing challenge: {limit} words of {mode}.', cp))
      : (c.wpm ? t('Typing challenge: {limit} s of {mode} — beat {wpm} wpm.', cp) : t('Typing challenge: {limit} s of {mode}.', cp));
    setStatus(`🔗 ${challengeMsg}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingChallenge, activeTab?.id]);
  // Closing typing ends the challenge (only on a real on → off, not while a tab is still arriving).
  const typingWasOn = useRef(false);
  useEffect(() => {
    const on = !!activeTab?.settings.typing?.enabled;
    if (typingWasOn.current && !on) setChallenge(null);
    typingWasOn.current = on;
  }, [activeTab?.settings.typing?.enabled]);

  // ── Typing plan runner ──────────────────────────────────────────────────────────────────────
  // A plan runs step by step, set by set; each step's drill config is pushed into the typing
  // settings, and the step's description is spoken (TTS) at the start of its first set. TypingRun is
  // keyed by step+set so each set is a fresh run.
  function configureTypingForStep(step) {
    const tab = activeTabRef.current;
    if (!tab) return;
    patchSettings(tab.id, {
      typing: { ...tab.settings.typing, enabled: true, mode: step.mode, runMode: step.runMode, runLimit: step.runLimit },
      readAloud: false,
      speaking: { ...tab.settings.speaking, enabled: false },
    });
  }
  function startPlan(plan) {
    if (!activeTab || !plan?.steps?.length) return;
    const step0 = plan.steps[0];
    configureTypingForStep(step0);
    setPlan({ plan, step: 0, set: 0 });
    closeDialog();
    setStatus(`▶ ${t('Plan “{name}” — step {step}/{total}.', { name: plan.name, step: 1, total: plan.steps.length })}`);
    if (step0.description) setTimeout(() => speak(step0.description, {}), 250); // first set of step 0
  }
  function advancePlan() {
    const ps = planStateRef.current;
    const tab = activeTabRef.current;
    if (!ps || !tab) return;
    const { plan, step, set } = ps;
    const cur = plan.steps[step];
    if (set + 1 < Math.max(1, cur.sets || 1)) {
      setPlan({ plan, step, set: set + 1 }); // same step, next set — no spoken description
      return;
    }
    if (step + 1 < plan.steps.length) {
      const next = plan.steps[step + 1];
      configureTypingForStep(next);
      setPlan({ plan, step: step + 1, set: 0 });
      setStatus(t('Plan “{name}” — step {step}/{total}.', { name: plan.name, step: step + 2, total: plan.steps.length }));
      if (next.description) setTimeout(() => speak(next.description, {}), 200); // first set of the new step
      return;
    }
    // plan complete
    patchSettings(tab.id, { typing: { ...tab.settings.typing, enabled: false } });
    setPlan(null);
    setStatus(`🏁 ${t('Plan “{name}” complete.', { name: plan.name })}`);
  }
  function exitPlan() {
    const tab = activeTabRef.current;
    if (tab) patchSettings(tab.id, { typing: { ...tab.settings.typing, enabled: false } });
    setPlan(null);
    cancelSpeech();
  }

  // Keyboard shortcuts. Bound once; all live values come from kbdRef (refreshed each render). Layered:
  // Esc (works even in fields) → nothing else in a field → global Ctrl/F1 combos → reading-surface keys
  // (only when no dialog tab is focused and focus isn't on a control). See the Help → Keyboard guide.
  useEffect(() => {
    function onKey(e) {
      const target = e.target;
      const k = kbdRef.current;
      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      const key = (e.key || '').toLowerCase();
      const inField = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
      const inDialog = !!(k.state.modal || k.state.panels.some((p) => p.id === k.state.activePanelId));

      // Escape works from anywhere: leave full-screen reading, close a footnote, else the dialog tab.
      if (e.key === 'Escape') {
        if (k.immersiveRef?.current) { k.setImmersive(false); return; }
        if (k.showFootnote) { k.setShowFootnote(false); return; }
        // In a dialog's text box / filter, the first Escape just leaves the field — closing the whole
        // panel (and losing what you'd typed) from a filter box was too easy. A second Escape closes.
        if (inDialog && inField && target.type !== 'checkbox' && target.type !== 'radio') { target.blur(); return; }
        if (inDialog) { k.closeDialog(); }
        return;
      }
      if (inField) return; // never hijack keys while typing into a field

      // ── Global (work with or without a dialog open) ────────────────────────────
      if (e.key === 'F1' || (e.key === '?' && !ctrl)) { e.preventDefault(); k.openDialog({ kind: 'help' }); return; } // ? lists the keys
      if (ctrl && (e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); k.cycleTabs(e.key === 'PageUp' ? -1 : 1); return; }
      if (ctrl && !shift) {
        if (key === 'o') { e.preventDefault(); k.triggerOpen('.txt,.md,.csv,.log'); return; }
        if (key === 'd') { e.preventDefault(); k.triggerOpen(DOC_EXTS); return; }
        if (key === 'b') { e.preventDefault(); k.openClipboard(); return; }
        if (key === 'f') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'find' }); return; }
        if (key === 'g') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'goto' }); return; }
        if (key === 't') { e.preventDefault(); k.openDialog({ kind: 'stats' }); return; }
        if (key === 'h') { e.preventDefault(); k.openDialog({ kind: 'literary-journey', tab: 'rhistory' }); return; }
        if (key === 'i') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'proper-names' }); return; }
        if (key === ',') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'tab-settings' }); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); if (!inDialog) k.nav('prevPara'); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); if (!inDialog) k.nav('nextPara'); return; }
      }
      if (ctrl && shift) {
        if (key === 'f') { e.preventDefault(); if (k.activeTab) k.setShowFootnote((s) => !s); return; }
        if (key === 'a') { e.preventDefault(); k.openDialog({ kind: 'audiobook' }); return; }
        if (key === 'n') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'notes' }); return; }
        if (key === 't') { e.preventDefault(); if (k.activeTab) k.openDialog({ kind: 'tts-popup' }); return; }
        if (key === 'g') { e.preventDefault(); k.openDialog({ kind: 'grab' }); return; }
      }
      if (ctrl) return; // any other Ctrl/Cmd combo is the browser's

      // ── Reading surface (only while actually reading — no dialog tab, focus not on a control) ─────
      // "/" in a panel jumps to its first table filter (Library, Files, queues, Audiobook Centre…).
      if (inDialog && e.key === '/' && !ctrl) {
        const f = [...document.querySelectorAll('.lj-filter-row input, .ab-filter-row input, .lj-cand-filters input, .colf-text')].find((el) => el.offsetParent);
        if (f) { e.preventDefault(); f.focus(); f.select?.(); return; }
      }
      if (inDialog) return;
      if (typingOnRef.current) return; // typing overlay owns the keys — no reading nav underneath
      const onControl = !!(target.closest && target.closest('button, a[href], [role="button"]'));
      if (e.key === ' ' || e.code === 'Space') { if (onControl) return; e.preventDefault(); k.playPause(); return; }
      // A focused control keeps its own keys. PgUp/PgDn have no job on a button, and a button just
      // clicked keeps the focus, so they still turn the page, unless the button sits in something
      // that scrolls (a panel's list), which they then scroll as usual.
      const pageKey = e.key === 'PageUp' || e.key === 'PageDown';
      const inScroller = (el, self) => { for (let a = self ? el : el.parentElement; a && a !== document.body; a = a.parentElement) if (a.scrollHeight > a.clientHeight + 1 && /(auto|scroll)/.test((a.ownerDocument.defaultView || window).getComputedStyle(a).overflowY)) return true; return false; };
      if (onControl && !(pageKey && !inScroller(target))) return;
      if (e.key === 'ArrowLeft') { k.nav('prevWord'); return; }
      if (e.key === 'ArrowRight') { k.nav('nextWord'); return; }
      // Outside scroll-to-read, with the view following the place, the Lines pane does its own
      // scrolling: the browser's line scroll on top of it would nudge a page that was just turned.
      // (In scroll-to-read the plain scroll is the point, and with centring off it is the reader's.)
      // (Not while some other list has the focus, or was the last thing clicked, which is what the
      // browser then scrolls: a panel's arrows scroll it, as before. A key passed on from a panel
      // in a window of its own says what it was aimed at there: e.poAt, set by Floaty's PopOut.)
      const at = e.poAt || (target === document.body && lastDownRef.current?.isConnected ? lastDownRef.current : target);
      const ownView = !k.state.global.scrollAdvances && k.activeTab?.settings.centerOnCurrent && !(inScroller(at, true) && !at.closest?.('.line-pane'));
      if (e.key === 'ArrowUp') { if (ownView) e.preventDefault(); k.nav('prevLine'); return; }
      if (e.key === 'ArrowDown') { if (ownView) e.preventDefault(); k.nav('nextLine'); return; }
      if (e.key === 'PageUp') { e.preventDefault(); k.pageLines(-1); return; }
      if (e.key === 'PageDown') { e.preventDefault(); k.pageLines(1); return; }
      if (e.key === 'Home') { k.nav('restart'); return; }
      if (e.key === '-' || e.key === '_') { k.adjustWpm(-25); return; }
      if (e.key === '=' || e.key === '+') { k.adjustWpm(25); return; }
      if (e.key >= '1' && e.key <= '9') { k.togglePane(Number(e.key)); return; }
      if (key === 'j') { k.jumpToCurrent(); return; }
      if (key === 'u') { k.jumpToFrontier(); return; }
      if (key === 'g') { k.jumpToGap(); return; }
      if (key === 'a') { k.toggleReadAloud(); return; }
      if (key === 's') { k.toggleScrollRead(); return; }
      if (key === 'v') { k.toggleAudioCtrl(); return; }
      if (key === 'r') { k.toggleSpeaking(); return; }
      if (key === 'f') { k.toggleFocusMode(); return; }
      if (key === 'b') { k.toggleBlueLight(); return; }
      if (key === 'i') { k.dispatch({ type: 'TOGGLE_INCOGNITO' }); return; }
    }
    const onDown = (e) => { lastDownRef.current = e.target; };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown, true); };
  }, []);

  // `only` = 'untracked' | 'unfinished' (File menu): the picker is the same, but each document is
  // judged after it parses and dropped if it fails — so a folder of mostly-done reading can be
  // opened wholesale and only the ones still needing attention become tabs.
  async function triggerOpen(accept, only = null) {
    let skipIf = null;
    if (only) {
      const infoFor = await openFilterContext(state.global.readingList?.shelves || {});
      // A reason CODE ('tracked' / 'finished'); AppContext words the status sentence for it.
      skipIf = async (doc) => (skipOpen(only, await infoFor(doc.contentChecksum)) ? (only === 'unfinished' ? 'finished' : 'tracked') : null);
    }
    // Prefer the File System Access picker: it hands back handles, which is what lets
    // File → Show File Location reopen the OS dialog in that document's folder later.
    if (revealSupported()) {
      try {
        const exts = accept.split(',').map((s) => s.trim()).filter((s) => s.startsWith('.'));
        const picked = await window.showOpenFilePicker({
          multiple: true, id: 'tachyread-open',
          // The picker validates these keys as real MIME types, so the extension list hangs off a
          // generic one rather than a wildcard.
          ...(exts.length ? { types: [{ description: t('Documents'), accept: { 'application/octet-stream': exts } }] } : {}),
        });
        for (const h of picked) await rememberFile(h);
        openFiles(await Promise.all(picked.map((h) => h.getFile())), { skipIf });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;  // user cancelled
        /* anything else: fall through to the plain input below */
      }
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = accept;
    input.onchange = () => input.files?.length && openFiles(input.files, { skipIf });
    input.click();
  }

  // Drag-drop file open
  useEffect(() => {
    function onDragOver(e) {
      e.preventDefault();
      setDragOver(true);
    }
    function onDragLeave(e) {
      if (e.target === document.documentElement || e.relatedTarget == null) setDragOver(false);
    }
    function onDrop(e) {
      e.preventDefault();
      setDragOver(false);
      const files = e.dataTransfer?.files;
      if (files && files.length) openFiles(files);
      // Dropped items also carry a handle in Chromium — remember it so Show File Location works.
      for (const it of e.dataTransfer?.items || []) {
        it.getAsFileSystemHandle?.().then(rememberFile).catch(() => {});
      }
    }
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
    };
  }, [openFiles]);

  // Which physical keyboard is in front of you — stamped onto every typing run (see
  // features/keyboards.js for why detection is best-effort). Re-checked when a linked HID board is
  // plugged or unplugged, and on window focus, which is when an OS layout switch usually lands.
  const knownKeyboards = useRef(state.global.keyboards);
  knownKeyboards.current = state.global.keyboards;
  const activeIdRef = useRef(state.global.activeKeyboard);
  useEffect(() => {
    if (!state.globalHydrated) return undefined; // the known-keyboards list isn't real until stored settings load
    let alive = true;
    async function sync() {
      const kb = await detectKeyboard();
      if (!alive) return;
      setActiveKeyboard(kb);
      if (!kb) return;
      const known = knownKeyboards.current || [];
      const isNew = !known.some((k) => k.id === kb.id);
      if (!isNew && activeIdRef.current === kb.id) return; // nothing changed — don't churn settings
      activeIdRef.current = kb.id;
      updateGlobal(isNew ? { keyboards: upsertKeyboard(known, kb), activeKeyboard: kb.id } : { activeKeyboard: kb.id });
    }
    sync();
    window.addEventListener('focus', sync);
    navigator.hid?.addEventListener?.('connect', sync);
    navigator.hid?.addEventListener?.('disconnect', sync);
    return () => {
      alive = false;
      window.removeEventListener('focus', sync);
      navigator.hid?.removeEventListener?.('connect', sync);
      navigator.hid?.removeEventListener?.('disconnect', sync);
    };
  }, [updateGlobal, state.globalHydrated]);

  // Advance by reading aloud: one long-lived recogniser (Chrome/Edge). Each result is aligned against
  // the text just ahead (features/speakAlign.js) and the position jumps past what was matched. It
  // used to restart on every word and compare the phrase to ONE word, so a sentence read quickly
  // moved one word and a short sound could match almost anything.
  speakRef.current = { tab: activeTab, stepWord };
  const speakingOn = !!activeTab?.settings.speaking?.enabled;
  useEffect(() => {
    if (!speakingOn || !activeTab) return undefined;
    if (!speechRecognitionSupported()) {
      setStatus(t('Follow my voice needs Chrome or Edge (Web Speech Recognition).'));
      patchSettings(activeTab.id, { speaking: { ...activeTab.settings.speaking, enabled: false } });
      return undefined;
    }
    spokenWordsRef.current = 0;
    const lang = docLang.bcp || navigator.language || 'en-US';
    // This session's compact quality record (features/speechLog.js), saved when it ends.
    const sess = speechSession({
      cs: activeTab.doc?.contentChecksum, name: activeTab.doc?.fileName, lang,
      strict: strictnessOf(speakParams(activeTab.settings.speaking || {})), from: activeTab.settings.wordIndex,
    });
    speechSessRef.current = sess;
    const heardQ = new Map(), spokenWords = activeTab.doc.words; // word → how well it matched, for "Speak, then check"
    // Face camera → presenting scores for this session (Biometric → Presenting score). The camera
    // itself is brought up by the attention-monitor effect, which hands every frame to this scorer.
    // Always there: frames only arrive while the presenting score is on, so turning it on
    // mid-session counts from then (summary() is null when it never saw a frame).
    const face = presentingScorer();
    presentingRef.current = face;
    setSpeakInfo({ status: 'starting', lang });
    let stopped = false;
    let restartTimer = 0, silentTimer = 0, lastResultAt = 0;
    // Heard words already spent on a move, per recogniser phrase: Chrome re-sends the whole phrase
    // as it grows, and re-aligning those stale words let common ones match far ahead (racing).
    let phrase = -1, usedHeard = 0;
    const r = createRecognizer({
      lang,
      // No confidence gate: lining up with the actual text is far better evidence than the
      // recogniser's own (often low, and 0 for interim) confidence score.
      onResult: ({ transcript, isFinal, index }) => {
        const { tab, stepWord: step } = speakRef.current;
        const cfg = tab?.settings.speaking || {};
        if (!tab?.doc || (!isFinal && cfg.allowPartial === false)) return;
        const wi = tab.settings.wordIndex;
        if (index !== phrase) { phrase = index; usedHeard = 0; }
        const hit = alignOrResync(tab.doc.words, wi, transcript, { ...speakParams(cfg), fromHeard: usedHeard });
        if (hit) usedHeard = hit.usedHeard;
        let move = null;
        if (hit) {
          spokenWordsRef.current += hit.to - wi;
          step(hit.to - wi, { src: 'speak' });
          // Flash the words just passed, brighter the better they were read (setting: glow/pop/off).
          const qs = moveQuality(hit.pairs, wi, hit.to);
          playWordFx(qs, cfg.wordFx || 'glow');
          sess.move(qs, hit.to);
          for (const [w, v] of qs) heardQ.set(w, v);
          move = hit.resync
            ? t.n('+{n} word (found your place)', '+{n} words (found your place)', hit.to - wi)
            : t.n('+{n} word', '+{n} words', hit.to - wi);
        } else if (isFinal) { move = t('no match near your place'); sess.miss(); }
        // Filler words (um, uh, you know…) that aren't in the text around your place.
        const nf = isFinal ? countFillers(transcript, tab.doc.words.slice(Math.max(0, wi - 12), wi + 60).join(' ')) : 0;
        if (nf) sess.fillers(nf);
        lastResultAt = Date.now();
        setSpeakInfo((si) => ({
          ...si, status: 'listening', error: null, heard: transcript, final: isFinal, move: move || si.move,
          fillers: (si.fillers || 0) + nf, since: si.since || Date.now(),
          // What the card lines up: heard words vs the text from where you were.
          trace: hit ? { from: wi, to: hit.to, pairs: hit.pairs } : (isFinal ? { from: wi, to: wi, pairs: null } : si.trace),
        }));
      },
      onError: (err) => {
        if (err === 'no-speech' || err === 'aborted') return; // silence / our own stop — not a problem
        // These won't fix themselves by retrying; stop and say why.
        if (['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture'].includes(err)) stopped = true;
        setSpeakInfo((si) => ({ ...si, error: err }));
      },
    });
    if (!r) return undefined;
    r.onstart = () => setSpeakInfo((si) => ({ ...si, status: 'listening' }));
    // Speech detected but no words back after a while = the online speech service isn't answering
    // (the commonest silent failure) — say so instead of looking stuck.
    r.onspeechstart = () => {
      const at = Date.now();
      clearTimeout(silentTimer);
      silentTimer = setTimeout(() => { if (!stopped && lastResultAt < at) setSpeakInfo((si) => ({ ...si, error: 'no-words' })); }, 8000);
    };
    // Chrome ends a session after silence or ~a minute; carry on (briefly delayed so a failing
    // service can't spin).
    r.onend = () => {
      if (stopped) return;
      setSpeakInfo((si) => ({ ...si, status: 'restarting' }));
      restartTimer = setTimeout(() => { if (!stopped) { try { r.start(); } catch { /* already starting */ } } }, 250);
    };
    try { r.start(); } catch (e) { setSpeakInfo((si) => ({ ...si, error: e?.message || 'start failed' })); }
    recognizerRef.current = r;
    return () => {
      stopped = true;
      clearTimeout(restartTimer);
      clearTimeout(silentTimer);
      try { r.stop(); } catch { /* ignore */ }
      recognizerRef.current = null;
      speechSessRef.current = null;
      presentingRef.current = null;
      const rec = sess.finish();
      if (stateGlobalRef.current.speakCheck) {
        const weak = weakestSentences(spokenWords, heardQ);
        if (weak.length) setAid({ title: t('Worth another go'), sub: t('The sentences that matched your voice least'), hear: true, lines: weak.map((w) => ({ ...w, label: t('{n}% matched', { n: w.q }) })) });
      }
      const fs = face?.summary();
      if (fs) {
        rec.face = fs;
        const scores = [t('eye contact {n}', { n: fs.eyeContact }), t('head steadiness {n}', { n: fs.headSteadiness })];
        if (fs.expressiveness != null) scores.push(t('expressiveness {n}', { n: fs.expressiveness }));
        if (fs.articulation != null) scores.push(t('articulation {n}', { n: fs.articulation }));
        setStatus(`🎥 ${t('Presenting (0–100): {scores}.', { scores: scores.join(', ') })}`);
      }
      // Kept on this device (Data → Speech log) and added to shared-speech.json in the reader's cloud
      // for SpeechImprover.
      if (keepSession(rec)) {
        appendSpeechLog(rec); shareSpeechLog(speakingLogName(rec), speakingLog(rec)); sessionEnded();
        window.appFont?.logSession?.({ kind: 'speak', minutes: ((rec.end || rec.at) - rec.at) / 60000, id: `speech:${rec.at}`, at: rec.end || rec.at }); // hub ledger
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id, speakingOn, docLang.bcp]);

  // Audiobook recording: capture per-line clips
  useEffect(() => {
    if (!activeTab) return;
    const want = !!activeTab.settings.audiobookRec;
    const curLine = getLineIndex(activeTab.doc, activeTab.settings.wordIndex);
    if (!want) {
      if (audioRecRef.current.rec) {
        try { audioRecRef.current.rec.stop(); } catch { /* ignore */ }
        audioRecRef.current = { rec: null, lineIndex: -1 };
      }
      return;
    }
    if (audioRecRef.current.lineIndex === curLine && audioRecRef.current.rec) return;
    // line changed: stop previous, start new
    if (audioRecRef.current.rec) {
      try { audioRecRef.current.rec.stop(); } catch { /* ignore */ }
    }
    const targetLine = curLine;
    recordClip({
      onStop: ({ blob, durationMs }) => {
        saveAudioClip(activeTab.doc.contentChecksum, targetLine, blob, durationMs).catch(() => {});
      },
    }).then((rec) => {
      audioRecRef.current = { rec, lineIndex: targetLine };
    });
    return () => {
      if (audioRecRef.current.rec) {
        try { audioRecRef.current.rec.stop(); } catch { /* ignore */ }
        audioRecRef.current = { rec: null, lineIndex: -1 };
      }
    };
    // eslint-disable-next-line
  }, [activeTab?.id, activeTab?.settings.audiobookRec, activeTab?.settings.wordIndex]);

  // Audio control (voice + clap)
  useEffect(() => {
    if (!activeTab?.settings.audioCtrl) {
      if (audioCtrlRef.current) {
        try { audioCtrlRef.current.stop(); } catch { /* ignore */ }
        audioCtrlRef.current = null;
      }
      if (clapRef.current) {
        try { clapRef.current.stop(); } catch { /* ignore */ }
        clapRef.current = null;
      }
      if (micScopeRef.current) { try { micScopeRef.current.stop(); } catch { /* ignore */ } micScopeRef.current = null; setMicScope(null); }
      return;
    }
    // Oscilloscope: a live waveform of the incoming mic audio while listening.
    if (micScopeSupported()) {
      startMicScope().then((s) => { micScopeRef.current = s; setMicScope(s); }).catch(() => {});
    }
    const mode = state.global.audioCtrlMode || 'Both';
    if (mode === 'Voice' || mode === 'Both') {
      const r = startVoiceCommands({
        // Match against the user's editable phrase list (read live via the ref so edits apply without
        // toggling voice off/on). Returns a commandId the registry runs. A matched phrase ALWAYS
        // feeds trigger sequences — even a disabled row (its direct command just doesn't fire).
        match: (heard) => {
          const row = matchVoiceRow(heard, voiceCommandsRef.current);
          if (row) seqFeedRef.current?.(`v:${row.phrase}`);
          return matchVoice(heard, voiceCommandsRef.current);
        },
        onHeard: ({ transcript, isFinal, command }) => {
          if (!isFinal) return;
          if (command) publishHandPose({ emoji: '🎤', ts: Date.now() }); // a mic beside the avatar on a voice command
          pushBioLog({ source: 'voice', text: transcript, action: command ? actionLabel(command) : null, tone: command ? 'valid' : 'noop' });
        },
        onCommand: (cmd) => { if (!typingOnRef.current) runCommand(cmd, cmdCtx()); },
      });
      audioCtrlRef.current = r;
    }
    if (mode === 'Claps' || mode === 'Both') {
      startClapDetector((claps) => {
        // A disabled clap mapping (clapOff) is preserved but doesn't fire directly — it can still
        // be a sequence step.
        const cmdId = clapCfgRef.current.off[claps] ? null : clapCfgRef.current.map[claps];
        if (cmdId && !typingOnRef.current) runCommand(cmdId, cmdCtx());
        publishHandPose({ emoji: '👏', ts: Date.now() }); // and the clap beside the avatar
        pushBioLog({ source: 'voice', text: `👏 × ${claps}`, action: cmdId ? actionLabel(cmdId) : null, tone: cmdId ? 'valid' : 'noop' });
        seqFeedRef.current?.(`c:${claps}`);
      }).then((cd) => (clapRef.current = cd)).catch(() => {});
    }
    return () => {
      if (audioCtrlRef.current) try { audioCtrlRef.current.stop(); } catch { /* ignore */ }
      audioCtrlRef.current = null;
      if (clapRef.current) try { clapRef.current.stop(); } catch { /* ignore */ }
      clapRef.current = null;
      if (micScopeRef.current) { try { micScopeRef.current.stop(); } catch { /* ignore */ } micScopeRef.current = null; setMicScope(null); }
    };
    // eslint-disable-next-line
  }, [activeTab?.id, activeTab?.settings.audioCtrl, state.global.audioCtrlMode]);

  // First-run disclaimer (seizure / not-advice / non-affiliation). Shown once;
  // reopen any time from Reader → About / Disclaimer.
  useEffect(() => {
    try {
      if (!localStorage.getItem('tachyread-disclaimer-ack')) openDialog({ kind: 'disclaimer' });
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line
  }, []);

  // Once-a-day desktop nudge to warm up the eyes before reading. Waits for stored settings to load
  // (globalHydrated) so a lastPrompt saved earlier today isn't missed, fires at most once per local
  // day, and never on mobile (the drills want a steady head + a real screen). Dismissed silently.
  const [warmupNudge, setWarmupNudge] = useState(false);
  const nudgeCheckedRef = useRef(false);
  useEffect(() => {
    if (nudgeCheckedRef.current || !state.globalHydrated || isCompact) return;
    nudgeCheckedRef.current = true;
    let acked = true;
    try { acked = !!localStorage.getItem('tachyread-disclaimer-ack'); } catch { /* ignore */ }
    if (!acked) return;
    const ew = state.global.eyeWarmup || {};
    if (ew.prompt === false) return;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (ew.lastPrompt === today) return;
    setWarmupNudge(true);
    updateGlobal({ eyeWarmup: { ...ew, lastPrompt: today } }); // stamp so it fires once/day even if ignored
  }, [state.globalHydrated, isCompact, state.global.eyeWarmup, updateGlobal]);
  function dismissWarmupNudge() { setWarmupNudge(false); }

  // Remember the pane setup (Fast Reader / Lines / ToC / Stats / Source / Index) across launches on
  // desktop: restore the saved layout once stored settings hydrate, then persist every toggle.
  // Compact screens keep their own minimal boot layout (panes stack there, so a wide-open desktop
  // layout would be a long scroll), and chips/faces already persist via their own settings.
  const paneRestoredRef = useRef(false);
  useEffect(() => {
    if (paneRestoredRef.current || !state.globalHydrated) return;
    paneRestoredRef.current = true;
    if (isCompact || !state.global.paneLayout) return;
    // Migration: a saved layout identical to the OLD boot default (Fast Reader on, ToC off) was
    // never a choice — it's the old default echoed back by persistence. Skip restoring it so the
    // new default (ToC + Lines) applies; the persist effect below then overwrites the stored copy.
    // A layout that differs in ANY pane was arranged on purpose and is restored untouched.
    const pl = state.global.paneLayout;
    const oldDefault = pl.showRsvp && pl.showLines && !pl.showToc && pl.showStats && !pl.showSource && !pl.showIndex;
    if (oldDefault) return;
    dispatch({ type: 'SET_PANES', panes: state.global.paneLayout });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.globalHydrated]);
  useEffect(() => {
    if (!paneRestoredRef.current || isCompact) return;
    const pl = {
      showRsvp: !!state.showRsvp, showLines: state.showLines !== false, showToc: !!state.showToc,
      showStats: !!state.showStats, showSource: !!state.showSource, showIndex: !!state.showIndex,
      showNotes: !!state.showNotes, showMaps: !!state.showMaps, showCast: !!state.showCast,
    };
    if (JSON.stringify(pl) === JSON.stringify(state.global.paneLayout)) return;
    updateGlobal({ paneLayout: pl });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.showRsvp, state.showLines, state.showToc, state.showStats, state.showSource, state.showIndex, state.showNotes, state.showMaps, state.showCast]);

  // "Add to Trackyread" nudge: when an UNTRACKED document is opened, offer to add it to the tracker
  // right then. Fires on interactive opens only (openDoc emits the event for non-silent, non-incognito
  // opens); skipped when already bound, when the user turned it off, or once per checksum this session.
  const [trackNudge, setTrackNudge] = useState(null); // { checksum, fileName, words } | null
  // Reading helpers (App Settings → Reading helpers), all off until switched on.
  const useCs = activeTab?.doc?.contentChecksum, useMode = modeOf(activeTab?.settings);
  const inUse = playing || useMode === 'type' || useMode === 'speak';
  const workTheme = useWorkTheme(useCs).theme; // the work's own cursor, when its Trackyread book has one
  // When and how each book was last used: Recap and Step back measure the break from it, Continue
  // reopens in that mode. This device only.
  useEffect(() => {
    if (!useCs || !inUse || state.incognito) return undefined;
    noteUse(useCs, { mode: useMode });
    return () => noteUse(useCs, { at: Date.now() });
  }, [useCs, inUse, useMode, state.incognito]);
  // Continue (Trackyread's Up-next tile): reopen the book in the way it was last used.
  useEffect(() => {
    let want = null;
    try { want = JSON.parse(sessionStorage.getItem('tr-continue') || 'null'); } catch { /* not ours */ }
    if (!useCs || want?.cs !== useCs || state.activePanelId) return;
    sessionStorage.removeItem('tr-continue');
    if (['listen', 'type', 'speak'].includes(want.mode) && useMode !== want.mode) patchSettings(activeTab.id, modePatch(want.mode, activeTab.settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useCs, state.activePanelId]);
  // Audio ready ahead: a little after you settle in a place, make the audio to the end of the next section.
  const aheadSpot = Math.floor((activeTab?.settings.wordIndex || 0) / 2000);
  useEffect(() => {
    if (!state.global.renderAhead || !useCs || state.incognito) return undefined;
    const tab = activeTab;
    const id = setTimeout(() => {
      renderAhead({ doc: tab.doc, entries: getTocEntries(tab), wordIndex: tab.settings.wordIndex, voice: state.global.kokoroLive })
        .then((n) => { if (n) setStatus(`🎧 ${t.n('Audio ready ahead: {n} passage made.', 'Audio ready ahead: {n} passages made.', n)}`); }).catch(() => {});
    }, 8000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.global.renderAhead, state.global.kokoroLive, useCs, aheadSpot, state.incognito]);
  const trackDismissed = useRef(new Set());
  useEffect(() => {
    const onOpened = async (e) => {
      const d = e.detail || {};
      if (!d.checksum || state.global.trackyreadNudge === false || state.incognito) return;
      if (trackDismissed.current.has(d.checksum)) return;
      try { const map = await getBinding(); if (map[d.checksum]) return; } catch { return; } // already tracked
      setTrackNudge(d);
    };
    window.addEventListener('tachyread-doc-opened', onOpened);
    return () => window.removeEventListener('tachyread-doc-opened', onOpened);
  }, [state.global.trackyreadNudge, state.incognito]);
  function dismissTrackNudge() { if (trackNudge) trackDismissed.current.add(trackNudge.checksum); setTrackNudge(null); }

  // Publish THIS device's open-file checksums for cross-device presence (a tab shows a badge if the
  // same file is open elsewhere). Written to IDB; it rides the next progress-sync push. Not in
  // incognito — that session leaves no trace. Keyed on the checksum list so tab-switches don't refire.
  const openCsKey = state.tabs.map((tab) => (tab.lazy ? tab.settings?.contentChecksum : tab.doc?.contentChecksum) || '').filter(Boolean).sort().join('|');
  useEffect(() => {
    if (state.incognito) return;
    setSelfPresence(openCsKey ? openCsKey.split('|') : []).catch(() => {});
  }, [openCsKey, state.incognito]);
  async function addToTrackyread(open) {
    const n = trackNudge;
    if (!n) return;
    trackDismissed.current.add(n.checksum);
    setTrackNudge(null);
    const book = bookFromOpenedDoc({ fileName: n.fileName, words: n.words });
    try {
      await saveLibraryBook(book);
      await setBinding(n.checksum, book.id); // fires tachyread-bindings-changed → tab dot + tiles refresh
      setStatus(t('Added “{title}” to Trackyread.', { title: book.title }));
      if (open) openDialog({ kind: 'literary-journey', tab: 'library', focusBookId: book.id });
    } catch (err) { setStatus(t('Could not add to Trackyread: {error}', { error: err?.message || err })); }
  }

  // Tab Settings → Profiles → "Load in all tabs". A lazy (not yet loaded) tab's settings live in its
  // stored record until it opens — patching only its placeholder would be lost on load — so those
  // records are written directly; loaded tabs go through the normal patch + persist path.
  async function applyProfileToAllTabs(data) {
    let n = 0;
    for (const tab of state.tabs) {
      patchSettings(tab.id, data);
      if (tab.lazy && tab.checksum) {
        const rec = await loadFile(tab.checksum).catch(() => null);
        if (rec) await saveFile({ ...rec, ...data, contentChecksum: rec.contentChecksum || tab.checksum, updatedAt: Date.now() }).catch(() => {});
      }
      n++;
    }
    setStatus(t.n('Applied the profile to all {n} open tab.', 'Applied the profile to all {n} open tabs.', n));
  }

  // The bar's ☁ when no Google account is on this device yet: sign in only — no upload, no download.
  // Must run straight off the click, since Google's popup needs the gesture.
  async function doDriveSignIn() {
    const cfg = state.global.sync;
    const p = cfg && getSyncProvider(cfg.provider);
    if (!p || p.id !== 'googleDrive') return openDialog({ kind: 'data' });
    const gate = p.available(cfg);
    if (gate !== true) return setStatus(gate?.reason || t('Google Drive sync isn’t available here.'));
    setStatus(t('Opening Google sign-in…'));
    try {
      await p.connect(cfg);
      updateGlobal({ sync: { ...cfg, profile: getDriveProfile() } });
      setStatus(t('Signed in to Google — ☁ now syncs this device.'));
    } catch (e) { setStatus(t('Google sign-in failed: {error}', { error: e?.message || e })); }
  }

  // One-click backup to the configured sync target (menu-bar ☁ Sync). Routes the user to setup when
  // the target isn't ready, otherwise pushes the backup and stamps lastSync.
  async function doSyncNow() {
    const cfg = state.global.sync;
    const p = cfg && getSyncProvider(cfg.provider);
    if (!p || !p.supported()) { setStatus(t('This browser can’t use that sync target — see File → Backup & Data.')); return; }
    const avail = p.available(cfg);
    if (avail !== true) { setStatus(avail.reason || t('Sync isn’t configured yet.')); openDialog({ kind: 'data' }); return; }
    setStatus(`☁ ${t('Backing up…')}`);
    try {
      const r = await backupToProvider(cfg.provider, cfg);
      updateGlobal({ sync: { ...cfg, lastSync: r.at } });
      setStatus(`☁ ${t('Backed up to {target} ({kb} KB).', { target: p.label, kb: Math.round(r.bytes / 1024) })}`);
    } catch (e) {
      setStatus(t('Sync failed: {error}', { error: e?.message || e }));
    }
  }

  // Auto-sync (when "Keep synced automatically" is on). Two halves, both fully silent — they only
  // reuse an existing grant and never pop a picker or sign-in on a timer:
  //   • boot: one two-way pull-merge-push so this device starts from the latest.
  //   • on change: a debounced push. The deps reset the 5s timer on every word step / settings tweak,
  //     so during continuous reading it never fires mid-stream — it pushes ~5s after you pause.
  const didBootSync = useRef(false);
  const pushTimer = useRef(null);
  const lastAutoPush = useRef(0);
  const autoReady = (cfg) => {
    const p = cfg?.auto ? getSyncProvider(cfg.provider) : null;
    return p && p.supported() && p.available(cfg) === true ? p : null;
  };
  useEffect(() => {
    const cfg = state.global.sync;
    if (didBootSync.current || !autoReady(cfg)) return;
    didBootSync.current = true;
    syncAllRef.current(cfg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.global.sync?.auto, state.global.sync?.provider]);
  // Both files, both ways (house standard 30): at launch, whenever the app comes back to the front or
  // the network returns (the phone picking up what the desktop did, and the other way round), and a
  // little after any Trackyread change. Silent: only with a sign-in this device already has.
  const syncAllRef = useRef(null);
  const lastSyncAll = useRef(0);
  syncAllRef.current = async (cfg = stateGlobalRef.current.sync) => {
    if (!autoReady(cfg) || Date.now() - lastSyncAll.current < 30000) return;
    lastSyncAll.current = Date.now();
    try { await syncLibraryWithProvider(cfg.provider, cfg, { silent: true }); } catch { /* offline: next time */ }
    (async () => {
      try {
        await syncWithProvider(cfg.provider, cfg, { silent: true });
        // The pull merged the remote global (fileDefaults, book groups, grab/audiobook markers) into
        // IDB but NOT into React state — adopt it, else the trailing sync-stamp write below would
        // overwrite the merged global with the stale in-memory copy (and never converge). Set state +
        // persist directly so the LWW settingsUpdatedAt from the merge is preserved (updateGlobal would
        // bump it, making this device falsely "newest").
        const fresh = await loadGlobal();
        const merged = { ...fresh, sync: { ...(fresh.sync || cfg), lastSync: Date.now(), profile: getDriveProfile() || cfg.profile } };
        dispatch({ type: 'SET_GLOBAL', global: merged });
        await saveGlobal(merged);
      } catch { /* offline or no prior grant — use “Sync now” in Data once to grant */ }
    })();
  };
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') syncAllRef.current?.(); };
    let libTimer = null;
    const libChanged = () => {
      clearTimeout(libTimer);
      libTimer = setTimeout(async () => {
        const cfg = stateGlobalRef.current.sync;
        if (autoReady(cfg)) { try { await syncLibraryWithProvider(cfg.provider, cfg, { silent: true }); } catch { /* next time */ } }
      }, 20000);
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    window.addEventListener('tachyread-library-changed', libChanged);
    return () => {
      clearTimeout(libTimer);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      window.removeEventListener('tachyread-library-changed', libChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const cfg = state.global.sync;
    const p = autoReady(cfg);
    if (!p) return undefined;
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(async () => {
      try {
        if (Date.now() - lastAutoPush.current < 20000) return; // min gap — don't hammer the API
        if (!(await p.isConnected())) return;                  // only when a silent session exists
        const r = await backupToProvider(cfg.provider, cfg, { silent: true });
        lastAutoPush.current = r.at;
        updateGlobal({ sync: { ...cfg, lastSync: r.at, profile: getDriveProfile() || cfg.profile } });
      } catch { /* silent — the Data dialog surfaces errors */ }
    }, 5000);
    return () => clearTimeout(pushTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tabs, state.global.settingsUpdatedAt, state.global.sync?.auto, state.global.sync?.provider]);

  // Cowork Sync scheduler: auto-runs per-action schedules from the AI/Cowork page — but only when
  // THIS device is the designated sync machine (ai.syncMachine). Viewers and undesignated devices
  // never fire. Runs are silent and land in the page's sync history.
  const globalSnapRef = useRef(state.global);
  globalSnapRef.current = state.global;
  useEffect(() => startCoworkScheduler({
    getGlobal: () => globalSnapRef.current,
    onRan: (ids) => setStatus(`🗓 ${t('Cowork schedule ran: {ids}', { ids: ids.join(', ') })}`),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  // Pocket listening: render-ahead on the sync machine, pull on the others (Listen → Audio Settings).
  useEffect(() => startListenAgent({ getGlobal: () => globalSnapRef.current }), []);

  // Save a copy of the active tab's text to an external file (native Save dialog where supported).
  function doSaveTab() {
    if (!activeTab) return;
    openDialog({ kind: 'save-tab' });
  }

  // Save the active tab as TXT (text only) or PDF (for grabbed books: the captured page images +
  // a searchable text layer, so the source isn't lost).
  async function saveTabAs(format) {
    if (!activeTab) return;
    const doc = activeTab.doc;
    const base = (doc.fileName || 'document').replace(/\.[^.]+$/, '') || 'document';
    try {
      let res;
      if (format === 'pdf') {
        const blob = await buildTabPdf(doc);
        res = await saveBlobToFile(blob, `${base}.pdf`, [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]);
      } else {
        res = await saveTextToFile(doc.fullText || '', `${base}.txt`);
      }
      if (!res.canceled) setStatus(res.method === 'download' ? t('Saved {name} to your downloads.', { name: res.name }) : t('Saved {name}.', { name: res.name }));
    } catch (e) {
      setStatus(t('Save failed: {error}', { error: e?.message || e }));
    }
  }

  // Apply a resource-wizard result (proper names / index / footnotes) to the active tab.
  function applyResource(payload) {
    if (!activeTab) return;
    if (payload.kind === 'names') {
      activeTab.doc.properNames = payload.map;
      patchSettings(activeTab.id, { enableProperNames: true, properNameSeed: payload.seed || [] });
      patchTab(activeTab.id, { _propNamesGen: (activeTab._propNamesGen || 0) + 1 });
      setStatus(t.n('Proper names: {n} name highlighted.', 'Proper names: {n} names highlighted.', payload.map.size));
      openDialog({ kind: 'proper-names' });
    } else if (payload.kind === 'index') {
      const patch = { indexEntries: payload.entries };
      if (payload.skip) patch.skipRanges = mergeSkipRanges(activeTab.settings.skipRanges, [payload.skip]);
      patchSettings(activeTab.id, patch);
      if (!state.showIndex) dispatch({ type: 'TOGGLE_INDEX' });
      setStatus(t.n('Index: {n} term.', 'Index: {n} terms.', payload.entries.length));
    } else if (payload.kind === 'notes') {
      activeTab.doc.footnotes = payload.map;
      if (payload.skip) patchSettings(activeTab.id, { skipRanges: mergeSkipRanges(activeTab.settings.skipRanges, [payload.skip]) });
      patchTab(activeTab.id, { _footnotesGen: (activeTab._footnotesGen || 0) + 1 });
      setStatus(t('Footnotes: {n} found.', { n: payload.map.size }));
    }
  }

  function handleMenuAction(action) {
    if (action.startsWith('open-recent:')) return openRecent(action.slice(12));
    if (action === 'sync-now') return doSyncNow();
    if (action === 'drive-signin') return doDriveSignIn();
    if (action === 'save-tab' && activeTab) return doSaveTab();
    if (action === 'open-clip') return openClipboard();
    if (action === 'grab') return openDialog({ kind: 'grab' });
    if (action === 'export-bionic') {
      if (!activeTab?.doc) return setStatus(t('Open a document first, then export it as a bionic EPUB.'));
      const base = (activeTab.doc.fileName || activeTab.fileName || 'Document').replace(/\.[a-z0-9]+$/i, '');
      const chapters = docChapters(activeTab.doc, getTocEntries(activeTab) || []);
      const bytes = buildEpub({ title: base, chapters, lang: (state.global.language || 'en').slice(0, 2) });
      return saveBlobToFile(new Blob([bytes], { type: 'application/epub+zip' }), `${base} (bionic).epub`, [{ description: 'EPUB', accept: { 'application/epub+zip': ['.epub'] } }])
        .then(() => setStatus(`📗 ${t.n('Saved “{file}” — {n} chapter. Send it to your Kindle / Kobo.', 'Saved “{file}” — {n} chapters. Send it to your Kindle / Kobo.', chapters.length, { file: `${base} (bionic).epub` })}`)).catch(() => {});
    }
    if (action === 'web-grab') return openDialog({ kind: 'web-grab' });
    if (action === 'opds') return openDialog({ kind: 'opds' });
    if (action === 'follow-voice') return activeTab?.doc ? toggleSpeaking() : setStatus(t('Open a document first.'));
    if (action === 'pronounce') return activeTab?.doc ? openDialog({ kind: 'pronounce' }) : setStatus(t('Open a document first — the check uses the sentence at your place.'));
    if (action === 'audio-sync') return activeTab?.doc ? openDialog({ kind: 'audio-sync' }) : setStatus(t('Open the book first, then sync its audiobook.'));
    if (action === 'html-tools') return openDialog({ kind: 'html-tools' });
    if (action === 'api-usage') return openDialog({ kind: 'api-usage' });
    if (action === 'open-html-pick') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.html,.htm,.xhtml';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try { openDialog({ kind: 'html-structure', html: await f.text(), fileName: f.name.replace(/\.[^.]+$/, '') }); }
        catch (e) { setStatus(t('Could not read that file: {error}', { error: e?.message || e })); }
      };
      input.click();
      return;
    }
    if (action === 'close-tab' && activeTab) {
      closeTab(activeTab.id);
      return;
    }
    if (action === 'close-all') {
      closeAllTabs();
      return;
    }
    if (action === 'disconnect') {
      // Keep the saved session so reopening reconnects to these same files. Lazy (restored, not-yet-
      // hydrated) tabs have doc===null — read their checksum/name from the placeholder fields, or this
      // throws before saving (and skips the final backup below).
      const csOf = (tab) => (tab.lazy ? tab.settings?.contentChecksum : tab.doc?.contentChecksum);
      const open = state.tabs.map((tab) => ({ checksum: csOf(tab), fileName: tab.lazy ? tab.fileName : tab.doc?.fileName })).filter((o) => o.checksum);
      saveSession({ open, active: (activeTab ? csOf(activeTab) : null) || null }).catch(() => {});
      const finish = () => { setClosing('disconnect'); setTimeout(() => { try { window.close(); } catch { /* tab not script-opened */ } }, 50); };
      // Best-effort final backup if auto-sync is on and the target is silently usable.
      const cfg = state.global.sync;
      const p = cfg?.auto ? getSyncProvider(cfg.provider) : null;
      if (p) {
        setClosing('disconnect');
        (async () => {
          try { if (await p.isConnected()) { const r = await backupToProvider(cfg.provider, cfg, { silent: true }); updateGlobal({ sync: { ...cfg, lastSync: r.at, profile: getDriveProfile() || cfg.profile } }); } } catch { /* ignore */ }
          setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 50);
        })();
      } else {
        finish();
      }
      return;
    }
    if (action === 'shutdown') {
      // Clear the session and close every file tab so the next run starts clean.
      closeAllTabs();
      clearSession().catch(() => {});
      setClosing('shutdown');
      setTimeout(() => { try { window.close(); } catch { /* tab not script-opened */ } }, 50);
      return;
    }
    if (action === 'find' && activeTab) return openDialog({ kind: 'find' });
    if (action === 'goto' && activeTab) return openDialog({ kind: 'goto' });
    if (action === 'app-settings') return openDialog({ kind: 'app-settings' });
    if (action === 'biometric-settings') return openDialog({ kind: 'biometric-settings' });
    if (action === 'comfort-settings') return openDialog({ kind: 'comfort-settings' });
    if (action === 'toggle-lines') { dispatch({ type: 'TOGGLE_LINES' }); return; }
    if (action === 'companion' && activeTab) { patchSettings(activeTab.id, { companion: activeTab.settings.companion ? null : { checksum: null, follow: true } }); return; }
    if (action === 'typing-settings' && activeTab) return openDialog({ kind: 'typing-settings' });
    if (action === 'listen-player') return openDialog({ kind: 'listen-player' }); // no tab needed: plays the queue without book files
    if (action === 'audio-settings' && activeTab) return openDialog({ kind: 'audio-settings' });
    if (action === 'font-manager' && activeTab) return openDialog({ kind: 'font-manager' });
    if (action === 'help') return openDialog({ kind: 'help' });
    if (action === 'data') return openDialog({ kind: 'data' });
    if (action === 'book-groups') return openDialog({ kind: 'book-groups' });
    if (action === 'literary-journey') return openDialog({ kind: 'literary-journey' });
    if (action === 'trackyread-book') {
      // Jump to the ACTIVE document's tracker book — or start linking it if it isn't tracked yet.
      const cs = activeTab?.doc?.contentChecksum;
      if (!cs) return openDialog({ kind: 'literary-journey' });
      getBinding().then((map) => {
        const bookId = map[cs] || null;
        openDialog({
          kind: 'literary-journey', tab: 'library',
          focusBookId: bookId,
          linkChecksum: bookId ? null : cs,
          linkFileName: activeTab.doc.fileName || '',
        });
      }).catch(() => openDialog({ kind: 'literary-journey' }));
      return;
    }
    if (action === 'def-settings') return openDialog({ kind: 'def-settings' });
    if (action === 'tab-settings' && activeTab) return openDialog({ kind: 'tab-settings' });
    if (action === 'fullscreen-lines') {
      // Desktop full-screen Lines reading: ensure the Lines pane is showing, then immersive collapses
      // the layout to it and hides all chrome (Esc or the ⛶ overlay exits). Same look as mobile
      // immersive, minus the accelerometer shake toggle.
      if (state.showLines === false) dispatch({ type: 'TOGGLE_LINES' });
      setImmersive('lines');
      return;
    }
    if (action === 'teleprompter' || action === 'teleprompter-mirror') {
      if (!activeTab) return;
      if (state.showLines === false) dispatch({ type: 'TOGGLE_LINES' });
      setImmersive('lines');
      setPrompter(action === 'teleprompter-mirror' ? 'mirror' : 'plain');
      setStatus(`🎬 ${activeTab.settings.speaking?.enabled ? t('Teleprompter — the text follows your voice. Esc exits.') : t('Teleprompter — turn on Follow My Voice (Practice menu, or R) so the text follows your voice; 📹 Video on its card keeps your take. Esc exits.')}`);
      return;
    }
    if (action === 'fullscreen-source') {
      // Same, for the Source pane. Only meaningful when the tab actually has a source view.
      if (!activeTab?.doc?.source) { setStatus(t('This tab has no source view to full-screen.')); return; }
      if (!state.showSource) dispatch({ type: 'TOGGLE_SOURCE' });
      setImmersive('source');
      return;
    }
    if (action === 'reset-tab' && activeTab) {
      // Only the reusable look and behaviour (tabDefaultsFrom). The defaults also hold every per-book
      // field at its empty value, and patching those in wiped this book's rating, finish records,
      // own contents, skipped ranges, goal and index, with no way back.
      patchSettings(activeTab.id, tabDefaultsFrom(state.global.fileDefaults || defaultFileSettings()));
      return;
    }
    if (action === 'apply-defaults-all') {
      const tabs = state.tabs;
      if (!tabs.length) { setStatus(t('No open tabs to apply settings to.')); return; }
      // tabDefaultsFrom strips the per-document/progress fields (reading position, history, word
      // swaps, proper names…) so this overwrites only the reusable display / reading settings and
      // never touches any tab's document data.
      const shared = tabDefaultsFrom(state.global.fileDefaults || defaultFileSettings());
      if (!window.confirm(t.n('Apply your Default Tab Settings to {n} open tab? Display and reading settings are overwritten; each tab keeps its own reading position, history and per-document data.', 'Apply your Default Tab Settings to all {n} open tabs? Display and reading settings are overwritten; each tab keeps its own reading position, history and per-document data.', tabs.length))) return;
      for (const tab of tabs) patchSettings(tab.id, shared);
      setStatus(t.n('Applied default settings to {n} tab.', 'Applied default settings to {n} tabs.', tabs.length));
      return;
    }
    if (action === 'stats') return openDialog({ kind: 'stats' });
    if (action === 'progress-detail' && activeTab) return openDialog({ kind: 'progress-detail' });
    if (action === 'history') return openDialog({ kind: 'literary-journey', tab: 'rhistory' }); // history now lives inside Trackyread
    if (action === 'proper-names' && activeTab) return openDialog({ kind: 'proper-names' });
    if (action === 'toc-wizard' && activeTab) return openDialog({ kind: 'toc-wizard' });
    if (action === 'names-wizard' && activeTab) return openDialog({ kind: 'resource-wizard', resourceKind: 'names' });
    if (action === 'index-wizard' && activeTab) return openDialog({ kind: 'resource-wizard', resourceKind: 'index' });
    if (action === 'notes-wizard' && activeTab) return openDialog({ kind: 'resource-wizard', resourceKind: 'notes' });
    if (action === 'audiobook') return openDialog({ kind: 'audiobook' });
    if (action === 'notes' && activeTab) return openDialog({ kind: 'notes' });
    if (action === 'footnote' && activeTab) return setShowFootnote((s) => !s);
    if (action === 'typing' && activeTab) {
      patchSettings(activeTab.id, {
        typing: { ...activeTab.settings.typing, enabled: !activeTab.settings.typing?.enabled },
        speaking: { ...activeTab.settings.speaking, enabled: false },
        readAloud: false,
      });
      return;
    }
    if (action === 'tts-popup' && activeTab) return openDialog({ kind: 'tts-popup' });
    if (action === 'cursor-manager') return openDialog({ kind: 'cursor-manager' });
    if (action === 'arrange-panes') return setArranging(true);
    if (typeof action === 'string' && action.startsWith('layout:')) {
      const l = loadLayouts().find((x) => x.name === action.slice(7));
      if (l) { saveGrid(l.grid); onPlace(null, l.places); setGridKey((k) => k + 1); }
      return undefined;
    }
    if (action === 'crosshairs') return openDialog({ kind: 'crosshairs' });
    if (action === 'bulk-add') return openDialog({ kind: 'bulk-add' });
    if (action === 'bulk-track') return openDialog({ kind: 'bulk-add', track: true });
    if (action === 'open-untracked') return triggerOpen(DOC_EXTS, 'untracked');
    if (action === 'open-unfinished') return triggerOpen(DOC_EXTS, 'unfinished');
    if (action === 'install-pwa') {
      // The browser owns installability; this just surfaces its prompt (and explains when there
      // isn't one — already installed, or a browser that doesn't offer it).
      if (runningStandalone()) return setStatus(`✅ ${t('Tachyread is already running as an installed app.')}`);
      if (installState() !== 'ready') setStatus(t('Checking with your browser…')); // promptInstall re-asks Chrome
      promptInstall().then((r) => setStatus(
        r === 'accepted' ? `✅ ${t('Installing Tachyread…')}` : r === 'dismissed' ? t('Install cancelled.') : `ℹ ${installHelp()}`
      ));
      return undefined;
    }
    if (action === 'reveal-file') {
      revealFile(activeTab?.fileName || activeTab?.doc?.fileName).then(({ text, files }) => {
        setStatus(text);
        if (files?.length) openFiles(files);
      });
      return undefined;
    }
    if (action === 'disclaimer') return openDialog({ kind: 'disclaimer' });
    if (action === 'typing-progress') return openDialog({ kind: 'typing-progress' });
    if (action === 'typing-plans') return openDialog({ kind: 'typing-plan' });
    if (action === 'span-drill') return openDialog({ kind: 'span-drill' });
    if (action === 'eye-warmup') return openDialog({ kind: 'eye-warmup' });
    if (action === 'flow-writer') return openDialog({ kind: 'flow-writer' });
    if (action === 'vocab') return openDialog({ kind: 'vocab' });
    if (action === 'regressions' && activeTab) return openDialog({ kind: 'regressions' });
    if (action === 'attention' && activeTab) return openDialog({ kind: 'attention' });
    if (action === 'dictation') return openDialog({ kind: 'dictation' });
    if (action === 'ambient') return openDialog({ kind: 'ambient' });
    if (action === 'take-break') return setBreakSignal((n) => n + 1);
    if (action === 'toggle-incognito') { dispatch({ type: 'TOGGLE_INCOGNITO' }); return; }
    if (action === 'toggle-bluelight') { toggleBlueLight(); return; }
    if (action === 'toggle-dark' && activeTab) {
      patchSettings(activeTab.id, { darkMode: tabThemeName(activeTab.settings) !== 'Dark' }); // from what is showing, device default included
    }
  }

  // Shake-to-toggle full-screen reading (opt-in, mobile): a burst of ≥3 hard acceleration spikes
  // inside ~a second flips immersive mode, with a cooldown so one shake can't double-toggle.
  useEffect(() => {
    if (!isCompact || !state.global.shakeFullscreen) return undefined;
    let peaks = [];
    let lastToggle = 0;
    const onMotion = (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (Math.abs(mag - 9.81) < 12) return; // ponytail: fixed threshold; expose a sensitivity slider if it misfires
      const now = Date.now();
      peaks = peaks.filter((ts) => now - ts < 1000);
      peaks.push(now);
      if (peaks.length >= 3 && now - lastToggle > 1500) {
        lastToggle = now;
        peaks = [];
        setImmersive((v) => !v);
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [isCompact, state.global.shakeFullscreen]);

  const hideWord = !state.showRsvp || !!activeTab?.settings?.hideRsvpPane;
  // On a phone showing only the Lines view, lock it to the viewport (no page scroll) so the lines
  // pane fills the whole screen (current line kept centred) instead of stacking at a fraction height.
  const linesLocked = isCompact && (mobileView === 'lines' || hideWord)
    && !state.showToc && !state.showSource && !state.showIndex && !state.showNotes && !state.showMaps && !state.showCast;
  // On a phone, an open TOC / Source / Index takes over the reader's space (rather than stacking)
  // and pauses playback — there's no room to do both, and you're not reading the text then.
  const auxOpen = isCompact && (state.showToc || (state.showSource && !!activeTab?.doc?.source) || state.showIndex || state.showNotes || state.showMaps || state.showCast);
  const panesFull = linesLocked || auxOpen;
  // What the AVATAR is doing right now: the reading mode (it decides which pace the face shows:
  // features/avatarMood.js paceForFace), the drowsiness stage (awake → drowsy as idle approaches →
  // asleep, with zzz) and whether a voice is audible (the mouth moves with it; not while the offline
  // voice is still preparing a sentence). One object, every avatar surface.
  // On or off, and which face, is one choice for every book (features/avatarMood.js).
  const avOn = avatarOn(state.global, activeTab?.settings);
  const toggleAvatar = () => updateGlobal({ showAvatar: !avOn });
  const avatarState = {
    face: avatarFace(state.global, activeTab?.settings),
    activity: readingMode,
    stage: idleStage(modeIdleFrac, readingMode === 'idle'),
    speaking: playing && !!activeTab?.settings.readAloud && ttsStatus !== 'synth',
  };

  // Per-tab reading cursor + trail (only over the reader panes). resolveCursorCss falls back to '' —
  // no override — for the system cursor or a missing custom, so the reader is never left blank.
  // The look in force: the work's own theme (when it has one and they are switched on), else this tab's.
  const tabFx = !activeTab ? null : (state.global.workCursor !== false && workTheme?.fx) || (activeTab.settings.cursorFx ? cleanFx(activeTab.settings.cursorFx) : legacyFx(activeTab.settings));
  const readerCursor = !activeTab ? '' : tabFx.shape && PREMADE_BY_ID[tabFx.shape]
    ? cursorCss(PREMADE_BY_ID[tabFx.shape], { color: tabFx.color, size: tabFx.size })
    : resolveCursorCss(activeTab.settings.cursorId, state.global.customCursors);

  // Mobile reading-view switch: show exactly one of ToC / Index (or neither → back to the reader).
  const showAuxOnly = (which) => {
    if (which !== 'toc' && state.showToc) dispatch({ type: 'TOGGLE_TOC' });
    if (which !== 'index' && state.showIndex) dispatch({ type: 'TOGGLE_INDEX' });
    if (which !== 'source' && state.showSource) dispatch({ type: 'TOGGLE_SOURCE' });
    if (which === 'toc' && !state.showToc) dispatch({ type: 'TOGGLE_TOC' });
    if (which === 'index' && !state.showIndex) dispatch({ type: 'TOGGLE_INDEX' });
    if (which === 'source' && !state.showSource) dispatch({ type: 'TOGGLE_SOURCE' });
    if ((which === 'notes') !== !!state.showNotes) dispatch({ type: 'TOGGLE_NOTES' });
    if ((which === 'maps') !== !!state.showMaps) dispatch({ type: 'TOGGLE_MAPS' });
    if ((which === 'cast') !== !!state.showCast) dispatch({ type: 'TOGGLE_CAST' });
  };
  // "Jump to current word": close any aux pane so a reader shows, then snap it to the current line.
  // Also drops any active peek — the trendline's peek marker must not linger once you've snapped back.
  const jumpToCurrent = () => {
    if (auxOpen) { showAuxOnly(null); setMobileView('lines'); }
    clearPeek();
    setRecenterKey((k) => k + 1);
  };
  // Jump to the first unread word after everything ever read (the reading frontier).
  const jumpToFrontier = () => {
    if (!activeTab?.tracker) return;
    jumpWord(activeTab.tracker.frontierIndex(), { nav: true, src: 'jump' });
    jumpToCurrent();
  };
  // Jump to the FIRST unread gap (skipped sections excluded); clicking again from that boundary hops
  // to the next read/unread boundary — a backfill cycle over the patchy sections.
  const jumpToGap = () => {
    const tab = activeTabRef.current;
    if (!tab?.tracker) return;
    const wi = tab.tracker.nextUnreadBoundary(tab.settings.wordIndex, tab.settings.skipRanges || []);
    if (wi >= 0) { jumpWord(wi, { nav: true, src: 'jump' }); jumpToCurrent(); }
  };
  // Skip to the previous/next SOURCE page (a PDF page / EPUB·HTML section / grabbed image) — moves
  // the reading position to that segment's first word. Distinct from page-up/down (viewport lines).
  const jumpSourcePage = (delta) => {
    const at = activeTabRef.current; // ref, so a memoized SourcePane never calls a stale closure
    const doc = at?.doc;
    const w2s = doc?.wordToSegment;
    if (!w2s || !doc.segmentCount) return;
    const cur = w2s[Math.min(at.settings.wordIndex, w2s.length - 1)] || 0;
    const target = Math.max(0, Math.min(doc.segmentCount - 1, cur + delta));
    let wi = 0;
    for (let i = 0; i < w2s.length; i++) { if (w2s[i] === target) { wi = i; break; } }
    jumpWord(wi, { nav: true, src: 'jump' });
  };

  // ── Mode helpers (shared by the controls bar and keyboard shortcuts). Full read-aloud TTS drives the
  // position, so it's mutually exclusive with the speak-along FOLLOW modes AND with voice commands (and
  // with scroll-to-read, which paces itself): turning read-aloud on clears those; turning FOLLOW or
  // VOICE on clears read-aloud.
  function setReadAloud(on) {
    if (!activeTab) return;
    patchSettings(activeTab.id, {
      readAloud: on,
      ...(on ? {
        ttsFollowMode: 'off', firstWordTts: false, audioCtrl: false,
        typing: { ...activeTab.settings.typing, enabled: false },
        speaking: { ...activeTab.settings.speaking, enabled: false },
      } : {}),
    });
    if (on && state.global.scrollAdvances) updateGlobal({ scrollAdvances: false });
  }
  function toggleReadAloud() { if (activeTab) setReadAloud(!activeTab.settings.readAloud); }
  // Voice commands and reading-aloud-to-advance both listen through speech recognition, and a spoken
  // command would be read as text — so turning either on turns the other off.
  function setAudioCtrl(on) {
    if (!activeTab) return;
    patchSettings(activeTab.id, { audioCtrl: on, ...(on ? { readAloud: false, speaking: { ...activeTab.settings.speaking, enabled: false } } : {}) });
  }
  function toggleAudioCtrl() { if (activeTab) setAudioCtrl(!activeTab.settings.audioCtrl); }
  function toggleSpeaking() {
    if (!activeTab) return;
    const on = !activeTab.settings.speaking?.enabled;
    patchSettings(activeTab.id, {
      speaking: { ...activeTab.settings.speaking, enabled: on },
      ...(on ? { audioCtrl: false, readAloud: false, typing: { ...activeTab.settings.typing, enabled: false } } : {}),
    });
    if (on) { if (playingRef.current) playPauseRef.current?.(); setStatus(`🗣 ${t('Follow my voice — the text moves as you read aloud.')}`); }
  }
  function toggleScrollRead() {
    const on = !state.global.scrollAdvances;
    updateGlobal({ scrollAdvances: on });
    if (on && activeTab?.settings.readAloud) setReadAloud(false);
  }
  function adjustWpm(delta) {
    if (!activeTab) return;
    const cur = Number(activeTab.settings.wpm) || 300;
    patchSettings(activeTab.id, { wpm: Math.max(50, Math.min(2000, cur + delta)) });
  }
  // Cycle focus across the whole tab strip (dialog tabs first, then document tabs) — Ctrl+PageUp/Down.
  function cycleTabs(dir) {
    const all = [...state.panels.map((p) => ({ kind: 'panel', id: p.id })), ...state.tabs.map((tab) => ({ kind: 'doc', id: tab.id }))];
    if (all.length < 2) return;
    let i = state.activePanelId != null
      ? all.findIndex((x) => x.kind === 'panel' && x.id === state.activePanelId)
      : all.findIndex((x) => x.kind === 'doc' && x.id === state.activeTabId);
    if (i < 0) i = 0;
    const next = all[(i + dir + all.length) % all.length];
    if (next.kind === 'panel') setActivePanel(next.id); else setActiveTab(next.id);
  }
  // Toggle a reading pane by its number-key (1 Fast Reader · 2 Lines · 3 ToC · 4 Stats · 5 Index · 6 Faces · 7 Notes · 8 Maps · 9 People & terms).
  function togglePane(n) {
    if (n === 1) dispatch({ type: 'TOGGLE_SHOW_RSVP' });
    else if (n === 2) dispatch({ type: 'TOGGLE_LINES' });
    else if (n === 3) dispatch({ type: 'TOGGLE_TOC' });
    else if (n === 4) dispatch({ type: 'TOGGLE_STATS' });
    else if (n === 5) dispatch({ type: 'TOGGLE_INDEX' });
    else if (n === 6) toggleAvatar();
    else if (n === 7) dispatch({ type: 'TOGGLE_NOTES' });
    else if (n === 8) dispatch({ type: 'TOGGLE_MAPS' });
    else if (n === 9) dispatch({ type: 'TOGGLE_CAST' });
  }

  // Refresh the key handler's live context every render (handler is bound once, reads from this ref).
  kbdRef.current = {
    activeTab, state, showFootnote, playPause, nav, pageLines, jumpToCurrent, triggerOpen,
    openClipboard, openDialog, closeDialog, setShowFootnote, toggleFocusMode, toggleBlueLight, dispatch,
    toggleReadAloud, toggleAudioCtrl, toggleSpeaking, toggleScrollRead, adjustWpm, cycleTabs, togglePane, jumpToFrontier, jumpToGap,
    immersiveRef, setImmersive,
  };

  // Maximise the text on a phone. The Lines view is for immersive (often thumb-scrolled) reading, so
  // tuck the top chrome AND minimise the controls dock to their handles whenever it's showing — the
  // lines pane then fills the screen. The Fast Reader view does the same only while playing, and only
  // if the user opted into auto-minimise. Either ⌃/⌄ handle pulls its bar back any time.
  useEffect(() => {
    if (!isCompact) return;
    const inLines = mobileView === 'lines' || hideWord;
    const minimize = inLines || (state.global.autoMinimizeControls && playing);
    setControlsCollapsed(minimize);
    setChromeHidden(minimize);
  }, [playing, isCompact, mobileView, hideWord, state.global.autoMinimizeControls]);
  // Mobile-only quarter-turn applied to just the reader box (not the menus/controls).
  const readerRotation = state.global.readerRotation || 0;

  // Lock the app to portrait: the web has no reliable cross-platform orientation lock, so when a phone
  // is physically turned to landscape we counter-rotate the WHOLE app by -angle — undoing the browser's
  // auto-rotation so the layout stays portrait instead of reflowing. Only fires on a compact/touch
  // device in landscape at a quarter-turn (angle 90/270), so it's a no-op on desktop and on tablets
  // used in their natural orientation. The manual ⟳ reader rotation is independent of this.
  const lockPortrait = state.global.lockPortrait !== false;
  const [forcePortrait, setForcePortrait] = useState(null); // counter-rotation in degrees, or null
  useEffect(() => {
    const evaluate = () => {
      const landscape = window.innerWidth > window.innerHeight;
      if (!lockPortrait || !isCompactScreen() || !landscape) { setForcePortrait(null); return; }
      let angle;
      if (typeof window.screen?.orientation?.angle === 'number') angle = window.screen.orientation.angle;
      else if (typeof window.orientation === 'number') angle = window.orientation === 90 ? 270 : window.orientation === -90 ? 90 : Math.abs(window.orientation);
      else angle = 90; // unknown but landscape → assume a quarter turn
      setForcePortrait(angle === 90 || angle === 270 ? -angle : null);
    };
    evaluate();
    window.addEventListener('resize', evaluate);
    window.addEventListener('orientationchange', evaluate);
    window.screen?.orientation?.addEventListener?.('change', evaluate);
    return () => {
      window.removeEventListener('resize', evaluate);
      window.removeEventListener('orientationchange', evaluate);
      window.screen?.orientation?.removeEventListener?.('change', evaluate);
    };
  }, [lockPortrait]);

  // Opening an aux pane on a phone pauses playback (you're navigating, not reading the text).
  useEffect(() => {
    if (auxOpen && playing) { engineRef.current.pause(); setPlaying(false); cancelSpeech(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auxOpen]);

  // Data-driven resizable pane set. Visibility toggles add/remove entries; the last pane
  // (Lines) flexes, the rest take draggable pixel widths from paneWidths.
  const panes = useMemo(() => {
    if (!activeTab) return [];
    const arr = [];
    if (state.showToc)
      arr.push({
        id: 'toc',
        label: t('ToC'),
        node: (
          <TocPane
            tab={activeTab}
            onJumpWord={jumpWord}
            onScrollToLine={peekToLine}
            onSetSectionGoal={setSectionGoal}
            onPatch={(p) => patchSettings(activeTab.id, p)}
            onWizard={() => openDialog({ kind: 'toc-wizard' })}
            flashSignal={tocFlash}
          />
        ),
      });
    // Face & Stats no longer live among the reading panes — they sit to the left of the controls
    // bar (see the bottom dock below), so the reading area is just the reading views.
    // On compact screens show exactly one reading view at a time (Fast Reader OR Lines) so the
    // single column isn't a long scroll past two stacked readers. Desktop keeps both side by side.
    let showRsvpPane = !hideWord;
    let showLinesPane = state.showLines !== false; // desktop Lines-pane toggle (View menu / panel bar)
    if (isCompact) {
      if (auxOpen) { showRsvpPane = false; showLinesPane = false; } // TOC/Source/Index takes the reader's space
      else if (hideWord) { showRsvpPane = false; showLinesPane = true; }
      else if (mobileView === 'rsvp') { showRsvpPane = true; showLinesPane = false; }
      else { showRsvpPane = false; showLinesPane = true; }
    }
    if (showRsvpPane) arr.push({ id: 'rsvp', label: t('Fast Reader'), node: <RsvpPane tab={activeTab} onVisible={onRsvpVisible} playing={playing} /> });
    if (state.showSource && activeTab.doc.source)
      arr.push({ id: 'source', label: t('Source'), node: <SourcePane tab={activeTab} onPatch={(p) => patchSettings(activeTab.id, p)} onSourcePage={jumpSourcePage} /> });
    if (state.showIndex)
      arr.push({ id: 'index', label: t('Index'), node: <IndexPane tab={activeTab} onJumpWord={jumpWord} onWizard={() => openDialog({ kind: 'resource-wizard', resourceKind: 'index' })} /> });
    if (state.showNotes)
      arr.push({ id: 'notes', label: t('Notes'), node: <NotesPane tab={activeTab} onJumpWord={jumpWord} onOpenNotes={() => openDialog({ kind: 'notes' })} /> });
    if (state.showMaps)
      arr.push({ id: 'maps', label: t('Maps'), node: <MapsPane tab={activeTab} onStatus={setStatus} onLinkBook={() => handleMenuAction('trackyread-book')} /> });
    if (state.showCast)
      arr.push({ id: 'cast', label: t('People & terms'), node: <CastPane tab={activeTab} onStatus={setStatus} onLinkBook={() => handleMenuAction('trackyread-book')} /> });
    // Desktop: the stats and the avatar are panels like the rest (grid, floating, slide-in, own
    // window). They start as small floating windows; phones keep their chips.
    if (!isCompact && state.showStats) arr.push({ id: 'stats', label: t('Stats'), home: { mode: 'float', x: 24, y: 470, w: 280, h: 300 }, node: <DashboardPane tab={activeTab} showFaces={false} showStats autoStopAt={autoStopAt} /> });
    if (!isCompact && avOn && !activeTab.settings.typing?.enabled) arr.push({ id: 'avatar', label: t('Avatar'), home: { mode: 'float', x: 24, y: 250, w: 200, h: 210 }, node: <DashboardPane tab={activeTab} showFaces showStats={false} avatar={avatarState} /> });
    if (activeTab.settings.companion && !isCompact) arr.push({ id: 'companion', label: t('Side by side'), node: <CompanionPane tab={activeTab} tabs={state.tabs} onSet={(c) => patchSettings(activeTab.id, { companion: c })} hydrate={hydrateTab} /> });
    if (showLinesPane) arr.push({
      id: 'lines',
      label: t('Lines'),
      node: (
        <LinePane
          tab={{ ...activeTab, patchSettings: (p) => patchSettings(activeTab.id, p) }}
          onJumpWord={jumpWord}
          hideMode={activeTab.settings.hideMode || 'None'}
          peek={peek}
          visibleRef={linesVisibleRef}
          onVisible={onLinesVisible}
          compact={isCompact}
          scrollRead={scrollActive}
          scrollCmd={scrollCmd}
          recenterKey={recenterKey}
          onAddNote={(wi) => { jumpWord(wi); openDialog({ kind: 'notes' }); }}
          ghostIdx={ghostOn ? ghostIdx : null}
        />
      ),
    });
    return arr;
    // eslint-disable-next-line
  }, [activeTab, state.showToc, state.showStats, state.showSource, state.showIndex, state.showNotes, state.showMaps, state.showCast, state.showLines, hideWord, peek, tocFlash, isCompact, mobileView, auxOpen, onRsvpVisible, onLinesVisible, state.global.scrollAdvances, scrollActive, scrollCmd, recenterKey, ghostOn, ghostIdx, activeTab?.settings.companion && state.tabs, avOn, autoStopAt, avatarState.face, avatarState.activity, avatarState.stage, avatarState.speaking, activeTab?.settings.typing?.enabled]);

  // One derived `dialog` drives the whole render block below: a blocking modal wins, otherwise the
  // focused dialog tab. When it's a panel (no modal), `dialogDocked` restyles it from a centered
  // overlay into a non-blocking docked side panel — the tab's content, essentially.
  const dialog = state.modal || state.panels.find((p) => p.id === state.activePanelId) || null;
  // ONE camera picture on screen: the feed. While it shows, the reading-aloud card drops its own
  // mirror; while Eye Warmup is open (it has its own framing view), the feed steps aside.
  const feedShown = (camOn || handGesturesOn || audioCtrlOn) && state.global.webcamPreview !== false
    && !!(webcamStream || gestureStream || audioCtrlOn) && dialog?.kind !== 'eye-warmup';
  const dialogDocked = !state.modal && !!dialog;
  // Doc-scoped dialog tabs render against the file they were OPENED for (their stamped docTabId),
  // not whatever tab is active now — so peeking another book can't retarget an open Audiobook/Notes
  // tab. Unscoped dialogs keep following the active tab.
  const dlgTab = dialog?.docTabId != null
    ? (() => { const tab = state.tabs.find((tt) => tt.id === dialog.docTabId); return tab && !tab.lazy ? tab : null; })()
    : activeTab;

  const tabsPlace = isCompact ? null : places.tabs, ctlPlace = isCompact ? null : places.controls;
  const tabsLow = !!tabsPlace && tabsPlace.mode !== 'float' && tabsPlace.edge === 'bottom';
  const ctlTop = !!ctlPlace && ctlPlace.mode !== 'float' && ctlPlace.edge === 'top';
  const tabsEl = <Floaty id="tabs" label={t('Tabs')} place={tabsPlace} onPlace={onPlace} init={{ x: 300, y: 40, w: 760 }}><TabBar /></Floaty>;

  return (
    <div
      className={`app${ctlTop ? ' ctl-top' : ''}${isCompact ? ' has-bottom-nav' : ''}${state.incognito ? ' incognito' : ''}${state.global.focusMode ? ' focus-on' : ''}${forcePortrait != null ? ' force-portrait' : ''}${immersive ? ' immersive' : ''}${!isCompact && immersive === 'lines' ? ' lines-full' : ''}${prompter ? ` prompter${prompter === 'mirror' ? ' prompter-mirror' : ''}` : ''}${!isCompact && immersive === 'source' ? ' source-full' : ''}${idleBlurred ? ' idle-blurred' : ''}`}
      style={forcePortrait != null ? { transform: `translate(-50%, -50%) rotate(${forcePortrait}deg)` } : undefined}
    >
      {/* Idle veil. A sibling of the blurred content, not a child — a CSS filter blurs its own
          subtree, so an overlay inside the blurred element would be unreadable too. It swallows the
          click that wakes you so a stray tap can't hit a button behind the blur. */}
      {idleBlurred && (
        <div className="idle-veil" role="status">
          <span>💤 {t('Paused — this time isn’t counting. Press any key or click to carry on.')}</span>
        </div>
      )}
      {immersive && (
        <div className="immersive-tools">
          {/* Focus mode stacks ON TOP of full-screen (it also blacks out other monitors and fades
              the rest of the desktop), so it stays reachable once every other control is hidden. */}
          <button
            className={`immersive-btn${state.global.focusMode ? ' toggle-on' : ''}`}
            title={state.global.focusMode ? t('Focus mode on — click to turn off (F)') : t('Focus mode: block distractions (F)')}
            aria-label={t('Toggle focus mode')} aria-pressed={!!state.global.focusMode}
            onClick={toggleFocusMode}
          >🎯</button>
          <button className="immersive-btn immersive-exit" title={t('Exit full-screen reading (Esc)')} aria-label={t('Exit full-screen reading')} onClick={() => setImmersive(false)}>⛶</button>
        </div>
      )}
      {/* Bedtime blue-light filter: a warm multiply overlay over the whole app. pointer-events:none
          so it never intercepts clicks; strength is the user's. */}
      {state.global.nightShift && (
        <div className="night-shift" aria-hidden="true" style={{ opacity: Math.max(0.1, Math.min(0.85, state.global.nightShiftStrength ?? 0.4)) }} />
      )}
      <header className={`app-chrome${isCompact && chromeHidden ? ' collapsed' : ''}`}>
        <div className="chrome-body">
          <MenuBar onFileOpen={openFiles} onAction={handleMenuAction} />
          {!tabsLow && tabsEl}
        </div>
        {isCompact && (
          <button
            className="chrome-handle"
            onClick={() => setChromeHidden((h) => !h)}
            title={chromeHidden ? t('Show menu & tabs') : t('Hide menu & tabs — more room for text')}
            aria-label={chromeHidden ? t('Show menu and tabs') : t('Hide menu and tabs')}
          >
            <span className="dock-grip" />
            <span className="dock-handle-label">{chromeHidden ? `⌄ ${t('menu & tabs')}` : '⌃'}</span>
          </button>
        )}
      </header>
      <div className="content-area">
      {state.incognito && (
        <div className="incognito-banner" role="status">
          <span className="incog-eyes">🕶</span>
          <span className="incog-text"><b>{t('Incognito reading')}</b> — {t('Tracking is off. Nothing is recorded, and your place rewinds when you turn this off.')}</span>
          <button className="incog-off" onClick={() => dispatch({ type: 'TOGGLE_INCOGNITO' })}>{t('Turn off')}</button>
        </div>
      )}
      {warmupNudge && (
        <div className="ew-nudge" role="status">
          <span>👁️ {t('First read of the day — warm up your eyes first?')}</span>
          <span className="grow" />
          <button className="toggle-on" onClick={() => { dismissWarmupNudge(); openDialog({ kind: 'eye-warmup' }); }}>{t('Warm up')} ▸</button>
          <button onClick={dismissWarmupNudge}>{t('Not today')}</button>
          <button onClick={() => { dismissWarmupNudge(); updateGlobal({ eyeWarmup: { ...(state.global.eyeWarmup || {}), prompt: false } }); }}>{t('Don’t ask')}</button>
          <button className="ew-nudge-x" title={t('Dismiss')} onClick={dismissWarmupNudge}>×</button>
        </div>
      )}
      {trackNudge && (
        <div className="ew-nudge track-nudge" role="status">
          <span>📚 {t('Add {name} to Trackyread?', { name: trackNudge.fileName })}</span>
          <span className="grow" />
          <button className="toggle-on" onClick={() => addToTrackyread(false)} title={t('Add this document to your reading tracker (status: reading)')}>{t('Add')} ▸</button>
          <button onClick={() => addToTrackyread(true)} title={t('Add it and open Trackyread to fill in details')}>{t('Add & edit…')}</button>
          <button onClick={dismissTrackNudge}>{t('Not now')}</button>
          <button onClick={() => { dismissTrackNudge(); updateGlobal({ trackyreadNudge: false }); }}>{t('Don’t ask')}</button>
          <button className="ew-nudge-x" title={t('Dismiss')} onClick={dismissTrackNudge}>×</button>
        </div>
      )}
      {/* The reading view stays MOUNTED (just hidden) while a dialog tab is focused, so closing the
          dialog returns to exactly the line you were on instead of remounting at the top. */}
      {(activeTab || !dialogDocked) && (activeTab ? (
        <div className="main-wrap" style={dialogDocked ? { display: 'none' } : undefined}>
          <ChapterHeading
            tab={activeTab}
            onJumpWord={jumpWord}
            visibleRef={linesVisibleRef}
            barMode={state.global.sectionBarMode || 'single'}
            cycleSecs={state.global.sectionBarCycleSecs || 6}
          />
          {isCompact && (
            <div className="reading-view-switch" role="tablist" aria-label={t('Reading view')}>
              {!hideWord && (
                <button
                  role="tab"
                  aria-selected={!auxOpen && mobileView === 'rsvp'}
                  aria-label={t('Fast Reader view')} title={t('Fast Reader (RSVP) view')}
                  className={!auxOpen && mobileView === 'rsvp' ? 'on' : ''}
                  onClick={() => { showAuxOnly(null); setMobileView('rsvp'); }}
                >
                  <span className="rvs-ico">⚡</span><span className="rvs-lbl">{t('Fast')}</span>
                </button>
              )}
              <button
                role="tab"
                aria-selected={!auxOpen && mobileView === 'lines'}
                aria-label={t('Lines view')} title={t('Lines view')}
                className={!auxOpen && mobileView === 'lines' ? 'on' : ''}
                onClick={() => { showAuxOnly(null); setMobileView('lines'); }}
              >
                <span className="rvs-ico">📃</span><span className="rvs-lbl">{t('Lines')}</span>
              </button>
              <button
                role="tab"
                aria-selected={state.showToc}
                aria-label={t('Table of contents')} title={t('Table of contents')}
                className={state.showToc ? 'on' : ''}
                onClick={() => showAuxOnly(state.showToc ? null : 'toc')}
              >
                <span className="rvs-ico">📖</span><span className="rvs-lbl">{t('ToC')}</span>
              </button>
              <button
                role="tab"
                aria-selected={state.showIndex}
                aria-label={t('Index')} title={t('Index')}
                className={state.showIndex ? 'on' : ''}
                onClick={() => showAuxOnly(state.showIndex ? null : 'index')}
              >
                <span className="rvs-ico">🔎</span><span className="rvs-lbl">{t('Index')}</span>
              </button>
              <button role="tab" aria-selected={!!state.showNotes} aria-label={t('Notes')} title={t('Notes on this section and the whole work')} className={state.showNotes ? 'on' : ''} onClick={() => showAuxOnly(state.showNotes ? null : 'notes')}>
                <span className="rvs-ico">📝</span><span className="rvs-lbl">{t('Notes')}</span>
              </button>
              <button role="tab" aria-selected={!!state.showMaps} aria-label={t('Maps')} title={t('Maps for this section and the whole work')} className={state.showMaps ? 'on' : ''} onClick={() => showAuxOnly(state.showMaps ? null : 'maps')}>
                <span className="rvs-ico">🗺</span><span className="rvs-lbl">{t('Maps')}</span>
              </button>
              <button role="tab" aria-selected={!!state.showCast} aria-label={t('People & terms')} title={t('Who and what appears in this section and the whole work')} className={state.showCast ? 'on' : ''} onClick={() => showAuxOnly(state.showCast ? null : 'cast')}>
                <span className="rvs-ico">👥</span><span className="rvs-lbl">{t('People')}</span>
              </button>
              {activeTab?.doc?.source && (
                <button
                  role="tab"
                  aria-selected={state.showSource}
                  aria-label={t('Source pages')} title={t('Original source pages')}
                  className={state.showSource ? 'on' : ''}
                  onClick={() => showAuxOnly(state.showSource ? null : 'source')}
                >
                  <span className="rvs-ico">📄</span><span className="rvs-lbl">{t('Source')}</span>
                </button>
              )}
              {/* Full-screen reading: hide ALL chrome (menus, tabs, controls, status) — a tiny
                  ⛶ overlay (or a vigorous shake, if enabled) brings it back. Always shown so it
                  full-screens whatever view is up — Lines, Fast, or the Source/ToC/Index panes. */}
              <button
                className="rv-rotate"
                title={t('Full-screen the current view — hides all menus and controls (tap the small ⛶ overlay to exit)')}
                aria-label={t('Full-screen the current view')}
                onClick={() => setImmersive(true)}
              >
                ⛶
              </button>
              {!auxOpen && (
                <>
                  {/* Reader-area content toggles (faces / stats / incognito) live HERE on the top
                      bar with the rotate/lock buttons — not buried in the menu drawer. */}
                  <button
                    className={`rv-rotate${avOn ? ' on' : ''}`}
                    title={t('Toggle the animated reader avatars')}
                    aria-pressed={avOn}
                    onClick={toggleAvatar}
                  >
                    🙂
                  </button>
                  <button
                    className={`rv-rotate${state.showStats ? ' on' : ''}`}
                    title={t('Toggle the reading stats')}
                    aria-pressed={state.showStats}
                    onClick={() => dispatch({ type: 'TOGGLE_STATS' })}
                  >
                    📊
                  </button>
                  <button
                    className={`rv-rotate${state.incognito ? ' on' : ''}`}
                    title={t('Incognito reading — pause all tracking and persistence')}
                    aria-pressed={state.incognito}
                    onClick={() => dispatch({ type: 'TOGGLE_INCOGNITO' })}
                  >
                    🕶
                  </button>
                  {/* Rotate JUST the reader box (not the menus/controls) by a quarter-turn. */}
                  <button
                    className={`rv-rotate rv-rot${readerRotation ? ' on' : ''}`}
                    title={t('Rotate the reader 90° (mobile only)')}
                    aria-label={t('Rotate reader (currently {deg}°)', { deg: readerRotation })}
                    onClick={() => updateGlobal({ readerRotation: ((state.global.readerRotation || 0) + 90) % 360 })}
                  >
                    🔄{readerRotation ? ` ${readerRotation}°` : ''}
                  </button>
                  {/* Lock the whole app to portrait — ignore the phone's physical auto-rotate. */}
                  <button
                    className={`rv-rotate${lockPortrait ? ' on' : ''}`}
                    title={lockPortrait ? t('Portrait locked — the app ignores the phone’s auto-rotate. Tap to allow landscape.') : t('Tap to lock portrait (ignore the phone’s auto-rotate)')}
                    aria-label={t('Lock portrait orientation')}
                    aria-pressed={lockPortrait}
                    onClick={() => updateGlobal({ lockPortrait: !lockPortrait })}
                  >
                    {lockPortrait ? '🔒' : '🔓'}
                  </button>
                </>
              )}
            </div>
          )}
          <div
            className={`main-area${panesFull ? ' panes-full' : ''}${readerCursor ? ' has-reader-cursor' : ''}`}
            style={readerCursor ? { '--reader-cursor': readerCursor } : undefined}
            {...gestureHandlers}
          >
            {!fxOff(tabFx) && <FxCanvas fx={tabFx} />}
            {isCompact && readerRotation && !auxOpen ? (
              <ReaderRotator rotation={readerRotation}>
                <PaneLayout panes={panes} widths={paneWidths} onResize={resizePane} />
              </ReaderRotator>
            ) : isCompact ? (
              <PaneLayout panes={panes} widths={paneWidths} onResize={resizePane} />
            ) : (
              <ReaderLook.Provider value={{ cursor: readerCursor, fx: fxOff(tabFx) ? null : tabFx }}>
                <PaneGrid key={gridKey} panes={panes} widths={paneWidths} arranging={arranging} onArrange={setArranging} places={places} onPlace={onPlace} />
              </ReaderLook.Provider>
            )}
            {activeTab.settings.typing?.enabled && (
              <TypingRun
                key={`${activeTab.id}-${planState ? `plan-${planState.step}-${planState.set}` : 'single'}`} // per tab: a run never carries over into another document
                tab={activeTab}
                avatarFace={avOn ? avatarState.face : null}
                onPatch={(p) => patchSettings(activeTab.id, p)}
                onCredit={(from, to) => creditTyped(activeTab, from, to)}
                onExitDiscard={planState ? exitPlan : (wi) => {
                  // Even a discarding exit (Esc / Discard) keeps the typed words COUNTED as read; it
                  // just doesn't move the reading position the way "Continue" does.
                  if (Number.isFinite(wi)) creditTyped(activeTab, activeTab.settings.wordIndex, wi);
                  patchSettings(activeTab.id, { typingAt: null, typing: { ...activeTab.settings.typing, enabled: false } });
                }}
                onExitContinue={planState ? undefined : (wi) => {
                  creditTyped(activeTab, activeTab.settings.wordIndex, wi);
                  jumpWord(wi);
                  patchSettings(activeTab.id, { typing: { ...activeTab.settings.typing, enabled: false } });
                }}
                onSaveRun={onSaveTypingRun}
                sessionRuns={typingRuns}
                endFanfare={state.global.typingEndFanfare !== false}
                globalCfg={state.global.typingCfg}
                onPatchCfg={(p) => updateGlobal({ typingCfg: { ...(stateGlobalRef.current.typingCfg || {}), ...p } })} // latest cfg: run-end callbacks hold an older render's state
                plan={planState ? {
                  name: planState.plan.name,
                  step: planState.step + 1,
                  steps: planState.plan.steps.length,
                  set: planState.set + 1,
                  sets: Math.max(1, planState.plan.steps[planState.step].sets || 1),
                  passWpm: planState.plan.steps[planState.step].passWpm || 0,
                  passAcc: planState.plan.steps[planState.step].passAcc || 0,
                } : null}
                challenge={challenge}
                onPlanNext={advancePlan}
                onPlanExit={exitPlan}
              />
            )}
            {showFootnote && <FootnoteOverlay tab={activeTab} onClose={() => setShowFootnote(false)} />}
          </div>
        </div>
      ) : rawActiveTab?.lazy ? (
        <div className="empty-state">
          <div className="loading-spin" aria-hidden="true" />
          <h1>{t('Opening {name}…', { name: rawActiveTab.fileName })}</h1>
          <p>{t('Loading this document for the first time this session.')}</p>
        </div>
      ) : (
        <div className="empty-state">
          <img className="empty-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt={t('Tachyread — the astral gavage goose')} width="132" height="132" />
          <h1>Tachyread</h1>
          <p>{isCompact ? t('Open a book or paste some text to start reading.') : t('Open a file (File → Open TXT, Ctrl+O), open a document (Ctrl+D), or drop a file here.')}</p>
          <div className="empty-actions">
            <button className="toggle-on" onClick={() => handleMenuAction('open-doc')}>📚 {t('Open a book')}</button>
            <button onClick={() => handleMenuAction('open-clip')}>📋 {t('Paste text')}</button>
            <button onClick={() => handleMenuAction('literary-journey')}>🗺️ {t('Library')}</button>
            <button onClick={() => handleMenuAction('listen-player')}>🎧 {t('Listen')}</button>
          </div>
          <p>{t('Supports {formats}.', { formats: '.txt, .md, .html, .docx, .pdf, .epub' })}</p>
          {state.tabs.length > 0 && <p>{t.n('Or pick your {n} open tab above.', 'Or pick one of your {n} open tabs above.', state.tabs.length)}</p>}
          <SplashActivity />
          {!isCompact && <p className="hint">{t('Shortcuts: Space play, ←→ word, ↑↓ line, Ctrl+↑↓ paragraph, Home restart, Ctrl+F find')}</p>}
        </div>
      ))}
      {/* A docked dialog tab portals its content in here, filling the tab's page (controls stay below). */}
      <div className="dialog-slot" ref={dialogSlotRef} />
      {tabsLow && tabsEl}
      </div>
      {/* A docked dialog (settings/tools screen) fills the content area — the reading controls
          below it belong to the hidden reader, so hide them too (they read as residual state). */}
      <Floaty id="controls" label={t('Controls')} place={ctlPlace} onPlace={onPlace} hidden={dialogDocked} init={{ x: 120, y: 420, w: 1200 }}>
      <div className={`controls-dock${ctlPlace?.mode === 'dock' ? ' fl-docked' : ''}${controlsCollapsed ? ' collapsed' : ''}`} style={dialogDocked ? { display: 'none' } : undefined}>
        <div className="dock-handle-bar">
          <button
            className="dock-handle"
            onClick={() => setControlsCollapsed((c) => !c)}
            title={controlsCollapsed ? t('Show controls') : t('Minimize controls — more room for text')}
            aria-label={controlsCollapsed ? t('Show controls') : t('Minimize controls')}
          >
            <span className="dock-grip" />
            <span className="dock-handle-label">{controlsCollapsed ? `⌃ ${t('controls')}` : '⌄'}</span>
          </button>
        </div>
        {controlsCollapsed ? (
          activeTab && (
            <div className="dock-mini">
              {dockMiniIds(state.global.dockMiniItems, {}).includes('play') && (() => {
                const pv = playButtonView({
                  playing,
                  scrollMode: !!state.global.scrollAdvances,
                  readAloud: !!activeTab.settings.readAloud,
                  offlineVoice: !!state.global.offlineVoice,
                  followMode: activeTab.settings.ttsFollowMode || (activeTab.settings.firstWordTts ? 'firstWord' : 'off'),
                  timerMin: state.global.ttsAutoStopMin || 0,
                  adapt: !!activeTab.settings.adaptivePace,
                  voiceCmd: !!activeTab.settings.audioCtrl,
                });
                return (
                  <button
                    className={`play-btn-mini${pv.cls ? ' ' + pv.cls : ''}`}
                    disabled={pv.disabled}
                    title={pv.title}
                    onClick={pv.disabled ? undefined : playPause}
                  >
                    {pv.glyph}
                  </button>
                );
              })()}
              {/* What the collapsed dock carries is the user's call (App Settings → Collapsed
                  controls) — some readers page from here, others want only play and a count. */}
              {dockMiniIds(state.global.dockMiniItems, { sourceAvailable: !!activeTab.doc.source && state.showSource })
                .filter((id) => id !== 'play')
                .map((id) => {
                  const nb = (title, label, glyph, fn, cls = 'dock-mini-nav') => (
                    <button key={id} className={cls} title={title} aria-label={label} onClick={fn}>{glyph}</button>
                  );
                  // A toggle reads as pressed, not just as an icon — same `toggle-on` fill the
                  // full controls bar uses, so on/off is a fill difference and not only a hue.
                  const tb = (title, label, glyph, fn, on) => (
                    <button key={id} className={`dock-mini-nav${on ? ' toggle-on' : ''}`}
                      title={title} aria-label={label} aria-pressed={on} onClick={fn}>{glyph}</button>
                  );
                  switch (id) {
                    case 'pageUp': return nb(t('Page up (PgUp)'), t('Page up'), '⏫', () => pageLines(-1));
                    case 'prevLine': return nb(t('Previous line (↑)'), t('Previous line'), '⬆️', () => nav('prevLine'));
                    case 'nextLine': return nb(t('Next line (↓)'), t('Next line'), '⬇️', () => nav('nextLine'));
                    case 'pageDown': return nb(t('Page down (PgDn)'), t('Page down'), '⏬', () => pageLines(1));
                    case 'prevWord': return nb(t('Previous word (←)'), t('Previous word'), '⬅️', () => nav('prevWord'));
                    case 'nextWord': return nb(t('Next word (→)'), t('Next word'), '➡️', () => nav('nextWord'));
                    case 'prevPara': return nb(t('Previous paragraph (Ctrl+↑)'), t('Previous paragraph'), '🔼', () => nav('prevPara'));
                    case 'nextPara': return nb(t('Next paragraph (Ctrl+↓)'), t('Next paragraph'), '🔽', () => nav('nextPara'));
                    case 'restart': return nb(t('Restart (Home)'), t('Restart'), '⏮️', () => nav('restart'));
                    case 'jump': return nb(t('Jump to the current word'), t('Jump to current word'), '📍', jumpToCurrent, 'dock-mini-jump');
                    case 'sourcePage': return (
                      <Fragment key={id}>
                        <button className="dock-mini-nav src" title={t('Previous source page')} aria-label={t('Previous source page')} onClick={() => jumpSourcePage(-1)}>⬅️📄</button>
                        <button className="dock-mini-nav src" title={t('Next source page')} aria-label={t('Next source page')} onClick={() => jumpSourcePage(1)}>📄➡️</button>
                      </Fragment>
                    );
                    case 'scroll': return tb(t('Scroll-to-read (S)'), t('Scroll to read'), '📜', toggleScrollRead, !!state.global.scrollAdvances);
                    case 'readAloud': return tb(t('Read aloud (A)'), t('Read aloud'), '🔊', toggleReadAloud, !!activeTab.settings.readAloud);
                    case 'focus': return tb(t('Focus mode (F)'), t('Focus mode'), '🖥️', toggleFocusMode, !!state.global.focusMode);
                    case 'toc': return tb(t('Contents pane (3)'), t('Contents pane'), '📑', () => togglePane(3), !!state.showToc);
                    case 'find': return nb(t('Find (Ctrl+F)'), t('Find'), '🔍', () => openDialog({ kind: 'find' }));
                    case 'wpm': return (
                      <Fragment key={id}>
                        <button className="dock-mini-nav" title={t('Slower (−25 wpm)')} aria-label={t('Slower')} onClick={() => adjustWpm(-25)}>🐢</button>
                        <span className="dock-mini-wpm">{activeTab.settings.wpm}</span>
                        <button className="dock-mini-nav" title={t('Faster (+25 wpm)')} aria-label={t('Faster')} onClick={() => adjustWpm(25)}>🐇</button>
                      </Fragment>
                    );
                    case 'counter': return <span key={id} className="dock-mini-meta">{activeTab.settings.wordIndex + 1} / {activeTab.doc.words.length}</span>;
                    case 'pct': return <span key={id} className="dock-mini-meta">{Math.floor((activeTab.settings.wordIndex / Math.max(1, activeTab.doc.words.length)) * 100)}%</span>;
                    case 'eta': {
                      // Words left at the current target speed. Rough by nature — it's the same
                      // arithmetic the full bar shows, not a pace model.
                      const left = Math.max(0, activeTab.doc.words.length - activeTab.settings.wordIndex);
                      const min = Math.round(left / Math.max(1, activeTab.settings.wpm || 300));
                      return <span key={id} className="dock-mini-meta">{min >= 60 ? t('{h}h {m}m', { h: Math.floor(min / 60), m: min % 60 }) : t('{m}m', { m: min })}</span>;
                    }
                    default: return null;
                  }
                })}
            </div>
          )
        ) : (
        <div className="dock-row">
        {/* Dock faces/stats — unless chip mode is on (mobile always; desktop opt-in), where they
            float as draggable transparent chips instead so the dock stays out of the way. */}
        {activeTab && activeTab.settings.typing?.enabled ? (
          // Typing practice owns the tab: the reading controls hide and every biometric input
          // (gestures, joystick, voice, claps) is paused until the overlay closes.
          <div className="controls-bar typing-paused-bar">
            ⌨ {t('Typing practice — reading controls and biometric inputs are paused for this tab')}
          </div>
        ) : activeTab ? (
          <ControlsBar
            tab={activeTab}
            playing={playing}
            readingMode={readingMode}
            modeIdleFrac={modeIdleFrac}
            onJumpWord={jumpWord}
            onPeek={(wi) => peekToLine(getLineIndex(activeTab.doc, wi))}
            peekIdx={peek.line >= 0 ? (activeTab.doc.lines[peek.line]?.startWordIndex ?? -1) : -1}
            onConfirmFinished={() => openDialog({ kind: 'finished' })}
            audioCtrl={!!activeTab.settings.audioCtrl}
            readAloud={!!activeTab.settings.readAloud}
            onToggleFocus={toggleFocusMode}
            onToggleReadAloud={toggleReadAloud}
            onToggleSpeaking={toggleSpeaking}
            onPlayPause={playPause}
            onPrevWord={() => nav('prevWord')}
            onNextWord={() => nav('nextWord')}
            onPrevLine={() => nav('prevLine')}
            onNextLine={() => nav('nextLine')}
            onPrevPara={() => nav('prevPara')}
            onNextPara={() => nav('nextPara')}
            onPageUp={() => pageLines(-1)}
            onPageDown={() => pageLines(1)}
            onRestart={() => nav('restart')}
            onToggleAudioCtrl={toggleAudioCtrl}
            speaking={speakingOn}
            onGoalComplete={onGoalComplete}
            goalKills={goalKills}
            onTocIcon={onTocIcon}
            onJumpToCurrent={jumpToCurrent}
            onJumpToFrontier={jumpToFrontier}
            onJumpToGap={jumpToGap}
            onOpenBiometric={() => openDialog({ kind: 'biometric-settings' })}
            ghostRace={ghostRace}
            ghostGoal={ghostGoal}
            onResetGhost={resetGhost}
          />
        ) : (
          <div className="controls-bar" style={{ opacity: 0.5 }}>
            <div className="progress-row"><div className="progress-bar" /><div className="progress-meta">— / —</div></div>
          </div>
        )}
        </div>
        )}
      </div>
      </Floaty>
      {/* Reading-aloud card — every layout (it portals itself over the page). */}
      {speakingOn && activeTab?.doc && (
        <VoiceFeedback
          info={speakInfo}
          onStop={toggleSpeaking}
          docWords={activeTab.doc.words}
          wordIndex={activeTab.settings.wordIndex}
          speakCfg={activeTab.settings.speaking}
          onTune={(p) => patchSettings(activeTab.id, { speaking: { ...activeTab.settings.speaking, ...p } })}
          showScores={activeTab.settings.speaking?.feedback !== false}
          wordsRef={spokenWordsRef}
          sessionRef={speechSessRef}
          profile={state.global.voiceProfile || 'neutral'}
          replayMins={state.global.replayMins ?? 3}
          onReplayMins={(m) => updateGlobal({ replayMins: m })}
          replayVideo={!!state.global.replayVideo}
          onReplayVideo={(on) => updateGlobal({ replayVideo: on })}
          feedShown={feedShown && !!(webcamStream || gestureStream)}
          speakFace={!!state.global.speakFace}
          doc={activeTab.doc}
          onSpeakFace={(on) => updateGlobal({ speakFace: on })}
        />
      )}
      {isCompact && (
        <BottomNav dialog={dialog}
          onOpen={(k) => { window.dispatchEvent(new CustomEvent('tachyread-open-menu', { detail: { close: true } })); handleMenuAction(k); }}
          onRead={() => { window.dispatchEvent(new CustomEvent('tachyread-open-menu', { detail: { close: true } })); if (state.modal) closeDialog(); else dispatch({ type: 'SET_ACTIVE_PANEL', id: null }); }}
          onMenu={(sub) => { setChromeHidden(false); window.dispatchEvent(new CustomEvent('tachyread-open-menu', { detail: { sub } })); }} />
      )}
      {aid && (
        <AidCard key={aid.title + aid.lines.length} title={aid.title} sub={aid.sub} lines={aid.lines} seconds={aid.seconds} goLabel={aid.goLabel}
          onGo={aid.go ? () => playPause({ go: true }) : null} onClose={() => setAid(null)}
          onJump={(wi) => { setAid(null); jumpWord(wi); }}
          onHear={aid.hear ? (l) => speak(l.text, { voiceName: activeTab?.settings.annunciateVoice }) : null} />
      )}
      <div className="app-status">
        {state.global.showPerfMeter && <PerfMonitor />}
        {state.global.showMemMeter !== false && <MemMeter />}
        <StatusText text={state.appStatus} seq={state.appStatusSeq} />
        {playing && !!activeTab?.settings?.readAloud && (
          <span className="webcam-badge wb-watching" title={t('Read-aloud voice + how much of this book is pre-generated as an audiobook. Pre-generate more in Listen → Audiobook Manager for lock-screen playback (ungenerated parts use the light native voice).')}>
            🗣 {state.global.offlineVoice ? voiceLabel(state.global.offlineVoiceId || defaultVoiceForLang(state.global.language || 'en')).split(' · ')[0] : (activeTab.settings.annunciateVoice || t('browser voice'))}{state.global.offlineVoice && state.global.kokoroLive ? ` + ${t('Kokoro gaps')}` : ''}
            {abCoverage ? ` · 📚 ${abCoverage.pct}%` : ''}
            {ttsStatus === 'native' ? ` · ${t('native')}` : ttsStatus === 'synth' ? ' · Kokoro…' : ''}
          </span>
        )}
        {/* ONE unified biometric badge (was three separate 📷 / 🖐 / 🎤 buttons): every active
            hands-free source in a single button that opens the Biometric Control Feed. */}
        {(() => {
          const parts = [];
          if (camOn && webcamState !== 'off') parts.push(`📷 ${WEBCAM_LABEL[webcamShownState(webcamState)] || webcamShownState(webcamState)}`);
          if (handGesturesOn && handState !== 'off') parts.push(`🖐 ${HAND_LABEL[handState] || handState}`);
          if (audioCtrlOn) parts.push(`🎤 ${t('listening')}`);
          if (!parts.length) return null;
          const tone = camOn && webcamState !== 'off' ? webcamShownState(webcamState)
            : handGesturesOn && handState !== 'off' ? (handState.startsWith('scroll') || handState === 'hand' ? 'watching' : handState)
            : 'watching';
          return (
            <button className={`webcam-badge wb-${tone}`} title={t('Biometric controls active — camera & audio are analysed on your device and never leave it. Click to show the Biometric Control Feed.')} onClick={() => updateGlobal({ webcamPreview: true })}>
              {parts.join(' · ')}
            </button>
          );
        })()}
      </div>

      {/* Dialogs. A docked (tab) panel portals into the .dialog-slot inside .content-area so it fills
          the tab's page; a blocking modal renders here as a centered full-screen overlay. */}
      {dialog && (() => {
        let inner = (<>
      {dialog?.kind === 'find' && activeTab && (
        <FindDialog
          tab={activeTab}
          onJumpWord={jumpWord}
          onPeek={(li) => peekToLine(li)}
          onSetGoal={(wi, label) => { const cur = activeTab.settings.wordIndex || 0; setSectionGoal(Math.min(cur, wi), Math.max(cur, wi) + 1, label); }}
          onClose={closeDialog}
          key={`${activeTab.id}:${dialog.query || ''}`}
          initialQuery={dialog.query || ''}
          onOpenDoc={async (cs, q) => { if (await openRecent(cs)) openDialog({ kind: 'find', query: q }); }}
        />
      )}
      {dialog?.kind === 'goto' && activeTab && (
        <GoToLineDialog tab={activeTab} onJumpWord={jumpWord} onClose={closeDialog} />
      )}
      {dialog?.kind === 'tab-settings' && dlgTab && (
        <SettingsDialog
          settings={dlgTab.settings}
          onPatch={(p) => patchSettings(dlgTab.id, p)}
          onClose={closeDialog}
          title={t('Tab Settings')}
          onOpenFontManager={() => openDialog({ kind: 'font-manager' })}
          diffAgainst={{ other: state.global.fileDefaults || {}, label: t('Differs from your defaults:'), resettable: true }}
          profiles={state.global.settingsProfiles}
          onProfilesChange={(p) => updateGlobal({ settingsProfiles: p })}
          tabCount={state.tabs.length}
          onApplyAll={applyProfileToAllTabs}
        />
      )}
      {dialog?.kind === 'typing-settings' && dlgTab && (
        <TypingSettingsDialog
          settings={dlgTab.settings}
          onPatch={(p) => patchSettings(dlgTab.id, p)}
          global={state.global}
          onPatchGlobal={updateGlobal}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'listen-player' && <ListenDialog global={state.global} onPatchGlobal={updateGlobal} onClose={closeDialog} />}
      {dialog?.kind === 'audio-settings' && dlgTab && (
        <AudioSettingsDialog
          settings={dlgTab.settings}
          onPatch={(p) => patchSettings(dlgTab.id, p)}
          global={state.global}
          onPatchGlobal={updateGlobal}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'font-manager' && dlgTab && (
        <FontManagerDialog
          tab={dlgTab}
          global={state.global}
          onPatchSettings={(p) => patchSettings(dlgTab.id, p)}
          onPatchGlobal={updateGlobal}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'help' && <HelpDialog onClose={closeDialog} />}
      {dialog?.kind === 'def-settings' && (
        <SettingsDialog
          settings={state.global.fileDefaults}
          onPatch={(p) => updateGlobal({ fileDefaults: { ...state.global.fileDefaults, ...p } })}
          onClose={closeDialog}
          title={t('Default Tab Settings')}
          diffAgainst={activeTab ? { other: activeTab.settings, label: t('The open tab differs on:'), resettable: false } : null}
          matchCurrent={activeTab ? () => tabDefaultsFrom(activeTab.settings) : null}
          onResetFactory={() => { const d = defaultFileSettings(); updateGlobal({ fileDefaults: d }); return d; }}
        />
      )}
      {dialog?.kind === 'app-settings' && (
        <AppSettingsDialog
          global={state.global}
          onPatch={(p) => updateGlobal(p)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'biometric-settings' && (
        <BiometricControlsDialog
          global={state.global}
          onPatch={(p) => updateGlobal(p)}
          onCalibrate={() => openDialog({ kind: 'webcam-calib' })}
          onCalibrateHand={() => openDialog({ kind: 'hand-calib' })}
          isCompact={isCompact}
          hold={eyeHold}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'comfort-settings' && (
        <ComfortSettingsDialog
          global={state.global}
          onPatch={(p) => updateGlobal(p)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'data' && <DataDialog onClose={closeDialog} />}
      {dialog?.kind === 'book-groups' && <BookGroupsDialog onClose={closeDialog} />}
      {dialog?.kind === 'stats' && (
        <StatisticsDialog tabs={state.tabs} activeTabId={state.activeTabId} onClose={closeDialog} />
      )}
      {dialog?.kind === 'literary-journey' && (
        <LiteraryJourneyDialog global={state.global} onPatch={(p) => updateGlobal(p)} initialTab={dialog.tab} focusBookId={dialog.focusBookId} focusQueueId={dialog.focusQueueId} treeFocus={dialog.treeFocus} focusAuthor={dialog.focusAuthor} treeAt={dialog.treeAt} linkChecksum={dialog.linkChecksum} linkFileName={dialog.linkFileName} openChecksums={state.tabs.filter((tab) => !tab.lazy && tab.settings?.contentChecksum).map((tab) => tab.settings.contentChecksum)} onClose={closeDialog} />
      )}
      {dialog?.kind === 'proper-names' && dlgTab && (
        <ProperNamesDialog
          tab={dlgTab}
          onJumpWord={jumpWord}
          onWizard={() => openDialog({ kind: 'resource-wizard', resourceKind: 'names' })}
          onClose={closeDialog}
        />
      )}
      {/* Not doc-scoped: one console for the whole shelf, so it neither needs nor follows a tab. */}
      {dialog?.kind === 'audiobook' && <AudiobookDialog onClose={closeDialog} />}
      {dialog?.kind === 'notes' && dlgTab && (
        <NotesDialog tab={dlgTab} onJumpWord={(wi) => jumpWord(wi)} onClose={closeDialog} />
      )}
      {dialog?.kind === 'tts-popup' && dlgTab && (
        <TtsPopupDialog tab={dlgTab} onClose={closeDialog} />
      )}
      {dialog?.kind === 'cursor-manager' && <CursorManagerDialog tab={activeTab} onClose={closeDialog} />}
      {dialog?.kind === 'crosshairs' && (
        <CrosshairDialog
          checksum={activeTab?.doc?.contentChecksum || null}
          global={state.global}
          onPatchGlobal={updateGlobal}
          settings={activeTab?.settings || null}
          onPatch={activeTab ? (p) => patchSettings(activeTab.id, p) : null}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'bulk-add' && <BulkAddWizard onClose={closeDialog} track={!!dialog.track} />}
      {dialog?.kind === 'disclaimer' && (
        <DisclaimerDialog
          onClose={() => {
            try { localStorage.setItem('tachyread-disclaimer-ack', '1'); } catch { /* ignore */ }
            closeDialog();
          }}
        />
      )}
      {dialog?.kind === 'typing-progress' && <TypingProgressDialog keyboards={state.global.keyboards} onClose={closeDialog} />}
      {dialog?.kind === 'span-drill' && <SpanDrillDialog doc={activeTab?.doc} onClose={closeDialog} />}
      {dialog?.kind === 'eye-warmup' && <EyeWarmupDialog onClose={closeDialog} />}
      {dialog?.kind === 'flow-writer' && <FlowWriterDialog doc={activeTab?.doc} onClose={closeDialog} />}
      {dialog?.kind === 'dictation' && <DictationDialog onClose={closeDialog} />}
      {dialog?.kind === 'ambient' && <AmbientDialog onClose={closeDialog} />}
      {dialog?.kind === 'vocab' && <VocabDialog doc={activeTab?.doc} onClose={closeDialog} />}
      {dialog?.kind === 'regressions' && dlgTab && (
        <RegressionDialog tab={dlgTab} onJumpWord={jumpWord} onClose={closeDialog} />
      )}
      {dialog?.kind === 'progress-detail' && dlgTab && (
        <ProgressDetailDialog tab={dlgTab} onJumpWord={jumpWord} onPatchSettings={(patch) => patchSettings(dlgTab.id, patch)} onClose={closeDialog} />
      )}
      {dialog?.kind === 'attention' && dlgTab && (
        <AttentionDialog tab={dlgTab} recentScores={probeScoresRef.current} onClose={closeDialog} />
      )}
      {dialog?.kind === 'grab' && <GrabWizard onClose={closeDialog} />}
      {dialog?.kind === 'opds' && <OpdsDialog onClose={closeDialog} />}
      {dialog?.kind === 'pronounce' && activeTab?.doc && <PronounceDialog tab={activeTab} onClose={closeDialog} />}
      {dialog?.kind === 'audio-sync' && activeTab?.doc && <AudioSyncDialog tab={activeTab} onClose={closeDialog} />}
      {dialog?.kind === 'web-grab' && <WebGrabWizard onClose={closeDialog} initialUrl={dialog.url || ''} />}
      {dialog?.kind === 'html-structure' && <HtmlStructureWizard html={dialog.html} fileName={dialog.fileName} sourceUrl={dialog.sourceUrl} onClose={closeDialog} />}
      {dialog?.kind === 'html-tools' && <HtmlToolsDialog onClose={closeDialog} />}
      {dialog?.kind === 'api-usage' && <ApiUsageDialog onClose={closeDialog} />}
      {dialog?.kind === 'toc-wizard' && activeTab && (
        <TocWizard
          tab={activeTab}
          onApply={(entries, skip) => {
            patchSettings(activeTab.id, {
              tocEntries: entries,
              skipRanges: mergeSkipRanges(activeTab.settings.skipRanges, skip),
            });
            if (!state.showToc) dispatch({ type: 'TOGGLE_TOC' });
          }}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'resource-wizard' && activeTab && (
        <ResourceWizard
          kind={dialog.resourceKind}
          tab={activeTab}
          onApply={applyResource}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'webcam-calib' && (
        <WebcamCalibrationDialog
          monitor={webcamRef.current}
          onSave={(threshold) => {
            webcamRef.current?.setBlinkThreshold(threshold);
            updateGlobal({ webcamCalib: { ...(state.global.webcamCalib || {}), threshold } });
          }}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'hand-calib' && (
        <HandCalibrationDialog
          monitor={handRef.current}
          onSave={(cal) => updateGlobal({ handCalib: cal })}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'typing-plan' && (
        <TypingPlanDialog onStart={activeTab ? startPlan : null} onClose={closeDialog} />
      )}
      {dialog?.kind === 'save-tab' && activeTab && (
        <SaveTabDialog
          doc={activeTab.doc}
          onSave={saveTabAs}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'finished' && activeTab && (
        <BookFinishedDialog
          tab={activeTab}
          onPatch={(p) => patchSettings(activeTab.id, p)}
          onClose={closeDialog}
        />
      )}
        </>);
        // The settings dialogs are sections of one Settings window (dialogs/Dialog.jsx SettingsNav).
        const sec = SETTINGS_SECTIONS.find(([k]) => k === dialog.kind);
        if (sec) {
          const nav = { current: dialog.kind, pick: (kind) => switchDialog({ kind }), query: settingsQuery, setQuery: setSettingsQuery,
            sections: SETTINGS_SECTIONS.map(([kind, label, needsTab]) => ({ kind, label: t(label), disabled: needsTab && !activeTab })) };
          inner = <SettingsNav.Provider value={nav}>{inner}</SettingsNav.Provider>;
        }
        // Docked tab → portal into the content-area slot (fills the page). Modal → inline overlay.
        if (dialogDocked) return dialogSlotRef.current ? createPortal(<div className="dialog-dock">{inner}</div>, dialogSlotRef.current) : null;
        return inner;
      })()}

      {/* Import prompt is driven by state.importing (file drop / open), independent of the dialog
          tabs — always a centered modal, never portaled into a tab. */}
      {state.importing && (
        <ImportDialog
          imp={state.importing}
          onClose={() => dispatch({ type: 'SET_IMPORT', payload: null })}
          onAction={handleMenuAction}
        />
      )}

      {/* Cross-device progress deconflict — shown when a sync merge found two devices moving the
          same book in different directions. The newest position is already applied; pick per book. */}
      {syncConflicts && syncConflicts.length > 0 && (
        <div className="dialog-backdrop" style={{ zIndex: 6000 }}>
          <div className="dialog" style={{ width: 'min(600px, 96vw)' }}>
            <div className="dialog-title"><span>{t('Sync — whose progress wins?')}</span><button className="close-x" onClick={dismissSyncConflicts}>×</button></div>
            <div className="dialog-body">
              <p className="settings-note" style={{ marginTop: 0 }}>
                {t('These books were moved on two devices in different directions. The most recent position is applied — keep it, or take the other device’s.')}
              </p>
              {syncConflicts.map((c, i) => {
                const pct = (p) => (c.total ? `${Math.round((p / c.total) * 100)}%` : t('word {n}', { n: p + 1 }));
                const when = (ts) => (ts ? fmtDateTime(ts) : '—');
                return (
                  <div key={i} className="sync-conflict">
                    <div className="sync-conflict-name">{c.name || t('Untitled book')}</div>
                    <div className="sync-conflict-opts">
                      <button className="toggle-on" onClick={() => resolveSyncConflict(c, false)}>
                        {t('Keep {pct}', { pct: pct(c.applied.pos) })} <em>{c.applied.device || t('newest')} · {when(c.applied.at)}</em>
                      </button>
                      <button onClick={() => resolveSyncConflict(c, true)}>
                        {t('Take {pct}', { pct: pct(c.other.pos) })} <em>{c.other.device || t('other device')} · {when(c.other.at)}</em>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="dialog-buttons"><button onClick={dismissSyncConflicts}>{t('Dismiss (keep newest)')}</button></div>
          </div>
        </div>
      )}

      {dragOver && <div className="drop-overlay">{t('Drop file to open')}</div>}

      {activeTab && (
        <AdaptiveProbe
          tab={activeTab}
          playing={playing}
          onPause={() => setPlaying(false)}
          onResume={() => setPlaying(true)}
          onSetWpm={(w) => patchSettings(activeTab.id, { wpm: w })}
          onResult={(correct) => {
            probeScoresRef.current = [...probeScoresRef.current.slice(-9), correct ? 1 : 0];
          }}
        />
      )}

      {activeTab && (
        <ComfortMonitor
          tab={activeTab}
          playing={playing}
          listening={!!activeTab?.settings.readAloud}
          cfg={state.global.comfort}
          manualSignal={breakSignal}
          getRecentScores={() => probeScoresRef.current}
          onPause={() => setPlaying(false)}
          onResume={() => setPlaying(true)}
          onSetWpm={(w) => patchSettings(activeTab.id, { wpm: w })}
        />
      )}

      {closing && (
        <div className="closing-overlay">
          <h1>{closing === 'shutdown' ? t('Shut down') : t('Disconnected')}</h1>
          <p>
            {closing === 'shutdown'
              ? t('All files closed — your next session starts clean.')
              : t('Your session is saved — it will reconnect next time you open the app.')}
          </p>
          <p className="hint">{t('You can close this browser tab now. (Browsers may block a page from closing its own tab automatically.)')}</p>
        </div>
      )}

      {/* Biometric Control Feed: one draggable, resizable popup — self-view (when a camera feature is
          on) + mic oscilloscope (when voice is on) + a unified camera/voice event feed. − minimizes
          (badge restores); × turns every biometric source off. */}
      {feedShown && (
        <BiometricFeed
          stream={webcamStream || gestureStream || null}
          camState={camOn ? webcamShownState(webcamState) : (handGesturesOn ? 'watching' : null)}
          handState={handGesturesOn ? handState : null}
          camFilter={state.global.camFilter}
          eyeFx={state.global.camEyeFx}
          eyes={camEyes}
          wpm={activeTab?.tracker ? Math.round(activeTab.tracker.recentWpm() || activeTab.tracker.sessionWpm() || 0) : 0}
          scope={micScope}
          mode={state.global.audioCtrlMode || 'Both'}
          voiceOn={audioCtrlOn}
          gestureMap={{ ...DEFAULT_GESTURE_MAP, ...(state.global.gestureMap || {}) }}
          voiceCommands={state.global.voiceCommands?.length ? state.global.voiceCommands : DEFAULT_VOICE_COMMANDS}
          clapMap={{ ...DEFAULT_CLAP_MAP, ...(state.global.clapMap || {}) }}
          log={bioLog}
          feedHeight={state.global.bioFeedHeight || null}
          onResizeFeed={(h) => updateGlobal({ bioFeedHeight: h })}
          features={{
            attention: !!state.global.webcamAttention, doze: !!state.global.webcamDoze,
            awayAlarm: !!state.global.webcamAwayAlarm, distanceNudge: !!state.global.webcamDistanceNudge,
            focusStats: !!state.global.webcamFocusStats, handGestures: handGesturesOn,
            gestures: { ...DEFAULT_GESTURES, ...(state.global.handGestureSet || {}) },
          }}
          pos={bioFeedPos}
          onMove={setBioFeedPos}
          onDrop={(p) => p && updateGlobal({ bioFeedPos: p })}
          canCalibrate={!!webcamRef.current?.eyesAvailable?.()}
          onCalibrate={() => openDialog({ kind: 'webcam-calib' })}
          onCalibrateHand={() => openDialog({ kind: 'hand-calib' })}
          onOpenSettings={() => openDialog({ kind: 'biometric-settings' })}
          onMinimize={() => updateGlobal({ webcamPreview: false })}
          onClose={() => { turnOffCamera(); if (audioCtrlOn && activeTab) patchSettings(activeTab.id, { audioCtrl: false }); }}
        />
      )}

      {/* Posture nudge — gentle reminder when you're sitting too close to the screen. */}
      {camOn && tooClose && (
        <div className="distance-nudge" role="status">↔ {t('Ease back a little — you’re close to the screen.')}</div>
      )}

      {/* Looking-away alarm — flashing alert + beeper until you return or dismiss. */}
      {awayAlarmActive && (
        <div className="away-alarm" role="alertdialog" onClick={dismissAwayAlarm}>
          <div className="away-alarm-box">
            <div className="away-alarm-title">👀 {t('Eyes on the page!')}</div>
            <p>{t('You’ve been looking away. Look back to silence it, or tap to dismiss.')}</p>
            <button onClick={(e) => { e.stopPropagation(); dismissAwayAlarm(); }}>{t('Dismiss')}</button>
          </div>
        </div>
      )}

      {/* Chip mode: the face, stats, goal and timer each float as separate draggable, transparency-
          adjustable chips (mobile always; desktop when chipMode is on). The avatar has its app-wide switch;
          stats follow the app-level Stats toggle; goal/timer show when they have something to say. */}
      {isCompact && activeTab && avOn && (
        <FloatingFace
          tab={activeTab}
          pos={facePos}
          onMove={setFacePos}
          onDrop={(p) => p && updateGlobal({ mobileFacePos: p })}
          scale={state.global.chipSizes?.face ?? 1}
          onScale={(k) => updateGlobal({ chipSizes: { ...(state.global.chipSizes || {}), face: k } })}
          avatar={avatarState}
        />
      )}
      {isCompact && activeTab && state.showStats && (
        <FloatingStats
          tab={activeTab}
          pos={statsPos}
          onMove={setStatsPos}
          onDrop={(p) => p && updateGlobal({ mobileStatsPos: p })}
          size={state.global.chipSizes?.stats || null}
          onSize={(s) => updateGlobal({ chipSizes: { ...(state.global.chipSizes || {}), stats: s } })}
          autoStopAt={autoStopAt}
        />
      )}
      {chips && activeTab && (
        <FloatingGoal
          tab={activeTab}
          pos={goalPos}
          onMove={setGoalPos}
          onDrop={(p) => p && updateGlobal({ mobileGoalPos: p })}
          scale={state.global.chipSizes?.goal ?? 1}
          onScale={(k) => updateGlobal({ chipSizes: { ...(state.global.chipSizes || {}), goal: k } })}
        />
      )}
      {/* The timer chip is gone — its finish-at-pace ETA and ⏳ auto-stop countdown live in the
          stats chip now (Tab Settings → Stats chip toggles them). */}

      {/* Focus panels: render the chosen reading widgets onto the blacked-out other-monitor covers. */}
      {state.global.focusMode && state.global.focusShowWidgets && focusCovers.length > 0 && activeTab && (
        <FocusPanels covers={focusCovers} tab={activeTab} readingMode={readingMode} face={avOn ? avatarState.face : null} />
      )}
    </div>
  );
}

// House standard 18: a graded session (typing run, reading-aloud sitting) just ended — if the AI
// session review is scheduled, make it due so the sync machine sends it at the next tick.
function sessionEnded() {
  getJourneyAi().then((ai) => { const next = markDue(ai, 'cw-session-review'); if (next) return saveJourneyAi(next); }).catch(() => {});
}

export default function App() {
  // Single-instance guard: if the app is already open in another browser tab, bow out and
  // touch nothing (no IndexedDB, no session writes) so the live tab isn't clobbered.
  const [instance] = useState(() => acquireInstance());
  // A share that landed in this second tab is handed to the open one (it listens for SHARE_INBOX).
  const [forwarded] = useState(() => {
    if (instance.primary) return false;
    const sh = sharedPayload(window.location.search);
    if (!sh) return false;
    try { localStorage.setItem(SHARE_INBOX, JSON.stringify({ ...sh, at: Date.now() })); return true; } catch { return false; }
  });
  if (!instance.primary) {
    return (
      <div className="closing-overlay">
        <h1>Tachyread</h1>
        {forwarded && <p>{t('Sent to your open Tachyread tab — switch to it to read what you shared.')}</p>}
        <p>{t('Already open in another browser tab.')}</p>
        <p className="hint">{t('This app runs in a single tab so your files and progress stay in sync. Switch to that tab, or close it and reload here.')}</p>
        <button onClick={() => window.location.reload()}>{t('Reload')}</button>
      </div>
    );
  }
  return (
    <AppProvider>
      <AppInner />
    </AppProvider>
  );
}
