// Document format parsers: TXT, DOCX (mammoth), PDF (pdf.js), EPUB (epub.js), HTML, Markdown.
import { readerDocFromText, attachChecksum, countWords } from './readerDocument.js';
import { mdToHtml } from './markdown.js';
import { sanitizeHtml } from './sanitizeHtml.js';
import { resolveLink } from '../features/webGrab.js';
import { t } from '../i18n.js';

async function parseTxt(file, onProgress) {
  onProgress?.({ phase: t('Reading file') });
  const text = await file.text();
  onProgress?.({ phase: t('Building document') });
  return readerDocFromText(text, file.name);
}

async function parseDocx(file, onProgress) {
  onProgress?.({ phase: t('Loading DOCX engine') });
  const mammoth = await import('mammoth/mammoth.browser.js');
  const arrayBuffer = await file.arrayBuffer();
  onProgress?.({ phase: t('Extracting text') });
  const { value } = await mammoth.extractRawText({ arrayBuffer });
  const text = value || '';
  onProgress?.({ phase: t('Building document') });
  return readerDocFromText(text, file.name);
}

// Build a word→segment map so the source-page view can sync to the reading position.
function attachSegments(doc, segmentTexts, source) {
  const map = new Uint32Array(doc.words.length);
  let wi = 0;
  for (let s = 0; s < segmentTexts.length; s++) {
    const n = countWords(segmentTexts[s]); // MUST match readerDocFromText's tokenization exactly
    for (let k = 0; k < n && wi < doc.words.length; k++) map[wi++] = s;
  }
  while (wi < doc.words.length) map[wi++] = Math.max(0, segmentTexts.length - 1);
  doc.wordToSegment = map;
  doc.segmentCount = segmentTexts.length;
  doc.source = source;
}

async function parsePdf(file, onProgress) {
  onProgress?.({ phase: t('Loading PDF engine') });
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
  // Configure worker — Vite worker URL trick
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const buf = await file.arrayBuffer();
  const pdfData = new Uint8Array(buf.slice(0)); // retained for side-by-side page rendering
  const loadingTask = pdfjs.getDocument({ data: buf });
  const pageTexts = [];
  let pageCount;
  try {
    const pdf = await loadingTask.promise;
    pageCount = pdf.numPages;
    for (let p = 1; p <= pageCount; p++) {
      onProgress?.({ phase: t('Extracting pages'), done: p, total: pageCount });
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let lastY = null;
      let line = '';
      const lines = [];
      for (const item of tc.items) {
        const y = item.transform ? item.transform[5] : 0;
        if (lastY !== null && Math.abs(y - lastY) > 2) {
          if (line.trim()) lines.push(line.trim());
          line = '';
        }
        line += item.str + (item.hasEOL ? '\n' : ' ');
        lastY = y;
      }
      if (line.trim()) lines.push(line.trim());
      pageTexts.push(lines.join('\n'));
    }
  } finally {
    // pdf.js starts a worker for every document and hands it the file; only destroy() ends it.
    // Without this each imported PDF left a worker and a copy of its bytes behind until a reload.
    // Not awaited: the import has its text, and must not wait on a worker shutting down. destroy()
    // rejects if the open itself failed, and that error is already on its way out.
    loadingTask.destroy().catch(() => {});
  }
  onProgress?.({ phase: t('Building document') });
  const doc = readerDocFromText(pageTexts.join('\n\n'), file.name);
  attachSegments(doc, pageTexts, { kind: 'pdf', pdfData, pageCount });
  return doc;
}

