import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n.js';
import { clampFloat } from '../features/panePlace.js';

// A panel out of its usual place (features/panePlace.js). With no place, or a docked one, the
// children are drawn as they are. 'float' is a window: drag its title bar (or focus it and use the
// arrow keys), resize from its corner. 'slide' is a strip against an edge whose panel shows while
// the pointer or the keyboard focus is on it; click the strip to keep it open.
// `init` is where and how big a window starts ({ x, y, w, h }), until it is moved or resized.
// `tools` are extra buttons for the title bar or the panel's header; `pane` marks reading panes.
let top = 0; // the window clicked last sits in front
// ponytail: stops rising after 850 clicks in one visit (menus and dialogs stay above); reload resets it.

export default function Floaty({ id, label, place, onPlace, init, tools, pane, hidden, children }) {
  const [at, setAt] = useState(null); // position while dragging
  const drag = useRef(null);
  const [z, setZ] = useState(0);
  const box = useRef(null);
  const mode = place?.mode;
  // The corner resize is the browser's own (CSS resize), and it sends no pointer events: watch the
  // box, and keep the size it settles on.
  const keep = useRef(null);
  useEffect(() => { keep.current = onPlace && ((w, h) => onPlace(id, h ? { w, h } : { w })); });
  useEffect(() => {
    const el = box.current;
    if (mode !== 'float' || !el || typeof ResizeObserver === 'undefined') return undefined;
    let timer = 0, w0 = el.offsetWidth, h0 = el.offsetHeight;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (Math.abs(el.offsetWidth - w0) < 2 && Math.abs(el.offsetHeight - h0) < 2) return;
        w0 = el.offsetWidth; h0 = el.offsetHeight;
        keep.current?.(w0, el.style.height ? h0 : 0);
      }, 250);
    });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, [mode]);
  if (mode !== 'float' && mode !== 'slide') return children;
  const style = hidden ? { display: 'none' } : {};
  const usual = <button onClick={() => onPlace(id, null)} title={t('Back to its usual place')} aria-label={t('Put {panel} back in its usual place', { panel: label })}>▣</button>;

  if (mode === 'slide') {
    const edge = place.edge || (pane ? 'left' : 'bottom');
    const side = edge === 'left' || edge === 'right';
    return (
      <div className={`fl fl-slide fl-${edge}${place.pin ? ' fl-pinned' : ''}`} style={style}>
        <button className="fl-strip" aria-pressed={!!place.pin} onClick={() => onPlace(id, { pin: !place.pin })}
          title={place.pin ? t('Kept open. Click to let it hide again') : t('Point here to show it. Click to keep it open')}>
          <span>{label}</span>
        </button>
        <div className="fl-panel" style={side ? { width: place.w ?? 380 } : undefined}>
          {pane && (
            <div className="fl-bar">
              <strong>{label}</strong>
              <label className="inline-check">{t('Width')}
                <input type="number" inputMode="numeric" min={160} max={6000} step={10} value={place.w ?? 380} aria-label={t('Panel width in pixels')} onChange={(e) => onPlace(id, { w: Number(e.target.value) || 380 })} />
              </label>
              {tools}{usual}
            </div>
          )}
          <div className={`fl-body${pane ? ' pane' : ''}`}>{children}</div>
        </div>
      </div>
    );
  }

  const c = clampFloat({ ...init, ...place, ...at }, window.innerWidth, window.innerHeight);
  const down = (e) => {
    if (e.target.closest('button, input, label, select')) return;
    drag.current = { dx: e.clientX - c.x, dy: e.clientY - c.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const move = (e) => { if (drag.current) setAt({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }); };
  const up = () => { if (!drag.current) return; drag.current = null; if (at) onPlace(id, { x: c.x, y: c.y }); setAt(null); };
  const key = (e) => {
    const d = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
    if (!d || e.target !== e.currentTarget) return;
    e.preventDefault(); e.stopPropagation();
    onPlace(id, { x: Math.max(0, c.x + d[0]), y: Math.max(0, c.y + d[1]) });
  };
  return (
    <div ref={box} className={`fl fl-float${pane ? ' fl-pane' : ''}`} role="group" aria-label={label} onPointerDownCapture={() => { if (z !== top || !z) setZ(++top); }}
      style={{ ...style, zIndex: Math.min(50 + z, 900), left: c.x, top: c.y, width: c.w, height: c.h ?? (pane ? 520 : undefined) }}>
      <div className="fl-bar fl-grip" tabIndex={0} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        title={t('Drag to move. With the keyboard: focus this bar and use the arrow keys')}>
        <strong>{label}</strong>
        {tools}{usual}
      </div>
      <div className={`fl-body${pane ? ' pane' : ''}`}>{children}</div>
    </div>
  );
}
