import assert from 'node:assert/strict';
import { cleanLayouts, putLayout, dropLayout, renameLayout } from './paneLayouts.js';

const grid = [{ id: 'c1', panes: [{ id: 'lines', h: 1 }], flex: 1 }];
let l = putLayout([], '  Curved   monitor ', grid, { toc: { mode: 'float', x: 5 } });
assert.equal(l.length, 1);
assert.equal(l[0].name, 'Curved monitor');
assert.deepEqual(l[0].places, { toc: { mode: 'float', x: 5 } });

// Same name replaces; an empty name saves nothing.
l = putLayout(l, 'Curved monitor', null, {});
assert.equal(l.length, 1);
assert.equal(l[0].grid, null);
assert.equal(putLayout(l, '   ', grid, {}), l);

// Rename refuses a taken or empty name.
l = putLayout(l, 'Laptop', grid, {});
assert.equal(renameLayout(l, 'Laptop', 'Curved monitor'), l);
assert.equal(renameLayout(l, 'Laptop', ''), l);
assert.deepEqual(renameLayout(l, 'Laptop', 'Desk').map((x) => x.name), ['Curved monitor', 'Desk']);
assert.deepEqual(dropLayout(l, 'Laptop').map((x) => x.name), ['Curved monitor']);

// Stored data is checked: duplicates, nameless entries and junk inside go.
assert.deepEqual(
  cleanLayouts([{ name: 'A', grid: 'x', places: { 'Bad Id': { mode: 'float' } } }, { name: 'A' }, { grid }, 7, null]),
  [{ name: 'A', grid: null, places: {} }],
);
assert.deepEqual(cleanLayouts('nope'), []);
console.log('paneLayouts ok');
