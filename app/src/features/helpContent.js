// In-app help content as plain data, so it drives the Help dialog, the PDF export and the narrated
// slideshow from one source. Each section: { id, title, body[], intro?, groups?, say }. `say` is a
// short spoken script for the slideshow narration — keep it a sentence or two, plain and paced.
// Keep this CURRENT: when a feature ships, add or update its section here.
// Languages: titles, intros, body paragraphs, key-group names and key descriptions go through t()
// (one key per paragraph; the emoji stays outside). The `say` scripts stay ENGLISH on purpose: the
// narrated slideshow reads them aloud with English-only text-to-speech voices. Key combos stay as typed.

import { t } from '../i18n.js';

export const HELP_SECTIONS = [
  {
    id: 'start', title: `🚀 ${t('Getting started')}`,
    say: 'Welcome to Tachyread. Open a book from the File menu, or drop a file onto the window. The Fast Reader flashes one word at a time; the Lines pane shows the text in context. Everything you read is tracked and restored next time.',
    body: [
      t('Open a book with File → Open Document (.pdf, .epub, .docx, .txt, .md), paste text from the clipboard (Ctrl+B), or capture it from anything on screen with Grab Text (OCR). You can also drop files onto the window.'),
      t('The Fast Reader pane flashes one word at a time at your WPM (Space plays/pauses); the Lines pane shows the text in context. Toggle panes from the Panels menu (Fast Reader, Lines, ToC, Stats, Index, Avatars) — on desktop, whatever pane/chips/stats layout you leave is restored on the next launch.'),
      t('Everything you read is tracked per book: position, coverage, pace. Close the app and your session restores.'),
      t('File → Browse Online Catalogs (OPDS): browse and search Project Gutenberg (built in) or add your own Calibre-web / Komga catalogue. 📖 Open reads a book straight into a tab where the server allows it; otherwise ⬇ Download it and drop the file in.'),
      t('Share to Tachyread: with the app installed on your phone, use any app’s Share menu → Tachyread. Shared text opens as a document; a shared link opens Grab from Web URL with it filled in. If Tachyread is already open, the share goes to that window.'),
      t('Bulk-adding a whole shelf? File → Bulk Add from Folder scans a folder, filters by format, and opens every file you haven’t added yet.'),
    ],
  },
  {
    id: 'reading', title: `📖 ${t('Ways to read')}`,
    say: 'There are many ways to read. Press Space for auto-play. Use the arrow keys to step through by hand. Turn on Scroll-to-read to just scroll the page. Or let read-aloud voice the text. The mode chip shows how the app thinks you are reading.',
    body: [
      t('Auto-play (RSVP): press Space. The word pane paces you at the WPM slider; the adaptive pacer (ADAPT) can adjust it from comprehension checks.'),
      t('Fast Reader timing (Tab Settings → Playback): flash up to 2–3 words at a time (a phrase never runs past punctuation or a line end, and lasts as long as its words would), ease in from 70% speed over the first 20 words after Play, hold the word you resume on a beat longer, and split very long words into two hyphenated halves so they stay big.'),
      t('Manually: arrow keys step words (←→) and lines (↑↓); Ctrl+↑↓ hops paragraphs; PgUp/PgDn turn one screen.'),
      t('Scroll-to-read: turn on SCROLL in the controls bar, then just scroll the Lines pane like any page — whatever passes the top edge counts as read, and your WPM is measured from your real pace. A brittleness setting controls how easily a fast flick breaks out of scroll mode. The read point can be a fixed percentage OR tied to a placed crosshair (🎯) — drag the crosshair to move where text counts as read.'),
      t('PgDn and PgUp turn exactly one screen, in Scroll-to-read and out of it. After PgDn the first word at the top is the first word the last screen did not fully show; after PgUp the screen ends on the word just before the one that was at the top. Nothing repeats and nothing is skipped. Outside Scroll-to-read your place moves to the first word of the new screen, and the screen then stays still until you have read down to its middle.'),
      t('The Lines scrollbar has a tick for each screenful at this text size (each 2, 5, 10… in a long book), like the ticks on the section progress bar.'),
      t('While you read aloud, the card counts FILLER words (um, uh, er, “you know”, “like”…) that aren’t in the text, with a per-minute rate; each session’s count and per-minute trend go into the speech log (Data → Speech log).'),
      t('Read-aloud (TTS): the voice reads and drives the position. Follow my voice (Practice menu, or R) advances when YOU read aloud (speech recognition). Typing mode advances by typing the text.'),
      t('The mode chip in the progress row shows how the app currently thinks you are reading (auto, line-by-line, scrolling, peeking…). ANY activity in the tab — clicks, keys, scrolling — holds off "idle", not just advancing a word.'),
      t('Chips (floating face/stats/goal) are resizable on desktop: drag the ◢ bottom corner (double-click it to reset). The timer chip is merged into the stats chip (finish-at-pace + auto-stop countdown blocks); shrink the stats chip and the least important stats bow out first — the live WPM survives longest.'),
    ],
  },
  {
    id: 'display', title: `🎨 ${t('Reader display & focus')}`,
    say: 'Tune how the text looks and where your eye lands. The optimal-recognition-point letter can glow or pulse. Bionic text bolds word-starts. Freshly arrived words can flash a highlight. Custom cursors and fading trails work in the reader areas, and full-screen mode fills the screen with just the reading.',
    body: [
      t('Tab Settings holds sizes, alignment, line spacing, bionic text, reveal/hide modes and the ORP (optimal recognition point) highlight — 19 combinable looks for the pivot letter in the Lines pane (glow, pulse, flash, ring, invert, outline, shadow, tilt, bob…), with a tunable "Larger" size (+5…80%) and even its own font, all shown in a live preview.'),
      t('Auto font size (Tab Settings): let the Lines pane WIDTH drive the font — the size adjusts so roughly your target number of characters fits per line, following window resizes and rotation. A− / A+ then nudge the target instead of the pixel size.'),
      t('Reading aids (Tab Settings → Reading aids): a reading RULER bands the current line and dims the rest, PARAGRAPH FOCUS keeps only the current paragraph bright, and the BeeLine-style LINE GRADIENT fades text into blue across one line and back out across the next (then red) so your eye follows the colour from each line end to the next line start — strength adjustable.'),
      t('Completed words in the current line can take their own look (dim, faint, strikethrough, tint…) — Tab Settings → "Completed words in current line". Especially useful with paragraph-sized lines, where it shows exactly how far into the block you are.'),
      t('Highlights: select text in the Lines pane, right-click it → 🖍 Highlight. It stays marked in the text and appears as a quote in Notes (N), where you can add your own note to it. Trackyread → Notes exports every note and highlight as Markdown, or sends them to Readwise with your own access token (Application Settings → Readwise; stays on this device).'),
      t('Jumping to a word (J / ⌖, Find, Go-to) centers that EXACT word in the Lines pane — even inside a paragraph-sized wall-of-text block, not just its line.'),
      t('Wall-of-text mode can replace newlines with a chosen sequence of characters or emoji, so paragraphs flow the way you like.'),
      t('New words entering the Lines pane can get a distinct style for a few seconds, so your eye catches what just arrived.'),
      t('Reading cursor & trail (Extras menu): pick a custom cursor that shows only in the reader areas, from a rich set of premades or your own. It can leave a fading trail — or a seismograph trail that draws as the lines scroll under a still cursor.'),
      t('Crosshairs (Extras menu): design a STABLE of overlay markers for the Lines area — combine shape, image and emoji layers with transparency, behind-the-glass distortion (blur, invert, hue, heat-haze warp) and ANIMATION (breathe, pulse, spin, rock, orbiting/scanning/oscillating dots, trippy fractals) — then place any of them on a tab and drag them where your eye should anchor. Animation periods are fixed seconds or paced to the current display line at your auto WPM (even with auto off). Designs are shared; placement and size are per tab.'),
      t('AVATAR (Panels → Avatars, or the 6 key): an animated reader face that shows how the reading is going. Its eyes follow your place along the line, it looks content at an ordinary pace and brightens the faster you read, its mouth moves while the app reads aloud, it gets visibly drowsy as idle approaches and sleeps (zzz) once you go idle. When a camera gesture, a clap or a voice command lands, its emoji pops up beside the face. Choose the face under Settings (search for “avatar”). On the typing screen the avatar\'s EYE COLOUR grades your live net WPM against consensus standards — gray beginner → green → cyan → blue → purple → gold → fire at 110+.'),
      t('Side by side (Reader → Side-by-Side Companion): read a second open document beside this one — a translation, the original, a study guide. With Follow on it stays at the same relative position as your reading; turn Follow off to page through it yourself. Desktop only.'),
      t('Teleprompter (Extras menu): the full-screen Lines pane as a prompter — big centred text on black, the current line brightest, and a mirrored version for beam-splitter prompter glass. Turn on Follow My Voice (Practice menu, or R) so it follows your voice, and 📹 Video on its card to keep a take. Esc exits.'),
      t('Full-screen reading fills the screen with just the Lines pane (desktop ⛶ or menu) or the Source pane (⛶🗐), hiding all chrome. On phones the reading area fills edge to edge. Esc or the small ⛶ overlay exits.'),
      t('Source page looks: the 🎛 button on the Source pane toolbar opens display-flavour filters for the original page — old paper (sepia), noir, faded print, night, blueprint, thermal… or a custom slider mix. Pure paint; the text and OCR underneath are untouched. Per tab.'),
      t('Highlight algorithms (Tab Settings → Lines): research-backed word emphasis — fade function words (skilled readers barely fixate them), flag long words (fixation time grows with length), emphasize rare words (frequency is the strongest fixation predictor), or mark sentence starts (comprehension anchors). Style them bold, tinted, underlined or glowing; per tab, and they compose with the Bionic font and ORP marks.'),
      t('Blue-light blocker (BLB) warms the whole app for bedtime reading — its own control in the bottom bar, the Reader menu, or the B key (App Settings has the strength). It’s independent of Focus mode, which fullscreens and (on Chrome/Edge) blacks out your other monitors.'),
    ],
  },
  {
    id: 'wpm', title: `⏱ ${t('WPM & progress tracking')}`,
    say: 'Reading-now is your live pace; session efficiency is new words per active minute, so skims and idle time lower it honestly. Jumps never count as reading; deliberate forward moves credit the text you passed. Coverage is how much of the book you have truly read.',
    body: [
      t('"Reading now" is your live pace over the recent window; "session efficiency" is new words actually read per active minute — re-reading, skims and idle time lower it honestly.'),
      t('Jumps (ToC, Find, Go-to) are never counted as reading. Deliberate forward moves (line/paragraph/page-down/scroll) credit the text you passed.'),
      t('Coverage (📖 %) is how much of the countable book you have actually read — front/back matter can be excluded via skip ranges.'),
      t('Find (Ctrl+F) can search ALL documents: switch its scope to “All documents” to search the text of every book saved on this device, see the matches per book with context, and click one to open that book with the search already showing its matches.'),
      t('Library menu: Statistics, Progress Detail, Regression Report, Reading Focus Check, and Reading History keep the long-term numbers. Status-bar updates carry a timestamp and fade after a while.'),
    ],
  },
  {
    id: 'biometrics', title: `🖐 ${t('Biometric controls')}`,
    say: 'Read hands-free. An open palm is a scroll joystick, and eighteen hand poses — thumbs, fist, victory, three or four fingers, shaka, horns, pointing in any direction — can map to any action or an exact reading speed. Hold a gesture to pause, or hold one past a threshold to scroll until you let go. Blinks, winks, eye-rolls, parked gazes and a whole catalog of face poses work too. A profile check flags any conflicting setup. Everything runs on your device; frames never leave it.',
    body: [
      t('Hand gestures (Biometric Controls): an open palm is a scroll joystick — hold it above/below your calibrated rest height to scroll the Lines pane, farther = faster. Any gesture can be mapped to a command, to ± scroll ticks, or to a specific WPM value; a minimum hold time filters accidental triggers.'),
      t('18 hand poses: thumbs up/down, fist, victory, point up/down/left/right, rock (ILY), horns, call-me (shaka), three or four fingers, pinch/OK, wave, and one-shot left/right swipes. Each is individually enabled so unused ones can\'t false-fire.'),
      t('Hold-to-pause: pick a gesture that pauses auto-play only while you hold it up, resuming the moment you drop it.'),
      t('Hold-to-scroll: map scroll up and scroll down each to "holding gesture X for more than Y seconds" — once the hold crosses the threshold the Lines pane scrolls steadily until you let go. A gesture used here is owned by hold-to-scroll (its one-shot mapping is suppressed, and the profile check says so).'),
      t('Eye, gaze & face gestures: map blinks, winks (left and right differ), eye-rolls, parked gazes (hold your eyes far left/right/up) and held face poses — tongue out, puffed cheeks, pucker, mouth left/right, jaw left/right/forward, nose scrunch, mouth-O, wide eyes, squint, raised brows, open mouth, frowns and a held smile — to actions, within duration ranges that filter natural movement. An optional audio cue helps you hit the sweet spot; illegal overlapping mappings are refused. Works on mobile once the camera is enabled in settings.'),
      t('🩺 Profile check: the Biometric Controls page continuously flags conflicts and overlaps across the whole setup — a gesture serving two masters, colliding voice phrases, a sequence that shadows another, confusable poses armed together — as errors, warnings and notes.'),
      t('Voice commands ("play", "pause", "next", "back") and clap detection can each fire commands too.'),
      t('One BIOMETRIC button in the controls bar unifies it all: its popup toggles voice/clap commands, camera watching (attention & doze) and hand gestures, and links to the full Biometric Controls page and the live feed. While any source is active, a single status-bar badge (📷 🖐 🎤) shows what’s running and opens the feed.'),
      t('Profiles: save a whole biometric setup as a named profile and switch between them; after updating a profile an Undo is available for two minutes.'),
      t('Webcam guards (all optional, all on-device): pause when you look away, stop read-aloud when you doze, away alarms, posture nudges, and focus analytics. Frames never leave your device.'),
      t('🎥 Camera feed looks (display only): the 👁 eye ROTOSCOPE pins customizable graphics over your detected eyes on the self-view — glow orbs, rings, stars, lasers or a custom emoji, with size/colour/opacity controls and an optional glow that burns brighter the faster you read (like the avatars). Plus display filters for the whole feed (noir, thermal, neon, sepia… or your own mix). Detection always sees the raw frames.'),
    ],
  },
  {
    id: 'typing', title: `⌨ ${t('Typing practice')}`,
    say: 'Typing practice types your book forward from where you are, with the best ideas from the classic trainers built in: a pace ghost to race, stop-on-error and no-backspace discipline modes, blind mode, a consistency score, personal bests, daily streaks, a one-click drill of the words you missed, and a per-key error heatmap.',
    body: [
      t('Typing menu → Typing Practice types your book forward from the reading position; finish a run and Continue to count it as read, or Discard to return.'),
      t('A run starts on your first keystroke (or ▶ Start for a Ready·Set·Go — typing mid-countdown skips the rest of it). On the results screen, just typing stages the next run too. It ends at the limit, on End run, or after 5s idle.'),
      t('Per-character feedback stays on completed words: green = correct, red = wrong, underlined = never typed, dim red = extra characters.'),
      t('File → Export as Bionic EPUB saves the open document as an EPUB with the first half of every word bolded (the same split as Bionic text here), chaptered by its table of contents — send it to a Kindle or Kobo to keep the bionic look on e-ink.'),
      t('Display-only variants of the transforms: with lowercase on, optionally show the capitals AS WRITTEN (typing lowercase still counts); with no-special on, optionally show the stripped characters as dim auto-skipped 👻 ghosts; and the passage can show the book\'s own line breaks (¶⏎) instead of a flowing wall — in every case the required typing is identical.'),
      t('👻 Pace ghost: a marker moves through the passage at a steady speed — your last run, your personal best, or a custom WPM — so every run is a quiet race (Monkeytype\'s pace caret, TypeRacer\'s ghost).'),
      t('Quitting a typing run is always safe: Esc mid-run ARMS first (press it again within 2.5s to actually end), and Esc on the results screen means Continue (count as read): it moves you to the typed frontier. Discard still counts every typed word as read — only the reading position stays put. In drills, Esc just exits.'),
      t('Discipline modes: 🛑 stop-on-error refuses wrong keys (they still cost an error) and only commits complete words; 🚫⌫ confidence mode disables backspace entirely; 🙈 blind mode hides the per-character verdicts while you type — the numbers tell the tale at the end.'),
      t('👁 Read-ahead shows only the next 3, 2, 1 or 0 words past the one you are typing (the rest stay hidden), and 🧠 Memory makes the current word vanish the moment you start it — glance, then type it from memory. A ⇪ Caps Lock warning appears while Caps Lock is on.'),
      t('💥 Setback mode: mistakes ERASE progress — a mistyped word knocks you back 1, 3 or 5 committed words and you retype your way forward (a penalised word never ends the run, and your keystroke stats still stand). The harshest accuracy discipline in the drill.'),
      t('📋 Error log: a separate area listing every error entry as it happens — the target word vs what you actually typed, wrong and missed characters marked, corrected words included. Live during the run (in blind mode it waits for the end) and kept on the results screen.'),
      t('The results screen shows an examinable chart of raw, effective and burst WPM plus accuracy AND a consistency % (keystroke-rhythm steadiness), 🏆 personal-best banners (all-time and per mode), and your 🔥 daily typing streak.'),
      t('🎯 Drill the misses: one click on the results screen builds a review drill from that run\'s mistyped and unusually slow words — practice your book\'s own hard words, not a generic list.'),
      t('⌨ Keyboard shows an on-screen keyboard lighting the next key; 🔀 Layout lets you practise Colemak or Dvorak on your QWERTY keyboard (each physical key types that layout’s letter). 🎓 Course (mode list) is keybr-style: it starts with 6 letters, builds words from your own book using only those letters, and unlocks the next letter once every unlocked one reaches your target speed (25–60 wpm) at 95% accuracy.'),
      t('Typing Progress adds a keyboard-shaped per-key heatmap — switch it between ERRORS and SPEED (how fast you reach each key, plus left vs right hand) — and per-finger error rates mined from your runs, alongside streaks, weekly summaries and per-run consistency. 🩹 Weak spots (mode list) drills what your whole history says you need: your most-missed words, plus words from your book and letter pairs on your weakest keys. Missed words go on a spaced-repetition schedule: they come back in weak-spot drills when due, and typing one cleanly pushes it further out.'),
      t('Drills (Mavis-style rows, bigram and trigram patterns, common words, numbers, gibberish…) live in the mode dropdown; Typing Plans chains sets into workouts, and a step can carry PASS MARKS (minimum WPM / accuracy) — a set below them has to be redone. Flow Writer and Dictation are separate output games.'),
      t('🔗 Challenge links: after a drill run, copy a link to that exact drill — whoever opens it types the same words with a 👻 ghost at your speed. Book passages never travel in a link. Typing Progress → ⬇ Export CSV saves every run as a spreadsheet.'),
    ],
  },
  {
    id: 'train', title: `🏋 ${t('Training drills')}`,
    say: 'Warm up and train your eyes. Eye Warmup is a short guided routine before reading. Span Drill widens how many words you take in per glance. Vocabulary builds a spaced-repetition deck, and comfort microbreaks protect your eyes on long sessions.',
    body: [
      t('Eye Warmup: an 8-drill guided routine (pursuit, saccades, peripheral, focus, rest) — a ~3 minute warmup before reading, with optional eye-tracking.'),
      t('Span Drill: flashes a run of words for one glance and widens it as you keep up — trains words-per-fixation.'),
      t('Vocabulary: collects words you look up into a spaced-repetition deck. Right-click any word in the Lines pane → 📖 Define for its definitions (English, from the free Dictionary API) and a Wikipedia summary in the document language, then ＋ Add to Vocabulary keeps the word, its sentence and a short definition on a card. Only the looked-up word is sent. Vocabulary → 📚 Offline dictionaries imports StarDict dictionaries (.ifo + .idx + .dict / .dict.dz) — Define then answers from them first, in any language, with no network.'),
      t('Pronunciation Check (Practice menu): read the sentence at your place aloud and each word is scored by how closely your SOUNDS matched how it should sound — hover a word for the expected vs heard sounds (IPA). A phoneme recogniser runs on this device; the model (~320 MB) downloads once.'),
      t('Take a Break Now and the comfort monitor (20-20-20 microbreaks) protect your eyes on long sessions.'),
    ],
  },
  {
    id: 'grab', title: `📷 ${t('Grab Text (OCR) & the SimpleClicker arm')}`,
    say: 'Grab Text captures pages from a shared screen, a document camera, or images, and reads them with OCR. Watch mode grabs each new page as you turn it. With the SimpleClicker arm it even turns the pages for you and stops at the end.',
    body: [
      t('File → Grab Text captures pages from a shared screen/window, a document camera, or uploaded images, then OCRs them (language comes from Settings → General → Document language).'),
      t('Auto (timed) grabs on an interval; Watch (continuous) grabs each new page the moment it settles — just page through your reader.'),
      t('Hands-free: run SimpleClicker (the companion app) with "Remote arm (HTTP)" enabled, drop its marker on your reader\'s next-page button, and tick 🦾 SimpleClicker arm in the wizard — each grab turns the page for you and capture stops by itself at the end of the document.'),
    ],
  },
  {
    id: 'audio', title: `🔊 ${t('Audio')}`,
    say: 'Tachyread can record and play per-line narration, run a standalone text-to-speech reader, and play ambient sound under your reading. Read-aloud keeps playing with the screen off, driven by your lock-screen media controls.',
    body: [
      t('Listen menu: the Audiobook Manager records/plays per-line narration; the Text-to-Speech Reader is a standalone TTS popup; Ambient Sound plays a low soundscape under your reading.'),
      t('Own the audiobook? Listen → Sync My Audiobook to This Book: pick its audio files (MP3 / M4B / M4A…) and a speech model (Whisper, ~40–80 MB, downloaded once) listens to them on this device and lines every word up with the text. Then read-aloud (A, with the offline voice) plays YOUR audiobook and the reading position follows it; moving the position seeks the audio. Syncing takes roughly the length of the audio on a typical laptop; nothing is uploaded.'),
      t('Kokoro voices (Audiobook Command Centre → Voice → “Offline (Kokoro)”): a higher-quality on-device voice for narration. The model (~90 MB) downloads once from Hugging Face and the browser keeps it; everything is generated on this device. With the offline voice on, Audio Settings → “Fill gaps with Kokoro” narrates passages you haven’t pre-generated as you reach them and saves them (on a slow device you may hear a short pause between passages the first time).'),
      t('Audio Settings holds the TTS voice & rate (the default voice follows your document language), the speak-along follow mode, and the auto-stop timer.'),
      t('Narration tags: in your own text files, [pause] (¾ s), [pause:2] (seconds) and [break] (1.5 s) add silence to the generated audiobook, and [voice:Amy] … [/voice] reads a passage in another voice (matched by voice name — Piper or ElevenLabs). The tags stay visible in the reader.'),
      t('Audiobook export → “One .m4b audiobook with chapters” saves the whole book as a single M4B (AAC, encoded on this device) with a chapter at every track and the book’s Trackyread cover when it has one — the format audiobook apps and Apple Books expect.'),
      t('Audiobook export can also write a SUBTITLE file (.srt or .vtt) beside each track — one cue per narrated passage, timed to the audio — for video captions, read-along players or other tools.'),
      t('Listen with the screen off: read-aloud keeps playing when you lock the phone or switch apps, and your lock-screen / notification media controls (play·pause·next·previous) drive it — next/previous jump paragraphs.'),
    ],
  },
  {
    id: 'fonts', title: `🗛 ${t('Fonts & themes')}`,
    say: 'Pick one reading font per tab from bundled, system, installed, or Google fonts. A star marks fonts with a legibility pedigree. Themes restyle everything per tab.',
    body: [
      t('Settings → Fonts picks ONE reading font for the tab — it applies to the Fast Reader word, the Lines pane and typing. Search (name, cat:serif, src:bundled), favorite fonts with ♥, and sort by readability (★ marks fonts with a legibility pedigree: Lexend, Atkinson Hyperlegible, Sitka, Verdana, Garamond…).'),
      t('Sources: bundled libre fonts (offline), system fonts, your installed fonts (Chromium, permission-gated), and the Google Fonts library when enabled in Application Settings.'),
      t('Themes (top-right dropdown) restyle everything per tab; Tab Settings holds sizes, alignment, bionic text, reveal modes and highlights. You can apply your Default Tab Settings to every open tab at once.'),
    ],
  },
  {
    id: 'trackyread', title: `📚 ${t('Trackyread (reading tracker)')}`,
    say: 'Trackyread is your library and reading tracker. See what you are reading, what is on deck, and what you have finished. It flags books you are drifting away from and finished books you may be forgetting. Books can have several cover images with one master, and lists can switch between a table and a cover-tile grid.',
    body: [
      t('Library menu → Trackyread: your whole library with statuses (reading, on deck, to read, finished, abandoned), covers, series, groups, timeline and analytics.'),
      t('The Dashboard flags two kinds of forgetting: 🌫️ Drifting — unfinished reads you haven’t opened in a while (resume before you lose the thread) — and 🧠 Fading — finished books a forgetting-curve says you may be losing (worth a refresh).'),
      t('Queue (on deck): shows total words, ≈sentences and ≈lines plus per-book time and projected finish dates. Quickly enqueue recently-read and currently-open files, or Queue-all at once.'),
      t('Covers: a book can carry several cover images — upload, add by URL, fetch from Open Library, generate a stylised one with Auto, or have Claude design one (✨ AI cover). Pick the master shown on tiles; batch-cover the coverless books in view. AI covers use Claude’s text design plus local SVG — no image service.'),
      t('List view: toggle the library between a table and a cover-tile grid (▤/▦). Trackyread can also fix miscategorised content and spot what seems to be in the process of being forgotten.'),
      t('Tab tiles: right-click the tab bar → Tab tiles to show open documents as a scrollable row of cover tiles.'),
      t('＋ Add by ISBN (Library): type an ISBN — or 📷 scan the back cover with any camera (the browser’s own barcode reader where it has one, a small built-in one otherwise) — and Open Library fills in the title, author, pages, year and cover; the new-book editor opens pre-filled so you check it before adding. Only the ISBN is sent.'),
      t('Coming from Goodreads or StoryGraph? Trackyread → Import / Export → pick the CSV export. Every row is shown first (new book / fill blanks / already there) and only ticked rows are imported; a book you already have only gets its EMPTY fields filled — your ratings, dates and notes are never overwritten. StoryGraph re-reads arrive as re-read history. 📷 Shelf photo does the same from a picture of your bookshelf: Claude (your own API key) reads the spines and every title is listed for review before anything is added.'),
      t('Saved views: in the Library, ☆ Save view stores the current filters and sort under a name; 📌 pinned views sit on the Dashboard with a live count — click one to jump straight into it.'),
      t('Re-reads: ↻ Log re-read keeps the earlier finish in the book’s history, and goals, the timeline, the finish heatmap, pace-by-year and Year in Books count each finish in the year it happened.'),
      t('Reading History → Calendar: click any day (or a date in Recent days) to see which books you read that day, with words, active time and pace.'),
    ],
  },
  {
    id: 'data', title: `☁ ${t('Sync, backup & privacy')}`,
    say: 'Back up and sync your reading progress and tab settings through a local folder or your own Google Drive. Application and biometric settings are specific to each device and stay put. Incognito reading pauses all tracking. Everything runs in your browser — no accounts, no servers of ours, no telemetry.',
    body: [
      t('Data Management (Settings menu) backs up and syncs reading progress and tab settings (Default Tab Settings + per-file display) via a local folder or your own Google Drive. Book Groups link editions of the same book so progress carries across formats.'),
      t('Application settings and biometric settings are DEVICE-SPECIFIC — they’re tuned to each device’s screen, camera and habits, so they don’t sync. Each device shows its own name + ID on the Application Settings and Biometric Controls pages. Your API keys also stay on the device and are never synced.'),
      t('Every settings page (Tab, Application, Biometric, Audio, Comfort, Typing) has a Profiles bar with BUILT-IN presets optimized for desktop, phone and tablet — load one to apply sensible defaults for that device class (only the settings it covers change; built-ins can’t be edited, but Save as… copies one into your own profile).'),
      t('Incognito Reading (Reader menu) pauses ALL tracking and persistence; exiting rewinds positions as if the session never happened.'),
      t('Everything runs in your browser: no accounts, no servers of ours, no telemetry. OCR models, fonts and TTS voices download from CDNs only when their features are used.'),
    ],
  },
  {
    id: 'languages', title: `🌍 ${t('Languages')}`,
    say: 'Twenty-one document languages drive OCR, dictation, read-along recognition and text-to-speech voice matching. The reading pipeline itself handles any script.',
    body: [
      t('Application Settings → Document language (21 languages incl. Croatian) drives OCR, dictation & read-along speech recognition, and TTS voice matching. The reading pipeline itself handles any script.'),
    ],
  },
  {
    id: 'keys', title: `⌨ ${t('Keyboard shortcuts')}`,
    say: 'The whole app is keyboard-operable. Space plays and pauses, arrows step through the text, number keys toggle panes, and letter keys toggle modes. Control combos and F1 work anywhere.',
    intro: t('The whole app is keyboard-operable (only chip-dragging needs the mouse). The reading keys (single letters, digits, arrows, +/−) work while you\'re reading — with no dialog tab focused and the focus not on a button or field. Ctrl-combos, Esc and F1 work anywhere.'),
    groups: [
      { name: t('Reading & playback'), keys: [
        ['Space', t('Play / pause')], ['← →', t('Previous / next word')], ['↑ ↓', t('Previous / next line')],
        ['Ctrl+↑ ↓', t('Previous / next paragraph')], ['PgUp PgDn', t('Page up / down')], ['Home', t('Restart from the top')],
        ['− +', t('Reading speed −/+ 25 WPM')], ['j', t('Jump to the current word')], ['u', t('Jump to the latest unread word')],
      ] },
      { name: t('Toggle panes'), keys: [
        ['1', t('Fast Reader')], ['2', t('Lines')], ['3', t('Table of Contents')], ['4', t('Stats')], ['5', t('Index')], ['6', t('Avatars')],
      ] },
      { name: t('Toggle modes'), keys: [
        ['a', t('Read-aloud (TTS)')], ['s', t('Scroll-to-read')], ['v', t('Voice commands')], ['f', t('Focus mode')], ['b', t('Blue-light reduction')], ['i', t('Incognito reading')],
      ] },
      { name: t('Tabs & dialogs'), keys: [
        ['Ctrl+PgUp PgDn', t('Previous / next tab')], ['Esc', t('Close footnote, else the focused dialog tab')],
        ['Ctrl+F', t('Find')], ['Ctrl+G', t('Go to line')], ['Ctrl+T', t('Statistics')], ['Ctrl+H', t('Reading history')],
        ['Ctrl+I', t('Proper names')], ['Ctrl+,', t('Tab settings')], ['F1', t('This help')],
      ] },
      { name: t('Files'), keys: [
        ['Ctrl+O', t('Open TXT')], ['Ctrl+D', t('Open document (PDF/EPUB/DOCX/…)')],
        ['Ctrl+B', t('Open from clipboard')], ['Ctrl+Shift+G', t('Grab text (OCR)')],
      ] },
    ],
  },
];

// Flatten a section into searchable / spoken text so "wpm", "incognito", etc. still match.
export function sectionText(s) {
  const base = `${s.title} ${(s.body || []).join(' ')} ${s.intro || ''}`;
  const keys = (s.groups || []).map((g) => `${g.name} ${g.keys.map((k) => k.join(' ')).join(' ')}`).join(' ');
  return `${base} ${keys}`.toLowerCase();
}

// The narration line for a section's slide — its `say`, or a trimmed fallback from its body.
export function sectionNarration(s) {
  if (s.say) return s.say;
  const first = (s.body || [])[0] || s.intro || s.title;
  return String(first).replace(/\s+/g, ' ').trim();
}
