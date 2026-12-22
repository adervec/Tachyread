// People, places and terms of a book ("who was that again?"), kept on the Trackyread book as `cast`
// and shown in the People & terms pane beside the text. An entry may belong to the section where
// it first matters (sectionTitle) or to the whole work. The AI runner can fill them in
// (coworkOps.js 'cw-cast'); everything it returns passes cleanCast first.
import { sameSection, mapBooksForDataset } from './bookMaps.js';

export const MAX_CAST = 150;    // kept per book
export const MAX_AI_CAST = 40;  // taken from one AI reply per book
export const CAST_KINDS = ['person', 'place', 'term'];

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Outside text (an AI reply, what was typed) → an entry with only known fields, or null.
export function cleanCast(c) {
  if (!c || typeof c !== 'object') return null;
  const name = str(c.name, 80), note = str(c.note, 400), sectionTitle = str(c.sectionTitle, 200);
  if (!name) return null;
  return { name, kind: CAST_KINDS.includes(c.kind) ? c.kind : 'term', ...(note ? { note } : {}), ...(sectionTitle ? { sectionTitle } : {}) };
}
export const sameCast = (a, b) => str(a.name, 80).toLowerCase() === str(b.name, 80).toLowerCase() && sameSection(a.sectionTitle || '-', b.sectionTitle || '-');

// For the AI request: titles and chapter titles only, like the maps request.
export const castBooksForDataset = (books, max = 15) => mapBooksForDataset(books, max, { list: 'cast', wanted: 'castWanted', name: 'name' });
