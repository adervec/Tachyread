import { useEffect, useState } from 'react';
import { getBinding, getLibraryBook, saveLibraryBook, getJourneyAi, saveJourneyAi } from '../state/storage.js';
import { getTocEntries, currentChapter } from '../document/toc.js';
import { cleanMap, parsePlace, tileAt, mapsFor, MAX_MAPS } from '../features/bookMaps.js';
import { markDue } from '../features/coworkActions.js';
import { t } from '../i18n.js';

// ponytail: OpenStreetMap's public tiles, which suit one reader looking at a few places. Make the
// tile address a setting (any z/x/y server works) if that policy or the reader's taste changes.
const TILE = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

// A place, drawn from map tiles around its marker. ponytail: zoom buttons, no dragging; the links
// underneath open the same spot in a full map. A map library earns its weight once panning matters.
function TileMap({ lat, lon, zoom, label }) {
  const [z, setZ] = useState(zoom);
  const { x, y, n } = tileAt(lat, lon, z);
  const tiles = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tx = Math.floor(x) + dx, ty = Math.floor(y) + dy;
    if (ty < 0 || ty >= n) continue;
    tiles.push({ key: `${tx}:${ty}`, src: TILE(z, ((tx % n) + n) % n, ty), left: Math.round((tx - x) * 256), top: Math.round((ty - y) * 256) });
  }
  return (
    <div className="map-tiles" role="img" aria-label={t('Map of {place}', { place: label })}>
      <div className="map-anchor">
        {tiles.map((tl) => <img key={tl.key} src={tl.src} alt="" width="256" height="256" loading="lazy" draggable="false" style={{ left: tl.left, top: tl.top }} />)}
        <span className="map-pin" aria-hidden="true">📍</span>
      </div>
      <div className="map-zoom">
        <button onClick={() => setZ(Math.min(17, z + 1))} disabled={z >= 17} aria-label={t('Zoom in')}>+</button>
        <button onClick={() => setZ(Math.max(1, z - 1))} disabled={z <= 1} aria-label={t('Zoom out')}>−</button>
      </div>
      <a className="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>
  );
}

