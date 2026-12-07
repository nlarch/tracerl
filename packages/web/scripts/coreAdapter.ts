/**
 * Build-time adapter: `@v2r/core` CanonicalGraph / SeedPayload / Manifest
 * (packages/core/src/schema.ts) → the compact web seed the browser hydrates.
 * Runs in Node only (core pulls yaml / optional transformers), so the browser
 * bundle never imports @v2r/core.
 */
import {
  CanonicalGraphSchema,
  ManifestSchema as CoreManifestSchema,
  SeedPayloadSchema as CoreSeedSchema,
  createMockEmbedder,
  type CanonicalGraph,
} from "@v2r/core";
import { Manifest, SeedPayload } from "../src/domain/schema";
import { encodeVector } from "../src/domain/vectors";

type CorePreset = { id: string; label: string; query_text: string; embedding: number[] };

/** "Circulating nurse (non-sterile)" → "Circulating nurse"; falls back to a humanized id. */
function labelFor(id: string, role: string): string {
  const r = role.replace(/\s*\(.*?\)\s*/g, "").trim();
  if (r) return r;
  const h = id.replace(/_/g, " ");
  return h.charAt(0).toUpperCase() + h.slice(1);
}

export function graphToWebSeed(
  graphIn: unknown,
  presets: CorePreset[],
  opts: { synthetic: boolean; title?: string },
): SeedPayload {
  const graph: CanonicalGraph = CanonicalGraphSchema.parse(graphIn);
  const actorOf = new Map<string, string>();
  const targetsOf = new Map<string, string[]>();
  for (const inv of graph.involves) {
    if (inv.role === "actor") actorOf.set(inv.event_id, inv.entity_id);
    else targetsOf.set(inv.event_id, [...(targetsOf.get(inv.event_id) ?? []), inv.entity_id]);
  }
  const healed = new Set(graph.corrections.map((c) => c.target_event_id));
  return SeedPayload.parse({
    format: "v2r-seed",
    version: 1,
    cartridge: {
      id: graph.cartridge.id,
      title: opts.title ?? `${graph.cartridge.id} · ${graph.cartridge.video_file}`,
      duration_ms: Math.max(graph.cartridge.duration_ms, ...graph.events.map((e) => e.t_ms + 1000)),
      synthetic: opts.synthetic,
      healing_fixes_count: graph.cartridge.healing_fixes_count,
    },
    embedding: { dim: 384, encoding: "f16-base64", model: graph.cartridge.vlm_model === "synthetic-deterministic" ? "core mock embedder (offline)" : "Xenova/all-MiniLM-L6-v2" },
    entities: graph.entities.map((e) => ({
      id: e.id,
      kind: e.kind,
      role: e.role,
      label: labelFor(e.id, e.role),
      sterile_field: e.sterile_field,
      sterile_from_ms: e.sterile_from_ms,
      reset_ms: [...e.reset_ms].sort((a, b) => a - b),
    })),
    events: graph.events.map((e) => ({
      id: e.id,
      type: e.type,
      t_ms: e.t_ms,
      seq: e.seq,
      camera: e.camera,
      description: e.description,
      confidence: e.confidence,
      source: e.source,
      window_id: e.window_id,
      actor: actorOf.get(e.id) ?? null,
      targets: targetsOf.get(e.id) ?? [],
      embedding: encodeVector(e.embedding, "f16-base64"),
      healed: healed.has(e.id) || e.source === "healed",
    })),
    contacts: graph.contacts,
    windows: graph.windows,
    preset_embeddings: presets.map((p) => ({
      id: p.id,
      label: p.label,
      text: p.query_text,
      vector: encodeVector(p.embedding, "f16-base64"),
    })),
  });
}

/** Presets for fixtures without a compiled seed: embedded with core's offline mock embedder (same as the fixture's events). */
export async function mockPresets(items: { id: string; label: string; query_text: string }[]): Promise<CorePreset[]> {
  const emb = createMockEmbedder();
  const vecs = await emb.embedBatch(items.map((i) => i.query_text));
  return items.map((i, k) => ({ ...i, embedding: vecs[k] ?? [] }));
}

/** Real cartridge: core `scene.seed.json` (with `graph`) + core `manifest.json` → web seed + web manifest. */
export function coreCartridgeToWeb(
  seedIn: unknown,
  manifestIn: unknown,
): { seed: SeedPayload; manifest: (m: { seed_bytes: number; nodes: number; edges: number }) => Manifest } {
  const core = CoreSeedSchema.parse(seedIn);
  const man = CoreManifestSchema.parse(manifestIn);
  if (!core.graph) throw new Error("core seed has no `graph`: the web hydrates from the canonical graph (see SYNC_NOTES.md)");
  const seed = graphToWebSeed(core.graph, core.preset_embeddings, { synthetic: false, title: `${man.cartridge_id} · ${man.video_file}` });
  return {
    seed,
    manifest: (m) =>
      Manifest.parse({
        id: man.cartridge_id,
        title: seed.cartridge.title,
        synthetic: false,
        video: { file: man.video_file, bytes: man.video_size_bytes, duration_ms: man.duration_ms, sha256: man.video_sha256 },
        artifacts: { seed_bytes: m.seed_bytes, rl_bytes: man.rl_size_bytes > 0 ? man.rl_size_bytes : null },
        counts: { nodes: m.nodes, edges: m.edges, events: man.counts.events, entities: man.counts.entities },
        healing_fixes_count: seed.cartridge.healing_fixes_count,
        generated_by: `cartridges/${man.cartridge_id}/manifest.json (compiled ${man.compiled_at})`,
      }),
  };
}
