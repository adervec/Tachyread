import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import FxCanvas from './FxCanvas.jsx';
import { t } from '../i18n.js';
import { clampFloat } from '../features/panePlace.js';

// A panel out of its usual place (features/panePlace.js). With no place, or a docked one, the
// children are drawn as they are. 'float' is a window: drag its title bar (or focus it and use the
// arrow keys), resize from its corner. 'slide' is a strip against an edge whose panel shows while
// the pointer is on it, or while the keyboard (or a text box being typed in) has its focus there;
// click the strip to keep it open, click again and it hides at once. Esc hides it too. A button
// clicked with the mouse does NOT hold it open: it used to, so whether the panel went away when the
// pointer left depended on what had been clicked last.
// `init` is where and how big a window starts ({ x, y, w, h }), until it is moved or resized.
// `tools` are extra buttons for the title bar or the panel's header; `pane` marks reading panes.
// A panel in a browser window of its own, so it can sit on another monitor and go full screen
// there. The window is blank and same-origin: the app's styles and theme are copied in, the panel
// is drawn into it from this page (a portal), and keys pressed there are passed back here so
// Space, the arrows and the rest still drive the reader. Closing it puts the panel back.
// ponytail: styles are copied once when the window opens; a stylesheet added later (a font picked
// afterwards) needs the window reopened. Browsers only open windows on a click, so after a reload
// the panel comes back as a floating window instead.
// The reading cursor and trail in force: { cursor, fx }. App sets them on its own .main-area, which
// a panel in a window of its own is not inside, so that window is given them here.
export const ReaderLook = createContext(null);

function PopOut({ id, label, place, onPlace, children }) {
  const look = useContext(ReaderLook);
  const [host, setHost] = useState(null);
  const back = useRef(null);
  useEffect(() => { back.current = onPlace; });
  useEffect(() => {
    const w = window.open('', `tachyread-${id}`, `popup,width=${place.w ?? 760},height=${place.h ?? 900}`);
    if (!w) { back.current(id, { mode: 'float' }); return undefined; }
    const d = w.document;
    let done = false;
    d.head.replaceChildren(); d.body.replaceChildren();
    d.title = `${label} · Tachyread`;
    for (const n of document.querySelectorAll('link[rel="stylesheet"], style')) {
      const c = d.importNode(n, true);
      if (n.href) c.href = n.href;
      d.head.appendChild(c);
    }
    const mirror = () => {
      for (const a of document.documentElement.attributes) d.documentElement.setAttribute(a.name, a.value);
      d.body.className = document.body.className;
    };
    mirror();
    const mo = new MutationObserver(mirror);
    mo.observe(document.documentElement, { attributes: true });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const el = d.createElement('div');
    el.className = 'app po-root';
    d.body.appendChild(el);
    let down = null; // where the pointer last went down in this window: what its arrow keys scroll
    const key = (e) => {
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const copy = new KeyboardEvent(e.type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true });
      // What the key was aimed at here. App's key handler cannot see it: its own target is the main page's body.
      copy.poAt = e.target === d.body && down?.isConnected ? down : e.target;
      if (!document.body.dispatchEvent(copy)) e.preventDefault();
    };
    w.addEventListener('keydown', key);
    w.addEventListener('keyup', key);
    w.addEventListener('pointerdown', (e) => { down = e.target; }, true);
    w.addEventListener('pagehide', () => { if (!done) back.current(id, null); });
    const shut = () => { done = true; w.close(); };
    window.addEventListener('pagehide', shut);
    setHost(el);
    return () => { done = true; mo.disconnect(); window.removeEventListener('pagehide', shut); setHost(null); w.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!host) return null;
  const doc = host.ownerDocument;
  return createPortal(
    <>
      <div className="fl-bar po-bar">
        <strong>{label}</strong>
        <button onClick={() => (doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen())?.catch?.(() => {})} title={t('Fill this screen. Esc leaves full screen')}>⛶ {t('Full screen')}</button>
        <button onClick={() => onPlace(id, null)}>{t('Back in the main window')}</button>
      </div>
      <div className={`main-area${look?.cursor ? ' has-reader-cursor' : ''}`} style={look?.cursor ? { '--reader-cursor': look.cursor } : undefined}>
        {look?.fx && <FxCanvas fx={look.fx} />}
        <div className="main-split"><div className="pane">{children}</div></div>
      </div>
    </>,
    host,
  );
}

let top = 0; // the window clicked last sits in front
// ponytail: stops rising after 850 clicks in one visit (menus and dialogs stay above); reload resets it.

export default function Floaty({ id, label, place, onPlace, init, tools, pane, hidden, children }) {
  const [at, setAt] = useState(null); // position while dragging
  const drag = useRef(null);
  const [z, setZ] = useState(0);
  const [shut, setShut] = useState(false); // a slide-in just told to hide: stays hidden until the pointer next leaves or arrives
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
  if (mode === 'window') return <PopOut id={id} label={label} place={place} onPlace={onPlace}>{children}</PopOut>;
  if (mode !== 'float' && mode !== 'slide') return children;
  const style = hidden ? { display: 'none' } : {};
  const usual = <button onClick={() => onPlace(id, null)} title={t('Back to its usual place')} aria-label={t('Put {panel} back in its usual place', { panel: label })}>▣</button>;

  if (mode === 'slide') {
    const edge = place.edge || (pane ? 'left' : 'bottom');
    const side = edge === 'left' || edge === 'right';
    return (
      <div className={`fl fl-slide fl-${edge}${place.pin ? ' fl-pinned' : ''}${shut ? ' fl-shut' : ''}`} style={style}
        onPointerEnter={() => setShut(false)} onPointerLeave={() => setShut(false)}
        onFocus={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setShut(false); }}
        // A dropdown picked with the mouse lets go of the focus, or it would hold the panel open.
        onChange={(e) => { if (e.target.matches?.('select:not(:focus-visible)')) e.target.blur(); }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return;
          e.stopPropagation(); // this Esc closes the slide-in, not the dialog behind it
          if (place.pin) onPlace(id, { pin: false });
          setShut(true);
          if (e.currentTarget.contains(document.activeElement)) document.activeElement.blur();
        }}>
        <button className="fl-strip" aria-pressed={!!place.pin} onClick={() => { setShut(!!place.pin); onPlace(id, { pin: !place.pin }); }}
          title={place.pin ? t('Kept open. Click to let it hide again') : t('Point here to show it. Click to keep it open')}>
          <span>{place.pin ? '📌 ' : ''}{label}</span>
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
