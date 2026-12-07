/**
 * SYNTHETIC 1-hour operating-room cartridge generator ("sim-1h"), for UI and
 * performance work at the scale of the real MM-OR surgeries (47–62 min,
 * 300–2,000 events) BEFORE the real cartridges land. Hand-written rules, NOT
 * derived from MM-OR (no video, no annotations).
 *
 * Output is a `@v2r/core` CanonicalGraph (registry ids, DRAPE-driven sterility,
 * core reset extraction, :Correction nodes) that is then exported by the
 * backend's own `exportSeed` (embeddings packed in `embeddings_f16_b64`), so it
 * exercises exactly the same seed contract as `cartridges/<id>/scene.seed.json`.
 * Node only (imports @v2r/core).
 */
import {
  computeSterileFromMs,
  createMockEmbedder,
  exportSeed,
  extractEntityResets,
  loadRegistry,
  msToAnchoredIso,
  type CanonicalGraph,
  type CorrectionNode,
  type EventNode,
  type EventType,
  type HealingReport,
  type InvolvesEdge,
  type Manifest,
  type SeedPayload,
} from "@v2r/core/pure";

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StressOptions {
  id?: string;
  durationMs?: number;
  /** Approximate number of physical-contact events (each yields 1–2 CONTACT edges). */
  contactEvents?: number;
  /** Number of non-sterile → sterile contacts to inject (breach origins). */
  breaches?: number;
  seed?: number;
}

type Draft = { type: EventType; t_ms: number; camera: "A" | "B" | "AB"; actor: string; targets: string[]; description: string; confidence: number; contacts: [string, string][] };

const STERILE_ACTORS = ["surgeon_main", "surgeon_assist", "scrub_nurse"];
const INSTRUMENTS = ["scalpel", "saw_handpiece", "drill", "retractor", "implant_tray", "suction_tube"];
const SURFACES = ["mayo_stand", "instrument_table", "patient_site", "mako_robot"];
const NON_STERILE = ["circulator", "anesthesiologist"];
const PHASES = ["patient positioning", "draping", "incision and exposure", "robotic registration", "bone preparation", "implant trial", "final implant", "closure"];

const human = (id: string): string => id.replace(/_/g, " ");

