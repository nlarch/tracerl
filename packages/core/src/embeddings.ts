import { EMBEDDING_DIM } from "./schema.js";

export type EmbedderMode = "mock" | "local";

export interface Embedder {
  readonly mode: EmbedderMode;
  readonly modelId: string;
  embed(text: string): Promise<number[]>;
  embedBatch(texts: readonly string[]): Promise<number[][]>;
}

/**
 * L2-normalizes a float vector in-place / returns a fresh unit vector.
 * If the norm is zero, sets index 0 to 1.0 so downstream cosine indices never divide by zero.
 */
export function l2Normalize(vec: readonly number[]): number[] {
  let sumSq = 0;
  for (const v of vec) {
    sumSq += v * v;
  }
  if (sumSq === 0) {
    const fallback = new Array<number>(vec.length).fill(0);
    if (fallback.length > 0) {
      fallback[0] = 1;
    }
    return fallback;
  }
  const invNorm = 1 / Math.sqrt(sumSq);
  return vec.map((v) => v * invNorm);
}

/**
 * Computes cosine similarity between two equal-length embedding vectors.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function fnv1aHash(token: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

/**
 * Deterministic, 100% offline 384-dim feature-hashed token + bigram embedder.
 * Produces L2-normalized vectors with lexical overlap preserving semantic similarity
 * for offline tests, fixtures, and keyless CI (`make check`).
 */
export function createMockEmbedder(): Embedder {
  const embedSync = (text: string): number[] => {
    const vec = new Array<number>(EMBEDDING_DIM).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length > 0);

    if (tokens.length === 0) {
      vec[0] = 1;
      return vec;
    }

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) continue;
      const idx1 = fnv1aHash(tok, 0x811c9dc5) % EMBEDDING_DIM;
      const idx2 = fnv1aHash(tok, 0x9e3779b9) % EMBEDDING_DIM;
      const sign = (fnv1aHash(tok, 0x27d4eb2d) & 1) === 0 ? 1 : -1;
      vec[idx1] = (vec[idx1] ?? 0) + sign * 1.0;
      vec[idx2] = (vec[idx2] ?? 0) + sign * 0.5;

      const nextTok = tokens[i + 1];
      if (nextTok) {
        const bigram = `${tok}_${nextTok}`;
        const bIdx = fnv1aHash(bigram, 0x85ebca6b) % EMBEDDING_DIM;
        vec[bIdx] = (vec[bIdx] ?? 0) + 0.75;
      }
    }

    return l2Normalize(vec);
  };

  return {
    mode: "mock",
    modelId: "mock/all-MiniLM-L6-v2-offline",
    async embed(text: string): Promise<number[]> {
      return embedSync(text);
    },
    async embedBatch(texts: readonly string[]): Promise<number[][]> {
      return texts.map(embedSync);
    },
  };
}

interface TransformersExtractor {
  (
    text: string,
    options: { pooling: "mean"; normalize: boolean },
  ): Promise<{ data: ArrayLike<number> }>;
}

/**
 * Local 384-dim MiniLM embedder backed by `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`).
 * Imports `@huggingface/transformers` lazily only when invoked.
 */
export function createLocalEmbedder(
  modelId = "Xenova/all-MiniLM-L6-v2",
): Embedder {
  let extractorPromise: Promise<TransformersExtractor> | null = null;

  const getExtractor = (): Promise<TransformersExtractor> => {
    if (!extractorPromise) {
      extractorPromise = (async () => {
        const modName = "@huggingface/transformers";
        const mod = (await import(modName)) as {
          pipeline: (task: string, model: string) => Promise<TransformersExtractor>;
        };
        return mod.pipeline("feature-extraction", modelId);
      })();
    }
    return extractorPromise;
  };

  const embedOne = async (text: string): Promise<number[]> => {
    const extractor = await getExtractor();
    const out = await extractor(text, { pooling: "mean", normalize: true });
    const raw = Array.from(out.data, (v) => Number(v));
    if (raw.length !== EMBEDDING_DIM) {
      throw new Error(
        `Expected ${EMBEDDING_DIM}-dim embedding from ${modelId}, got ${raw.length}`,
      );
    }
    return l2Normalize(raw);
  };

  return {
    mode: "local",
    modelId,
    embed: embedOne,
    async embedBatch(texts: readonly string[]): Promise<number[][]> {
      const results: number[][] = [];
      for (const t of texts) {
        results.push(await embedOne(t));
      }
      return results;
    },
  };
}

/**
 * Creates an embedder respecting explicit mode or `V2R_EMBEDDER=mock|local`.
 * Defaults to `"mock"` when offline/unset unless `"local"` is explicitly requested.
 */
export function createEmbedder(mode?: EmbedderMode): Embedder {
  const resolved: EmbedderMode =
    mode ?? (process.env["V2R_EMBEDDER"] === "local" ? "local" : "mock");
  return resolved === "local" ? createLocalEmbedder() : createMockEmbedder();
}
