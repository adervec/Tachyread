// Reading-aloud sessions for SpeechImprover: one small log per session, sent through the reader's
// cloud in shared-speech.json (sharedSpeech.js), so the reading done here counts as speech practice there, with the voice and presenting scores to analyse in depth.
// Protocol `tachyread-speaking` v1; the field meanings travel inside the file.
import { SPEECH_LOG_FIELDS } from './speechLog.js';

export const SPEAKING_PROTOCOL = 'tachyread-speaking';

// Pure: the file's content for a finished speech-log record.
export function speakingLog(rec, now = new Date(rec.end || rec.at || Date.now())) {
  return {
    app: 'tachyread', protocol: SPEAKING_PROTOCOL, version: 1,
    createdAt: now.toISOString(), docName: rec.name || '',
    fields: SPEECH_LOG_FIELDS,
    session: rec,
  };
}
export const speakingLogName = (rec) => `tachyread-speaking-${new Date(rec.at).toISOString().replace(/[:.]/g, '-')}.json`;
