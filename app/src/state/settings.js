// FileSettings and GlobalSettings defaults (mirrors WPF FileSettings/GlobalSettings).

export function defaultFileSettings() {
  return {
    wordIndex: 0,
    wpm: 250,
    speedUnit: 'Words',
    darkMode: null, // null = never chosen: follow the device light/dark setting (themes.js tabThemeName)
    themeName: '',
    serif: false,
    guideColor: 'Red',
    showGuideLines: true,
    totalWords: 0,
    persistentWordsRead: 0,
    persistentActiveTimeSecs: 0,
    persistentTotalTimeSecs: 0,
    dailyHistory: [],
    completions: [],
    doubleTimeProperNamesMultiplier: 1.0,
    doubleTimeLongWordsMultiplier: 1.0,
    doubleTimeDigitWordsMultiplier: 1.0,
    doubleTimeSpecialWordsMultiplier: 1.0,
    longWordThreshold: 9,
    showPercentSeparators: false,
    altSentenceColors: false, // mildly alternate the colour of consecutive unread sentences
    textAlignment: 'Left',
    blurLinesBefore: 0,  // READABLE lines above the current one; >0 → the 100 lines beyond are obscured
    blurLinesAfter: 0,   // READABLE lines below the current one; >0 → the 100 lines beyond are obscured
    obscureMode: 'blur', // how the obscured band looks: blur | hide | redact | illegible | translate
    blurGradient: 100,   // blur strength (%): ramps to full over the band's first few lines
    currentLineFontSizeBoost: 0,
    scrollReadPoint: 0,  // scroll-to-read "assume read" line, 0 (top of readable band) .. 1 (bottom)
    // Tie the scroll-read point to the tab's FIRST placed crosshair instead: the read line sits at
    // the crosshair's height, so dragging the crosshair moves where text counts as read.
    scrollReadCrosshair: false,
    hideRsvpPane: false,
    contextWordCount: 0,
    contextWordsBefore: 0,
    contextWordsAfter: 0,
    currentLineHighlight: true, // tint the current line's row in the Lines pane (off = position shown by the word highlight only)
    currentWordStyles: ['Underline'], // combinable: Underline | Bold | Italic | Color | Background | Box | Glow | Overline
    doneWordStyles: [], // completed words in the CURRENT line (combinable: Dim | Faint | Strikethrough | Italic | Color | Background); [] = off
    currentWordColor: '', // highlight colour for Color/Background/Box/Glow/Underline styles ('' = theme default)
    currentWordFontDelta: 0, // current-word font-size adjust in points (−3..+3)
    // Pace ghost for MANUAL reading: a marker walking the text at the auto-play WPM to race.
    // Styled exactly like the current word (same option set), so it can be made as loud or as
    // faint as you like — and told apart from your own position at a glance.
    paceGhost: false,
    scrollGhost: false, // scroll-to-read: a ghost runs ahead of your scrolled word at the WPM (restarts on each forward scroll)
    ghostWordStyles: ['Box'], // same vocabulary as currentWordStyles
    ghostWordColor: '',       // '' = a theme-derived default distinct from the current-word colour
    ghostWordFontDelta: 0,
    rightPaneFontSize: 12,
    // Auto font size for the Lines pane: fit roughly this many characters per line — the pane's
    // WIDTH drives the font (follows resizes/rotation). 0 = off (use rightPaneFontSize).
    autoFontCpl: 0,
    lineSpacing: 1.5, // Lines-pane line-height multiplier
    linesGridH: false, // faint horizontal gridlines on the Lines pane background
    linesGridV: false, // faint vertical gridlines on the Lines pane background
    linesEntryEffect: '', // temporary style for a line as it first scrolls in ('' = off; Fade|Glow|Highlight|Rise|Color)
    linesEntrySecs: 3, // how long the entry effect lasts before settling to normal (1–10s)
    // Placed reading crosshairs over the Lines area (per tab): [{ id (crosshairStable design id),
    // x, y (pane fractions), size (px) }]. The designs live in global.crosshairStable.
    linesCrosshairs: [],
    // Per-tab reading cursor (shows only over the reader panes). cursorId = '' (system) or a premade
    // / custom-cursor id (see features/cursors.js). Trail is a fading wake behind the pointer.
    cursorId: '',
    cursorTrail: 'off',       // off | fade | seismograph
    cursorTrailColor: '',     // '' = a sensible default
    cursorTrailMs: 900,       // trail fade duration (ms)
    // The tab's whole look: trail, aura, pulse, reading guide, lens (features/cursorFx.js). null =
    // the three older trail settings above, read through legacyFx.
    cursorFx: null,
    wordSwaps: {}, // per-document display substitutions: { "word in text": "shown as" } (display only)
    wallText: false, // "wall of text": merge source lines into flowing blocks (newlines → spaces/tabs)
    wallBreakEvery: 0, // in wall mode, also start a new block every N source lines (0 = only sections/%)
    wallJoiner: '', // characters/emoji shown where a source newline was in wall mode ('' = plain space)
    sourceChecks: {}, // ticked checkboxes in html/markdown source sections: { section: [box…] }
    sourceCursor: true, // show the current-word marker on the Source page view
    sourceCursorStyle: 'vortex', // marker look: vortex (invert) | box | underline | highlight
    sourceCursorColor: '', // marker colour for box/underline/highlight ('' = default amber)
    sourcePad: 12, // inner padding (px) of the Source page so text doesn't touch the edge
    sourceFilter: null, // display-flavour filter over the Source page view (features/displayFilters.js)
    faceOpacity: 0.9, // transparency of the floating reader face on mobile (0.15–1)
    statsOpacity: 0.92, // transparency of the floating stats popup on mobile (0.2–1)
    bionicFont: false,
    paragraphBreakSecs: 0,
    lineBreakPauseMs: 0,
    rsvpChunk: 1,           // Fast Reader words per flash (1–3; phrases stop at punctuation / line end)
    rsvpRamp: true,         // ease in from ~70% WPM over the first 20 words after Play
    rsvpResumeHoldMs: 300,  // extra time on the word you resume on
    rsvpHyphenLen: 0,       // split words longer than this in two in the Fast Reader (0 = off)
    contentChecksum: '',
    highlightORP: false,
    orpColor: '', // ORP letter colour in the Lines pane ('' = theme default, usually red)
    orpStyles: ['Bold'], // combinable Lines-pane ORP looks (see SettingsDialog ORP_STYLES)
    orpLargerPct: 18, // how much bigger the 'Larger' ORP style draws the letter (+% of the text size)
    orpFont: '', // ORP letter font in the Lines pane ('' = same as the text; a different font re-wraps lines)
    highlightAlgo: 'off', // research-backed word-emphasis rule for the Lines pane (see HIGHLIGHT_ALGOS)
    highlightStyle: 'bold', // how flagged words render: bold | tint | underline | glow
    highlightColor: '', // tint/glow colour ('' = theme accent)
    statsChip: {}, // stats-chip block toggles (see STATS_CHIP_ITEMS; {} = the default layout)
    orpHorizontalPercent: 0.5,
    rsvpFocus: 'none', // eye-focuser at the ORP: none | fisheye | pulse | converge
    wpmWave: false, // let the pace breathe: sinusoidally fluctuate WPM around the setpoint
    wpmWaveDepth: 0.25, // wave amplitude as a fraction of WPM (0..0.6)
    wpmWavePeriodSec: 18, // seconds per full fast→slow→fast cycle
    autoSkipHeaders: false,
    enableProperNames: false,
    readAloud: false, // integrated TTS: speak from the current position and advance in sync
    audioCtrl: false, // hands-free voice / clap commands active for this tab (VOICE COMMAND toggle)
    // Non-driving "follow" TTS while reading (does NOT set the pace, unlike readAloud):
    //   'off' | 'firstWord' (speak each sentence's first word — a progress marker)
    //   | 'line' (speak the current line; usually cut off by the next line, since TTS lags fast reading)
    ttsFollowMode: 'off',
    annunciateVoice: '', // voice used by read-aloud + TTS reader
    annunciateRate: 0, // -5..+8 → 0.5..2.0×
    hideMode: 'None',
    focusAid: 'off',        // Lines pane: 'ruler' (dim all but the current line) | 'paragraph' (dim outside it)
    beeline: false,         // BeeLine-style colour gradient across lines
    beelineStrength: 70,    // % of accent colour at a line's coloured end
    adaptivePace: false, // comprehension-gated adaptive pacing: periodic cloze probes raise/lower WPM
    surprisalDwell: false, // spend more time on rare/informative words, less on common ones (mean pace preserved)
    surprisalStrength: 1, // 0 = off, 1 = full redistribution
    metronome: { enabled: false, volume: 0.25, subdivision: 1, accentEvery: 0 }, // rhythmic auditory pace cue at the current WPM
    goal: null,
    typing: {
      enabled: false, mode: 'passage', caseSensitive: false,
      // Text transforms so the drill shows exactly what you type. lowercase / noSpecial are opt-in;
      // bypassNonQwerty (on) converts or removes characters a standard QWERTY keyboard can't reach
      // (bullets, ¶, curly quotes, em-dashes, accents…) so book passages are actually typeable.
      lowercase: false, noSpecial: false, bypassNonQwerty: true,
      perWordTimeoutMs: 0, runMode: 'seconds', runLimit: 60, soundVolume: 0.4,
      // Countdown tick in timed runs (accelerates in the final seconds).
      tickClock: false,
      // Per-event sound cues, each a clickSound id or 'off'. Word cues default to the original
      // click/hiss; char and line/sentence/paragraph cues are off until you turn them on.
      sounds: {
        charCorrect: 'off', charWrong: 'off', wordPerfect: 'click', wordError: 'hiss',
        linePerfect: 'off', sentencePerfect: 'off', paragraphPerfect: 'off',
      },
    },
    // Advance by reading aloud: strictness of the speech→text alignment (see features/speakAlign.js).
    speaking: { enabled: false, allowPartial: true, window: 10, skip: 3, fuzz: 0.6, minRun: 2, feedback: true, wordFx: 'glow', keep: false }, // keep: good takes become audiobook clips (voiceKeep.js)
    centerOnCurrent: true,
    lineLongPressMs: 450, // hold a line this long to jump to it — just long enough to reject accidental taps (0 = instant click)
    linePaneSplit: false, // split the Lines pane into before / current line / after zones
    lineAdvanceSound: false, // soft click when the current line changes
    lineSoundKind: 'soft', // which newline sound to play (see features/clickSound.js LINE_SOUNDS)
    autoSkipHeadersFooters: false,
    properNames: {}, // name → { aliases:[], notes:'' }
    properNameSeed: [], // wizard-located cast list [{name, note}] — seeds precise name highlighting
    indexEntries: [], // wizard-built index from the book's printed index: [{ term, pages:[], level }]
    notes: '',
    rating: 0, // 0–5 stars, set on the Book Finished dialog
    tocEntries: [], // persisted custom TOC: [{ wordIndex, title, level }]
    skipRanges: [], // word ranges excluded from the completion % (front/back matter): [{ start, end, label }]
    tocReadStats: {}, // per-section reading stats keyed by start wordIndex: { started, completed }
    tocCollapseCompleted: false, // auto-collapse fully-read sections in the TOC tree
    tocColumns: { // which TOC columns are visible (the name column is always shown)
      startLine: true, startWord: true, startPct: true,
      lenLines: true, lenWords: true, lenPct: true, childPct: true,
      started: true, completed: true, pctRead: true, wpm: true,
    },
    tocBarNumeralStyle: 'none', // none | arabic | roman | words — numeral shown on TOC-bar icons
    tocNumeralRegex: [], // per-tier custom numeral-extraction regex (capture group 1 = numeral)
    // Elaborate styling of the line-view lines that are TOC headings, with a distinct look per
    // tier. 'auto' = use the current theme's heading-style pack; 'off' = plain; or a pack name
    // (classic | rule | terminal | deco | ornate | engraved | neon | retro) to force one.
    tocHeadingStyle: 'auto',
    // Rich section headers: which facts to print under a heading line in the Lines pane.
    // [] = plain headings (the previous behaviour). Catalog: features/headingMeta.js.
    headingDetails: [],
    // Animated avatars (né faces)
    showEyes: false,
    // The chosen face is the FIRST entry. ponytail: the list is a leftover of the days of up to three
    // avatars; saved settings keep theirs (and their faceCount / artStyle / avatarHands), all ignored.
    faceStyles: ['Man', 'Owl', 'Robot'],
    // Reading pointer
    showPointer: false,
    pointerStyle: 'Arrow',
    pointerPlacement: 'Left',
    pointerSize: 16,
    pointerBlinkMs: 0,
  };
}

