import { useContext, useEffect, useRef, useState } from 'react';
import Dialog, { SettingsNav } from './Dialog.jsx';
import { DEFAULT_GESTURES, GESTURE_INFO, HELD_GESTURES, DEFAULT_HOLD_MS, HOLD_MIN_MS, HOLD_MAX_MS, clampHoldMs } from '../features/handGestures.js';
import { COMMANDS, DEFAULT_GESTURE_MAP, DEFAULT_VOICE_COMMANDS, DEFAULT_CLAP_MAP, parseSetWpm, setWpmCommandId } from '../features/commandRegistry.js';
import { stepLabel } from '../features/triggerSequences.js';
import { EYE_KINDS, GAZE_KINDS, FACE_KINDS, ALL_KINDS, validateEyeMappings, kindFloorMs, DELIBERATE_MS, MAX_HOLD_MS } from '../features/eyeGestures.js';
import { holdScrollRows, clampHoldSecs, HOLD_SCROLL_MIN_SECS, HOLD_SCROLL_MAX_SECS } from '../features/holdScroll.js';
import { checkBioProfile } from '../features/bioProfileCheck.js';
import { EYE_FX_STYLES, DEFAULT_EYE_FX } from '../features/eyeFx.js';
import FilterControls from '../components/FilterControls.jsx';
import { createEyeCue } from '../features/eyeCue.js';
import ProfilesBar from '../components/ProfilesBar.jsx';
import DeviceInfo from '../components/DeviceInfo.jsx';

// Every global key this dialog owns — a biometric "profile" snapshots and restores exactly these,
// so you can keep a "desk webcam", a "couch, gestures only", or a "quiet, eye-gestures" setup and
// switch between them. Calibration (hand rest heights, blink threshold) travels with the profile
// since it's part of a physical setup.
const BIO_PROFILE_KEYS = [
  'webcamAttention', 'webcamDoze', 'webcamAwayAlarm', 'webcamAwayAlarmSec', 'webcamEscalatingAlarm',
  'webcamDistanceNudge', 'webcamFocusStats', 'webcamPreview', 'webcamCalib', 'mobileCamera',
  'handGestures', 'handGestureSet', 'handCalib', 'gestureMap', 'gestureHands', 'handHoldMs', 'holdPauseGesture',
  'holdScroll', 'voiceCommands', 'clapMap', 'clapOff', 'audioCtrlMode', 'triggerSeqs', 'eyeGestures',
  'camEyeFx', 'camFilter',
];
function captureBioProfile(g) {
  const out = {};
  for (const k of BIO_PROFILE_KEYS) if (g[k] !== undefined) out[k] = g[k];
  return out;
}
import { createRecognizer, speechRecognitionSupported } from '../features/speechRecognition.js';
import { getLanguage } from '../state/languages.js';
import { t } from '../i18n.js';

// One page for every hands-free control: camera attention guards, hand gestures + their command
// mapping, and voice/clap commands with custom, recordable trigger phrases. Replaces the old separate
// "Camera & Gestures" dialog and the Audio Settings "Hands-free" section.
function Field({ label, children }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      <div>{children}</div>
    </div>
  );
}

// A <select> of every reader command (plus an "unassigned" option). Value is a commandId — including
// the parametric `setWpm:<n>` (choose "Set specific WPM…" and a number input appears beside it).
function CommandSelect({ value, onChange, disabled }) {
  const setWpm = parseSetWpm(value);
  return (
    <span className="cmd-select">
      <select
        value={setWpm != null ? '__setwpm' : (value ?? '')}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === '__setwpm' ? setWpmCommandId(setWpm ?? 300) : e.target.value)}
      >
        <option value="">{t('— none —')}</option>
        <option value="__setwpm">🎯 {t('Set specific WPM…')}</option>
        {COMMANDS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
      </select>
      {setWpm != null && (
        <input
          type="number" min={50} max={2000} step={25} className="cmd-wpm" disabled={disabled}
          value={setWpm}
          onChange={(e) => onChange(setWpmCommandId(e.target.value))}
          title={t('Target reading speed for this trigger')}
        />
      )}
    </span>
  );
}

