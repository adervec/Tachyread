// Self-check: exact page turns in scroll-to-read. Run: node src/features/pageTurn.test.mjs
import assert from 'node:assert/strict';
import { pageDownMark, pageUpMark } from './pageTurn.js';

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

console.log('pageTurn: ok');
