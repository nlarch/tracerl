/**
 * Compact embedding codec for `scene.seed.json` (float16 / float32, base64)
 * plus a deterministic hashing embedder used ONLY by synthetic fixtures.
 * Real cartridges carry MiniLM vectors computed by the compiler.
 */

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function f32ToF16(val: number): number {
  const f32 = new Float32Array([val]);
  const u32 = new Uint32Array(f32.buffer)[0] ?? 0;
  const sign = (u32 >> 16) & 0x8000;
  const exp = ((u32 >> 23) & 0xff) - 127 + 15;
  const mant = u32 & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mant | 0x800000) >> (1 - exp);
    return sign | ((m + 0x1000) >> 13);
  }
  if (exp >= 0x1f) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

function f16ToF32(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * 2 ** -14 * (mant / 1024);
  if (exp === 0x1f) return mant ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * 2 ** (exp - 15) * (1 + mant / 1024);
}

export type VectorEncoding = "f16-base64" | "f32-base64";

export function encodeVector(vec: readonly number[], encoding: VectorEncoding): string {
  if (encoding === "f32-base64") return toBase64(new Uint8Array(new Float32Array(vec).buffer));
  const u16 = new Uint16Array(vec.length);
  vec.forEach((v, i) => (u16[i] = f32ToF16(v)));
  return toBase64(new Uint8Array(u16.buffer));
}

export function decodeVector(b64: string, encoding: VectorEncoding): number[] {
  const bytes = fromBase64(b64);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (encoding === "f32-base64") return Array.from(new Float32Array(buf));
  return Array.from(new Uint16Array(buf), f16ToF32);
}

/** FNV-1a 32-bit. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic signed feature-hashing bag-of-words embedder (fixture only).
 * Normalized to unit length so cosine similarity is meaningful.
 */
export function hashEmbed(text: string, dim: number): number[] {
  const v = new Array<number>(dim).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const tok of tokens) {
    const h = fnv1a(tok);
    const idx = h % dim;
    v[idx] = (v[idx] ?? 0) + ((h >>> 31) & 1 ? -1 : 1);
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
