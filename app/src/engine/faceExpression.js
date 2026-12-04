// Procedural face expression model — ported from the original WPF app
// (GetFaceExpressionParams / GetFaceTier / ApplyFaceExpression). Faces react to the
// reader's effective WPM: lids open, brows raise/arch, the mouth curves into a smile,
// and the irises shift hue / gain glow as speed climbs through 8 tiers.

// The faces a reader can pick, in display order. Each has a case in FaceSVG's decor() (a name with
// no case would silently draw the Man: faceExpression.test.mjs checks the two stay in step).
export const FACE_STYLES = [
  'Man', 'Owl', 'Robot', 'Alien', 'Wizard', 'Cat', 'Baby', 'Skull', 'Panda', 'Frankenstein',
  'Vampire', 'Viking', 'Clown', 'Bunny', 'Dragon', 'Ninja',
  'Devil', 'Goblin', 'Pirate', 'Zombie', 'Pig', 'Bear', 'Fox', 'Mouse', 'Penguin', 'Astronaut',
  'Unicorn', 'Santa', 'Knight', 'Witch',
  'Frog', 'Lion', 'Koala', 'Tiger', 'Ghost', 'Elf', 'Chef', 'Cowboy', 'Professor', 'Grandma',
  'Pumpkin', 'Snowman',
];

// Shared eye geometry (FaceRefs constants in the WPF source).
export const RIG = Object.freeze({
  W: 130,
  H: 165,
  LCx: 37,
  RCx: 93,
  ECy: 82,
  ScR: 15, // sclera radius
  IrisR: 10,
  PupilR: 4.5,
  GlowR: 16,
  MaxOffset: 10 - 4.5, // 5.5px pupil travel
});

// Tier bands are calibrated to REAL sustained reading, not the old 1000-WPM fantasy scale:
// meta-analytic silent reading averages ~238 wpm for non-fiction and ~260 for fiction, with most
// adults between ~175 and ~300 (Brysbaert 2019). So "average" sits at 260, and the top tier is a
// genuinely exceptional — but attainable — 600 sustained, rather than a speed nobody holds.
export const FACE_TIERS = [0, 120, 200, 260, 330, 400, 500, 600];
export const FACE_TIER_LABELS = ['warming up', 'slow', 'building', 'average', 'brisk', 'fast', 'very fast', 'exceptional'];
// The WPM at which the face is fully lit — the Avatar Library preview slider ranges a bit past it.
export const FACE_WPM_MAX = FACE_TIERS[FACE_TIERS.length - 1];

// Keyframes: [wpm, lidDroop, browOff, browArch, mouthCtrl, [r,g,b], glowRadius]
// lidDroop 0=open..1=closed; browOff/Arch negative=raised; mouthCtrl negative=smile.
// The wpm anchors are the tier thresholds, so each tier lands on its own expression step.
const KF = [
// The face never scolds: below the average pace it is calm (eyes open, mouth level), at an ordinary
// pace it is content, and only speed adds to it. It used to half-close its eyes and frown at anything
// under ~260 wpm, which is most reading, all listening and all reading aloud.
  [FACE_TIERS[0], 0.26, +1, 0, 0, [110, 95, 60], 0],
  [FACE_TIERS[1], 0.23, +1, 0, -1, [120, 105, 65], 0],
  [FACE_TIERS[2], 0.19, 0, 0, -2, [110, 115, 75], 0],
  [FACE_TIERS[3], 0.15, 0, 0, -3, [90, 115, 85], 0],
  [FACE_TIERS[4], 0.07, -5, -3, -6, [190, 140, 30], 0],
  [FACE_TIERS[5], 0.02, -9, -5, -10, [70, 190, 90], 2],
  [FACE_TIERS[6], 0.0, -12, -6, -13, [66, 165, 245], 6],
  [FACE_TIERS[7], 0.0, -14, -7, -15, [66, 165, 245], 6],
];

export function faceTier(wpm) {
  for (let t = FACE_TIERS.length - 1; t > 0; t--) if (wpm >= FACE_TIERS[t]) return t;
  return 0;
}

const lerp = (a, b, t) => a + (b - a) * t;
const rgbStr = ([r, g, b]) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

// Interpolate the expression params for a given WPM.
export function faceExpression(wpm) {
  wpm = Math.max(0, wpm || 0);
  const tier = faceTier(wpm);
  const last = KF[KF.length - 1];
  if (wpm >= last[0]) {
    return { lidDroop: last[1], browOff: last[2], browArch: last[3], mouthCtrl: last[4], iris: last[5], glow: last[6], tier };
  }
  for (let i = 1; i < KF.length; i++) {
    if (wpm <= KF[i][0]) {
      const a = KF[i - 1];
      const b = KF[i];
      const t = (wpm - a[0]) / (b[0] - a[0]);
      return {
        lidDroop: lerp(a[1], b[1], t),
        browOff: lerp(a[2], b[2], t),
        browArch: lerp(a[3], b[3], t),
        mouthCtrl: lerp(a[4], b[4], t),
        iris: [lerp(a[5][0], b[5][0], t), lerp(a[5][1], b[5][1], t), lerp(a[5][2], b[5][2], t)],
        glow: lerp(a[6], b[6], t),
        tier,
      };
    }
  }
  const f = KF[0];
  return { lidDroop: f[1], browOff: f[2], browArch: f[3], mouthCtrl: f[4], iris: f[5], glow: f[6], tier: 0 };
}

// SVG eyelid polygon points: the part of the eye's circle above the lid edge. droop 0 = open (an
// empty cap), 1 = closed (the whole eye). The old shape always began at the eye's equator, so an open
// lid folded over itself and painted a square round the eye.
export function lidPoints(cx, cy, r, droop) {
  const a0 = Math.asin(1 - 2 * Math.max(0, Math.min(1, droop))); // where the lid edge meets the circle
  const N = 16;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / N;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy - r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

// Brow polyline points. side: 'L' uses 18/37/55, 'R' uses 75/93/112.
export function browPoints(side, browOff, browArch) {
  const base = side === 'L' ? [18, 37, 55] : [75, 93, 112];
  return [
    [base[0], 62 + browOff],
    [base[1], 58 + browOff + browArch],
    [base[2], 62 + browOff],
  ]
    .map((p) => `${p[0]},${p[1].toFixed(1)}`)
    .join(' ');
}

// Mouth cubic bezier path (mirrors the WPF BezierSegment driven by MouthCtrl).
// A negative mouthCtrl is a smile, and SVG's y grows downwards, so the curve's middle goes DOWN for
// it (this added mouthCtrl, which drew every fast reader a frown).
export function mouthPath(mouthCtrl) {
  const y = 126 - mouthCtrl;
  return `M 42 126 C 55 ${y.toFixed(1)} 75 ${y.toFixed(1)} 88 126`;
}

export const irisColor = rgbStr;
