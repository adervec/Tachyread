// ReaderDocument: parses raw text into words, lines, sentences, with ORP, checksum,
// header/footer detection, and proper-name extraction. Mirrors the original WPF app.

export const ReadStatus = Object.freeze({
  Unread: 'Unread',
  Read: 'Read',
  SessionRead: 'SessionRead',
  NavSessionRead: 'NavSessionRead',
  Current: 'Current',
});

export function orpIndex(len) {
  if (len <= 1) return 0;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  if (len <= 13) return 3;
  return 4;
}

export function isSentenceEndWord(w) {
  if (!w) return false;
  const last = w[w.length - 1];
  return last === '.' || last === '!' || last === '?';
}

export async function computeChecksum(text) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(hash)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return 'fb' + (h >>> 0).toString(16);
}

// The word tokenizer: split ONLY on space / tab / NBSP. Every whitespace-ish char the reader keeps
// in-word (ideographic space U+3000, em space, U+2028\u2026) must stay in-word EVERYWHERE, or the display
// tokenizer / segment maps drift from these indices (wrong word highlighted, wrong source page).
// WS_SPLIT is the capturing form for renderers that need to keep the separators.
export const WS_RE = /[ \t\u00A0]+/;
export const WS_SPLIT = /([ \t\u00A0]+)/;
export function countWords(text) { return String(text == null ? '' : text).split(WS_RE).filter(Boolean).length; }
// True iff the token is a NON-EMPTY run of ONLY reader-whitespace (space/tab/NBSP) — i.e. a separator,
// not a word. Ideographic/em spaces are NOT whitespace here, so a token containing them is a word.
export function isWsRun(tok) { return tok !== '' && String(tok).split(WS_RE).every((x) => x === ''); }

function detectHeaderFooterLines(lines) {
  const result = new Set();
  if (lines.length < 10) return result;
  const freq = new Map();
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.length > 80) continue;
    freq.set(t, (freq.get(t) || 0) + 1);
  }
  const pageNumRx = /^\s*(?:(?:page\s+)?\d+|[ivxlcdm]+\.?|-\s*\d+\s*-)\s*$/i;
  const threshold = Math.max(3, Math.floor(lines.length / 100));
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (pageNumRx.test(t)) {
      result.add(i);
      continue;
    }
    const count = freq.get(t) || 0;
    if (count >= threshold) {
      const wc = t.split(WS_RE).filter(Boolean).length;
      if (wc <= 6) result.add(i);
    }
  }
  return result;
}

const STOP_WORDS = new Set([
  'The','A','An','And','But','Or','Nor','For','So','Yet','At','By','In','Of','On','To','Up','As',
  'Is','Are','Was','Were','Be','Been','Being','He','She','It','They','We','You','I','Mr','Mrs','Ms','Dr',
  'St','Mt','This','That','These','Those','My','Your','His','Her','Its','Our','Their','If','When',
  'Where','Why','How','What','Who','Which','While','Then','Now','Here','There','Yes','No','Not','Do',
  'Did','Does','Has','Have','Had','Will','Would','Should','Could','Can','May','Might','Must','Once',
  'After','Before','During','Until','Through','With','Without','From','About','Into','Onto','Over',
  'Under','Again','Some','Any','Each','Every','Both','All','One','Two','Three','Four','Five',
  'Chapter','Part','Book','Volume','Section','Page','Note','Notes','Footnote',
]);

