// Self-check: avatar mood — typing eye colour by consensus WPM tiers + idle drowsiness staging.
// Run: node src/features/avatarMood.test.mjs
import assert from 'node:assert/strict';
import { TYPING_EYE_TIERS, typingEyeColor, idleStage, paceForFace, avatarOn, avatarFace } from './avatarMood.js';

// The tier ladder mirrors the run tiers (Beginner … Exceptional), colours cold → hot.
assert.equal(typingEyeColor(0).tier, 'Beginner');
assert.equal(typingEyeColor(35).tier, 'Improving');
assert.equal(typingEyeColor(45).tier, 'Average');
assert.equal(typingEyeColor(60).tier, 'Proficient');
assert.equal(typingEyeColor(80).tier, 'Fast');
assert.equal(typingEyeColor(100).tier, 'Advanced');
assert.equal(typingEyeColor(150).tier, 'Exceptional');
assert.equal(typingEyeColor(110).tier, 'Exceptional', 'boundary lands on the higher tier');
assert.equal(typingEyeColor(-5).tier, 'Beginner');
assert.equal(typingEyeColor(NaN).tier, 'Beginner', 'garbage → floor tier');
// Every tier has a distinct colour.
assert.equal(new Set(TYPING_EYE_TIERS.map(([, c]) => c)).size, TYPING_EYE_TIERS.length);
assert.notEqual(typingEyeColor(20).color, typingEyeColor(120).color);

// Idle staging: awake while active, drowsy as the idle underline nearly drains, asleep on idle.
assert.equal(idleStage(1, false), 'awake');
assert.equal(idleStage(0.8, false), 'awake');
assert.equal(idleStage(0.3, false), 'drowsy');
assert.equal(idleStage(0.05, false), 'drowsy');
assert.equal(idleStage(0.9, true), 'asleep', 'idle wins regardless of fraction');
assert.equal(idleStage(null, false), 'awake', 'no fraction → awake');

// The pace the face shows: a voice is never graded, a set speed never lags, own-steam reading is measured.
assert.equal(paceForFace('listen', 140, 300), 260, 'listening: content, whatever the voice does');
assert.equal(paceForFace('speak', 95, 300), 260, 'reading aloud: content');
assert.equal(paceForFace('auto', 180, 450), 450, 'auto-play: the speed that is set, not the lagging average');
assert.equal(paceForFace('line', 320, 250), 320, 'own steam: the measured pace');
assert.equal(paceForFace('scroll', 0, 250), 250, 'no measurement yet: the set speed');
assert.equal(paceForFace('jump', 120, 250), 250, 'paused or navigating: the set speed, no decaying average');
assert.equal(paceForFace('idle', 0, 250), 250);
assert.equal(paceForFace(undefined, 0, undefined), 0, 'nothing known');

// One switch for every book: the app-wide choice wins once made; before that the book's own old setting counts.
assert.equal(avatarOn({ showAvatar: null }, { showEyes: true }), true, 'not chosen yet: the book’s old switch');
assert.equal(avatarOn({}, { showEyes: false }), false);
assert.equal(avatarOn({ showAvatar: false }, { showEyes: true }), false, 'chosen off: off in every book');
assert.equal(avatarOn({ showAvatar: true }, { showEyes: false }), true, 'chosen on: on in every book');
assert.equal(avatarOn(undefined, undefined), false);
assert.equal(avatarFace({ avatarFace: 'Owl' }, { faceStyles: ['Fox'] }), 'Owl');
assert.equal(avatarFace({ avatarFace: null }, { faceStyles: ['Fox', 'Cat'] }), 'Fox', 'not chosen yet: the book’s first face');
assert.equal(avatarFace({}, {}), 'Man');

// Own steam, with a usual pace known: the usual reads as average, faster brightens, and it is capped.
assert.equal(paceForFace('line', 180, 250, 180), 260, 'your usual pace is content, however slow the book');
assert.ok(paceForFace('line', 240, 250, 180) > 330, 'a third faster than usual is brisk');
assert.equal(paceForFace('line', 90, 250, 180), 130, 'half your usual');
assert.equal(paceForFace('line', 5000, 250, 180), 624, 'capped');
assert.equal(paceForFace('auto', 300, 450, 180), 450, 'the usual pace does not touch auto-play');
assert.equal(paceForFace('listen', 140, 300, 180), 260);

console.log('avatarMood: all checks passed');
