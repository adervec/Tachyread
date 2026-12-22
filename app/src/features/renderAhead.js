// "Audio ready ahead" (App Settings → Reading helpers): while a book is open, make the audio for the
// rest of this section and the whole next one with the chosen Kokoro voice, so read-aloud never
// waits. The clips are tagged like pocket-listening clips, so they are dropped once heard.
import { audiobookChunks } from '../document/readerDocument.js';
import { getAudiobookManifest, entryClips } from '../state/storage.js';
import { renderWindow } from './listenCloud.js';
import { listenStatus } from './listenAgent.js';
import { isKokoro } from './localTts.js';
import { aheadChunks } from './readingAids.js';

let busy = false, stop = false;
export const stopRenderAhead = () => { stop = true; };

// → clips made (0 when there was nothing to do, another render is running, or no Kokoro voice).
export async function renderAhead({ doc, entries, wordIndex, voice }) {
  const cs = doc?.contentChecksum;
  if (busy || !cs || !isKokoro(voice) || listenStatus().busy) return 0;
  busy = true; stop = false;
  try {
    const manifest = await getAudiobookManifest(cs);
    const clips = {};
    for (const [line, entry] of Object.entries(manifest.lines || {})) {
      const c = entryClips(entry)[0];
      if (c) clips[line] = { ms: c.durationMs || 0, bytes: c.sizeBytes || 0, id: c.id, tag: c.tag || null };
    }
    const chunks = aheadChunks(audiobookChunks(doc), entries, wordIndex, doc.words.length);
    return await renderWindow([{ cs, title: doc.fileName, fileName: doc.fileName, wordIndex, chunks, clips }], { voice, hours: 99, shouldStop: () => stop });
  } finally { busy = false; }
}
