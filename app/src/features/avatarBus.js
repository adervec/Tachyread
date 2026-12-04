// Tiny event bus for the avatar's emoji badge: App publishes biometric moments (a detected hand
// gesture, the scroll joystick, a clap, a voice command) as { emoji, ts } and every mounted Avatar
// shows the emoji beside its face — no React plumbing through five component layers for a 1.5s
// flourish. (The names say "hand pose" because floating hands used to act these out.)
const subs = new Set();

export function publishHandPose(pose) {
  for (const fn of subs) { try { fn(pose); } catch { /* a dead subscriber never blocks the rest */ } }
}
export function subscribeHandPose(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
