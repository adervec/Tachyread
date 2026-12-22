import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n.js';

// The card the optional reading helpers share (App Settings → Reading helpers): a recap after days
// away, a section preview before it starts, the sentences to hear again after reading aloud.
// `seconds` counts down and then goes on by itself; Esc closes without starting anything.
export default function AidCard({ title, sub, lines = [], seconds = 0, goLabel, onGo, onClose, onJump, onHear }) {
  const [left, setLeft] = useState(seconds);
  const go = useRef(null);
  useEffect(() => { go.current?.focus(); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  useEffect(() => {
    if (!seconds) return undefined;
    if (left <= 0) { onGo?.(); return undefined; }
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, seconds]);
  return (
    <div className="aid-card" role="dialog" aria-labelledby="aid-title">
      <div className="aid-head">
        <b id="aid-title">{title}</b>
        {sub && <span className="aid-sub">{sub}</span>}
        <button className="aid-x" onClick={onClose} aria-label={t('Close')}>✕</button>
      </div>
      <div className="aid-body" data-clamp>
        {lines.map((l, i) => (
          <div key={i} className="aid-line">
            {l.label && <span className="aid-lbl">{l.label}</span>}
            <p dir="auto">{l.text}</p>
            {(onHear || (onJump && l.wordIndex != null)) && (
              <span className="aid-acts">
                {onHear && <button className="link-btn" onClick={() => onHear(l)}>🔊 {t('Hear it')}</button>}
                {onJump && l.wordIndex != null && <button className="link-btn" onClick={() => onJump(l.wordIndex)}>{t('Go there')}</button>}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="aid-foot">
        {onGo && <button ref={go} className="toggle-on" onClick={onGo}>▶ {goLabel}{seconds ? ` (${left})` : ''}</button>}
        {!onGo && <button ref={go} className="toggle-on" onClick={onClose}>{t('Done')}</button>}
      </div>
    </div>
  );
}
