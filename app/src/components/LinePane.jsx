import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { List, useDynamicRowHeight, useListRef } from 'react-window';
import { ReadStatus, orpIndex, getLineIndex, getParagraphRange, wordSpanOfLines, WS_SPLIT, isWsRun } from '../document/readerDocument.js';
import { hlWordClass, endsSentence } from '../features/highlightAlgos.js';
import { getTocEntries } from '../document/toc.js';
import { buildHeadingMeta, headingDetailChips } from '../features/headingMeta.js';
import { buildWallDoc, WALL_SEP } from '../document/wallText.js';
import { resolveHeadingPack, tabThemeName } from '../state/themes.js';
import Pointer from './Pointer.jsx';
import { useReportVisibility } from '../state/useReportVisibility.js';
import { useApp } from '../state/AppContext.jsx';
import { translateText, translateConfigured, cacheKey } from '../features/translateService.js';
import { getCachedTranslation, putCachedTranslation, appendAppLog, getNotes, saveNote } from '../state/storage.js';
import { swapLookup, applySwap } from '../features/wordSwaps.js';
import CrosshairOverlay from './CrosshairOverlay.jsx';
import { useWorkTheme } from '../features/useWorkTheme.js';
import { beelineMix } from '../features/beeline.js';
import DefinePopup from './DefinePopup.jsx';
import { contextAt } from '../engine/vocab.js';
import { pageDownMark, pageUpMark, pageTicks } from '../features/pageTurn.js';
import { t, fmtNum } from '../i18n.js';

// Reading-pointer feature archived for now (not useful). Flip to true to restore it, and uncomment
// its Settings section in dialogs/SettingsDialog.jsx.
const POINTER_ENABLED = false;
const MAX_BLUR_PX = 5; // "fully blurred" — text at this blur is unreadable (feeds the blur gradient)
const OBSCURE_GUARD_LINES = 100; // obscured band beyond the readable window; clear again past it (peeking + perf)
const BLUR_RAMP_LINES = 3; // blur reaches full strength this many lines into the guard band
const PAGE_OVERLAP = 2;    // lines of the old screen kept on the new one when paging
const THUMB_MIN = 28;      // px: the shortest the Lines scrollbar's thumb gets (App.css), so the page ticks line up with it
// The element of the Lines list that actually scrolls.
const scrollerOf = (wrap) => [...wrap.querySelectorAll('*')].find((n) => /(auto|scroll)/.test(getComputedStyle(n).overflowY)) || wrap;
// Top of a word's line box (its half-leading included), so the line next to it is clear of an edge.
const lineTopOf = (el) => {
  const r = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight);
  return r.top - (el.classList.contains('word') && lh > r.height ? (lh - r.height) / 2 : 0);
};
// What sits at the top of the Lines view: the first word of the first line that shows whole (a
// page turned up ends exactly at the bottom, so the line at the top is a cut one and re-wraps
// differently: the whole line under it is what the eye is on), how far that line is from the edge,
// and whether the current word is on screen. A row drawn without per-word spans counts as one
// piece. With no whole line on screen, the cut one. { sel, line, dy, cur }, or null while no row
// is drawn.
function topAnchor(wrap, sc) {
  const top = sc.getBoundingClientRect().top + sc.clientTop, bottom = top + sc.clientHeight;
  const cr = wrap.querySelector('.line-row .word.current')?.getBoundingClientRect();
  const cur = !!cr && cr.bottom > top && cr.top < bottom;
  let cut = null;
  for (const row of [...wrap.querySelectorAll('.line-row[data-line]')].sort((a, b) => a.dataset.line - b.dataset.line)) {
    const rr = row.getBoundingClientRect();
    if (rr.bottom <= top + 1) continue;
    if (rr.top >= bottom) break;
    const line = Number(row.dataset.line);
    const ws = row.querySelectorAll('.word[data-wi]');
    if (!ws.length) {
      const a = { sel: `.line-row[data-line="${line}"]`, line, dy: rr.top - top, cur };
      if (rr.top >= top - 1) return a;
      cut = cut || a;
      continue;
    }
    let lo = 0, hi = ws.length; // line tops only grow along the text, so halve the search
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lineTopOf(ws[mid]) >= top - 1) hi = mid; else lo = mid + 1; }
    if (lo < ws.length) return { sel: `.word[data-wi="${ws[lo].dataset.wi}"]`, line, dy: lineTopOf(ws[lo]) - top, cur };
    if (!cut) { // this row's last line is cut by the edge: its first word that still shows
      lo = 0; hi = ws.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ws[mid].getBoundingClientRect().bottom > top + 1) hi = mid; else lo = mid + 1; }
      cut = { sel: `.word[data-wi="${ws[lo].dataset.wi}"]`, line, dy: lineTopOf(ws[lo]) - top, cur };
    }
  }
  return cut;
}
const PAGE_MARK_MS = 10000; // how long the "here's where the last screen ended" line stays lit

function stripPunct(w) {
  return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

// Average character width of a rendered font family as a fraction of the font size, measured once
// per family via canvas over a prose-like sample (proportional text averages ≈0.5em, but real
// fonts vary — Courier ≈0.6, condensed faces less). Feeds the auto-fit font size.
const charWidthCache = new Map();
function charWidthRatio(family) {
  if (charWidthCache.has(family)) return charWidthCache.get(family);
  let k = 0.5;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `100px ${family}`;
    const sample = 'the quick brown fox jumps over the lazy dog, 42 times.';
    k = ctx.measureText(sample).width / sample.length / 100 || 0.5;
  } catch { /* canvas unavailable → the 0.5 prose average */ }
  charWidthCache.set(family, k);
  return k;
}

// Combinable current-word highlight styles, with back-compat for the old single string.
function currentWordStyles(settings) {
  if (Array.isArray(settings.currentWordStyles)) return settings.currentWordStyles;
  if (settings.currentWordStyle) return [settings.currentWordStyle];
  return ['Underline'];
}

// The ghost reuses the current word's whole style vocabulary — same names, own selection.
function ghostWordStyles(settings) {
  return Array.isArray(settings.ghostWordStyles) ? settings.ghostWordStyles : ['Box'];
}

// Combinable ORP-letter looks, precomputed into one class string (it's the same for every word on
// the page, so building it per word would be pure waste).
function orpClass(settings) {
  const styles = Array.isArray(settings.orpStyles) ? settings.orpStyles : ['Bold'];
  return ['orp-char', ...styles.map((st) => `orp-${st}`)].join(' ');
}

function renderWords(line, opts) {
  const text = line.text;
  // Split on EXACTLY the reader's whitespace class (space/tab/NBSP) so word indices here match the
  // model's — `\s` also splits ideographic/em spaces the reader keeps in-word, drifting the highlight.
  const words = text.split(WS_SPLIT);
  let wordIdx = line.startWordIndex;
  const elems = [];
  let runIdx = 0;
  // Sentence tracking for the 'sentence' highlight algorithm: the first word of this line starts a
  // sentence if the previous line ended one (or this line starts a paragraph); after that, any word
  // following a terminator does.
  let atSentenceStart = !!opts.hlSentenceLead;
  for (const rawTok of words) {
    if (rawTok === '' || isWsRun(rawTok)) {
      elems.push(<span key={runIdx++}>{rawTok}</span>);
      continue;
    }
    // Wall-mode newline glyph: decoration, not a word — it must NOT consume a word index.
    if (rawTok[0] === WALL_SEP) {
      elems.push(<span key={runIdx++} className="wall-sep">{rawTok.slice(1)}</span>);
      continue;
    }
    // Per-document display substitution (render one word as another) — display only.
    const tok = opts.swaps ? applySwap(rawTok, opts.swaps) : rawTok;
    const isCurrentWord = opts.isCurrent && wordIdx === opts.currentWordIndex;
    // The pace ghost is a document-wide index, so unlike `current` it isn't scoped to this line.
    const isGhostWord = opts.ghostWordIndex != null && wordIdx === opts.ghostWordIndex;
    // Completed words in the CURRENT line (already read, before the current word) can take their
    // own look — with paragraph-sized lines (wall mode) it shows where you are inside the block.
    const isDone = opts.isCurrent && opts.doneStyles && opts.doneStyles.length > 0 && wordIdx < opts.currentWordIndex;
    const isProperName = opts.properNamesSet && opts.properNamesSet.has(stripPunct(tok).toLowerCase());
    let inner;
    // Bionic bolding skips the current word (its own styling owns the emphasis there), but the
    // ORP mark applies to EVERY word — the current one included: the pivot letter matters most on
    // exactly the word you're reading, and it composes fine with the current-word highlight.
    if (opts.bionic && !isCurrentWord) {
      const split = Math.ceil(tok.length / 2);
      inner = (
        <>
          <span className="bionic-bold">{tok.slice(0, split)}</span>
          {tok.slice(split)}
        </>
      );
    } else if (opts.highlightORP && tok.length >= 2) {
      const o = orpIndex(tok.length);
      inner = (
        <>
          {tok.slice(0, o)}
          <span className={opts.orpCls}>{tok[o]}</span>
          {tok.slice(o + 1)}
        </>
      );
    } else {
      inner = tok;
    }
    const hidden = wordIdx > opts.hideBeyond;
    const userHl = opts.userHl?.length && opts.userHl.some(([a, b]) => wordIdx >= a && wordIdx <= b);
    const styleClasses = isCurrentWord && Array.isArray(opts.currentWordStyles)
      ? opts.currentWordStyles.map((st) => `style-${st}`)
      : [];
    // Highlight algorithm (Tab Settings): a research-backed class per word — the current word's
    // own styling keeps priority, so the algorithm skips it.
    const hlCls = opts.hlAlgo && opts.hlAlgo !== 'off' && !isCurrentWord
      ? hlWordClass(tok, opts.hlAlgo, { sentenceStart: atSentenceStart })
      : null;
    atSentenceStart = endsSentence(rawTok);
    const cls = [
      'word',
      isCurrentWord ? 'current' : '',
      ...styleClasses,
      // Ghost styling loses to the current word's when they land on the SAME word — at that moment
      // you're level, and your own position is the one you steer by.
      ...(isGhostWord && !isCurrentWord ? ['ghost-word', ...(opts.ghostWordStyles || []).map((st) => `gstyle-${st}`)] : []),
      ...(isDone ? ['done', ...opts.doneStyles.map((st) => `done-${st}`)] : []),
      isProperName ? 'proper-name' : '',
      hidden ? 'hidden-word' : '',
      userHl ? 'user-hl' : '',
      hlCls || '',
    ].filter(Boolean).join(' ');
    const cwStyle = isCurrentWord && opts.cwFontDelta ? { fontSize: `calc(1em + ${opts.cwFontDelta}pt)` }
      : (isGhostWord && !isCurrentWord && opts.ghostFontDelta ? { fontSize: `calc(1em + ${opts.ghostFontDelta}pt)` } : undefined);
    // data-wi: the word's document index — lets transient effects (reading-aloud word flash) find
    // it without re-rendering the pane.
    elems.push(<span key={runIdx++} className={cls} style={cwStyle} data-wi={wordIdx}>{inner}</span>);
    wordIdx++;
  }
  return elems;
}

// BeeLine gradient: measure where each word sits (so wrapped lines alternate per VISUAL line) and
// hand it its accent mix as CSS vars; the colour itself is CSS (.beeline rules in App.css).
function paintBeeline(el, lineIndex, strength) {
  const spans = el.querySelectorAll('.word');
  if (!spans.length) return;
  const box = el.getBoundingClientRect();
  if (!box.width) return; // hidden right now — the pane's ResizeObserver repaints once it shows
  const mix = beelineMix([...spans].map((s) => { const r = s.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width }; }), box.left, box.width, lineIndex, strength);
  spans.forEach((s, i) => { s.style.setProperty('--blc', `var(--beeline-${mix[i].accent})`); s.style.setProperty('--blp', `${mix[i].pct}%`); });
}

function statusForLine(li, ctx) {
  if (li === ctx.currentLine) return ReadStatus.Current;
  if (li < ctx.currentLine) {
    // Wall-of-text merges source lines into blocks, so the per-source-line read sets don't map —
    // everything before the current block simply reads as "read" (a clean read/unread split).
    if (ctx.wall) return ReadStatus.Read;
    if (ctx.sessionNavLines.has(li)) return ReadStatus.NavSessionRead;
    if (ctx.sessionLines.has(li)) return ReadStatus.SessionRead;
    if (ctx.readLines.has(li)) return ReadStatus.Read;
  }
  return ReadStatus.Unread;
}

