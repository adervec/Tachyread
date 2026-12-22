import { useEffect, useMemo, useState } from 'react';
import { getNotes, saveNote, getBinding, getLibraryBook, getCrossNotes } from '../state/storage.js';
import { getTocEntries, currentChapter } from '../document/toc.js';
import { gatherNotes, splitNotes } from '../features/notesNear.js';
import { AI_NOTE_TYPES } from '../features/journeyAi.js';
import { t } from '../i18n.js';

// Notes beside the text: this section's notes on top (they change as you read on), then the notes
// on the whole work, then the rest. It gathers the document's own notes and highlights, your note
// on the Trackyread book, the AI's notes on it and notes shared across books (features/notesNear.js).
// Writing a note here anchors it to where you are; editing and deleting stay in the Notes window.
export default function NotesPane({ tab, onJumpWord, onOpenNotes }) {
  const cs = tab.doc.contentChecksum;
  const [src, setSrc] = useState({ docNotes: [], book: null, crossNotes: [] });
  const [draft, setDraft] = useState('');

  useEffect(() => {
    let live = true;
    const load = async () => {
      const [docNotes, map, crossNotes] = await Promise.all([getNotes(cs), getBinding().catch(() => ({})), getCrossNotes().catch(() => [])]);
      const book = map[cs] ? await getLibraryBook(map[cs]).catch(() => null) : null;
      if (live) setSrc({ docNotes, book: book && !book.deleted ? book : null, crossNotes });
    };
    load();
    const evs = ['tr-notes', 'tachyread-library-changed', 'tachyread-library-pulled', 'tachyread-bindings-changed'];
    evs.forEach((e) => window.addEventListener(e, load));
    return () => { live = false; evs.forEach((e) => window.removeEventListener(e, load)); };
  }, [cs]);

  const entries = getTocEntries(tab);
  const cur = entries.length ? currentChapter(entries, tab.settings.wordIndex, tab.doc.words.length) : null;
  const curKey = cur ? `${cur.start}:${cur.end}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(() => splitNotes(gatherNotes(src), cur), [src, curKey]);
  const total = parts.here.length + parts.general.length + parts.other.length;

  async function add() {
    const text = draft.trim();
    if (!text) return;
    await saveNote(cs, { text, wordIndex: tab.settings.wordIndex, section: cur && cur.index >= 0 ? { title: cur.title, start: cur.start } : null });
    setDraft('');
  }
  // Where a note points: its own word, else the start of the section it names.
  const target = (n) => (n.wordIndex != null ? n.wordIndex : n.sectionTitle ? (entries.find((e) => String(e.title).trim().toLowerCase() === String(n.sectionTitle).trim().toLowerCase())?.wordIndex ?? null) : null);
  const SRC = { doc: t('Note'), book: t('Your book note'), ai: t('AI'), shared: t('Shared') };
  const row = (n) => {
    const at = target(n);
    return (
      <div key={n.key} className={`np-note np-${n.src}`}>
        <div className="np-meta">
          <span className="np-src">{n.src === 'ai' && AI_NOTE_TYPES[n.type] ? AI_NOTE_TYPES[n.type] : SRC[n.src]}</span>
          {n.sectionTitle && <span className="np-sec" title={n.sectionTitle}>{n.sectionTitle}</span>}
          {at != null && <button className="link-btn" onClick={() => onJumpWord(at)} title={t('Go to where this note points')}>{t('Go there')}</button>}
        </div>
        {n.quote && <blockquote className="np-quote" dir="auto">{n.quote}</blockquote>}
        {n.text && <p className="np-text" data-clamp="6" dir="auto">{n.text}</p>}
      </div>
    );
  };

  return (
    <div className="toc-pane notes-pane">
      <div className="toc-toolbar">
        <span className="toc-title-label">{t('Notes')}</span>
        <span style={{ flex: 1 }} />
        <button onClick={onOpenNotes} title={t('Open the Notes window: edit, delete, highlights and the AI discussion')}>{t('All notes…')}</button>
      </div>
      <form className="np-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} enterKeyHint="done" placeholder={t('Add a note here…')} aria-label={t('Add a note at the current position')} />
        <button type="submit" disabled={!draft.trim()}>{t('Add')}</button>
      </form>
      <div className="toc-table-scroll np-list">
        {total === 0 && <div className="toc-empty">{t('No notes on this work yet. A note you add here is pinned to where you are reading; notes on its book in Trackyread show here too.')}</div>}
        {parts.here.length > 0 && <><div className="np-h">{cur ? t('Here: {section}', { section: cur.title }) : t('Here')}</div>{parts.here.map(row)}</>}
        {parts.general.length > 0 && <><div className="np-h">{t('The whole work')}</div>{parts.general.map(row)}</>}
        {parts.other.length > 0 && (
          <details className="np-other" open={parts.here.length + parts.general.length === 0}>
            <summary className="np-h">{t.n('{n} note elsewhere in the text', '{n} notes elsewhere in the text', parts.other.length)}</summary>
            {parts.other.map(row)}
          </details>
        )}
      </div>
    </div>
  );
}
