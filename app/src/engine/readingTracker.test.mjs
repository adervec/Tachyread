// ponytail: scroll-to-read accounting — dwell-then-scroll credits the span at the dwell pace
// (not misread as a skim/skip), flings are coverage-only, live readout includes the open
// gesture. Run: node src/engine/readingTracker.test.mjs
import { createReadingTracker } from './readingTracker.js';
import assert from 'node:assert';

const T = 1_000_000;
const t = createReadingTracker({ wordCount: 5000 });

// First gesture has no dwell baseline → coverage only, no efficiency credit.
t.noteScrollAdvance(0, 50, T);
// Read the visible pane for 60s, then scroll 80 words past the top (a burst of tiny advances).
t.noteScrollAdvance(50, 90, T + 60000);
t.noteScrollAdvance(90, 110, T + 60016);
t.noteScrollAdvance(110, 130, T + 60032);

// Live readout mid-gesture: 80 words over ~60s ≈ 80 wpm.
const live = t.recentWpm(T + 60100);
assert(live >= 70 && live <= 90, `live scroll wpm ≈ 80, got ${live}`);

// Next gesture after another 45s dwell commits the previous one.
t.noteScrollAdvance(130, 190, T + 105000);
assert(t.isRead(100), 'scrolled-past words are marked read');
const session = t.sessionWpm(T + 105001);
assert(session >= 60 && session <= 100, `session wpm from scroll reading ≈ 80, got ${session}`);

// A fling right after (700 words in 50ms) must NOT earn pace/efficiency credit…
const beforeFling = t.sessionWpm(T + 105050);
t.noteScrollAdvance(190, 890, T + 105050);
t.noteScrollAdvance(890, 900, T + 106000); // gap > gesture window commits the fling
const afterFling = t.sessionWpm(T + 106001);
assert(afterFling <= beforeFling, `fling must not raise session wpm (${beforeFling} → ${afterFling})`);
// …but the flung span still counts as covered (scroll mode contract).
assert(t.isRead(500), 'flung-past words still count for coverage');

// Nothing pending leaks across hide: commit on hide, no time accrues while hidden.
const ms0 = t.sessionActiveMs;
t.setHidden(true, T + 106100);
t.setHidden(false, T + 900000);
t.noteScrollAdvance(900, 950, T + 901000);
t.noteScrollAdvance(950, 960, T + 903000);
assert(t.sessionActiveMs - ms0 < 10000, 'hidden time is not credited');

// Live readout accuracy in scroll mode (the "WPM not accurate when scroll-reading" fixes):
const t3 = createReadingTracker({ wordCount: 5000 });
t3.noteScrollAdvance(0, 50, T);
t3.noteScrollAdvance(50, 130, T + 40000);  // 80 words after a 40s dwell → 120 wpm gesture
t3.noteScrollAdvance(130, 210, T + 80000); // commits the first, starts the second

// 1. Mid-dwell (window empty) the readout holds the last gesture's pace instead of flapping to 0.
const held = t3.recentWpm(T + 150000); // 70s into the next dwell
assert(held >= 110 && held <= 130, `dwell holds last screenful's pace ≈ 120, got ${held}`);
assert.equal(t3.recentWpm(T + 80000 + 200000), 0, 'hold expires once scrolling has clearly stopped');

// 2. The first frames of a scroll (few words + full dwell) don't drag the readout down.
const t4 = createReadingTracker({ wordCount: 5000 });
t4.noteScrollAdvance(0, 50, T);
t4.noteScrollAdvance(50, 130, T + 40000);
t4.noteScrollAdvance(130, 210, T + 80000); // commit #1 (120 wpm), pend #2 open
t4.noteScrollAdvance(210, 213, T + 120000); // commit #2, new pend: 3 words on a 40s dwell
const early = t4.recentWpm(T + 120100);
assert(early >= 100, `tiny in-flight gesture is ignored, not averaged in (got ${early})`);

