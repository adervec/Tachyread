# To do

Backlog from the 2026-11 GitHub sweep (sharing/lending items excluded by choice). Built in chunks;
delete an item when it ships.

## Chunk 8 — Audio & speaking
- Word-exact highlighting for Kokoro narration (kokoro-js doesn't expose per-word timings yet).

## Pocket listening — follow-ups
- iPhone: Safari can't play Ogg Opus — clips would need a CAF or WebM container (clipCodec keeps WAV there for now).
- Faster WASM Kokoro on phones without WebGPU needs cross-origin isolation (COOP/COEP via the service worker), which would break the Google sign-in popup — revisit only with a Drive-free sync path.

## Tabs
- An option to close all the tabs in this queue (tab rows are per queue).

## Memory with many tabs open (2027-01 sweep)
Measured with made-up books in a production build. Built in this order.

### Free a book when its tab closes
- Closing a tab frees nothing today: older screens keep the whole book until the page is reloaded
  (six 150,000-word books: 60 MB with all open, 60 MB after closing five). Empty the closed book
  itself a moment after it leaves the strip (its text, word and line lists and page bytes), keeping
  its name and checksum, which late audio saves still need.
- First make the jobs that outlive a tab keep their own hold on the text: the Audiobook centre
  (its queue and the book open in its editor) and "Sync my audiobook".
- Close the book's PDF in the Source panel too.

### Load a tab only when it is opened, on a desktop too
- 40 restored books: 523 MB and 8.6 s when every tab is loaded at launch, 88 MB and 0.4 s as
  unloaded tabs (phones already start this way).
- Unloaded tabs have faults to fix first: they show 0% read, so "Close untouched" would close
  half-read books; "Apply defaults to all tabs" skips them; a book whose saved copy is missing
  shows "Opening…" for ever.
- Then: closing the active tab should not load the next one; Trackyread, the Audiobook centre and
  Book groups should count an unloaded tab as open; the "small screens" option goes.