async function parseEpub(file, onProgress) {
  onProgress?.({ phase: t('Loading EPUB engine') });
  const ePubModule = await import('epubjs');
  const ePub = ePubModule.default || ePubModule;
  const buf = await file.arrayBuffer();
  // 'none': by default epub.js unpacks every picture and font of a zipped book into a blob link as
  // it opens, and nothing ever releases them (its own destroy() revokes the wrong values). Only the
  // sections' text and markup are used here, never those links. ponytail: the stylesheets still get
  // their small links; revoke book.resources.replacementUrls after book.opened if that ever matters.
  const book = ePub(buf, { replacements: 'none' });
  await book.ready;
  const out = [];
  const sections = []; // retained sanitized HTML per spine item for the source view
  const spine = book.spine.spineItems || [];
  // The book's markup is outside text: read its words in a document that can run and load nothing.
  // A live element fires the markup's own onload/onerror handlers the moment it is set, before any
  // cleaning, and fetches its pictures. (The one difference in the words: what sits in a <noscript>.)
  const inert = document.implementation.createHTMLDocument('');
  let si = 0;
  for (const item of spine) {
    onProgress?.({ phase: t('Extracting sections'), done: ++si, total: spine.length });
    try {
      // epub.js resolves load() with the section's <html> ELEMENT (not a Document), so look for its
      // <body> inside it — reading .body / .documentElement off it gave '' and every EPUB opened empty.
      const sdoc = await item.load(book.load.bind(book));
      const root = sdoc?.body || sdoc?.documentElement || sdoc;
      const bodyEl = root?.nodeName?.toLowerCase() === 'body' ? root : (root?.getElementsByTagName?.('body')?.[0] || root);
      const html = bodyEl?.innerHTML || '';
      const tmp = inert.createElement('div');
      tmp.innerHTML = html;
      const text = tmp.innerText || tmp.textContent || '';
      out.push(text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim());
      sections.push(sanitizeHtml(html));
      item.unload();
    } catch {
      out.push('');
      sections.push('');
    }
  }
  const doc = readerDocFromText(out.join('\n\n'), file.name);
  attachSegments(doc, out, { kind: 'epub', sections });
  return doc;
}

// ── HTML & Markdown ───────────────────────────────────────────────────────────────────────────
// Both funnel through one structure-aware pipeline: (md →) HTML → clean DOM → reading-order
// plain text + exact TOC entries from the real h1–h6 headings + per-section sanitized HTML for
// the synced Source view. Scripts, styles, nav bars, hidden elements and comments contribute
// nothing to the word stream — formatting and hidden tagging can't leak into the reader.

// Elements that are chrome/machinery, not prose. Checkboxes are kept — task-list ticks are
// content (the Source view makes them tickable). Templates are handled separately (their content is
// spliced in), so they're NOT skipped here. Dialogs/menus/toolbars and their ARIA roles are chrome.
const SKIP_SEL = 'script,style,noscript,iframe,object,embed,canvas,svg,nav,button,select,'
  + 'input:not([type="checkbox"]),textarea,link,meta,title,dialog,'
  + '[role="dialog"],[role="menu"],[role="menubar"],[role="toolbar"],[role="tablist"],[role="search"],'
  + '[contenteditable],[hidden],[aria-hidden="true"]';
// Elements whose boundaries are line breaks when flattening to text.
const BLOCK_RX = /^(P|DIV|SECTION|ARTICLE|MAIN|ASIDE|HEADER|FOOTER|UL|OL|LI|TABLE|THEAD|TBODY|TFOOT|TR|BLOCKQUOTE|PRE|FIGURE|FIGCAPTION|DL|DT|DD|DETAILS|SUMMARY|H[1-6]|HR|ADDRESS)$/;

// Flatten an element's subtree into reading-order text. Paragraph-level blocks are separated by
// blank lines (the reader treats those as paragraph boundaries); table cells within a row are
// separated by a spaced em-dash so columns don't fuse into one pseudo-word. Headings are
// reported via onHeading(level, title, tokensBeforeHeading) for exact TOC entries.
function domToText(root, onHeading) {
  let out = '';
  let tokens = 0;
  const push = (s) => {
    if (!s) return;
    out += s;
    tokens += (s.match(/\S+/g) || []).length;
  };
  const blockBreak = () => { if (out && !out.endsWith('\n\n')) out = out.replace(/[ \t]+$/, '') + (out.endsWith('\n') ? '\n' : '\n\n'); };

  (function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      push(node.nodeValue.replace(/\s+/g, ' '));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName;
    if (tag === 'BR') { out += '\n'; return; }
    const heading = /^H([1-6])$/.exec(tag);
    if (heading) {
      blockBreak();
      const title = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (title) onHeading?.(Number(heading[1]), title, tokens);
      push(title);
      blockBreak();
      return;
    }
    if (tag === 'PRE') {
      blockBreak();
      push((node.textContent || '').replace(/\n{3,}/g, '\n\n').trim());
      blockBreak();
      return;
    }
    if (tag === 'TR') {
      blockBreak();
      const cells = [...node.children].map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      push(cells.join(' — '));
      blockBreak();
      return;
    }
    const isBlock = BLOCK_RX.test(tag);
    if (isBlock) blockBreak();
    for (const child of node.childNodes) walk(child);
    if (isBlock) blockBreak();
  })(root);

  return { text: out.replace(/\n{3,}/g, '\n\n').trim(), headings: null };
}