// 3. Overlapping/stale frontier reports (the pane's two scroll signals racing) don't split the
//    gesture or re-count words; a forward relocation is NOT folded into the gesture.
const t5 = createReadingTracker({ wordCount: 5000 });
t5.noteScrollAdvance(0, 50, T);
t5.noteScrollAdvance(50, 120, T + 40000); // gesture: 70 words over 40s
t5.noteScrollAdvance(100, 118, T + 40016); // stale overlap → no-op
t5.noteScrollAdvance(100, 125, T + 40032); // stale prev, frontier really at 125 → extend
t5.noteScrollAdvance(125, 200, T + 80000); // commits: 50→125 = 75 words / 40s ≈ 112 wpm
const r5 = t5.recentWpm(T + 80100);
assert(r5 >= 100 && r5 <= 125, `overlaps don't inflate the rate (got ${r5})`);
// relocation: click ahead to 1000, scroll within the gesture gap — jumped span earns nothing
t5.noteScrollAdvance(1000, 1010, T + 80200);
assert(!t5.isRead(500), 'relocated-past words are not credited by the scroll gesture');

// Plain recordMove still behaves: 10 forward words in 3s ≈ 200 wpm events.
const t2 = createReadingTracker({ wordCount: 100 });
t2.recordMove(0, 0, T); // seed clock
for (let i = 0; i < 10; i++) t2.recordMove(i, i + 1, T + 300 * (i + 1));
assert(t2.readCount === 10, 'recordMove marks words read');
const r2 = t2.recentWpm(T + 3001);
assert(r2 >= 180 && r2 <= 220, `step reading ≈ 200 wpm, got ${r2}`);

// readRuns: contiguous read ranges within a span, for edition read-state transfer.
const t6 = createReadingTracker({ wordCount: 100 });
t6.markRangeRead(10, 15);
t6.markRangeRead(20, 22);
assert.deepEqual(t6.readRuns(0, 100), [[10, 15], [20, 22]], 'readRuns finds the two runs');
assert.deepEqual(t6.readRuns(12, 21), [[12, 15], [20, 21]], 'readRuns clips to the query window');
assert.deepEqual(t6.readRuns(30, 40), [], 'no reads → no runs');
// a run touching the end is closed at the window edge
const t7 = createReadingTracker({ wordCount: 100 });
t7.markRangeRead(95, 100);
assert.deepEqual(t7.readRuns(90, 100), [[95, 100]]);

// markRangeReadAtPace: impute an unread span read at a pace — coverage + honest time credit.
const t8 = createReadingTracker({ wordCount: 1000 });
const r8 = t8.markRangeReadAtPace(0, 200, 250); // 200 words @ 250 wpm → 48s
assert.equal(r8.added, 200, 'credits the unread words');
assert.equal(t8.readCount, 200);
assert.equal(t8.lifetimeWpm(), 250, 'lifetime wpm matches the imputed pace (no spike)');
assert.equal(t8.rangeStats(0, 200).wpm, 250, 'per-word pace tagged');
// Overlapping re-apply only credits the genuinely-new words, and leaves prior pace alone.
const r8b = t8.markRangeReadAtPace(100, 400, 300);
assert.equal(r8b.added, 200, 'only new words counted');
assert.equal(t8.readCount, 400);
assert.equal(t8.rangeStats(0, 100).wpm, 250, 'earlier words keep their original pace');

// nextUnreadBoundary: first gap, cycle on repeat clicks, skips excluded, wrap-around
const t9 = createReadingTracker({ wordCount: 100 });
t9.markRangeRead(0, 20);   // gap A: 20–39
t9.markRangeRead(40, 60);  // gap B: 60–99
assert.equal(t9.nextUnreadBoundary(5), 20, 'first gap from anywhere off-boundary');
assert.equal(t9.nextUnreadBoundary(20), 60, 'clicking at a boundary hops to the next');
assert.equal(t9.nextUnreadBoundary(60), 20, 'wraps back to the first gap');
assert.equal(t9.nextUnreadBoundary(5, [{ start: 20, end: 40 }]), 60, 'a skipped gap is invisible');
const t10 = createReadingTracker({ wordCount: 10 });
t10.markRangeRead(0, 10);
assert.equal(t10.nextUnreadBoundary(0), -1, 'fully read → no boundary');

