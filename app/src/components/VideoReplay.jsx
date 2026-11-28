import { useEffect, useRef, useState } from 'react';
import { trimSegments, totalMs } from '../features/videoRing.js';
import { t } from '../i18n.js';
import { acquireCamera, releaseCamera } from '../features/sharedCamera.js';

// Camera replay for reading aloud: the last few minutes of you (picture + sound) in memory only, as
// SEG_MS segments with the oldest dropped. ▶ Watch plays them back to back (recording pauses);
// 💾 Save downloads them as numbered .webm files. Nothing reaches disk otherwise.
const SEG_MS = 15000;
// ponytail: module-level so closing the reading-aloud card keeps what was recorded; reload clears it.
let segs = [];

const pickMime = () => ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export default function VideoReplay({ mins, hideLive = false }) {
  const [kept, setKept] = useState(() => totalMs(segs));
  const [err, setErr] = useState('');
  const [play, setPlay] = useState(null); // { urls, i } while watching
  const keepRef = useRef(mins * 60000);
  const ctl = useRef({}); // { pause, resume } from the recorder effect
  const segStart = useRef(0); // when the segment in progress began (0 = not recording)
  const liveRef = useRef(null);

  useEffect(() => {
    keepRef.current = mins * 60000;
    segs = trimSegments(segs, keepRef.current);
    setKept(totalMs(segs));
  }, [mins]);

  useEffect(() => {
    let stream, rec, timer, dead = false, paused = false;
    let cam = null, mic = null;
    const stop = () => { mic?.getTracks().forEach((tr) => tr.stop()); mic = null; if (cam) { releaseCamera(); cam = null; } };
    const mime = pickMime();
    const start = () => {
      if (dead || paused || !stream) return;
      const chunks = [];
      const t0 = Date.now();
      segStart.current = t0;
      rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1_000_000 });
      rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      rec.onstop = () => {
        clearTimeout(timer);
        segStart.current = 0;
        if (chunks.length) segs = trimSegments([...segs, { blob: new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }), ms: Date.now() - t0, at: t0 }], keepRef.current);
        if (!dead) setKept(totalMs(segs));
        rec.onstopped?.(); rec.onstopped = null;
        start();
      };
      rec.start(1000); // 1 s chunks: some Chrome builds hand back an empty file without a timeslice
      timer = setTimeout(() => rec.state === 'recording' && rec.stop(), SEG_MS);
    };
    // Close off the segment in progress (so Watch includes the last seconds) and hold recording.
    ctl.current.pause = () => new Promise((res) => {
      paused = true;
      if (rec?.state === 'recording') { rec.onstopped = res; rec.stop(); } else res();
    });
    ctl.current.resume = () => { paused = false; if (rec?.state !== 'recording') start(); };
    (async () => {
      try {
        // the picture is the shared camera (one stream for every feature); the sound is our own mic
        cam = await acquireCamera();
        if (dead) { releaseCamera(); cam = null; return; }
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (dead) { stop(); return; }
        stream = new MediaStream([...cam.getVideoTracks(), ...mic.getAudioTracks()]);
        // A recorder started before the camera's first frame can come back empty — wait for one.
        const v = liveRef.current;
        if (v) {
          v.srcObject = stream;
          v.play().catch(() => {});
          if (v.readyState < 2) await new Promise((r) => { v.addEventListener('loadeddata', r, { once: true }); setTimeout(r, 3000); });
        }
        start();
      } catch (e) {
        setErr(e?.name === 'NotAllowedError' ? t('Camera blocked — allow it for this site to record video.') : t('No camera: {error}', { error: e?.message || e }));
      }
    })();
    return () => {
      dead = true;
      clearTimeout(timer);
      if (rec?.state === 'recording') rec.stop(); // its onstop still keeps the final segment
      stop();
    };
  }, []);

  // Tick the counter each second: finished segments + the one being recorded, up to the window.
  useEffect(() => {
    const id = setInterval(() => setKept(Math.min(keepRef.current, totalMs(segs) + (segStart.current ? Date.now() - segStart.current : 0))), 1000);
    return () => clearInterval(id);
  }, []);

  const watch = async () => {
    await ctl.current.pause?.();
    if (!segs.length) { ctl.current.resume?.(); return; }
    setPlay({ urls: segs.map((s) => URL.createObjectURL(s.blob)), i: 0 });
  };
  const stopWatching = () => {
    play?.urls.forEach((u) => URL.revokeObjectURL(u));
    setPlay(null);
    ctl.current.resume?.();
  };
  const save = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const ext = (segs[0]?.blob.type || '').includes('mp4') ? 'mp4' : 'webm';
    segs.forEach((s, i) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(s.blob);
      a.download = `reading-aloud-video-${stamp}-${String(i + 1).padStart(2, '0')}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });
  };

  if (err) return <div className="vf-note">{err}</div>;
  return (
    <div className="vf-video">
      {/* tiny live mirror so you know the camera is framing you; muted (no echo). Hidden while the
          Biometric Control Feed already shows the camera: one picture on screen, not two. */}
      <video ref={liveRef} className="vf-live" autoPlay muted playsInline hidden={!!play || hideLive} aria-label={t('Live camera')} />
      <span title={t.n('Your last {n} minute of video, memory only, oldest dropped (in {secs} s pieces)', 'Your last {n} minutes of video, memory only, oldest dropped (in {secs} s pieces)', mins, { secs: SEG_MS / 1000 })}>📹 {t('last {time} kept', { time: fmt(kept) })}</span>
      {!play && <button type="button" className="vf-btn" disabled={!kept} onClick={watch} title={t('Watch the last few minutes (recording pauses while you watch)')}>▶ {t('Watch')}</button>}
      {!play && kept > 0 && <button type="button" className="vf-btn" onClick={save} title={t.n('Save as {n} video file — one per {secs} s piece', 'Save as {n} video files — one per {secs} s piece', segs.length, { secs: SEG_MS / 1000 })}>💾 {t('Save')}</button>}
      {play && (
        <>
          <button type="button" className="vf-btn" onClick={stopWatching}>■ {t('Done')}</button>
          <span className="vf-dim">{t('part {n}/{total}', { n: play.i + 1, total: play.urls.length })}</span>

          <video key={play.i} className="vf-playback" src={play.urls[play.i]} autoPlay controls playsInline
            onEnded={() => (play.i + 1 < play.urls.length ? setPlay({ ...play, i: play.i + 1 }) : stopWatching())} />
        </>
      )}
    </div>
  );
}
