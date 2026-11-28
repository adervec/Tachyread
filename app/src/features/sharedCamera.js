// One front-camera stream for everything that watches the reader: the camera guards and eye
// gestures (webcamAttention.js), hand gestures, Eye Warmup's eye tracking and the Follow-my-voice
// video replay. They used to open the camera once each — up to four streams of one webcam, with
// its light flickering as features came and went. Every user now takes the same stream and gives
// it back; the camera closes when the last one has.
// ponytail: one fixed size (640×480) for all users; per-user sizes if a slow device ever needs 320×240.

let stream = null, opening = null, users = 0;
const openFront = () => navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });

// Take the camera (opening it if nobody has it). Every successful call is paired with releaseCamera().
export async function acquireCamera(open = openFront) {
  users++;
  try {
    // a camera that was unplugged or taken by another app leaves a dead stream behind: open afresh
    if (!stream || !stream.getVideoTracks().some((t) => t.readyState === 'live')) {
      opening ||= open();
      stream = await opening;
    }
    return stream;
  } catch (e) {
    users--;
    throw e;
  } finally { opening = null; }
}

// Give it back; the last user out stops the camera.
export function releaseCamera() {
  if (users > 0 && --users === 0 && stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}

export const cameraUsers = () => users;
