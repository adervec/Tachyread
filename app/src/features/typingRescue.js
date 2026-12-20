// A typing run that ends as the page goes away (a reload, a closed tab, a phone dropping the page)
// can lose its database write. So each run is parked in localStorage first, which is written at
// once, and un-parked when the database has it. Whatever is still parked at the next start is
// finished then: the run is saved and its typed words are credited as read.
import { allTypingRuns, saveTypingRun, loadReadState, loadFile } from '../state/storage.js';
import { createReadingTracker } from '../engine/readingTracker.js';
import { saveTracker } from './narrationRead.js';
import { missingRuns } from './typingSession.js';

const PRE = 'tachyread-typing-pending-';

// One finished run, told to the hub's session ledger (the id keeps a re-tell from counting twice).
export const ledgerRun = (run) => window.appFont?.logSession?.({ kind: 'practice', minutes: (run.durationMs || 0) / 60000, id: `typing:${run.ts}`, at: run.ts });

export function parkRun(run) {
  try { localStorage.setItem(PRE + run.ts, JSON.stringify({ ...run, trend: undefined })); } catch { /* full or private mode: the database write is still tried */ }
}
export function unparkRun(ts) {
  try { localStorage.removeItem(PRE + ts); } catch { /* nothing parked */ }
}

// The typed span of a book, credited into its saved reading state (the book is not open yet).
async function creditSpan({ cs, from, to, readAt }) {
  const rec = await loadFile(cs);
  if (!rec?.totalWords || !(to > from)) return;
  const tracker = createReadingTracker({ wordCount: rec.totalWords, ...((await loadReadState(cs)) || {}) });
  tracker.markRangeRead(from, to, 'typing');
  // The bookmark only if the reading position is where it was when that sitting began.
  await saveTracker(cs, tracker, rec.wordIndex === readAt ? { typingAt: { from: readAt, to } } : {});
}

// Run once at start, before the last session's tabs come back (they would write their older copy
// of the file record over the bookmark). Returns the runs it had to save.
export async function rescueTypingRuns() {
  const parked = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PRE)) continue;
      let run = null;
      try { run = JSON.parse(localStorage.getItem(k)); } catch { /* unreadable: dropped below */ }
      parked.push({ k, run });
    }
  } catch { return []; }
  if (!parked.length) return [];
  const missing = missingRuns(parked.map((x) => x.run), await allTypingRuns());
  for (const run of missing) { await saveTypingRun(run); ledgerRun(run); }
  for (const { k, run } of parked) {
    const s = run?.span;
    if (s && typeof s.cs === 'string' && Number.isInteger(s.from) && Number.isInteger(s.to)) await creditSpan(s).catch(() => {});
    try { localStorage.removeItem(k); } catch { /* stays for the next start */ }
  }
  return missing;
}