// Per-document fields (progress, identity, per-book content) that must NOT be copied when setting
// the global Default Tab Settings to match a specific tab — only the reusable appearance/behaviour
// preferences carry over.
const NON_DEFAULT_FIELDS = new Set([
  'wordIndex', 'totalWords', 'contentChecksum', 'fileName',
  'persistentWordsRead', 'persistentPacedWords', 'persistentActiveTimeSecs', 'persistentTotalTimeSecs',
  'dailyHistory', 'sessionLog', 'completions', 'rating', 'notes',
  'tocEntries', 'tocReadStats', 'skipRanges', 'sourceChecks',
  'properNames', 'properNameSeed', 'indexEntries', 'goal', 'wordSwaps',
  'typingAt', // where a cut-short typing sitting got to in THIS document
  'updatedAt', 'posUpdatedAt', 'posDevice', // sync stamps — never part of a tab's reusable look
  'sourcePages', 'sourceKind', 'sourceCurSeg', 'sourceMaxSeg', // reading-history source-page summary
  // Retired avatar settings (one flat avatar now): older saved tabs still hold them, and nothing reads
  // them, so they are never a difference from the defaults and never copied into new-tab defaults.
  'faceCount', 'artStyle', 'avatarHands',
  // The avatar switch and face are app-wide now (showAvatar / avatarFace); the per-tab copies are only
  // read as a fallback until the reader chooses, and have no control of their own any more.
  'showEyes', 'faceStyles',
]);

