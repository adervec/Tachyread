// Reading-cursor effects: everything beyond the pointer's shape. One "look" (fx) is a plain object
//   { shape, color, size, trail, aura, pulse, guide, lens }
// kept per tab (settings.cursorFx), as a saved look, or on a Trackyread book (book.cursor, the
// work's own themed cursor, which the AI runner can design: coworkOps.js 'cw-cursors').
// Everything here is pure: cleanFx is the only door for outside text (an AI reply, an import), and
// the drawing maths is testable without a canvas. The canvas and lens glue is FxCanvas.jsx.
import { SVG_CURSORS, clampCursorSize } from './cursors.js';
import { normalizeCrosshair, XH_SHAPES, XH_DEFAULT_FX } from './crosshairs.js';
import { readStatus } from './journeyLibrary.js';

export const TRAIL_STYLES = ['off', 'dots', 'line', 'ribbon', 'sparks', 'bubbles', 'glyphs', 'seismograph'];
export const TRAIL_AXES = ['free', 'horizontal', 'vertical'];
export const AURA_STYLES = ['none', 'glow', 'ring', 'spotlight'];
export const PULSE_STYLES = ['none', 'ripple', 'beat', 'radiate'];
export const PULSE_ON = ['time', 'line', 'click', 'move']; // line: once per line's reading time
// A mark that crosses the text in the time one line takes to read, for the eyes to follow.
export const GUIDE_STYLES = ['none', 'sweep', 'wave', 'comet'];
export const LENS_STYLES = ['none', 'ripple', 'heat', 'frost', 'invert', 'tint', 'torch', 'mono'];
const SHAPES = ['', ...SVG_CURSORS.map((c) => c.id)];

const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const pick = (v, list, d) => (list.includes(v) ? v : d);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
// Glyphs are drawn with canvas fillText (never markup): up to 8 visible characters, no controls.
const glyphs = (v) => [...String(v ?? '').replace(/[\s\p{C}]/gu, '')].slice(0, 8).join('');

// Outside text → a look with only known fields, every number clamped. Never throws.
export function cleanFx(x) {
  const o = x && typeof x === 'object' ? x : {};
  const t = o.trail && typeof o.trail === 'object' ? o.trail : {}, a = o.aura && typeof o.aura === 'object' ? o.aura : {};
  const p = o.pulse && typeof o.pulse === 'object' ? o.pulse : {}, l = o.lens && typeof o.lens === 'object' ? o.lens : {};
  const g = o.guide && typeof o.guide === 'object' ? o.guide : {};
  const color = hex(o.color, '#ff5c5c');
  return {
    shape: pick(o.shape, SHAPES, ''), color, size: clampCursorSize(o.size),
    trail: {
      style: pick(t.style, TRAIL_STYLES, 'off'), axis: pick(t.axis, TRAIL_AXES, 'free'),
      ms: Math.round(num(t.ms, 200, 4000, 900)), width: num(t.width, 1, 24, 4),
      color: hex(t.color, color), color2: hex(t.color2, ''), taper: t.taper !== false,
      spread: num(t.spread, 0, 24, 0), gravity: num(t.gravity, -1, 1, 0), glyphs: glyphs(t.glyphs), glow: !!t.glow,
    },
    aura: { style: pick(a.style, AURA_STYLES, 'none'), radius: Math.round(num(a.radius, 12, 320, 60)), color: hex(a.color, color), opacity: num(a.opacity, 0.05, 0.9, 0.35) },
    pulse: { style: pick(p.style, PULSE_STYLES, 'none'), on: pick(p.on, PULSE_ON, 'time'), everyMs: Math.round(num(p.everyMs, 300, 6000, 1400)), radius: Math.round(num(p.radius, 16, 240, 70)), color: hex(p.color, color) },
    guide: { style: pick(g.style, GUIDE_STYLES, 'none'), color: hex(g.color, color), size: num(g.size, 2, 40, 10), secs: num(g.secs, 0.5, 30, 3), pace: g.pace === 'fixed' ? 'fixed' : 'line' },
    lens: { style: pick(l.style, LENS_STYLES, 'none'), radius: Math.round(num(l.radius, 20, 240, 80)), strength: num(l.strength, 0.1, 1, 0.5) },
  };
}
export const fxOff = (fx) => !fx || (fx.trail.style === 'off' && fx.aura.style === 'none' && fx.pulse.style === 'none' && fx.guide.style === 'none' && fx.lens.style === 'none');

// The look a tab had before effects existed (cursorId, cursorTrail fade | seismograph, colour, ms).
export function legacyFx(s = {}) {
  return cleanFx({ color: s.cursorTrailColor, trail: { style: s.cursorTrail === 'fade' ? 'dots' : s.cursorTrail === 'seismograph' ? 'seismograph' : 'off', ms: s.cursorTrailMs, color: s.cursorTrailColor } });
}

