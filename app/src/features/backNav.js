// Back (Android's gesture, the browser's button) closes the open dialog or panel instead of leaving
// the app, and a panel has an address (#/stats) that a reload or a home-screen shortcut lands on
// (house standard 39).
// ponytail: ONE history entry stands for "something is open", however many layers there are, and a
// panel's inner tabs have no address of their own. Give each layer an entry if Back should step
// through them.

// What to do to the history so it matches what is open. `here` is the overlay the current history
// entry stands for (history.state.trOverlay), `overlay` is what the app has open now.
export function overlayStep(here, overlay) {
  if (overlay && !here) return 'push';
  if (overlay && here !== overlay) return 'replace';
  if (!overlay && here) return 'back';
  return null;
}

// Panels that open without a document and without arguments: safe to open from an address.
export const ADDRESSABLE = new Set(['literary-journey', 'stats', 'help', 'audiobook', 'typing-progress', 'data', 'app-settings', 'vocab']);

// '#/literary-journey/queue' → { kind, tab }; anything else → null (the hash is outside text).
export function addressOf(hash) {
  const m = /^#\/([a-z-]{1,40})(?:\/([a-z-]{1,40}))?$/.exec(String(hash || ''));
  return m && ADDRESSABLE.has(m[1]) ? { kind: m[1], ...(m[2] ? { tab: m[2] } : {}) } : null;
}
