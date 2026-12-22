// The Notes pane's feed: every note that belongs to the open work, from its four homes, sorted by
// where the reader is. "Here" = this section's notes, "general" = the whole work's, "other" = the
// notes of other sections.
//   doc     the document's own notes and highlights (anchored to a word and/or a ToC section)
//   book    the reader's note on the Trackyread book
//   ai      AI notes on the book (some carry a sectionTitle)
//   shared  notes spanning several books or a series
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// → [{ key, src, text, label?, quote?, wordIndex?, sectionTitle? }]
export function gatherNotes({ docNotes = [], book = null, crossNotes = [] } = {}) {
  const out = [];
  for (const n of docNotes) {
    if (n.deleted || !(n.text || n.quote)) continue;
    out.push({ key: `d:${n.id}`, src: 'doc', text: n.text || '', ...(n.quote ? { quote: n.quote } : {}), ...(n.wordIndex != null ? { wordIndex: n.wordIndex } : {}), ...(n.section?.title ? { sectionTitle: n.section.title, sectionStart: n.section.start } : {}) });
  }
  if (book) {
    if (String(book.notes || '').trim()) out.push({ key: 'b', src: 'book', text: String(book.notes).trim() });
    (Array.isArray(book.aiNotes) ? book.aiNotes : []).forEach((n, i) => {
      if (String(n?.text || '').trim()) out.push({ key: `a:${i}`, src: 'ai', type: n.type, text: String(n.text).trim(), ...(n.sectionTitle ? { sectionTitle: String(n.sectionTitle) } : {}) });
    });
    for (const n of crossNotes) {
      if (n.deleted || !String(n.text || '').trim()) continue;
      if ((n.bookIds || []).includes(book.id) || (n.series && book.series && norm(n.series) === norm(book.series))) out.push({ key: `x:${n.id}`, src: 'shared', type: n.type, text: String(n.text).trim() });
    }
  }
  return out;
}

// cur: the current section { title, start, end } (document/toc.js currentChapter), or null.
export function splitNotes(items, cur) {
  const here = [], general = [], other = [];
  for (const it of items) {
    const anchored = it.wordIndex != null, sectioned = !!it.sectionTitle;
    if (!anchored && !sectioned) { general.push(it); continue; }
    const inSpan = cur && anchored && it.wordIndex >= cur.start && it.wordIndex < cur.end;
    const sameTitle = cur && sectioned && norm(it.sectionTitle) === norm(cur.title);
    // An anchored note goes by its position; a section-only note by its title.
    (inSpan || (!anchored && sameTitle) ? here : other).push(it);
  }
  const byPos = (a, b) => (a.wordIndex ?? -1) - (b.wordIndex ?? -1);
  return { here: here.sort(byPos), general, other: other.sort(byPos) };
}
