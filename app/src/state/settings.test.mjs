// Self-check: which tab settings count as "different from the defaults" (the Tab Settings badge and chips).
// Run: node src/state/settings.test.mjs
import assert from 'node:assert/strict';
import { offDefaultKeys, tabDefaultsFrom, defaultFileSettings } from './settings.js';

const d = defaultFileSettings();
assert.deepEqual(offDefaultKeys(d, {}), [], 'a fresh tab differs in nothing');
assert.deepEqual(offDefaultKeys({ ...d, wpm: d.wpm + 50 }, {}), ['wpm'], 'a real change is reported');
// Retired avatar settings still sit in tabs saved before the avatars became one flat face. Nothing
// reads them and no control shows them, so they must not raise the badge or show as chips…
assert.deepEqual(offDefaultKeys({ ...d, faceCount: 3, artStyle: 'Neon', avatarHands: true }, {}), [], 'retired settings are not differences');
assert.deepEqual(offDefaultKeys(d, { faceCount: 2, artStyle: 'Flat', avatarHands: true }), [], '…nor when old new-tab defaults hold them');
assert.deepEqual(offDefaultKeys({ ...d, showEyes: true, faceStyles: ['Owl'] }, {}), [], 'the per-tab avatar switch and face moved app-wide: not differences either');
// …and "make this tab the default" must not carry them (or per-document progress) forward.
const carried = tabDefaultsFrom({ ...d, faceCount: 3, wordIndex: 99 });
assert.ok(!('faceCount' in carried) && !('wordIndex' in carried) && 'wpm' in carried);

// "Reset Tab to Default Settings" patches in tabDefaultsFrom(defaults): nothing that belongs to the
// book may be in it, or the reset erases it.
const reset = tabDefaultsFrom(d);
for (const k of ['rating', 'completions', 'tocEntries', 'skipRanges', 'goal', 'indexEntries', 'properNames', 'properNameSeed', 'notes', 'wordSwaps', 'tocReadStats', 'sourceChecks', 'dailyHistory', 'wordIndex', 'totalWords']) {
  assert.ok(!(k in reset), `${k} belongs to the book: a settings reset must not touch it`);
}

console.log('settings: all checks passed');
