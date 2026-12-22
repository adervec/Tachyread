// Optional reading helpers (App Settings → Reading helpers), the pure parts: where to restart after
// a break, what a section preview shows, which sentences were read aloud worst, what to type when
// only the highlights or the hard words are wanted, which audio to make next, and the small
// "when and how did I last use this book" record behind Recap and Continue.
import { isSentenceEndWord as ends } from '../document/readerDocument.js';

const MIN = 60000, DAY = 86400000;
export const RECAP_AFTER_MS = 3 * DAY;

export const sentenceStart = (words, wi) => { let i = Math.max(0, Math.min(words.length - 1, wi)); while (i > 0 && !ends(words[i - 1])) i--; return i; };
export const sentenceEnd = (words, wi) => { let i = Math.max(0, wi); while (i < words.length - 1 && !ends(words[i])) i++; return i; };

// Step back on resume: the longer the break, the more sentences are read again (0, 1, 2 or 4).
export function stepBackIndex(words, wi, gapMs) {
  let n = gapMs < 3 * MIN ? 0 : gapMs < 30 * MIN ? 1 : gapMs < DAY ? 2 : 4;
  if (!n || !words?.length) return wi;
  let i = sentenceStart(words, wi);
  if (i === wi) n++; // already at a sentence start: that one costs nothing
  while (--n > 0 && i > 0) i = sentenceStart(words, i - 1);
  return i;
}

// Preview pass: the first sentence of each paragraph of a section (at most `max`, 40 words each).
export function previewLines(words, start, end, paragraphStarts, max = 12) {
  const out = [];
  for (const p of paragraphStarts || []) {
    if (p < start) continue;
    if (p >= end || out.length >= max) break;
    const e = Math.min(sentenceEnd(words, p), end - 1, p + 39);
    if (e - p >= 3) out.push({ wordIndex: p, text: words.slice(p, e + 1).join(' ') });
  }
  return out;
}

// Speak, then check: the sentences with the lowest average match (q: Map wordIndex → 0..1). Only
// sentences with at least four scored words, and only ones that were not read well (< 0.85).
export function weakestSentences(words, q, n = 3) {
  const by = new Map();
  for (const [wi, v] of q) {
    const s = sentenceStart(words, wi);
    const r = by.get(s) || { sum: 0, n: 0 };
    r.sum += v; r.n++; by.set(s, r);
  }
  return [...by].filter(([, r]) => r.n >= 4 && r.sum / r.n < 0.85)
    .map(([s, r]) => ({ wordIndex: s, end: sentenceEnd(words, s), q: Math.round((r.sum / r.n) * 100) }))
    .sort((a, b) => a.q - b.q).slice(0, n).sort((a, b) => a.wordIndex - b.wordIndex)
    .map((x) => ({ ...x, text: words.slice(x.wordIndex, x.end + 1).join(' ') }));
}

// Typing only what is worth typing. Highlights: every highlighted range, in reading order.
export function highlightWords(words, notes, max = 600) {
  const out = [];
  const hs = (notes || []).filter((x) => x.kind === 'highlight' && !x.deleted && x.wordIndex != null).sort((a, b) => a.wordIndex - b.wordIndex);
  for (const h of hs) {
    if (out.length >= max) break;
    out.push(...words.slice(h.wordIndex, Math.max(h.wordIndex, h.endWordIndex ?? h.wordIndex) + 1));
  }
  return out.slice(0, max);
}
// Hard words: the sentences from `from` onward that hold a word you have missed before.
const bare = (w) => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
export function troubleWords(words, from, missed, max = 600) {
  const set = new Set((missed || []).map(bare).filter(Boolean));
  const out = [];
  if (!set.size) return out;
  for (let s = sentenceStart(words, from); s < words.length && out.length < max;) {
    const e = sentenceEnd(words, s);
    const sent = words.slice(s, e + 1);
    if (sent.some((w) => set.has(bare(w)))) out.push(...sent);
    s = e + 1;
  }
  return out.slice(0, max);
}

// Audio ahead: the passages from where you are to the end of the NEXT section (entries: the ToC).
export function aheadChunks(chunks, entries, wordIndex, totalWords) {
  const later = (entries || []).map((e) => e.wordIndex).filter((w) => w > wordIndex).sort((a, b) => a - b);
  const until = later.length > 1 ? later[1] : totalWords;
  return (chunks || []).filter((c) => c.endWordIndex >= wordIndex && c.startWordIndex < until);
}

export const paragraphStartsOf = (lines) => { const out = []; let inPara = false; for (const ln of lines || []) { if (ln.isEmpty) { inPara = false; continue; } if (!inPara) { out.push(ln.startWordIndex); inPara = true; } } return out; };

// How a tab is being used right now.
export const modeOf = (s) => (s?.typing?.enabled ? 'type' : s?.speaking?.enabled ? 'speak' : s?.readAloud ? 'listen' : 'read');
export const modePatch = (mode, s) => ({
  readAloud: mode === 'listen',
  typing: { ...s?.typing, enabled: mode === 'type' },
  speaking: { ...s?.speaking, enabled: mode === 'speak' },
});

// { [checksum]: { at, mode } }: when each book was last read and how. Device-only, newest 300.
const KEY = 'tachyread-lastuse';
export function touch(map, cs, patch, cap = 300) {
  const next = { ...map, [cs]: { ...map?.[cs], ...patch } };
  const keys = Object.keys(next);
  if (keys.length > cap) for (const k of keys.sort((a, b) => (next[a].at || 0) - (next[b].at || 0)).slice(0, keys.length - cap)) delete next[k];
  return next;
}
export function lastUse() {
  try { const m = JSON.parse(localStorage.getItem(KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; }
}
export function noteUse(cs, patch) {
  if (!cs) return;
  try { localStorage.setItem(KEY, JSON.stringify(touch(lastUse(), cs, patch))); } catch { /* storage full or blocked: the helpers just stay quiet */ }
}
