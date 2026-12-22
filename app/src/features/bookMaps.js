// Maps for a book: real places (drawn from map tiles) and links to map pictures (a fictional world,
// an old map), kept on the Trackyread book as `maps` and shown in the Maps pane beside the text.
// A map may belong to one section (sectionTitle) or to the whole work. The AI runner can fill them
// in (coworkOps.js 'cw-maps'); everything it returns passes cleanMap first.
import { readStatus } from './journeyLibrary.js';

export const MAX_MAPS = 40;      // kept per book
export const MAX_AI_MAPS = 12;   // taken from one AI reply per book

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = (s) => str(s, 200).toLowerCase();
export const sameSection = (a, b) => !!norm(a) && norm(a) === norm(b);

// Outside text (an AI reply, an import, what was typed) → a map record with only known fields, or null.
export function cleanMap(m) {
  if (!m || typeof m !== 'object') return null;
  const title = str(m.title, 120), note = str(m.note, 600), sectionTitle = str(m.sectionTitle, 200);
  if (!title) return null;
  const rest = { title, ...(note ? { note } : {}), ...(sectionTitle ? { sectionTitle } : {}) };
  if (m.kind === 'image') {
    const url = String(m.url ?? '').trim();
    return /^https:\/\/[^\s<>"'`\\]{4,2000}$/i.test(url) ? { kind: 'image', url, ...rest } : null;
  }
  if (m.kind !== 'place' || m.lat == null || m.lon == null || m.lat === '' || m.lon === '') return null;
  const lat = Number(m.lat), lon = Number(m.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
  const z = Math.round(Number(m.zoom));
  return { kind: 'place', lat: +lat.toFixed(5), lon: +lon.toFixed(5), zoom: Number.isFinite(z) ? Math.min(17, Math.max(1, z)) : 6, ...rest };
}

export const sameMap = (a, b) => a.kind === b.kind && (a.kind === 'image' ? a.url === b.url : a.lat === b.lat && a.lon === b.lon) && sameSection(a.sectionTitle || '-', b.sectionTitle || '-');

// What a reader pastes for a place: "48.8566, 2.3522", a geo: link, or a link from OpenStreetMap,
// Google Maps, Apple Maps or Bing (no vendor is special) → { lat, lon, zoom? }, or null.
export function parsePlace(text) {
  const s = String(text || '').trim();
  const N = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const tries = [
    [new RegExp(`^geo:${N},${N}(?:.*?[?&;]z=(\\d{1,2}))?`, 'i'), 1, 2, 3],
    [new RegExp(`#map=(\\d{1,2})/${N}/${N}`), 2, 3, 1],                 // openstreetmap.org/#map=12/48.85/2.35
    [new RegExp(`@${N},${N}(?:,(\\d{1,2})(?:\\.\\d+)?z)?`), 1, 2, 3],    // google.com/maps/@48.85,2.35,12z
    [new RegExp(`[?&]mlat=${N}&mlon=${N}`), 1, 2, 0],
    [new RegExp(`[?&](?:q|ll|cp|center|query)=${N}(?:,|%2C|~)${N}`, 'i'), 1, 2, 0],
    [new RegExp(`^${N}\\s*[,; ]\\s*${N}$`), 1, 2, 0],
  ];
  for (const [re, a, b, z] of tries) {
    const m = re.exec(s);
    if (!m) continue;
    const lat = Number(m[a]), lon = Number(m[b]);
    if (Math.abs(lat) > 85 || Math.abs(lon) > 180) continue;
    return { lat, lon, ...(z && m[z] ? { zoom: Math.min(17, Math.max(1, Number(m[z]))) } : {}) };
  }
  return null;
}

// Slippy-map maths (Web Mercator): where lat/lon falls at zoom z, in tiles. Whole part = the tile,
// fraction = how far across it.
export function tileAt(lat, lon, z) {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n, n };
}

// The maps that suit where the reader is: this section's own, then the whole work's, then the rest.
export function mapsFor(maps, sectionTitle) {
  const list = (Array.isArray(maps) ? maps : []).map((m, i) => ({ ...m, i }));
  return {
    here: list.filter((m) => m.sectionTitle && sameSection(m.sectionTitle, sectionTitle)),
    general: list.filter((m) => !m.sectionTitle),
    other: list.filter((m) => m.sectionTitle && !sameSection(m.sectionTitle, sectionTitle)),
  };
}

// For the AI request: the books that want maps. Asked-for ones first, then what is being read and
// what is on deck; never a locked book. Titles only, no text of the book.
// `list`, `wanted`, `name`: the same request for another per-book list (bookCast.js).
export function mapBooksForDataset(books, max = 15, { list = 'maps', wanted = 'mapsWanted', name = 'title' } = {}) {
  const want = (b) => (b[wanted] ? 0 : readStatus(b) === 'reading' ? 1 : readStatus(b) === 'queue' && !(b[list] || []).length ? 2 : 9);
  return (books || []).filter((b) => !b.deleted && !b.locked && want(b) < 9)
    .sort((a, b) => want(a) - want(b)).slice(0, max)
    .map((b) => ({
      id: b.id, title: b.title, author: b.author || null, genre: b.genre || null, fiction: b.fnf === 'F' ? true : b.fnf === 'NF' ? false : null,
      ...(Array.isArray(b.mapSections) && b.mapSections.length ? { sections: b.mapSections.slice(0, 80).map((s) => str(s, 120)) } : {}),
      have: (b[list] || []).map((m) => str(m[name], 120)),
    }));
}