/** Builds the canonical graph + healing report (deterministic for a given seed). */
export async function buildStressGraph(registryPath: string, opts: StressOptions = {}): Promise<{ graph: CanonicalGraph; report: HealingReport }> {
  const id = opts.id ?? "sim-1h";
  const duration = opts.durationMs ?? 3_540_000;
  const nContacts = opts.contactEvents ?? 900;
  const nBreaches = opts.breaches ?? 6;
  const rng = mulberry32(opts.seed ?? 38);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)] as T;
  const registry = loadRegistry(registryPath);
  const known = new Set(registry.entities.map((e) => e.id));
  const ok = (...ids: string[]): boolean => ids.every((x) => known.has(x));

  const drafts: Draft[] = [];
  PHASES.forEach((p, i) =>
    drafts.push({ type: "PHASE", t_ms: Math.round((i * duration) / PHASES.length) + 5000, camera: "AB", actor: "surgeon_main", targets: [], description: `Phase: ${p}`, confidence: 0.97, contacts: [] }),
  );
  // Draping early in the case.
  for (const [k, target] of ["patient_site", "mako_robot", "c_arm"].entries()) {
    if (!ok(target)) continue;
    drafts.push({ type: "DRAPE", t_ms: 240_000 + k * 60_000, camera: k === 0 ? "A" : "AB", actor: "scrub_nurse", targets: [target], description: `Scrub nurse drapes the ${human(target)} with a sterile cover`, confidence: 0.93, contacts: [] });
  }
  const tAfterDrape = 480_000;
  // Routine sterile-side activity.
  for (let i = 0; i < nContacts; i++) {
    const t = tAfterDrape + Math.floor(rng() * (duration - tAfterDrape - 10_000));
    const actor = pick(STERILE_ACTORS);
    const r = rng();
    if (r < 0.35) {
      const inst = pick(INSTRUMENTS);
      const surf = pick(["mayo_stand", "instrument_table"]);
      drafts.push({ type: "PICKUP", t_ms: t, camera: surf === "instrument_table" ? "B" : "A", actor, targets: [inst], description: `${human(actor)} picks up the ${human(inst)} from the ${human(surf)}`, confidence: 0.7 + rng() * 0.29, contacts: [[actor, inst], [inst, surf]] });
    } else if (r < 0.55) {
      const inst = pick(INSTRUMENTS);
      const to = pick(STERILE_ACTORS.filter((a) => a !== actor));
      drafts.push({ type: "HANDOVER", t_ms: t, camera: "AB", actor, targets: [to, inst], description: `${human(actor)} hands the ${human(inst)} to the ${human(to)}`, confidence: 0.7 + rng() * 0.29, contacts: [[actor, to], [to, inst]] });
    } else if (r < 0.75) {
      const inst = pick(INSTRUMENTS);
      drafts.push({ type: "CONTACT", t_ms: t, camera: "A", actor, targets: [inst, "patient_site"], description: `${human(actor)} works on the patient surgical site with the ${human(inst)}`, confidence: 0.7 + rng() * 0.29, contacts: [[actor, inst], [inst, "patient_site"]] });
    } else if (r < 0.88) {
      const inst = pick(INSTRUMENTS);
      const surf = pick(["mayo_stand", "instrument_table"]);
      drafts.push({ type: "PLACE", t_ms: t, camera: "B", actor, targets: [inst, surf], description: `${human(actor)} places the ${human(inst)} back on the ${human(surf)}`, confidence: 0.7 + rng() * 0.29, contacts: [[inst, surf]] });
    } else if (r < 0.93) {
      drafts.push({ type: "CONTACT", t_ms: t, camera: "A", actor, targets: ["mako_robot"], description: `${human(actor)} guides the draped Mako robotic arm`, confidence: 0.7 + rng() * 0.29, contacts: [[actor, "mako_robot"]] });
    } else if (r < 0.97) {
      drafts.push({ type: "REGLOVE", t_ms: t, camera: "A", actor, targets: [], description: `${human(actor)} changes gloves (sterile reglove)`, confidence: 0.85 + rng() * 0.14, contacts: [] });
    } else {
      const inst = pick(INSTRUMENTS);
      drafts.push({ type: "REPLACE", t_ms: t, camera: "B", actor: "scrub_nurse", targets: [inst], description: `Scrub nurse swaps the ${human(inst)} for a fresh sterile one`, confidence: 0.85 + rng() * 0.14, contacts: [] });
    }
  }
  // Non-sterile perimeter activity (no contact with the sterile field).
  for (let i = 0; i < Math.round(nContacts / 6); i++) {
    const a = pick(NON_STERILE);
    drafts.push({ type: rng() < 0.5 ? "ENTER_ZONE" : "EXIT_ZONE", t_ms: Math.floor(rng() * duration), camera: "B", actor: a, targets: [], description: `${human(a)} moves along the non-sterile perimeter`, confidence: 0.8, contacts: [] });
  }
  // Breach origins: a non-sterile actor touches a sterile surface, then a suspect flag.
  for (let i = 0; i < nBreaches; i++) {
    const t = tAfterDrape + Math.floor(((i + 0.3 + rng() * 0.4) * (duration - tAfterDrape)) / nBreaches);
    const a = pick(NON_STERILE);
    const s = pick(SURFACES.filter((x) => x !== "patient_site"));
    drafts.push({ type: "CONTACT", t_ms: t, camera: "B", actor: a, targets: [s], description: `${human(a)} touches the sterile ${human(s)} with a non-sterile sleeve`, confidence: 0.62 + rng() * 0.3, contacts: [[a, s]] });
    drafts.push({ type: "BREACH_SUSPECT", t_ms: t + 1000, camera: "B", actor: a, targets: [s], description: `Suspected sterility breach at the ${human(s)}`, confidence: 0.8, contacts: [] });
  }

  const valid = drafts.filter((d) => ok(d.actor, ...d.targets, ...d.contacts.flat())).sort((x, y) => x.t_ms - y.t_ms);
  const embedder = createMockEmbedder();
  const vectors = await embedder.embedBatch(valid.map((d) => d.description));

  const windows: CanonicalGraph["windows"] = [];
  for (let s = 0, n = 0; s < duration; s += 45_000, n++) {
    const end = Math.min(s + 60_000, duration);
    const inside = valid.filter((d) => d.t_ms >= s && d.t_ms < end).slice(0, 3).map((d) => d.description);
    windows.push({ id: `${id}-w${String(n).padStart(3, "0")}`, t_start_ms: s, t_end_ms: end, caption: inside.length > 0 ? inside.join(". ") : "Quiet period" });
  }
  const windowFor = (t: number): string => windows[Math.min(windows.length - 1, Math.floor(t / 45_000))]?.id ?? `${id}-w000`;

  const events: EventNode[] = valid.map((d, i) => ({
    id: `${id}-e${String(i).padStart(4, "0")}`,
    type: d.type,
    t_ms: d.t_ms,
    at: msToAnchoredIso(d.t_ms),
    seq: i,
    camera: d.camera,
    description: d.description,
    confidence: Number(d.confidence.toFixed(3)),
    embedding: vectors[i] ?? [],
    source: "vlm",
    window_id: windowFor(d.t_ms),
  }));
  const involves: InvolvesEdge[] = valid.flatMap((d, i) => {
    const ev = events[i]?.id ?? "";
    return [{ event_id: ev, entity_id: d.actor, role: "actor" as const }, ...d.targets.map((t) => ({ event_id: ev, entity_id: t, role: "target" as const }))];
  });
  const contacts = valid.flatMap((d, i) =>
    d.contacts.map(([from, to]) => ({ from, to, t_ms: d.t_ms, event_id: events[i]?.id ?? "", camera: d.camera, confidence: events[i]?.confidence ?? 0.9 })),
  );

  // Self-healing stand-in: a few low-confidence events get a deterministic timestamp/label fix.
  const corrections: CorrectionNode[] = [];
  events
    .filter((e) => e.type !== "PHASE" && e.confidence < 0.74)
    .slice(0, 7)
    .forEach((e, k) => {
      corrections.push({
        id: `${id}-fix${k}`,
        anomaly_type: k % 2 === 0 ? "temporal_inversion" : "actor_ubiquity",
        pass: 1 + (k % 2),
        before: { confidence: e.confidence },
        after: { confidence: 0.75 },
        rationale: k % 2 === 0 ? "Timestamp re-aligned with the overlapping window" : "Actor seen on both cameras at once: merged to one identity",
        target_event_id: e.id,
      });
      e.source = "healed";
      e.confidence = 0.75;
    });

  const drapeTs = new Map<string, number[]>();
  for (const [i, d] of valid.entries()) if (d.type === "DRAPE") for (const t of d.targets) drapeTs.set(t, [...(drapeTs.get(t) ?? []), events[i]?.t_ms ?? 0]);
  const resets = extractEntityResets(events, involves);
  const entities = registry.entities.map((e) => {
    const sterile_from_ms = computeSterileFromMs(e.sterile_policy, drapeTs.get(e.id) ?? []);
    return {
      id: e.id,
      kind: e.kind,
      role: e.role,
      visual_signature: e.visual_signature,
      sterile_field: e.sterile_policy !== "never_sterile",
      sterile_from_ms,
      reset_ms: resets.get(e.id) ?? [], // same rule as packages/compiler/src/merge.ts
    };
  });

  const graph: CanonicalGraph = {
    cartridge: {
      id,
      video_file: `${id}-synthetic.mp4`,
      video_sha256: "synthetic-no-video",
      duration_ms: duration,
      fps: 1,
      compiler_version: "web-stress-fixture",
      vlm_model: "synthetic-deterministic",
      prompt_hash: "synthetic",
      registry_version: registry.version,
      compiled_at: "2026-12-07T00:00:00.000Z",
      healing_fixes_count: corrections.length,
    },
    entities,
    zones: registry.zones.map((z) => ({ id: z.id, sterile: z.sterile })),
    windows,
    events,
    corrections,
    contacts,
    involves,
    in_zones: [],
  };
  const report: HealingReport = {
    cartridge_id: id,
    passes: 2,
    anomalies_before: corrections.length + 2,
    anomalies_after: 2,
    rejected_unknown_ids: [],
    anomalies: corrections.map((c) => ({ anomaly_type: c.anomaly_type, event_id: c.target_event_id, description: c.rationale, resolved: true })),
    corrections,
  };
  return { graph, report };
}

/** Same graph, exported through the BACKEND `exportSeed` (scene.seed.json + manifest.json contract). */
export async function buildStressCartridge(
  registryPath: string,
  opts: StressOptions = {},
): Promise<{ seed: SeedPayload; manifest: Manifest; report: HealingReport }> {
  const { graph, report } = await buildStressGraph(registryPath, opts);
  const { seed, manifest } = await exportSeed(graph, { rlSizeBytes: 0, videoSizeBytes: 0 });
  return { seed, manifest, report };
}
