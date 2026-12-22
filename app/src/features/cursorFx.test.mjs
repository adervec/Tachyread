import assert from 'node:assert/strict';
import { cleanThemeCrosshair, guidePeriod, guideAt, cleanFx, fxOff, legacyFx, lockAxis, drift, rings, liveStarts, lensFilter, mix, FX_PRESETS, cleanBookCursor, TRAIL_STYLES } from './cursorFx.js';

// outside text: only known fields, numbers clamped, colours hex, glyphs short and markup-free
const dirty = cleanFx({ shape: '<svg onload=x>', color: 'red', size: 9999, extra: 1,
  trail: { style: 'lasers', axis: 'vertical', ms: 1e9, width: -4, color: '#ABCDEF', color2: 'url(x)', glyphs: '<b>✦ ✧\u0000</b>!!!!', gravity: 7 },
  aura: { style: 'spotlight', radius: 1e6, opacity: 5 }, pulse: 'x', lens: { style: 'heat', strength: 99 } });
assert.equal(dirty.shape, ''); assert.equal(dirty.color, '#ff5c5c'); assert.equal(dirty.size, 48); assert.equal(dirty.extra, undefined);
assert.deepEqual([dirty.trail.style, dirty.trail.axis, dirty.trail.ms, dirty.trail.width, dirty.trail.color, dirty.trail.color2, dirty.trail.gravity], ['off', 'vertical', 4000, 1, '#abcdef', '', 1]);
assert.equal(dirty.trail.glyphs, '<b>✦✧</b', 'eight characters at most; they are only ever drawn as text');
assert.deepEqual([dirty.aura.radius, dirty.aura.opacity, dirty.pulse.style, dirty.lens.strength], [320, 0.9, 'none', 1]);
assert.ok(fxOff(cleanFx(null)) && fxOff(cleanFx('x')) && !fxOff(dirty));
assert.deepEqual(cleanFx(cleanFx(dirty)), cleanFx(dirty), 'cleaning twice changes nothing');

// what tabs had before
assert.equal(legacyFx({ cursorTrail: 'fade', cursorTrailColor: '#00ff00', cursorTrailMs: 500 }).trail.style, 'dots');
assert.equal(legacyFx({ cursorTrail: 'seismograph' }).trail.style, 'seismograph');
assert.ok(fxOff(legacyFx({})));

// axis lock
const pts = [{ x: 1, y: 10 }, { x: 5, y: 20 }];
assert.deepEqual(lockAxis(pts, { x: 9, y: 30 }, 'horizontal').map((p) => [p.x, p.y]), [[1, 30], [5, 30]]);
assert.deepEqual(lockAxis(pts, { x: 9, y: 30 }, 'vertical').map((p) => [p.x, p.y]), [[9, 10], [9, 20]]);
assert.equal(lockAxis(pts, { x: 9, y: 30 }, 'free'), pts);
assert.equal(lockAxis(pts, null, 'vertical'), pts);

// particles: still at birth, rise with negative gravity, fall with positive
assert.deepEqual(drift({ x: 3, y: 4, seed: 0.3 }, 0, { spread: 10, gravity: 1 }), { x: 3, y: 4 });
assert.ok(drift({ x: 0, y: 0, seed: 0 }, 1000, { gravity: -1 }).y < 0);
assert.ok(drift({ x: 0, y: 0, seed: 0 }, 1000, { gravity: 1 }).y > 0);

// pulses
const pulse = { style: 'ripple', radius: 100 };
assert.equal(rings(0, [0], pulse)[0].alpha, 1);
assert.ok(rings(450, [0], pulse)[0].r > 50 && rings(450, [0], pulse)[0].r < 100);
assert.equal(rings(1000, [0], pulse).length, 0);
assert.equal(rings(200, [0], { style: 'beat', radius: 50 }).length, 2);
assert.equal(rings(400, [0], { style: 'radiate', radius: 50 }).length, 3);
assert.deepEqual(liveStarts([0, 5000], 5100), [5000]);

