// The reading area as a free grid: columns side by side, each a stack of panes, plus empty columns
// that only hold space (so a narrow column of text can sit in the middle of a wide screen).
// A grid is [{ id, w | flex, blank?, panes: [{ id, h }] }]: `w` is a fixed pixel width, `flex` a
// share of what is left; `h` is a pane's share of its column's height. Pure functions only; the
// drawing and dragging are components/PaneGrid.jsx. Kept per device (a monitor's layout is not a
// phone's): localStorage `tachyread-panegrid`.

const KEY = 'tachyread-panegrid';
const MIN_W = 120, MAX_W = 6000;
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const idOk = (s) => typeof s === 'string' && /^[a-z0-9-]{1,24}$/.test(s);

// The only door for a stored grid: known shapes, clamped numbers, each pane once.
export function cleanGrid(g) {
  if (!Array.isArray(g)) return null;
  const seen = new Set(), ids = new Set(), out = [];
  for (const c of g.slice(0, 24)) {
    if (!c || typeof c !== 'object') continue;
    const panes = [];
    for (const p of Array.isArray(c.panes) ? c.panes.slice(0, 12) : []) {
      if (!idOk(p?.id) || seen.has(p.id)) continue;
      seen.add(p.id);
      panes.push({ id: p.id, h: num(p.h, 0.05, 100, 1) });
    }
    const blank = !!c.blank && !panes.length;
    if (!panes.length && !blank) continue;
    let id = idOk(c.id) && !ids.has(c.id) ? c.id : null;
    for (let n = 1; !id; n++) if (!ids.has(`c${n}`)) id = `c${n}`;
    ids.add(id);
    const col = { id, panes };
    if (blank) col.blank = true;
    if (c.w != null && c.flex == null) col.w = num(c.w, MIN_W, MAX_W, 300); else col.flex = num(c.flex, 0.05, 100, 1);
    out.push(col);
  }
  return out;
}

const copy = (g) => (g || []).map((c) => ({ ...c, panes: c.panes.map((p) => ({ ...p })) }));
const newId = (g) => { for (let n = 1; ; n++) if (!g.some((c) => c.id === `c${n}`)) return `c${n}`; };
const colOf = (g, paneId) => g.findIndex((c) => c.panes.some((p) => p.id === paneId));
const prune = (g) => g.filter((c) => c.blank || c.panes.length);

// Give every pane in `ids` a place. With no grid yet this is the old look: one column each, in the
// given order, the last one taking the rest. A pane the grid has not met goes in a column of its
// own just before the text (`lines`), or at the end.
export function placeAll(grid, ids, widths = {}) {
  if (!grid || !grid.length) {
    return ids.map((id, i) => ({ id: `c${i + 1}`, panes: [{ id, h: 1 }], ...(i === ids.length - 1 ? { flex: 1 } : { w: widths[id] ?? 300 }) }));
  }
  const g = copy(grid);
  for (const id of ids) {
    if (colOf(g, id) >= 0) continue;
    const at = colOf(g, 'lines');
    g.splice(at >= 0 ? at : g.length, 0, { id: newId(g), panes: [{ id, h: 1 }], w: widths[id] ?? 300 });
  }
  return g;
}

// What to draw: only the panes showing now. A column whose panes are all hidden goes; empty
// columns placed on purpose stay. If nothing would take the spare width, the text column does
// (or the last one), so the row always fills the screen.
export function resolveGrid(grid, ids, widths) {
  const show = new Set(ids);
  const g = prune(placeAll(grid, ids, widths).map((c) => ({ ...c, panes: c.panes.filter((p) => show.has(p.id)) })));
  if (g.length && !g.some((c) => c.flex != null)) {
    const at = colOf(g, 'lines');
    const c = g[at >= 0 ? at : g.length - 1];
    delete c.w; c.flex = 1;
  }
  return g;
}