// Presentational single line — shared by the virtualized list (Row) and the split view.
// Has no react-window coupling so it can be rendered directly in the split zones.
// `dsettings` is a STABLE display-settings subset (see LinePane) rather than the whole settings
// object, whose identity changes on every word step; that, plus the memo() comparator below, is
// what keeps unchanged lines from re-rendering on each tick of playback.
function LineRowImpl({ index, doc, dsettings, ctx, propNameKeys, headingMap, headingPack, headingMetaMap }) {
  const line = doc.lines[index];
  const status = statusForLine(index, ctx);
  const isCurrent = status === ReadStatus.Current;
  const isHF = doc.headerFooterLines.has(index);
  const inPara = index >= ctx.paraStart && index <= ctx.paraEnd && status !== ReadStatus.Current;
  // TOC-heading styling: headingMap (null when disabled) maps line index → tier (0..2). Terminal
  // and retro packs read better left-aligned; the others centre the heading.
  const headLevel = headingMap && headingMap.has(index) ? headingMap.get(index) : -1;
  const isHead = headLevel >= 0;
  const headCenter = isHead && headingPack && headingPack !== 'terminal' && headingPack !== 'retro';

  // Focus window: `blurLinesBefore/After` are the READABLE window — that many lines around the
  // current one stay clear ("the eye of the storm"). Past the window, the next OBSCURE_GUARD_LINES
  // are obscured (stops accidental backtrack/read-ahead); beyond THAT everything is clear again, so
  // deliberate far peeking works and off-screen lines cost nothing. Blur ramps to full strength over
  // the first few band lines (`blurGradient` scales it); the other modes obscure the band uniformly.
  // Any obscured line also counts as not-readable for scroll-to-read.
  const before = dsettings.blurLinesBefore || 0; // readable lines above (0 = no obscuring above)
  const after = dsettings.blurLinesAfter || 0;   // readable lines below (0 = no obscuring below)
  const obsMode = dsettings.obscureMode || 'blur';
  const translated = ctx.translations ? ctx.translations.get(index) : undefined; // string | null(failed) | undefined
  let blur = 0;
  let obscureCls = '';
  let showTranslated = false; // obscure-translate: replace the words with their translation
  if (!isCurrent) {
    let d = 0; // distance INTO the obscured guard band (0 = not in it)
    if (before && index < ctx.currentLine) {
      const dist = ctx.currentLine - index;
      if (dist > before && dist <= before + OBSCURE_GUARD_LINES) d = dist - before;
    } else if (after && index > ctx.currentLine) {
      const dist = index - ctx.currentLine;
      if (dist > after && dist <= after + OBSCURE_GUARD_LINES) d = dist - after;
    }
    if (d > 0) {
      if (obsMode === 'blur') {
        const strength = Math.max(0, Math.min(1, (dsettings.blurGradient ?? 100) / 100));
        blur = MAX_BLUR_PX * strength * Math.min(1, d / BLUR_RAMP_LINES); // quick ramp, then full
      } else if (obsMode === 'translate') {
        // Hide the line behind its translation. Until (or unless) one arrives, blur stands in so the
        // original is never flashed at the reader.
        if (typeof translated === 'string' && !line.isEmpty) { showTranslated = true; obscureCls = ' obscure obscure-translate'; }
        else blur = 2.5;
      } else {
        obscureCls = ` obscure obscure-${obsMode}`;
      }
    }
  }
  // Side-by-side translation: every line renders original | translation in two columns.
  const parallel = dsettings.parallelTranslation && !line.isEmpty && !showTranslated;

  const boost = dsettings.currentLineFontSizeBoost || 0;
  const textStyle = {
    textAlign: headCenter ? 'center' : (dsettings.textAlignment || 'Left').toLowerCase(),
    filter: blur ? `blur(${blur}px)` : undefined,
    fontSize: isCurrent && boost ? `calc(1em + ${boost}px)` : undefined,
  };
  // Justify: when a source line WRAPS onto extra visual lines, justify the last visual line too
  // (text-align-last) so both use the full width — but only for wrapped rows, so a genuinely short
  // line isn't stretched absurdly. ponytail: DOM-only class toggle in a ref (no state, no re-render);
  // re-evaluated whenever the row re-renders, which covers font/width/alignment changes closely enough.
  const wantJustifyWrap = textStyle.textAlign === 'justify' && !line.isEmpty;
  const justifyWrapRef = (el) => {
    if (!el) return;
    if (dsettings.beeline) paintBeeline(el, dsettings.beelineOrd?.[index] ?? index, dsettings.beelineStrength);
    if (!wantJustifyWrap) { el.classList.remove('tx-wrapped'); return; }
    const lh = parseFloat(getComputedStyle(el).lineHeight);
    el.classList.toggle('tx-wrapped', Number.isFinite(lh) && lh > 0 && el.scrollHeight > lh * 1.6);
  };

  // Mildly alternate the colour of still-unread sentences so consecutive ones are easy to tell apart
  // (odd sentences get a subtle accent tint). Only the unread band — read/current lines keep their look.
  const altSent = dsettings.altSentenceColors && status === ReadStatus.Unread
    && (((doc.wordToSentence?.[line.startWordIndex] ?? index) % 2) === 1);

  const showPointer = POINTER_ENABLED && dsettings.showPointer && isCurrent && !line.isEmpty;
  const pointer = showPointer ? (
    <Pointer
      style={dsettings.pointerStyle || 'Arrow'}
      placement={dsettings.pointerPlacement || 'Left'}
      size={dsettings.pointerSize || 16}
      blinkMs={dsettings.pointerBlinkMs || 0}
    />
  ) : null;
  const placement = dsettings.pointerPlacement || 'Left';
  const pointerBefore = pointer && (placement === 'Left' || placement === 'Above');
  const pressing = ctx.pressingStart >= 0 && line.startWordIndex === ctx.pressingStart && !line.isEmpty;

  return (
    <div
      className={`line-row status-${status} ${isHF ? 'is-header-footer' : ''} ${inPara ? 'in-current-para' : ''} ${pressing ? 'pressing' : ''} ${isHead ? `toc-head toc-head-l${headLevel}` : ''} ${altSent ? 'alt-sent' : ''} ${ctx.pageMark === index ? 'page-mark' : ''}`}
      data-line={index}
      data-start={line.startWordIndex}
      style={pressing ? { '--lp-ms': `${ctx.longPressMs}ms` } : undefined}
    >
      <div className="num">{line.lineNumber}</div>
      <div className="accent" />
      <div ref={justifyWrapRef} className={`text${obscureCls}${parallel ? ' parallel' : ''}${dsettings.wall ? ' wall' : ''}`} style={textStyle}>
        {pointerBefore && pointer}
        {line.isEmpty ? (
          <span style={{ opacity: 0.4 }}>·</span>
        ) : showTranslated ? (
          <span className="lp-trans">{translated}</span>
        ) : (
          (() => {
            const words = renderWords(line, {
              isCurrent,
              currentWordIndex: ctx.currentWordIndex,
              ghostWordIndex: ctx.ghostLine === index ? ctx.ghostWordIndex : null,
              ghostWordStyles: dsettings.ghostWordStyles,
              ghostFontDelta: dsettings.ghostFontDelta,
              bionic: dsettings.bionicFont,
              highlightORP: dsettings.highlightORP,
              orpCls: dsettings.orpCls,
              currentWordStyles: dsettings.currentWordStyles,
              doneStyles: dsettings.doneWordStyles,
              properNamesSet: propNameKeys,
              isHeaderFooter: isHF,
              hideBeyond: ctx.hideBeyond,
              swaps: dsettings.swaps,
              cwFontDelta: dsettings.currentWordFontDelta,
              hlAlgo: dsettings.hlAlgo,
              userHl: dsettings.userHl,
              // Sentence-start seed: a paragraph's first line always starts one; otherwise the
              // previous line must have ended a sentence.
              hlSentenceLead: dsettings.hlAlgo === 'sentence'
                && (index === 0 || doc.lines[index - 1]?.isEmpty || endsSentence(doc.lines[index - 1]?.text)),
            });
            if (!parallel) return words;
            return (
              <>
                <span className="pl-col">{words}</span>
                <span className="pl-col pl-trans">{typeof translated === 'string' ? translated : <span className="pl-wait">{translated === null ? `⚠ ${t('translation failed')}` : '…'}</span>}</span>
              </>
            );
          })()
        )}
        {pointer && !pointerBefore && pointer}
      </div>
      {/* Rich section header: the facts a reader wants at the moment a section opens — how long it
          is, where it sits in the structure, how much is already behind them. Rendered under the
          heading's own row so it inherits the heading styling pack and scrolls with it. */}
      {(() => {
        if (!isHead || !headingMetaMap) return null;
        const chips = headingDetailChips(headingMetaMap.get(index), dsettings.headingDetails, {
          wpm: dsettings.headingWpm, readerIdx: ctx.currentWordIndex,
        });
        if (!chips.length) return null;
        return (
          <div className="toc-head-meta" aria-hidden="true">
            {chips.map((c) => <span key={c.id} className={`thm-chip thm-${c.id}`}>{c.text}</span>)}
          </div>
        );
      })()}
    </div>
  );
}

// Re-render a line only when something it actually shows changed. `ctx` is rebuilt every word step,
// so without this every visible line (and all ~120 in the split view) would re-render each tick.
function lineRowEqual(p, n) {
  if (p.index !== n.index || p.doc !== n.doc || p.dsettings !== n.dsettings || p.propNameKeys !== n.propNameKeys) return false;
  if (p.headingMap !== n.headingMap || p.headingPack !== n.headingPack || p.headingMetaMap !== n.headingMetaMap) return false; // stable refs; see LinePane
  const pc = p.ctx, nc = n.ctx;
  if (pc === nc) return true;
  const i = n.index;
  if (pc.hideBeyond !== nc.hideBeyond) return false;        // progressive-reveal boundary moved
  if (pc.pressingStart !== nc.pressingStart) return false;  // long-press highlight
  if ((pc.pageMark === i) !== (nc.pageMark === i)) return false; // gained / lost the page-edge mark
  if ((pc.translations?.get(i)) !== (nc.translations?.get(i))) return false; // this line's translation arrived/changed
  if (pc.sessionLines !== nc.sessionLines || pc.sessionNavLines !== nc.sessionNavLines || pc.readLines !== nc.readLines) return false;
  const pCur = pc.currentLine === i, nCur = nc.currentLine === i;
  if (pCur !== nCur) return false;                          // gained / lost "current"
  if (nCur && pc.currentWordIndex !== nc.currentWordIndex) return false; // word highlight moved within this line
  const pGhost = pc.ghostLine === i, nGhost = nc.ghostLine === i;
  if (pGhost !== nGhost) return false;                      // the pace ghost entered / left this line
  if (nGhost && pc.ghostWordIndex !== nc.ghostWordIndex) return false; // …or stepped within it
  if ((i < pc.currentLine) !== (i < nc.currentLine)) return false;       // crossed the cursor → read-status flips
  if ((i >= pc.paraStart && i <= pc.paraEnd) !== (i >= nc.paraStart && i <= nc.paraEnd)) return false; // paragraph highlight
  if (pc.currentLine !== nc.currentLine) {                  // obscuring shifts with the current line
    const b = n.dsettings.blurLinesBefore || 0, a = n.dsettings.blurLinesAfter || 0;
    const w = Math.max(b > 0 ? b + OBSCURE_GUARD_LINES : 0, a > 0 ? a + OBSCURE_GUARD_LINES : 0);
    if (w > 0 && (Math.abs(i - pc.currentLine) <= w || Math.abs(i - nc.currentLine) <= w)) return false;
  }
  return true;
}
const LineRow = memo(LineRowImpl, lineRowEqual);

// Row component for react-window: positions LineRow absolutely and measures its height.
// In scroll-to-read one PHANTOM row past the last line renders as an end runway — without it the
// final screenful can never scroll up past the read point, so the last lines were unreachable.
function Row({ index, style, ariaAttributes, doc, dsettings, ctx, onJumpWord, propNameKeys, sepEvery, rowHeightCtl, headingMap, headingPack, headingMetaMap }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    return rowHeightCtl.observeRowElements([ref.current]);
  }, [rowHeightCtl]);

  if (index >= doc.lines.length) {
    return (
      <div ref={ref} style={style} {...ariaAttributes}>
        <div className="lp-endpad" aria-hidden="true"><span>{t('— end —')}</span></div>
      </div>
    );
  }

  const showSep = sepEvery > 0 && index > 0 && index % sepEvery === 0;

  return (
    <div ref={ref} style={style} {...ariaAttributes}>
      {showSep && (
        <div className="percent-separator">
          <hr />
          <span>{fmtNum((index / doc.lines.length) * 100, 1, 1)}%</span>
          <hr />
        </div>
      )}
      <LineRow index={index} doc={doc} dsettings={dsettings} ctx={ctx} onJumpWord={onJumpWord} propNameKeys={propNameKeys} headingMap={headingMap} headingPack={headingPack} headingMetaMap={headingMetaMap} />
    </div>
  );
}

