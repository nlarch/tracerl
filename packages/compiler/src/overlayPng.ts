import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

// Crisp 5x7 uppercase + punctuation bitmap font (each row is 5 bits, MSB = left)
const FONT_5X7: Record<string, readonly number[]> = {
  " ": [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  ":": [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00],
  "-": [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  "&": [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  "/": [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  "3": [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
};

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] ?? 0;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOff + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function fillRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: readonly [number, number, number, number],
): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(width, x + w);
  const y1 = Math.min(height, y + h);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const idx = (py * width + px) * 4;
      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = color[3];
    }
  }
}

function drawTextBanner(
  rgba: Uint8Array,
  width: number,
  height: number,
  text: string,
  x: number,
  y: number,
  scale: number,
  fg: readonly [number, number, number, number],
  bg: readonly [number, number, number, number],
  pad = 6,
): void {
  const upper = text.toUpperCase();
  const textW = Math.max(0, upper.length * 6 - 1) * scale;
  const textH = 7 * scale;
  fillRect(rgba, width, height, x, y, textW + pad * 2, textH + pad * 2, bg);
  let cursorX = x + pad;
  const cursorY = y + pad;
  for (const ch of upper) {
    const glyph = FONT_5X7[ch] ?? FONT_5X7[" "]!;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row] ?? 0;
      for (let col = 0; col < 5; col++) {
        if ((bits & (1 << (4 - col))) !== 0) {
          fillRect(
            rgba,
            width,
            height,
            cursorX + col * scale,
            cursorY + row * scale,
            scale,
            scale,
            fg,
          );
        }
      }
    }
    cursorX += 6 * scale;
  }
}

export interface OverlayOptions {
  width?: number;
  height?: number;
  dividerWidthPx?: number;
  leftLabel?: string;
  rightLabel?: string;
  bottomLabel?: string;
}

/**
 * Generates a transparent RGBA PNG overlay containing the opaque center divider (>= 16 px),
 * `CAM A` / `CAM B` top labels, and an optional bottom global timecode/window banner.
 * Requires zero `ffmpeg` `drawtext` / libfreetype support.
 */
export function renderDualCamOverlayPng(options: OverlayOptions = {}): Buffer {
  const width = options.width ?? 1280;
  const height = options.height ?? 480;
  const dividerWidthPx = options.dividerWidthPx ?? 16;
  const leftLabel = options.leftLabel ?? "CAM A: OVERHEAD TABLE & MAKO";
  const rightLabel = options.rightLabel ?? "CAM B: INSTRUMENT TABLE & ROOM";

  if (dividerWidthPx < 16) {
    throw new RangeError(`dividerWidthPx must be >= 16, got ${dividerWidthPx}`);
  }

  const rgba = new Uint8Array(width * height * 4); // initialized to transparent (alpha=0)
  const dividerX = Math.floor((width - dividerWidthPx) / 2);
  const rightX = dividerX + dividerWidthPx + 12;

  // Opaque vertical center divider bar
  fillRect(rgba, width, height, dividerX, 0, dividerWidthPx, height, [0, 0, 0, 255]);

  // CAM A & CAM B top banners
  drawTextBanner(
    rgba,
    width,
    height,
    leftLabel,
    12,
    10,
    2,
    [255, 255, 255, 255],
    [0, 0, 0, 210],
  );
  drawTextBanner(
    rgba,
    width,
    height,
    rightLabel,
    rightX,
    10,
    2,
    [255, 255, 255, 255],
    [0, 0, 0, 210],
  );

  if (options.bottomLabel) {
    const label = options.bottomLabel.toUpperCase();
    const bannerW = Math.max(0, label.length * 6 - 1) * 2 + 12;
    const bx = Math.max(12, Math.floor((width - bannerW) / 2));
    drawTextBanner(
      rgba,
      width,
      height,
      label,
      bx,
      height - 34,
      2,
      [255, 230, 80, 255],
      [0, 0, 0, 225],
    );
  }

  return encodeRgbaPng(width, height, rgba);
}

/**
 * Formats milliseconds as `HH:MM:SS`.
 */
export function formatMsAsHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

/**
 * Writes the generated RGBA overlay PNG to disk.
 */
export function writeDualCamOverlayPng(outPath: string, options: OverlayOptions = {}): string {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, renderDualCamOverlayPng(options));
  return outPath;
}
