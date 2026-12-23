// Keeping the Source pane's word marker on the word being read, and the page steady under it.
// scrollFor is self-contained on purpose: the HTML source runs in a sandboxed frame, and SourcePane
// pastes its source text into it (fn.toString()), so it may not use anything outside its own body.

// Which source token is each of the reader's words? `words` are the reader's words for one section,
// `tokens` the source's words in order. Counting alone drifts: a word split by markup
// (<b>H</b>ello) is two tokens in the source, and the reader may drop or join things. So walk both
// lists together: equal words pair up; a word made of several tokens takes them all; and where
// they disagree, look a little ahead in both for the next place they agree. Returns one token
// index per word. ponytail: greedy with a 16-step look-ahead, not a full diff; a longer stretch
// of unmatched text leaves the marker counting until the lists agree again.
export function alignMap(words, tokens) {
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const W = words.map(norm), T = tokens.map(norm), map = new Array(W.length), last = Math.max(0, T.length - 1);
  let i = 0, j = 0;
  while (i < W.length) {
    if (j >= T.length) { map[i++] = last; continue; }
    if (!W[i]) { map[i++] = j; continue; }          // punctuation only: stays where we are
    if (!T[j]) { j++; continue; }
    if (W[i] === T[j]) { map[i++] = j++; continue; }
    // One word spread over several tokens: mark its longest piece.
    if (W[i].startsWith(T[j])) {
      let k = j, joined = '', best = j;
      while (k < T.length && W[i].startsWith(joined + T[k])) { joined += T[k]; if (T[k].length > T[best].length) best = k; k++; }
      if (joined === W[i]) { map[i++] = best; j = k; continue; }
    }
    // One token holding several words (the reader split it): they all point at it.
    if (T[j].startsWith(W[i])) {
      let k = i, joined = '';
      while (k < W.length && T[j].startsWith(joined + W[k])) joined += W[k++];
      if (joined === T[j]) { while (i < k) map[i++] = j; j++; continue; }
    }
    // Disagreement: the nearest later pair that matches (fewest skipped in total).
    let da = -1, db = -1;
    for (let sum = 1; sum <= 32 && da < 0; sum++) {
      for (let x = Math.max(0, sum - 16); x <= Math.min(16, sum); x++) {
        const y = sum - x;
        if (i + x < W.length && j + y < T.length && W[i + x] && W[i + x] === T[j + y]) { da = x; db = y; break; }
      }
    }
    if (da < 0) { map[i++] = j++; continue; }
    for (let x = 0; x < da; x++) map[i + x] = Math.min(j + x, j + Math.max(0, db - 1), last);
    i += da; j += db;
  }
  return map;
}

// Where to scroll so the marker stays readable: nothing while it sits in the middle band of the
// view (so the page holds still as the marker walks down it), otherwise the scroll position that
// puts it a third of the way down. top/bottom are the marker's edges measured from the top of the
// visible area. Returns null for "leave it".
export function scrollFor(top, bottom, viewH, scrollTop) {
  if (!(viewH > 0) || (top >= viewH * 0.15 && bottom <= viewH * 0.75)) return null;
  var next = Math.max(0, Math.round(scrollTop + top - viewH * 0.33));
  return Math.abs(next - scrollTop) < 2 ? null : next;
}
