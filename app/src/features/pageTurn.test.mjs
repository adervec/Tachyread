// Self-check: exact page turns in scroll-to-read. Run: node src/features/pageTurn.test.mjs
import assert from 'node:assert/strict';
import { pageDownMark, pageUpMark, pageTicks } from './pageTurn.js';

// A made-up page: `perLine` words on each visual line, lines `pitch` px apart, words `h` px tall.
const page = (lines, perLine, pitch, h, firstTop) => {
  const marks = [];
  for (let l = 0; l < lines; l++) for (let w = 0; w < perLine; w++) marks.push({ wi: l * perLine + w, top: firstTop + l * pitch, bottom: firstTop + l * pitch + h });
  return marks;
};
const shift = (marks, dy) => marks.map((m) => ({ ...m, top: m.top - dy, bottom: m.bottom - dy }));
const fully = (m, v) => m.top >= v.top - 1 && m.bottom <= v.bottom + 1;
const view = { top: 100, bottom: 400 };

// 20 lines of 5 words, 24 px apart, 18 px tall, first line 3 px below the top edge.
const marks = page(20, 5, 24, 18, 103);
// Lines at 103, 127, … ; line 12 spans 391–409 and is cut by the bottom edge (400).
const down = pageDownMark(marks, view);
assert.equal(marks[down].wi, 60, 'page down: first word of the first cut line');
assert.ok(marks.slice(0, down).every((m) => fully(m, view)), 'every word before it was fully showing');

// After the turn that word is the first fully visible one, and nothing before it still shows.
const after = shift(marks, marks[down].top - view.top);
assert.equal(after.findIndex((m) => fully(m, view)), down, 'it is the first fully visible word on the new page');
assert.ok(after.slice(0, down).every((m) => m.bottom <= view.top), 'the old page is wholly above the edge');

// Page up from the new page: its first fully visible word goes just below the bottom edge…
const up = pageUpMark(after, view);
assert.equal(after[up].wi, 60, 'page up: first fully visible word');
const back = shift(after, after[up].top - view.bottom);
const shown = back.filter((m) => fully(m, view));
assert.equal(shown[shown.length - 1].wi, 59, '…so the page ends on the word just before it');
// …and a page down from there lands on the same word again: the pages tile.
assert.equal(back[pageDownMark(back, view)].wi, 60, 'down after up returns to the same word');

// A line cut by the TOP edge does not count as showing.
const cutTop = shift(marks, 10); // first line now 93–111, cut by the top edge (100)
assert.equal(cutTop[pageUpMark(cutTop, view)].wi, 5, 'page up skips the line cut at the top');

// A boundary that falls exactly between two lines: the next line is the one to start on.
const flush = { top: 100, bottom: 103 + 24 * 11 + 18 }; // bottom edge flush with line 11
assert.equal(marks[pageDownMark(marks, flush)].wi, 60, 'flush bottom edge: next line starts the page');

// One long wrapped paragraph is handled word by word, not row by row (same marks, one row).
assert.equal(pageDownMark(marks, { top: 100, bottom: 250 }), 30, 'cut inside a paragraph: line 6 starts the page');

// Progressive reveal: the first hidden word starts the next page even though it is on screen.
const hidden = marks.map((m) => ({ ...m, hidden: m.wi >= 22 }));
assert.equal(hidden[pageDownMark(hidden, view)].wi, 20, 'hidden words count as not showing (back to the line start)');
// …unless its line is the one already at the top of the screen: that turn would go nowhere, so a whole screen turns.
const topHidden = marks.map((m) => ({ ...m, hidden: m.wi >= 2 })); // the top line, 3 px below the edge
assert.equal(topHidden[pageDownMark(topHidden, view)].wi, 60, 'a hidden word on the top line does not stall the turn');
const cutHidden = shift(marks, 10).map((m) => ({ ...m, hidden: m.wi >= 7 })); // line 0 cut by the top edge, line 1 the first whole one
assert.equal(cutHidden[pageDownMark(cutHidden, view)].wi, 65, '…nor one on the first whole line under a cut line (line 13 is now the first cut at the bottom)');

// Words of different heights on one line (the current word can be drawn bigger) must not split it.
// Going down: only the tall word of line 12 is cut by a bottom edge at 410, and the line still starts the page.
const tall = marks.map((m) => (m.wi === 62 ? { ...m, top: m.top - 4, bottom: m.bottom + 4 } : m));
assert.equal(tall[pageDownMark(tall, { top: 100, bottom: 410 })].wi, 60, 'a tall word cut at the bottom takes its whole line along');
// Going up: line 0 is cut at the top except for one short word, and the line still does not count.
const short = shift(marks.map((m) => (m.wi === 2 ? { ...m, top: m.top + 6 } : m)), 6); // line 0 at 97, the short word at 103
assert.equal(short[pageUpMark(short, view)].wi, 5, 'a short word clearing the top edge does not make its cut line count');

// Nothing left to turn to.
assert.equal(pageDownMark(marks, { top: 100, bottom: 2000 }), -1, 'everything showing: no page down target');
assert.equal(pageUpMark(shift(marks, 5000), view), -1, 'nothing showing: no page up target');
assert.equal(pageDownMark([], view), -1);
assert.equal(pageUpMark([], view), -1);

// Scrollbar page ticks. A short text: one tick per screenful, as far apart as the thumb moves for one.
let tk = pageTicks(3000, 600);
assert.equal(tk.step, 1);
assert.ok(Math.abs(tk.px - 600 / 2400 * (600 - 120)) < 1e-9, 'thumb travel for one screenful'); // thumb 120 px: it moves 480 px over 2400
assert.ok(Math.abs(tk.px * (2400 / 600) - 480) < 1e-9, 'the last tick is where the thumb stops');
// A long book packs them too close: the step grows 1, 2, 5, 10… until they are 6 px apart.
tk = pageTicks(600 * 800, 600);
assert.equal(tk.step, 10, '0.75 px a screenful: every 10th');
assert.ok(tk.px >= 6 && tk.px < 12);
assert.equal(pageTicks(600 * 400, 600).step, 5, '1.5 px a screenful: every 5th');
assert.equal(pageTicks(600 * 250, 600).step, 5, '2.4 px a screenful: every 5th (12 px)');
assert.equal(pageTicks(600 * 150, 600).step, 2, '4 px a screenful: every 2nd');
// A thumb that cannot get shorter than 28 px shortens the travel.
assert.ok(pageTicks(600 * 800, 600, { thumbMin: 28 }).px < pageTicks(600 * 800, 600).px);
// Nothing to scroll, or nothing measured: no ticks.
assert.deepEqual(pageTicks(600, 600), { step: 0, px: 0, end: 0 });
assert.deepEqual(pageTicks(0, 0), { step: 0, px: 0, end: 0 });
// The ticks stop where the thumb stops: the top of a 120 px thumb on a 600 px track ends at 480.
assert.equal(pageTicks(3000, 600).end, 480);
assert.equal(pageTicks(600 * 800, 600, { thumbMin: 28 }).end, 572);
// A pane shorter than the shortest thumb has no room for the thumb to move: no ticks, nothing negative.
assert.deepEqual(pageTicks(5000, 20, { thumbMin: 28 }), { step: 0, px: 0, end: 0 });

console.log('pageTurn: ok');
