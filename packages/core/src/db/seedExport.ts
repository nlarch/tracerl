import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createMockEmbedder, type Embedder } from "../embeddings.js";
import {
  CanonicalGraphSchema,
  ManifestSchema,
  SeedPayloadSchema,
  type CanonicalGraph,
  type Manifest,
  type PresetEmbedding,
  type SeedGraph,
  type SeedPayload,
} from "../schema.js";
import { encodeEmbeddingsF16Base64 } from "./float16.js";

export interface PresetQuerySpec {
  id: string;
  label: string;
  query_text: string;
}

export const DEFAULT_PRESET_QUERIES: readonly PresetQuerySpec[] = [
  {
    id: "preset_breach_contact",
    label: "Sterile Breach Contact",
    query_text: "circulator brushes unsterile sleeve against sterile mayo stand",
  },
  {
    id: "preset_handover",
    label: "Contaminated Instrument Handover",
    query_text: "scrub nurse hands scalpel with contaminated gloves",
  },
  {
    id: "preset_reglove_reset",
    label: "Sterile Reglove Reset",
    query_text: "scrub nurse performs sterile reglove procedure",
  },
  {
    id: "preset_critical_contact",
    label: "Critical Patient / Surgeon Contact",
    query_text: "contaminated scalpel contacts primary surgeon or patient site",
  },
];

export interface ExportSeedOptions {
  rlSizeBytes: number;
  videoSizeBytes?: number;
  embedder?: Embedder;
  presetQueries?: readonly PresetQuerySpec[];
  outSeedPath?: string;
  outManifestPath?: string;
}

/**
 * Exports a canonical `graph.json` into a compact `scene.seed.json` (with IEEE-754 float16
 * base64-packed embeddings and pre-computed `preset_embeddings`) plus a `manifest.json`
 * containing measured artifact sizes and compression ratio.
 */
export async function exportSeed(
  graphInput: CanonicalGraph,
  options: ExportSeedOptions,
): Promise<{ seed: SeedPayload; manifest: Manifest; seedBytes: number }> {
  const graph = CanonicalGraphSchema.parse(graphInput);
  const embedder = options.embedder ?? createMockEmbedder();
  const presets = options.presetQueries ?? DEFAULT_PRESET_QUERIES;

  const presetVectors = await embedder.embedBatch(presets.map((p) => p.query_text));
  const presetEmbeddings: PresetEmbedding[] = presets.map((p, idx) => {
    const vec = presetVectors[idx];
    if (!vec) {
      throw new Error(`Missing preset embedding for "${p.id}"`);
    }
    return {
      id: p.id,
      label: p.label,
      query_text: p.query_text,
      embedding: vec,
    };
  });

  const embeddingsF16B64 = encodeEmbeddingsF16Base64(graph.events.map((e) => e.embedding));

  const compactGraph: SeedGraph = {
    ...graph,
    events: graph.events.map(({ embedding: _drop, ...rest }) => rest),
  };

  const canonicalGraphJson = JSON.stringify(graph);
  const graphSha256 = createHash("sha256").update(canonicalGraphJson).digest("hex");
  const videoSizeBytes = options.videoSizeBytes ?? 0;

  const buildManifest = (seedSizeBytes: number): Manifest => {
    const compressionRatio =
      videoSizeBytes > 0 && options.rlSizeBytes > 0
        ? Number((videoSizeBytes / options.rlSizeBytes).toFixed(2))
        : 0;

    return ManifestSchema.parse({
      cartridge_id: graph.cartridge.id,
      video_file: graph.cartridge.video_file,
      video_sha256: graph.cartridge.video_sha256,
      video_size_bytes: videoSizeBytes,
      duration_ms: graph.cartridge.duration_ms,
      graph_sha256: graphSha256,
      seed_size_bytes: seedSizeBytes,
      rl_size_bytes: options.rlSizeBytes,
      compression_ratio: compressionRatio,
      counts: {
        entities: graph.entities.length,
        zones: graph.zones.length,
        windows: graph.windows.length,
        events: graph.events.length,
        contacts: graph.contacts.length,
        corrections: graph.corrections.length,
      },
      compiled_at: graph.cartridge.compiled_at,
    });
  };

  // Two-pass size stabilization so manifest.seed_size_bytes matches serialized byte length
  const draftSeed: SeedPayload = {
    version: "1.0",
    graph: compactGraph,
    ...(embeddingsF16B64.length > 0 ? { embeddings_f16_b64: embeddingsF16B64 } : {}),
    preset_embeddings: presetEmbeddings,
    manifest: buildManifest(0),
  };
  const approxBytes = Buffer.byteLength(JSON.stringify(draftSeed), "utf8");
  const finalManifest = buildManifest(approxBytes);
  const seed = SeedPayloadSchema.parse({
    ...draftSeed,
    manifest: finalManifest,
  });
  const seedJson = JSON.stringify(seed);
  const exactSeedBytes = Buffer.byteLength(seedJson, "utf8");
  seed.manifest.seed_size_bytes = exactSeedBytes;

  if (options.outSeedPath) {
    mkdirSync(dirname(options.outSeedPath), { recursive: true });
    writeFileSync(options.outSeedPath, JSON.stringify(seed), "utf8");
  }
  if (options.outManifestPath) {
    mkdirSync(dirname(options.outManifestPath), { recursive: true });
    writeFileSync(
      options.outManifestPath,
      `${JSON.stringify(seed.manifest, null, 2)}\n`,
      "utf8",
    );
  }

  return { seed, manifest: seed.manifest, seedBytes: exactSeedBytes };
}
