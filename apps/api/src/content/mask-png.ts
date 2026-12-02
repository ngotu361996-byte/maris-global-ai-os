import { deflateSync } from 'node:zlib';

/** A rectangle; every number is a share of the image's width or height. */
export interface MaskRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** The pixels a region covers in an image of that size: left, top, right and bottom (exclusive). */
export function regionPixels(
  r: MaskRegion,
  width: number,
  height: number,
): [number, number, number, number] {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(r.x * width)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(r.y * height)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((r.x + r.w) * width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((r.y + r.h) * height)));
  return [x0, y0, x1, y1];
}

/**
 * A mask for an image edit (Sprint 74): a PNG of the image's size, opaque black everywhere and
 * fully transparent inside the regions, which is how the provider is told where it may draw.
 * Written by hand (no image library on the API server): 8-bit RGBA, no filter, one IDAT.
 */
export function maskPng(
  width: number,
  height: number,
  regions: readonly MaskRegion[],
  /** With "outside" the mask is the other way round (Sprint 79): open everywhere but the regions. */
  open: 'inside' | 'outside' = 'inside',
): Buffer {
  const boxes = regions.map((r) => regionPixels(r, width, height));
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  const solid = Buffer.alloc(stride);
  for (let x = 0; x < width; x++) solid[1 + x * 4 + 3] = 255;
  for (let y = 0; y < height; y++) {
    if (open === 'inside') solid.copy(raw, y * stride);
    for (const [x0, y0, x1, y1] of boxes)
      if (y >= y0 && y < y1) {
        if (open === 'inside') raw.fill(0, y * stride + 1 + x0 * 4, y * stride + 1 + x1 * 4);
        else solid.copy(raw, y * stride + 1 + x0 * 4, 1 + x0 * 4, 1 + x1 * 4);
      }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // bits per channel
  head[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