// "Only horizontal" / "only vertical": the trail keeps one coordinate of the pointer's history and
// takes the other from where the pointer is now, so it is a streak along one axis.
export const lockAxis = (pts, head, axis) => (axis === 'horizontal' && head ? pts.map((p) => ({ ...p, y: head.y }))
  : axis === 'vertical' && head ? pts.map((p) => ({ ...p, x: head.x })) : pts);

// A particle born at a trail point (sparks, bubbles, glyphs): where it has drifted to by `age` ms.
// `seed` (0..1, fixed per particle) decides its direction; gravity -1 floats up, 1 falls.
export function drift(p, age, { spread = 0, gravity = 0 } = {}) {
  const s = age / 1000, ang = p.seed * Math.PI * 2;
  return { x: p.x + Math.cos(ang) * spread * s * 4, y: p.y + Math.sin(ang) * spread * s * 4 + gravity * 60 * s * s };
}

// Pulse rings alive at `now`: [{ r, alpha }]. `starts` are the times pulses began (a timer, a
// click, a move); each grows to `radius` over 900 ms and fades. "beat" is two quick rings.
const RING_MS = 900;
export function rings(now, starts, pulse) {
  const out = [];
  for (const t0 of starts) for (const lag of pulse.style === 'beat' ? [0, 180] : pulse.style === 'radiate' ? [0, 150, 300] : [0]) {
    const k = (now - t0 - lag) / RING_MS;
    if (k >= 0 && k < 1) out.push({ r: pulse.radius * (1 - (1 - k) ** 2), alpha: 1 - k });
  }
  return out;
}
export const liveStarts = (starts, now) => starts.filter((t0) => now - t0 < RING_MS + 400);

// The lens that follows the pointer bends or recolours the page beneath it with a backdrop filter.
// ripple and heat use an SVG displacement filter (Chromium only; elsewhere they fall back to a
// soft blur); the rest are plain CSS filter functions that work everywhere.
export function lensFilter(lens, svgOk = true, id = 'tr-lens') {
  const k = lens.strength;
  switch (lens.style) {
    case 'ripple': return svgOk ? `url(#${id})` : `blur(${(k * 2).toFixed(1)}px)`;
    case 'heat': return svgOk ? `url(#${id})` : `blur(${(k * 1.5).toFixed(1)}px)`;
    case 'frost': return `blur(${(1 + k * 5).toFixed(1)}px)`;
    case 'invert': return `invert(${k.toFixed(2)})`;
    case 'tint': return `hue-rotate(${Math.round(k * 300)}deg) saturate(${(1 + k).toFixed(2)})`;
    case 'torch': return `brightness(${(1 + k * 0.6).toFixed(2)}) contrast(${(1 + k * 0.4).toFixed(2)})`;
    case 'mono': return `grayscale(${k.toFixed(2)}) contrast(${(1 + k * 0.3).toFixed(2)})`;
    default: return '';
  }
}

// The guide: where its head is at `now`, as a fraction 0..1 across the text, restarting each period.
// periodSecs comes from the line's reading time when pace is 'line' (and is known), else guide.secs.
export const guidePeriod = (guide, lineSecs) => (guide.pace === 'line' && lineSecs > 0 ? Math.max(0.5, Math.min(30, lineSecs)) : guide.secs);
export const guideAt = (now, periodSecs) => ((now / 1000) % periodSecs) / periodSecs;

// Mix two #rrggbb colours (k 0 → a, 1 → b), for a trail that changes colour toward its tail.
export function mix(a, b, k) {
  if (!b) return a;
  const h = (c, i) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2].map((i) => Math.round(h(a, i) + (h(b, i) - h(a, i)) * k).toString(16).padStart(2, '0')).join('');
}

