import { inflateSync } from 'node:zlib';
import { maskPng, regionPixels } from './mask-png';

/** Reads a PNG written by maskPng back into its size and its alpha at a pixel. */
export function readMask(png: Buffer) {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25]]).toEqual([8, 6]);
  const idat = png.indexOf(Buffer.from('IDAT', 'latin1'));
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  expect(raw.length).toBe((1 + width * 4) * height);
  return {
    width,
    height,
    alpha: (x: number, y: number) => raw[y * (1 + width * 4) + 1 + x * 4 + 3]!,
  };
}

describe('maskPng', () => {
  it('is opaque everywhere and transparent inside the regions', () => {
    const m = readMask(
      maskPng(200, 100, [
        { x: 0.1, y: 0.2, w: 0.25, h: 0.5 },
        { x: 0.9, y: 0.9, w: 0.1, h: 0.1 },
      ]),
    );
    expect([m.width, m.height]).toEqual([200, 100]);
    // First region: columns 20–69, rows 20–69.
    expect(m.alpha(20, 20)).toBe(0);
    expect(m.alpha(69, 69)).toBe(0);
    expect(m.alpha(19, 20)).toBe(255);
    expect(m.alpha(70, 69)).toBe(255);
    expect(m.alpha(20, 19)).toBe(255);
    expect(m.alpha(69, 70)).toBe(255);
    // Second region reaches the corner; the opposite corner is untouched.
    expect(m.alpha(199, 99)).toBe(0);
    expect(m.alpha(180, 90)).toBe(0);
    expect(m.alpha(179, 89)).toBe(255);
    expect(m.alpha(0, 0)).toBe(255);
  });

  it('ends with a valid end chunk and keeps a region inside a tiny image', () => {
    const png = maskPng(3, 2, [{ x: 0.99, y: 0.99, w: 0.01, h: 0.01 }]);
    expect(png.subarray(-12).toString('hex')).toBe('0000000049454e44ae426082');
    const m = readMask(png);
    expect(m.alpha(2, 1)).toBe(0);
    expect(m.alpha(1, 1)).toBe(255);
    expect(regionPixels({ x: 0, y: 0, w: 1, h: 1 }, 3, 2)).toEqual([0, 0, 3, 2]);
  });
});
