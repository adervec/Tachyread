// Named layouts: a saved copy of the pane grid (features/paneGrid.js) and of the panels out of
// their usual place (features/panePlace.js), so a reading setup can be kept and switched to.
// [{ name, grid, places }], per device like the layout itself: localStorage `tachyread-layouts`.
import { cleanGrid } from './paneGrid.js';
import { cleanPlaces } from './panePlace.js';

const KEY = 'tachyread-layouts';
export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);

// The only door for stored layouts: a name each, no two alike, grid and places checked.
export function cleanLayouts(list) {
  const out = [];
  for (const l of Array.isArray(list) ? list.slice(0, 40) : []) {
    const name = cleanName(l?.name);
    if (!name || out.some((x) => x.name === name)) continue;
    out.push({ name, grid: cleanGrid(l.grid), places: cleanPlaces(l.places) });
  }
  return out;
}
// Saving under a name that exists replaces that layout (that is how one is edited).
export function putLayout(list, name, grid, places) {
  const n = cleanName(name);
  if (!n) return list;
  const item = { name: n, grid: cleanGrid(grid), places: cleanPlaces(places) };
  return cleanLayouts(list.some((l) => l.name === n) ? list.map((l) => (l.name === n ? item : l)) : [...list, item]);
}
export const dropLayout = (list, name) => list.filter((l) => l.name !== name);
export function renameLayout(list, from, to) { // refused when the new name is empty or taken
  const n = cleanName(to);
  if (!n || n === from || list.some((l) => l.name === n)) return list;
  return list.map((l) => (l.name === from ? { ...l, name: n } : l));
}

export function loadLayouts() {
  try { return cleanLayouts(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return []; }
}
export function saveLayouts(list) {
  try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY); } catch { /* storage full or blocked */ }
}
