import { useState } from 'react';
import Dialog from './Dialog.jsx';
import FaceSVG from '../components/FaceSVG.jsx';
import { useApp } from '../state/AppContext.jsx';
import { FACE_STYLES, FACE_WPM_MAX, FACE_TIER_LABELS, faceTier } from '../engine/faceExpression.js';
import { t } from '../i18n.js';

// The WPM tier labels are shown through t(): i18n-keys: warming up | slow | building | average | brisk | fast | very fast | exceptional

// Avatar Library: browse every face, preview how it changes across the WPM range, and choose one.
export default function FaceLibraryDialog({ onClose }) {
  const { activeTab, patchSettings } = useApp();
  const s = activeTab?.settings;
  const [wpm, setWpm] = useState(s?.wpm || 250);

  if (!activeTab) {
    return (
      <Dialog title={t('Avatar Library')} onClose={onClose} width={680}>
        <p>{t('Open a document first to configure reader avatars.')}</p>
      </Dialog>
    );
  }

  const chosen = (s.faceStyles || [])[0] || 'Man';
  // The other stored slots are left as they were: only the first face is shown now.
  const assign = (style) => patchSettings(activeTab.id, { faceStyles: [style, ...(s.faceStyles || []).slice(1)], showEyes: true });

  return (
    <Dialog
      title={t('Avatar Library')}
      onClose={onClose}
      width={760}
      buttons={<button onClick={onClose}>{t('Close')}</button>}
    >
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <label>
          {t('Show avatars')}{' '}
          <input
            type="checkbox"
            checked={!!s.showEyes}
            onChange={(e) => patchSettings(activeTab.id, { showEyes: e.target.checked })}
          />
        </label>
      </div>

      {/* Large live preview of the chosen face. */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
        <div style={{ textAlign: 'center' }}>
          <FaceSVG faceStyle={chosen} wpm={wpm} size={184} />
          <div style={{ fontSize: 12, color: 'var(--status-fg)', marginTop: 4 }}>{t(chosen)}</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontSize: 11, color: 'var(--status-fg)' }}>{t('Preview WPM')}</span>
        <input type="range" min={0} max={Math.round(FACE_WPM_MAX * 1.2)} step={10} value={wpm} onChange={(e) => setWpm(Number(e.target.value))} style={{ flex: 1 }} />
        <span style={{ width: 96, textAlign: 'end' }} title={t('Tier {tier} of 7 — the face is fully lit at {max} wpm sustained', { tier: faceTier(wpm), max: FACE_WPM_MAX })}>
          {wpm} · {t(FACE_TIER_LABELS[faceTier(wpm)])}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10 }}>
        {FACE_STYLES.map((style) => {
          const selected = chosen === style;
          return (
            <button
              key={style}
              onClick={() => assign(style)}
              aria-pressed={selected}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                padding: 6,
                background: selected ? 'var(--toggle-active-bg)' : 'var(--btn-bg)',
                color: selected ? 'var(--toggle-active-fg)' : 'var(--btn-fg)',
                borderColor: selected ? 'var(--toggle-active-bg)' : 'var(--btn-border)',
              }}
            >
              <FaceSVG wpm={wpm} lineProgress={0.5} faceStyle={style} size={72} />
              <span style={{ fontSize: 11 }}>{t(style)}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
