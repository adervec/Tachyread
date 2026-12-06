import Avatar from './Avatar.jsx';
import ReadingStats from './ReadingStats.jsx';
import { useLineSweep } from './useLineSweep.js';
import { useApp } from '../state/AppContext.jsx';
import { paceForFace } from '../features/avatarMood.js';
import { FACE_TIER_LABELS, faceTier } from '../engine/faceExpression.js';
import { MODES } from '../engine/readingMode.js';
import { t, fmtNum } from '../i18n.js';

// Desktop dock: the animated reader AVATAR and/or the live reading stats, each shown independently
// (showFaces / showStats). On mobile these both float as separate draggable popups instead — see
// FloatingFace / FloatingStats. `avatar` carries the face and its live state (reading mode,
// drowsiness stage, reading aloud); whether it is on at all is the caller's showFaces.
// i18n-keys: warming up | slow | building | average | brisk | fast | very fast | exceptional
export default function DashboardPane({ tab, dock = false, showFaces = true, showStats = true, autoStopAt = 0, avatar = null }) {
  const { state } = useApp();
  const { settings, doc } = tab;
  const idx = settings.wordIndex;

  const recent = (tab.tracker && tab.tracker.recentWpm()) || 0;
  const wpm = recent || settings.wpm; // the pace of the eye sweep
  // Sweeps the eyes along the line in line-at-a-time modes (line/page) instead of snapping; in
  // scroll-to-read the eyes read along continuously at the live pace (the index freezes on dwells).
  const lineProgress = useLineSweep(doc, idx, wpm, {
    scroll: !!state.global.scrollAdvances,
    getWpm: tab.tracker ? () => tab.tracker.recentWpm() : undefined,
  });

  // What the face is showing, in words, for a hover: asleep and the two voice modes by name (their
  // pace is not what the face shows), otherwise the pace and the tier it falls in.
  const faceWpm = paceForFace(avatar?.activity, recent, settings.wpm, tab.tracker ? tab.tracker.lifetimeWpm() : 0);
  const stage = avatar?.stage || 'awake';
  const voice = avatar?.activity === 'listen' || avatar?.activity === 'speak';
  const says = stage === 'asleep' ? MODES.idle.label : voice ? MODES[avatar.activity].label
    : `${fmtNum(recent || settings.wpm, 0)} WPM · ${t(FACE_TIER_LABELS[faceTier(faceWpm)])}`;

  return (
    <div className={`dashboard-pane${dock ? ' dock' : ''}`}>
      {showFaces && (
        <div className="rsvp-faces" title={says}>
          <Avatar
            wpm={faceWpm}
            lineProgress={lineProgress}
            faceStyle={avatar?.face || 'Man'}
            size={120}
            stage={stage}
            speaking={!!avatar?.speaking}
          />
        </div>
      )}
      {showStats && <ReadingStats tab={tab} autoStopAt={autoStopAt} />}
    </div>
  );
}
