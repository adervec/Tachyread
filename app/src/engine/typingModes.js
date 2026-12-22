// Typing-mode groundwork. The typing run engine (components/TypingRun.jsx) is deliberately
// content-agnostic: it types through a `passage` (an array of "words") and scores keystrokes. That
// lets us treat the Monkeytype-style document passage as just ONE mode, and add classic
// Mavis-Beacon-style drills (home row, common words, numbers, quotes…) as alternate passage
// generators behind the same engine. New modes = a new entry here + a generator branch; the run UI,
// scoring, trend, and history all keep working unchanged.

import { reviewPassage } from '../features/typingUpgrades.js';
import { highlightWords, troubleWords } from '../features/readingAids.js';
import { coursePassage, COURSE_START } from './keyboardLayouts.js';
import { t } from '../i18n.js';

// kind: 'doc'  → generated from the open document (needs the reading position; supports "count as read")
//       'drill'→ self-contained practice text (no reading position)
export const TYPING_MODES = [
  { id: 'passage', label: t('Passage'), kind: 'doc', desc: t('Type your book from where you are (Monkeytype-style).') },
  { id: 'highlights', label: '🖍 ' + t('Highlights'), kind: 'drill', desc: t('Only the passages you highlighted in this document, in order.') },
  { id: 'trouble', label: '🧗 ' + t('Hard words'), kind: 'drill', desc: t('Only the sentences ahead that hold a word you have missed or slowed on before.') },
  { id: 'commonWords', label: t('Common words'), kind: 'drill', desc: t('The most frequent English words — build raw speed.') },
  { id: 'bigrams', label: t('Bigrams'), kind: 'drill', desc: t('The most common English letter pairs (th, he, in…), each typed three times.') },
  { id: 'trigrams', label: t('Trigrams'), kind: 'drill', desc: t('The most common English letter triples (the, and, ing…), each typed three times.') },
  { id: 'course', label: '🎓 ' + t('Course'), kind: 'drill', desc: t('keybr-style: start with 6 letters, unlock the next when every one is at your target speed.') },
  { id: 'weakspot', label: '🩹 ' + t('Weak spots'), kind: 'drill', desc: t('Built from your whole history: the words you most often miss or slow on, plus words and letter pairs on your weakest keys.') },
  { id: 'homeRow', label: t('Home row'), kind: 'drill', desc: t('a s d f j k l ; drill.') },
  { id: 'topRow', label: t('Top row'), kind: 'drill', desc: t('q w e r t y u i o p drill.') },
  { id: 'bottomRow', label: t('Bottom row'), kind: 'drill', desc: t('z x c v b n m drill.') },
  { id: 'numbers', label: t('Numbers & symbols'), kind: 'drill', desc: t('Number-row and symbol accuracy.') },
  { id: 'gibberish', label: t('Gibberish'), kind: 'drill', desc: t('Random characters from the whole keyboard — no words to lean on.') },
  { id: 'quotes', label: t('Quotes'), kind: 'drill', desc: t('Type a short literary quote.') },
  // Amphetype-style review: drill the words the LAST run was missed/slow on (one click from the
  // results screen). Needs `reviewWords` in buildPassage opts; falls back to common words without.
  { id: 'review', label: '🎯 ' + t('Review misses'), kind: 'drill', desc: t('Drill the words you missed or slowed on in your last run.') },
];

export const TYPING_MODE_BY_ID = Object.fromEntries(TYPING_MODES.map((m) => [m.id, m]));

const COMMON_WORDS = (
  'the be to of and a in that have I it for not on with he as you do at this but his by from they we ' +
  'say her she or an will my one all would there their what so up out if about who get which go me when ' +
  'make can like time no just him know take people into year your good some could them see other than then ' +
  'now look only come its over think also back after use two how our work first well way even new want because ' +
  'any these give day most us'
).split(/\s+/);

const QUOTES = [
  'It was the best of times it was the worst of times',
  'All happy families are alike each unhappy family is unhappy in its own way',
  'Call me Ishmael',
  'It is a truth universally acknowledged that a single man in possession of a good fortune must be in want of a wife',
  'The only way out is through and the only way through is to begin',
  'Not all those who wander are lost',
];