// lens
assert.equal(lensFilter({ style: 'none', strength: 1 }), '');
assert.equal(lensFilter({ style: 'ripple', strength: 0.5 }), 'url(#tr-lens)');
assert.equal(lensFilter({ style: 'heat', strength: 0.5 }, true, 'a1'), 'url(#a1)');
assert.match(lensFilter({ style: 'ripple', strength: 0.5 }, false), /^blur\(/);
assert.match(lensFilter({ style: 'frost', strength: 1 }), /^blur\(6\.0px\)$/);

// the guide crosses once per line's reading time
const gd = cleanFx({ guide: { style: 'comet', secs: 99, size: 0 } }).guide;
assert.deepEqual([gd.style, gd.secs, gd.size, gd.pace], ['comet', 30, 2, 'line']);
assert.equal(guidePeriod(gd, 4.2), 4.2); assert.equal(guidePeriod(gd, null), 30); assert.equal(guidePeriod({ ...gd, pace: 'fixed', secs: 2 }, 4.2), 2);
assert.equal(guideAt(1000, 4), 0.25); assert.equal(guideAt(5000, 4), 0.25);
assert.ok(!fxOff(cleanFx({ guide: { style: 'sweep' } })));
assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
assert.equal(mix('#123456', '', 0.5), '#123456');

// presets are valid looks that do something, and every trail style has one or is 'off'
assert.ok(FX_PRESETS.length >= 12 && FX_PRESETS.every((p) => !fxOff(p.fx) && p.name));
const used = new Set(FX_PRESETS.map((p) => p.fx.trail.style));
assert.deepEqual(TRAIL_STYLES.filter((s) => s !== 'off' && !used.has(s)), []);
assert.ok(FX_PRESETS.some((p) => p.fx.trail.axis === 'horizontal') && FX_PRESETS.some((p) => p.fx.trail.axis === 'vertical'));

// a book's cursor
assert.equal(cleanBookCursor({ name: 'Nothing', fx: {} }), null);
assert.equal(cleanBookCursor({ fx: { trail: { style: 'dots' } } }), null, 'a name is needed');
const bc = cleanBookCursor({ name: ' Sea  glass ', why: 'The voyage', bookId: 'x', fx: { color: '#59c2ff', trail: { style: 'bubbles' } } });
assert.deepEqual([bc.name, bc.why, bc.fx.trail.style, bc.bookId], ['Sea glass', 'The voyage', 'bubbles', undefined]);
// the theme's crosshair: shapes and emoji only
const xh = cleanThemeCrosshair({ opacity: 9, anim: { style: 'spin', secs: 999, evil: 1 }, fx: { blur: 99, onload: 'x' }, look: { guide: { style: 'wave' } },
  layers: [{ kind: 'image', src: 'https://example.com/a.png' }, { kind: 'shape', shape: 'nope', color: 'javascript:1', thickness: 99, html: '<i>' }, { kind: 'emoji', char: '⚓⚓⚓ <b>' }, {}, { kind: 'shape' }, { kind: 'shape' }] });
assert.deepEqual(xh.layers.map((l) => l.kind), ['shape', 'emoji'], 'image dropped, four layers looked at');
assert.deepEqual([xh.layers[0].shape, xh.layers[0].color, xh.layers[0].thickness, xh.layers[0].html], ['cross', '#ff5c5c', 12, undefined]);
assert.equal(xh.layers[1].char, '⚓');
assert.deepEqual([xh.opacity, xh.anim.style, xh.anim.secs, xh.anim.evil, xh.fx.blur, xh.fx.onload, xh.look.guide.style], [1, 'spin', 30, undefined, 12, undefined, 'wave']);
assert.equal(cleanThemeCrosshair({ layers: [{ kind: 'image', src: 'x' }] }), null);
assert.ok(cleanBookCursor({ name: 'Only a crosshair', fx: {}, crosshair: { layers: [{ kind: 'shape', shape: 'ring' }] } }).crosshair);
console.log('cursorFx ok');