// The reading region of a page: the real prose, not the site chrome around it. Many self-contained
// "reader" HTML files wrap the whole book in <main> (or a run of <article>/<section> chapters) and
// surround it with a fixed header, a table-of-contents drawer (<nav>), footers, a TTS panel and
// settings overlays — all of which would otherwise pour into the word stream. Prefer <main>; else a
// wrapper of the article/section chapters; else the body.
// Text an element holds, counting the (inert) content of any <template> inside it — since those get
// spliced in. Lets us tell a real <main> from an empty <main> placeholder that a page fills via JS
// (some readers ship <main></main> and inject the chapters, which live as siblings in the static file).
function richTextLen(el) {
  let txt = el.textContent || '';
  for (const tpl of el.querySelectorAll('template')) txt += tpl.content ? (tpl.content.textContent || '') : '';
  return txt.trim().length;
}
function pickContentRoot(dom) {
  const main = dom.querySelector('main');
  if (main && richTextLen(main) > 200) return main;
  // No <main>, or an empty <main> placeholder → gather the top-level article/section chapters
  // (skip ones nested inside another). This catches readers whose chapters sit as body siblings.
  const chapters = [...dom.querySelectorAll('article, section')]
    .filter((el) => !el.parentElement || !el.parentElement.closest('article, section'));
  if (chapters.length >= 2) {
    const wrap = dom.createElement('div');
    for (const el of chapters) wrap.appendChild(el.cloneNode(true));
    return wrap;
  }
  return dom.body;
}

// Splice each <template>'s inert content into the DOM where the template sits, so section text that a
// page renders client-side from templates is recovered too (DOMParser doesn't run scripts). Empty
// templates are dropped.
function expandTemplates(root) {
  for (const tpl of [...root.querySelectorAll('template')]) {
    const frag = tpl.content && tpl.content.cloneNode(true);
    if (frag && (frag.textContent || '').trim()) tpl.replaceWith(frag);
    else tpl.remove();
  }
}

// Parse an HTML string into { texts, htmls, toc }: sections split at chapter boundaries
// (article/section elements or top-level h1/h2), each with reading-order text and sanitized HTML.
// `rootSelector` (from the interactive structure picker) forces the content region when the auto
// heuristic misses it; falls back to pickContentRoot if the selector matches nothing.
function htmlToSections(htmlString, rootSelector = null) {
  const dom = new DOMParser().parseFromString(htmlString, 'text/html');
  // Keep the document's own CSS (its "theme") for the Source view — inline <style> only; external
  // stylesheets are never fetched.
  const styles = [...dom.querySelectorAll('style')].map((s) => s.textContent || '').join('\n');

  const root = (rootSelector && dom.querySelector(rootSelector)) || pickContentRoot(dom);
  expandTemplates(root);
  // A collapsed <details> is hidden until expanded — keep only its <summary> label, drop the body,
  // so author notes / spoilers folded away by default don't leak into the reading text.
  for (const d of [...root.querySelectorAll('details:not([open])')]) {
    for (const c of [...d.childNodes]) if (!(c.nodeType === 1 && c.tagName === 'SUMMARY')) c.remove();
  }
  // Control rows: a small block built around a button/control (e.g. a "HOLD TO MARK READ" affordance)
  // is chrome, not prose — drop the wrapper so its instruction label doesn't leak. Task-list
  // checkboxes are excluded so their item text survives.
  for (const ctrl of [...root.querySelectorAll('button, select, textarea, input:not([type="checkbox"])')]) {
    const p = ctrl.parentElement;
    if (!p || p === root) continue;
    if ((p.textContent || '').trim().split(/\s+/).filter(Boolean).length <= 6) p.remove();
  }
  root.querySelectorAll(SKIP_SEL).forEach((el) => el.remove());

  // Group children into sections; an <article>/<section>, a top-level h1/h2, or a wrapper starting
  // with one begins a new section. A region with no such structure stays a single section.
  const sections = [];
  let cur = [];
  for (const child of [...root.children]) {
    const tag = child.tagName;
    const startsChapter = /^(ARTICLE|SECTION)$/.test(tag) || /^H[12]$/.test(tag)
      || (child.firstElementChild && /^H[12]$/.test(child.firstElementChild.tagName) && child.children.length > 1);
    if (startsChapter && cur.length) { sections.push(cur); cur = []; }
    cur.push(child);
  }
  if (cur.length) sections.push(cur);
  if (!sections.length) sections.push([root]);

  const texts = [];
  const htmls = [];
  const toc = [];
  let globalTokens = 0;
  for (const nodes of sections) {
    const wrap = dom.createElement('div');
    for (const n of nodes) wrap.appendChild(n.cloneNode(true));
    const { text } = domToText(wrap, (level, title, tokensBefore) => {
      // h1→tier 0, h2→tier 1, h3+→tier 2 (the ToC uses three tiers)
      toc.push({ wordIndex: globalTokens + tokensBefore, title, level: Math.min(2, level - 1) });
    });
    texts.push(text);
    htmls.push(sanitizeHtml(wrap.innerHTML));
    globalTokens += (text.match(/\S+/g) || []).length;
  }
  return { texts, htmls, toc, styles };
}

