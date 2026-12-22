import { useEffect, useState } from 'react';
import { getBinding, getLibraryBook } from '../state/storage.js';
import { cleanBookCursor } from './cursorFx.js';

// The Trackyread book a document is linked to, and that work's own cursor theme (book.cursor),
// cleaned: it may have come from the AI runner or another device. { book, theme } (either null).
export function useWorkTheme(cs) {
  const [got, setGot] = useState({ book: null, theme: null });
  useEffect(() => {
    if (!cs) { setGot({ book: null, theme: null }); return undefined; }
    let live = true;
    const load = async () => {
      const map = await getBinding().catch(() => ({}));
      const b = map[cs] ? await getLibraryBook(map[cs]).catch(() => null) : null;
      const book = b && !b.deleted ? b : null;
      if (live) setGot({ book, theme: book?.cursor ? cleanBookCursor(book.cursor) : null });
    };
    load();
    const evs = ['tachyread-library-changed', 'tachyread-library-pulled', 'tachyread-bindings-changed'];
    evs.forEach((e) => window.addEventListener(e, load));
    return () => { live = false; evs.forEach((e) => window.removeEventListener(e, load)); };
  }, [cs]);
  return got;
}
