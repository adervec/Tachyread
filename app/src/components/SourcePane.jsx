import { useEffect, useMemo, useRef, useState } from 'react';
import { alignMap, scrollFor } from '../features/sourceSync.js';
import { filterCss } from '../features/displayFilters.js';
import { cleanHtmlDom } from '../document/sanitizeHtml.js';
import FilterControls from './FilterControls.jsx';
import { t } from '../i18n.js';

// Renders the original document page/section beside the reader, synced to the reading
// position via doc.wordToSegment. PDF pages are rasterized with pdf.js; EPUB sections show
// their (sanitized) source HTML. Plain text/DOCX have no original layout.

// The PDFs this pane has open, most recently shown last. Each is a pdf.js worker holding its own
// copy of the file, and only destroy() ends one, so just the last two stay open: two, because the
// pane can be showing in two places and a document must not be closed under a page still being
// drawn. Going back to an older PDF opens it again from the tab's own bytes.
const pdfCache = new Map(); // checksum → Promise<PDFDocumentProxy>

// Close one of them (the document object has no destroy() of its own in pdf.js 6: it is on the task).
function dropPdf(key) {
  const p = pdfCache.get(key);
  if (!p) return;
  pdfCache.delete(key);
  p.then((pdf) => pdf.loadingTask.destroy()).catch(() => {});
}

// A closed book's PDF goes with it (AppContext says when). Opened again, the book brings its own bytes.
if (typeof window !== 'undefined') window.addEventListener('tachyread-doc-closed', (e) => dropPdf(e.detail?.checksum));

function getPdf(doc) {
  const key = doc.contentChecksum;
  let p = pdfCache.get(key);
  if (!p) {
    p = (async () => {
      const { pdfData } = doc.source; // taken now: the book may be closed and emptied while pdf.js loads
      const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
      const workerUrl = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const task = pdfjs.getDocument({ data: pdfData.slice(0) });
      return task.promise.catch((e) => { task.destroy().catch(() => {}); throw e; }); // a failed open still holds a worker
    })();
    p.catch(() => { if (pdfCache.get(key) === p) pdfCache.delete(key); }); // a failed open can be tried again
  }
  pdfCache.delete(key);
  pdfCache.set(key, p); // (re)insert as the newest
  while (pdfCache.size > 2) dropPdf(pdfCache.keys().next().value);
  return p;
}

// Keep the marker readable without shaking the page: scroll only the pane's own scroller, only
// when the marker leaves the middle of the view, and in one step (features/sourceSync.js).
function keepInView(el) {
  let sc = el?.parentElement;
  while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  if (!sc) return;
  const r = el.getBoundingClientRect(), v = sc.getBoundingClientRect();
  const to = scrollFor(r.top - v.top, r.bottom - v.top, sc.clientHeight, sc.scrollTop);
  if (to != null) sc.scrollTop = to;
}

