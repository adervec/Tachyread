import assert from 'node:assert/strict';
import { cleanPlaces, setPlace, clampFloat, spotOf, placeForSpot, SPOTS } from './panePlace.js';

// Stored data is checked: unknown modes, bad ids and stray fields go; numbers are clamped.
assert.deepEqual(
  cleanPlaces({ notes: { mode: 'float', x: -5, y: 30.4, w: 99999, evil: '<b>' }, 'Bad Id': { mode: 'float' }, toc: { mode: 'fly' }, maps: { mode: 'slide', edge: 'left', pin: 1 } }),
  { notes: { mode: 'float', x: 0, y: 30, w: 6000 }, maps: { mode: 'slide', edge: 'left', pin: true } },
);
assert.deepEqual(cleanPlaces([1]), {});
assert.deepEqual(cleanPlaces(null), {});

// setPlace merges, and null puts the panel back.
let p = setPlace({}, 'notes', { mode: 'float', x: 10, y: 10 });
p = setPlace(p, 'notes', { w: 500 });
assert.deepEqual(p.notes, { mode: 'float', x: 10, y: 10, w: 500 });
assert.deepEqual(setPlace(p, 'notes', null), {});

// A window dragged off a big screen is still reachable on a small one.
const c = clampFloat({ x: 3000, y: 2000, w: 420, h: 1500 }, 1280, 720);
assert.ok(c.x <= 1280 - 120 && c.y <= 680 && c.h <= 720);
assert.deepEqual(clampFloat({}, 1280, 720), { x: 80, y: 80, w: 420, h: undefined });

// Every spot survives the round trip, and the usual spot stores nothing.
for (const usual of ['top', 'bottom']) for (const s of SPOTS) assert.equal(spotOf(placeForSpot(s, usual), usual), s);
assert.equal(placeForSpot('bottom', 'bottom'), null);
assert.equal(placeForSpot('nonsense', 'top'), null);

console.log('panePlace ok');