// Ready-made looks. Names are shown through t() where they are listed.
// i18n-keys: Reading pacer | Line pulse | Comet | Ink line | Ember | Bubbles | Runes | Typewriter rail | Plumb line | Sonar | Torch | Heat haze | Frost | Seismograph | Spotlight | Neon ribbon
export const FX_PRESETS = [
  ['Reading pacer', { color: '#4fb3ff', guide: { style: 'comet', size: 8 } }],
  ['Line pulse', { color: '#ffd166', guide: { style: 'wave', size: 12 }, pulse: { style: 'ripple', on: 'line', radius: 60 } }],
  ['Comet', { color: '#ffb347', trail: { style: 'dots', ms: 900, width: 6, color2: '#ff5c5c', glow: true } }],
  ['Ink line', { color: '#2b2b3a', shape: 'pen', trail: { style: 'line', ms: 2400, width: 2, taper: true } }],
  ['Ember', { color: '#ff7a1a', trail: { style: 'sparks', ms: 1100, width: 3, spread: 14, gravity: -0.5, color2: '#ffd27a', glow: true }, aura: { style: 'glow', radius: 46, opacity: 0.3 } }],
  ['Bubbles', { color: '#59c2ff', trail: { style: 'bubbles', ms: 1800, width: 7, spread: 6, gravity: -0.8 } }],
  ['Runes', { color: '#b48cff', trail: { style: 'glyphs', glyphs: 'ᚠᚢᚦᚨᚱᚲ', ms: 1600, width: 12, spread: 5, gravity: -0.2, glow: true } }],
  ['Typewriter rail', { color: '#4caf7d', shape: 'underline', trail: { style: 'line', axis: 'horizontal', ms: 1400, width: 3 } }],
  ['Plumb line', { color: '#d4a84b', shape: 'caret', trail: { style: 'ribbon', axis: 'vertical', ms: 1500, width: 5 } }],
  ['Sonar', { color: '#3ddc97', shape: 'target', pulse: { style: 'radiate', on: 'time', everyMs: 1600, radius: 110 } }],
  ['Torch', { color: '#ffe9a8', aura: { style: 'spotlight', radius: 150, opacity: 0.55 }, lens: { style: 'torch', radius: 110, strength: 0.4 } }],
  ['Heat haze', { color: '#ff8a5c', lens: { style: 'heat', radius: 90, strength: 0.6 }, aura: { style: 'glow', radius: 70, opacity: 0.18 } }],
  ['Frost', { color: '#bfe6ff', shape: 'ring', lens: { style: 'frost', radius: 70, strength: 0.35 }, trail: { style: 'sparks', ms: 1300, width: 2, spread: 8, gravity: 0.4, color2: '#ffffff' } }],
  ['Seismograph', { color: '#ff5c5c', trail: { style: 'seismograph', ms: 2500, width: 2 } }],
  ['Spotlight', { color: '#ffffff', aura: { style: 'spotlight', radius: 190, opacity: 0.65 } }],
  ['Neon ribbon', { color: '#ff3df2', trail: { style: 'ribbon', ms: 1000, width: 10, color2: '#3df2ff', glow: true }, pulse: { style: 'ripple', on: 'click', radius: 80 } }],
].map(([name, fx]) => ({ name, fx: cleanFx(fx) }));

// The crosshair of a work's theme. Outside text → a design of shapes and emoji only (never an
// image: that would be a web address to fetch), at most four layers, or null.
const grapheme = (v) => { const s = String(v ?? '').replace(/[\s\p{C}]/gu, ''); const g = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)][0]?.segment : [...s][0]; return (g || '').slice(0, 16); };
export function cleanThemeCrosshair(c) {
  if (!c || typeof c !== 'object') return null;
  const layers = (Array.isArray(c.layers) ? c.layers : []).slice(0, 4).map((l) => {
    const place = { scale: l?.scale, rotate: l?.rotate, opacity: l?.opacity };
    if (l?.kind === 'emoji' && grapheme(l.char)) return { kind: 'emoji', char: grapheme(l.char), ...place };
    if (l?.kind === 'shape') return { kind: 'shape', shape: pick(l.shape, XH_SHAPES, 'cross'), color: hex(l.color, '#ff5c5c'), thickness: l.thickness, ...place };
    return null;
  }).filter(Boolean);
  if (!layers.length) return null;
  const fx = {};
  for (const k of Object.keys(XH_DEFAULT_FX)) if (Number.isFinite(Number(c.fx?.[k]))) fx[k] = Number(c.fx[k]);
  const d = normalizeCrosshair({ id: 'work', name: 'work', layers, opacity: c.opacity, anim: { style: c.anim?.style, periodMode: c.anim?.periodMode, secs: c.anim?.secs }, fx });
  return { ...d, look: c.look && typeof c.look === 'object' ? cleanFx(c.look) : null };
}

// A book's own theme (book.cursor): { name, why?, fx, crosshair?, by }. Outside text → clean, or null.
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export function cleanBookCursor(c) {
  if (!c || typeof c !== 'object' || !c.fx || typeof c.fx !== 'object') return null;
  const fx = cleanFx(c.fx), name = str(c.name, 60), why = str(c.why, 300);
  const crosshair = cleanThemeCrosshair(c.crosshair);
  if (!name || (fxOff(fx) && !fx.shape && !crosshair)) return null; // a look that does nothing is no look
  return { name, ...(why ? { why } : {}), fx, ...(crosshair ? { crosshair } : {}) };
}

// For the AI request: the works that want a cursor of their own. Asked-for ones first, then the
// books being read that have none; never a locked book. Titles only, no text of the book.
export function cursorBooksForDataset(books, max = 20) {
  const want = (b) => (b.cursorWanted ? 0 : readStatus(b) === 'reading' && !b.cursor ? 1 : 9);
  return (books || []).filter((b) => !b.deleted && !b.locked && want(b) < 9).sort((a, b) => want(a) - want(b)).slice(0, max)
    .map((b) => ({ id: b.id, title: b.title, author: b.author || null, genre: b.genre || null, fiction: b.fnf === 'F' ? true : b.fnf === 'NF' ? false : null }));
}
