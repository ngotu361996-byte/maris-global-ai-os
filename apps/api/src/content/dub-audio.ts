/**
 * Sound for a dubbed voice track (Sprint 56): the lines of a subtitle, each read aloud on its own,
 * are laid on one track at the times of their cues. Everything is raw PCM (16-bit, mono), so no
 * media tool is needed on the API server.
 */

/** Raw little-endian 16-bit samples as numbers. A trailing odd byte is dropped. */
export function samplesOf(buf: Buffer): Int16Array {
  const n = buf.length >> 1;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(i * 2);
  return out;
}

/** Drops the silence before and after speech, keeping a short pad so words are not clipped. */
export function trimSilence(pcm: Int16Array, rate: number, threshold = 256): Int16Array {
  let a = 0;
  let b = pcm.length;
  while (a < b && Math.abs(pcm[a]!) < threshold) a++;
  while (b > a && Math.abs(pcm[b - 1]!) < threshold) b--;
  if (a === b) return new Int16Array(0);
  const pad = Math.round(rate * 0.015);
  return pcm.subarray(Math.max(0, a - pad), Math.min(pcm.length, b + pad));
}

/**
 * The same speech said faster (speed > 1) at the same pitch: overlapping pieces of the sound are
 * laid closer together, each joined where it matches the sound before it best.
 */
export function faster(pcm: Int16Array, rate: number, speed: number): Int16Array {
  const frame = Math.round(rate * 0.04);
  const overlap = Math.round(rate * 0.01);
  const search = Math.round(rate * 0.005);
  if (speed <= 1.01 || pcm.length < frame * 3) return pcm;
  const hopOut = frame - overlap;
  const hopIn = Math.round(hopOut * speed);
  const out = new Int16Array(Math.ceil(pcm.length / speed) + frame * 2);
  out.set(pcm.subarray(0, frame));
  let len = frame;
  for (let k = 1; ; k++) {
    const ideal = k * hopIn;
    if (ideal + search + frame > pcm.length) break;
    // Where, near the ideal place, the sound looks most like the end of what is already laid.
    const tail = len - overlap;
    let best = 0;
    let bestScore = -Infinity;
    for (let d = -search; d <= search; d += 4) {
      const at = ideal + d;
      if (at < 0) continue;
      let dot = 0;
      let energy = 1;
      for (let i = 0; i < overlap; i += 2) {
        const x = pcm[at + i]!;
        dot += out[tail + i]! * x;
        energy += x * x;
      }
      const score = dot / Math.sqrt(energy);
      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }
    const at = ideal + best;
    for (let i = 0; i < overlap; i++) {
      const w = i / overlap;
      out[tail + i] = Math.round(out[tail + i]! * (1 - w) + pcm[at + i]! * w);
    }
    out.set(pcm.subarray(at + overlap, at + frame), len);
    len += hopOut;
  }
  return out.subarray(0, len);
}

export interface DubLine {
  /** When the cue starts, in seconds. */
  start: number;
  /** When the next cue starts, or null for the last one. */
  next: number | null;
  pcm: Int16Array;
}

export interface DubTrack {
  pcm: Int16Array;
  durationSec: number;
  /** Lines said faster to end before the next one. */
  hurried: number;
  /** Lines that begin more than a quarter of a second late, after a line that ran over. */
  late: number;
}

/**
 * One track with every line at its cue. A line longer than the time before the next cue is said
 * faster, up to `maxSpeed`; if it still runs over, the next line waits for it.
 */
export function layDub(lines: readonly DubLine[], rate: number, maxSpeed: number): DubTrack {
  const gap = 0.06;
  const placed: { at: number; pcm: Int16Array }[] = [];
  let cursor = 0;
  let hurried = 0;
  let late = 0;
  for (const line of lines) {
    let pcm = trimSilence(line.pcm, rate);
    if (pcm.length === 0) continue;
    const at = Math.max(line.start, cursor);
    if (at > line.start + 0.25) late++;
    if (line.next !== null) {
      const room = line.next - at - gap;
      const length = pcm.length / rate;
      if (length > room) {
        pcm = faster(pcm, rate, room > 0.2 ? Math.min(maxSpeed, length / room) : maxSpeed);
        hurried++;
      }
    }
    placed.push({ at, pcm });
    cursor = at + pcm.length / rate + gap;
  }
  const total = placed.reduce((m, p) => Math.max(m, Math.round(p.at * rate) + p.pcm.length), 0);
  const out = new Int16Array(total);
  for (const p of placed) out.set(p.pcm, Math.round(p.at * rate));
  return { pcm: out, durationSec: total / rate, hurried, late };
}

/** A WAV file (16-bit, mono) of the samples. */
export function wavFile(pcm: Int16Array, rate: number): Buffer {
  const data = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) data.writeInt16LE(pcm[i]!, i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
