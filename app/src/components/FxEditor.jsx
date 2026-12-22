import { cleanFx, FX_PRESETS, TRAIL_STYLES, TRAIL_AXES, AURA_STYLES, PULSE_STYLES, PULSE_ON, GUIDE_STYLES, LENS_STYLES } from '../features/cursorFx.js';
import FxCanvas from './FxCanvas.jsx';
import { t, fmtNum } from '../i18n.js';

// i18n-keys: Off | Dots (comet tail) | Line | Ribbon | Sparks | Bubbles | Symbols | Seismograph (draws as the text scrolls under it)
// i18n-keys: Any direction | Only sideways | Only up and down
// i18n-keys: None | Glow | Ring | Spotlight (dims everything else)
// i18n-keys: Ripple | Heartbeat | Radiating rings
// i18n-keys: On a timer | Once per line read | When I click | As I move
// i18n-keys: Sweep | Wave | Comet
// i18n-keys: Ripple (bends the text) | Heat haze | Frost | Invert | Colour shift | Brighten | Greyscale
const LABEL = {
  trail: { off: 'Off', dots: 'Dots (comet tail)', line: 'Line', ribbon: 'Ribbon', sparks: 'Sparks', bubbles: 'Bubbles', glyphs: 'Symbols', seismograph: 'Seismograph (draws as the text scrolls under it)' },
  axis: { free: 'Any direction', horizontal: 'Only sideways', vertical: 'Only up and down' },
  aura: { none: 'None', glow: 'Glow', ring: 'Ring', spotlight: 'Spotlight (dims everything else)' },
  pulse: { none: 'None', ripple: 'Ripple', beat: 'Heartbeat', radiate: 'Radiating rings' },
  on: { time: 'On a timer', line: 'Once per line read', click: 'When I click', move: 'As I move' },
  guide: { none: 'None', sweep: 'Sweep', wave: 'Wave', comet: 'Comet' },
  lens: { none: 'None', ripple: 'Ripple (bends the text)', heat: 'Heat haze', frost: 'Frost', invert: 'Invert', tint: 'Colour shift', torch: 'Brighten', mono: 'Greyscale' },
};

const Row = ({ label, children }) => <div className="field-row"><label>{label}</label><div className="fx-ctl">{children}</div></div>;
const Pick = ({ value, list, labels, onChange, label }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    {list.map((k) => <option key={k} value={k}>{t(labels[k])}</option>)}
  </select>
);
const Slide = ({ value, min, max, step = 1, onChange, show, label }) => (
  <><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} /><span className="range-val">{show}</span></>
);

