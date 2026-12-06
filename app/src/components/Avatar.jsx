import { useEffect, useRef, useState } from 'react';
import FaceSVG from './FaceSVG.jsx';
import { subscribeHandPose } from '../features/avatarBus.js';
import { FACE_WPM_MAX } from '../engine/faceExpression.js';

// An AVATAR = a reader face (FaceSVG: pace, gaze, drowsiness, a talking mouth) plus two small acts
// around it: the emoji that pops up the moment a biometric control fires (a detected 👍, the scroll
// joystick, a clap, a voice command: features/avatarBus.js), and the zzz while it sleeps. A moment
// published with cheer: true (a goal reached, a book finished, the reader back at the screen) also
// lights the face up to its brightest for as long as the emoji shows.
// Display only.
//
// Props: the FaceSVG props. stage is 'awake' | 'drowsy' | 'asleep'; speaking = the app is reading
// aloud; irisOverride = the typing screen's eye colour.
export default function Avatar({
  wpm = 0, lineProgress = 0.5, faceStyle = 'Man', size = 72,
  stage = 'awake', speaking = false, irisOverride = null,
}) {
  // The last published moment shows beside the face for ~1.6s.
  const [pose, setPose] = useState(null); // { emoji, ts, cheer? }
  const poseTimer = useRef(0);
  useEffect(() => {
    const off = subscribeHandPose((p) => {
      setPose(p);
      clearTimeout(poseTimer.current);
      poseTimer.current = setTimeout(() => setPose(null), p?.cheer ? 2800 : 1600);
    });
    return () => { off(); clearTimeout(poseTimer.current); };
  }, []);

  return (
    <div className="avatar" style={{ position: 'relative' }}>
      <FaceSVG wpm={pose?.cheer ? FACE_WPM_MAX : wpm} lineProgress={lineProgress} faceStyle={faceStyle} size={size} stage={stage} speaking={speaking} irisOverride={irisOverride} />
      {pose && <span className="av-badge" key={pose.ts} style={{ fontSize: Math.round(size * 0.3) }} aria-hidden="true">{pose.emoji}</span>}
      {stage === 'asleep' && (
        <span className="av-sleep" style={{ fontSize: Math.round(size * 0.2) }} aria-hidden="true">
          <span className="av-zzz">z<span>z</span><span>Z</span></span>
        </span>
      )}
    </div>
  );
}
