// Exact page turns for scroll-to-read. Page down: the new page starts on the first word the old one
// did not fully show. Page up: the new page ends on the word just before the first one the old page
// fully showed. No overlap, so the eye never has to search for its place.
//
// Pure: the Lines pane measures the words on and around the screen and asks which one to line up on.
// marks: those words in reading order, [{ top, bottom, hidden? }] in screen pixels (a row drawn
// without per-word spans gives one mark for the whole row). view: { top, bottom } of the visible
// area. See pageTurn.test.mjs.

const TOL = 1; // px of rounding slack before a word counts as cut off

// Two words share a visual line when the second one's middle falls inside the first one's height.
const sameLine = (a, b) => { const mid = (b.top + b.bottom) / 2; return mid > a.top && mid < a.bottom; };

// Page down lines this word up with the TOP edge: the first word of the first line that is not
// fully on screen (cut by the bottom edge, below it, or hidden by progressive reveal).
// -1 when everything that is left is already showing.
export function pageDownMark(marks, view) {
  const lineStart = (i) => { while (i > 0 && sameLine(marks[i - 1], marks[i])) i--; return i; };
  const i = lineStart(marks.findIndex((m) => m.bottom > view.top && (m.hidden || m.bottom > view.bottom + TOL)));
  // Revealing word by word with the place on the top line, the first hidden word is on the line
  // already at the top of the screen (no whole line shows above it): lining that up again turns
  // nothing. The page then ends where the screen does.
  if (i >= 0 && !marks.slice(0, i).some((m) => m.top >= view.top - TOL)) return lineStart(marks.findIndex((m) => m.bottom > view.bottom + TOL));
  return i;
}

// Page ticks for the Lines scrollbar: how far apart to draw them along the track, in px, and how
// many screenfuls each tick stands for. A tick is where the top of the thumb sits at the start of
// a screenful; the step grows 1, 2, 5, 10, 20… until ticks are at least `gap` px apart. px 0 = no
// ticks (nothing to scroll, or no room for the thumb to move). end: where the top of the thumb
// sits at the end of the book, past which there is nothing to mark. track: the scrollbar's
// length; thumbMin: the shortest thumb drawn.
export function pageTicks(scrollHeight, clientHeight, { gap = 6, thumbMin = 0, track = clientHeight } = {}) {
  const travel = scrollHeight - clientHeight; // how far the text can scroll
  if (!(clientHeight > 0) || !(travel > 1)) return { step: 0, px: 0, end: 0 };
  const end = track - Math.max(thumbMin, track * clientHeight / scrollHeight);
  if (!(end > 0)) return { step: 0, px: 0, end: 0 };
  const perPage = clientHeight / travel * end; // how far the thumb moves for one screenful
  let step = 1;
  for (let i = 1; perPage * step < gap && i < 40; i++) step = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  return { step, px: perPage * step, end };
}

// Page up puts this word's line just BELOW the bottom edge: the first word of the first line that
// is fully on screen. -1 when no line is.
export function pageUpMark(marks, view) {
  let i = marks.findIndex((m) => m.top >= view.top - TOL);
  // A short word can clear the edge on a line whose other words are cut: that line does not count.
  if (i > 0 && sameLine(marks[i - 1], marks[i])) do i++; while (i < marks.length && sameLine(marks[i - 1], marks[i]));
  return i < marks.length ? i : -1;
}