function stripPunct(w) {
  return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function detectProperNames(doc) {
  const occMap = new Map();
  for (let i = 0; i < doc.words.length; i++) {
    const raw = doc.words[i];
    const w = stripPunct(raw);
    if (w.length < 2) continue;
    if (!/^\p{Lu}/u.test(w)) continue;
    if (STOP_WORDS.has(w)) continue;
    if (w === w.toUpperCase() && w.length <= 3) continue;
    const isStartOfSentence = i === 0 || isSentenceEndWord(doc.words[i - 1]);
    if (isStartOfSentence) continue;
    const key = w.toLowerCase();
    if (!occMap.has(key)) occMap.set(key, { canonical: w, indices: [] });
    occMap.get(key).indices.push(i);
  }
  const final = new Map();
  for (const [key, val] of occMap) {
    if (val.indices.length < 2) continue;
    final.set(key, val);
  }
  doc.properNames = final;
}

function findFootnoteMarkers(doc) {
  const fmap = new Map();
  const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const re = /(?:\[(\d+)\]|\((\d+)\)|([⁰¹²³⁴⁵⁶⁷⁸⁹]+))/;
  for (let wi = 0; wi < doc.words.length; wi++) {
    const m = doc.words[wi].match(re);
    if (!m) continue;
    let num;
    if (m[1]) num = parseInt(m[1], 10);
    else if (m[2]) num = parseInt(m[2], 10);
    else if (m[3]) num = m[3].split('').map((c) => SUP.indexOf(c)).join('') | 0;
    if (!num || num > 999) continue;
    if (!fmap.has(num)) fmap.set(num, { number: num, anchors: [], body: '' });
    fmap.get(num).anchors.push(wi);
  }
  // Match against body lines like "1. ..." or "1) ..."
  const bodyRe = /^\s*(\d+)[.)]\s+(.{2,})$/;
  for (let li = 0; li < doc.lines.length; li++) {
    const m = doc.lines[li].text.match(bodyRe);
    if (!m) continue;
    const n = parseInt(m[1], 10);
    if (fmap.has(n) && !fmap.get(n).body) {
      fmap.get(n).body = m[2].trim();
      fmap.get(n).bodyLine = li;
    }
  }
  doc.footnotes = fmap;
}

export function readerDocFromText(text, displayName, filePath = '') {
  const norm = text.replace(/\r\n?/g, '\n');
  const rawLines = norm.split('\n');
  const words = [];
  const lines = [];
  const wordToLine = [];

  for (let li = 0; li < rawLines.length; li++) {
    const lineText = rawLines[li];
    const startIdx = words.length;
    const lineWords = lineText.split(WS_RE).filter(Boolean);
    for (const w of lineWords) {
      wordToLine.push(li);
      words.push(w);
    }
    lines.push({
      lineNumber: li + 1,
      text: lineText,
      startWordIndex: startIdx,
      endWordIndex: lineWords.length > 0 ? words.length - 1 : -1,
      isEmpty: lineWords.length === 0,
    });
  }

  const sentences = [];
  const wordToSentence = new Array(words.length);
  let sStart = 0;
  for (let i = 0; i < words.length; i++) {
    wordToSentence[i] = sentences.length;
    if (isSentenceEndWord(words[i]) || i === words.length - 1) {
      sentences.push({ startWordIndex: sStart, endWordIndex: i });
      sStart = i + 1;
    }
  }

  // Mark paragraph starts (first non-empty line after empty lines, or first line)
  let prevEmpty = true;
  for (const line of lines) {
    line.isParaStart = !line.isEmpty && prevEmpty;
    prevEmpty = line.isEmpty;
  }

  const doc = {
    filePath,
    fileName: displayName,
    words,
    lines,
    wordToLine,
    sentences,
    wordToSentence,
    headerFooterLines: detectHeaderFooterLines(rawLines),
    properNames: new Map(),
    footnotes: new Map(),
    contentChecksum: '',
    fullText: norm,
  };

  // Proper-name detection is opt-in (heavy for large docs); call detectProperNames(doc) lazily.
  findFootnoteMarkers(doc);
  return doc;
}

export async function attachChecksum(doc) {
  doc.contentChecksum = await computeChecksum(doc.fullText);
  return doc;
}

// Empty a closed book's document. Older renders, timers and closures can keep the object itself
// reachable for as long as the page lives; after this they hold a shell and not the text. The big
// lists are replaced, never cut in place: a job that took its own hold on one (the Audiobook
// centre, "Sync my audiobook") keeps it whole, and the tab's settings can share tocEntries. The
// name and the checksum stay, because audio made for the book can still be saved under them.
// See releaseDoc.test.mjs.
export function releaseDoc(doc) {
  if (!doc || doc.released) return;
  Object.assign(doc, {
    words: [], lines: [], wordToLine: [], sentences: [], wordToSentence: [],
    headerFooterLines: new Set(), properNames: new Map(), footnotes: new Map(), fullText: '', released: true,
  });
  delete doc.source;
  delete doc.wordToSegment;
  delete doc.tocEntries;
}

export function getLineIndex(doc, wordIndex) {
  if (doc.wordToLine.length === 0) return 0;
  const i = Math.max(0, Math.min(doc.wordToLine.length - 1, wordIndex));
  return doc.wordToLine[i];
}

