import assert from 'node:assert/strict';
import { cleanMap, parsePlace, tileAt, mapsFor, mapBooksForDataset, sameMap } from './bookMaps.js';

// cleanMap: only usable, known-shape maps get through
assert.deepEqual(cleanMap({ kind: 'place', title: ' Ithaca ', lat: '38.4', lon: 20.7, zoom: 9.6, evil: '<script>' }), { kind: 'place', lat: 38.4, lon: 20.7, zoom: 10, title: 'Ithaca' });
assert.equal(cleanMap({ kind: 'place', title: 'x', lat: 91, lon: 0 }), null, 'latitude out of range');
assert.equal(cleanMap({ kind: 'place', title: 'x', lat: null, lon: 0 }), null, 'a missing latitude is not 0');
assert.equal(cleanMap({ kind: 'place', lat: 1, lon: 1 }), null, 'needs a title');
assert.equal(cleanMap({ kind: 'image', title: 'x', url: 'javascript:alert(1)' }), null);
assert.equal(cleanMap({ kind: 'image', title: 'x', url: 'http://example.org/a.png' }), null, 'https only');
assert.equal(cleanMap({ kind: 'image', title: 'x', url: 'https://example.org/a.png" onerror="x' }), null);
assert.equal(cleanMap({ kind: 'image', title: 'World', url: 'https://example.org/a.png', sectionTitle: 'Book I' }).sectionTitle, 'Book I');
assert.equal(cleanMap({ kind: 'place', title: 'x', lat: 1, lon: 2 }).zoom, 6, 'a default zoom');
assert.equal(cleanMap('nope'), null);
assert.ok(sameMap({ kind: 'place', lat: 1, lon: 2 }, { kind: 'place', lat: 1, lon: 2 }) && !sameMap({ kind: 'place', lat: 1, lon: 2 }, { kind: 'place', lat: 1, lon: 2, sectionTitle: 'I' }));

// parsePlace: whatever map service the link came from
assert.deepEqual(parsePlace('48.8566, 2.3522'), { lat: 48.8566, lon: 2.3522 });
assert.deepEqual(parsePlace('geo:37.97,23.72?z=11'), { lat: 37.97, lon: 23.72, zoom: 11 });
assert.deepEqual(parsePlace('https://www.openstreetmap.org/#map=12/41.9028/12.4964'), { lat: 41.9028, lon: 12.4964, zoom: 12 });
assert.deepEqual(parsePlace('https://www.google.com/maps/@-33.8688,151.2093,13z'), { lat: -33.8688, lon: 151.2093, zoom: 13 });
assert.deepEqual(parsePlace('https://www.openstreetmap.org/?mlat=51.5&mlon=-0.12'), { lat: 51.5, lon: -0.12 });
assert.deepEqual(parsePlace('https://maps.apple.com/?ll=35.68,139.69'), { lat: 35.68, lon: 139.69 });
assert.equal(parsePlace('https://example.org/map.png'), null);
assert.equal(parsePlace('95, 10'), null);
assert.equal(parsePlace('Paris'), null);

// tileAt: the known corners of the Web Mercator grid
assert.deepEqual([tileAt(0, 0, 1).x, tileAt(0, 0, 1).y], [1, 1]);
assert.equal(Math.floor(tileAt(51.5074, -0.1278, 10).x), 511);
assert.equal(Math.floor(tileAt(51.5074, -0.1278, 10).y), 340);

// mapsFor: this section's, then the whole work's
const maps = [{ title: 'World' }, { title: 'Troy', sectionTitle: 'Book I' }, { title: 'Ithaca', sectionTitle: 'Book XIII' }];
const f = mapsFor(maps, ' book i ');
assert.deepEqual([f.here.map((m) => m.title), f.general.map((m) => m.title), f.other.map((m) => m.title)], [['Troy'], ['World'], ['Ithaca']]);
assert.equal(f.here[0].i, 1, 'keeps the index in the book list');
assert.deepEqual(mapsFor(null, 'x'), { here: [], general: [], other: [] });

// mapBooksForDataset: asked-for first, then reading, then on deck without maps; never locked
const books = [
  { id: 'a', title: 'A', inProgress: true },
  { id: 'b', title: 'B', mapsWanted: 5, mapSections: ['One', 'Two'], maps: [{ title: 'M' }] },
  { id: 'c', title: 'C', inProgress: true, locked: true },
  { id: 'd', title: 'D', completion: true },
];
const ds = mapBooksForDataset(books);
assert.deepEqual(ds.map((b) => b.id), ['b', 'a']);
assert.deepEqual(ds[0].sections, ['One', 'Two']);
assert.deepEqual(ds[0].have, ['M']);
console.log('bookMaps ok');
