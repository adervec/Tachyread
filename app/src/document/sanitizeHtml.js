// Strip executable / dangerous content from retained document HTML (EPUB spine items, HTML/Markdown
// source sections) before it's rendered. The EPUB source view injects this via dangerouslySetInnerHTML
// into the SAME-ORIGIN app DOM (unlike the HTML source, which is origin-isolated in a sandboxed
// iframe), so a malicious EPUB could otherwise run script in the app origin and read IndexedDB /
// localStorage (reading history, notes, stored API keys). This must remove not just <script> but every
// element that can execute or load code, and every inline handler / dangerous URI scheme.
//
// Regex-based so it runs anywhere (incl. node tests). It closes the demonstrated auto-exec vectors
// (iframe srcdoc, object/embed data, on* handlers, javascript:/vbscript:/data:text-html). Legitimate
// content — text, headings, images, tables, links, inline <style> — is preserved. Pure; see test.

// Tags that can execute or load code, or reframe the document — removed WITH their content.
const DANGEROUS_TAGS = 'script|iframe|object|embed|frame|frameset|applet|base|meta|link|svg|math|template|noscript';

export function sanitizeHtml(html) {
  return String(html == null ? '' : html)
    // remove dangerous elements including everything between their tags (non-greedy, back-referenced)
    .replace(new RegExp(`<(${DANGEROUS_TAGS})\\b[\\s\\S]*?</\\1\\s*>`, 'gi'), '')
    // …and any stray self-closing / unclosed remnants of those same tags
    .replace(new RegExp(`</?(?:${DANGEROUS_TAGS})\\b[^>]*>`, 'gi'), '')
    // strip EVERY inline event handler — quoted OR unquoted (on click/error/load/…)
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // srcdoc can carry a whole nested document; the structure picker's index attr is never shown
    .replace(/\ssrcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\sdata-tx-idx="[^"]*"/gi, '')
    // neutralize dangerous URI schemes anywhere they appear (attr values), whitespace-tolerant
    .replace(/(?:javascript|vbscript)\s*:/gi, 'blocked:')
    .replace(/data\s*:\s*text\/html/gi, 'blocked:');
}

// The cleaner for markup that goes into the app's OWN page (the EPUB source view). The regex pass
// above can be sidestepped (a handler written after "/", a scheme spelled with entities, a comment
// that HTML reads differently from XML), so this one asks the browser: parse where nothing runs,
// drop by element and by attribute, and hand back markup the same parser reads the same way. What
// could be read differently the second time is dropped too: comments, foreign content (anything
// not HTML), and the raw-text oddities. Browser only; scripts/smoke.mjs opens a book of probes.
const DROP = new Set(`${DANGEROUS_TAGS}|noembed|noframes|plaintext|xmp`.split('|'));
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'data', 'ping', 'cite', 'longdesc', 'manifest', 'codebase']);
const BAD_URL = /^(?:javascript|vbscript):|^data:text\/html/i;

export function cleanHtmlDom(html) {
  const inert = document.implementation.createHTMLDocument('');
  const root = inert.createElement('div');
  root.innerHTML = String(html == null ? '' : html);
  const walker = inert.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT);
  const drop = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType !== 1 || n.namespaceURI !== 'http://www.w3.org/1999/xhtml' || DROP.has(n.localName)) { drop.push(n); continue; }
    for (const a of [...n.attributes]) {
      const name = a.name.toLowerCase();
      // A URL's scheme is read with control characters and spaces skipped, so the test skips them too.
      if (name.startsWith('on') || name === 'srcdoc' || name === 'autofocus' || (URL_ATTRS.has(name) && BAD_URL.test(a.value.replace(/[^\u0021-\uffff]/g, '')))) n.removeAttribute(a.name);
    }
  }
  for (const n of drop) n.remove();
  return root.innerHTML;
}