export function getSentenceIndex(doc, wordIndex) {
  if (doc.wordToSentence.length === 0) return 0;
  const i = Math.max(0, Math.min(doc.wordToSentence.length - 1, wordIndex));
  return doc.wordToSentence[i];
}

// Natural narration units for read-aloud / audiobook synthesis. Raw source lines are often hard-
// wrapped mid-sentence (PDFs, extracted text), and synthesizing each short fragment on its own makes
// the audio choppy (a break at every wrap). Coalesce consecutive non-blank lines into a chunk that
// ends at a sentence boundary or a paragraph break, capped at CHUNK_MAX_WORDS so a block with no
// sentence punctuation still streams. Each chunk is keyed for storage by its first line index, so
// existing per-line clip keys and the checksum-scoped store keep working.
const CHUNK_MAX_WORDS = 60; // ponytail: cap so a punctuation-less paragraph still chunks; raise if synth latency is fine
export function audiobookChunks(doc) {
  const lines = doc?.lines || [];
  const words = doc?.words || [];
  const chunks = [];
  let li = 0;
  while (li < lines.length) {
    if (lines[li].isEmpty || !(lines[li].text || '').trim()) { li++; continue; }
    const startLine = li;
    let text = '';
    let wordCount = 0;
    let end = li;
    for (; end < lines.length; end++) {
      const l = lines[end];
      if (l.isEmpty) break; // paragraph break
      const t = (l.text || '').trim();
      if (t) text += (text ? ' ' : '') + t;
      if (l.endWordIndex >= 0 && l.startWordIndex >= 0) wordCount += l.endWordIndex - l.startWordIndex + 1;
      const endsSentence = l.endWordIndex >= 0 && isSentenceEndWord(words[l.endWordIndex]);
      const next = lines[end + 1];
      const nextBreaks = !next || next.isEmpty || next.isParaStart;
      if (endsSentence || nextBreaks || wordCount >= CHUNK_MAX_WORDS) { end++; break; }
    }
    const endLine = end - 1;
    chunks.push({
      startLine,
      endLine,
      startWordIndex: lines[startLine].startWordIndex,
      endWordIndex: lines[endLine].endWordIndex,
      text,
    });
    li = end;
  }
  return chunks;
}

export function getParagraphRange(doc, lineIndex) {
  let start = lineIndex;
  while (start > 0 && !doc.lines[start].isEmpty && !doc.lines[start].isParaStart) start--;
  if (doc.lines[start].isEmpty) start++;
  let end = lineIndex;
  // Stop at a blank line OR the next paragraph start. For normal docs a para start follows a blank, so
  // this is a no-op; for wall-of-text (blocks with no blanks between them) it stops each block being
  // swallowed into the next — reveal/nav "one paragraph" would otherwise cover the rest of the doc.
  while (end < doc.lines.length - 1 && !doc.lines[end + 1].isEmpty && !doc.lines[end + 1].isParaStart) end++;
  return { startLine: start, endLine: end };
}

export function isDigitWord(w) {
  return /^\d+(?:[.,]\d+)?$/.test(w);
}

export function isLongWord(w, threshold) {
  return w.length >= threshold;
}

export function hasSpecialChars(w) {
  return /[^\p{L}\p{N}\s'’.,!?;:()-]/u.test(w);
}

// How many document words a run of lines [top..bottom] covers. Blank/spacer lines carry no word
// indices, and a screenful very often BEGINS or ENDS on one — so walk inward to the first and last
// lines that actually hold words rather than reading the edges and calling the page empty.
// Used to size a "page" for the section progress bar's segment ticks.
export function wordSpanOfLines(lines, top, bottom) {
  if (!lines?.length) return 0;
  const a = Math.max(0, Math.min(lines.length - 1, top));
  const b = Math.max(a, Math.min(lines.length - 1, bottom));
  let from = -1;
  let to = -1;
  for (let i = a; i <= b; i++) {
    const ln = lines[i];
    if (!ln || !(ln.startWordIndex >= 0) || !(ln.endWordIndex >= 0)) continue;
    if (from < 0) from = ln.startWordIndex;
    to = ln.endWordIndex;
  }
  return from >= 0 && to >= from ? to - from + 1 : 0;
}