// Move a pane. side: 'left' | 'right' = a new column beside the target's column; 'top' | 'bottom'
// = stacked above or below the target pane; 'into' = into an empty column. `target` is a pane id,
// or a column id for 'left' | 'right' | 'into'. Returns the same grid when the move makes no sense.
export function movePane(grid, id, target, side) {
  if (id === target) return grid;
  let g = copy(grid);
  const from = colOf(g, id);
  if (from < 0) return grid;
  const pane = g[from].panes.find((p) => p.id === id);
  // A pane that had a column to itself takes that column's size along.
  const size = g[from].panes.length === 1 ? (g[from].flex != null ? { flex: g[from].flex } : { w: g[from].w }) : { w: 320 };
  g[from].panes = g[from].panes.filter((p) => p.id !== id);
  const tcol = () => { const i = g.findIndex((c) => c.id === target); return i >= 0 ? i : colOf(g, target); };
  if (tcol() < 0) return grid;
  if (side === 'left' || side === 'right') {
    g.splice(tcol() + (side === 'right' ? 1 : 0), 0, { id: newId(g), panes: [{ ...pane, h: 1 }], ...size });
  } else if (side === 'into') {
    const c = g[tcol()];
    if (!c.blank) return grid;
    delete c.blank;
    c.panes = [{ ...pane, h: 1 }];
  } else if (side === 'top' || side === 'bottom') {
    const c = g[colOf(g, target)];
    if (!c) return grid;
    const at = c.panes.findIndex((p) => p.id === target);
    c.panes.splice(at + (side === 'bottom' ? 1 : 0), 0, { ...pane, h: c.panes[at].h });
  } else return grid;
  return prune(g);
}

// One step with a key or a button: left/right moves the pane a column over (out of a stack into
// a column of its own first; past the edge does nothing), up/down moves it within its stack.
export function nudgePane(grid, id, dir) {
  const g = copy(grid);
  const ci = colOf(g, id);
  if (ci < 0) return grid;
  const c = g[ci], pi = c.panes.findIndex((p) => p.id === id);
  if (dir === 'up' || dir === 'down') {
    const to = pi + (dir === 'up' ? -1 : 1);
    if (to < 0 || to >= c.panes.length) return grid;
    [c.panes[pi], c.panes[to]] = [c.panes[to], c.panes[pi]];
    return g;
  }
  const step = dir === 'left' ? -1 : 1;
  if (c.panes.length > 1) return movePane(grid, id, c.id, dir);
  const to = ci + step;
  if (to < 0 || to >= g.length) return grid;
  [g[ci], g[to]] = [g[to], g[ci]];
  return g;
}

// Stack a pane with its neighbour column (the buttons' way to stack; dragging can aim anywhere).
export function stackPane(grid, id, dir) {
  const ci = colOf(grid, id), to = grid[ci + (dir === 'left' ? -1 : 1)];
  if (ci < 0 || !to) return grid;
  return to.blank ? movePane(grid, id, to.id, 'into') : movePane(grid, id, to.panes[to.panes.length - 1].id, 'bottom');
}

export function addBlank(grid, at) { // at: column index to insert before (grid.length = the end)
  const g = copy(grid);
  g.splice(Math.max(0, Math.min(g.length, at)), 0, { id: newId(g), blank: true, panes: [], flex: 1 });
  return g;
}
export const removeCol = (grid, colId) => copy(grid).filter((c) => !(c.id === colId && c.blank));
export function patchCol(grid, colId, patch) { // { w } or { flex }: one replaces the other
  return copy(grid).map((c) => {
    if (c.id !== colId) return c;
    const n = { ...c };
    if (patch.w != null) { delete n.flex; n.w = num(patch.w, MIN_W, MAX_W, 300); }
    if (patch.flex != null) { delete n.w; n.flex = num(patch.flex, 0.05, 100000, 1); }
    return n;
  });
}
export function patchPane(grid, id, h) {
  return copy(grid).map((c) => ({ ...c, panes: c.panes.map((p) => (p.id === id ? { ...p, h: num(h, 0.05, 100000, 1) } : p)) }));
}

// Ready-made: the pane `id` as a column `w` wide in the middle of the screen, with an equal wing
// on each side. Everything else is stacked in the left wing; the right wing is empty space.
export function centreOn(grid, id, w = 720) {
  const rest = copy(grid).flatMap((c) => c.panes).filter((p) => p.id !== id);
  const mid = { id: 'c2', panes: [{ id, h: 1 }], w: num(w, MIN_W, MAX_W, 720) };
  const left = rest.length ? { id: 'c1', panes: rest.map((p) => ({ ...p, h: 1 })), flex: 1 } : { id: 'c1', blank: true, panes: [], flex: 1 };
  return [left, mid, { id: 'c3', blank: true, panes: [], flex: 1 }];
}

export function loadGrid() {
  try { return cleanGrid(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return null; }
}
export function saveGrid(g) {
  try { if (g) localStorage.setItem(KEY, JSON.stringify(g)); else localStorage.removeItem(KEY); } catch { /* storage full or blocked: the layout lasts this visit */ }
}
