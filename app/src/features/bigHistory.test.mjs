// Stays fast with years of data (house standard 38): five years of MADE-UP history (1,500 books,
// 9,000 typing runs) goes through what the start screen, Trackyread and Typing Progress compute on
// open, and each step must stay well under a blink.
import assert from 'node:assert/strict';
import { filterBooks, sortBooks, libraryStats } from './journeyLibrary.js';
import { cumulativeFinishes, finishHeatmap, paceByYear, genreTrend, recommenderBreakdown, seriesProgress } from './journeyAnalytics.js';
import { typingWeekly, typingOverall } from './typingStats.js';
import { mergeTypingDocs } from './sync/mergeDocs.js';

let seed = 42; // a fixed sequence, so a slow run is the code and not the dice
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const DAY = 86400000, END = Date.UTC(2026, 11, 1), START = END - 5 * 365 * DAY;
const day = (ms) => new Date(ms).toISOString().slice(0, 10); // made-up UTC stamps, not a reader's day
const genres = ['Novel', 'History', 'Science', 'Philosophy', 'Fantasy', 'Essays', 'Poetry', 'Biography'];

const books = Array.from({ length: 1500 }, (_, i) => {
  const fin = START + rnd() * (END - START);
  return {
    id: 'b' + i, title: `Made-up book ${i}`, author: `Author ${i % 240}`, genre: genres[i % genres.length], fnf: i % 2 ? 'NF' : 'F', type: 'long',
    pages: 120 + Math.floor(rnd() * 600), words: 30000 + Math.floor(rnd() * 150000), difficultyLevel: 1 + (i % 5), recScore: Math.floor(rnd() * 100),
    series: i % 9 === 0 ? `Series ${i % 40}` : '', recBy: `Friend ${i % 12}`, pubDate: String(1850 + (i % 170)),
    ...(i % 4 ? { completion: true, finishTime: day(fin), startTime: day(fin - 20 * DAY) } : {}),
  };
});
const runs = Array.from({ length: 9000 }, (_, i) => ({
  ts: START + Math.floor((i / 9000) * (END - START)), netWpm: 50 + rnd() * 40, grossWpm: 60 + rnd() * 40, accuracy: 90 + rnd() * 10,
  chars: 900, errors: Math.floor(rnd() * 20), words: 180, durationMs: 180000, docName: `Made-up book ${i % 60}`, mode: 'doc',
}));

const LIMIT = 250; // ms per step; these take single digits on a laptop
const timed = (name, fn) => {
  const t0 = performance.now();
  const out = fn();
  const ms = performance.now() - t0;
  assert.ok(ms < LIMIT, `${name} took ${ms.toFixed(0)} ms with five years of data (limit ${LIMIT})`);
  return out;
};

const stats = timed('libraryStats', () => libraryStats(books));
assert.equal(stats.total, 1500);
assert.ok(timed('search + sort', () => sortBooks(filterBooks(books, { search: 'book 12' }), 'rec')).length > 0);
timed('cumulativeFinishes', () => cumulativeFinishes(books));
timed('finishHeatmap', () => finishHeatmap(books));
assert.ok(timed('paceByYear', () => paceByYear(books)).length >= 5, 'the chart sums by year, not by book');
timed('genreTrend', () => genreTrend(books));
timed('recommenderBreakdown', () => recommenderBreakdown(books));
timed('seriesProgress', () => seriesProgress(books));
assert.ok(timed('typingWeekly', () => typingWeekly(runs)).length <= 12, 'the typing chart sums by week');
timed('typingOverall', () => typingOverall(runs));
assert.equal(timed('mergeTypingDocs', () => mergeTypingDocs({ runs }, { runs: runs.slice(4000) })).runs.length, 9000);
console.log('bigHistory ok');
