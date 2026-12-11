/**
 * Compact WEB seed + manifest contract (what the browser fetches).
 *
 * Produced at build time by scripts/coreAdapter.ts from the `@v2r/core`
 * CanonicalGraph / SeedPayload / Manifest (packages/core/src/schema.ts), so
 * the browser bundle never imports core (yaml, transformers). Embeddings are
 * packed as float16 base64 to keep the static payload small.
 */
import { z } from "zod";

export const EntityKind = z.enum(["Actor", "Equipment", "Instrument"]);
export type EntityKind = z.infer<typeof EntityKind>;

export const EventType = z.enum([
  "CONTACT",
  "HANDOVER",
  "PICKUP",
  "PLACE",
  "DRAPE",
  "REPLACE",
  "STERILIZE",
  "REGLOVE",
  "REGOWN",
  "ENTER_ZONE",
  "EXIT_ZONE",
  "BREACH_SUSPECT",
  "PHASE",
]);
export type EventType = z.infer<typeof EventType>;

export const RESET_TYPES: readonly EventType[] = [
  "REPLACE",
  "STERILIZE",
  "REGLOVE",
  "REGOWN",
  "DRAPE",
];

export const Camera = z.enum(["A", "B", "AB"]);
export type Camera = z.infer<typeof Camera>;

export const SeedEntity = z.object({
  id: z.string().min(1),
  kind: EntityKind,
  role: z.string(),
  label: z.string(),
  sterile_field: z.boolean(),
  sterile_from_ms: z.number().int().nonnegative().nullable(),
  reset_ms: z.array(z.number().int().nonnegative()),
});
export type SeedEntity = z.infer<typeof SeedEntity>;

export const SeedEvent = z.object({
  id: z.string().min(1),
  type: EventType,
  t_ms: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
  camera: Camera,
  description: z.string(),
  confidence: z.number().min(0).max(1),
  source: z.enum(["vlm", "healed", "derived", "fixture"]),
  window_id: z.string().nullable(),
  actor: z.string().nullable(),
  targets: z.array(z.string()),
  /** Embedding encoded per `SeedPayload.embedding.encoding`. */
  embedding: z.string(),
  healed: z.boolean().default(false),
});
export type SeedEvent = z.infer<typeof SeedEvent>;

export const SeedContact = z.object({
  from: z.string(),
  to: z.string(),
  t_ms: z.number().int().nonnegative(),
  event_id: z.string(),
  camera: Camera,
  confidence: z.number().min(0).max(1),
});
export type SeedContact = z.infer<typeof SeedContact>;

export const SeedWindow = z.object({
  id: z.string(),
  t_start_ms: z.number().int().nonnegative(),
  t_end_ms: z.number().int().nonnegative(),
  caption: z.string(),
});
export type SeedWindow = z.infer<typeof SeedWindow>;

export const PresetEmbedding = z.object({
  id: z.string(),
  label: z.string(),
  text: z.string(),
  vector: z.string(),
});
export type PresetEmbedding = z.infer<typeof PresetEmbedding>;

/** Self-Healing correction (core :Correction node / healing_report.json), attached to the event it fixed. */
export const SeedCorrection = z.object({
  id: z.string(),
  anomaly_type: z.string(),
  pass: z.number().int().nonnegative(),
  target_event_id: z.string(),
  rationale: z.string(),
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
});
export type SeedCorrection = z.infer<typeof SeedCorrection>;

export const SeedPayload = z.object({
  format: z.literal("v2r-seed"),
  version: z.literal(1),
  cartridge: z.object({
    id: z.string(),
    title: z.string(),
    duration_ms: z.number().int().positive(),
    synthetic: z.boolean(),
    healing_fixes_count: z.number().int().nonnegative(),
  }),
  embedding: z.object({
    dim: z.number().int().positive(),
    encoding: z.enum(["f16-base64", "f32-base64"]),
    model: z.string(),
  }),
  entities: z.array(SeedEntity),
  events: z.array(SeedEvent),
  contacts: z.array(SeedContact),
  windows: z.array(SeedWindow),
  preset_embeddings: z.array(PresetEmbedding),
  corrections: z.array(SeedCorrection).default([]),
});
export type SeedPayload = z.infer<typeof SeedPayload>;

export const Manifest = z.object({
  id: z.string(),
  title: z.string(),
  synthetic: z.boolean(),
  video: z
    .object({
      file: z.string(),
      /** null when the backend manifest does not know the video size (video_size_bytes = 0). */
      bytes: z.number().int().positive().nullable(),
      duration_ms: z.number().int().positive(),
      sha256: z.string().optional(),
    })
    .nullable(),
  artifacts: z.object({
    seed_bytes: z.number().int().positive(),
    rl_bytes: z.number().int().positive().nullable(),
  }),
  /** manifest.json `compression_ratio` (video bytes / .rl bytes), null when unknown. */
  compression_ratio: z.number().positive().nullable().default(null),
  /** healing_report.json summary, null when the cartridge ships none. */
  healing: z
    .object({
      passes: z.number().int().nonnegative(),
      anomalies_before: z.number().int().nonnegative(),
      anomalies_after: z.number().int().nonnegative(),
      corrections: z.number().int().nonnegative(),
    })
    .nullable()
    .default(null),
  counts: z.object({
    nodes: z.number().int().nonnegative(),
    edges: z.number().int().nonnegative(),
    events: z.number().int().nonnegative(),
    entities: z.number().int().nonnegative(),
  }),
  healing_fixes_count: z.number().int().nonnegative(),
  generated_by: z.string(),
});
export type Manifest = z.infer<typeof Manifest>;

export const CartridgeIndexEntry = z.object({
  id: z.string(),
  label: z.string(),
  path: z.string().nullable(),
  synthetic: z.boolean(),
});
export const CartridgeIndex = z.object({
  default: z.string(),
  cartridges: z.array(CartridgeIndexEntry),
  /** Path of bench.json when bench/results existed at build time (never fetched otherwise). */
  bench: z.string().nullable().default(null),
});

/** bench/results copied verbatim at build time (scripts/build-fixtures.ts). */
export const BenchFile = z.object({
  tables: z.array(
    z.object({
      source: z.string(),
      columns: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    }),
  ),
});
export type BenchFile = z.infer<typeof BenchFile>;

/** Per-question answers of every runner, scored at build time by the bench harness. */
export const BenchQuestions = z.object({
  source: z.string(),
  questions: z.array(
    z.object({
      id: z.string(),
      category: z.string(),
      prompt: z.string(),
      expected: z.string(),
      answers: z.array(
        z.object({
          runner: z.string(),
          answer: z.string(),
          correct: z.boolean(),
          hallucinated: z.boolean(),
          latency_ms: z.number(),
        }),
      ),
    }),
  ),
});
export type BenchQuestions = z.infer<typeof BenchQuestions>;
export type CartridgeIndex = z.infer<typeof CartridgeIndex>;
export type CartridgeIndexEntry = z.infer<typeof CartridgeIndexEntry>;
