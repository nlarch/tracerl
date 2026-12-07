import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Database } from "@relate/relate";
import { RelateDb } from "@relate/relate-wasm";
import { describe, expect, it } from "vitest";
import {
  CanonicalGraphSchema,
  EMBEDDING_DIM,
  SeedPayloadSchema,
  decodeEmbeddingsF16Base64,
  encodeEmbeddingsF16Base64,
  execWasmCypher,
  exportSeed,
  float16ToFloat32,
  float32ToFloat16,
  hydrateWasm,
  initRelateWasmNode,
  writeCartridgeIsolated,
} from "../src/index.js";

const TOY_GRAPH_PATH = resolve(import.meta.dirname, "../../../fixtures/toy-or/graph.json");

describe("dual canonical serializer & WASM hydration (T1.1)", () => {
  it("encodes and decodes float16 embeddings with low quantization error", () => {
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const vectors = graph.events.map((e) => e.embedding);
    const b64 = encodeEmbeddingsF16Base64(vectors);
    const decoded = decodeEmbeddingsF16Base64(b64, vectors.length);

    expect(decoded).toHaveLength(vectors.length);
    let maxErr = 0;
    for (let i = 0; i < vectors.length; i++) {
      const orig = vectors[i];
      const dec = decoded[i];
      if (!orig || !dec) throw new Error("missing vector");
      expect(dec).toHaveLength(EMBEDDING_DIM);
      for (let j = 0; j < EMBEDDING_DIM; j++) {
        const diff = Math.abs((orig[j] ?? 0) - (dec[j] ?? 0));
        if (diff > maxErr) maxErr = diff;
      }
    }
    expect(maxErr).toBeLessThan(1e-3);

    // Edge cases: 0, -0, negative normal, subnormal
    expect(float16ToFloat32(float32ToFloat16(0))).toBe(0);
    expect(float16ToFloat32(float32ToFloat16(-0.5))).toBeCloseTo(-0.5, 4);
    expect(() => float32ToFloat16(Number.NaN)).toThrow(/non-finite/);
  });

  it("serializes toy-or into scene.rl + scene.seed.json and hydrates WASM with matching counts", async () => {
    await initRelateWasmNode();
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );

    const tmpDir = mkdtempSync(join(tmpdir(), "v2r-t11-"));
    const rlPath = join(tmpDir, "scene.rl");
    const seedPath = join(tmpDir, "scene.seed.json");
    const manifestPath = join(tmpDir, "manifest.json");

    try {
      writeCartridgeIsolated(graph, rlPath);
      const rlBytes = statSync(rlPath).size;
      expect(rlBytes).toBeGreaterThan(0);

      const { seed, manifest } = await exportSeed(graph, {
        rlSizeBytes: rlBytes,
        videoSizeBytes: 10_000_000,
        outSeedPath: seedPath,
        outManifestPath: manifestPath,
      });

      const parsedSeed = SeedPayloadSchema.parse(
        JSON.parse(readFileSync(seedPath, "utf8")) as unknown,
      );
      expect(parsedSeed.preset_embeddings).toHaveLength(4);
      expect(parsedSeed.embeddings_f16_b64).toBeDefined();
      expect(manifest.counts.events).toBe(16);
      expect(manifest.counts.entities).toBe(6);
      expect(manifest.compression_ratio).toBeGreaterThan(1);

      // Verify Node (.rl) counts
      const nodeDb = Database.open(rlPath, { readOnly: true });
      const nodeConn = nodeDb.connect();
      const nodeEvCount = nodeConn.query("MATCH (e:Event) RETURN count(e) AS n").rows[0]?.["n"];
      const nodeEntCount = nodeConn.query("MATCH (e:Entity) RETURN count(e) AS n").rows[0]?.["n"];
      const nodeContactCount = nodeConn.query(
        "MATCH ()-[r:CONTACT]->() RETURN count(r) AS n",
      ).rows[0]?.["n"];
      const nodeNextCount = nodeConn.query("MATCH ()-[r:NEXT]->() RETURN count(r) AS n").rows[0]?.[
        "n"
      ];

      // Hydrate WASM (:memory:) from seed.json
      const wasmDb = new RelateDb();
      const hydStats = hydrateWasm(wasmDb, seed);
      expect(hydStats.hydrationMs).toBeGreaterThanOrEqual(0);

      const wasmEvCount = execWasmCypher(wasmDb, "MATCH (e:Event) RETURN count(e) AS n").rows?.[0]?.[
        "n"
      ];
      const wasmEntCount = execWasmCypher(wasmDb, "MATCH (e:Entity) RETURN count(e) AS n")
        .rows?.[0]?.["n"];
      const wasmContactCount = execWasmCypher(
        wasmDb,
        "MATCH ()-[r:CONTACT]->() RETURN count(r) AS n",
      ).rows?.[0]?.["n"];
      const wasmNextCount = execWasmCypher(wasmDb, "MATCH ()-[r:NEXT]->() RETURN count(r) AS n")
        .rows?.[0]?.["n"];

      wasmDb.free();

      expect(nodeEvCount).toBe(16);
      expect(wasmEvCount).toBe(16);
      expect(nodeEntCount).toBe(6);
      expect(wasmEntCount).toBe(6);
      expect(nodeContactCount).toBe(6);
      expect(wasmContactCount).toBe(6);
      expect(nodeNextCount).toBe(15);
      expect(wasmNextCount).toBe(15);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects corrupted float16 payloads, handles 0-event seed export, and fails cleanly on missing .rl", async () => {
    expect(() => decodeEmbeddingsF16Base64("AAAA", 2, EMBEDDING_DIM)).toThrow(
      /Invalid float16 base64 payload size/,
    );
    expect(decodeEmbeddingsF16Base64("", 0, EMBEDDING_DIM)).toEqual([]);

    expect(() => Database.open("/nonexistent/path/missing.rl", { readOnly: true })).toThrow();

    // 0-event graph export + WASM hydration regression
    await initRelateWasmNode();
    const full = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const emptyEventsGraph = CanonicalGraphSchema.parse({
      ...full,
      events: [],
      contacts: [],
      involves: [],
      corrections: [],
    });
    const { seed } = await exportSeed(emptyEventsGraph, { rlSizeBytes: 128 });
    expect(seed.embeddings_f16_b64).toBeUndefined();
    const wasmDb = new RelateDb();
    const stats = hydrateWasm(wasmDb, seed);
    expect(stats.nodesCreated).toBe(1 + full.entities.length + full.zones.length + full.windows.length);
    wasmDb.free();
  });
});
