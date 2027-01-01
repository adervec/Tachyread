// Integrated read-aloud: speaks the document forward from the current reading position and
// advances that position in sync with the spoken words (via SpeechSynthesis `boundary`
// events). The idea is to have it "read at you" hands-free while you're not looking, yet let
// you manually jump lines/words at any time — speech re-syncs to wherever you move — and
// because every advance flows through the normal position update, it counts toward reading
// stats at the real spoken pace.
//
// Text is spoken one sentence-sized chunk at a time so prosody is natural and utterances stay
// short (avoiding the long-utterance cutoff bug in some engines).

import { resolveVoice, preferredLanguage } from './tts.js';

const MAX_CHUNK_WORDS = 40;
// A voice that fails is not a voice that spoke. One sentence it cannot say is skipped; after this
// many in a row (an online voice with no connection, a voice that is gone) the driver stops where
// it is and reports onFail. It never reports an end that way, so nothing is recorded as finished.
// The one exception is the book's last sentence failing once after the voice has been speaking:
// that is skipped like any other single sentence, or a book with a bad ending could never be finished.
export const MAX_FAILS = 3;

function chunkEnd(words, start) {
  const limit = Math.min(words.length, start + MAX_CHUNK_WORDS);
  for (let i = start; i < limit; i++) {
    const last = words[i][words[i].length - 1];
    if (last === '.' || last === '!' || last === '?') return i + 1;
  }
  return limit;
}

export function createReadAloud({ getWords, getIndex, setIndex, getVoiceName, getRate, onEnd, onFail }) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  let active = false;
  let fails = 0, failWhy = ''; // sentences in a row the voice could not say, and the last reason
  let spoke = false; // the voice has said something since start()
  let gen = 0; // bumped on stop/resync so stale utterance callbacks are ignored
  let keepAlive = null; // periodic resume() — Chrome pauses speech when backgrounded/locked

  // start is the word index to speak from. It is threaded explicitly through the onend/onerror
  // chain — NOT re-read from getIndex() — because getIndex() reads React state, which lags the
  // setIndex() we just dispatched; re-reading it would restart the same chunk and speak it twice.
  function speakChunk(start) {
    if (!active || !synth) return;
    const words = getWords();
    if (!words.length || start >= words.length - 1) {
      stop();
      if (fails > 1 || (fails && !spoke)) onFail?.(failWhy); else onEnd?.(); // reached by skipping failed sentences: not an end
      return;
    }
    const end = chunkEnd(words, start);

    // Build the utterance text and remember each word's character offset for boundary mapping.
    let text = '';
    const offsets = [];
    for (let i = start; i < end; i++) {
      offsets.push(text.length);
      text += words[i] + (i < end - 1 ? ' ' : '');
    }

    const u = new SpeechSynthesisUtterance(text);
    // Use the chosen voice, or fall back to a good default (Google UK English where available).
    const v = resolveVoice(getVoiceName?.());
    if (v) u.voice = v;
    u.lang = v?.lang || preferredLanguage(); // hint engines even when no voice matched
    u.rate = getRate?.() || 1;

    const myGen = ++gen;
    u.onboundary = (e) => {
      if (myGen !== gen || !active) return;
      if (e.name && e.name !== 'word') return;
      fails = 0; spoke = true;
      let wi = start;
      for (let k = 0; k < offsets.length; k++) {
        if (e.charIndex >= offsets[k]) wi = start + k;
        else break;
      }
      setIndex(wi);
    };
    u.onend = () => {
      if (myGen !== gen || !active) return;
      fails = 0; spoke = true; // some voices report no word positions: a normal end is proof enough
      const next = Math.min(words.length - 1, end); // first word of the next chunk
      setIndex(next);
      speakChunk(next);
    };
    u.onerror = (ev) => {
      if (myGen !== gen || !active) return;
      if (ev?.error === 'interrupted' || ev?.error === 'canceled') return;
      failWhy = ev?.error || '';
      if (++fails >= MAX_FAILS) { stop(); onFail?.(failWhy); return; }
      // Try the next sentence, but leave the place alone: it moves when something is spoken.
      speakChunk(Math.min(words.length - 1, end));
    };

    try {
      synth.cancel();
    } catch {
      /* noop */
    }
    synth.speak(u);
  }

  function start() {
    if (!synth || active) return;
    active = true;
    fails = 0; spoke = false;
    // resume() is a no-op while actively speaking, but revives speech the OS/Chrome paused when the
    // page was backgrounded — paired with the silent-audio keep-alive that stops the page freezing.
    clearInterval(keepAlive);
    keepAlive = setInterval(() => { try { if (active && synth.paused) synth.resume(); } catch { /* ignore */ } }, 5000);
    speakChunk(getIndex()); // fresh read: start() runs post-render, so getIndex() is current here
  }
  function stop() {
    active = false;
    gen++;
    clearInterval(keepAlive);
    keepAlive = null;
    try {
      synth?.cancel();
    } catch {
      /* noop */
    }
  }
  // Called when the reader jumps manually while reading aloud — restart from the new spot.
  function resync() {
    if (!active) return;
    gen++;
    fails = 0; // failures before the jump say nothing about the new place
    try {
      synth?.cancel();
    } catch {
      /* noop */
    }
    speakChunk(getIndex()); // resync fires after a manual jump committed — getIndex() is the new spot
  }

  return { start, stop, resync, isActive: () => active };
}