// Split reading view: previous lines (bottom-aligned), the current line pinned in a fixed
// centre band, and upcoming lines (top-aligned). Renders a bounded window around the current
// line — no scrolling, so the current line stays fixed in place and never jitters.
const SPLIT_WINDOW = 60;
function SplitView({ doc, dsettings, ctx, onJumpWord, propNameKeys, baseFont, lineSpacing = 1.5, onContextMenu, pressHandlers, windowSize = SPLIT_WINDOW, peekLine = -1, headingMap, headingPack }) {
  const cur = ctx.currentLine;
  const total = doc.lines.length;
  const common = { doc, dsettings, ctx, onJumpWord, propNameKeys, headingMap, headingPack };
  const beforeRef = useRef(null);
  const afterRef = useRef(null);
  // While peeking, the bottom zone shows the previewed area instead of the lines after the current
  // one — reverting to normal once reading resumes (peek clears).
  const peeking = peekLine >= 0 && peekLine !== cur;
  const afterStart = peeking ? peekLine : cur + 1;
  const before = [];
  for (let i = Math.max(0, cur - windowSize); i < cur; i++) before.push(i);
  const after = [];
  for (let i = afterStart; i <= Math.min(total - 1, afterStart + windowSize); i++) after.push(i);
  // Both context zones scroll; by default keep the lines nearest the current line in view
  // (before → bottom edge, after → top edge). The user can scroll back/forward from there.
  useLayoutEffect(() => {
    if (beforeRef.current) beforeRef.current.scrollTop = beforeRef.current.scrollHeight;
    if (afterRef.current) afterRef.current.scrollTop = 0;
  }, [cur, baseFont, afterStart]);
  return (
    <div className={`line-pane-split${peeking ? ' peeking' : ''}`} style={{ fontSize: `${baseFont}px`, lineHeight: lineSpacing }} onContextMenu={onContextMenu} {...pressHandlers}>
      <div className="lps-zone lps-before" ref={beforeRef}>
        {before.map((i) => (
          <LineRow key={i} index={i} {...common} />
        ))}
      </div>
      <div className="lps-zone lps-current">
        {cur < total && <LineRow index={cur} {...common} />}
      </div>
      <div className={`lps-zone lps-after${peeking ? ' lps-peeking' : ''}`} ref={afterRef}>
        {peeking && <div className="lps-peek-label">👁 {t('Peeking line {n} — resume reading to return', { n: peekLine + 1 })}</div>}
        {after.map((i) => (
          <LineRow key={i} index={i} {...common} />
        ))}
      </div>
    </div>
  );
}

function WordMenu({ menu, onClose, onJumpWord, onAddNote, onHighlight, onDefine }) {
  if (!menu) return null;
  const w = menu.word;
  const enc = encodeURIComponent(w);
  const open = (url) => {
    window.open(url, '_blank', 'noopener');
    onClose();
  };
  const sel = menu.sel;
  const items = [
    ...(sel ? [{ label: `🖍 ${t('Highlight “{text}”', { text: sel.text.length > 28 ? `${sel.text.slice(0, 28)}…` : sel.text })}`, fn: () => { onHighlight?.(sel); onClose(); } }] : []),
    { label: `📖 ${t('Define “{word}”', { word: w })}`, fn: () => { onDefine?.(menu); onClose(); } },
    { label: `📝 ${t('Add note here')}`, fn: () => { onAddNote?.(menu.start >= 0 ? menu.start : 0); onClose(); } },
    { label: t('Copy “{word}”', { word: w }), fn: () => { navigator.clipboard?.writeText(w).catch(() => {}); onClose(); } },
    { label: t('Translate (Google)'), fn: () => open(`https://translate.google.com/?sl=auto&tl=en&text=${enc}&op=translate`) },
    { label: t('Dictionary (Merriam-Webster)'), fn: () => open(`https://www.merriam-webster.com/dictionary/${enc}`) },
    { label: t('Thesaurus (Merriam-Webster)'), fn: () => open(`https://www.merriam-webster.com/thesaurus/${enc}`) },
    { label: t('Go to this line'), fn: () => { if (menu.start >= 0) onJumpWord(menu.start); onClose(); } },
  ];
  return (
    <>
      <div className="word-menu-backdrop" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="word-menu" style={{ left: menu.x, top: menu.y }}>
        {items.map((it) => (
          <div key={it.label} className="item" onClick={it.fn}>
            {it.label}
          </div>
        ))}
      </div>
    </>
  );
}

