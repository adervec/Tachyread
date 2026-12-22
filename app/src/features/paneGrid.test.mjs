import assert from 'node:assert/strict';
import { cleanGrid, placeAll, resolveGrid, movePane, nudgePane, stackPane, addBlank, removeCol, patchCol, centreOn } from './paneGrid.js';

const shape = (g) => g.map((c) => (c.blank ? '_' : c.panes.map((p) => p.id).join('+')) + (c.flex != null ? '*' : '')).join(' | ');

// No grid yet: the old look, one column each, the last one takes the rest.
let g = placeAll(null, ['toc', 'rsvp', 'lines'], { toc: 320 });
assert.equal(shape(g), 'toc | rsvp | lines*');
assert.equal(g[0].w, 320);

// The text no longer has to be rightmost.
g = movePane(g, 'lines', 'toc', 'left');
assert.equal(shape(g), 'lines* | toc | rsvp');
// Stack one pane under another; the emptied column goes.
g = movePane(g, 'rsvp', 'toc', 'bottom');
assert.equal(shape(g), 'lines* | toc+rsvp');
g = movePane(g, 'rsvp', 'toc', 'top');
assert.equal(shape(g), 'lines* | rsvp+toc');
assert.equal(movePane(g, 'toc', 'toc', 'top'), g, 'onto itself: nothing');
assert.equal(movePane(g, 'nope', 'toc', 'top'), g);
assert.equal(movePane(g, 'toc', 'nope', 'top'), g);

// Empty columns hold space; a pane can be dropped into one; only empty ones can be removed.
g = addBlank(addBlank(g, 0), 99);
assert.equal(shape(g), '_* | lines* | rsvp+toc | _*');
assert.equal(shape(removeCol(g, g[1].id)), shape(g), 'a column with panes is not removed this way');
g = movePane(g, 'toc', g[3].id, 'into');
assert.equal(shape(g), '_* | lines* | rsvp | toc*');
g = removeCol(g, g[0].id);
assert.equal(shape(g), 'lines* | rsvp | toc*');

// Buttons: sideways swaps columns, or lifts a pane out of a stack; up and down within a stack.
g = nudgePane(g, 'lines', 'right');
assert.equal(shape(g), 'rsvp | lines* | toc*');
assert.equal(nudgePane(g, 'rsvp', 'left'), g, 'already at the edge');
g = stackPane(g, 'toc', 'left');
assert.equal(shape(g), 'rsvp | lines+toc*');
g = nudgePane(g, 'toc', 'up');
assert.equal(shape(g), 'rsvp | toc+lines*');
g = nudgePane(g, 'toc', 'left');
assert.equal(shape(g), 'rsvp | toc | lines*');

// Fixed and fill are one or the other; widths are clamped.
g = patchCol(g, g[2].id, { w: 5 });
assert.deepEqual([g[2].w, g[2].flex], [120, undefined]);
g = patchCol(g, g[2].id, { flex: 2 });
assert.deepEqual([g[2].w, g[2].flex], [undefined, 2]);

// Drawing: hidden panes keep their place but are not drawn; a new pane lands before the text;
// something always takes the spare width.
assert.equal(shape(resolveGrid(g, ['lines'])), 'lines*');
assert.equal(shape(resolveGrid(g, ['rsvp', 'toc', 'lines', 'notes'])), 'rsvp | toc | notes | lines*');
const fixed = patchCol(g, g[2].id, { w: 700 });
assert.equal(shape(resolveGrid(fixed, ['rsvp', 'lines'])), 'rsvp | lines*', 'no fill column: the text fills');
assert.equal(shape(resolveGrid(addBlank(fixed, 0), ['rsvp', 'lines'])), '_* | rsvp | lines', 'an empty fill column is enough');
assert.equal(shape(resolveGrid(null, [])), '');

// Ready-made: the text in the middle, equal wings.
const c = centreOn(g, 'lines', 640);
assert.equal(shape(c), 'rsvp+toc* | lines | _*');
assert.deepEqual([c[0].flex, c[1].w, c[2].flex], [1, 640, 1]);
assert.equal(shape(centreOn(placeAll(null, ['lines']), 'lines')), '_* | lines | _*');

// Stored grids are untrusted: junk goes, a pane appears once, numbers are clamped.
const dirty = cleanGrid([{ id: 'c1', w: 'x', panes: [{ id: 'toc', h: -3 }, { id: '<b>' }, { id: 'toc' }] }, { id: 'c1', flex: 9e9, panes: [{ id: 'toc' }, { id: 'lines' }] }, { blank: true }, { panes: [] }, null, 7]);
assert.equal(shape(dirty), 'toc | lines* | _*');
assert.deepEqual([dirty[0].w, dirty[0].panes[0].h, dirty[1].flex, new Set(dirty.map((x) => x.id)).size], [300, 0.05, 100, 3]);
assert.equal(cleanGrid('nope'), null);
console.log('paneGrid ok');
