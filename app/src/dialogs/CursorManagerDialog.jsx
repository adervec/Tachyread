import { useEffect, useState } from 'react';
import Dialog from './Dialog.jsx';
import { useApp } from '../state/AppContext.jsx';
import {
  PREMADE_CURSORS, SVG_CURSORS, cursorCss, resolveCursorCss, customCursorId,
  clampCursorSize, CURSOR_MIN_SIZE, CURSOR_MAX_SIZE, DEFAULT_CURSOR_COLOR, DEFAULT_CURSOR_SIZE,
} from '../features/cursors.js';
import { cleanFx, legacyFx } from '../features/cursorFx.js';
import FxEditor from '../components/FxEditor.jsx';
import { useWorkTheme } from '../features/useWorkTheme.js';
import { saveLibraryBook, getJourneyAi, saveJourneyAi } from '../state/storage.js';
import { markDue } from '../features/coworkActions.js';
import { t } from '../i18n.js';

// A little SVG swatch of a cursor at a given colour/size, for the picker grid.
function Swatch({ def, color, size }) {
  if (def.native) return <span className="cur-swatch cur-native" title={def.native}>{def.native === 'none' ? '∅' : '↖'}</span>;
  const s = Math.min(28, Number(size) || 24);
  // The colour can come from a restored backup (outside text): only a real hex colour reaches the markup.
  const c = /^#[0-9a-f]{3,8}$/i.test(String(color)) ? color : '#000000';
  return <span className="cur-swatch" dangerouslySetInnerHTML={{ __html: `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${def.svg(c, s)}</svg>` }} />;
}

