// Avatar mood helpers: the typing-screen eye colour graded by consensus typing-speed standards
// (the same net-WPM bands as the run tiers: <30 beginner … 110+ exceptional), and the idle
// drowsiness staging (awake → drowsy as idle approaches → asleep). Pure — see avatarMood.test.mjs.

import { FACE_TIERS } from '../engine/faceExpression.js';

// Cold → hot as the net WPM climbs the consensus ladder. Each band: [floor, colour, tier label].
export const TYPING_EYE_TIERS = [
  [110, '#ff5c5c', 'Exceptional'],
  [90, '#ffd54f', 'Advanced'],
  [70, '#b58cff', 'Fast'],
  [50, '#3a86ff', 'Proficient'],
  [40, '#4fd8ff', 'Average'],
  [30, '#7ee2a0', 'Improving'],
  [0, '#9aa0a6', 'Beginner'],
];

export function typingEyeColor(netWpm) {
  const w = Math.max(0, Number(netWpm) || 0);
  const [, color, tier] = TYPING_EYE_TIERS.find(([floor]) => w >= floor) || TYPING_EYE_TIERS.at(-1);
  return { color, tier };
}

// Is the avatar on, and which face is it? One choice for every book on this device (the app-wide
// preferences showAvatar / avatarFace). Until the reader first makes that choice, the book's own old
// per-tab setting still counts, so nobody's avatar disappears with the update.
export const avatarOn = (global, tabSettings) => global?.showAvatar ?? !!tabSettings?.showEyes;
export const avatarFace = (global, tabSettings) => global?.avatarFace || (tabSettings?.faceStyles || [])[0] || 'Man';

// The pace the face should show for what the reader is doing (a reading-mode id). It never grades a
// voice and never lags behind a speed the reader has just set:
//   listening to read-aloud, or reading aloud to the app → the "average" pace: content, not judged;
//   reading under your own steam (word, line, paragraph, page, scroll) → the measured pace, judged
//     against YOUR usual pace in this book when one is known: your usual reads as "average"
//     (content), faster than usual brightens it. A slow, dense book then looks as normal as a quick one;
//   everything else (auto-play, paused, navigating, idle) → the speed that is set.
// ponytail: "usual" is the tracker's lifetime pace for the book, which also holds auto-play minutes;
// keep a self-paced-only figure in the tracker if that blend ever misleads.
const SELF_PACED = new Set(['word', 'line', 'para', 'page', 'scroll']);
export function paceForFace(mode, recentWpm, setWpm, usualWpm = 0) {
  if (mode === 'listen' || mode === 'speak') return FACE_TIERS[3];
  if (!SELF_PACED.has(mode) || !recentWpm) return setWpm || 0;
  if (!(usualWpm > 0)) return recentWpm;
  return Math.round(FACE_TIERS[3] * Math.max(0.4, Math.min(2.4, recentWpm / usualWpm)));
}

// Idle staging from the mode detector's idle fraction (0 = fully active, 1 = idle): the avatar is
// awake, then visibly DROWSY as idle approaches (eyelids droop, head nods), then ASLEEP once idle
// lands (zzz).
export function idleStage(idleFrac, isIdle) {
  if (isIdle) return 'asleep';
  if (idleFrac == null) return 'awake'; // no decay showing = fully active
  const f = Number(idleFrac);
  if (Number.isFinite(f) && f <= 0.35) return 'drowsy'; // the underline is nearly drained
  return 'awake';
}
