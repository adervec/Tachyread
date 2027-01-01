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
  let i = marks.findIndex((m) => m.bottom > view.top && (m.hidden || m.bottom > view.bottom + TOL));
  while (i > 0 && sameLine(marks[i - 1], marks[i])) i--; // back to the start of its line
  return i;
}

// Page up puts this word's line just BELOW the bottom edge: the first word of the first line that
// is fully on screen. -1 when no line is.
export function pageUpMark(marks, view) {
  let i = marks.findIndex((m) => m.top >= view.top - TOL);
  // A short word can clear the edge on a line whose other words are cut: that line does not count.
  if (i > 0 && sameLine(marks[i - 1], marks[i])) do i++; while (i < marks.length && sameLine(marks[i - 1], marks[i]));
  return i < marks.length ? i : -1;
}
