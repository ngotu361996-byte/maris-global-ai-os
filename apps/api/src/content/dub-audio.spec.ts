import { faster, layDub, samplesOf, trimSilence, wavFile } from './dub-audio';

const RATE = 24000;
/** A tone of `sec` seconds, with `padSec` of silence before and after. */
function tone(sec: number, padSec = 0, hz = 220): Int16Array {
  const pad = Math.round(padSec * RATE);
  const n = Math.round(sec * RATE);
  const out = new Int16Array(n + pad * 2);
  for (let i = 0; i < n; i++)
    out[pad + i] = Math.round(8000 * Math.sin((2 * Math.PI * hz * i) / RATE));
  return out;
}
const loudFrom = (pcm: Int16Array, from = 0) => {
  for (let i = Math.round(from * RATE); i < pcm.length; i++)
    if (Math.abs(pcm[i]!) > 1000) return i / RATE;
  return -1;
};

describe('dub audio', () => {
  it('reads raw samples and writes a WAV file', () => {
    const buf = Buffer.from([0x01, 0x00, 0xff, 0xff, 0x00, 0x80, 0x7f]);
    expect(Array.from(samplesOf(buf))).toEqual([1, -1, -32768]);
    const wav = wavFile(new Int16Array([1, -1]), RATE);
    expect(wav.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(wav.subarray(8, 16).toString('latin1')).toBe('WAVEfmt ');
    expect(wav.readUInt32LE(24)).toBe(RATE);
    expect(wav.readUInt32LE(40)).toBe(4);
    expect(wav.length).toBe(48);
  });

  it('drops silence around speech', () => {
    const cut = trimSilence(tone(1, 0.5), RATE);
    expect(cut.length / RATE).toBeGreaterThan(0.99);
    expect(cut.length / RATE).toBeLessThan(1.05);
    expect(trimSilence(new Int16Array(1000), RATE).length).toBe(0);
  });

  it('says the same sound faster without making it louder or higher', () => {
    const src = tone(2);
    const out = faster(src, RATE, 1.5);
    expect(out.length / RATE).toBeGreaterThan(1.25);
    expect(out.length / RATE).toBeLessThan(1.42);
    let peak = 0;
    let crossings = 0;
    for (let i = 1; i < out.length; i++) {
      peak = Math.max(peak, Math.abs(out[i]!));
      if (out[i - 1]! < 0 && out[i]! >= 0) crossings++;
    }
    expect(peak).toBeLessThanOrEqual(8200);
    // Still about 220 waves a second: the pitch is kept.
    expect(crossings / (out.length / RATE)).toBeGreaterThan(205);
    expect(crossings / (out.length / RATE)).toBeLessThan(235);
    expect(faster(src, RATE, 1)).toBe(src);
  });

  it('lays each line at its cue, hurries a long one and makes the next wait', () => {
    const track = layDub(
      [
        { start: 1, next: 3, pcm: tone(1, 0.3) }, // fits
        { start: 3, next: 4, pcm: tone(1.3) }, // 1.3 s in 0.94 s: said 1.38 times faster
        { start: 4, next: 5, pcm: tone(3) }, // too long even at 1.5 times: runs over
        { start: 5, next: null, pcm: tone(0.5) }, // waits for the line before
        { start: 9, next: null, pcm: new Int16Array(2400) }, // silence only: nothing is laid
      ],
      RATE,
      1.5,
    );
    expect(track.hurried).toBe(2);
    expect(track.late).toBe(1);
    expect(loudFrom(track.pcm)).toBeCloseTo(1, 1);
    // Silence between the first line (ends at 2) and the second (starts at 3).
    expect(loudFrom(track.pcm, 2.1)).toBeCloseTo(3, 1);
    // The second line ends before the third starts at 4.
    let quiet = true;
    for (let i = Math.round(3.97 * RATE); i < Math.round(3.995 * RATE); i++)
      if (Math.abs(track.pcm[i]!) > 1000) quiet = false;
    expect(quiet).toBe(true);
    // The third line takes about 2 seconds, the last starts after it: about 6.1 to 6.6.
    expect(track.durationSec).toBeGreaterThan(6.3);
    expect(track.durationSec).toBeLessThan(6.9);
  });
});