// Maps beside the text: a real place drawn from map tiles, or a picture of a map (a fictional world,
// an old map) by its web address. Maps live on the document's Trackyread book, so they follow the
// library to every device; one that names a section shows while you are in that section. The AI
// runner can find them for a book (Trackyread → AI → "Maps for books").
export default function MapsPane({ tab, onLinkBook, onStatus }) {
  const cs = tab.doc.contentChecksum;
  const [book, setBook] = useState(undefined); // undefined = loading, null = not linked to a book
  const [pick, setPick] = useState(null);       // a map chosen by hand (its index), until the section changes
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', where: '', note: '', here: false });
  const [gone, setGone] = useState(null);       // { map, at } just removed: Undo for a few seconds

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
  useEffect(() => { setPick(null); }, [curTitle]); // a new section goes back to following the text

  const maps = Array.isArray(book?.maps) ? book.maps : [];
  const f = mapsFor(maps, curTitle);
  const order = [...f.here, ...f.general, ...f.other];
  const shown = order.find((m) => m.i === pick) || f.here[0] || f.general[0] || order[0] || null;
  const safe = (u) => (window.appFont?.safeUrl ? window.appFont.safeUrl(u) : /^https:\/\//i.test(u) ? u : '');

  const save = async (next) => { const b = { ...book, maps: next.slice(-MAX_MAPS) }; setBook(b); await saveLibraryBook(b); };
  async function add(e) {
    e.preventDefault();
    const place = parsePlace(form.where);
    const m = cleanMap({
      ...(place ? { kind: 'place', ...place, zoom: place.zoom || 8 } : { kind: 'image', url: form.where.trim() }),
      title: form.title.trim() || (place ? form.where.trim() : t('Map')), note: form.note, sectionTitle: form.here ? curTitle : '',
    });
    if (!m) { onStatus?.(t('That is not a place or a picture address. Paste coordinates like 48.85, 2.35, a link from any map service, or the https address of a map picture.')); return; }
    await save([...maps, { ...m, by: 'me', createdAt: Date.now() }]);
    setPick(maps.length); setAdding(false); setForm({ title: '', where: '', note: '', here: false });
  }
  async function remove(m) {
    setGone({ map: maps[m.i], at: m.i });
    setPick(null);
    await save(maps.filter((_, i) => i !== m.i));
  }
  async function undo() { const next = [...maps]; next.splice(Math.min(gone.at, next.length), 0, gone.map); setGone(null); await save(next); }
  // Ask the AI runner: the book is marked as wanting maps, with its section titles (titles only,
  // never the text), and the operation is made due if it has a schedule.
  async function ask() {
    const b = { ...book, mapsWanted: Date.now(), mapSections: entries.slice(0, 80).map((en) => String(en.title || '').slice(0, 120)).filter(Boolean) };
    setBook(b); await saveLibraryBook(b);
    const ai = await getJourneyAi().catch(() => null);
    const due = markDue(ai, 'cw-maps');
    if (due) await saveJourneyAi(due);
    onStatus?.(due
      ? t('Asked. The AI runner looks for maps on its next run; review what it finds under Trackyread → AI.')
      : t('Marked. Run “Maps for books” under Trackyread → AI (or give it a schedule there), then review what comes back.'));
  }

  return (
    <div className="toc-pane maps-pane">
      <div className="toc-toolbar">
        <span className="toc-title-label">{t('Maps')}</span>
        <span style={{ flex: 1 }} />
        {book && <button onClick={() => setAdding(!adding)} className={adding ? 'on' : ''} title={t('Add a place or a map picture')}>＋ {t('Add')}</button>}
        {book && <button onClick={ask} title={t('Ask the AI runner to find maps for this book. It is sent the title, author and chapter titles, never the text.')}>🤖 {t('Find maps')}</button>}
      </div>
      {gone && <div className="mp-undo" role="status">{t('Removed “{title}”.', { title: gone.map.title })} <button onClick={undo}>{t('Undo')}</button></div>}
      {adding && book && (
        <form className="mp-add" onSubmit={add}>
          <input type="text" value={form.where} onChange={(e) => setForm({ ...form, where: e.target.value })} required autoFocus enterKeyHint="next"
            placeholder={t('48.85, 2.35 · a map link · or a picture address (https)')} aria-label={t('Coordinates, a link from any map service, or the address of a map picture')} />
          <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('Name (e.g. Ithaca)')} aria-label={t('Name of the map')} maxLength={120} />
          <input type="text" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t('Note (optional)')} aria-label={t('Note')} maxLength={600} />
          {curTitle && <label className="inline-check"><input type="checkbox" checked={form.here} onChange={(e) => setForm({ ...form, here: e.target.checked })} /> {t('Only for this section ({section})', { section: curTitle })}</label>}
          <div className="mp-add-acts"><button type="submit" className="toggle-on">{t('Save map')}</button><button type="button" onClick={() => setAdding(false)}>{t('Cancel')}</button></div>
        </form>
      )}
      <div className="toc-table-scroll mp-body">
        {book === null && (
          <div className="toc-empty">
            {t('Maps are kept with the book in Trackyread, so they follow you to every device. Link this document to its book first.')}
            <button onClick={onLinkBook}>{t('Link to a book…')}</button>
          </div>
        )}
        {book && !maps.length && !adding && (
          <div className="toc-empty">
            {t('No maps for this book yet. Add a place or a picture of a map, or let the AI runner find them.')}
            <button onClick={() => setAdding(true)}>＋ {t('Add a map')}</button>
          </div>
        )}
        {order.length > 1 && (
          <div className="mp-chips" role="tablist" aria-label={t('Maps of this book')}>
            {order.map((m) => (
              <button key={m.i} role="tab" aria-selected={shown?.i === m.i} className={`${shown?.i === m.i ? 'on' : ''}${f.other.includes(m) ? ' dim' : ''}`} onClick={() => setPick(m.i)} title={m.sectionTitle || t('The whole work')}>
                {m.kind === 'image' ? '🖼' : '📍'} {m.title}
              </button>
            ))}
          </div>
        )}
        {shown && (
          <div className="mp-map">
            <div className="mp-title"><b>{shown.title}</b>{shown.sectionTitle && <span className="np-sec">{shown.sectionTitle}</span>}{shown.by === 'ai' && <span className="np-src">{t('AI')}</span>}</div>
            {shown.kind === 'place'
              ? <TileMap key={`${shown.lat},${shown.lon},${shown.zoom}`} lat={shown.lat} lon={shown.lon} zoom={shown.zoom || 6} label={shown.title} />
              : safe(shown.url) && <a href={safe(shown.url)} target="_blank" rel="noopener noreferrer" title={t('Open the picture full size')}><img className="mp-img" src={safe(shown.url)} alt={shown.title} loading="lazy" referrerPolicy="no-referrer" /></a>}
            {shown.note && <p className="np-text" data-clamp="6" dir="auto">{shown.note}</p>}
            <div className="mp-acts">
              {shown.kind === 'place' && <a href={`geo:${shown.lat},${shown.lon}?z=${shown.zoom || 6}`} title={t('Open this place in the maps app this device uses')}>{t('Open in my maps app')}</a>}
              {shown.kind === 'place' && <a href={`https://www.openstreetmap.org/?mlat=${shown.lat}&mlon=${shown.lon}#map=${shown.zoom || 6}/${shown.lat}/${shown.lon}`} target="_blank" rel="noopener noreferrer">OpenStreetMap</a>}
              <button onClick={() => remove(shown)} aria-label={t('Remove the map “{title}”', { title: shown.title })}>✕ {t('Remove')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
