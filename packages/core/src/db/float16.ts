import { EMBEDDING_DIM } from "../schema.js";

/**
 * Converts a JS number (IEEE-754 float32/float64) into an IEEE-754 binary16 (uint16).
 */
export function float32ToFloat16(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot encode non-finite float to float16: ${String(value)}`);
  }
  const buf = new ArrayBuffer(4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  f32[0] = value;
  const x = u32[0] ?? 0;

  const sign = (x >>> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >>> 23) & 0xff;

  if (exp === 0xff) {
    return sign | 0x7c00;
  }

  exp = exp - 127 + 15;
  if (exp >= 31) {
    return sign | 0x7bff; // clamp to max finite float16 (65504)
  }
  if (exp <= 0) {
    if (exp < -10) {
      return sign;
    }
    mantissa = (mantissa | 0x00800000) >>> (1 - exp);
    if ((mantissa & 0x00001000) !== 0) {
      mantissa += 0x00002000;
    }
    return sign | (mantissa >>> 13);
  }

  // Round to nearest even
  const rounded = mantissa + 0x00000fff + ((mantissa >>> 13) & 1);
  if ((rounded & 0x00800000) !== 0) {
    exp += 1;
    if (exp >= 31) {
      return sign | 0x7bff;
    }
    return sign | (exp << 10);
  }
  return sign | (exp << 10) | (rounded >>> 13);
}

/**
 * Decodes an IEEE-754 binary16 (uint16) back into a JS float32/float64 number.
 */
export function float16ToFloat32(bits: number): number {
  const s = (bits & 0x8000) !== 0 ? -1 : 1;
  const e = (bits >>> 10) & 0x1f;
  const f = bits & 0x03ff;

  if (e === 0) {
    return s * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 31) {
    return f === 0 ? s * Infinity : Number.NaN;
  }
  return s * Math.pow(2, e - 15) * (1 + f / 1024);
}

/**
 * Encodes an array of equal-dimension vectors into compact little-endian float16 base64.
 */
export function encodeEmbeddingsF16Base64(
  vectors: readonly (readonly number[])[],
  dim: number = EMBEDDING_DIM,
): string {
  const byteLen = vectors.length * dim * 2;
  const bytes = new Uint8Array(byteLen);
  const view = new DataView(bytes.buffer);

  let offset = 0;
  for (let i = 0; i < vectors.length; i++) {
    const vec = vectors[i];
    if (!vec || vec.length !== dim) {
      throw new Error(
        `Embedding at index ${i} has length ${vec?.length ?? 0}, expected ${dim}`,
      );
    }
    for (let j = 0; j < dim; j++) {
      const f16 = float32ToFloat16(vec[j] ?? 0);
      view.setUint16(offset, f16, true);
      offset += 2;
    }
  }

  return Buffer.from(bytes).toString("base64");
}

/**
 * Decodes little-endian float16 base64 back into `count` vectors of dimension `dim`.
 */
export function decodeEmbeddingsF16Base64(
  b64: string,
  count: number,
  dim: number = EMBEDDING_DIM,
): number[][] {
  if (count === 0) {
    return [];
  }
  const bytes = Buffer.from(b64, "base64");
  const expectedBytes = count * dim * 2;
  if (bytes.byteLength !== expectedBytes) {
    throw new Error(
      `Invalid float16 base64 payload size: expected ${expectedBytes} bytes for ${count}x${dim}, got ${bytes.byteLength}`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[][] = [];
  let offset = 0;

  for (let i = 0; i < count; i++) {
    const vec = new Array<number>(dim);
    for (let j = 0; j < dim; j++) {
      vec[j] = float16ToFloat32(view.getUint16(offset, true));
      offset += 2;
    }
    out.push(vec);
  }
  return out;
}
