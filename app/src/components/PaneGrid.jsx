import { Fragment, useEffect, useRef, useState } from 'react';
import { t } from '../i18n.js';
import { placeAll, resolveGrid, movePane, nudgePane, stackPane, addBlank, removeCol, patchCol, patchPane, centreOn, loadGrid, saveGrid } from '../features/paneGrid.js';

// The reading area as a free grid (features/paneGrid.js): columns in any order, panes stacked
// within a column, empty columns that only hold space. Splitters between columns and between
// stacked panes drag to resize. With `arranging` on, every pane wears a tile: drag it onto an
// edge of another pane (left/right = a column beside it, top/bottom = stacked), or use the tile's
// buttons. The layout is kept on this device.
// ponytail: every change re-renders the panes, as the old splitter did; move the sizes to CSS
// variables set outside React if dragging ever feels heavy.
export default function PaneGrid({ panes, widths, arranging, onArrange }) {
  const [grid, setGrid] = useState(loadGrid);
  const boxRef = useRef(null);
  const past = useRef([]); // earlier layouts, for Undo while arranging
  const [, bump] = useState(0);
  const ids = panes.map((p) => p.id);
  const cols = resolveGrid(grid, ids, widths);
  const byId = Object.fromEntries(panes.map((p) => [p.id, p]));

  // The grid every change starts from: all panes placed, and the column the drawing made fill.
  const settled = () => {
    let g = placeAll(grid, ids, widths);
    for (const c of cols) if (c.flex != null && g.find((x) => x.id === c.id)?.flex == null) g = patchCol(g, c.id, { flex: c.flex });
    return g;
  };
  const put = (next, remember = true) => {
    if (remember) { past.current.push(grid); if (past.current.length > 30) past.current.shift(); }
    setGrid(next); saveGrid(next);
  };
  const edit = (fn) => { const g = settled(); const n = fn(g); if (n !== g) put(n); };
  const undo = () => { if (!past.current.length) return; const g = past.current.pop(); setGrid(g); saveGrid(g); bump((n) => n + 1); };

  useEffect(() => {
    if (!arranging) { past.current = []; return undefined; }
    const on = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onArrange(false); } };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [arranging, onArrange]);

  // ── splitters ──
  const drag = useRef(null);
  const end = () => { drag.current = null; document.body.style.cursor = ''; };
  function colDown(e, i) {
    const els = [...boxRef.current.querySelectorAll(':scope > .pg-col')];
    let g = settled();
    const a = cols[i], b = cols[i + 1];
    // Two fill columns: turn every fill share into its width in pixels, then trade between the two.
    if (a.flex != null && b.flex != null) cols.forEach((c, k) => { if (c.flex != null) g = patchCol(g, c.id, { flex: els[k].offsetWidth }); });
    past.current.push(grid);
    drag.current = { g, a, b, aw: els[i].offsetWidth, bw: els[i + 1].offsetWidth, x: e.clientX, mode: a.flex == null ? 'a' : b.flex == null ? 'b' : 'both' };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    document.body.style.cursor = 'col-resize';
    e.preventDefault();
  }
  function rowDown(e, c, j) {
    const els = [...e.currentTarget.parentElement.querySelectorAll(':scope > .pane')];
    let g = settled();
    c.panes.forEach((p, k) => { g = patchPane(g, p.id, els[k].offsetHeight); });
    past.current.push(grid);
    drag.current = { g, a: c.panes[j], b: c.panes[j + 1], aw: els[j].offsetHeight, bw: els[j + 1].offsetHeight, y: e.clientY, mode: 'row' };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    document.body.style.cursor = 'row-resize';
    e.preventDefault();
  }
  function move(e) {
    const d = drag.current;
    if (!d) return;
    const rtl = document.documentElement.dir === 'rtl' ? -1 : 1;
    let g = d.g;
    if (d.mode === 'row') {
      const dy = Math.max(60 - d.aw, Math.min(d.bw - 60, e.clientY - d.y));
      g = patchPane(patchPane(g, d.a.id, d.aw + dy), d.b.id, d.bw - dy);
    } else {
      const dx = (e.clientX - d.x) * rtl;
      if (d.mode === 'a') g = patchCol(g, d.a.id, { w: d.aw + dx });
      else if (d.mode === 'b') g = patchCol(g, d.b.id, { w: d.bw - dx });
      else { const k = Math.max(120 - d.aw, Math.min(d.bw - 120, dx)); g = patchCol(patchCol(g, d.a.id, { flex: d.aw + k }), d.b.id, { flex: d.bw - k }); }
    }
    put(g, false);
  }
  const splitter = (extra) => ({ role: 'separator', onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end, ...extra });

  // ── dragging a tile onto another pane ──
  const [drop, setDrop] = useState(null); // { id, x, y, target, side, rect }
  function tileDown(e, id) {
    if (e.target.closest('button, input, label')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrop({ id, x: e.clientX, y: e.clientY });
    e.preventDefault();
  }
  function tileMove(e) {
    if (!drop) return;
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.dataset?.zone);
    let target = null, side = null, rect = null;
    if (el && el.dataset.zone !== drop.id) {
      const r = el.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      target = el.dataset.zone;
      if (el.dataset.blank) { side = 'into'; rect = r; }
      else {
        // The nearest edge wins: left/right make a column, top/bottom stack.
        const near = Math.min(fx, 1 - fx, fy, 1 - fy);
        side = near === fx ? 'left' : near === 1 - fx ? 'right' : near === fy ? 'top' : 'bottom';
        if (document.documentElement.dir === 'rtl' && (side === 'left' || side === 'right')) side = side === 'left' ? 'right' : 'left';
        const half = near === fx || near === 1 - fx
          ? { left: near === fx ? r.left : r.left + r.width / 2, top: r.top, width: r.width / 2, height: r.height }
          : { left: r.left, top: near === fy ? r.top : r.top + r.height / 2, width: r.width, height: r.height / 2 };
        rect = half;
      }
    }
    setDrop({ id: drop.id, x: e.clientX, y: e.clientY, target, side, rect });
  }
  function tileUp() {
    if (drop?.target) edit((g) => movePane(g, drop.id, drop.target, drop.side));
    setDrop(null);
  }

  const size = (c) => (
    <span className="pg-size">
      <label className="inline-check" title={t('A column that fills shares the width the fixed columns leave over')}>
        <input type="checkbox" checked={c.flex != null} onChange={(e) => edit((g) => patchCol(g, c.id, e.target.checked ? { flex: 1 } : { w: boxRef.current?.querySelector(`[data-col="${c.id}"]`)?.offsetWidth || 320 }))} />
        {t('Fills')}
      </label>
      {c.flex == null && (
        <label className="inline-check">
          {t('Width')}
          <input type="number" inputMode="numeric" min={120} max={6000} step={10} value={Math.round(c.w)} aria-label={t('Column width in pixels')}
            onChange={(e) => edit((g) => patchCol(g, c.id, { w: Number(e.target.value) || 320 }))} />
        </label>
      )}
    </span>
  );
  const colIndex = (c) => settled().findIndex((x) => x.id === c.id);
  const swapCol = (c, step) => edit((g) => { const i = g.findIndex((x) => x.id === c.id), to = i + step; if (to < 0 || to >= g.length) return g; const n = [...g]; [n[i], n[to]] = [n[to], n[i]]; return n; });

  return (
    <div className={`main-split pg${arranging ? ' pg-arranging' : ''}`} ref={boxRef}>
      {cols.map((c, i) => (
        <Fragment key={c.id}>
          <div className={`pg-col${c.blank ? ' pg-blank' : ''}`} data-col={c.id} style={c.flex != null ? { flex: `${c.flex} 1 0` } : { flex: '0 0 auto', width: c.w }}>
            {c.panes.map((p, j) => (
              <Fragment key={p.id}>
                <div className="pane" style={{ flex: `${p.h} 1 0` }}>
                  {byId[p.id].node}
                  {arranging && (
                    <div className={`pg-tile${drop?.id === p.id ? ' pg-lifted' : ''}`} data-zone={p.id}
                      onPointerDown={(e) => tileDown(e, p.id)} onPointerMove={tileMove} onPointerUp={tileUp} onPointerCancel={() => setDrop(null)}>
                      <strong>{byId[p.id].label}</strong>
                      <span className="pg-hint">{t('Drag onto an edge of another panel, or use the arrows')}</span>
                      <span className="pg-btns">
                        <button onClick={() => edit((g) => nudgePane(g, p.id, 'left'))} aria-label={t('Move {pane} left', { pane: byId[p.id].label })} title={t('Move left')}>◀</button>
                        <button onClick={() => edit((g) => nudgePane(g, p.id, 'up'))} disabled={j === 0} aria-label={t('Move {pane} up', { pane: byId[p.id].label })} title={t('Move up')}>▲</button>
                        <button onClick={() => edit((g) => nudgePane(g, p.id, 'down'))} disabled={j === c.panes.length - 1} aria-label={t('Move {pane} down', { pane: byId[p.id].label })} title={t('Move down')}>▼</button>
                        <button onClick={() => edit((g) => nudgePane(g, p.id, 'right'))} aria-label={t('Move {pane} right', { pane: byId[p.id].label })} title={t('Move right')}>▶</button>
                      </span>
                      <span className="pg-btns">
                        <button onClick={() => edit((g) => stackPane(g, p.id, 'left'))} disabled={i === 0}>{t('Stack with the left column')}</button>
                        <button onClick={() => edit((g) => stackPane(g, p.id, 'right'))} disabled={i === cols.length - 1}>{t('Stack with the right column')}</button>
                      </span>
                      {j === 0 && size(c)}
                    </div>
                  )}
                </div>
                {j < c.panes.length - 1 && <div className="splitter splitter-h" aria-orientation="horizontal" title={t('Drag to resize')} onPointerDown={(e) => rowDown(e, c, j)} {...splitter()} />}
              </Fragment>
            ))}
            {c.blank && arranging && (
              <div className="pg-tile pg-tile-blank" data-zone={c.id} data-blank="1">
                <strong>{t('Empty space')}</strong>
                <span className="pg-hint">{t('Drop a panel here to fill it')}</span>
                <span className="pg-btns">
                  <button onClick={() => swapCol(c, -1)} disabled={colIndex(c) <= 0} aria-label={t('Move this space left')} title={t('Move left')}>◀</button>
                  <button onClick={() => swapCol(c, 1)} aria-label={t('Move this space right')} title={t('Move right')}>▶</button>
                  <button onClick={() => edit((g) => removeCol(g, c.id))}>✕ {t('Remove')}</button>
                </span>
                {size(c)}
              </div>
            )}
          </div>
          {i < cols.length - 1 && <div className="splitter" aria-orientation="vertical" title={t('Drag to resize')} onPointerDown={(e) => colDown(e, i)} {...splitter()} />}
        </Fragment>
      ))}
      {arranging && (
        <div className="pg-bar" role="toolbar" aria-label={t('Arrange panels')}>
          <strong>{t('Arrange panels')}</strong>
          <button onClick={() => edit((g) => addBlank(g, 0))}>＋ {t('Space on the left')}</button>
          <button onClick={() => edit((g) => addBlank(g, g.length))}>＋ {t('Space on the right')}</button>
          {ids.includes('lines') && <button onClick={() => edit((g) => centreOn(g, 'lines', 720))} title={t('The text as a column in the middle of the screen, the other panels stacked on its left, empty space on its right. Drag its edges to make it thinner.')}>{t('Centre the text')}</button>}
          <button onClick={() => { if (grid) put(null); }} disabled={!grid}>{t('Back to plain columns')}</button>
          <button onClick={undo} disabled={!past.current.length}>↩ {t('Undo')}</button>
          <button className="toggle-on" onClick={() => onArrange(false)}>{t('Done')}</button>
        </div>
      )}
      {drop && (
        <>
          {drop.rect && <div className="pg-drop" style={{ left: drop.rect.left, top: drop.rect.top, width: drop.rect.width, height: drop.rect.height }} />}
          <div className="pg-ghost" style={{ left: drop.x + 12, top: drop.y + 12 }}>{byId[drop.id]?.label}</div>
        </>
      )}
    </div>
  );
}