export function docFromHtmlString(htmlString, fileName, rootSelector = null) {
  const { texts, htmls, toc, styles } = htmlToSections(htmlString, rootSelector);
  const doc = readerDocFromText(texts.join('\n\n'), fileName);
  attachSegments(doc, texts, { kind: 'html', sections: htmls, styles });
  if (toc.length) doc.tocEntries = toc;
  return doc;
}

// Tag every element in an HTML string with a stable index (data-tx-idx) and rank the plausible
// content containers, so the interactive picker can render the page, let the user click a region,
// and re-extract from exactly that element via docFromHtmlString(taggedHtml, name, selectorForIdx).
// Returns { taggedHtml, candidates:[{ idx, tag, id, cls, words, sample }] } (best first). Browser-only
// (needs DOMParser). Ranking = word count with a tag bonus; a parent that merely wraps an already
// listed descendant of near-identical length is dropped so the tightest real container wins.
export function tagHtmlForPicking(htmlString) {
  const dom = new DOMParser().parseFromString(htmlString, 'text/html');
  let i = 0;
  for (const el of dom.body ? dom.body.querySelectorAll('*') : []) el.setAttribute('data-tx-idx', String(i++));
  const wc = (el) => ((el.textContent || '').match(/\S+/g) || []).length;
  const TAG_BONUS = { MAIN: 3, ARTICLE: 2.2, SECTION: 1.5, DIV: 1, BODY: 0.9 };
  const raw = [...(dom.body ? dom.body.querySelectorAll('main, article, section, div, body') : [])]
    .map((el) => ({ el, idx: Number(el.getAttribute('data-tx-idx')), words: wc(el), tag: el.tagName.toLowerCase(),
      id: el.id || '', cls: (typeof el.className === 'string' ? el.className : '').trim() }))
    .filter((c) => c.words >= 25)
    .map((c) => ({ ...c, score: c.words * (TAG_BONUS[c.el.tagName] || 1) }))
    .sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of raw) {
    // Drop a container that just wraps a descendant we already listed with near-identical text.
    if (chosen.some((k) => c.el.contains(k.el) && k.words >= c.words * 0.92)) continue;
    chosen.push(c);
    if (chosen.length >= 10) break;
  }
  const candidates = chosen.map((c) => ({
    idx: c.idx, tag: c.tag, id: c.id, cls: c.cls, words: c.words,
    sample: (c.el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
  }));
  // Serialize a script-free copy for the preview iframe — a reader page's own JS must not run and
  // rewrite the body while the user is picking a region. (Indices were assigned before removal.)
  for (const s of dom.querySelectorAll('script')) s.remove();
  const taggedHtml = '<!doctype html><html><head>'
    + [...dom.head.querySelectorAll('style')].map((s) => s.outerHTML).join('')
    + '</head>' + dom.body.outerHTML + '</html>';
  return { taggedHtml, candidates };
}

