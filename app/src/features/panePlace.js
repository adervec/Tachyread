// Where a panel sits when it is NOT in its usual place: a floating window, or a slide-in that
// hides against an edge. Covers the reading panes (which otherwise sit in the grid,
// features/paneGrid.js) and two pieces of the frame: 'tabs' and 'controls', which may also dock at
// the other end of the screen. A place is { mode: 'dock' | 'float' | 'slide' | 'window', edge, x, y, w, h, pin }.
// No entry = the usual place. Desktop only, kept per device: localStorage `tachyread-paneplace`.

const KEY = 'tachyread-paneplace';
const MODES = ['dock', 'float', 'slide', 'window']; // 'window' = a browser window of its own, for another monitor
const EDGES = ['top', 'bottom', 'left', 'right'];
const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : undefined);
const idOk = (s) => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s);

// The only door for a stored place: known modes and edges, clamped numbers, nothing else kept.
export function cleanPlace(p) {
  if (!p || typeof p !== 'object' || !MODES.includes(p.mode)) return null;
  const out = { mode: p.mode };
  if (EDGES.includes(p.edge)) out.edge = p.edge;
  for (const [k, lo, hi] of [['x', 0, 20000], ['y', 0, 20000], ['w', 160, 6000], ['h', 80, 6000]]) {
    const v = num(p[k], lo, hi);
    if (v !== undefined) out[k] = v;
  }
  if (p.pin) out.pin = true;
  return out;
}
export function cleanPlaces(o) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const id of Object.keys(o).slice(0, 40)) {
    const p = idOk(id) ? cleanPlace(o[id]) : null;
    if (p) out[id] = p;
  }
  return out;
}

// patch null = back to the usual place; otherwise merged over what is there.
export function setPlace(places, id, patch) {
  const next = { ...places };
  const p = patch && cleanPlace({ ...places[id], ...patch });
  if (p) next[id] = p; else delete next[id];
  return next;
}

// A floating window must stay reachable: its title bar is kept inside a vw × vh screen.
export function clampFloat(p, vw, vh) {
  const w = Math.min(p.w ?? 420, Math.max(160, vw));
  return { x: Math.max(0, Math.min(p.x ?? 80, vw - Math.min(w, 120))), y: Math.max(0, Math.min(p.y ?? 80, vh - 40)), w, h: p.h == null ? undefined : Math.min(p.h, Math.max(80, vh)) };
}

// The frame pieces pick from a short list of spots; `usual` is the edge they dock at by default.
export const SPOTS = ['top', 'bottom', 'slide-top', 'slide-bottom', 'float'];
export function spotOf(place, usual) {
  if (!place) return usual;
  if (place.mode === 'float') return 'float';
  const edge = place.edge === 'top' || place.edge === 'bottom' ? place.edge : usual;
  return place.mode === 'slide' ? `slide-${edge}` : edge;
}
export function placeForSpot(spot, usual) { // null = the usual place
  if (spot === usual || !SPOTS.includes(spot)) return null;
  if (spot === 'float') return { mode: 'float' };
  return spot.startsWith('slide-') ? { mode: 'slide', edge: spot.slice(6) } : { mode: 'dock', edge: spot };
}

export function loadPlaces() {
  try { return cleanPlaces(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return {}; }
}
export function savePlaces(p) {
  try { if (Object.keys(p).length) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* storage full or blocked: the layout lasts this visit */ }
}