// Read-source trace: tagged by kind, first-read wins, survives serialize→restore (RLE)
const t11 = createReadingTracker({ wordCount: 100 });
t11.recordMove(0, 0, T);
for (let i = 0; i < 10; i++) t11.recordMove(i, i + 1, T + 300 * (i + 1)); // untagged steps
t11.markRangeRead(10, 30, 'line');
t11.markRangeRead(30, 50, 'typing');
t11.markRangeRead(10, 50, 'scroll'); // re-cover: first-read source must win
const s11 = t11.sampleSrc(10); // 10 words per bucket
assert.equal(s11[1], 3, 'bucket 1 = line');    // READ_SRC.line
assert.equal(s11[3], 9, 'bucket 3 = typing');  // READ_SRC.typing
const t12 = createReadingTracker({ wordCount: 100, maskB64: t11.serializeMask(), srcB64: t11.serializeSrc() });
assert.deepEqual(t12.sampleSrc(10), s11, 'src trace round-trips through RLE serialize/restore');
t12.unmarkRangeRead(10, 30);
assert.equal(t12.sampleSrc(10)[1], 0, 'unmark clears the source too');
// Impossible-speed filter: >2000 wpm is never recorded as a pace, and every readout clamps
const t13 = createReadingTracker({ wordCount: 200 });
t13.recordMove(0, 0, T);
t13.recordMove(0, 2, T + 55); // 2 words in 55ms ≈ 2182 wpm — read (not a skim) but paceless
assert.equal(t13.readCount, 2, 'the words still count as read');
assert.equal(t13.rangeStats(0, 2).wpm, 0, 'impossible pace is not recorded');
const r13 = t13.markRangeReadAtPace(10, 20, 5000); // absurd manual pace → capped
assert.equal(t13.rangeStats(10, 20).wpm, 2000, 'manual pace capped at 2000');
assert.ok(r13.ms >= Math.round((10 / 2000) * 60000), 'time credited at the capped pace');
const t14 = createReadingTracker({ wordCount: 100000, lifetimeActiveMs: 2000 });
t14.markRangeRead(0, 100000); // bulk ticked coverage with ~no time — used to clamp WPM to 2000
assert.equal(t14.lifetimeWpm(), 0, 'ticked-only words never count toward lifetime WPM');

// "Reading now" decays through a pause: the open dwell counts as wordless active time (capped at
// the idle grace), so the readout sags during a pause instead of freezing at its pre-pause value.
const t15 = createReadingTracker({ wordCount: 5000 });
t15.recordMove(0, 0, T);
for (let i = 1; i <= 50; i++) t15.recordMove(i - 1, i, T + i * 200); // steady 300 wpm for 10s
const atPace = t15.recentWpm(T + 50 * 200 + 200);
assert(atPace >= 250 && atPace <= 320, `steady readout ≈300, got ${atPace}`);
const paused = t15.recentWpm(T + 50 * 200 + 8000); // 8s into a pause
assert(paused < atPace - 40, `pause drags the readout down (${atPace} → ${paused})`);
const d15 = t15.recentWpmDetail(T + 50 * 200 + 8000);
assert.equal(d15.windowSecs, 30, 'continuous reading averages over 30s');
assert.equal(d15.scrolling, false);
assert.equal(d15.wpm, t15.recentWpm(T + 50 * 200 + 8000), 'detail wpm matches recentWpm');
const d3 = t3.recentWpmDetail(T + 150000);
assert.equal(d3.windowSecs, 120, 'scroll mode averages over the long window');

// Ticking a section read (read elsewhere, maybe years ago) must not move lifetime WPM either way.
const t16 = createReadingTracker({ wordCount: 1000 });
t16.recordMove(0, 0, T);
for (let i = 1; i <= 100; i++) t16.recordMove(i - 1, i, T + i * 200); // 100 words at 300 wpm
const before = t16.lifetimeWpm();
t16.markRangeRead(500, 900); // tick 400 words — no time
assert.equal(t16.coverage(), 0.5, 'ticked words count for coverage');
assert.equal(t16.lifetimeWpm(), before, `WPM unchanged by ticking (${before} → ${t16.lifetimeWpm()})`);
assert.equal(t16.pacedCount, 100);
// Actually reading 20 ticked words later counts them as real reading at their pace (no downward drag).
t16.recordMove(100, 500, T + 20200); // jump straight there (no credit)
for (let i = 501; i <= 520; i++) t16.recordMove(i - 1, i, T + 20200 + (i - 500) * 200);
const after = t16.lifetimeWpm();
assert(after >= before - 15 && after <= before + 15, `re-reading ticked text keeps WPM near ${before}, got ${after}`);
assert.equal(t16.pacedCount, 120);
assert.equal(t16.coverage(), 0.5, 'coverage did not double count');
// The free count survives a save/load round trip, and unticking removes it.
const t16b = createReadingTracker({ wordCount: 1000, maskB64: t16.serializeMask(), wpmB64: t16.serializeWpm(), srcB64: t16.serializeSrc(), lifetimeActiveMs: t16.lifetimeActiveMs });
assert.equal(t16b.pacedCount, 120);
t16b.unmarkRangeRead(600, 900);
assert.equal(t16b.pacedCount, 120);
assert.equal(t16b.readCount, 200); // 0–100 read + 500–600 left ticked