// Given two tagged elements, find their common ancestor and the index range of that ancestor's
// direct children spanning from the child holding `a` to the child holding `b` (order-independent).
function siblingRange(a, b) {
  const seen = new Set();
  for (let n = a; n; n = n.parentElement) seen.add(n);
  let common = b;
  while (common && !seen.has(common)) common = common.parentElement;
  common = common || a;
  const kidOf = (node) => { let n = node; while (n && n.parentElement !== common) n = n.parentElement; return n; };
  const kids = [...common.children];
  let i0 = kids.indexOf(kidOf(a)), i1 = kids.indexOf(kidOf(b));
  if (i0 > i1) [i0, i1] = [i1, i0];
  return { common, kids, i0, i1 };
}

// The data-tx-idx values of the top-level blocks a start..end selection spans (for the picker's
// range highlight). `dom` is a parsed tagged document. Single block when end is null/equal to start.
export function htmlRangeChildIdxs(dom, startIdx, endIdx) {
  const a = dom.querySelector(`[data-tx-idx="${startIdx}"]`);
  if (!a) return [];
  const b = (endIdx == null || endIdx === startIdx) ? a : dom.querySelector(`[data-tx-idx="${endIdx}"]`);
  if (!b || a === b) return [startIdx];
  const { kids, i0, i1 } = siblingRange(a, b);
  if (i0 < 0 || i1 < 0) return [startIdx];
  const out = [];
  for (let k = i0; k <= i1; k++) { const id = kids[k].getAttribute?.('data-tx-idx'); if (id != null) out.push(Number(id)); }
  return out.length ? out : [startIdx];
}

// Extract a doc from a RANGE of sibling blocks (start..end, inclusive) rather than a single container
// — so the picker can skip a leading preface / trailing footer that shares the content's parent.
// end == null / start → the single-element path (docFromHtmlString). Browser-only (DOMParser).
export function docFromHtmlRange(taggedHtml, fileName, startIdx, endIdx) {
  if (endIdx == null || endIdx === startIdx) return docFromHtmlString(taggedHtml, fileName, `[data-tx-idx="${startIdx}"]`);
  const dom = new DOMParser().parseFromString(taggedHtml, 'text/html');
  const a = dom.querySelector(`[data-tx-idx="${startIdx}"]`);
  const b = dom.querySelector(`[data-tx-idx="${endIdx}"]`);
  if (!a) throw new Error(t('Region not found.'));
  if (!b) return docFromHtmlString(taggedHtml, fileName, `[data-tx-idx="${startIdx}"]`);
  const { kids, i0, i1 } = siblingRange(a, b);
  const styles = [...dom.querySelectorAll('style')].map((s) => s.outerHTML).join('');
  const wrap = dom.createElement('div');
  wrap.setAttribute('data-tx-root', '1');
  for (let k = i0; k <= i1; k++) wrap.appendChild(kids[k].cloneNode(true));
  const html = `<!doctype html><html><head>${styles}</head><body>${wrap.outerHTML}</body></html>`;
  return docFromHtmlString(html, fileName, '[data-tx-root]');
}