// Per-line translations for the translate obscure mode / side-by-side view. Returns Map(lineIndex →
// translated string | null(failed)). Requests run one at a time (rate-limit friendly) through the
// persistent IndexedDB cache, so a line is only ever sent to the service once per provider/target.
// ponytail: translates each display LINE independently — alignment with the original is exact by
// construction (each row holds both); the cost is quality at line breaks. Upgrade path: translate per
// sentence and distribute across its lines.
function useLineTranslations(doc, needed, cfg, enabled) {
  const [map, setMap] = useState(() => new Map());
  const mapRef = useRef(map);
  mapRef.current = map;
  const pendingRef = useRef(new Set());
  const cfgSig = `${cfg.translateProvider}|${cfg.translateTarget}|${cfg.translateSource}|${cfg.translateEndpoint}`;
  useEffect(() => { setMap(new Map()); pendingRef.current = new Set(); }, [doc, cfgSig]);
  const neededSig = needed.join(',');
  useEffect(() => {
    if (!enabled || !needed.length) return undefined;
    let alive = true;
    (async () => {
      for (const li of needed) {
        if (!alive) return;
        if (mapRef.current.has(li) || pendingRef.current.has(li)) continue;
        const text = (doc.lines[li]?.text || '').trim();
        if (!text) continue;
        pendingRef.current.add(li);
        try {
          const key = cacheKey(cfg, text);
          let tr = await getCachedTranslation(key);
          if (tr == null) { tr = await translateText(cfg, text); putCachedTranslation(key, tr); }
          if (alive) setMap((m) => new Map(m).set(li, tr));
        } catch (e) {
          if (alive) setMap((m) => new Map(m).set(li, null)); // failed — marked, not retried in a loop
          appendAppLog('translate', `line ${li + 1} (${cfg.translateProvider} → ${cfg.translateTarget}): ${e?.message || e}`);
        } finally { pendingRef.current.delete(li); }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, neededSig, doc, cfgSig]);
  return map;
}

// Progressive-reveal boundary: the last word index that should remain visible.
function revealBoundary(doc, idx, mode) {
  if (!mode || mode === 'None') return Infinity;
  if (mode === 'Words') return idx;
  const li = getLineIndex(doc, idx);
  if (mode === 'Lines') return doc.lines[li].endWordIndex >= 0 ? doc.lines[li].endWordIndex : idx;
  if (mode === 'Sentences') {
    const si = doc.wordToSentence[idx];
    return doc.sentences[si]?.endWordIndex ?? idx;
  }
  if (mode === 'Paragraphs') {
    const r = getParagraphRange(doc, li);
    const end = doc.lines[r.endLine];
    return end.endWordIndex >= 0 ? end.endWordIndex : idx;
  }
  return Infinity;
}

export default function LinePane({ tab, onJumpWord, hideMode = 'None', peek = { line: -1, token: 0 }, visibleRef, onVisible, compact = false, scrollRead = false, scrollCmd = null, recenterKey = 0, onAddNote, ghostIdx = null }) {
  const { doc: srcDoc, settings } = tab;
  // Wall-of-text mode: merge source lines into flowing blocks (breaks only at headings, percent, or
  // every N lines). Not in the split view. The whole pane then operates on the merged doc.
  const wall = !!settings.wallText && !settings.linePaneSplit;
  const wallBreakEvery = Math.max(0, Number(settings.wallBreakEvery) || 0);
  const wallHeads = useMemo(() => {
    if (!wall) return null;
    const entries = getTocEntries({ settings, doc: srcDoc });
    const m = new Map();
    for (const e of entries) { const li = getLineIndex(srcDoc, e.wordIndex); if (li >= 0) m.set(li, Math.max(0, Math.min(2, e.level || 0))); }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wall, srcDoc, settings.tocEntries]);
  const pctEvery = wall && settings.showPercentSeparators ? 100 : 0;
  const wallJoiner = settings.wallJoiner || '';
  const wallDoc = useMemo(() => (wall ? buildWallDoc(srcDoc, wallHeads, { breakEvery: wallBreakEvery, pctEvery, joiner: wallJoiner }) : null), [wall, srcDoc, wallHeads, wallBreakEvery, pctEvery, wallJoiner]);
  const doc = wall ? wallDoc : srcDoc;
  const paneVisRef = useReportVisibility(onVisible || (() => {}));
  const idx = settings.wordIndex;
  const [menu, setMenu] = useState(null);
  // The edge of the screen you just left, highlighted for PAGE_MARK_MS so you can see at a glance
  // how far the page moved and where you'd got to.
  const [pageMark, setPageMark] = useState(-1);
  const markTimer = useRef(0);
  function markPage(line) {
    if (!(line >= 0)) return;
    setPageMark(line);
    clearTimeout(markTimer.current);
    markTimer.current = setTimeout(() => setPageMark(-1), PAGE_MARK_MS);
  }
  useEffect(() => () => clearTimeout(markTimer.current), []);
  const [pressingStart, setPressingStart] = useState(-1); // wordIndex of the line being long-pressed
  const pressRef = useRef({});
  const longPressMs = settings.lineLongPressMs ?? 450;
  const hideBeyond = useMemo(() => revealBoundary(doc, idx, hideMode), [doc, idx, hideMode]);

  function onContextMenu(e) {
    const wordEl = e.target.closest?.('.word');
    if (!wordEl) return;
    e.preventDefault();
    const rowEl = e.target.closest('.line-row');
    const start = rowEl ? Number(rowEl.getAttribute('data-start')) : -1;
    const word = (wordEl.textContent || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!word) return;
    // A text selection in the pane offers "Highlight": map its ends to word indices (data-wi), falling
    // back to the clicked word when an end sits in the gap between words.
    let sel = null;
    const ws = window.getSelection?.();
    if (ws && !ws.isCollapsed && ws.toString().trim()) {
      const wiOf = (n) => { const el = (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.('[data-wi]'); return el ? Number(el.dataset.wi) : Number(wordEl.dataset.wi); };
      const a = wiOf(ws.anchorNode), b = wiOf(ws.focusNode);
      if (Number.isFinite(a) && Number.isFinite(b)) sel = { start: Math.min(a, b), end: Math.max(a, b), text: ws.toString().replace(/\s+/g, ' ').trim() };
    }
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 180), word, start, sel, wi: Number(wordEl.dataset.wi) });
  }
  const currentLine = getLineIndex(doc, idx);
  // No paragraph highlight in wall mode — merged blocks have no blank-line boundaries to bound it.
  const paraRange = useMemo(() => (wall ? { startLine: -1, endLine: -1 } : getParagraphRange(doc, currentLine)), [doc, currentLine, wall]);
  const propNameKeys = useMemo(
    () =>
      settings.enableProperNames && doc.properNames
        ? new Set([...doc.properNames.keys()])
        : null,
    [doc, settings.enableProperNames]
  );

  // TOC-heading styling. Resolve the style pack (theme default, a forced pack, or off) and build a
  // stable line-index → tier map (tiers clamped to 0..2 — three elaborate levels). Both are memoised
  // on doc + the TOC entries + the chosen style, so they keep a stable identity across word steps
  // (the precondition that lets memo(LineRow) skip unchanged lines during playback).
  const headingStyle = settings.tocHeadingStyle ?? 'auto';
  const themeName = tabThemeName(settings);
  const headingPack = useMemo(() => {
    if (headingStyle === 'off') return '';
    return headingStyle && headingStyle !== 'auto' ? headingStyle : resolveHeadingPack(themeName);
  }, [headingStyle, themeName]);
  const headingMap = useMemo(() => {
    if (headingStyle === 'off') return null;
    if (wall) return doc.headingLevels && doc.headingLevels.size ? doc.headingLevels : null; // already merged-indexed
    const entries = getTocEntries({ settings, doc });
    if (!entries.length) return null;
    const m = new Map();
    for (const e of entries) {
      const li = getLineIndex(doc, e.wordIndex);
      if (li >= 0) m.set(li, Math.max(0, Math.min(2, e.level || 0)));
    }
    return m.size ? m : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, settings.tocEntries, headingStyle, wall]);

  // Rich section headers: line index → the section's facts. Built once per document/ToC rather
  // than per row — every heading needs the whole entry list to resolve parents and siblings.
  const headingDetails = Array.isArray(settings.headingDetails) ? settings.headingDetails : [];
  const headingDetailsKey = headingDetails.join(',');
  const headingMetaMap = useMemo(() => {
    if (!headingDetails.length || headingStyle === 'off') return null;
    const entries = getTocEntries({ settings, doc });
    if (!entries.length) return null;
    const metas = buildHeadingMeta(entries, doc.words.length);
    const m = new Map();
    entries.forEach((e, i) => {
      const li = getLineIndex(doc, e.wordIndex);
      if (li >= 0) m.set(li, metas[i]);
    });
    return m.size ? m : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, settings.tocEntries, headingStyle, headingDetailsKey, wall]);

  // Stable display-settings subset handed to each line. Unlike `settings` (new identity on every
  // word step, via patchSettings), this keeps the same reference until a display option actually
  // changes — the precondition that lets memo(LineRow) skip unchanged lines during playback.
  // Highlights (kind 'highlight' notes) drawn under their words; reloads whenever this doc's notes change.
  const notesCs = doc.contentChecksum || settings.contentChecksum;
  const [userHl, setUserHl] = useState([]);
  const [define, setDefine] = useState(null); // 📖 Define popup: { word, x, y, context }
  useEffect(() => {
    if (!notesCs) return undefined;
    let dead = false;
    const load = () => getNotes(notesCs).then((ns) => { if (!dead) setUserHl(ns.filter((n) => n.kind === 'highlight' && n.wordIndex != null).map((n) => [n.wordIndex, n.endWordIndex ?? n.wordIndex])); }).catch(() => {});
    load();
    const on = (e) => { if (e.detail === notesCs) load(); };
    window.addEventListener('tr-notes', on);
    return () => { dead = true; window.removeEventListener('tr-notes', on); };
  }, [notesCs]);
  const addHighlight = (sel) => {
    if (!notesCs) return;
    saveNote(notesCs, { kind: 'highlight', wordIndex: sel.start, endWordIndex: sel.end, quote: sel.text, text: '' }).catch(() => {});
    window.getSelection?.()?.removeAllRanges();
  };
  // BeeLine cycles per TEXT line — blank lines between paragraphs mustn't break the alternation.
  const beelineOrd = useMemo(() => {
    if (!settings.beeline) return null;
    let k = 0;
    return doc.lines.map((l) => (l.isEmpty ? k : k++));
  }, [settings.beeline, doc]);
  const dsettings = useMemo(
    () => ({
      blurLinesBefore: settings.blurLinesBefore || 0,
      blurLinesAfter: settings.blurLinesAfter || 0,
      blurGradient: settings.blurGradient ?? 100,
      obscureMode: wall && settings.obscureMode === 'translate' ? 'blur' : (settings.obscureMode || 'blur'),
      parallelTranslation: !wall && !!settings.parallelTranslation, // line-indexed translations don't map onto merged blocks
      altSentenceColors: !!settings.altSentenceColors,
      wall,
      currentLineFontSizeBoost: settings.currentLineFontSizeBoost || 0,
      textAlignment: settings.textAlignment || 'Left',
      showPointer: settings.showPointer,
      pointerStyle: settings.pointerStyle,
      pointerPlacement: settings.pointerPlacement,
      pointerSize: settings.pointerSize,
      pointerBlinkMs: settings.pointerBlinkMs,
      bionicFont: settings.bionicFont,
      highlightORP: settings.highlightORP,
      orpCls: orpClass(settings),
      currentWordStyles: currentWordStyles(settings),
      doneWordStyles: Array.isArray(settings.doneWordStyles) ? settings.doneWordStyles : [],
      currentWordFontDelta: settings.currentWordFontDelta || 0,
      headingDetails: Array.isArray(settings.headingDetails) ? settings.headingDetails : [],
      headingWpm: settings.wpm || 250,
      ghostWordStyles: ghostWordStyles(settings),
      ghostFontDelta: settings.ghostWordFontDelta || 0,
      swaps: swapLookup(settings.wordSwaps),
      hlAlgo: settings.highlightAlgo || 'off',
      beeline: !!settings.beeline,
      beelineStrength: settings.beelineStrength ?? 70,
      beelineOrd,
      userHl,
    }),
    [
      settings.blurLinesBefore, settings.blurLinesAfter, settings.blurGradient, settings.obscureMode, settings.parallelTranslation, settings.altSentenceColors,
      settings.currentLineFontSizeBoost,
      settings.textAlignment, settings.showPointer, settings.pointerStyle, settings.pointerPlacement,
      settings.pointerSize, settings.pointerBlinkMs, settings.bionicFont, settings.highlightORP, settings.orpStyles,
      settings.currentWordStyles, settings.currentWordStyle, settings.doneWordStyles, settings.currentWordFontDelta, settings.wordSwaps, wall,
      settings.ghostWordStyles, settings.ghostWordFontDelta, settings.headingDetails, settings.wpm,
      settings.highlightAlgo, settings.beeline, settings.beelineStrength, beelineOrd, userHl,
    ]
  );

  // Auto-fit font size: the pane's WIDTH drives the font so roughly `autoFontCpl` characters fit
  // per line (follows window resizes and device rotation). The available line width is read off a
  // real row's text block; the font's average char width is canvas-measured per family. Half-px
  // rounding + a 0.5px change gate keep row remeasures from churning.
  const autoCpl = Math.max(0, Math.min(200, Number(settings.autoFontCpl) || 0));
  const [autoSize, setAutoSize] = useState(0);
  // BeeLine: rows paint themselves when they render, but a row rendered while the pane was hidden
  // (a dialog tab in front) measured zero — repaint every row when the pane shows up or resizes.
  useEffect(() => {
    const root = paneVisRef.current;
    if (!settings.beeline || !root || typeof ResizeObserver === 'undefined') return undefined;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => root.querySelectorAll('.line-row').forEach((r) => {
        const txt = r.querySelector('.text');
        if (txt) paintBeeline(txt, beelineOrd?.[Number(r.dataset.line)] ?? Number(r.dataset.line), settings.beelineStrength ?? 70);
      }));
    });
    ro.observe(root);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [settings.beeline, settings.beelineStrength, beelineOrd]);
  useEffect(() => {
    if (!autoCpl) { setAutoSize(0); return undefined; }
    const root = paneVisRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return undefined;
    const compute = () => {
      const textEl = root.querySelector('.line-row .text');
      if (!textEl) return;
      const avail = textEl.getBoundingClientRect().width;
      if (!(avail > 40)) return;
      const fam = getComputedStyle(textEl).fontFamily || 'sans-serif';
      const size = Math.round(Math.max(8, Math.min(60, avail / (autoCpl * charWidthRatio(fam)))) * 2) / 2;
      setAutoSize((s) => (Math.abs(s - size) >= 0.5 ? size : s));
    };
    compute();
    const tm = setTimeout(compute, 350); // rows render async — one settling pass
    // Once the size has stopped changing: a border being dragged would re-fit the font at every step.
    // The pane's own window does the watching, so a pane in its own window is not tied to this one.
    const win = root.ownerDocument.defaultView || window;
    let dt = 0;
    const ro = new win.ResizeObserver(() => { win.clearTimeout(dt); dt = win.setTimeout(compute, 120); });
    ro.observe(root);
    return () => { clearTimeout(tm); win.clearTimeout(dt); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCpl, settings.fontFamily]);

  // Dynamic row heights — initial guess, then react-window measures via observeRowElements.
  // On phones, floor the line font at a comfortably readable size (the 12px default is too small on
  // a small high-DPI screen) while still honouring a larger user setting.
  const baseFont = autoCpl && autoSize
    ? autoSize
    : compact
      ? Math.max(15, settings.rightPaneFontSize || 12)
      : settings.rightPaneFontSize || 12;
  const lineSpacing = Math.max(1, Math.min(3, settings.lineSpacing || 1.5));
  const defaultRowHeight = Math.round(baseFont * lineSpacing) + 8;
  // What the rows are laid out by. A change throws away every measured row height (the key below).
  const layKey = `${baseFont}:${lineSpacing}:${wall ? 'w' + wallBreakEvery + wallJoiner : 'n'}`;
  const rowHeightCtl = useDynamicRowHeight({
    defaultRowHeight,
    key: `${doc.contentChecksum}:${layKey}`,
  });

  const listRef = useListRef();
  const listWrapRef = useRef(null); // scroll container, queried for the visible-line range
  // Use the split view only when the user opts in. Mobile used to force it, but the scrollable list
  // pairs better with thumb-scroll-to-read (drag the whole list to advance), and it still fills the
  // phone screen via the panes-full lock in App.jsx (see linesLocked).
  const split = !!settings.linePaneSplit;

  // ── translation (translate obscure mode + side-by-side parallel view) ──────────────────────────
  const { state: appState, updateGlobal, setStatus, patchSettings } = useApp();
  const gt = appState.global;
  const workTheme = useWorkTheme(tab?.doc?.contentChecksum).theme; // this work's own crosshair, if it has one
  const trCfg = useMemo(() => ({
    translateProvider: gt.translateProvider || 'mymemory',
    translateKey: gt.translateKey || '',
    translateEndpoint: gt.translateEndpoint || '',
    translateTarget: gt.translateTarget || 'ja',
    translateSource: gt.language || 'en',
  }), [gt.translateProvider, gt.translateKey, gt.translateEndpoint, gt.translateTarget, gt.language]);
  const parallelOn = !!settings.parallelTranslation;
  const translateObscure = settings.obscureMode === 'translate' && ((settings.blurLinesBefore || 0) > 0 || (settings.blurLinesAfter || 0) > 0);
  const trEnabled = (parallelOn || translateObscure) && translateConfigured(trCfg);
  const [visRange, setVisRange] = useState([0, 40]); // rendered-row range (tracked while translation needs it)
  const trackVisRef = useRef(false);
  trackVisRef.current = (parallelOn || translateObscure) && trEnabled && !split;
  const neededLines = useMemo(() => {
    if (!trEnabled) return [];
    const out = new Set();
    const lo = split ? Math.max(0, currentLine - 12) : Math.max(0, visRange[0]);
    const hi = Math.min(doc.lines.length - 1, split ? currentLine + 30 : visRange[1]);
    if (translateObscure) {
      // Only the ON-SCREEN slice of the 100-line guard bands — off-screen lines translate if scrolled to.
      const b = settings.blurLinesBefore || 0, a = settings.blurLinesAfter || 0;
      for (let li = lo; li <= hi && out.size < 80; li++) {
        if (li === currentLine) continue;
        const dB = currentLine - li, dA = li - currentLine;
        if ((b > 0 && dB > b && dB <= b + OBSCURE_GUARD_LINES) || (a > 0 && dA > a && dA <= a + OBSCURE_GUARD_LINES)) out.add(li);
      }
    }
    if (parallelOn) {
      for (let li = lo; li <= hi && out.size < 80; li++) out.add(li);
    }
    return [...out].filter((li) => { const l = doc.lines[li]; return l && !l.isEmpty && l.text.trim(); });
  }, [trEnabled, translateObscure, parallelOn, currentLine, visRange, doc, split, settings.blurLinesBefore, settings.blurLinesAfter]);
  const translations = useLineTranslations(doc, neededLines, trCfg, trEnabled);

  // After a row snap, nudge the scroll so the current WORD itself sits centered — rows can be
  // paragraph-sized (wall mode), where centering the row can still leave the exact word off-screen.
  // Sets scrollTop on the real scroller directly (scrollIntoView doesn't reliably move the
  // virtualized list), at a few settling points: react-window renders the target row async after
  // scrollToRow, then shifts positions again as dynamic row heights are measured in.
  const wordSnapSeq = useRef(0);
  const centerCurrentWordSoon = (rowIndex) => {
    const seq = ++wordSnapSeq.current;
    const snap = () => {
      if (seq !== wordSnapSeq.current) return;
      const wrap = listWrapRef.current;
      const el = wrap?.querySelector('.line-row .word.current');
      if (!el) {
        // Target row not rendered yet — a deep jump lands on ESTIMATED offsets that drift as real
        // row heights measure in. Re-issue the row snap; the next retry then finds the word.
        if (rowIndex != null) listRef.current?.scrollToRow?.({ index: rowIndex, align: 'center' });
        return;
      }
      const scroller = [...wrap.querySelectorAll('*')].find((n) => /(auto|scroll)/.test(getComputedStyle(n).overflowY)) || wrap;
      const sr = scroller.getBoundingClientRect();
      const wr = el.getBoundingClientRect();
      scroller.scrollTop += (wr.top + wr.height / 2) - (sr.top + sr.height / 2);
    };
    [80, 320, 750, 1200].forEach((ms) => setTimeout(snap, ms));
  };

  // Page Up or Down outside scroll-to-read leaves the place on the first word of a fresh screen
  // (turn(), below). That screen then stays put while the reading moves down it: centring at once
  // would slide the text back by half a screen. Holds the word the turned page starts on; -1 while
  // a turn is still settling; null for the usual centring.
  const pagedRef = useRef(null);
  const queuedRef = useRef(null); // a page turn or scroll command asked for mid-resize: run once the text is back (the resize effect's thaw)
  useEffect(() => {
    // In scroll-to-read mode the scroll is the user's — don't yank it back to centre the cursor.
    if (split || !settings.centerOnCurrent || scrollRead) return;
    if (pagedRef.current != null) {
      if (pagedRef.current < 0) return;
      const wrap = listWrapRef.current, el = wrap?.querySelector('.line-row .word.current');
      const v = wrap?.getBoundingClientRect(), r = el?.getBoundingClientRect();
      if (r && r.top >= v.top - 2 && r.bottom <= (v.top + v.bottom) / 2) return; // still in the upper half of its page
      pagedRef.current = null;
    }
    const api = listRef.current;
    if (!api?.scrollToRow) return;
    api.scrollToRow({ index: currentLine, align: 'center' });
    centerCurrentWordSoon(currentLine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLine, settings.centerOnCurrent, split, listRef, scrollRead]);
  // A long paragraph is one row, so the effect above does not run while the place moves down it:
  // the place went on past the middle of a turned page, and off the bottom of the screen after
  // that. And a row taller than the screen, centred as a row, starts with its first words above
  // the top. So the place is watched word by word as well: a turned page is left once the place
  // is past its middle, and a place further than a quarter of the screen from the middle is put
  // back in the middle. Done at once, not through centerCurrentWordSoon: each call of that cancels
  // the one before, so above 750 words a minute (a word in under its first 80 ms wait) it would
  // never get to move the view at all.
  useEffect(() => {
    if (split || scrollRead || !settings.centerOnCurrent || frozenRef.current || pagedRef.current === -1) return;
    const wrap = listWrapRef.current, el = wrap?.querySelector('.line-row .word.current');
    if (!el) return;
    const v = wrap.getBoundingClientRect(), r = el.getBoundingClientRect(), mid = (v.top + v.bottom) / 2;
    const off = (r.top + r.bottom) / 2 - mid;
    if (pagedRef.current != null ? r.top >= v.top - 2 && r.bottom <= mid : Math.abs(off) <= v.height / 4) return;
    pagedRef.current = null;
    scrollerOf(wrap).scrollTop += off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  // Opening a file should land on the current line — but dynamic row heights are only measured
  // as rows render, so an immediate scrollToRow undershoots. One delayed re-snap after mount
  // settles it. (Scroll-to-read has its own resume; split view centres by construction.)
  useEffect(() => {
    if (split || scrollRead) return;
    const tm = setTimeout(() => {
      listRef.current?.scrollToRow?.({ index: currentLine, align: 'center' });
      centerCurrentWordSoon(currentLine);
    }, 400); // ponytail: one-shot delay beats a ResizeObserver settle-detector here
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // "Jump to current word": recenter on demand (bumped by a control), regardless of centerOnCurrent
  // or scroll-to-read — so you can always snap back to where you're reading. The row snap lands the
  // right line; centerCurrentWordSoon then puts the EXACT word in the middle.
  useEffect(() => {
    if (!recenterKey || split) return;
    pagedRef.current = null; // a jump elsewhere ends the turned page
    const api = listRef.current;
    api?.scrollToRow?.({ index: currentLine, align: 'center' });
    centerCurrentWordSoon(currentLine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey]);

  // Scroll-to-read: the list scrolls normally and whatever passes the TOP edge counts as read — the
  // reading position follows the word at the top edge (forward only), which credits the spanned words.
  // Resume once at the place when the mode starts (further down, after the resize handling it
  // uses), then leave the scroll alone.
  const resumedRef = useRef(false);
  useEffect(() => { resumedRef.current = false; pagedRef.current = null; queuedRef.current = null; }, [doc, scrollRead, split]);

  // Latest reading index / jump fn via refs so the scroll handler needn't re-bind every word step.
  const idxRef = useRef(idx);
  const jumpRef = useRef(onJumpWord);
  const docRef = useRef(doc); // a page turn or a resize still settling must not outlive its book (holdAt)
  // The mode and the layout this render draws. The ref lags one commit behind on purpose: see creditRef.
  const viewSig = `${scrollRead ? 's' : 'n'}:${layKey}:${settings.fontFamily || ''}`;
  const viewSigRef = useRef(viewSig);
  useEffect(() => { idxRef.current = idx; jumpRef.current = onJumpWord; docRef.current = doc; viewSigRef.current = viewSig; });

  // Guarded scroll-read crediting, shared by the rows-rendered and scroll paths:
  //  • a PEEK scrolls the list without reading — never credit while one is active;
  //  • a scroll faster than any human reading (>120 words inside 2s ≈ 3600 WPM) is navigation, not
  //    reading: switch scroll-to-read OFF and credit nothing (the fling included).
  const peekActiveRef = useRef(false);
  peekActiveRef.current = (peek?.line ?? -1) >= 0;
  const speedWin = useRef([]); // rolling {t, w} of recent frontier advances
  const cmdScrollRef = useRef(false); // a nav-button-commanded scroll is deliberate — exempt from the kill switch
  const cmdTimer = useRef(0);
  // The two credit paths (rows-rendered top-edge + the read-point scroll listener) can both fire in
  // one frame, BEFORE idxRef refreshes — the later, smaller credit would then overwrite the bigger
  // one backward through a stale closure. pendingCreditRef keeps the in-flight frontier monotonic;
  // it follows the index back down after a deliberate external jump.
  const pendingCreditRef = useRef(-1);
  useEffect(() => { if (idx < pendingCreditRef.current) pendingCreditRef.current = idx; }, [idx]);
  useEffect(() => { pendingCreditRef.current = -1; }, [doc, scrollRead]);
  // A window or a pane border being dragged re-wraps the text many times a second under a scroll
  // offset that stays put, so the words on the read line change at every step. Scroll-to-read took
  // that for reading (the place ran ahead, or the fast-scroll switch tripped), and in any mode the
  // view ended up somewhere else. While the size is changing nothing is credited and the text is
  // dimmed; a moment after the last change the same word is put back where it was (restoreRef),
  // and only then does crediting resume.
  const frozenRef = useRef(false);
  const anchorRef = useRef(null); // { sel, line, dy }: what sat on the read line (scroll-to-read) or at the top (otherwise) at the last scroll
  const scrollRestoreRef = useRef(null); // set by the scroll-to-read effect: (done) => put anchorRef back
  const settleRef = useRef(null); // set by the resize effect: put the place itself back, with nothing credited meanwhile
  const recreditRef = useRef(null); // set by the scroll-to-read effect: look at the read line again
  const creditRef = useRef(null);
  creditRef.current = (f) => {
    // Nothing while the view settles, nor in the moment a book has just been switched to, the mode
    // switched on, or the text size changed: the rows are first drawn at the old scroll offset,
    // which is now somewhere else in the text, and the list reports them before this pane has
    // caught up and frozen (taken for reading, that marked words read or tripped the switch below).
    if (frozenRef.current || docRef.current !== doc || viewSigRef.current !== viewSig) return;
    if (f == null || f <= Math.max(idxRef.current, pendingCreditRef.current)) return;
    if (peekActiveRef.current) return;
    if (cmdScrollRef.current) { pendingCreditRef.current = f; jumpRef.current(f, { read: true, src: 'scroll' }); return; } // deliberate: credit, don't poison the speed window
    const now = Date.now();
    const win = speedWin.current;
    win.push({ t: now, w: f - idxRef.current });
    while (win.length && win[0].t < now - 3000) win.shift();
    // Kill switch for a genuinely LONG fling (words credited inside 3s — several screenfuls). How
    // eager it is to break out of scroll mode is the user's call (App Settings → "Scroll-to-read
    // break-out"): a LOWER word budget is more brittle, 0 disables the auto-exit entirely.
    const breakWords = appState.global.scrollBreakWords;
    const budget = breakWords == null ? 600 : breakWords;
    if (budget > 0 && win.reduce((s, x) => s + x.w, 0) > budget) {
      speedWin.current = [];
      updateGlobal({ scrollAdvances: false });
      setStatus('📜 Scroll-to-read switched itself off — that scroll was faster than any reading. Nothing was marked read.');
      return;
    }
    pendingCreditRef.current = f;
    jumpRef.current(f, { read: true, src: 'scroll' });
  };

  // Hold a word's line on a height for a few frames, then call done(false). A hold that is cut short
  // (a newer turn or resize took over, or the book was switched) calls done(true) and moves nothing
  // more: whoever waits on it must always hear back. each(), if given, is called at every frame,
  // after the line has been put back on its height. Rows are measured as they come
  // into view, which can nudge the text after a jump (most of all going up), and after a quick
  // previous turn the rows for this screen may not be drawn yet, so the word is looked for again
  // rather than guessed at. selOf() gives the word as a selector (rows are redrawn as the list
  // scrolls) or null while it is not known; yOf() the height to keep its line's top on.
  // miss(), if given, jumps to the word's row again. It is called while the word is not drawn:
  // after every row height has been thrown away (the text size changed) the rows above the word
  // are measured as they are drawn, and with rows a screen tall that pushes it out of reach in one
  // go. The hold then runs on, for a second at most.
  const holdSeq = useRef(0);
  function holdAt(scroller, wrap, selOf, yOf, done, each, miss) {
    const win = wrap.ownerDocument.defaultView || window; // a pane in its own window: that window's frames
    const seq = ++holdSeq.current;
    let frames = 0, all = 0;
    const step = () => {
      if (seq !== holdSeq.current || docRef.current !== doc) { done?.(true); return; }
      const sel = selOf();
      const el = sel && wrap.querySelector(sel);
      if (el) {
        const d = lineTopOf(el) - yOf();
        if (Math.abs(d) > 0.5) scroller.scrollTop += d;
      } else if (sel && miss && all < 60) { miss(); frames = 0; }
      each?.();
      all++;
      if (++frames < 12) win.requestAnimationFrame(step); else done?.(false);
    };
    step();
  }

  // An exact page turn (features/pageTurn.js): page down puts the first word the screen did not
  // fully show on the top edge; page up puts the first word it did show just below the bottom edge,
  // so the page ends on the word before it. No overlap and no glide: the eye knows where to go.
  // onTop(wi, soon) is told the new page's first word (-1 if none was found): at once going down.
  // Going up it is only known once the rows above are drawn, and they can still shift as they are
  // measured: it is told as soon as they are there (soon = true), so that a key pressed right
  // after the turn starts from the new page, and again for good once the page has settled.
  // Returns false on the last screen of the book, where there is no word to line up on.
  function turnPage(scroller, wrap, dir, onTop) {
    const edges = () => { const top = scroller.getBoundingClientRect().top + scroller.clientTop; return { top, bottom: top + scroller.clientHeight }; };
    // The words on the screen and just past it, in reading order.
    const measure = () => {
      const view = edges();
      const marks = [];
      let covered = false; // is the text drawn right up to the top edge (or from the book's first line)?
      const rows = [...wrap.querySelectorAll('.line-row[data-line]')].sort((a, b) => a.dataset.line - b.dataset.line);
      for (const row of rows) {
        const rr = row.getBoundingClientRect();
        if (rr.top <= view.top + 1 || row.dataset.line === '0') covered = true;
        if (rr.bottom <= view.top) continue; // wholly above the screen
        const n = marks.length;
        const words = row.querySelectorAll('.word[data-wi]');
        // Text hidden ahead of the place only ends a page in scroll-to-read, where scrolling uncovers
        // it. Outside it the place moves to the new page and the cover with it: counted there, the
        // first hidden word is the one right after the place, and no page would ever turn.
        for (const el of words) { const r = el.getBoundingClientRect(); marks.push({ wi: Number(el.dataset.wi), sel: `.word[data-wi="${el.dataset.wi}"]`, top: r.top, bottom: r.bottom, hidden: scrollRead && el.classList.contains('hidden-word') }); }
        // A line shown as its translation has no per-word spans and turns as one piece. (A blank
        // line between paragraphs has none either, and is never what a page starts on.)
        if (!words.length && row.querySelector('.lp-trans')) marks.push({ wi: doc.lines[Number(row.dataset.line)]?.startWordIndex, sel: `.line-row[data-line="${row.dataset.line}"]`, top: rr.top, bottom: rr.bottom });
        if (rr.top >= view.bottom && marks.length > n) break; // one row past the screen is enough
      }
      return { view, marks, covered };
    };
    // The word to line up on, or null.
    const find = () => { const { view, marks } = measure(); const i = dir > 0 ? pageDownMark(marks, view) : pageUpMark(marks, view); return i < 0 ? null : marks[i]; };
    let mark = find();
    // The book's end is drawn and nothing is cut: the last screen.
    if (!mark && dir > 0 && wrap.querySelector(`.lp-endpad, .line-row[data-line="${doc.lines.length - 1}"]`)) return false;
    let told = !onTop, soon = !onTop || dir > 0;
    const tell = (wi, last) => { if (told || (!(wi >= 0) && !last)) return; told = true; onTop(wi >= 0 ? wi : -1, false); };
    if (dir > 0) tell(mark?.wi); // going down, the word lined up on is the new page's first
    // Going up: the first line fully on the screen, or -1 while the rows above are not drawn yet.
    const upTop = (sure) => { const { view, marks, covered } = measure(); const i = sure || covered ? pageUpMark(marks, view) : -1; return i < 0 ? -1 : marks[i].wi; };
    holdAt(scroller, wrap, () => (mark = mark || find())?.sel, () => { const v = edges(); return dir > 0 ? v.top : v.bottom; }, (cut) => {
      if (told || cut) return; // cut short: the newer turn, or the resize, says where the page starts
      if (dir > 0) { tell(mark?.wi, true); return; }
      tell(upTop(true), true); // now that it has settled
    }, () => {
      if (soon) return;
      const wi = upTop(false);
      if (wi >= 0) { soon = true; onTop(wi, true); }
    });
    return true;
  }

  // Page Up and Page Down outside scroll-to-read: the same exact turn, with the place put on the
  // first word of the new screen (paging down counts what was paged past as read, as before).
  // False when there is nothing to turn by (split view, the pane hidden): the caller then pages by
  // lines as it used to.
  function turn(dir) {
    const wrap = listWrapRef.current;
    if (split || scrollRead || !wrap || !wrap.getBoundingClientRect().height) return false;
    // Mid-resize the text is still moving, and the resize would put the old page back: turn once it has.
    // Every page key pressed meanwhile counts (ups against downs), turned one after another.
    if (frozenRef.current) {
      const n = (queuedRef.current?.turns || 0) + dir;
      const go = (left) => { if (left && docRef.current === doc) { visibleRef?.current?.turn?.(Math.sign(n)); setTimeout(() => go(left - 1), 60); } };
      queuedRef.current = Object.assign(() => go(Math.abs(n)), { turns: n });
      return true;
    }
    wordSnapSeq.current++; // a centring still settling must not pull the page back
    const was = pagedRef.current;
    pagedRef.current = -1;
    const how = dir > 0 ? { nav: true, read: true, src: 'page' } : { nav: true, src: 'page' };
    let early = null; // going up: the word told before the rows above had settled
    const ok = turnPage(scrollerOf(wrap), wrap, dir, (wi, soon) => {
      // Told early: the place goes there, and the page stays "settling" so that nothing centres it.
      if (soon) { early = wi; if (wi !== idxRef.current) jumpRef.current(wi, how); return; }
      pagedRef.current = wi >= 0 ? wi : null;
      // (A key pressed since the early word was told has moved the place on: then it is the reader's.)
      if (wi >= 0 && wi !== idxRef.current && (early == null || idxRef.current === early)) jumpRef.current(wi, how);
    });
    if (ok) return true;
    // The last screen: there is no page to turn to. Paging down from it finishes the book (the
    // older paging by lines went back and forth between the last word and the last line's first).
    pagedRef.current = was;
    const last = doc.words.length - 1;
    if (last >= 0 && idxRef.current !== last) jumpRef.current(last, how);
    return true;
  }

  // Nav buttons while scroll-reading: DIRECT scroll ticks — no snap-to-read-point jump (that yank
  // made the buttons feel broken when the view had drifted from the frontier). Word = half a line,
  // line = one line, paragraph = the current paragraph's span, page = exactly one screen (turnPage);
  // restart = top. The scroll itself advances the frontier through the normal crediting path above.
  const [cmdRedo, setCmdRedo] = useState(0);
  useEffect(() => {
    if (!scrollCmd || split || !scrollRead) return undefined;
    // Mid-resize the text is still moving, and the resize would undo the scroll: do it once it has
    // settled. Every press of the same key meanwhile counts, one after another.
    if (frozenRef.current) {
      const q = queuedRef.current, n = q?.kind === scrollCmd.kind ? q.cmds + 1 : 1;
      const go = (left) => { if (left && docRef.current === doc) { setCmdRedo((x) => x + 1); setTimeout(() => go(left - 1), 60); } };
      queuedRef.current = Object.assign(() => go(n), { kind: scrollCmd.kind, cmds: n });
      return undefined;
    }
    const wrap = listWrapRef.current;
    if (!wrap) return undefined;
    const scroller = [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)) || wrap;
    const k = scrollCmd.kind;
    if (k === 'restart') {
      listRef.current?.scrollToRow?.({ index: 0, align: 'start' });
      return undefined;
    }
    const row = wrap.querySelector('.line-row[data-line]');
    const lineH = row ? row.getBoundingClientRect().height : 26;
    const dir = /prev|Up/.test(k) ? -1 : 1;
    cmdScrollRef.current = true;
    clearTimeout(cmdTimer.current); // one timer, or a quick second press is un-flagged by the first one's and trips the kill switch
    cmdTimer.current = setTimeout(() => { cmdScrollRef.current = false; }, 450);
    let delta = lineH; // line → one line
    if (/Word/.test(k)) delta = Math.max(8, lineH * 0.5);
    else if (/Para/.test(k)) {
      const r = getParagraphRange(doc, currentLine);
      const span = dir > 0
        ? Math.max(1, r.endLine + 1 - currentLine)
        : Math.max(1, currentLine - getParagraphRange(doc, Math.max(0, r.startLine - 1)).startLine);
      delta = span * lineH;
    } else if (/page/i.test(k)) {
      if (turnPage(scroller, wrap, dir)) return undefined;
      // Nothing to line up on (the last screen of the book): a screenful minus the overlap, as before.
      delta = Math.max(lineH, scroller.clientHeight - PAGE_OVERLAP * lineH);
      // Mark the line at the edge you're leaving — the last line of this screen going down, the
      // first going up.
      const cr = scroller.getBoundingClientRect();
      let edge = -1, best = dir > 0 ? -Infinity : Infinity;
      for (const el of wrap.querySelectorAll('.line-row[data-line]')) {
        const r = el.getBoundingClientRect();
        if (r.bottom <= cr.top || r.top >= cr.bottom) continue;
        const i = Number(el.getAttribute('data-line'));
        if (dir > 0 ? i > best : i < best) { best = i; edge = i; }
      }
      markPage(edge);
    }
    scroller.scrollBy({ top: dir * delta, behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollCmd?.token, cmdRedo]);

  // onRowsRendered is the reliable line-granular signal; a scroll listener refines it to word-level
  // within the straddling line. Both advance the frontier forward only.
  const tickTm = useRef(0);
  useEffect(() => () => clearTimeout(tickTm.current), []);
  function onRowsRendered({ startIndex, stopIndex }) {
    // Row heights are measured as rows are drawn, so the list's length firms up as it is scrolled:
    // the ticks are redrawn once the rows have stopped changing.
    clearTimeout(tickTm.current);
    tickTm.current = setTimeout(drawTicks, 300);
    // Track the rendered range for the parallel-translation view (only while it's active).
    if (trackVisRef.current) {
      const hi = stopIndex ?? startIndex + 40;
      setVisRange((v) => (v[0] === startIndex && v[1] === hi ? v : [startIndex, hi]));
    }
    if (!scrollRead) return;
    const ln = doc.lines[startIndex];
    if (ln && ln.startWordIndex > idxRef.current) creditRef.current(ln.startWordIndex);
    // A page turn lands before its rows are drawn, and the read line then has nothing under it:
    // look again now that they are here.
    if (cmdScrollRef.current) recreditRef.current?.();
  }
  // Scroll-read point tied to a crosshair: the FIRST placed crosshair whose design still exists
  // supplies the read line's height (its y is a pane fraction). null = the slider fraction rules.
  const crossTieY = settings.scrollReadCrosshair
    ? ((settings.linesCrosshairs || []).find((p) => (gt.crosshairStable || []).some((c) => c.id === p.id))?.y ?? null)
    : null;
  useEffect(() => {
    if (split || !scrollRead) return undefined;
    const wrap = listWrapRef.current;
    if (!wrap) return undefined;
    const scroller = [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)) || wrap;
    const before = settings.blurLinesBefore || 0;
    const after = settings.blurLinesAfter || 0;
    // The "assume-read" line sits at this fraction (0 = top, 1 = bottom) of the READABLE band — the
    // viewport minus any blurred (before/after) or hidden (reveal-mode) rows, since any blur on a line
    // means it isn't yet readable. At 0 this is the classic "read once it leaves the top" behaviour.
    const point = Math.max(0, Math.min(1, settings.scrollReadPoint ?? 0));
    // Tied to a crosshair instead: the read line sits at the first VISIBLE placed crosshair's
    // height (pane fraction, clamped into the readable band) — drag the crosshair, move the point.
    const pane = wrap.closest('.line-pane');
    const win = wrap.ownerDocument.defaultView || window; // a pane in its own window: that window's frames
    anchorRef.current = null;
    // Where the read line is right now, and the rows that are drawn.
    const readLine = () => {
      const rect = wrap.getBoundingClientRect();
      const viewTop = rect.top, viewBottom = rect.bottom;
      const curLine = doc.wordToLine[idxRef.current] ?? 0;
      const revealAt = revealBoundary(doc, idxRef.current, hideMode); // first hidden line, or null
      const rows = wrap.querySelectorAll('.line-row[data-line]');
      // Shrink the band past any on-screen blurred/hidden rows above (raise the top) and below (lower
      // the bottom of the clear zone).
      let rTop = viewTop, rBottom = viewBottom;
      for (const row of rows) {
        const li = Number(row.getAttribute('data-line'));
        const rr = row.getBoundingClientRect();
        if (rr.bottom <= viewTop || rr.top >= viewBottom) continue;
        // Obscured = past the readable window but within the guard band (see LineRowImpl).
        const blurredBefore = before > 0 && li < curLine && (curLine - li) > before && (curLine - li) <= before + OBSCURE_GUARD_LINES;
        const blurredAfter = after > 0 && li > curLine && (li - curLine) > after && (li - curLine) <= after + OBSCURE_GUARD_LINES;
        const hidden = revealAt != null && li >= revealAt;
        if (blurredBefore) rTop = Math.max(rTop, Math.min(viewBottom, rr.bottom));
        if (blurredAfter || hidden) rBottom = Math.min(rBottom, Math.max(viewTop, rr.top));
      }
      if (rBottom < rTop) rBottom = rTop;
      let readY = rTop + point * (rBottom - rTop);
      if (crossTieY != null && pane) {
        const pr = pane.getBoundingClientRect();
        readY = Math.max(rTop, Math.min(rBottom, pr.top + crossTieY * pr.height));
      }
      return { readY, rows };
    };
    const frontierWord = () => {
      const { readY, rows } = readLine();
      // Word at the read line: topmost row whose bottom is past readY, interpolated within it so
      // progress stays word-level even inside one long wrapped paragraph.
      for (const row of rows) {
        const rr = row.getBoundingClientRect();
        if (rr.bottom <= readY + 1) continue;
        const ln = doc.lines[Number(row.getAttribute('data-line'))];
        if (!ln) return null;
        if (ln.startWordIndex < 0) continue; // blank separator on the read point — use the next text line
        // Go by the words themselves where the row has them: the first word whose line is not yet
        // past the read line, then evenly along that one visual line. A wrapped paragraph is then
        // exact to the line, and a page turn leaves the position on the very word at the top edge.
        const ws = row.querySelectorAll('.word[data-wi]');
        if (ws.length) {
          let lo = 0, hi = ws.length - 1; // bottoms only grow along the text, so halve the search
          while (lo < hi) { const mid = (lo + hi) >> 1; if (ws[mid].getBoundingClientRect().bottom > readY + 1) hi = mid; else lo = mid + 1; }
          const ar = ws[lo].getBoundingClientRect();
          anchorRef.current = { sel: `.word[data-wi="${ws[lo].dataset.wi}"]`, line: Number(row.getAttribute('data-line')), dy: lineTopOf(ws[lo]) - readY };
          let last = lo;
          while (last + 1 < ws.length && ws[last + 1].getBoundingClientRect().top < (ar.top + ar.bottom) / 2) last++;
          const along = Math.max(0, Math.min(1, (readY - ar.top) / Math.max(1, ar.height)));
          return Number(ws[lo].dataset.wi) + Math.round(along * (last - lo));
        }
        anchorRef.current = { sel: `.line-row[data-line="${row.getAttribute('data-line')}"]`, line: Number(row.getAttribute('data-line')), dy: rr.top - readY };
        const end = ln.endWordIndex >= 0 ? ln.endWordIndex : ln.startWordIndex;
        const frac = Math.max(0, Math.min(1, (readY - rr.top) / Math.max(1, rr.height)));
        return ln.startWordIndex + Math.round(frac * Math.max(0, end - ln.startWordIndex));
      }
      // Every text row sits ABOVE the read line — the reader scrolled the last line past it into
      // the end runway. The tail counts as read, and the position lands on the final word. Only
      // when the book's last line is one of them: right after a page turn the rows of the new
      // screen are simply not drawn yet, and taking that for the end marked the whole book read.
      let lastBottom = -Infinity, lastLine = -1;
      for (const row of rows) {
        const rr = row.getBoundingClientRect();
        if (rr.bottom > lastBottom) lastBottom = rr.bottom;
        lastLine = Math.max(lastLine, Number(row.getAttribute('data-line')));
      }
      if (lastLine >= 0 && lastLine === doc.lines.length - 1 && lastBottom <= readY + 1) return doc.words.length - 1;
      return null;
    };
    let raf = 0;
    const onScroll = () => {
      if (raf || frozenRef.current) return; // being resized: the text is moving by itself
      raf = win.requestAnimationFrame(() => {
        raf = 0;
        if (!frozenRef.current) creditRef.current(frontierWord());
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    recreditRef.current = onScroll;
    // After a resize: what sat on the read line goes back on it (the place itself, if nothing was scrolled yet).
    scrollRestoreRef.current = (done) => {
      const at = idxRef.current;
      const a = anchorRef.current || { sel: `.word[data-wi="${at}"]`, line: doc.wordToLine[at] ?? 0, dy: 0 };
      const go = () => listRef.current?.scrollToRow?.({ index: a.line, align: 'start' });
      go();
      holdAt(scroller, wrap, () => a.sel, () => readLine().readY + a.dy, done, null, go);
    };
    return () => { scroller.removeEventListener('scroll', onScroll); if (raf) win.cancelAnimationFrame(raf); scrollRestoreRef.current = null; recreditRef.current = null; };
    // holdAt is made anew at every render; the one from the render this effect ran in has the right book.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, scrollRead, doc, settings.blurLinesBefore, settings.blurLinesAfter, settings.scrollReadPoint, crossTieY, hideMode, listRef]);

  // Page ticks on the scrollbar, like the section bar's: one per screenful at this text size, or
  // per 2, 5, 10… screenfuls where a long book would pack them too close to count.
  const ticksRef = useRef(null);
  function drawTicks() {
    const el = ticksRef.current, wrap = listWrapRef.current;
    if (!el || !wrap) return;
    const sc = scrollerOf(wrap);
    const { px, end } = pageTicks(sc.scrollHeight, sc.clientHeight, { thumbMin: THUMB_MIN });
    el.hidden = !px;
    el.style.setProperty('--lp-tick', `${px}px`);
    el.style.setProperty('--lp-end', `${end}px`);
  }
  // Outside scroll-to-read the view can be somewhere other than the place (centring off, a turned
  // page, a look elsewhere by hand). What sits at the top is noted as the text scrolls, so that a
  // resize can put it back: by the time the size changes, the words have already moved.
  useEffect(() => {
    if (split || scrollRead) return undefined;
    const wrap = listWrapRef.current;
    if (!wrap) return undefined;
    const sc = scrollerOf(wrap), win = wrap.ownerDocument.defaultView || window;
    let raf = 0;
    const note = () => {
      if (raf || frozenRef.current) return;
      raf = win.requestAnimationFrame(() => { raf = 0; if (!frozenRef.current && sc.clientHeight) anchorRef.current = topAnchor(wrap, sc); });
    };
    note();
    sc.addEventListener('scroll', note, { passive: true });
    return () => { sc.removeEventListener('scroll', note); if (raf) win.cancelAnimationFrame(raf); anchorRef.current = null; };
  }, [split, scrollRead, doc]);
  // Put the view back after a resize. Scroll-to-read has its own (above). A view that was following
  // the place is centred on it again; any other (a turned page, centring off, a look elsewhere by
  // hand) gets the word that was at the top back at the top.
  const restoreRef = useRef(null);
  restoreRef.current = (done) => {
    const wrap = listWrapRef.current;
    if (split || !wrap || !wrap.getBoundingClientRect().height) { done(); return; }
    if (scrollRead) { if (scrollRestoreRef.current) scrollRestoreRef.current(done); else done(); return; }
    const a = anchorRef.current;
    const paged = pagedRef.current != null && pagedRef.current >= 0;
    if (!paged) pagedRef.current = null; // a turn the resize cut short
    if (a && (paged || !settings.centerOnCurrent || !a.cur)) {
      const sc = scrollerOf(wrap);
      const go = () => listRef.current?.scrollToRow?.({ index: a.line, align: 'start' });
      go();
      holdAt(sc, wrap, () => a.sel, () => sc.getBoundingClientRect().top + sc.clientTop + a.dy, done, null, go);
      return;
    }
    // Following the place, or nothing known of the view (a book opened while the pane was covered):
    // the place goes to the middle, and is held there while the rows around it are measured.
    if (settings.centerOnCurrent || !a) {
      const sc = scrollerOf(wrap);
      const go = () => listRef.current?.scrollToRow?.({ index: currentLine, align: 'center' });
      go();
      holdAt(sc, wrap, () => '.line-row .word.current', () => sc.getBoundingClientRect().top + sc.clientTop + (sc.clientHeight - baseFont * lineSpacing) / 2, done, null, go);
      return;
    }
    done();
  };
  useEffect(() => {
    const wrap = listWrapRef.current;
    const win = wrap?.ownerDocument.defaultView;
    if (!wrap || !win?.ResizeObserver) return undefined;
    // A phone changes the pane's height all the time without re-wrapping a word (the address bar
    // sliding away under a scroll, the controls folding as play starts): parking the text there
    // would fight the finger, so on a touch screen only a change of width counts.
    // ponytail: asked once per mount; a mouse plugged into a tablet later is not noticed.
    const touch = !!win.matchMedia?.('(pointer: coarse)').matches;
    let w = 0, h = 0, tm = 0, gen = 0, gone = !wrap.clientHeight; // gone: the pane has no size (covered or hidden)
    const thaw = () => {
      frozenRef.current = false; speedWin.current = []; wrap.classList.remove('lp-resizing'); drawTicks();
      const q = queuedRef.current; queuedRef.current = null; q?.(); // a page turn asked for meanwhile
    };
    const settle = (dim, wait) => {
      const g = ++gen;
      frozenRef.current = true;
      wordSnapSeq.current++; // a centring still settling would fight the resize
      if (dim) wrap.classList.add('lp-resizing'); // the words are re-wrapping: dimmed until they are back
      win.clearTimeout(tm);
      // Thaw a beat after the view is back: the restore's own last scroll must not count as reading.
      // (Not if the size changed again meanwhile: that change's own restore does it.)
      tm = win.setTimeout(() => restoreRef.current(() => { if (g === gen) tm = win.setTimeout(thaw, 80); }), wait);
    };
    // keep: what was at the top (or on the read line) goes back there; otherwise the place itself does.
    settleRef.current = (keep) => { if (!keep) anchorRef.current = null; settle(false, 0); };
    const ro = new win.ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const wide = Math.abs(width - w) >= 1, tall = Math.abs(height - h) >= 1;
      // Not the first report, and not the pane being hidden or shown again.
      const known = w && h && width && height;
      const changed = known && (wide || (tall && !touch));
      // Shown again after being covered (a settings tab docked over the reader, then closed): the
      // list comes back at some other offset, all the more if the window was resized or the text
      // size changed meanwhile. What was there is put back, at once and without dimming.
      const back = gone && width && height;
      gone = !(width && height);
      // Compared with the size last acted on, not the last one reported: a slow drag on a 125% or
      // 150% display moves by less than a pixel a step, and those steps have to add up.
      if (!known || changed) { w = width; h = height; }
      if (back) { settle(false, 0); return; }
      if (!changed) { if (!frozenRef.current) drawTicks(); return; }
      settle(wide, 250);
    });
    ro.observe(wrap);
    // Scrolling by hand leaves a turned page: the next move of the place centres again.
    const byHand = (e) => { if ((e.type !== 'pointerdown' || e.target === scrollerOf(wrap)) && pagedRef.current !== -1) pagedRef.current = null; };
    for (const ev of ['wheel', 'touchmove', 'pointerdown']) wrap.addEventListener(ev, byHand, { passive: true });
    return () => { ro.disconnect(); win.clearTimeout(tm); queuedRef.current = null; settleRef.current = null; thaw(); for (const ev of ['wheel', 'touchmove', 'pointerdown']) wrap.removeEventListener(ev, byHand); };
  }, [split]);
  // Scroll-to-read starting (the mode switched on, a book opened or the pane shown while it is on):
  // go to the place once. The jump alone lands by guesswork, because the rows above a place far into
  // a book have not been measured yet (hide the pane and show it again, and the view came back
  // thousands of words from the place). So the place word is then held on the read line while they
  // are, as after a resize, and nothing is counted as read until it is there.
  useEffect(() => {
    if (split || !scrollRead || resumedRef.current) return;
    const api = listRef.current;
    if (!api?.scrollToRow) return;
    api.scrollToRow({ index: currentLine, align: 'start' });
    resumedRef.current = true;
    settleRef.current?.();
  }, [split, scrollRead, currentLine, listRef, doc]);
  // The text size, the line spacing or the font changing re-wraps every row, and the first two
  // also throw away every measured row height: the same scroll offset is suddenly somewhere else
  // in the book. The view jumped (further, the deeper into the book), scroll-to-read took the jump
  // for reading or switched itself off, and the next Page Down turned from the wrong screen. Same
  // cure as a resize: what was there is put back before anything counts again.
  const laidRef = useRef(null);
  useEffect(() => {
    const was = laidRef.current;
    laidRef.current = { doc, sig: `${layKey}:${settings.fontFamily || ''}` };
    if (was && was.doc === doc && was.sig !== laidRef.current.sig) settleRef.current?.(true);
  }, [doc, layKey, settings.fontFamily]);

  // Peek: scroll the (list-view) viewport to a previewed line without moving the reading position,
  // and scroll back to the current line when the peek clears. (Split view handles peek in its bottom
  // zone — see SplitView.)
  useEffect(() => {
    if (split) return;
    const api = listRef.current;
    if (!api?.scrollToRow) return;
    api.scrollToRow({ index: peek.line >= 0 ? peek.line : currentLine, align: 'center' });
    // eslint-disable-next-line
  }, [peek?.token]);

  const totalLines = doc.lines.length;
  const sepEvery = settings.showPercentSeparators ? Math.max(1, Math.floor(totalLines / 100)) : 0;

  const ctx = useMemo(
    () => ({
      currentLine,
      currentWordIndex: idx,
      ghostWordIndex: ghostIdx,
      ghostLine: ghostIdx == null ? -1 : getLineIndex(doc, ghostIdx),
      wall,
      sessionLines: tab.sessionLinesRead,
      sessionNavLines: tab.sessionNavLinesRead,
      readLines: tab.readLinesAllTime,
      paraStart: paraRange.startLine,
      paraEnd: paraRange.endLine,
      hideBeyond,
      pressingStart,
      longPressMs,
      translations,
      pageMark,
    }),
    [currentLine, idx, ghostIdx, doc, wall, tab.sessionLinesRead, tab.sessionNavLinesRead, tab.readLinesAllTime, paraRange, hideBeyond, pressingStart, longPressMs, translations, pageMark]
  );

  // "Just entered the page" flash: an IntersectionObserver on the scroller catches each line the
  // first time it scrolls into view and tags it with the effect class for a few seconds. react-
  // window recycles row instances, so this runs off the DOM (not a mount hook) — the real
  // "entered the viewport" signal. The seen-set is per-document so scrolling back doesn't re-flash.
  const entryEffect = settings.linesEntryEffect || '';
  const entrySecs = Math.max(1, Math.min(10, settings.linesEntrySecs || 3));
  const entrySeenRef = useRef({ cs: null, set: new Set() });
  if (entrySeenRef.current.cs !== doc.contentChecksum) entrySeenRef.current = { cs: doc.contentChecksum, set: new Set() };
  useEffect(() => {
    if (split || !entryEffect) return undefined;
    const wrap = listWrapRef.current;
    if (!wrap || typeof IntersectionObserver === 'undefined') return undefined;
    const scroller = [...wrap.querySelectorAll('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY)) || wrap;
    const seen = entrySeenRef.current.set;
    const cls = ['lp-fresh', `lp-fresh-${entryEffect}`];
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const el = e.target;
        if (!e.isIntersecting) continue;
        io.unobserve(el);
        const li = Number(el.getAttribute('data-line'));
        if (!(li >= 0) || seen.has(li)) continue;
        seen.add(li);
        el.style.setProperty('--entry-secs', `${entrySecs}s`);
        el.classList.add(...cls);
        // Strip the classes after the one-shot animation so a recycled row node isn't left styled.
        setTimeout(() => el.classList.remove(...cls), entrySecs * 1000 + 250);
      }
    }, { root: scroller, threshold: 0.01 });
    const observeAll = () => wrap.querySelectorAll('.line-row[data-line]').forEach((el) => io.observe(el));
    observeAll();
    const mo = new MutationObserver(observeAll); // re-observe as react-window mounts new rows
    mo.observe(wrap, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, [split, entryEffect, entrySecs, doc.contentChecksum]);

  // rowProps must not contain ariaAttributes/index/style (those are auto-passed by List).
  const rowProps = useMemo(
    () => ({ doc, dsettings, ctx, onJumpWord, propNameKeys, sepEvery, rowHeightCtl, headingMap, headingPack, headingMetaMap }),
    [doc, dsettings, ctx, onJumpWord, propNameKeys, sepEvery, rowHeightCtl, headingMap, headingPack, headingMetaMap]
  );

  // Long-press to navigate: a single click no longer jumps — you must hold a line for
  // lineLongPressMs (default 450). Pointer drift or release cancels the press. Set 0 for the
  // old instant-click behaviour. The "pressing" highlight is React state (not a manual class) so
  // a background re-render mid-hold can't wipe the progress indicator.
  function cancelPress() {
    const p = pressRef.current;
    if (p.timer) clearTimeout(p.timer);
    pressRef.current = {};
    setPressingStart((s) => (s === -1 ? s : -1));
  }
  function onPressDown(e) {
    if (e.button != null && e.button !== 0) return; // left button / touch only
    const row = e.target.closest?.('.line-row');
    if (!row) return;
    const start = Number(row.getAttribute('data-start'));
    if (!(start >= 0)) return;
    if (pressRef.current.timer) clearTimeout(pressRef.current.timer);
    pressRef.current = { x: e.clientX, y: e.clientY, start };
    if (longPressMs > 0) {
      setPressingStart(start);
      pressRef.current.timer = setTimeout(() => { onJumpWord(start); cancelPress(); }, longPressMs);
    }
  }
  function onPressMove(e) {
    const p = pressRef.current;
    if (p.timer == null && p.start == null) return;
    if (Math.abs(e.clientX - p.x) > 10 || Math.abs(e.clientY - p.y) > 10) cancelPress();
  }
  function onPressUp(e) {
    const p = pressRef.current;
    if (longPressMs <= 0 && p.start != null && e.target.closest?.('.line-row')?.getAttribute('data-start') === String(p.start)) {
      onJumpWord(p.start);
    }
    cancelPress();
  }
  const pressHandlers = {
    onPointerDown: onPressDown,
    onPointerMove: onPressMove,
    onPointerUp: onPressUp,
    onPointerLeave: cancelPress,
    onPointerCancel: cancelPress,
  };
  useEffect(() => () => { if (pressRef.current.timer) clearTimeout(pressRef.current.timer); }, []);

  // Report the top/bottom currently-visible line so the parent's PgUp/PgDn can move the reading
  // position by a screenful. Blurred (within the focus-blur window) and unrevealed (beyond the
  // progressive-reveal boundary) lines don't count as visible. Returns null in the split view (no
  // scroll) or when nothing qualifies, so the parent can fall back to paragraph paging.
  // Top/bottom line currently on screen, by the same rules paging uses (a row needs ~half of itself
  // inside the viewport, and blurred / unrevealed rows don't count). Split out so the section
  // heading can size a "page" from it without duplicating the scan — or moving the reading position.
  function visibleLineRange() {
    const wrap = listWrapRef.current;
    if (!wrap) return null;
    const rows = wrap.querySelectorAll('.line-row[data-line]');
    if (!rows.length) return null;
    const cr = wrap.getBoundingClientRect();
    const before = settings.blurLinesBefore || 0;
    const after = settings.blurLinesAfter || 0;
    let top = Infinity;
    let bottom = -Infinity;
    rows.forEach((el) => {
      const i = Number(el.getAttribute('data-line'));
      const r = el.getBoundingClientRect();
      const shown = Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top);
      if (shown < Math.max(4, r.height * 0.5)) return; // need ~half the row inside the viewport
      const blurred =
        (before > 0 && i < currentLine && currentLine - i <= before) ||
        (after > 0 && i > currentLine && i - currentLine <= after);
      const ln = doc.lines[i];
      const unrevealed = hideBeyond !== Infinity && ln && ln.startWordIndex > hideBeyond;
      if (blurred || unrevealed) return;
      if (i < top) top = i;
      if (i > bottom) bottom = i;
    });
    return top === Infinity ? null : { top, bottom };
  }

  function pageTargetLine(dir) {
    const range = visibleLineRange();
    if (!range) return null;
    const { top, bottom } = range;
    // Leave PAGE_OVERLAP lines of the old screen on the new one — landing exactly on the edge line
    // reads as overshooting, because the line you were mid-way through is gone.
    const edge = dir > 0 ? bottom : top;
    markPage(edge); // remember where the last screen ended, and show it for a few seconds
    const target = dir > 0
      ? Math.max(currentLine + 1, bottom - PAGE_OVERLAP)
      : Math.min(currentLine - 1, top + PAGE_OVERLAP);
    return Math.max(0, Math.min(doc.lines.length - 1, target));
  }
  // How many words a screenful holds right now — the unit the section bar segments by. Zero when
  // nothing is measurable (pane hidden, split view), which callers read as "don't segment".
  function visibleWordCount() {
    const range = visibleLineRange();
    if (!range) return 0;
    return wordSpanOfLines(doc.lines, range.top, range.bottom);
  }
  useEffect(() => {
    if (visibleRef) visibleRef.current = { page: pageTargetLine, words: visibleWordCount, turn };
  });

  // Faint background gridlines (Tab Settings → Lines pane). Horizontal spacing follows the line
  // height so rules sit between lines; vertical is a fixed character-ish rhythm. Both scroll with
  // the content (background-attachment default = local element flow inside the scroller).
  const gridStyle = useMemo(() => {
    const c = 'var(--lines-grid, rgba(128,128,128,0.16))';
    const layers = [];
    if (settings.linesGridH) layers.push(`repeating-linear-gradient(to bottom, transparent 0, transparent calc(${lineSpacing}em - 1px), ${c} calc(${lineSpacing}em - 1px), ${c} ${lineSpacing}em)`);
    if (settings.linesGridV) layers.push(`repeating-linear-gradient(to right, transparent 0, transparent calc(2.5em - 1px), ${c} calc(2.5em - 1px), ${c} 2.5em)`);
    return layers.length ? { backgroundImage: layers.join(', ') } : {};
  }, [settings.linesGridH, settings.linesGridV, lineSpacing]);

  const paneStyle = {};
  if (settings.fontFamily) paneStyle.fontFamily = settings.fontFamily;
  if (settings.currentWordColor) paneStyle['--cw-color'] = settings.currentWordColor;
  if (settings.ghostWordColor) paneStyle['--ghost-color'] = settings.ghostWordColor;
  if (settings.orpColor) paneStyle['--lines-orp'] = settings.orpColor;
  // ORP letter tuning: how much bigger the 'Larger' style draws it, and an optional font of its
  // own. CSS-var-driven so the .orp-* rules stay static (fallbacks preserve pre-setting tabs).
  if (settings.orpLargerPct != null) paneStyle['--orp-larger'] = `${(100 + settings.orpLargerPct) / 100}em`;
  if (settings.orpFont) paneStyle['--orp-font'] = settings.orpFont;
  // Highlight algorithm styling: the pane-level hl-s-* class decides HOW hl-mark words look.
  const hlOn = settings.highlightAlgo && settings.highlightAlgo !== 'off';
  if (hlOn && settings.highlightColor) paneStyle['--lines-hl'] = settings.highlightColor;
  return (
    <div
      className={`line-pane${settings.focusAid && settings.focusAid !== 'off' ? ` aid-${settings.focusAid}` : ''}${settings.beeline ? ' beeline' : ''}${headingPack ? ` hsp-${headingPack}` : ''}${settings.currentLineHighlight === false ? ' no-curline' : ''}${hlOn ? ` hl-s-${settings.highlightStyle || 'bold'}` : ''}`}
      ref={paneVisRef}
      style={Object.keys(paneStyle).length ? paneStyle : undefined}
    >
      <div className="line-pane-toolbar">
        <span>{t('Lines')}</span>
      </div>
      {split ? (
        <SplitView
          doc={doc}
          dsettings={dsettings}
          ctx={ctx}
          onJumpWord={onJumpWord}
          propNameKeys={propNameKeys}
          baseFont={baseFont}
          lineSpacing={lineSpacing}
          onContextMenu={onContextMenu}
          pressHandlers={pressHandlers}
          windowSize={compact ? 30 : SPLIT_WINDOW}
          peekLine={peek.line}
          headingMap={headingMap}
          headingPack={headingPack}
          headingMetaMap={headingMetaMap}
        />
      ) : (
        <div dir="auto" className={`line-pane-list${settings.linesGridH || settings.linesGridV ? ' has-grid' : ''}`} ref={listWrapRef} data-tie={crossTieY != null ? crossTieY.toFixed(3) : undefined} style={{ fontSize: `${baseFont}px`, lineHeight: lineSpacing, ...gridStyle }} onContextMenu={onContextMenu} {...pressHandlers}>
          <List
            listRef={listRef}
            rowCount={totalLines + (scrollRead ? 1 : 0)}
            rowHeight={rowHeightCtl}
            rowComponent={Row}
            rowProps={rowProps}
            overscanCount={8}
            onRowsRendered={onRowsRendered}
            style={{ height: '100%', width: '100%' }}
          />
          <div className="lp-ticks" ref={ticksRef} aria-hidden="true" hidden />
        </div>
      )}
      {/* Placed reading crosshairs (Extras → Crosshairs): per-tab overlay markers, draggable in place. */}
      <CrosshairOverlay
        placements={settings.linesCrosshairs}
        stable={gt.crosshairStable}
        work={gt.workCursor !== false ? workTheme?.crosshair : null}
        settings={settings}
        onChange={(pl) => patchSettings(tab.id, { linesCrosshairs: pl })}
      />
      <WordMenu menu={menu} onClose={() => setMenu(null)} onJumpWord={onJumpWord} onAddNote={onAddNote} onHighlight={addHighlight}
        onDefine={(m) => setDefine({ word: m.word, x: m.x, y: m.y, context: Number.isFinite(m.wi) ? contextAt(doc, m.wi) : '' })} />
      {define && <DefinePopup at={define} onClose={() => setDefine(null)} />}
    </div>
  );
}
