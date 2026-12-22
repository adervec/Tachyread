import { useEffect, useState } from 'react';
import { getBinding, getLibraryBook, saveLibraryBook, getJourneyAi, saveJourneyAi } from '../state/storage.js';
import { getTocEntries, currentChapter } from '../document/toc.js';
import { mapsFor } from '../features/bookMaps.js';
import { cleanCast, sameCast, CAST_KINDS, MAX_CAST } from '../features/bookCast.js';
import { markDue } from '../features/coworkActions.js';
import { t } from '../i18n.js';

const ICON = { person: '👤', place: '📍', term: '🔤' };
// i18n-keys: person | place | term

// People, places and terms beside the text ("who was that again?"): the ones that belong to this
// section, then the ones that matter throughout, then the rest (collapsed, so nothing ahead is
// shown unasked). Kept on the document's Trackyread book like the maps; the AI runner can fill the
// list in (Trackyread → AI → "People and terms for books").
export default function CastPane({ tab, onLinkBook, onStatus }) {
  const cs = tab.doc.contentChecksum;
  const [book, setBook] = useState(undefined); // undefined = loading, null = not linked to a book
  const [form, setForm] = useState(null);       // the add form, when open
  const [gone, setGone] = useState(null);       // { entry, at } just removed: Undo for a few seconds

  useEffect(() => {
    let live = true;
    const load = async () => {
      const map = await getBinding().catch(() => ({}));
      const b = map[cs] ? await getLibraryBook(map[cs]).catch(() => null) : null;
      if (live) setBook(b && !b.deleted ? b : null);
    };
    load();
    const evs = ['tachyread-library-changed', 'tachyread-library-pulled', 'tachyread-bindings-changed'];
    evs.forEach((e) => window.addEventListener(e, load));
    return () => { live = false; evs.forEach((e) => window.removeEventListener(e, load)); };
  }, [cs]);
  useEffect(() => { if (!gone) return undefined; const id = setTimeout(() => setGone(null), 8000); return () => clearTimeout(id); }, [gone]);

  const entries = getTocEntries(tab);
  const cur = entries.length ? currentChapter(entries, tab.settings.wordIndex, tab.doc.words.length) : null;
  const curTitle = cur && cur.index >= 0 ? cur.title : '';
  const cast = Array.isArray(book?.cast) ? book.cast : [];
  const f = mapsFor(cast, curTitle); // the same split as maps: here, the whole work, elsewhere

  const save = async (next) => { const b = { ...book, cast: next.slice(-MAX_CAST) }; setBook(b); await saveLibraryBook(b); };
  async function add(e) {
    e.preventDefault();
    const c = cleanCast({ ...form, sectionTitle: form.here ? curTitle : '' });
    if (!c || cast.some((x) => sameCast(x, c))) { onStatus?.(t('That name is empty or already listed.')); return; }
    await save([...cast, { ...c, by: 'me', createdAt: Date.now() }]);
    setForm(null);
  }
  async function remove(m) { setGone({ entry: cast[m.i], at: m.i }); await save(cast.filter((_, i) => i !== m.i)); }
  async function undo() { const next = [...cast]; next.splice(Math.min(gone.at, next.length), 0, gone.entry); setGone(null); await save(next); }
  async function ask() {
    const b = { ...book, castWanted: Date.now(), mapSections: entries.slice(0, 80).map((en) => String(en.title || '').slice(0, 120)).filter(Boolean) };
    setBook(b); await saveLibraryBook(b);
    const ai = await getJourneyAi().catch(() => null);
    const due = markDue(ai, 'cw-cast');
    if (due) await saveJourneyAi(due);
    onStatus?.(due
      ? t('Asked. The AI runner lists people and terms on its next run; review what it finds under Trackyread → AI.')
      : t('Marked. Run “People and terms for books” under Trackyread → AI (or give it a schedule there), then review what comes back.'));
  }
  const row = (m) => (
    <div key={m.i} className="np-note">
      <div className="np-meta">
        <span className="np-src"><span aria-hidden="true">{ICON[m.kind] || ICON.term}</span> {t(m.kind)}</span>
        {m.sectionTitle && <span className="np-sec" title={m.sectionTitle}>{m.sectionTitle}</span>}
        {m.by === 'ai' && <span>{t('AI')}</span>}
        <button className="link-btn" onClick={() => remove(m)} aria-label={t('Remove “{title}”', { title: m.name })}>✕</button>
      </div>
      <p className="np-text" dir="auto"><b>{m.name}</b>{m.note ? ` — ${m.note}` : ''}</p>
    </div>
  );

  return (
    <div className="toc-pane cast-pane">
      <div className="toc-toolbar">
        <span className="toc-title-label">{t('People & terms')}</span>
        <span style={{ flex: 1 }} />
        {book && <button onClick={() => setForm(form ? null : { name: '', kind: 'person', note: '', here: false })} className={form ? 'on' : ''} title={t('Add a person, a place or a term')}>＋ {t('Add')}</button>}
        {book && <button onClick={ask} title={t('Ask the AI runner to list the people, places and terms of this book. It is sent the title, author and chapter titles, never the text.')}>🤖 {t('Find them')}</button>}
      </div>
      {gone && <div className="mp-undo" role="status">{t('Removed “{title}”.', { title: gone.entry.name })} <button onClick={undo}>{t('Undo')}</button></div>}
      {form && book && (
        <form className="mp-add" onSubmit={add}>
          <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus enterKeyHint="next" maxLength={80} placeholder={t('Name')} aria-label={t('Name')} />
          <div className="mp-chips" role="radiogroup" aria-label={t('Kind')}>
            {CAST_KINDS.map((k) => <button type="button" key={k} role="radio" aria-checked={form.kind === k} className={form.kind === k ? 'on' : ''} onClick={() => setForm({ ...form, kind: k })}>{ICON[k]} {t(k)}</button>)}
          </div>
          <input type="text" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={400} enterKeyHint="done" placeholder={t('Who or what, in a sentence')} aria-label={t('Who or what, in a sentence')} />
          {curTitle && <label className="inline-check"><input type="checkbox" checked={form.here} onChange={(e) => setForm({ ...form, here: e.target.checked })} /> {t('Only for this section ({section})', { section: curTitle })}</label>}
          <div className="mp-add-acts"><button type="submit" className="toggle-on">{t('Save')}</button><button type="button" onClick={() => setForm(null)}>{t('Cancel')}</button></div>
        </form>
      )}
      <div className="toc-table-scroll mp-body">
        {book === null && (
          <div className="toc-empty">
            {t('People and terms are kept with the book in Trackyread, so they follow you to every device. Link this document to its book first.')}
            <button onClick={onLinkBook}>{t('Link to a book…')}</button>
          </div>
        )}
        {book && !cast.length && !form && (
          <div className="toc-empty">
            {t('Nobody listed for this book yet. Add a person, a place or a term, or let the AI runner list them.')}
            <button onClick={ask}>🤖 {t('Find them')}</button>
          </div>
        )}
        {f.here.length > 0 && <><div className="np-h">{t('Here: {section}', { section: curTitle })}</div>{f.here.map(row)}</>}
        {f.general.length > 0 && <><div className="np-h">{t('The whole work')}</div>{f.general.map(row)}</>}
        {f.other.length > 0 && (
          <details>
            <summary className="np-h">{t.n('{n} in other sections', '{n} in other sections', f.other.length)}</summary>
            {f.other.map(row)}
          </details>
        )}
      </div>
    </div>
  );
}
