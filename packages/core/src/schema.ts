import { z } from "zod";

export const EMBEDDING_DIM = 384;
export const ANCHOR_EPOCH_MS = Date.UTC(2000, 0, 1, 0, 0, 0);

/**
 * Converts a relative video timestamp in milliseconds to an ISO-8601 UTC string
 * anchored at `2000-01-01T00:00:00.000Z + t_ms`.
 */
export function msToAnchoredIso(t_ms: number): string {
  if (!Number.isFinite(t_ms)) {
    throw new RangeError(`t_ms must be a finite number, got ${String(t_ms)}`);
  }
  return new Date(ANCHOR_EPOCH_MS + Math.trunc(t_ms)).toISOString();
}

export const EventTypeSchema = z.enum([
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
export type EventType = z.infer<typeof EventTypeSchema>;

export const CameraSchema = z.enum(["A", "B", "AB"]);
export type Camera = z.infer<typeof CameraSchema>;

export const EventSourceSchema = z.enum(["vlm", "healed", "derived"]);
export type EventSource = z.infer<typeof EventSourceSchema>;

export const EntityKindSchema = z.enum(["Actor", "Equipment", "Instrument"]);
export type EntityKind = z.infer<typeof EntityKindSchema>;

export const SterilePolicySchema = z.enum([
  "always_sterile",
  "never_sterile",
  "after_event:DRAPE",
]);
export type SterilePolicy = z.infer<typeof SterilePolicySchema>;

export const EmbeddingVectorSchema = z
  .array(z.number().finite())
  .length(EMBEDDING_DIM, `Embedding must have exactly ${EMBEDDING_DIM} dimensions`);
export type EmbeddingVector = z.infer<typeof EmbeddingVectorSchema>;

export const RegistryEntitySchema = z.object({
  id: z.string().min(1),
  kind: EntityKindSchema,
  role: z.string().min(1),
  visual_signature: z.string().min(1),
  sterile_policy: SterilePolicySchema,
  critical_target: z.boolean().default(false),
});
export type RegistryEntity = z.infer<typeof RegistryEntitySchema>;

export const RegistryZoneSchema = z.object({
  id: z.string().min(1),
  sterile: z.boolean(),
  description: z.string().min(1).optional(),
});
export type RegistryZone = z.infer<typeof RegistryZoneSchema>;

export const RegistrySchema = z.object({
  version: z.string().min(1),
  domain: z.string().min(1),
  description: z.string().min(1).optional(),
  zones: z.array(RegistryZoneSchema).min(1),
  entities: z.array(RegistryEntitySchema).min(1),
});
export type Registry = z.infer<typeof RegistrySchema>;

export const VlmEventSchema = z.object({
  type: EventTypeSchema,
  t_ms: z.number().int().nonnegative(),
  camera: CameraSchema,
  actor: z.string().min(1),
  targets: z.array(z.string().min(1)).default([]),
  zone: z.string().min(1).nullable().optional(),
  description: z.string().min(1),
  confidence: z.number().min(0).max(1),
});
export type VlmEvent = z.infer<typeof VlmEventSchema>;

export const VlmWindowOutputSchema = z.object({
  window_id: z.string().min(1),
  t_start_ms: z.number().int().nonnegative(),
  t_end_ms: z.number().int().nonnegative(),
  caption: z.string().min(1),
  events: z.array(VlmEventSchema),
});
export type VlmWindowOutput = z.infer<typeof VlmWindowOutputSchema>;

export const CartridgeMetadataSchema = z.object({
  id: z.string().min(1),
  video_file: z.string().min(1),
  video_sha256: z.string().min(1),
  duration_ms: z.number().int().nonnegative(),
  fps: z.number().positive(),
  compiler_version: z.string().min(1),
  vlm_model: z.string().min(1),
  prompt_hash: z.string().min(1),
  registry_version: z.string().min(1),
  compiled_at: z.string().min(1),
  healing_fixes_count: z.number().int().nonnegative(),
});
export type CartridgeMetadata = z.infer<typeof CartridgeMetadataSchema>;

export const EntityNodeSchema = z.object({
  id: z.string().min(1),
  kind: EntityKindSchema,
  role: z.string().min(1),
  visual_signature: z.string().min(1),
  sterile_field: z.boolean(),
  sterile_from_ms: z.number().int().nonnegative().nullable(),
  reset_ms: z.array(z.number().int().nonnegative()),
});
export type EntityNode = z.infer<typeof EntityNodeSchema>;

export const ZoneNodeSchema = z.object({
  id: z.string().min(1),
  sterile: z.boolean(),
});
export type ZoneNode = z.infer<typeof ZoneNodeSchema>;

export const EventNodeSchema = z.object({
  id: z.string().min(1),
  type: EventTypeSchema,
  t_ms: z.number().int().nonnegative(),
  at: z.string().min(1),
  seq: z.number().int().nonnegative(),
  camera: CameraSchema,
  description: z.string().min(1),
  confidence: z.number().min(0).max(1),
  embedding: EmbeddingVectorSchema,
  source: EventSourceSchema,
  window_id: z.string().min(1),
});
export type EventNode = z.infer<typeof EventNodeSchema>;

export const WindowNodeSchema = z.object({
  id: z.string().min(1),
  t_start_ms: z.number().int().nonnegative(),
  t_end_ms: z.number().int().nonnegative(),
  caption: z.string().min(1),
});
export type WindowNode = z.infer<typeof WindowNodeSchema>;

export const CorrectionNodeSchema = z.object({
  id: z.string().min(1),
  anomaly_type: z.string().min(1),
  pass: z.number().int().positive(),
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
  rationale: z.string().min(1),
  target_event_id: z.string().min(1),
});
export type CorrectionNode = z.infer<typeof CorrectionNodeSchema>;

export const ContactEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  t_ms: z.number().int().nonnegative(),
  event_id: z.string().min(1),
  camera: CameraSchema,
  confidence: z.number().min(0).max(1),
});
export type ContactEdge = z.infer<typeof ContactEdgeSchema>;

