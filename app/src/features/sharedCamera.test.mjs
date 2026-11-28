import assert from 'node:assert/strict';
import { acquireCamera, releaseCamera, cameraUsers } from './sharedCamera.js';

let opened = 0;
const fake = () => { opened++; const tr = { readyState: 'live', stop() { tr.readyState = 'ended'; } }; return Promise.resolve({ stopped: () => tr.readyState === 'ended', track: tr, getTracks: () => [tr], getVideoTracks: () => [tr] }); };

// Two users asking at the same moment open ONE camera and get the same stream.
const [a, b] = await Promise.all([acquireCamera(fake), acquireCamera(fake)]);
assert.equal(opened, 1); assert.equal(a, b); assert.equal(cameraUsers(), 2);
// A third joins the stream that is already open.
assert.equal(await acquireCamera(fake), a); assert.equal(opened, 1);
// The camera stays on until the last user gives it back.
releaseCamera(); releaseCamera();
assert.equal(a.stopped(), false, 'still one user');
releaseCamera();
assert.equal(a.stopped(), true, 'last one out stops the camera'); assert.equal(cameraUsers(), 0);
releaseCamera(); assert.equal(cameraUsers(), 0, 'an extra release is harmless');
// Next user gets a fresh camera.
const c = await acquireCamera(fake);
assert.notEqual(c, a); assert.equal(opened, 2);
// The camera died under a user (unplugged): the next one to ask gets a new one.
c.track.readyState = 'ended';
const d = await acquireCamera(fake);
assert.notEqual(d, c); assert.equal(opened, 3);
releaseCamera(); releaseCamera();
// A refused camera leaves no phantom user behind.
await assert.rejects(acquireCamera(() => Promise.reject(new Error('denied'))));
assert.equal(cameraUsers(), 0);
console.log('sharedCamera: all cases pass');
