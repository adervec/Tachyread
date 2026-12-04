import Avatar from './Avatar.jsx';
import ReadingStats from './ReadingStats.jsx';
import { useLineSweep } from './useLineSweep.js';
import { useApp } from '../state/AppContext.jsx';
import { paceForFace } from '../features/avatarMood.js';

// Desktop dock: the animated reader AVATAR and/or the live reading stats, each shown independently
// (showFaces / showStats). On mobile these both float as separate draggable popups instead — see
// FloatingFace / FloatingStats. `avatar` carries the live state (reading mode, drowsiness stage,
// reading aloud).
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

  return (
    <div className={`dashboard-pane${dock ? ' dock' : ''}`}>
      {showFaces && settings.showEyes && (
        <div className="rsvp-faces">
          <Avatar
            wpm={paceForFace(avatar?.activity, recent, settings.wpm)}
            lineProgress={lineProgress}
            faceStyle={(settings.faceStyles || [])[0] || 'Man'}
            size={72}
            stage={avatar?.stage || 'awake'}
            speaking={!!avatar?.speaking}
          />
        </div>
      )}
      {showStats && <ReadingStats tab={tab} autoStopAt={autoStopAt} />}
    </div>
  );
}
