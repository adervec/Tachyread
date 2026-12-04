// Self-check: avatar expression tiers are calibrated to REAL sustained reading speeds.
// Run: node src/engine/faceExpression.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { faceTier, faceExpression, lidPoints, mouthPath, FACE_STYLES, FACE_TIERS, FACE_TIER_LABELS, FACE_WPM_MAX } from './faceExpression.js';

// Bands: ascending, one label each, and the top is ATTAINABLE — a sustained pace a fast human
// reader actually holds, not the old 1000-wpm ceiling nobody reaches.
assert.equal(FACE_TIERS.length, 8);
assert.equal(FACE_TIER_LABELS.length, 8);
for (let i = 1; i < FACE_TIERS.length; i++) assert.ok(FACE_TIERS[i] > FACE_TIERS[i - 1], 'thresholds ascend');
assert.equal(FACE_WPM_MAX, 600, 'top tier is an exceptional-but-real sustained pace');
assert.ok(FACE_WPM_MAX <= 700, 'top tier stays inside human sustained reading');

// The meta-analytic average adult (~238 non-fiction / ~260 fiction) sits mid-scale, not near the
// bottom — the whole point of the recalibration.
assert.equal(faceTier(238), 2);
assert.equal(faceTier(260), 3, 'average adult reads at the middle tier');
assert.ok(faceTier(300) >= 3, 'a good reader is above average');
assert.equal(faceTier(400), 5);
assert.equal(faceTier(600), 7, 'top tier reachable at 600');
assert.equal(faceTier(5000), 7, 'absurd speeds just cap');
assert.equal(faceTier(0), 0);
assert.equal(faceTier(119), 0);
assert.equal(faceTier(120), 1, 'threshold is inclusive');

// Expression interpolates monotonically toward wide-awake: lids open, glow arrives at speed.
const slow = faceExpression(60);
const avg = faceExpression(260);
const fast = faceExpression(600);
assert.ok(slow.lidDroop > avg.lidDroop && avg.lidDroop > fast.lidDroop, 'lids open as pace climbs');
assert.equal(fast.lidDroop, 0);
assert.ok(fast.glow > 0 && slow.glow === 0, 'only real speed glows');
assert.ok(fast.browOff < slow.browOff, 'brows raise');
assert.ok(fast.mouthCtrl < slow.mouthCtrl, 'mouth curves into a smile');
assert.equal(faceExpression(700).tier, 7, 'past the top just holds the top expression');
assert.deepEqual(faceExpression(-5).iris, faceExpression(0).iris, 'negative wpm clamps to zero');
assert.equal(faceExpression(260).iris.length, 3);

// The face never scolds: at no pace does it frown or more than relax its lids.
for (let w = 0; w <= 700; w += 10) {
  const e = faceExpression(w);
  assert.ok(e.mouthCtrl <= 0, `no frown at ${w} wpm`);
  assert.ok(e.lidDroop <= 0.3, `eyes open at ${w} wpm`);
}
assert.ok(avg.mouthCtrl < 0, 'an ordinary pace is content');

// The drawn mouth: a smile's middle sits BELOW its corners (SVG y grows downwards).
const midY = (ctrl) => Number(mouthPath(ctrl).split(' ')[5]);
assert.ok(midY(-10) > 126, 'a smile curves down in the middle');
assert.equal(midY(0), 126, 'level mouth');

// The lid is a cap of the eye's circle: nothing when open, the whole eye when closed, never outside it.
const pts = (d) => lidPoints(50, 50, 10, d).split(' ').map((p) => p.split(',').map(Number));
for (const d of [0, 0.02, 0.2, 0.5, 0.72, 1]) {
  for (const [x, y] of pts(d)) assert.ok(Math.hypot(x - 50, y - 50) <= 10.06, `lid stays inside the eye at droop ${d}`);
  const ys = pts(d).map(([, y]) => y);
  assert.ok(Math.abs(Math.max(...ys) - (40 + 20 * d)) < 0.11, `lid edge at droop ${d}`);
}
assert.ok(new Set(lidPoints(50, 50, 10, 0).split(' ')).size === 1, 'an open lid is a single point');

// Every face on offer is drawn: FaceSVG's decor() has a case for each name (and for no other).
const drawn = [...fs.readFileSync(new URL('../components/FaceSVG.jsx', import.meta.url), 'utf8').matchAll(/case '([A-Za-z]+)':/g)].map((m) => m[1]);
assert.deepEqual([...drawn].sort(), [...FACE_STYLES].sort(), 'the style list and the drawn faces agree');
assert.equal(new Set(FACE_STYLES).size, FACE_STYLES.length, 'no face listed twice');

console.log('faceExpression: all checks passed');