// Manage per-tab reading cursors: pick one for THIS tab (premades + your saved customs), build new
// custom cursors from any SVG shape + colour + size, and set the fading trail. The cursor shows only
// over the reader panes; the trail is a wake behind the pointer (or a seismograph line as the text
// scrolls under it).
export default function CursorManagerDialog({ tab, onClose }) {
  const { state, updateGlobal, patchSettings } = useApp();
  const customs = state.global.customCursors || [];
  const s = tab?.settings || {};
  const setTab = (p) => tab && patchSettings(tab.id, p);

  // Custom-cursor builder state.
  const [base, setBase] = useState('dot');
  const [color, setColor] = useState(DEFAULT_CURSOR_COLOR);
  const [size, setSize] = useState(DEFAULT_CURSOR_SIZE);

  function saveCustom() {
    const id = customCursorId(base, color, clampCursorSize(size), customs);
    const name = `${PREMADE_CURSORS.find((c) => c.id === base)?.label || base} ${clampCursorSize(size)}px`;
    const next = [...customs, { id, name, base, color, size: clampCursorSize(size) }];
    updateGlobal({ customCursors: next });
    setTab({ cursorId: id }); // use it straight away
  }
  function deleteCustom(id) {
    updateGlobal({ customCursors: customs.filter((c) => c.id !== id) });
    if (s.cursorId === id) setTab({ cursorId: '' });
  }

  const activeCss = resolveCursorCss(s.cursorId, customs) || t('the system pointer');

  // The look of this tab, and the work's own theme (kept on its Trackyread book).
  const fx = s.cursorFx ? cleanFx(s.cursorFx) : legacyFx(s);
  const { book, theme } = useWorkTheme(tab?.doc?.contentChecksum);
  const themeOn = state.global.workCursor !== false;
  const [msg, setMsg] = useState('');
  const [gone, setGone] = useState(null); // a theme just removed: Undo for a few seconds
  useEffect(() => { if (!gone) return undefined; const id = setTimeout(() => setGone(null), 8000); return () => clearTimeout(id); }, [gone]);
  const shapeNow = customs.find((c) => c.id === s.cursorId) || (PREMADE_CURSORS.find((c) => c.id === s.cursorId && c.svg) ? { base: s.cursorId } : null);
  const saveTheme = () => saveLibraryBook({ ...book, cursor: { ...(book.cursor || {}), name: book.cursor?.name || book.title, fx: { ...fx, ...(shapeNow ? { shape: shapeNow.base, ...(shapeNow.color ? { color: shapeNow.color, size: shapeNow.size } : {}) } : {}) }, by: 'me' } });
  const dropTheme = () => { setGone(book.cursor); const b = { ...book }; delete b.cursor; saveLibraryBook(b); };
  async function askTheme() {
    await saveLibraryBook({ ...book, cursorWanted: Date.now() });
    const ai = await getJourneyAi().catch(() => null);
    const due = markDue(ai, 'cw-cursors');
    if (due) await saveJourneyAi(due);
    setMsg(due
      ? t('Asked. The AI runner designs a cursor and crosshair for this work on its next run; review it under Trackyread → AI.')
      : t('Marked. Run “A cursor for each work” under Trackyread → AI (or give it a schedule there), then review what comes back.'));
  }

  return (
    <Dialog title={t('Reading cursor & effects')} onClose={onClose} width={640} buttons={<button onClick={onClose}>{t('Close')}</button>}>
      {!tab && <p className="settings-note">{t('Open a document to set its reading cursor.')}</p>}
      {tab && (
        <>
          <p className="settings-note">
            {t('A cursor and trail just for this tab, shown only over the reader panes — menus and dialogs keep the normal pointer. Per-tab, so each book can read differently.')}
          </p>

          <div className="field-section">{t('Cursor for this tab')}</div>
          <div className="cur-grid">
            <button
              className={`cur-cell${!s.cursorId ? ' on' : ''}`}
              onClick={() => setTab({ cursorId: '' })}
              title={t('System default')}
            ><span className="cur-swatch cur-native">↖</span><span className="cur-name">{t('System')}</span></button>
            {PREMADE_CURSORS.filter((c) => c.id !== 'default').map((c) => (
              <button
                key={c.id}
                className={`cur-cell${s.cursorId === c.id ? ' on' : ''}`}
                onClick={() => setTab({ cursorId: c.id })}
                title={c.label}
              >
                <Swatch def={c} color={DEFAULT_CURSOR_COLOR} size={24} />
                <span className="cur-name">{c.label}</span>
              </button>
            ))}
            {customs.map((c) => {
              const def = PREMADE_CURSORS.find((p) => p.id === c.base);
              return (
                <button
                  key={c.id}
                  className={`cur-cell cur-custom${s.cursorId === c.id ? ' on' : ''}`}
                  onClick={() => setTab({ cursorId: c.id })}
                  title={c.name}
                >
                  {def && <Swatch def={def} color={c.color} size={c.size} />}
                  <span className="cur-name">{c.name}</span>
                  <span className="cur-del" title={t('Delete this custom cursor')} onClick={(e) => { e.stopPropagation(); deleteCustom(c.id); }}>×</span>
                </button>
              );
            })}
          </div>

          <div className="field-section">{t('Make a custom cursor')}</div>
          <div className="cur-builder">
            <select value={base} onChange={(e) => setBase(e.target.value)} title={t('Shape')}>
              {SVG_CURSORS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title={t('Colour')} />
            <input
              type="range" min={CURSOR_MIN_SIZE} max={CURSOR_MAX_SIZE} step={2}
              value={clampCursorSize(size)} onChange={(e) => setSize(Number(e.target.value))} title={t('Size')}
            />
            <span className="range-val">{clampCursorSize(size)}px</span>
            {/* Live preview at true size, over a strip of text. */}
            <span className="cur-preview" style={{ cursor: cursorCss(PREMADE_CURSORS.find((c) => c.id === base), { color, size }) }}>
              {t('hover here to preview')}
            </span>
            <button className="toggle-on" onClick={saveCustom}>{t('Save & use')}</button>
          </div>

          <div className="field-section">{t('This work’s own cursor')}</div>
          {!book && <p className="settings-note">{t('Link this document to its book in Trackyread and the work can have a cursor and crosshair of its own, on every device.')}</p>}
          {book && (
            <>
              <p className="settings-note">
                {theme ? t('“{name}” is this work’s theme.', { name: theme.name }) : t('This work has no theme of its own yet.')}
                {theme?.why ? ` ${theme.why}` : ''}
                {theme && themeOn ? ` ${t('It is in use on this tab, in place of the effects below.')}` : ''}
              </p>
              <div className="xh-bar">
                <button onClick={askTheme} title={t('The AI runner is sent the title, author and genre, never the text, and designs a matching cursor and crosshair. You review it before it is used.')}>🤖 {t('Ask the AI runner to design one')}</button>
                <button onClick={saveTheme} title={t('Keep the cursor and effects below with the book, as this work’s theme')}>{t('Use the effects below for this work')}</button>
                {theme && <button onClick={dropTheme}>✕ {t('Remove the theme')}</button>}
              </div>
              {gone && <div className="mp-undo" role="status">{t('Theme removed.')} <button onClick={() => { saveLibraryBook({ ...book, cursor: gone }); setGone(null); }}>{t('Undo')}</button></div>}
              {msg && <p className="settings-note" role="status">{msg}</p>}
            </>
          )}
          <label className="inline-check">
            <input type="checkbox" checked={themeOn} onChange={(e) => updateGlobal({ workCursor: e.target.checked })} />
            {t('Use each work’s own cursor and crosshair when it has them')}
          </label>

          <div className="field-section">{t('Effects for this tab')}</div>
          <FxEditor fx={fx} onChange={(next) => setTab({ cursorFx: next })} />
          <p className="settings-note">{t('Active cursor:')} <code>{typeof activeCss === 'string' ? activeCss.slice(0, 48) : t('system')}{activeCss.length > 48 ? '…' : ''}</code></p>
        </>
      )}
    </Dialog>
  );
}