// Deterministic-enough shuffle seeded by index so a "Reattempt" can vary without Date/Math state needs.
function shuffled(arr, seed = 0) {
  const a = arr.slice();
  let s = seed * 9301 + 49297;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const LOWER = 'abcdefghijklmnopqrstuvwxyz';

// Most frequent English letter n-grams inside words (cross-word ones like "nth"/"oft" left out).
const BIGRAMS = 'th he in er an re on at en nd ti es or te of ed is it al ar st to nt ng se ha as ou io le ve co me de hi ri ro ic ne ea ra ce li ch ll be ma si om ur'.split(' ');
const TRIGRAMS = 'the and ing ion ent her for tha ter tio ere ate ati hat est all ver his ith ers res are ons rea ear was sta thi tin ted con men pro com per ess ive int ound ight'.split(' ').filter((g) => g.length === 3);

// Weak-spot drill: missed words twice each, words on your weak keys (from the open book first, then
// common words), and those keys' bigrams three times — shuffled. Without history: common words.
export function weakspotPassage(weak, count, seed = 0, docWords = []) {
  const keys = weak?.keys || [];
  const words = weak?.words || [];
  const onKeys = (w) => keys.some((k) => w.includes(k));
  const bookWords = [...new Set(docWords.slice(0, 50000).map((w) => String(w).toLowerCase().replace(/[^\p{L}'-]/gu, '')).filter((w) => w.length > 2 && w.length < 13 && onKeys(w)))].slice(0, 120);
  const pool = [
    ...words.flatMap((w) => [w, w]),
    ...bookWords,
    ...COMMON_WORDS.filter((w) => w.length > 2 && onKeys(w)),
    ...BIGRAMS.filter(onKeys).flatMap((g) => [g, g, g]),
  ];
  if (!pool.length) return shuffled(COMMON_WORDS, seed).concat(shuffled(COMMON_WORDS, seed + 1)).slice(0, count);
  if (new Set(pool).size < 20) pool.push(...shuffled(COMMON_WORDS, seed).slice(0, 30)); // a thin history: pad so it isn't one word on repeat
  const out = [];
  for (let round = 0; out.length < count; round++) out.push(...shuffled(pool, seed + round));
  return out.slice(0, count);
}

// ngram-type-style pattern drill: each n-gram typed `reps` times in a row, patterns shuffled.
export function ngramDrill(list, count, seed = 0, reps = 3) {
  const out = [];
  for (let round = 0; out.length < count; round++) {
    for (const g of shuffled(list, seed + round)) {
      for (let r = 0; r < reps && out.length < count; r++) out.push(g);
      if (out.length >= count) break;
    }
  }
  return out;
}

// Random "words" built from a character set — the Mavis-Beacon-style key drills.
function drillWords(chars, count, seed = 0) {
  const out = [];
  let s = seed * 1103515245 + 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < count; i++) {
    const len = 3 + Math.floor(rnd() * 3); // 3..5 chars
    let w = '';
    for (let j = 0; j < len; j++) w += chars[Math.floor(rnd() * chars.length)];
    // A token with no letter/digit is dropped by the run's transform (nothing typeable to anchor
    // it), so symbol-heavy sets swap one char for an alphanumeric to keep every word.
    if (!/[\p{L}\p{N}]/u.test(w)) {
      const an = chars.replace(/[^\p{L}\p{N}]/gu, '');
      if (an) { const k = Math.floor(rnd() * len); w = w.slice(0, k) + an[Math.floor(rnd() * an.length)] + w.slice(k + 1); }
    }
    out.push(w);
  }
  return out;
}

// How many words to pull ahead for a run. A run ends when the passage runs out, so this has to
// cover the whole limit — and the caller then drops tokens that transform away (punctuation-only,
// non-typeable), which is why the word count asks for comfortably more than `limit`.
// ponytail: 300 WPM is above any human ceiling and 'endless' just gets a big buffer rather than a
// streaming refill — swap in incremental top-ups if someone actually types past 5000 words.
export function passageWordsFor(mode, limit) {
  const n = Math.max(1, Number(limit) || 0);
  if (mode === 'words') return Math.ceil(n * 1.8) + 60;
  if (mode === 'seconds') return Math.max(600, Math.ceil((n / 60) * 300 * 1.5));
  return 5000; // endless — bounded only by idle/Esc/End run
}

// Build the passage (word array) for a mode. `seed` lets callers vary drills between attempts;
// `reviewWords` feeds the 'review' drill (the last run's problem words).
export function buildPassage(mode, { docWords = [], startIndex = 0, max = 600, seed = 0, reviewWords = null, weak = null, courseLevel = COURSE_START, notes = null, missed = null } = {}) {
  switch (mode) {
    // Typing only what is worth typing; with nothing to offer they fall back to the plain passage.
    case 'highlights': { const w = highlightWords(docWords, notes, max); return w.length ? w : buildPassage('passage', { docWords, startIndex, max }); }
    case 'trouble': { const w = troubleWords(docWords, startIndex, missed, max); return w.length ? w : buildPassage('passage', { docWords, startIndex, max }); }
    case 'review':
      if (reviewWords?.length) return reviewPassage(reviewWords, { max: Math.min(max, 60), seed });
      return buildPassage('commonWords', { max, seed });
    case 'commonWords': {
      const out = [];
      let i = 0;
      while (out.length < max) out.push(...shuffled(COMMON_WORDS, seed + i++));
      return out.slice(0, max);
    }
    case 'course': return coursePassage(courseLevel, max, seed, docWords);
    case 'weakspot': return weakspotPassage(weak, max, seed, docWords);
    case 'bigrams': return ngramDrill(BIGRAMS, max, seed);
    case 'trigrams': return ngramDrill(TRIGRAMS, max, seed);
    case 'homeRow': return drillWords('asdfghjkl;', max, seed);
    case 'topRow': return drillWords('qwertyuiop', max, seed);
    case 'bottomRow': return drillWords('zxcvbnm,.', max, seed);
    case 'numbers': return drillWords('1234567890!@#$%^&*()-_=+', max, seed);
    // Lowercase doubled so it still reads mostly like typing, then the rest of the keyboard.
    case 'gibberish': return drillWords(LOWER + LOWER + LOWER.toUpperCase() + '0123456789' + "!@#$%^&*()-_=+[]{};:'\",.<>/?\\|`~", max, seed);
    case 'quotes': {
      const out = [];
      let i = 0;
      while (out.length < Math.min(max, 120)) { out.push(...QUOTES[(seed + i++) % QUOTES.length].split(' ')); }
      return out;
    }
    case 'passage':
    default:
      return docWords.slice(startIndex, Math.min(docWords.length, startIndex + max));
  }
}
