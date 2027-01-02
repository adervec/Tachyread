import { useEffect, useId, useRef } from 'react';
import { lockAxis, drift, rings, liveStarts, lensFilter, mix, guidePeriod, guideAt } from '../features/cursorFx.js';

// Draws one look (features/cursorFx.js) over its parent: the trail, the aura, pulses, the reading
// guide and the lens. It follows the pointer, or sits at a fixed spot (`at`, fractions of the
// parent: a placed crosshair). Click-through, and inert when the look does nothing.
//   lineSecs: how long a line takes to read at the current pace (guide and "line" pulses).
// Under "reduce motion" only what the reader's own movement draws is kept: no pulses, no guide,
// no drifting particles, a still lens.
const PARTICLE = ['sparks', 'bubbles', 'glyphs'];
const svgBackdrop = typeof CSS !== 'undefined' && CSS.supports?.('backdrop-filter', 'url(#a)');

export default function FxCanvas({ fx, at = null, lineSecs = null }) {
  const canvasRef = useRef(null), lensRef = useRef(null);
  const lineRef = useRef(lineSecs);
  lineRef.current = lineSecs;
  const lensId = `tr-lens-${useId().replace(/[^a-z0-9]/gi, '')}`;
  const key = JSON.stringify(fx), ax = at?.x, ay = at?.y;

  useEffect(() => {
    const canvas = canvasRef.current, host = canvas?.parentElement;
    if (!canvas || !host || !fx) return undefined;
    // The window the canvas is drawn in: a panel in a window of its own has its own frames, clock and
    // pixel ratio, and this page's stop when it is covered or minimised.
    const win = canvas.ownerDocument.defaultView || window;
    const ctx = canvas.getContext('2d');
    const calm = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches || canvas.ownerDocument.documentElement.dataset.reduceMotion === 'true';
    const { trail, aura, pulse, guide, lens } = fx;
    const particle = PARTICLE.includes(trail.style) && !calm;
    let raf = 0, head = null, pts = [], starts = [], lastPulse = 0, lastEmit = 0, lastMoveAt = null, lastTop = null, penX = null;
    let scroller = null;
    const scrollerOf = () => {
      if (scroller && scroller.isConnected) return scroller;
      const wrap = (host.closest('.line-pane') || host).querySelector('.line-pane-list');
      scroller = wrap ? [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(win.getComputedStyle(el).overflowY)) || wrap : null;
      return scroller;
    };
    const add = (x, y, now) => { pts.push({ x, y, t: now, seed: Math.random() }); if (pts.length > 400) pts.shift(); }; // gameplay-grade randomness: where a spark drifts

    const onMove = (e) => {
      if (at) return;
      const r = host.getBoundingClientRect(), now = win.performance.now();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const last = pts[pts.length - 1];
      head = { x, y };
      if (trail.style !== 'off' && trail.style !== 'seismograph' && !(last && Math.hypot(x - last.x, y - last.y) < 1.5 && now - last.t < 40)) add(x, y, now);
      if (pulse.on === 'move' && pulse.style !== 'none' && (!lastMoveAt || Math.hypot(x - lastMoveAt.x, y - lastMoveAt.y) > 90)) { lastMoveAt = { x, y }; starts.push(now); }
    };
    const onLeave = () => { if (!at) head = null; };
    const onDown = () => { if (pulse.on === 'click' && pulse.style !== 'none' && head) starts.push(win.performance.now()); };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('pointerdown', onDown, true);

    function frame(now) {
      raf = win.requestAnimationFrame(frame);
      const r = host.getBoundingClientRect(), dpr = win.devicePixelRatio || 1;
      const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      if (at) head = { x: ax * r.width, y: ay * r.height };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      const lens_ = lensRef.current;
      if (lens_) { lens_.style.display = head ? 'block' : 'none'; if (head) lens_.style.transform = `translate(${head.x - lens.radius}px, ${head.y - lens.radius}px)`; }

      // The page moving under a still mark: a fixed mark leaves its trail on the text (it scrolls
      // away with it); the seismograph plots the movement as a wandering line.
      const sc = (at || trail.style === 'seismograph') && trail.style !== 'off' ? scrollerOf() : null;
      const top = sc ? sc.scrollTop : 0, delta = lastTop == null ? 0 : top - lastTop;
      lastTop = top;
      if (head && trail.style === 'seismograph') {
        if (Math.abs(delta) > 0.01) { penX = (penX == null ? head.x : penX + 0.7) % r.width; add(penX, head.y + delta * 0.15, now); }
      } else if (at && head && trail.style !== 'off') {
        if (delta) for (const p of pts) p.y -= delta;
        if (particle ? now - lastEmit > 45 : Math.abs(delta) > 0.01) { lastEmit = now; add(head.x, head.y, now); }
      }
      while (pts.length && now - pts[0].t > trail.ms) pts.shift();

      // spotlight first: it darkens everything but a circle around the mark
      if (head && aura.style === 'spotlight') {
        const g = ctx.createRadialGradient(head.x, head.y, aura.radius * 0.55, head.x, head.y, aura.radius * 1.25);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${aura.opacity})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, r.width, r.height);
      } else if (head && aura.style === 'glow') {
        const g = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, aura.radius);
        g.addColorStop(0, aura.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = aura.opacity; ctx.fillStyle = g; ctx.fillRect(head.x - aura.radius, head.y - aura.radius, aura.radius * 2, aura.radius * 2); ctx.globalAlpha = 1;
      } else if (head && aura.style === 'ring') {
        ctx.globalAlpha = aura.opacity; ctx.strokeStyle = aura.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(head.x, head.y, aura.radius, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      }

      // trail
      if (pts.length) {
        const live = lockAxis(pts, trail.style === 'seismograph' ? null : head, trail.axis);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.shadowBlur = trail.glow ? trail.width * 2.5 : 0; ctx.shadowColor = trail.color;
        ctx.font = `${Math.round(trail.width * 1.6 + 6)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const chars = [...(trail.glyphs || '✦')];
        for (let i = 0; i < live.length; i++) {
          const p = live[i], age = now - pts[i].t, a = Math.max(0, 1 - age / trail.ms);
          const w = trail.taper ? trail.width * (0.25 + 0.75 * a) : trail.width;
          const col = mix(trail.color, trail.color2, 1 - a);
          ctx.fillStyle = col; ctx.strokeStyle = col;
          if (trail.style === 'line' || trail.style === 'ribbon' || trail.style === 'seismograph') {
            const q = live[i - 1];
            if (!q || Math.abs(q.x - p.x) > r.width / 2) continue; // the seismograph pen wrapped
            ctx.globalAlpha = a * (trail.style === 'ribbon' ? 0.55 : 0.9);
            ctx.lineWidth = trail.style === 'ribbon' ? w * 2 : w;
            ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
          } else {
            const d = particle ? drift({ ...p, seed: pts[i].seed }, age, trail) : p;
            ctx.globalAlpha = a * 0.8;
            if (trail.style === 'bubbles') { ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(d.x, d.y, trail.width * (0.4 + (1 - a)), 0, Math.PI * 2); ctx.stroke(); }
            else if (trail.style === 'glyphs') ctx.fillText(chars[Math.floor(pts[i].seed * chars.length) % chars.length], d.x, d.y);
            else { ctx.beginPath(); ctx.arc(d.x, d.y, trail.style === 'sparks' ? Math.max(0.8, w * 0.45) : w, 0, Math.PI * 2); ctx.fill(); }
          }
        }
        ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      }

      if (calm || !head) return;
      // pulses
      if (pulse.style !== 'none') {
        const every = pulse.on === 'line' ? guidePeriod({ pace: 'line', secs: pulse.everyMs / 1000 }, lineRef.current) * 1000 : pulse.on === 'time' ? pulse.everyMs : 0;
        if (every && now - lastPulse >= every) { lastPulse = now; starts.push(now); }
        starts = liveStarts(starts, now);
        ctx.strokeStyle = pulse.color; ctx.lineWidth = 2;
        for (const ring of rings(now, starts, pulse)) { ctx.globalAlpha = ring.alpha * 0.8; ctx.beginPath(); ctx.arc(head.x, head.y, ring.r, 0, Math.PI * 2); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      // the guide: crosses the text at the mark's height once per line's reading time
      // ponytail: it crosses the whole pane; give it the text column's edges if margins ever matter.
      if (guide.style !== 'none') {
        const k = guideAt(now, guidePeriod(guide, lineRef.current)), gx = k * r.width, s = guide.size;
        ctx.fillStyle = guide.color; ctx.strokeStyle = guide.color;
        if (guide.style === 'sweep') {
          const g = ctx.createLinearGradient(gx - s * 6, 0, gx, 0);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, guide.color);
          ctx.globalAlpha = 0.55; ctx.fillStyle = g; ctx.fillRect(gx - s * 6, head.y - s, s * 6, s * 2);
        } else if (guide.style === 'comet') {
          for (let i = 0; i < 12; i++) { ctx.globalAlpha = 0.8 * (1 - i / 12); ctx.beginPath(); ctx.arc(gx - i * s * 0.6, head.y, s * 0.5 * (1 - i / 14), 0, Math.PI * 2); ctx.fill(); }
        } else { // wave: a swell that travels along a thin line
          ctx.lineWidth = 2; ctx.globalAlpha = 0.7; ctx.beginPath();
          for (let x = 0; x <= r.width; x += 4) { const d = (x - gx) / (s * 5); const y = head.y - s * Math.exp(-d * d); if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
    raf = win.requestAnimationFrame(frame);
    return () => {
      win.cancelAnimationFrame(raf);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('pointerdown', onDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ax, ay]);

  if (!fx) return null;
  const { lens } = fx;
  const filter = lensFilter(lens, svgBackdrop, lensId);
  const warp = lens.style === 'ripple' || lens.style === 'heat';
  return (
    <>
      <canvas ref={canvasRef} className="reader-trail" aria-hidden="true" />
      {filter && warp && svgBackdrop && (
        <svg width="0" height="0" className="xh-defs" aria-hidden="true">
          <defs>
            <filter id={lensId}>
              <feTurbulence type="turbulence" baseFrequency={lens.style === 'heat' ? '0.012 0.06' : '0.02 0.03'} numOctaves="1" seed="3" result="n">
                <animate className="fx-anim" attributeName="baseFrequency" dur={lens.style === 'heat' ? '5s' : '9s'} repeatCount="indefinite"
                  values={lens.style === 'heat' ? '0.012 0.06;0.012 0.09;0.012 0.06' : '0.02 0.03;0.035 0.02;0.02 0.03'} />
              </feTurbulence>
              <feDisplacementMap in="SourceGraphic" in2="n" scale={Math.round(lens.strength * 40)} />
            </filter>
          </defs>
        </svg>
      )}
      {filter && <div ref={lensRef} className="fx-lens" aria-hidden="true" style={{ width: lens.radius * 2, height: lens.radius * 2, backdropFilter: filter, WebkitBackdropFilter: filter }} />}
    </>
  );
}