export function tabDefaultsFrom(settings) {
  const out = {};
  for (const k of Object.keys(settings || {})) if (!NON_DEFAULT_FIELDS.has(k)) out[k] = settings[k];
  return out;
}

// Which of a tab's reusable settings differ from the given defaults (the user's Default Tab
// Settings). Per-document/progress fields (NON_DEFAULT_FIELDS) are ignored — they always differ.
// Backs the "Tab Settings…" menu badge and the per-setting difference chips inside the dialog.
export function offDefaultKeys(settings, defaults) {
  const cur = tabDefaultsFrom(settings);
  const base = tabDefaultsFrom({ ...defaultFileSettings(), ...(defaults || {}) });
  const out = [];
  for (const k of new Set([...Object.keys(cur), ...Object.keys(base)])) {
    if (JSON.stringify(cur[k]) !== JSON.stringify(base[k])) out.push(k);
  }
  return out.sort();
}
export function countOffDefaultSettings(settings, defaults) {
  return offDefaultKeys(settings, defaults).length;
}

// Global fields that hold user DATA / content (not preferences). An "application settings reset"
// restores every preference to its default but preserves these so a reset never destroys the
// user's library, history, saved work, sync setup, or their separate Default Tab Settings.
export const GLOBAL_DATA_KEYS = new Set([
  'recentFiles', 'ocrTemplates', 'ocrProfiles', 'vocabDeck', 'bookGroups', 'remoteGrabs', 'remoteAudiobooks', 'typingPlans', 'elevenLabsKey', 'anthropicKey', 'translateKey', 'readwiseKey', 'opdsCatalogs', 'settingsProfiles',
  'readingList', 'drillBestSpan', 'bestFlowWpm', 'bestDictationWpm', 'webcamCalib', 'handCalib', 'sync',
  'deviceName', 'fileDefaults', 'ambient', 'customCursors', 'crosshairStable',
  // The narration queue and its measured run history are DATA, not preferences: a saved settings
  // profile must not carry someone else's work list, and resetting preferences must not bin a
  // half-finished queue of twelve books.
  'abQueue', 'abRuns',
  // Which device renders / pulls pocket-listening audio is a property of the device, not a preference.
  'listenRender', 'listenPull',
]);

