// Self-check: a closed book's document is emptied without cutting lists that others still hold.
// Run: node src/document/releaseDoc.test.mjs
import assert from 'node:assert/strict';
import { readerDocFromText, releaseDoc, getLineIndex, audiobookChunks } from './readerDocument.js';

const doc = readerDocFromText('One two three.\n\nFour five six seven.\nEight nine.', 'made-up.txt');
doc.contentChecksum = 'abc123';
doc.source = { kind: 'pdf', pdfData: new Uint8Array(8) };
doc.wordToSegment = [0, 0, 0];
const toc = doc.tocEntries = [{ title: 'One', line: 0 }];
const { words, lines } = doc;
const copy = { ...doc }; // what the Audiobook centre keeps for a book it is working on

releaseDoc(doc);
assert.equal(doc.words.length, 0, 'the text is gone from the document');
assert.equal(doc.lines.length, 0);
assert.equal(doc.fullText, '');
assert.equal(doc.source, undefined, 'and so are the page bytes');
assert.equal(doc.wordToSegment, undefined);
assert.equal(words.length, 9, 'a list someone else still holds is not cut');
assert.equal(lines.length, 4);
assert.equal(toc.length, 1, 'nor the contents list, which the tab settings can share');
assert.equal(copy.words.length, 9, 'a copy taken before the close keeps the whole book');
assert.equal(audiobookChunks(copy).length > 0, true);
assert.equal(doc.contentChecksum, 'abc123', 'the checksum stays: late audio saves file under it');
assert.equal(doc.fileName, 'made-up.txt');
assert.equal(getLineIndex(doc, 5), 0, 'a late reader of the emptied document gets the start, not an error');
assert.deepEqual(audiobookChunks(doc), []);
releaseDoc(doc); releaseDoc(null); // twice, or on nothing: no harm
console.log('releaseDoc: ok');