export const InvolvesEdgeSchema = z.object({
  event_id: z.string().min(1),
  entity_id: z.string().min(1),
  role: z.enum(["actor", "target"]),
});
export type InvolvesEdge = z.infer<typeof InvolvesEdgeSchema>;

export const InZoneEdgeSchema = z.object({
  entity_id: z.string().min(1),
  zone_id: z.string().min(1),
  from_ms: z.number().int().nonnegative(),
  to_ms: z.number().int().nonnegative(),
  camera: CameraSchema,
});
export type InZoneEdge = z.infer<typeof InZoneEdgeSchema>;

export const CanonicalGraphSchema = z.object({
  cartridge: CartridgeMetadataSchema,
  entities: z.array(EntityNodeSchema),
  zones: z.array(ZoneNodeSchema),
  windows: z.array(WindowNodeSchema),
  events: z.array(EventNodeSchema),
  corrections: z.array(CorrectionNodeSchema),
  contacts: z.array(ContactEdgeSchema),
  involves: z.array(InvolvesEdgeSchema),
  in_zones: z.array(InZoneEdgeSchema),
});
export type CanonicalGraph = z.infer<typeof CanonicalGraphSchema>;

export const PresetEmbeddingSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  query_text: z.string().min(1),
  embedding: EmbeddingVectorSchema,
});
export type PresetEmbedding = z.infer<typeof PresetEmbeddingSchema>;

export const ManifestSchema = z.object({
  cartridge_id: z.string().min(1),
  video_file: z.string().min(1),
  video_sha256: z.string().min(1),
  video_size_bytes: z.number().int().nonnegative(),
  duration_ms: z.number().int().nonnegative(),
  graph_sha256: z.string().min(1),
  seed_size_bytes: z.number().int().nonnegative(),
  rl_size_bytes: z.number().int().nonnegative(),
  compression_ratio: z.number().nonnegative(),
  counts: z.object({
    entities: z.number().int().nonnegative(),
    zones: z.number().int().nonnegative(),
    windows: z.number().int().nonnegative(),
    events: z.number().int().nonnegative(),
    contacts: z.number().int().nonnegative(),
    corrections: z.number().int().nonnegative(),
  }),
  compiled_at: z.string().min(1),
});
export type Manifest = z.infer<typeof ManifestSchema>;

export const SeedEventNodeSchema = EventNodeSchema.omit({ embedding: true }).extend({
  embedding: EmbeddingVectorSchema.optional(),
});
export type SeedEventNode = z.infer<typeof SeedEventNodeSchema>;

export const SeedGraphSchema = CanonicalGraphSchema.omit({ events: true }).extend({
  events: z.array(SeedEventNodeSchema),
});
export type SeedGraph = z.infer<typeof SeedGraphSchema>;

export const SeedPayloadSchema = z.object({
  version: z.literal("1.0"),
  graph: SeedGraphSchema.optional(),
  embeddings_f16_b64: z.string().min(1).optional(),
  preset_embeddings: z.array(PresetEmbeddingSchema),
  manifest: ManifestSchema,
});
export type SeedPayload = z.infer<typeof SeedPayloadSchema>;

export const HealingAnomalySchema = z.object({
  anomaly_type: z.string().min(1),
  event_id: z.string().min(1).optional(),
  entity_id: z.string().min(1).optional(),
  description: z.string().min(1),
  resolved: z.boolean(),
});
export type HealingAnomaly = z.infer<typeof HealingAnomalySchema>;

export const HealingReportSchema = z.object({
  cartridge_id: z.string().min(1),
  passes: z.number().int().nonnegative(),
  anomalies_before: z.number().int().nonnegative(),
  anomalies_after: z.number().int().nonnegative(),
  rejected_unknown_ids: z.array(z.string()),
  anomalies: z.array(HealingAnomalySchema),
  corrections: z.array(CorrectionNodeSchema),
});
export type HealingReport = z.infer<typeof HealingReportSchema>;