// Ordered, de-duplicated followable links inside a tagged region (or the whole page when regionIdx is
// null) — for following a table-of-contents page's chapter links. Resolved same-site + absolute via
// resolveLink; in-page anchors and the ToC page's own URL are dropped. Browser-only (DOMParser).
export function collectLinks(taggedHtml, regionIdx, baseUrl) {
  const dom = new DOMParser().parseFromString(taggedHtml, 'text/html');
  const scope = (regionIdx != null && dom.querySelector(`[data-tx-idx="${regionIdx}"]`)) || dom.body;
  if (!scope) return [];
  let selfUrl = '';
  try { const b = new URL(baseUrl); b.hash = ''; selfUrl = b.href; } catch { /* no base */ }
  const out = [], seen = new Set();
  for (const a of scope.querySelectorAll('a[href]')) {
    const abs = resolveLink(a.getAttribute('href') || '', baseUrl);
    if (!abs || abs === selfUrl || seen.has(abs)) continue;
    seen.add(abs);
    out.push({ url: abs, text: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
  }
  return out;
}

// The reading content of a fetched page as sanitized HTML + a title — used to stitch each followed
// ToC link into one book. Reuses the same content-root heuristic and chrome-stripping as the file
// pipeline. Browser-only (DOMParser).
export function contentHtmlOf(htmlString) {
  const dom = new DOMParser().parseFromString(htmlString, 'text/html');
  const root = pickContentRoot(dom);
  expandTemplates(root);
  root.querySelectorAll(SKIP_SEL).forEach((el) => el.remove());
  // Use the page's leading heading as the section title and REMOVE it, so buildDocFromPages' wrapper
  // <h1> isn't a duplicate heading (which would also double every ToC entry).
  const titleM = htmlString.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const lead = root.querySelector('h1, h2');
  let title = '';
  if (lead) { title = (lead.textContent || '').replace(/\s+/g, ' ').trim(); lead.remove(); }
  if (!title) title = (titleM?.[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return { title, html: sanitizeHtml(root.innerHTML) };
}

const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Stitch a list of followed pages ({ title, html }) into ONE document — each page an <article> with an
// <h1> title, so the normal HTML pipeline splits it into sections and builds a ToC from the titles.
export function buildDocFromPages(pages, fileName) {
  const body = pages
    .map((p) => `<article><h1>${escHtml(p.title || 'Section')}</h1>${p.html || ''}</article>`)
    .join('\n');
  return docFromHtmlString(`<!doctype html><html><head></head><body>${body}</body></html>`, fileName);
}

// A readable document name derived from a URL — its <title>/<h1> is preferred by the caller; this is
// the fallback: the last meaningful path segment, else the hostname.
export function nameFromUrl(url) {
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    const base = decodeURIComponent(seg).replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_]+/g, ' ').trim();
    return base || u.hostname.replace(/^www\./, '');
  } catch {
    return 'Web page';
  }
}

// Turn fetched/pasted web content into an opened-ready doc. HTML (auto-detected, or forced via
// `asHtml`) goes through the same structure-aware pipeline as .html files (readability + source view
// + ToC); anything else is treated as plain text. A checksum is attached so openDoc can adopt it.
export async function docFromWebContent(content, { url = '', asHtml = null } = {}) {
  const looksHtml = asHtml != null ? asHtml : /<\/?(?:html|body|main|article|section|div|p|h[1-6]|ul|ol|table)\b/i.test(content);
  let doc;
  if (looksHtml) {
    const titleM = content.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const h1M = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = (titleM?.[1] || h1M?.[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    doc = docFromHtmlString(content, title || nameFromUrl(url));
  } else {
    doc = readerDocFromText(content.replace(/\r\n?/g, '\n'), nameFromUrl(url));
  }
  if (url) doc.sourceUrl = url;
  await attachChecksum(doc);
  return doc;
}

async function parseHtml(file, onProgress) {
  onProgress?.({ phase: t('Converting HTML') });
  const doc = docFromHtmlString(await file.text(), file.name);
  onProgress?.({ phase: t('Building document') });
  return doc;
}

async function parseMarkdown(file, onProgress) {
  onProgress?.({ phase: t('Rendering Markdown') });
  const doc = docFromHtmlString(mdToHtml(await file.text()), file.name);
  onProgress?.({ phase: t('Building document') });
  return doc;
}

// onProgress({ phase, done?, total? }) drives the import wizard's progress bars.
export async function parseFile(file, onProgress) {
  const name = (file.name || '').toLowerCase();
  let doc;
  if (name.endsWith('.docx')) doc = await parseDocx(file, onProgress);
  else if (name.endsWith('.pdf')) doc = await parsePdf(file, onProgress);
  else if (name.endsWith('.epub')) doc = await parseEpub(file, onProgress);
  else if (name.endsWith('.html') || name.endsWith('.htm') || name.endsWith('.xhtml')) doc = await parseHtml(file, onProgress);
  else if (name.endsWith('.md') || name.endsWith('.markdown')) doc = await parseMarkdown(file, onProgress);
  else doc = await parseTxt(file, onProgress);
  onProgress?.({ phase: t('Indexing & fingerprinting') });
  await attachChecksum(doc);
  return doc;
}

export async function parseClipboardText() {
  const text = await navigator.clipboard.readText();
  const doc = readerDocFromText(text || '', 'Clipboard');
  await attachChecksum(doc);
  return doc;
}