function PdfSource({ doc, page, curOff, seg, curStyle, curColor }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const markRef = useRef(null);
  const [err, setErr] = useState('');
  const [tokens, setTokens] = useState(null); // per-page word boxes as % of the page: { start, end%, ... }
  const task = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setErr('');
    setTokens(null);
    (async () => {
      let pg = null;
      try {
        const pdf = await getPdf(doc);
        if (cancelled) return;
        pg = await pdf.getPage(page + 1);
        if (cancelled || !canvasRef.current) return;
        const wrapW = wrapRef.current?.clientWidth || 360;
        const base = pg.getViewport({ scale: 1 });
        const scale = Math.max(0.2, (wrapW - 2) / base.width); // canvas ≈ wrap width so the % cursor aligns
        const viewport = pg.getViewport({ scale });
        const canvas = canvasRef.current;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        if (task.current) task.current.cancel();
        task.current = pg.render({ canvasContext: canvas.getContext('2d'), viewport });
        await task.current.promise;
        // Best-effort word cursor: pull the text layer and record each token's box as a % of the
        // page, so the marker tracks the CSS-scaled canvas without pixel math. Tokens are counted
        // the same way (\S+ runs) the reader tokenizes, so `curOff` lines up. ponytail: char-level
        // width within an item is estimated evenly — good enough for a highlight box.
        const tc = await pg.getTextContent();
        if (cancelled) return;
        const boxes = [];
        for (const it of tc.items) {
          const words = (it.str.match(/\S+/g) || []);
          if (!words.length) continue;
          const [x, y] = viewport.convertToViewportPoint(it.transform[4], it.transform[5]);
          const fontH = Math.hypot(it.transform[2], it.transform[3]) * scale;
          const wTotal = (it.width || 0) * scale;
          const chars = it.str.length || 1;
          let ci = 0;
          for (const w of words) {
            const startCol = it.str.indexOf(w, ci); ci = startCol + w.length;
            const wx = x + (startCol / chars) * wTotal;
            const ww = (w.length / chars) * wTotal;
            boxes.push({
              text: w,
              left: (wx / viewport.width) * 100,
              top: ((y - fontH) / viewport.height) * 100,
              w: (ww / viewport.width) * 100,
              h: (fontH / viewport.height) * 100,
            });
          }
        }
        setTokens(boxes);
      } catch (e) {
        if (!cancelled && e?.name !== 'RenderingCancelledException') setErr(String(e?.message || e));
      } finally {
        // Let go of this page's drawing list and decoded pictures, or every page passed stays held.
        // Safe while it is still drawing or being cancelled: pdf.js waits for the render to end.
        try { pg?.cleanup(); } catch { /* the document was closed meanwhile */ }
      }
    })();
    return () => {
      cancelled = true;
      if (task.current) try { task.current.cancel(); } catch { /* noop */ }
    };
  }, [doc, page]);

  // The reader's words for this page matched to the page's own words, once per page.
  const map = useMemo(() => (tokens ? alignMap(doc.words.slice(seg.start, seg.start + seg.len), tokens.map((b) => b.text)) : null), [doc, seg.start, seg.len, tokens]);
  const box = tokens && curOff >= 0 ? tokens[Math.min(map?.[curOff] ?? curOff, tokens.length - 1)] || null : null;
  useEffect(() => { keepInView(markRef.current); }, [box]);

  const wrapStyle = curColor ? { '--src-cur': curColor } : undefined;
  return (
    <div className="source-canvas-wrap source-canvas-cursor" ref={wrapRef} style={wrapStyle}>
      {err ? <div className="source-msg">{t('Could not render page: {error}', { error: err })}</div> : <canvas ref={canvasRef} />}
      {box && <span ref={markRef} className={`src-canvas-mark cur-${curStyle}`} style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${Math.max(box.w, 1.5)}%`, height: `${Math.max(box.h, 1.6)}%` }} />}
    </div>
  );
}

// Marker CSS declarations for the chosen style/colour — used to inject the cursor look into the
// sandboxed HTML iframe (which can't see App.css). The parent-DOM markers (EPUB/PDF) use the
// matching .cur-<style> classes in App.css instead.
export function cursorDecls(style, color) {
  const c = color || '#ffd54f';
  if (style === 'box') return `background:transparent;outline:2px solid ${c};border-radius:3px;box-shadow:0 0 8px 1px ${c};`;
  if (style === 'underline') return `background:transparent;border-bottom:3px solid ${c};`;
  if (style === 'highlight') return `background:color-mix(in srgb, ${c} 42%, transparent);border-radius:2px;`;
  return 'background:#fff;mix-blend-mode:difference;border-radius:3px;box-shadow:0 0 0 2px #fff,0 0 14px 5px rgba(255,255,255,0.5);'; // vortex
}

// Wrap the off-th whitespace-delimited token under root in a marker span (previous marker
// unwrapped first) and return it; off < 0 just clears. Token counting mirrors the reader's
// tokenizer (\S+ runs). `pick(texts)` chooses the token from the list of them (the caller matches
// the reader's words to these, features/sourceSync.js); without it the off-th is taken. `styleCls`
// = the cur-<style> class picking the look.
function markToken(rootDoc, root, off, styleCls, pick) {
  for (const old of root.querySelectorAll('.tx-src-cur')) old.replaceWith(rootDoc.createTextNode(old.textContent));
  root.normalize(); // unwrapping leaves split text nodes; join them so a word is never counted in halves
  if (off < 0) return null;
  const walker = rootDoc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (/^(SCRIPT|STYLE)$/.test(n.parentNode?.nodeName || '') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  // Every token with where it sits, then the one that is the reader's word (alignToken).
  const toks = [];
  let node;
  while ((node = walker.nextNode())) {
    const re = /\S+/g;
    let m;
    while ((m = re.exec(node.nodeValue))) toks.push({ node, at: m.index, text: m[0] });
  }
  const hit = toks[pick ? pick(toks.map((x) => x.text)) : off];
  if (hit) {
    const range = rootDoc.createRange();
    range.setStart(hit.node, hit.at);
    range.setEnd(hit.node, hit.at + hit.text.length);
    const span = rootDoc.createElement('span');
    span.className = `tx-src-cur ${styleCls || 'cur-vortex'}`;
    try { range.surroundContents(span); } catch { return null; }
    return span;
  }
  return null;
}

// The "invert vortex" word marker: difference-blend against whatever the source page looks
// like, so it inverts any styling instead of assuming one.
function EpubSource({ doc, section, curOff, seg, pad, curStyle, curColor }) {
  const ref = useRef(null);
  const html = doc.source.sections[section] || '';
  // This goes into the app's own page, so it is cleaned by the browser's parser here, at the point
  // of use: that covers books stored before the cleaner existed too.
  const safe = useMemo(() => cleanHtmlDom(html), [html]);
  const aligned = useRef({});
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [section]);
  useEffect(() => {
    if (!ref.current) return;
    // Match the reader's words to this section's once, then look each position up.
    const pick = (texts) => {
      if (aligned.current.html !== html || aligned.current.start !== seg.start) aligned.current = { html, start: seg.start, map: alignMap(doc.words.slice(seg.start, seg.start + seg.len), texts) };
      return aligned.current.map[curOff] ?? curOff;
    };
    keepInView(markToken(document, ref.current, curOff, `cur-${curStyle}`, pick));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curOff, section, html, curStyle, seg.start, seg.len]);
  const st = { padding: pad };
  if (curColor) st['--src-cur'] = curColor;
  return <div dir="auto" className="source-html" ref={ref} style={st} dangerouslySetInnerHTML={{ __html: safe }} />;
}

// HTML/Markdown source: a sandboxed iframe (scripts allowed but origin-isolated; document
// scripts were already stripped at parse) carrying the document's OWN stylesheet — so a
// Claude-generated page keeps its theme — plus a tiny injected shim that makes checkboxes
// tickable and reports ticks to the app for per-file persistence.
const FRAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']; // the only keys the frame may pass on
const BASE_SRC_CSS = `
  html { background: #fff; } /* a page with no background of its own gave the Invert marker nothing to invert: it was invisible */
  body { font-family: system-ui, 'Segoe UI', sans-serif; line-height: 1.55; margin: 12px 16px; font-size: 14px; }
  table { border-collapse: collapse; } th, td { border: 1px solid #9993; padding: 3px 8px; text-align: left; }
  pre { background: #8881; padding: 8px 10px; border-radius: 6px; overflow-x: auto; }
  code { background: #8881; padding: 0 3px; border-radius: 3px; }
  blockquote { border-left: 3px solid #8886; margin: 8px 0; padding: 2px 12px; opacity: .85; }
  img { max-width: 100%; } li.task { list-style: none; margin-left: -1.2em; }
`;

function HtmlSource({ doc, section, checks, onCheck, curOff, seg, pad, curStyle, curColor }) {
  const frameRef = useRef(null);
  const html = doc.source.sections[section] || '';
  const styles = doc.source.styles || '';
  const saved = checks?.[section] || [];
  const cursorCss = `.tx-src-cur { ${cursorDecls(curStyle, curColor)} }`;
  const srcdoc = `<!doctype html><html><head><meta charset="utf-8">
    <style>${BASE_SRC_CSS}</style><style>body { margin: ${pad}px ${pad + 4}px; }</style><style>${cursorCss}</style><style>${styles}</style></head><body>${html}
    <script>
      (function () {
        var boxes = Array.prototype.slice.call(document.querySelectorAll('input[type=checkbox]'));
        var saved = ${JSON.stringify(saved)};
        boxes.forEach(function (b, i) {
          b.disabled = false;
          if (saved.indexOf(i) >= 0) b.checked = true; else if (saved.length && !b.hasAttribute('checked')) b.checked = false;
          b.addEventListener('change', function () {
            parent.postMessage({ t: 'src-check', section: ${section}, box: i, on: b.checked }, '*');
          });
        });
        // Current-word cursor: parent posts the token offset; we wrap it and keep it in view.
        var scrollFor = ${scrollFor.toString()};
        // The page's words in order; the app matches its own words to these and names one by its place.
        function words() {
          var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode: function (n) { return /^(SCRIPT|STYLE)$/.test(n.parentNode && n.parentNode.nodeName || '') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
          });
          var toks = [], node;
          while ((node = walker.nextNode())) {
            var re = /\\S+/g, m;
            while ((m = re.exec(node.nodeValue))) toks.push({ node: node, at: m.index, text: m[0] });
          }
          return toks;
        }
        function mark(off) {
          var olds = document.querySelectorAll('.tx-src-cur');
          for (var j = 0; j < olds.length; j++) olds[j].replaceWith(document.createTextNode(olds[j].textContent));
          document.body.normalize();
          if (!(off >= 0)) return;
          var hit = words()[off];
          if (!hit) return;
          var range = document.createRange();
          range.setStart(hit.node, hit.at); range.setEnd(hit.node, hit.at + hit.text.length);
          var span = document.createElement('span'); span.className = 'tx-src-cur';
          try { range.surroundContents(span); } catch (e) { return; }
          var r = span.getBoundingClientRect(), sc = document.scrollingElement || document.documentElement;
          var to = scrollFor(r.top, r.bottom, window.innerHeight, sc.scrollTop);
          if (to != null) sc.scrollTop = to;
        }
        window.addEventListener('message', function (e) {
          if (e.data && e.data.t === 'src-cur') mark(e.data.at);
        });
        // Clicking the page focuses this sandboxed frame — forward the reader's navigation keys
        // so the arrow shortcuts keep working.
        document.addEventListener('keydown', function (e) {
          if (${JSON.stringify(FRAME_KEYS)}.indexOf(e.key) >= 0) {
            e.preventDefault();
            parent.postMessage({ t: 'src-key', key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }, '*');
          }
        });
        parent.postMessage({ t: 'src-ready', section: ${section}, tokens: words().map(function (x) { return x.text; }) }, '*');
      })();
    </script></body></html>`;

  // Latest offset in a ref so the frame's load handshake can request it without re-binding.
  // The frame lists its words when it loads; the reader's words are matched to them once, and the
  // frame is then told which of its words to mark. The frame's content is the document's, so its
  // message is checked: from this frame, a list of strings, bounded.
  const segWords = useMemo(() => doc.words.slice(seg.start, seg.start + seg.len), [doc, seg.start, seg.len]);
  const [map, setMap] = useState(null);
  const at = curOff < 0 ? -1 : map?.[curOff] ?? curOff;
  const offRef = useRef(null);
  offRef.current = { t: 'src-cur', at };
  const curOffRef = useRef(curOff);
  curOffRef.current = curOff;
  useEffect(() => {
    function onMsg(e) {
      if (e.source !== frameRef.current?.contentWindow) return;
      const d = e.data;
      if (d && d.t === 'src-check' && d.section === section && Number.isInteger(d.box) && d.box >= 0 && d.box < 100000) onCheck?.(section, d.box, !!d.on);
      if (d && d.t === 'src-key' && FRAME_KEYS.includes(d.key)) document.dispatchEvent(new KeyboardEvent('keydown', { key: d.key, ctrlKey: !!d.ctrlKey, shiftKey: !!d.shiftKey, bubbles: true }));
      if (d && d.t === 'src-ready') {
        const toks = Array.isArray(d.tokens) ? d.tokens.slice(0, 400000).map((x) => String(x).slice(0, 80)) : null;
        const m = toks ? alignMap(segWords, toks) : null;
        setMap(m);
        const off = offRef.current.at < 0 || !m ? offRef.current.at : m[curOffRef.current] ?? curOffRef.current;
        frameRef.current?.contentWindow?.postMessage({ t: 'src-cur', at: off }, '*');
      }
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [section, onCheck, segWords]);

  // Word moved within the same section — update the marker without reloading the frame.
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ t: 'src-cur', at }, '*');
  }, [at]);

  return (
    <iframe
      ref={frameRef}
      className="source-frame"
      title={t('Original document')}
      sandbox="allow-scripts"
      srcDoc={srcdoc}
    />
  );
}

function ImageSource({ doc, index, frac, curColor }) {
  const url = doc.source.images[index];
  const markRef = useRef(null);
  useEffect(() => { keepInView(markRef.current); }, [frac]);
  // A grabbed page is a flat image with no word geometry, so the cursor is a best-effort progress
  // band at the fraction of the page you've reached (by word count) — a "you're about here" guide.
  const wrapStyle = curColor ? { '--src-cur': curColor } : undefined;
  return (
    <div className="source-canvas-wrap source-canvas-cursor" style={wrapStyle}>
      {url ? <img className="source-image" src={url} alt={t('grabbed page {n}', { n: index + 1 })} /> : <div className="source-msg">{t('No image.')}</div>}
      {url && frac != null && frac >= 0 && <span ref={markRef} className="src-band-mark" style={{ top: `${Math.min(98, frac * 100)}%` }} />}
    </div>
  );
}

const CUR_STYLES = [['vortex', t('Invert')], ['box', t('Box')], ['underline', t('Underline')], ['highlight', t('Highlight')]];
const CUR_COLORS = [['', t('Auto')], ['#ffd54f', t('Amber')], ['#4fd8ff', t('Cyan')], ['#7dff8a', t('Green')], ['#ff7ab0', t('Pink')], ['#ffb04f', t('Orange')], ['#b58cff', t('Purple')], ['#ff5c5c', t('Red')]];

export default function SourcePane({ tab, onPatch, onSourcePage }) {
  const { doc, settings } = tab;
  const idx = settings.wordIndex;
  const src = doc.source;
  // Display-flavour filter over the rendered page (sepia old-paper, noir, thermal… or a custom
  // mix) — pure paint on the source view; the underlying render/OCR text is untouched.
  const [showFx, setShowFx] = useState(false);
  const srcFxCss = filterCss(settings.sourceFilter);
  // Persisted checkbox ticks for html/markdown sources: { [sectionIndex]: [checkboxIndex...] }.
  const checks = settings.sourceChecks || {};
  const onCheck = (section, box, on) => {
    const cur = new Set(checks[section] || []);
    if (on) cur.add(box); else cur.delete(box);
    onPatch?.({ sourceChecks: { ...checks, [section]: [...cur] } });
  };

  if (!src) {
    return (
      <div className="source-pane">
        <div className="source-toolbar"><span>{t('Original')}</span></div>
        <div className="source-msg">{t('No original page view for this format (plain text / DOCX).')}</div>
      </div>
    );
  }

  const wIdx = Math.min(idx, (doc.wordToSegment?.length || 1) - 1);
  const seg = doc.wordToSegment ? doc.wordToSegment[wIdx] || 0 : 0;
  const totalSeg = src.kind === 'pdf' ? src.pageCount : src.kind === 'images' ? src.images.length : src.sections.length;
  const [label, prevLabel, nextLabel] = src.kind === 'pdf' ? [t('PDF page'), t('Previous PDF page'), t('Next PDF page')]
    : src.kind === 'images' ? [t('Grabbed page'), t('Previous grabbed page'), t('Next grabbed page')]
      : src.kind === 'html' ? [t('Section'), t('Previous section'), t('Next section')]
        : [t('EPUB section'), t('Previous EPUB section'), t('Next EPUB section')];

  // Token offset of the current word WITHIN its segment (+ segment length) — text cursors count
  // tokens per section; the image band uses the offset/length fraction. Scan back to the segment
  // boundary, bounded by the segment's length not the whole document.
  const cursorOn = settings.sourceCursor !== false;
  let curOff = -1, segLen = 0;
  if (cursorOn && doc.wordToSegment && doc.words) {
    let start = wIdx;
    while (start > 0 && doc.wordToSegment[start - 1] === seg) start--;
    let end = wIdx;
    while (end + 1 < doc.wordToSegment.length && doc.wordToSegment[end + 1] === seg) end++;
    curOff = wIdx - start;
    segLen = end - start + 1;
  }
  const segAt = { start: wIdx - Math.max(0, curOff), len: segLen };
  const pad = Math.max(0, Number(settings.sourcePad ?? 12));
  const textSource = src.kind === 'html' || src.kind === 'epub';
  const curStyle = settings.sourceCursorStyle || 'vortex';
  const curColor = settings.sourceCursorColor || '';

  return (
    <div className="source-pane">
      <div className="source-toolbar">
        <span className="source-page-nav">
          <button className="src-tool" title={prevLabel} disabled={seg <= 0} onClick={() => onSourcePage?.(-1)}>◀</button>
          <span>{t('{label} {n} / {total}', { label, n: seg + 1, total: totalSeg })}</span>
          <button className="src-tool" title={nextLabel} disabled={seg >= totalSeg - 1} onClick={() => onSourcePage?.(1)}>▶</button>
        </span>
        <span className="source-tools">
          <button
            className={`src-tool${settings.sourceCursor !== false ? ' on' : ''}`}
            title={t('Mark the current word on the page')}
            onClick={() => onPatch?.({ sourceCursor: settings.sourceCursor === false })}
          >◎</button>
          {settings.sourceCursor !== false && (
            <>
              {src.kind !== 'images' && (
                <select className="src-tool-sel" value={curStyle} title={t('Cursor style')} onChange={(e) => onPatch?.({ sourceCursorStyle: e.target.value })}>
                  {CUR_STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              )}
              <select className="src-tool-sel" value={curColor} title={t('Cursor colour')} onChange={(e) => onPatch?.({ sourceCursorColor: e.target.value })}>
                {CUR_COLORS.map(([v, l]) => <option key={v || 'auto'} value={v}>{l}</option>)}
              </select>
            </>
          )}
          {textSource && (
            <>
              <button className="src-tool" title={t('Less page padding')} onClick={() => onPatch?.({ sourcePad: Math.max(0, pad - 4) })}>–</button>
              <button className="src-tool" title={t('More page padding')} onClick={() => onPatch?.({ sourcePad: Math.min(48, pad + 4) })}>+</button>
            </>
          )}
          <button
            className={`src-tool${srcFxCss || showFx ? ' on' : ''}`}
            title={t('Page look — display-flavour filters (old paper, noir, thermal… or your own mix)')}
            onClick={() => setShowFx((v) => !v)}
          >🎛</button>
          <span className="source-sync" title={t('Follows your reading position')}>⟳ {t('synced')}</span>
        </span>
      </div>
      {showFx && (
        <div className="source-fx-panel">
          <FilterControls value={settings.sourceFilter} onChange={(v) => onPatch?.({ sourceFilter: v })} />
        </div>
      )}
      <div className="source-body" style={srcFxCss ? { filter: srcFxCss, WebkitFilter: srcFxCss } : undefined}>
        {src.kind === 'pdf' && <PdfSource doc={doc} page={seg} curOff={curOff} seg={segAt} curStyle={curStyle} curColor={curColor} />}
        {src.kind === 'epub' && <EpubSource doc={doc} section={seg} curOff={curOff} seg={segAt} pad={pad} curStyle={curStyle} curColor={curColor} />}
        {src.kind === 'html' && <HtmlSource doc={doc} section={seg} checks={checks} onCheck={onCheck} curOff={curOff} seg={segAt} pad={pad} curStyle={curStyle} curColor={curColor} />}
        {src.kind === 'images' && <ImageSource doc={doc} index={seg} frac={cursorOn && segLen ? curOff / segLen : -1} curColor={curColor} />}
      </div>
    </div>
  );
}