// Edits one look (features/cursorFx.js): trail, aura, pulse, reading guide and lens, with a live
// preview. `at` pins the preview's mark in place (a crosshair) instead of following the pointer.
export default function FxEditor({ fx, onChange, at = null, sample }) {
  const f = cleanFx(fx);
  const set = (part, patch) => onChange(cleanFx({ ...f, [part]: { ...f[part], ...patch } }));
  const { trail, aura, pulse, guide, lens } = f;
  const secs = (ms) => t('{n} s', { n: fmtNum(ms / 1000, 1, 1) });
  const px = (n) => t('{n} px', { n: fmtNum(n, 0, 0) });
  const pct = (k) => t('{n}%', { n: fmtNum(k * 100, 0, 0) });
  return (
    <div className="fx-editor">
      <Row label={t('Start from')}>
        <select value="" onChange={(e) => { const p = FX_PRESETS.find((x) => x.name === e.target.value); if (p) onChange(cleanFx({ ...p.fx, shape: f.shape, size: f.size })); }} aria-label={t('Start from a ready-made look')}>
          <option value="">{t('A ready-made look…')}</option>
          {FX_PRESETS.map((p) => <option key={p.name} value={p.name}>{t(p.name)}</option>)}
        </select>
        <label className="inline-check">{t('Colour')} <input type="color" value={f.color} onChange={(e) => onChange(cleanFx({ ...f, color: e.target.value, trail: { ...trail, color: e.target.value }, aura: { ...aura, color: e.target.value }, pulse: { ...pulse, color: e.target.value }, guide: { ...guide, color: e.target.value } }))} /></label>
      </Row>
      <div className="fx-preview" style={at ? undefined : { cursor: 'crosshair' }}>
        <p>{sample || t('Move the pointer over this text to try the look. It is shown only over the reading panes, never over menus.')}</p>
        <FxCanvas fx={f} at={at} lineSecs={3} />
      </div>

      <div className="field-section">{t('Trail')}</div>
      <Row label={t('Trail')}><Pick value={trail.style} list={TRAIL_STYLES} labels={LABEL.trail} onChange={(v) => set('trail', { style: v })} label={t('Trail')} /></Row>
      {trail.style !== 'off' && (
        <>
          {trail.style !== 'seismograph' && (
            <Row label={t('Direction')}>
              <div className="mp-chips" role="radiogroup" aria-label={t('Direction')}>
                {TRAIL_AXES.map((k) => <button type="button" key={k} role="radio" aria-checked={trail.axis === k} className={trail.axis === k ? 'on' : ''} onClick={() => set('trail', { axis: k })}>{t(LABEL.axis[k])}</button>)}
              </div>
            </Row>
          )}
          <Row label={t('Length')}><Slide value={trail.ms} min={200} max={4000} step={100} onChange={(v) => set('trail', { ms: v })} show={secs(trail.ms)} label={t('Length')} /></Row>
          <Row label={t('Thickness')}><Slide value={trail.width} min={1} max={24} onChange={(v) => set('trail', { width: v })} show={px(trail.width)} label={t('Thickness')} /></Row>
          <Row label={t('Colours')}>
            <input type="color" value={trail.color} onChange={(e) => set('trail', { color: e.target.value })} aria-label={t('Trail colour')} />
            <label className="inline-check"><input type="checkbox" checked={!!trail.color2} onChange={(e) => set('trail', { color2: e.target.checked ? '#ffffff' : '' })} /> {t('Fades to')}</label>
            {trail.color2 && <input type="color" value={trail.color2} onChange={(e) => set('trail', { color2: e.target.value })} aria-label={t('Colour at the tail')} />}
            <label className="inline-check"><input type="checkbox" checked={trail.taper} onChange={(e) => set('trail', { taper: e.target.checked })} /> {t('Thins out')}</label>
            <label className="inline-check"><input type="checkbox" checked={trail.glow} onChange={(e) => set('trail', { glow: e.target.checked })} /> {t('Glows')}</label>
          </Row>
          {['sparks', 'bubbles', 'glyphs'].includes(trail.style) && (
            <>
              <Row label={t('Scatter')}><Slide value={trail.spread} min={0} max={24} onChange={(v) => set('trail', { spread: v })} show={px(trail.spread)} label={t('Scatter')} /></Row>
              <Row label={t('Rise or fall')}><Slide value={trail.gravity} min={-1} max={1} step={0.1} onChange={(v) => set('trail', { gravity: v })} show={trail.gravity < 0 ? t('rises') : trail.gravity > 0 ? t('falls') : t('floats')} label={t('Rise or fall')} /></Row>
            </>
          )}
          {trail.style === 'glyphs' && <Row label={t('Symbols')}><input type="text" value={trail.glyphs} maxLength={16} onChange={(e) => set('trail', { glyphs: e.target.value })} placeholder="✦✧" aria-label={t('Up to eight symbols or emoji')} /></Row>}
        </>
      )}

      <div className="field-section">{t('Reading guide')}</div>
      <p className="settings-note">{t('A mark that crosses the text in the time one line takes to read at your pace, for your eyes to follow.')}</p>
      <Row label={t('Guide')}>
        <Pick value={guide.style} list={GUIDE_STYLES} labels={LABEL.guide} onChange={(v) => set('guide', { style: v })} label={t('Guide')} />
        {guide.style !== 'none' && <input type="color" value={guide.color} onChange={(e) => set('guide', { color: e.target.value })} aria-label={t('Guide colour')} />}
      </Row>
      {guide.style !== 'none' && (
        <>
          <Row label={t('Size')}><Slide value={guide.size} min={2} max={40} onChange={(v) => set('guide', { size: v })} show={px(guide.size)} label={t('Size')} /></Row>
          <Row label={t('Speed')}>
            <label className="inline-check"><input type="checkbox" checked={guide.pace === 'line'} onChange={(e) => set('guide', { pace: e.target.checked ? 'line' : 'fixed' })} /> {t('One line’s reading time at my pace')}</label>
            {guide.pace === 'fixed' && <Slide value={guide.secs} min={0.5} max={30} step={0.5} onChange={(v) => set('guide', { secs: v })} show={secs(guide.secs * 1000)} label={t('Seconds to cross')} />}
          </Row>
        </>
      )}

      <div className="field-section">{t('Pulse')}</div>
      <Row label={t('Pulse')}>
        <Pick value={pulse.style} list={PULSE_STYLES} labels={LABEL.pulse} onChange={(v) => set('pulse', { style: v })} label={t('Pulse')} />
        {pulse.style !== 'none' && <Pick value={pulse.on} list={PULSE_ON} labels={LABEL.on} onChange={(v) => set('pulse', { on: v })} label={t('When it pulses')} />}
        {pulse.style !== 'none' && <input type="color" value={pulse.color} onChange={(e) => set('pulse', { color: e.target.value })} aria-label={t('Pulse colour')} />}
      </Row>
      {pulse.style !== 'none' && (
        <>
          {pulse.on === 'time' && <Row label={t('Every')}><Slide value={pulse.everyMs} min={300} max={6000} step={100} onChange={(v) => set('pulse', { everyMs: v })} show={secs(pulse.everyMs)} label={t('Every')} /></Row>}
          <Row label={t('Reach')}><Slide value={pulse.radius} min={16} max={240} step={2} onChange={(v) => set('pulse', { radius: v })} show={px(pulse.radius)} label={t('Reach')} /></Row>
        </>
      )}

      <div className="field-section">{t('Aura')}</div>
      <Row label={t('Aura')}>
        <Pick value={aura.style} list={AURA_STYLES} labels={LABEL.aura} onChange={(v) => set('aura', { style: v })} label={t('Aura')} />
        {aura.style !== 'none' && aura.style !== 'spotlight' && <input type="color" value={aura.color} onChange={(e) => set('aura', { color: e.target.value })} aria-label={t('Aura colour')} />}
      </Row>
      {aura.style !== 'none' && (
        <>
          <Row label={t('Reach')}><Slide value={aura.radius} min={12} max={320} step={2} onChange={(v) => set('aura', { radius: v })} show={px(aura.radius)} label={t('Aura reach')} /></Row>
          <Row label={t('Strength')}><Slide value={aura.opacity} min={0.05} max={0.9} step={0.05} onChange={(v) => set('aura', { opacity: v })} show={pct(aura.opacity)} label={t('Aura strength')} /></Row>
        </>
      )}

      <div className="field-section">{t('Lens')}</div>
      <p className="settings-note">{t('Changes the text under the mark. Ripple and Heat haze bend it in Chrome and Edge; other browsers soften it instead.')}</p>
      <Row label={t('Lens')}><Pick value={lens.style} list={LENS_STYLES} labels={LABEL.lens} onChange={(v) => set('lens', { style: v })} label={t('Lens')} /></Row>
      {lens.style !== 'none' && (
        <>
          <Row label={t('Reach')}><Slide value={lens.radius} min={20} max={240} step={2} onChange={(v) => set('lens', { radius: v })} show={px(lens.radius)} label={t('Lens reach')} /></Row>
          <Row label={t('Strength')}><Slide value={lens.strength} min={0.1} max={1} step={0.05} onChange={(v) => set('lens', { strength: v })} show={pct(lens.strength)} label={t('Lens strength')} /></Row>
        </>
      )}
    </div>
  );
}
