// The recording checker: names, and lengths read from file headers (no ffmpeg needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idFromName, durationSeconds } from '../eval/check-audio.js';

test('scenario IDs are recognised from loose file names', () => {
  assert.equal(idFromName('A01.ogg'), 'A01');
  assert.equal(idFromName('a1.m4a'), 'A01');
  assert.equal(idFromName('C13 - Neha.opus'), 'C13');
  assert.equal(idFromName('c_24.wav'), 'C24');
  assert.equal(idFromName('PTT-20261128-WA0003.opus'), null);
  assert.equal(idFromName('A123.ogg'), null);
});

test('Ogg/Opus length comes from the last granule position minus pre-skip', () => {
  const page = (granule, body) => {
    const h = Buffer.alloc(27); h.write('OggS', 0, 'ascii'); h.writeBigUInt64LE(BigInt(granule), 6);
    return Buffer.concat([h, body]);
  };
  const head = Buffer.alloc(19); head.write('OpusHead', 0, 'ascii'); head.writeUInt16LE(312, 10);
  const file = Buffer.concat([page(0, head), page(0, Buffer.from('OpusTags')), page(312 + 48000 * 12.5, Buffer.alloc(10))]);
  assert.equal(durationSeconds(file, 'ogg'), 12.5);
});

test('WAV and M4A (big-endian mvhd) lengths', () => {
  const rate = 16000 * 2;
  const wav = Buffer.alloc(44 + rate * 3); wav.write('RIFF', 0); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt32LE(rate, 28); wav.write('data', 36); wav.writeUInt32LE(rate * 3, 40);
  assert.equal(durationSeconds(wav, 'wav'), 3);
  const mvhd = Buffer.alloc(40); mvhd.write('mvhd', 0); mvhd.writeUInt32BE(44100, 16); mvhd.writeUInt32BE(44100 * 7, 20);
  assert.equal(durationSeconds(Buffer.concat([Buffer.alloc(8), mvhd]), 'm4a'), 7);
});