// Reset global preferences to defaults while keeping the user's data (GLOBAL_DATA_KEYS).
export function resetGlobalToDefaults(current) {
  const out = { ...defaultGlobalSettings() };
  for (const k of GLOBAL_DATA_KEYS) if (current && current[k] !== undefined) out[k] = current[k];
  return out;
}

// Only the Default Tab Settings (fileDefaults) sync at the GLOBAL level — reading/display defaults
// should follow you between devices. Every other global setting is DEVICE-SPECIFIC and stays put:
// application preferences (language, blue-light, scroll/WPM defaults, view toggles, focus/mobile UI)
// AND the whole biometric setup (camera, hand/eye calibration, gesture/voice/clap/eye mappings),
// because those are tuned to a particular device's screen, camera and habits. Per-file tab/display
// settings still sync via the progress bundle's fileSettings. Mirrored on import — incoming settings
// are re-filtered through this same rule, so a stale bundle can't push app settings onto a device.
export function isSyncedGlobalKey(k) { return k === 'fileDefaults'; }

// The AFK guard window in ms, clamped to the range the settings UI offers. Shared by the reading
// tracker's active-time cap, the mode chip's idle countdown, and the blur-when-idle veil, so all
// three trip at the same moment instead of drifting apart on three copies of the clamp.
export const IDLE_GRACE_MIN = 5;
export const IDLE_GRACE_MAX = 600;
export function idleGraceMs(global) {
  const secs = Number(global?.idleGraceSecs);
  return Math.max(IDLE_GRACE_MIN, Math.min(IDLE_GRACE_MAX, secs > 0 ? secs : 60)) * 1000;
}
export function syncableGlobalSettings(g) {
  const out = {};
  for (const k of Object.keys(g || {})) if (isSyncedGlobalKey(k)) out[k] = g[k];
  return out;
}

// What an "application settings PROFILE" snapshots: every application PREFERENCE (incl. Default Tab
// Settings + the biometric setup), excluding user DATA / identity / sync metadata. This is DECOUPLED
// from what syncs (only fileDefaults) — a profile is a local save/restore of your whole preference
// set, so it must still capture prefs even though prefs no longer cloud-sync.
const PROFILE_EXCLUDE = new Set([...GLOBAL_DATA_KEYS, 'settingsUpdatedAt']);
export function appProfileSettings(g) {
  const out = {};
  for (const k of Object.keys(g || {})) if (k === 'fileDefaults' || !PROFILE_EXCLUDE.has(k)) out[k] = g[k];
  return out;
}

