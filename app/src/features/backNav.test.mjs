import assert from 'node:assert/strict';
import { overlayStep, addressOf } from './backNav.js';

assert.equal(overlayStep(undefined, 'stats'), 'push', 'opening adds one entry');
assert.equal(overlayStep('stats', 'help'), 'replace', 'swapping keeps one entry');
assert.equal(overlayStep('stats', null), 'back', 'closing by hand drops the entry');
assert.equal(overlayStep(undefined, null), null);
assert.equal(overlayStep('stats', 'stats'), null);
assert.deepEqual(addressOf('#/literary-journey/queue'), { kind: 'literary-journey', tab: 'queue' });
assert.deepEqual(addressOf('#/stats'), { kind: 'stats' });
assert.equal(addressOf('#/disclaimer'), null, 'only known panels open from an address');
assert.equal(addressOf('#challenge=abc'), null);
assert.equal(addressOf('#/stats/<img>'), null);
console.log('backNav ok');