export default function BiometricControlsDialog({ global, onPatch, onCalibrate, onCalibrateHand, isCompact = false, hold = null, onClose }) {
  const [g, setG] = useState(global);
  function patch(p) { setG({ ...g, ...p }); onPatch(p); }

  // Eye gestures: rows live in global.eyeGestures. Validation runs on every edit so overlapping or
  // natural-blink-range windows are called out (and block arming) before they can misfire.
  const eye = g.eyeGestures || {};
  const eyeRows = eye.rows || [];
  const eyeProblems = validateEyeMappings(eyeRows);
  const eyeOk = eyeProblems.every((p) => p.level !== 'error');
  const patchEye = (p) => patch({ eyeGestures: { ...eye, ...p } });
  const setEyeRows = (rows) => {
    // Never leave the feature armed with a broken set — turn it off with the same edit.
    const stillOk = validateEyeMappings(rows).every((p) => p.level !== 'error');
    patchEye({ rows, ...(stillOk ? {} : { on: false }) });
  };
  const cueRef = useRef(null);
  if (!cueRef.current) cueRef.current = createEyeCue();
  useEffect(() => () => cueRef.current?.close(), []);

  const gestureMap = { ...DEFAULT_GESTURE_MAP, ...(g.gestureMap || {}) };
  const clapMap = { ...DEFAULT_CLAP_MAP, ...(g.clapMap || {}) };
  const voiceRows = g.voiceCommands?.length ? g.voiceCommands : DEFAULT_VOICE_COMMANDS;
  const rowsRef = useRef(voiceRows);
  rowsRef.current = voiceRows;

  // Record a trigger phrase: capture exactly what the recognizer hears once and save it into a row.
  // Four parts, one on screen at a time (the whole dialog was ~130 controls in one scroll). While
  // "Find a setting" has text in it, all four show, so the search covers the whole section.
  const [part, setPart] = useState('camera');
  const finding = !!useContext(SettingsNav)?.query;
  const show = (p) => finding || part === p;
  const [recIdx, setRecIdx] = useState(-1);
  const [recErr, setRecErr] = useState('');
  const recRef = useRef(null);
  function stopRec() { try { recRef.current?.stop(); } catch { /* ignore */ } recRef.current = null; setRecIdx(-1); }
  useEffect(() => () => stopRec(), []);
  function recordPhrase(idx) {
    if (recIdx >= 0) { stopRec(); return; }
    if (!speechRecognitionSupported()) { setRecErr(t('Voice recording needs a Chromium browser with microphone access.')); return; }
    setRecErr('');
    const rec = createRecognizer({
      lang: getLanguage(g.language || 'en').bcp,
      continuous: false,
      interimResults: false,
      onResult: ({ transcript, isFinal }) => {
        if (!isFinal) return;
        const phrase = (transcript || '').toLowerCase().trim();
        if (phrase) patch({ voiceCommands: rowsRef.current.map((r, i) => (i === idx ? { ...r, phrase } : r)) });
        stopRec();
      },
      onError: () => stopRec(),
    });
    if (!rec) { setRecErr(t('Speech recognition is unavailable.')); return; }
    recRef.current = rec;
    setRecIdx(idx);
    try { rec.start(); } catch { stopRec(); }
  }

  const setRows = (rows) => patch({ voiceCommands: rows });

  // Whole-profile conflict / overlap check, live on every edit — the per-row eye validation still
  // shows inline; this catches the CROSS-feature fights (hold-scroll vs mappings, phrase overlaps,
  // shadowed sequences, confusable poses).
  const profileFlags = checkBioProfile(g);
  const hsRows = holdScrollRows(g.holdScroll);
  const patchHoldScroll = (dir, p) => patch({ holdScroll: hsRows.map((r) => (r.dir === dir ? { ...r, ...p } : r)) });

  return (
    <Dialog title={t('Biometric Controls')} onClose={onClose} width={600} buttons={<button onClick={onClose}>{t('Close')}</button>}>
      <DeviceInfo note={t('Your camera, calibration and gesture/voice/eye mappings are specific to this device — they’re tuned to its screen and camera and don’t sync.')} />
      <ProfilesBar
        kind="bio"
        profiles={g.settingsProfiles}
        onChange={(p) => patch({ settingsProfiles: p })}
        capture={() => captureBioProfile(g)}
        apply={(data) => patch({ ...data })}
      />
      <div className={`bio-check${profileFlags.some((f) => f.level === 'error') ? ' has-error' : profileFlags.length ? ' has-warn' : ''}`}>
        <div className="bio-check-head">🩺 {t('Profile check')}</div>
        {profileFlags.length === 0
          ? <p className="settings-note" style={{ margin: 0 }}>✓ {t('No conflicts or overlaps in this setup.')}</p>
          : profileFlags.map((f, i) => (
            <div key={i} className={`bio-check-flag ${f.level}`}>
              {f.level === 'error' ? '⛔' : f.level === 'warn' ? '⚠' : 'ℹ'} {f.message}
            </div>
          ))}
      </div>
      <Field label={t('Front camera on phones & tablets')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.mobileCamera} onChange={(e) => patch({ mobileCamera: e.target.checked })} />
          {t('Let the camera features below run on a small screen too')}
        </label>
      </Field>
      <p className="settings-note" style={{ marginTop: 0 }}>
        {g.mobileCamera
          ? `📱 ${t('Camera features are enabled on mobile. They are battery- and CPU-heavy, and a hand-held phone rarely faces you squarely — if reading gets sluggish or warm, turn this back off.')}`
          : `📵 ${t('Off by default on mobile: the camera guards (attention, doze, alarms, posture) and hand gestures run on desktop only, because they are battery/CPU-heavy and a phone rarely faces you squarely. Voice and clap commands work everywhere; eye gestures below bring the camera up on any device on their own.')}`}
      </p>
      {isCompact && !g.mobileCamera && (
        <p className="settings-note" style={{ marginTop: 0, color: 'var(--ox-bright, #b0413e)' }}>
          {t('You’re on a small screen, so the camera settings below are inactive until you tick that box.')}
        </p>
      )}

      <div className="rh-tabs bio-parts" role="tablist" aria-label={t('Biometric controls')}>
        {[['camera', `📷 ${t('Camera guards')}`], ['hands', `🖐 ${t('Hand gestures')}`], ['voice', `🎤 ${t('Voice & claps')}`], ['eyes', `👁 ${t('Eye gestures')}`]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={part === id} className={`rh-tab${part === id && !finding ? ' on' : ''}`} onClick={() => setPart(id)}>{label}</button>
        ))}
      </div>
      {show('camera') && <>
      <div className="field-section">{t('Camera guards (experimental)')}</div>
      <Field label={t('Look-away pause')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamAttention} onChange={(e) => patch({ webcamAttention: e.target.checked })} />
          {t('Pause fast reading when the camera can’t see you facing the screen with eyes open')}
        </label>
      </Field>
      <Field label={t('Doze detection')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamDoze} onChange={(e) => patch({ webcamDoze: e.target.checked })} />
          {t('Stop read-aloud if your eyes stay shut or you’re away for a while')}
        </label>
      </Field>
      <Field label={t('Away alarm')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamAwayAlarm} onChange={(e) => patch({ webcamAwayAlarm: e.target.checked })} />
          {t('Sound an alarm if you look away for too long')}
        </label>
      </Field>
      <Field label={t('Alarm after (seconds)')}>
        <input type="number" min={3} max={300} value={g.webcamAwayAlarmSec ?? 15} disabled={!g.webcamAwayAlarm}
          onChange={(e) => patch({ webcamAwayAlarmSec: Math.max(3, Math.min(300, Number(e.target.value) || 15)) })} style={{ width: 70 }} />
      </Field>
      <Field label={t('Escalating alarm')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamEscalatingAlarm} disabled={!g.webcamAwayAlarm} onChange={(e) => patch({ webcamEscalatingAlarm: e.target.checked })} />
          {t('Start quiet and get louder the longer you stay away')}
        </label>
      </Field>
      <Field label={t('Posture nudge')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamDistanceNudge} onChange={(e) => patch({ webcamDistanceNudge: e.target.checked })} />
          {t('Remind me to ease back when I’m sitting too close to the screen')}
        </label>
      </Field>
      <Field label={t('Look-away analytics')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.webcamFocusStats} onChange={(e) => patch({ webcamFocusStats: e.target.checked })} />
          {t('Log focus % and distractions per session into Reading History')}
        </label>
      </Field>
      <Field label={t('Show the feed')}>
        <label className="inline-check">
          <input type="checkbox" checked={g.webcamPreview !== false} onChange={(e) => patch({ webcamPreview: e.target.checked })} />
          {t('Show the Biometric Control Feed popup (self-view + oscilloscope + event log) while active')}
        </label>
      </Field>
      <Field label={t('Eye calibration')}>
        <button onClick={onCalibrate} disabled={!onCalibrate}>⚙ {t('Calibrate eye detection…')}</button>
      </Field>

      <div className="field-section">🎥 {t('Camera feed looks (display only)')}</div>
      <p className="settings-note" style={{ marginTop: 0 }}>
        {t('Pure flavour for the self-view popup — detection always reads the raw frames. The eye rotoscope pins graphics over your detected eyes; with the WPM glow on they burn brighter the faster you read, like the reader avatars.')}
      </p>
      {(() => {
        const fx = { ...DEFAULT_EYE_FX, ...(g.camEyeFx || {}) };
        const patchFx = (p) => patch({ camEyeFx: { ...fx, ...p } });
        return (
          <>
            <Field label={`👁 ${t('Eye rotoscope')}`}>
              <label className="inline-check">
                <input type="checkbox" checked={!!fx.on} onChange={(e) => patchFx({ on: e.target.checked })} />
                {t('Draw eye graphics over your eyes on the self-view (needs a camera feature running)')}
              </label>
            </Field>
            {fx.on && (
              <>
                <Field label={t('Eye style')}>
                  <div className="bio-gesture-maps">
                    <select value={fx.style} onChange={(e) => patchFx({ style: e.target.value })}>
                      {EYE_FX_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                    {fx.style === 'emoji' && (
                      <input type="text" maxLength={4} value={fx.emoji} style={{ width: 52, textAlign: 'center', fontSize: 16 }}
                        onChange={(e) => patchFx({ emoji: e.target.value })} title={t('The emoji drawn over each eye')} />
                    )}
                    <input type="color" value={fx.color} onChange={(e) => patchFx({ color: e.target.value })} title={t('Eye colour / glow colour')} />
                  </div>
                </Field>
                <Field label={t('Eye size')}>
                  <input type="range" min={0.3} max={2.2} step={0.1} value={fx.size} onChange={(e) => patchFx({ size: Number(e.target.value) })} />
                  <span className="range-val">{fx.size}×</span>
                </Field>
                <Field label={t('Eye opacity')}>
                  <input type="range" min={0.1} max={1} step={0.05} value={fx.opacity} onChange={(e) => patchFx({ opacity: Number(e.target.value) })} />
                  <span className="range-val">{Math.round(fx.opacity * 100)}%</span>
                </Field>
                <Field label={`🔥 ${t('Glow with WPM')}`}>
                  <label className="inline-check">
                    <input type="checkbox" checked={!!fx.wpmGlow} onChange={(e) => patchFx({ wpmGlow: e.target.checked })} />
                    {t('The glow swells with your live reading speed')}
                  </label>
                </Field>
              </>
            )}
          </>
        );
      })()}
      <Field label={t('Camera filter')}>
        <FilterControls value={g.camFilter} onChange={(v) => patch({ camFilter: v })} />
      </Field>

      </>}
      {show('hands') && <>
      <div className="field-section">{t('Hand gestures (experimental)')}</div>
      <Field label={t('Hand gestures')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.handGestures} onChange={(e) => patch({ handGestures: e.target.checked })} />
          {t('Control the reader with hand gestures via the camera (enable + map each below)')}
        </label>
      </Field>
      <Field label={t('Enabled gestures')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {Object.entries(GESTURE_INFO).map(([k, info]) => {
            const gset = { ...DEFAULT_GESTURES, ...(g.handGestureSet || {}) };
            return (
              <label key={k} className="inline-check" title={info.desc} style={{ opacity: g.handGestures ? 1 : 0.55 }}>
                <input type="checkbox" disabled={!g.handGestures} checked={!!gset[k]} onChange={(e) => patch({ handGestureSet: { ...gset, [k]: e.target.checked } })} />
                {info.icon} <strong>{info.label}</strong>
              </label>
            );
          })}
        </div>
      </Field>
      <div className="field-section" style={{ fontSize: 12, opacity: 0.85 }}>{t('Gesture → command')}</div>
      <Field label={t('Distinguish hands')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.gestureHands} onChange={(e) => patch({ gestureHands: e.target.checked })} />
          {t('Map the left and right hand separately (per-hand override wins; empty = the any-hand mapping)')}
        </label>
      </Field>
      {Object.entries(GESTURE_INFO).filter(([k]) => k !== 'scroll').map(([k, info]) => (
        <Field key={k} label={`${info.icon} ${info.label}`}>
          <div className="bio-gesture-maps">
            <CommandSelect value={gestureMap[k]} disabled={!g.handGestures} onChange={(v) => patch({ gestureMap: { ...gestureMap, [k]: v } })} />
            {g.gestureHands && (
              <>
                <span className="bio-hand-lbl" title={t('Left-hand override')}>L</span>
                <CommandSelect value={gestureMap[`${k}:L`]} disabled={!g.handGestures} onChange={(v) => patch({ gestureMap: { ...gestureMap, [`${k}:L`]: v } })} />
                <span className="bio-hand-lbl" title={t('Right-hand override')}>R</span>
                <CommandSelect value={gestureMap[`${k}:R`]} disabled={!g.handGestures} onChange={(v) => patch({ gestureMap: { ...gestureMap, [`${k}:R`]: v } })} />
              </>
            )}
            {/* Held gestures only — a wave/swipe is motion, not a hold, so a minimum hold makes no
                sense for them. Raise this to reject accidental flicks. */}
            {HELD_GESTURES.includes(k) && (
              <label className="bio-hold" title={t('Hold this gesture at least this long before it fires — raise it to filter accidental flicks')}>
                <span className="bio-hand-lbl">{t('hold')}</span>
                <input
                  type="number" min={HOLD_MIN_MS} max={HOLD_MAX_MS} step={50}
                  disabled={!g.handGestures}
                  value={(g.handHoldMs || {})[k] ?? DEFAULT_HOLD_MS}
                  onChange={(e) => patch({ handHoldMs: { ...(g.handHoldMs || {}), [k]: clampHoldMs(e.target.value) } })}
                />
                <span className="bio-hand-lbl">ms</span>
              </label>
            )}
          </div>
        </Field>
      ))}
      <p className="settings-note">
        {t('The open-palm joystick (scroll) isn’t remappable — it scrolls the Lines pane by how far your palm is from its rest height. Fewer enabled gestures = fewer false positives, and each held gesture only fires after you hold it for its hold time (default {ms}ms) — raise a jittery one to filter accidentals. Unticking a gesture above disables it but keeps its mapping for later.', { ms: DEFAULT_HOLD_MS })}
      </p>
      <Field label={t('Hold-to-pause gesture')}>
        <div className="bio-gesture-maps">
          <select value={g.holdPauseGesture || ''} disabled={!g.handGestures} onChange={(e) => patch({ holdPauseGesture: e.target.value })}>
            <option value="">{t('— off —')}</option>
            <option value="openPalm">✋ {t('Open palm (raised hand)')}</option>
            <option value="fist">✊ {t('Fist')}</option>
            <option value="victory">✌ {t('Victory')}</option>
            <option value="pointUp">☝ {t('Point up')}</option>
            <option value="iLoveYou">🤟 {t('Rock / ILY')}</option>
            <option value="thumbUp">👍 {t('Thumb up')}</option>
            <option value="thumbDown">👎 {t('Thumb down')}</option>
          </select>
        </div>
      </Field>
      <p className="settings-note">
        {t('Momentary: autoplay pauses while you hold this gesture up and resumes the moment you drop it — unlike a mapped command, which toggles once. Pick a gesture you haven’t mapped to a command (and note the open palm also drives the scroll joystick).')}
      </p>
      <div className="field-section" style={{ fontSize: 12, opacity: 0.85 }}>{t('Hold to scroll')}</div>
      <p className="settings-note" style={{ marginTop: 0 }}>
        {t('Map scroll up / down to holding a gesture for longer than a threshold: once the hold crosses it, the Lines pane scrolls steadily until you let go. A gesture used here is owned by hold-to-scroll — its one-shot command mapping above won’t fire (the profile check flags it).')}
      </p>
      {hsRows.map((r) => (
        <Field key={r.dir} label={r.dir === 'up' ? `⬆ ${t('Hold to scroll up')}` : `⬇ ${t('Hold to scroll down')}`}>
          <div className="bio-gesture-maps">
            <select
              value={r.gesture}
              disabled={!g.handGestures}
              onChange={(e) => patchHoldScroll(r.dir, { gesture: e.target.value })}
            >
              <option value="">{t('— off —')}</option>
              {HELD_GESTURES.map((k) => (
                <option key={k} value={k}>{GESTURE_INFO[k].icon} {GESTURE_INFO[k].label}</option>
              ))}
            </select>
            {r.gesture && (
              <label className="bio-hold" title={t('Hold the gesture longer than this before scrolling starts')}>
                <span className="bio-hand-lbl">{t('for >')}</span>
                <input
                  type="number" min={HOLD_SCROLL_MIN_SECS} max={HOLD_SCROLL_MAX_SECS} step={0.1}
                  disabled={!g.handGestures}
                  value={r.secs}
                  onChange={(e) => patchHoldScroll(r.dir, { secs: clampHoldSecs(e.target.value) })}
                />
                <span className="bio-hand-lbl">s</span>
              </label>
            )}
          </div>
        </Field>
      ))}
      <Field label={t('Hand calibration')}>
        <button onClick={onCalibrateHand} disabled={!onCalibrateHand || !g.handGestures} title={g.handGestures ? '' : t('Turn on Hand gestures first')}>
          🖐 {t('Calibrate hand range…')}
        </button>
      </Field>

      </>}
      {show('voice') && <>
      <div className="field-section">{t('Voice & clap commands')}</div>
      <Field label={t('Hands-free mode')}>
        <select value={g.audioCtrlMode || 'Both'} onChange={(e) => patch({ audioCtrlMode: e.target.value })}>
          <option value="Voice">{t('Voice')}</option>
          <option value="Claps">{t('Claps')}</option>
          <option value="Both">{t('Both')}</option>
        </select>
      </Field>
      <p className="settings-note">
        {t('Turn listening on per tab with BIOMETRIC in the controls bar, or the V key. Voice needs a Chromium browser + microphone; audio is analysed on your device.')}
      </p>

      <div className="field-section" style={{ fontSize: 12, opacity: 0.85 }}>{t('Spoken phrases → command')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {voiceRows.map((row, i) => (
          <div key={i} className="bio-voice-row" style={{ display: 'flex', gap: 6, alignItems: 'center', opacity: row.on === false ? 0.55 : 1 }}>
            <input
              type="checkbox"
              checked={row.on !== false}
              title={t('Enable / disable this phrase (the mapping is kept while disabled; it can still be a sequence step)')}
              onChange={(e) => setRows(voiceRows.map((r, j) => (j === i ? { ...r, on: e.target.checked } : r)))}
            />
            <input
              type="text"
              value={row.phrase}
              placeholder={t('say…')}
              onChange={(e) => setRows(voiceRows.map((r, j) => (j === i ? { ...r, phrase: e.target.value } : r)))}
              style={{ flex: '1 1 auto', minWidth: 0 }}
            />
            <button title={recIdx === i ? t('Listening… stop') : t('Record what you say and use it as the phrase')} onClick={() => recordPhrase(i)}>
              {recIdx === i ? '● …' : `● ${t('Record')}`}
            </button>
            <CommandSelect value={row.commandId} onChange={(v) => setRows(voiceRows.map((r, j) => (j === i ? { ...r, commandId: v } : r)))} />
            <button title={t('Remove this phrase')} onClick={() => setRows(voiceRows.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
      </div>
      <button style={{ marginTop: 6 }} onClick={() => setRows([...voiceRows, { phrase: '', commandId: 'nextWord' }])}>+ {t('Add phrase')}</button>
      {recErr && <p className="settings-note" style={{ color: 'var(--ox-bright, #b0413e)' }}>{recErr}</p>}
      <p className="settings-note">
        {t('Several phrases can point at one command. A phrase matches when the words you speak contain it, so short, distinct words work best.')}
      </p>

      <div className="field-section" style={{ fontSize: 12, opacity: 0.85 }}>{t('Claps → command')}</div>
      {[1, 2, 3].map((n) => (
        <Field key={n} label={`${'👏'.repeat(n)} ${t.n('{n} clap', '{n} claps', n)}`}>
          <div className="bio-gesture-maps">
            <input
              type="checkbox"
              checked={!(g.clapOff || {})[n]}
              title={t('Enable / disable this clap pattern (the mapping is kept while disabled; it can still be a sequence step)')}
              onChange={(e) => patch({ clapOff: { ...(g.clapOff || {}), [n]: !e.target.checked } })}
            />
            <CommandSelect value={clapMap[n]} disabled={!!(g.clapOff || {})[n]} onChange={(v) => patch({ clapMap: { ...clapMap, [n]: v } })} />
          </div>
        </Field>
      ))}

      <div className="field-section">{t('Sequences (combos)')}</div>
      <p className="settings-note">
        {t('Chain 2–3 triggers — any mix of gestures, phrases, and claps — into one command (e.g. ✊ fist then “go” = restart). Steps must follow each other within ~5 seconds, in order, with nothing in between. Note: each step ALSO runs its own mapping — untick a step’s own mapping above if it should only count inside the sequence.')}
      </p>
      {(g.triggerSeqs || []).map((seq, i) => {
        const setSeq = (p) => patch({ triggerSeqs: g.triggerSeqs.map((s, j) => (j === i ? { ...s, ...p } : s)) });
        const setStep = (si, v) => setSeq({ steps: (seq.steps || ['', '']).map((s, j) => (j === si ? v : s)) });
        return (
          <div key={i} className="bio-seq-row" style={{ opacity: seq.on === false ? 0.55 : 1 }}>
            <input
              type="checkbox"
              checked={seq.on !== false}
              title={t('Enable / disable this sequence (kept while disabled)')}
              onChange={(e) => setSeq({ on: e.target.checked })}
            />
            {[0, 1, 2].map((si) => (
              <select key={si} value={(seq.steps || [])[si] || ''} onChange={(e) => setStep(si, e.target.value)} title={si === 2 ? t('Optional third step') : t('Step {n}', { n: si + 1 })}>
                <option value="">{si === 2 ? t('(no 3rd step)') : t('step {n}…', { n: si + 1 })}</option>
                <optgroup label={t('Gestures')}>
                  {Object.entries(GESTURE_INFO).filter(([k]) => k !== 'scroll').flatMap(([k, info]) => [
                    <option key={k} value={`g:${k}`}>{info.icon} {info.label}</option>,
                    ...(g.gestureHands ? [
                      <option key={`${k}L`} value={`g:${k}:L`}>{info.icon} {t('{gesture} (left)', { gesture: info.label })}</option>,
                      <option key={`${k}R`} value={`g:${k}:R`}>{info.icon} {t('{gesture} (right)', { gesture: info.label })}</option>,
                    ] : []),
                  ])}
                </optgroup>
                <optgroup label={t('Phrases')}>
                  {voiceRows.filter((r) => r.phrase).map((r) => <option key={r.phrase} value={`v:${r.phrase}`}>🗣 “{r.phrase}”</option>)}
                </optgroup>
                <optgroup label={t('Claps')}>
                  {[1, 2, 3].map((n) => <option key={n} value={`c:${n}`}>👏×{n}</option>)}
                </optgroup>
              </select>
            ))}
            <span className="bio-seq-arrow">→</span>
            <CommandSelect value={seq.commandId} onChange={(v) => setSeq({ commandId: v })} />
            <button title={t('Remove this sequence')} onClick={() => patch({ triggerSeqs: g.triggerSeqs.filter((_, j) => j !== i) })}>✕</button>
            <span className="settings-note" style={{ margin: 0, flexBasis: '100%' }}>
              {(seq.steps || []).filter(Boolean).map((s) => stepLabel(s, GESTURE_INFO)).join('  →  ') || t('pick the steps…')}
            </span>
          </div>
        );
      })}
      <button style={{ marginTop: 6 }} onClick={() => patch({ triggerSeqs: [...(g.triggerSeqs || []), { steps: ['', ''], commandId: '', on: true }] })}>+ {t('Add sequence')}</button>

      </>}
      {show('eyes') && <>
      <div className="field-section">👁 {t('Eye & face gestures')}</div>
      <p className="settings-note">
        {t('Deliberate blinks, winks, eye rolls and held face poses (tongue out, puffed cheeks, raised brows…), mapped by how long you hold them. Each gesture has a floor below which it’s just a face you were making anyway — {ms}ms for the eyes, longer for the poses people strike without meaning to — so reading, talking and smiling never trigger anything. These run on a phone whether or not the camera box above is ticked: switching them on is consent enough.', { ms: DELIBERATE_MS })}
      </p>
      <Field label={t('Eye gestures on')}>
        <input
          type="checkbox"
          checked={!!eye.on}
          disabled={!eyeOk && !eye.on}
          title={!eyeOk && !eye.on ? t('Fix the mapping problems below first') : t('Turns on the front camera while reading')}
          onChange={(e) => patchEye({ on: e.target.checked })}
        />
      </Field>
      {eye.on && !eyeOk && (
        <p className="settings-note" style={{ color: 'var(--ox-bright, #b0413e)' }}>
          ⚠ {t('These mappings can’t be armed until the errors below are fixed.')}
        </p>
      )}
      <Field label={t('Audio timing cue')}>
        <div className="bio-gesture-maps">
          <input type="checkbox" checked={!!eye.cue} onChange={(e) => patchEye({ cue: e.target.checked })} />
          <span className="settings-note" style={{ margin: 0 }}>
            {t('A tick when the hold enters a window (let go now), a lower one when it drops into a gap, a buzz once you’re past them all.')}
          </span>
        </div>
      </Field>
      {eye.cue && (
        <Field label={t('Cue volume')}>
          <input
            type="range" min={0} max={100} step={5}
            value={Math.round((eye.cueVolume ?? 1) * 100)}
            onChange={(e) => patchEye({ cueVolume: Number(e.target.value) / 100 })}
          />
          <button style={{ marginInlineStart: 6 }} onClick={() => cueRef.current.play('enter', eye.cueVolume ?? 1)}>{t('Test')} ♪</button>
        </Field>
      )}
      {/* Live meter: the hold you're doing right now and which window it's in. Without it, tuning
          duration windows is pure guesswork. */}
      {eye.on && (
        <div className="bio-eye-meter">
          {hold ? (
            <>
              <span className="bio-eye-kind">{ALL_KINDS.find((k) => k.id === hold.kind)?.icon} {ALL_KINDS.find((k) => k.id === hold.kind)?.label}</span>
              <span className={`bio-eye-ms${hold.inWindow ? ' in' : ''}`}>{Math.round(hold.ms)}ms</span>
              <span className="settings-note" style={{ margin: 0 }}>
                {hold.inWindow
                  ? `→ ${t('{command} — release now', { command: COMMANDS.find((c) => c.id === hold.inWindow.commandId)?.label || hold.inWindow.commandId })}`
                  : hold.next ? t('next window at {ms}ms', { ms: hold.next.minMs }) : t('past every window')}
              </span>
            </>
          ) : <span className="settings-note" style={{ margin: 0 }}>{t('Hold a blink, wink or face pose to see it measured here…')}</span>}
        </div>
      )}
      {eyeRows.map((r, i) => {
        const setRow = (p) => setEyeRows(eyeRows.map((x, j) => (j === i ? { ...x, ...p } : x)));
        const mine = eyeProblems.filter((p) => p.index === i);
        const err = mine.find((p) => p.level === 'error');
        return (
          <div key={i} className={`bio-eye-row${err ? ' bad' : ''}`} style={{ opacity: r.on === false ? 0.55 : 1 }}>
            <input
              type="checkbox"
              checked={r.on !== false}
              title={t("Enable / disable this mapping (kept while disabled — a disabled row can't conflict)")}
              onChange={(e) => setRow({ on: e.target.checked })}
            />
            <select value={r.kind || ''} onChange={(e) => setRow({ kind: e.target.value })}>
              <option value="">{t('gesture…')}</option>
              <optgroup label={t('Eyes')}>
                {EYE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.icon} {k.label}</option>)}
              </optgroup>
              <optgroup label={t('Gaze (held, head still)')}>
                {GAZE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.icon} {t('{gesture} — min {ms}ms', { gesture: k.label, ms: k.floor })}</option>)}
              </optgroup>
              <optgroup label={t('Face poses (held)')}>
                {FACE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.icon} {t('{gesture} — min {ms}ms', { gesture: k.label, ms: k.floor })}</option>)}
              </optgroup>
            </select>
            <span className="bio-eye-range">
              <input
                type="number" min={kindFloorMs(r.kind)} max={MAX_HOLD_MS} step={50} value={r.minMs ?? ''}
                title={t('Shortest hold that counts (at least {ms}ms for this gesture)', { ms: kindFloorMs(r.kind) })}
                onChange={(e) => setRow({ minMs: Number(e.target.value) })}
              />
              <span>–</span>
              <input
                type="number" min={kindFloorMs(r.kind)} max={MAX_HOLD_MS} step={50} value={r.maxMs ?? ''}
                title={t('Longest hold that counts')} onChange={(e) => setRow({ maxMs: Number(e.target.value) })}
              />
              <span>ms</span>
            </span>
            <span className="bio-seq-arrow">→</span>
            <CommandSelect value={r.commandId} onChange={(v) => setRow({ commandId: v })} />
            <button title={t('Remove this mapping')} onClick={() => setEyeRows(eyeRows.filter((_, j) => j !== i))}>✕</button>
            {mine.map((p, k) => (
              <span key={k} className={`bio-eye-problem ${p.level}`}>{p.level === 'error' ? '⛔' : '⚠'} {p.message}</span>
            ))}
            {ALL_KINDS.find((k) => k.id === r.kind)?.natural && (
              <span className="bio-eye-problem warn">
                ⚠ {t('You’ll do this without meaning to — hold it noticeably longer than feels natural, and prefer it for harmless actions.')}
              </span>
            )}
            {ALL_KINDS.find((k) => k.id === r.kind)?.hint && (
              <span className="bio-eye-problem warn">ℹ {ALL_KINDS.find((k) => k.id === r.kind).hint}</span>
            )}
          </div>
        );
      })}
      <button
        style={{ marginTop: 6 }}
        onClick={() => setEyeRows([...eyeRows, { kind: 'blink', minMs: 600, maxMs: 1000, commandId: '', on: true }])}
      >
        + {t('Add eye mapping')}
      </button>
      {!eyeRows.length && (
        <button
          style={{ marginTop: 6, marginInlineStart: 6 }}
          title={t('A sane starting set you can edit')}
          onClick={() => setEyeRows([
            { kind: 'blink', minMs: 600, maxMs: 1000, commandId: 'playPause', on: true },
            { kind: 'winkL', minMs: 600, maxMs: 1200, commandId: 'prevLine', on: true },
            { kind: 'winkR', minMs: 600, maxMs: 1200, commandId: 'nextLine', on: true },
            { kind: 'tongueOut', minMs: 500, maxMs: 1400, commandId: 'jumpToCurrent', on: true },
          ])}
        >
          {t('Use a starter set')}
        </button>
      )}

      </>}
      <p className="settings-note">
        {t('Everything runs on-device — camera frames and microphone audio are analysed locally and never recorded or uploaded; the camera/mic only run while a control here is on. The face/hand models download once on first use and need a WebGL browser.')}
      </p>
    </Dialog>
  );
}
