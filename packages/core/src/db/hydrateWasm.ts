import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import initWasm, { type RelateDb } from "@relate/relate-wasm";
import {
  CanonicalGraphSchema,
  SeedPayloadSchema,
  type CanonicalGraph,
  type SeedPayload,
} from "../schema.js";
import { ingestCanonicalGraph } from "./cypherIngest.js";
import { decodeEmbeddingsF16Base64 } from "./float16.js";

const require = createRequire(import.meta.url);

let wasmInitPromise: Promise<void> | null = null;

/**
 * Initializes `@relate/relate-wasm` inside Node.js by reading `relate_bg.wasm` from disk
 * (safe to call multiple times; caches the initialization promise).
 */
export function initRelateWasmNode(): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = (async () => {
      const wasmPath = require.resolve("@relate/relate-wasm/relate_bg.wasm");
      const wasmBytes = readFileSync(wasmPath);
      await initWasm({ module_or_path: wasmBytes });
    })();
  }
  return wasmInitPromise;
}

export interface WasmEnvelope {
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  error?: string | null;
  elapsed_ms?: number;
}

/**
 * Executes a single Cypher statement against a `RelateDb` WASM instance and throws if
 * `envelope.error` is non-null.
 */
export function execWasmCypher(
  db: RelateDb,
  cypher: string,
  params?: Record<string, unknown>,
): WasmEnvelope {
  const raw = db.execute(cypher, params ? JSON.stringify(params) : null);
  const parsed = JSON.parse(raw) as WasmEnvelope;
  if (parsed.error) {
    throw new Error(`WASM Cypher error: ${parsed.error}`);
  }
  return parsed;
}

/**
 * Reconstructs a full `CanonicalGraph` (with 384-dim float embeddings) from a `SeedPayload`.
 */
export function unpackSeedGraph(seedInput: SeedPayload): CanonicalGraph {
  const seed = SeedPayloadSchema.parse(seedInput);
  if (!seed.graph) {
    throw new Error("SeedPayload does not contain graph data");
  }

  const eventsCount = seed.graph.events.length;
  const decodedEmbeddings = seed.embeddings_f16_b64
    ? decodeEmbeddingsF16Base64(seed.embeddings_f16_b64, eventsCount)
    : null;

  const events = seed.graph.events.map((ev, idx) => {
    const embedding = ev.embedding ?? decodedEmbeddings?.[idx];
    if (!embedding) {
      throw new Error(`Missing embedding for event "${ev.id}" in SeedPayload`);
    }
    return {
      ...ev,
      embedding,
    };
  });

  return CanonicalGraphSchema.parse({
    ...seed.graph,
    events,
  });
}

/**
 * Hydrates an in-memory `RelateDb` (`:memory:`) WASM instance from a `SeedPayload`
 * using the exact same Cypher schema & index statements as Node `.rl` ingestion.
 */
export function hydrateWasm(
  db: RelateDb,
  seedInput: SeedPayload,
): { hydrationMs: number; nodesCreated: number; relationshipsCreated: number } {
  const t0 = performance.now();
  const graph = unpackSeedGraph(seedInput);
  const stats = ingestCanonicalGraph(
    {
      run(cypher: string, params?: Record<string, unknown>): void {
        execWasmCypher(db, cypher, params);
      },
    },
    graph,
  );
  const hydrationMs = Number((performance.now() - t0).toFixed(2));
  return {
    hydrationMs,
    nodesCreated: stats.nodesCreated,
    relationshipsCreated: stats.relationshipsCreated,
  };
}