// Reading aloud is tallied separately per day; typed-through text is coverage only (no WPM).
const t17 = createReadingTracker({ wordCount: 1000 });
t17.recordMove(0, 0, T);
for (let i = 1; i <= 20; i++) t17.recordMove(i - 1, i, T + i * 200);
for (let i = 21; i <= 30; i++) t17.recordMove(i - 1, i, T + 4000 + (i - 20) * 500, 'speak');
const dh = t17.dailyHistory()[0];
assert.equal(dh.wordsRead, 30);
assert.equal(dh.aloudWords, 10);
assert.equal(dh.aloudSecs, 5);
assert.equal(Object.values(dh.hours).reduce((a, x) => a + x, 0), 30, 'every word lands in some hour');
assert.deepEqual(dh.methods, { other: 20, speak: 10 }, 'how: untagged steps vs read aloud');
const ss = t17.sessionsArray();
assert.equal(ss.length, 1, 'continuous reading is one session');
assert.deepEqual([ss[0].words, ss[0].by], [30, { other: 20, speak: 10 }]);
// Backtracks are counted per day; a fresh tracker keeps saved sessions.
t17.recordMove(30, 25, T + 20000);
assert.equal(t17.dailyHistory()[0].regressions, 1);
assert.equal(createReadingTracker({ wordCount: 10, sessions: ss }).sessionsArray().length, 1);
// Attention: pointer movement over still text lifts the pause cap, within its own limits.
{
  const mk = (a) => createReadingTracker({ wordCount: 5000, getAttention: () => a });
  const A = { holdMs: 30000, maxMs: 600000 };
  const day = (x) => x.sessionActiveMs;
  const run = (x, ping, end = 400000) => { x.noteScrollAdvance(0, 1, T); for (let s = ping; s && s < end; s += ping) x.noteAttention(T + s); x.noteScrollAdvance(1, 81, T + end); x.sessionWpm(T + end + 5000); return day(x); };
  assert.equal(run(mk(A), 0), 180000, 'no movement: the old 3-minute dwell cap');
  assert.equal(run(mk(null), 20000), 180000, 'switched off: pings change nothing');
  assert.equal(run(mk(A), 20000), 400000, 'steady movement vouches for the whole dwell');
  assert.equal(run(mk({ holdMs: 30000, maxMs: 240000 }), 20000), 240000, 'never more than the most per screen');
  const once = mk(A); once.noteScrollAdvance(0, 1, T); once.noteAttention(T + 390000); once.noteScrollAdvance(1, 81, T + 400000); once.sessionWpm(T + 500000);
  assert.equal(day(once), 180000, 'one nudge vouches for 40 s, less than the cap already given');
  const mv = mk(A); mv.recordMove(0, 1, T); for (let s = 20000; s < 200000; s += 20000) mv.noteAttention(T + s); mv.recordMove(1, 2, T + 200000);
  assert.equal(day(mv), 200000, 'the idle grace is lifted the same way for other moves');
  const hid = mk(A); hid.recordMove(0, 1, T); hid.noteAttention(T + 20000); hid.noteAttention(T + 40000); hid.setHidden(true, T + 50000);
  assert.equal(day(hid), 50000, 'hiding the tab keeps the vouched time');
  const none = mk(A); none.recordMove(0, 1, T); none.setHidden(true, T + 50000);
  assert.equal(day(none), 0, 'and nothing without movement');
}
const wpmBefore = t17.lifetimeWpm();
t17.markRangeRead(100, 400, 'typing');
assert.equal(t17.lifetimeWpm(), wpmBefore, 'typed-through text does not inflate WPM');
assert.equal(t17.readCount, 330);
console.log('ok');