export function defaultGlobalSettings() {
  return {
    // Document language (state/languages.js code) — drives OCR, dictation/read-along speech
    // recognition, and TTS voice matching. The UI itself stays English.
    language: 'en',
    defaultSerifFamily: 'Cambria, Georgia, "Times New Roman", serif',
    defaultSansFamily: 'Segoe UI, Arial, sans-serif',
    // Opt-in: load the full Google Fonts library from Google's CDN on demand. OFF by default
    // because it reveals the reader's IP/usage to Google and needs the network (see PRIVACY.md).
    // Bundled open fonts + the device's installed fonts work offline regardless of this setting.
    enableGoogleFonts: false,
    audioCtrlMode: 'Both', // Voice | Claps | Both
    replayVideo: false, // reading-aloud replay also keeps camera video (opt-in)
    replayMins: 3, // reading-aloud replay kept in memory (0 = off, max 10)
    voiceProfile: 'neutral', // neutral | male | female — centres the voice-quality "depth" score
    fileDefaults: defaultFileSettings(),
    recentFiles: [], // {name, checksum, lastOpened}
    // Named settings profiles (device-local): tab = reusable tab-settings snapshots
    // (tabDefaultsFrom), app = application-preference snapshots (syncableGlobalSettings).
    settingsProfiles: { tab: [], app: [] }, // each: { name, data, savedAt }
    workCursor: true, // a work's own cursor and crosshair (book.cursor) are used when it has them
    customCursors: [], // user-made reading cursors: [{ id, name, base (premade id), color, size }]
    // The crosshair STABLE: saved overlay-marker designs for the Lines area (features/crosshairs.js).
    // User-created content — preserved on settings reset. Placement is per tab (linesCrosshairs).
    crosshairStable: [],
    ocrTemplates: [], // saved Grab layout templates: { name, regions:[{fx,fy,fw,fh}] }
    tocTierIcons: ['📖', '📑', '📄', '§', '•'], // TOC-bar icon per hierarchy tier (index = level)
    drillBestSpan: 0, // best perceptual-span drill width (words) reached
    bestFlowWpm: 0, // best Flow Writer net output WPM
    bestDictationWpm: 0, // best dictation net output WPM
    vocabDeck: [], // spaced-repetition cards: { word, context, addedAt, reps, interval, ease, due, lastGrade }
    // Comfort & calibration: 20-20-20 eye-rest microbreaks + fatigue-aware speed easing.
    comfort: { enabled: true, breakIntervalMin: 20, microbreakSec: 20, autoBackoff: true },
    // Eye warmup: once-a-day desktop nudge + the last routine the user configured (total minutes and
    // which drills). prompt=false silences the nudge; lastPrompt is a YYYY-MM-DD guard so it fires once/day.
    eyeWarmup: { prompt: true, lastPrompt: '', minutes: 3, exercises: null }, // exercises null = the default set
    // Ambient background soundscape — last-used type + volume. Volume is hard-capped low by the
    // engine (features/ambient.js) so it can never overpower read-aloud / TTS.
    ambient: { type: 'Brown', volume: 0.18 },
    // Cloud sync: always the shared cloud door (appFont.cloud); provider stays 'googleDrive' for older
    // saved settings. lastSync is a timestamp for the UI.
    sync: { provider: 'googleDrive', lastSync: 0, autoBackup: false, autoBackupMinutes: 30, auto: false },
    // When the syncable application settings (prefs + Default Tab Settings) last changed on this
    // device — the last-write-wins clock for settings sync. Bumped by updateGlobal, never by data churn.
    settingsUpdatedAt: 0,
    deviceName: '', // friendly label this device stamps on synced grab markers (e.g. "Laptop")
    // Book groups: editions of the same book grouped so progress syncs across them as a percentage.
    // { id, name, members:[checksum], createdAt }
    bookGroups: [],
    // Grabs that exist on OTHER devices (markers only — no images/text travel via sync).
    // { checksum, name, createdAt, pageCount, device, seenAt }
    remoteGrabs: [],
    // Audiobooks that exist on OTHER devices (markers only — the audio travels as an explicit file,
    // not via sync). { checksum, chunks, mic, tts, updatedAt, device, name, seenAt }
    remoteAudiobooks: [],
    // Saved typing plans (ordered workouts). { id, name, steps:[{ id, mode, runMode, runLimit, sets, description }] }
    typingPlans: [],
    // Reading list / literary journey scaffolding: per-book shelf overrides keyed by checksum
    // ('reading' | 'finished' | 'toread' | 'paused'). Absent → shelf is inferred from progress.
    readingList: { shelves: {} },
    // Start on the landing page even when tabs are restored: no tab is active on launch, so the
    // last document's text isn't revealed to bystanders until you pick its tab. Default on.
    startOnLanding: true,
    // Defer building a restored tab's document until it's first opened (saves memory, esp. on
    // phones with several large books open). Applied on compact screens; eager on desktop.
    lazyTabsMobile: true,
    // Let the tab strip wrap onto multiple rows instead of scrolling horizontally (desktop, many
    // tabs open). Toggled from the tab right-click menu. Default off = single scrolling row.
    // The avatar: on or off, and which face, for every book on this device. null = not chosen yet,
    // and until then a book's own old showEyes / faceStyles[0] still counts (features/avatarMood.js).
    showAvatar: null,
    avatarFace: null,
    tabBarMultiRow: false,
    // Desktop: one row of open tabs per reading queue, led by the queue's name (tabs in no queue share
    // the first row). Toggled from the tab right-click menu or Settings.
    tabRowsByQueue: false,
    // Small bottom-bar readout of how hard the app is working (frame pacing). Useful on phones.
    showPerfMeter: true,
    // Status-bar readout of the memory this tab's scripts hold (Chrome and Edge only).
    showMemMeter: true,
    // Bedtime blue-light reduction: a warm overlay multiplied over the whole app. nightShiftStrength
    // is how warm (0.1 faint .. 0.85 deep amber).
    nightShift: false,
    nightShiftStrength: 0.4,
    // Read-aloud auto-stop: pause speech after this many minutes of playback (0 = never).
    ttsAutoStopMin: 0,
    // Read-aloud playback speed multiplier (0.5–2.0), applied to both the native voice and the
    // offline Piper audio. Fine steps so you can nudge it slightly.
    ttsSpeed: 1,
    // Offline neural voice (Piper). When on, read-aloud synthesizes real audio (plays with the
    // screen locked, unlike native TTS which Android suspends). offlineVoiceId '' = auto by language.
    offlineVoice: false,
    offlineVoiceId: '',
    // Listen mode: '' = off, else a reading-queue id — when read-aloud reaches a book's end, its
    // finish is recorded and the queue's next book (that this device has) opens and keeps playing.
    listenQueue: '',
    // Pocket listening across devices (listenAgent.js): the sync machine renders `listenHours` of the
    // listen queue ahead with Kokoro and mirrors it to the sync target under `listenCapGb`; devices
    // with listenPull fetch it over Wi-Fi. render/pull are per device (GLOBAL_DATA_KEYS).
    // Queues prepared for the phone (ids); null = just the listen-mode queue above.
    listenQueues: null,
    listenRender: false,
    listenPull: false,
    listenHours: 20,
    listenCapGb: 1,
    // ElevenLabs cloud TTS (optional audiobook-generation backend). Key stays on this device (a
    // secret — kept out of cloud sync); model + last-used voice remembered for the manager.
    elevenLabsKey: '',
    elevenModel: 'eleven_multilingual_v2',
    elevenVoiceId: '',
    // Anthropic API (optional AI in the Notes suite — summary, analysis, discussion). Key stays on
    // this device (a secret — kept out of cloud sync); model remembered.
    anthropicKey: '',
    anthropicModel: 'claude-sonnet-5',
    // Translation service (optional — powers the "translate" obscure mode + the side-by-side
    // parallel view). Key is a secret and stays on this device; the rest are preferences.
    translateProvider: 'mymemory', // mymemory | google | libre (see features/translateService.js)
    translateKey: '',
    readwiseKey: '', // Readwise access token for exporting highlights — device-only like the other keys
    translateEndpoint: '',         // LibreTranslate base URL
    translateTarget: 'ja',         // language the text is translated INTO
    // On a typing run's end, show a grade + final statement and play a grade-matched sound.
    typingEndFanfare: true,
    typingCfg: {}, // APP-LEVEL typing practice options (case, punctuation, discipline, pace ghost, sounds…) — per-tab typing.enabled just opens the overlay
    // Physical keyboards this device types on: [{ id, label }]. Device-local by nature (the boards
    // plugged into THIS machine), so deliberately outside GLOBAL_DATA_KEYS and never synced.
    keyboards: [],
    activeKeyboard: '',            // id of the board typing runs are currently stamped with
    // Touch gesture navigation (off by default — it can interfere with text selection/scroll):
    // horizontal swipes over the reading area step lines (long swipes step paragraphs).
    gestureControls: false,
    // Webcam hand-gesture controls: open-palm joystick scrolls the Lines pane at variable speed,
    // a wave toggles play/pause. handCalib = { centerY, topY, bottomY } from the calibration.
    // handGestureSet = per-gesture on/off (null → feature defaults; discrete gestures start off).
    // Front-camera features (attention guards, hand gestures) are desktop-only by default —
    // battery/CPU-heavy, and a hand-held phone rarely faces you squarely. Tick to run them on a
    // small screen too. (Eye gestures opt into the camera by themselves and ignore this.)
    mobileCamera: false,
    handGestures: false,
    handCalib: null,
    handGestureSet: null,
    // Momentary "hold-to-pause": while this gesture is held up, autoplay pauses and resumes when you
    // drop it. '' = off. A gesture kind (openPalm|fist|victory|pointUp|iLoveYou|thumbUp|thumbDown).
    holdPauseGesture: '',
    // Hold-to-scroll: scroll up/down mapped to "holding gesture X for > Y seconds" — the pane
    // scrolls steadily while the hold lasts. [{ dir:'up'|'down', gesture, secs, on }]; null = off.
    // A gesture used here is OWNED by hold-to-scroll (its one-shot mapping is suppressed).
    holdScroll: null,
    // Per-gesture minimum hold time (ms) for the held discrete hand gestures — raise it to filter
    // accidental flicks. { thumbUp|fist|victory|…: ms }; a missing entry uses DEFAULT_HOLD_MS.
    handHoldMs: null,
    // Eye-gesture controls (Biometric Controls → Eye gestures). Deliberate blinks / winks / eye
    // rolls mapped to commands by how long you hold them. Unlike the other camera features this one
    // runs on mobile too — it's explicitly opt-in, so the battery cost is the user's call.
    //   { on, cue (audio timing cue), cueVolume, rows: [{ kind, minMs, maxMs, commandId, on }] }
    eyeGestures: null,
    // Custom trigger→command maps (Biometric Controls). null → the defaults in commandRegistry.js,
    // which reproduce the original hardcoded behavior. Many triggers may point at one command.
    //   gestureMap: { thumbUp|thumbDown|fist|victory|wave: commandId }  (scroll stays the joystick)
    //   voiceCommands: [{ phrase, commandId }]  (add your own words; matched against the transcript)
    //   clapMap: { 1|2|3: commandId }
    gestureMap: null,
    voiceCommands: null,
    clapMap: null,
    mobileFacePos: null, // {x,y} of the draggable floating face on mobile (null = default corner)
    mobileStatsPos: null, // {x,y} of the draggable floating stats popup on mobile
    mobileGoalPos: null, // {x,y} of the draggable floating goal chip
    mobileTimerPos: null, // {x,y} of the draggable floating timer chip
    bioFeedPos: null, // {x,y} of the draggable Biometric Control Feed popup (null = default corner)
    bioFeedHeight: null, // px height of the feed's event list, set by dragging its resize grip (null = default)
    // Chip mode: on phones the face/stats/goal always float as transparent draggable chips.
    // This turns that same floating-chip layout on for desktop too (the dock face/stats move out to
    // float), so the reading area stays clear.
    chipMode: false,
    // Per-chip sizes from the desktop ↘ corner drag: { stats: {w,h}|null, face: k, goal: k }.
    // null / 1 = natural size. The stats chip drops its least important blocks when made small.
    chipSizes: null,
    // Last desktop pane setup ({ showRsvp, showLines, showToc, showStats, showSource, showIndex }),
    // restored on launch so the app opens with the layout you left. null = the boot defaults.
    // Compact screens ignore it (they boot with their own minimal stack).
    paneLayout: null,
    // Auto-minimize the controls dock while playing on compact screens, for more text room.
    autoMinimizeControls: false,
    // Shake-to-toggle full-screen reading on phones (devicemotion; iOS asks permission once).
    shakeFullscreen: false,
    // Offer to add an untracked document to Trackyread when it's opened (a dismissible banner).
    trackyreadNudge: true,
    // Reading helpers (App Settings → Reading helpers; features/readingAids.js), each its own switch.
    recapOnReturn: false,    // after 3+ days away, a "where you were" card before playback starts
    resumeStepBack: false,   // restart a sentence or more earlier, by how long the break was
    previewPass: false,      // at the start of a section, 30 s of how its paragraphs open
    speakCheck: false,       // after reading aloud, the sentences that matched least
    continueLastMode: false, // Trackyread's Up-next tile reopens a book in the way it was last used
    renderAhead: false,      // make read-aloud audio to the end of the next section (Kokoro voice)
    // Recently used reading fonts for the top-bar quick picker: [{ stack, label }]
    recentFonts: [],
    // Custom trigger sequences (Biometric Controls): [{ steps: ['g:fist','v:play'], commandId, on }]
    triggerSeqs: [],
    // Disabled clap mappings (preserved, just inert): { 1: true }
    clapOff: {},
    // Show per-hand (left/right) gesture mapping overrides in Biometric Controls
    gestureHands: false,
    // Pause non-TTS playback when the reading text scrolls off-screen (you can't read what you can't
    // see). Read-aloud / typing are exempt. Default on.
    pauseWhenTextHidden: true,
    // AFK guard: the longest pause (seconds) still credited as active reading. Gaps beyond this stop
    // counting toward active time/WPM, and the reading-mode chip drains to idle after it.
    idleGraceSecs: 60,
    // Pointer movement over the text counts as reading (engine/readingTracker.js noteAttention).
    attnCredit: true,
    attnMinPx: 40,     // how far the pointer must travel to count as one movement
    attnHoldSecs: 30,  // how long one movement vouches for
    attnMaxMins: 10,   // most reading time credited to one still screen
    // Which page of the mobile dock's Steps / Modes / Goal pager is selected. Device-local (it's a
    // phone-layout choice) and persisted so it survives closing the dock, switching tabs, or a
    // relaunch — reopening the dock on a different page than you left it is pure friction.
    // Section progress bar: you are inside several sections at once (part / chapter / subsection),
    // so this picks how many of them the heading bar draws. features/sectionBars.js.
    // Hold a screen wake lock while playback / read-aloud / a narration recording is running. A
    // phone's lock timer only resets on INPUT, and locking suspends the native speech engine — so
    // without this, read-aloud dies mid-sentence on any phone. Device-local.
    keepAwake: true,
    // Hold an audio session during native read-aloud so a locked screen doesn't kill the speech
    // engine. It costs the phone's audio focus, which ducks anything else you're playing — turn
    // it off if you'd rather keep your music and don't need narration to survive a lock.
    bgKeepAlive: true,
    // Audiobook command centre. The narration queue and its run history are DEVICE-local: the work
    // is this machine's CPU (or this machine's API key), and a queue synced to a phone that cannot
    // run Piper would be a list of jobs it can never do. features/audiobookQueue.js.
    abQueue: [],
    abRuns: [],
    sectionBarMode: 'single', // single | parallel | nested | cycle
    sectionBarCycleSecs: 6,   // seconds per level in cycling mode
    mobilePillPage: 0,
    // Which controls the COLLAPSED dock shows: sparse { id: bool }, folded over the catalog in
    // features/dockMini.js. Device-local — the minimized bar is a per-screen ergonomics choice.
    dockMiniItems: {},
    // Blur the whole app once the guard above trips. Scroll reading has no playback to pause, so
    // walking away leaves text on screen and time quietly uncredited; the veil makes that visible
    // and forces a deliberate resume. Off by default.
    blurWhenIdle: false,
    // Webcam attention (opt-in, experimental): pause non-TTS reading when the camera can't see you
    // facing the screen with eyes open. Processed entirely on-device; nothing leaves the machine.
    webcamAttention: false,
    speakFace: false, // face camera scores presenting (eye contact, steadiness, expressiveness, articulation) while reading aloud
    // Webcam doze detection (opt-in): stop read-aloud if your eyes stay shut / you're gone a while.
    webcamDoze: false,
    // Away alarm (opt-in): sound an alert if you look away from the screen for this many seconds.
    webcamAwayAlarm: false,
    webcamAwayAlarmSec: 15,
    // Escalating alarm (opt-in): the away alarm starts quiet and swells the longer you stay away.
    webcamEscalatingAlarm: false,
    // Posture nudge (opt-in): a gentle reminder when your face fills too much of the frame (too close).
    webcamDistanceNudge: false,
    // Look-away analytics (opt-in): log focus % / distractions per reading session into the history.
    webcamFocusStats: false,
    // Show a small live camera preview (with a status ring) while a webcam guard is on. Default on
    // so you can confirm framing and that the camera is active.
    webcamPreview: true,
    // Calibrated eye-blink threshold from the calibration step ({ open, closed, threshold }).
    webcamCalib: {},
    // Camera self-view looks (DISPLAY ONLY — detection sees the raw frames):
    //   camEyeFx: the eye rotoscope — graphics drawn over your detected eyes (glow orbs, rings,
    //     stars, lasers, emoji), optionally glowing with your live WPM. See features/eyeFx.js.
    //   camFilter: a display filter over the self-view video. See features/displayFilters.js.
    camEyeFx: null,
    camFilter: null,
    // Mobile-only quarter-turn (0 | 90 | 180 | 270) applied to JUST the reader box (Fast Reader /
    // Lines), leaving the menus, tabs and controls upright. Not a full device landscape mode.
    readerRotation: 0,
    // Lock the app to portrait on phones: when physically turned to landscape, the whole app
    // counter-rotates back to portrait instead of reflowing (the browser can't truly lock orientation
    // cross-platform). On by default; toggle off to allow the phone's landscape auto-rotate.
    lockPortrait: true,
    // When on, mouse-wheel / trackpad scrolling over the reader advances/rewinds the reading
    // position instead of scrolling the pane.
    scrollAdvances: false,
    // How brittle scroll-to-read's break-out is: the word budget a scroll may credit inside 3s
    // before it decides you were flinging, not reading, and switches scroll mode off. Lower = more
    // brittle; 0 = never auto-exit. Default 600 (≈ several screenfuls).
    scrollBreakWords: 600,
    // A "scroll tick" = this many lines (biometric scroll commands + optional scroll-mode nav ticks).
    scrollTickLines: 2,
    // When on, the nav buttons / biometric nav commands scroll by uniform ticks in scroll mode
    // (like the keyboard's plain scrolling) instead of the semantic per-kind jump.
    scrollNavTicks: false,
    // Focus mode: fullscreen + fade chrome + (Chromium) black out other monitors. focusDim is how
    // dark the other-monitor cover windows are (1 = pure black, lower = dark grey).
    focusMode: false,
    focusDim: 0.92,
    // Focus panels: show a customizable, reorderable set of reading widgets on the other-monitor
    // cover windows (instead of plain blackout). Master opt-in + an ordered [{id, on}] list ([] =
    // catalog defaults). Device-local (monitor layout is per-device) — see features/focusWidgets.js.
    focusShowWidgets: false,
    focusPanels: [],
  };
}
