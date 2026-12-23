import { useEffect, useRef, useState } from 'react';
import { t, fmtNum } from '../i18n.js';

// Lightweight "is the app struggling?" readout. A single requestAnimationFrame loop times each
// frame; we report a smoothed FPS and the share of recent frames that ran long (jank). The cost
// is one timestamp per frame — negligible — and it surfaces the thing that actually hurts on a
// phone: dropped frames during scrolling / fast playback / face animation.
//
// Levels: ok (smooth) · warn (some dropped frames) · bad (sustained jank). Shown compactly in the
// status bar; tap/hover for the numbers. Hidden via the showPerfMeter setting.
const SAMPLE = 60;          // frames per rollup
const LONG_FRAME_MS = 1000 / 50; // > ~20ms (under 50fps) counts as a long frame

export default function PerfMonitor() {
  const [stat, setStat] = useState({ fps: 60, jank: 0, level: 'ok' });
  const ref = useRef({ last: 0, frames: 0, long: 0, acc: 0 });

  useEffect(() => {
    let raf = 0;
    let alive = true;
    function tick(ts) {
      if (!alive) return;
      const s = ref.current;
      if (s.last) {
        const dt = ts - s.last;
        s.acc += dt;
        s.frames += 1;
        if (dt > LONG_FRAME_MS) s.long += 1;
        if (s.frames >= SAMPLE) {
          const fps = Math.round(1000 / (s.acc / s.frames));
          const jank = s.long / s.frames;
          // Classify by the dropped-frame share, with FPS as a floor guard.
          let level = 'ok';
          if (jank > 0.5 || fps < 32) level = 'bad';
          else if (jank > 0.18 || fps < 50) level = 'warn';
          setStat({ fps: Math.min(fps, 120), jank, level });
          s.frames = 0; s.long = 0; s.acc = 0;
        }
      }
      s.last = ts;
      raf = requestAnimationFrame(tick);
    }
    // Pause measuring while the tab is hidden (rAF already throttles, but reset so we don't log a
    // giant gap as jank on resume).
    function onVis() {
      if (document.visibilityState === 'hidden') ref.current.last = 0;
    }
    document.addEventListener('visibilitychange', onVis);
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const pct = Math.round(stat.jank * 100);
  const title =
    stat.level === 'ok'
      ? t('Running smoothly — ~{fps} fps', { fps: stat.fps })
      : t('Working hard — ~{fps} fps, {pct}% of recent frames dropped', { fps: stat.fps, pct });
  return (
    <span className={`perf-meter perf-${stat.level}`} title={title} aria-label={title}>
      <span className="perf-dot" />
      <span className="perf-fps">{stat.fps}<span className="perf-unit">fps</span></span>
      {stat.level !== 'ok' && <span className="perf-load">· {t('{pct}% jank', { pct })}</span>}
    </span>
  );
}

// How much memory this tab's scripts hold, for the status bar. Only Chrome and Edge report it
// (performance.memory); elsewhere this draws nothing. It is the script heap only: voice models,
// audio and pictures live outside it, so the whole tab uses more than this.
// ponytail: the whole-tab figure (measureUserAgentSpecificMemory) needs cross-origin isolation,
// which would break the Google sign-in popup; switch to it if sync ever stops needing the popup.
export function MemMeter() {
  const [m, setM] = useState(null);
  useEffect(() => {
    const read = () => { const pm = performance.memory; if (pm?.jsHeapSizeLimit) setM({ used: pm.usedJSHeapSize, limit: pm.jsHeapSizeLimit }); };
    read();
    const timer = setInterval(read, 5000);
    return () => clearInterval(timer);
  }, []);
  if (!m) return null;
  const MB = 1048576, share = m.used / m.limit;
  const level = share > 0.8 ? 'bad' : share > 0.5 ? 'warn' : 'ok';
  const used = fmtNum(Math.round(m.used / MB), 0), limit = fmtNum(Math.round(m.limit / MB), 0);
  const title = t('Memory held by this tab’s scripts: {used} MB of the {limit} MB the browser allows. Voice models, audio and pictures are extra and not counted here.', { used, limit })
    + (level === 'ok' ? '' : ` ${t('Closing tabs you are not reading frees memory.')}`);
  return (
    <span className={`perf-meter perf-${level}`} title={title} aria-label={title}>
      <span className="perf-dot" />
      <span className="perf-fps">{used}<span className="perf-unit"> MB</span></span>
    </span>
  );
}
