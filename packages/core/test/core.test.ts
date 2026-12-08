import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CanonicalGraphSchema,
  EMBEDDING_DIM,
  HealingReportSchema,
  ManifestSchema,
  SeedPayloadSchema,
  VlmWindowOutputSchema,
  assertKnownEntity,
  assertKnownZone,
  classifyBoundaryInteraction,
  computeSterileFromMs,
  cosineSimilarity,
  createEmbedder,
  createMockEmbedder,
  detectPostopStartMs,
  extractEntityResets,
  hasResetBetween,
  isBreachContact,
  isKnownEntity,
  isPassiveResetDescription,
  isSterileAt,
  loadRegistry,
  mergeVirtualResets,
  msToAnchoredIso,
  shouldRemapToMakoConsole,
  oracleAllContaminated,
  oracleBreaches,
  oraclePropagation,
  oracleProtocolBreaches,
  oracleSignature,
  oracleWhatIf,
  parseRegistryYaml,
  type CanonicalGraph,
} from "../src/index.js";

const REGISTRY_PATH = resolve(import.meta.dirname, "../../../registry/mmor-or.yaml");

function zeroVec(): number[] {
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  vec[0] = 1;
  return vec;
}

function buildMinimalGraph(overrides: Partial<CanonicalGraph> = {}): CanonicalGraph {
  return CanonicalGraphSchema.parse({
    cartridge: {
      id: "unit-test",
      video_file: "unit.mp4",
      video_sha256: "deadbeef",
      duration_ms: 100_000,
      fps: 1,
      compiler_version: "0.1.0",
      vlm_model: "mock",
      prompt_hash: "p1",
      registry_version: "0.1.0",
      compiled_at: "2026-12-07T00:00:00.000Z",
      healing_fixes_count: 0,
    },
    entities: [
      {
        id: "circulator",
        kind: "Actor",
        role: "Circulator",
        visual_signature: "Non-sterile",
        sterile_field: false,
        sterile_from_ms: null,
        reset_ms: [],
      },
      {
        id: "mayo_stand",
        kind: "Equipment",
        role: "Mayo stand",
        visual_signature: "Blue drape",
        sterile_field: true,
        sterile_from_ms: 0,
        reset_ms: [],
      },
      {
        id: "scalpel",
        kind: "Instrument",
        role: "Scalpel",
        visual_signature: "Blade",
        sterile_field: true,
        sterile_from_ms: 0,
        reset_ms: [],
      },
      {
        id: "patient_site",
        kind: "Equipment",
        role: "Patient site",
        visual_signature: "Draped site",
        sterile_field: true,
        sterile_from_ms: 5_000,
        reset_ms: [5_000],
      },
    ],
    zones: [{ id: "sterile_field_zone", sterile: true }],
    windows: [{ id: "w000", t_start_ms: 0, t_end_ms: 60_000, caption: "test window" }],
    events: [
      {
        id: "ev1",
        type: "CONTACT",
        t_ms: 10_000,
        at: msToAnchoredIso(10_000),
        seq: 1,
        camera: "A",
        description: "Circulator touches mayo stand",
        confidence: 0.95,
        embedding: zeroVec(),
        source: "vlm",
        window_id: "w000",
      },
      {
        id: "ev2",
        type: "CONTACT",
        t_ms: 10_000,
        at: msToAnchoredIso(10_000),
        seq: 2,
        camera: "A",
        description: "Mayo stand touches scalpel at exact same timestamp",
        confidence: 0.92,
        embedding: zeroVec(),
        source: "vlm",
        window_id: "w000",
      },
      {
        id: "ev3",
        type: "CONTACT",
        t_ms: 20_000,
        at: msToAnchoredIso(20_000),
        seq: 3,
        camera: "B",
        description: "Scalpel contacts patient site",
        confidence: 0.96,
        embedding: zeroVec(),
        source: "vlm",
        window_id: "w000",
      },
    ],
    corrections: [],
    contacts: [
      {
        from: "circulator",
        to: "mayo_stand",
        t_ms: 10_000,
        event_id: "ev1",
        camera: "A",
        confidence: 0.95,
      },
      {
        from: "mayo_stand",
        to: "scalpel",
        t_ms: 10_000,
        event_id: "ev2",
        camera: "A",
        confidence: 0.92,
      },
      {
        from: "scalpel",
        to: "patient_site",
        t_ms: 20_000,
        event_id: "ev3",
        camera: "B",
        confidence: 0.96,
      },
    ],
    involves: [],
    in_zones: [],
    ...overrides,
  });
}

describe("packages/core registry & schemas (T0.4)", () => {
  it("loads and validates registry/mmor-or.yaml", () => {
    const registry = loadRegistry(REGISTRY_PATH);
    expect(registry.domain).toBe("mmor-robotic-orthopedic-surgery");
    expect(isKnownEntity(registry, "circulator")).toBe(true);
    expect(isKnownEntity(registry, "patient_site")).toBe(true);
    expect(isKnownEntity(registry, "ghost_robot")).toBe(false);
    expect(assertKnownEntity(registry, "surgeon_main").sterile_policy).toBe("always_sterile");
    expect(assertKnownZone(registry, "sterile_field_zone").sterile).toBe(true);
    expect(() => assertKnownEntity(registry, "unknown_actor")).toThrow(/Unknown entity ID/);
    expect(() => assertKnownZone(registry, "unknown_zone")).toThrow(/Unknown zone ID/);
  });

  it("rejects duplicate IDs in registry YAML", () => {
    const dupYaml = `
version: "0.1.0"
domain: "test"
zones:
  - id: z1
    sterile: true
entities:
  - id: e1
    kind: Actor
    role: A
    visual_signature: V
    sterile_policy: always_sterile
  - id: e1
    kind: Actor
    role: B
    visual_signature: V2
    sterile_policy: never_sterile
`;
    expect(() => parseRegistryYaml(dupYaml)).toThrow(/Duplicate entity ID/);
  });

  it("validates VlmWindowOutput, SeedPayload, Manifest, and HealingReport Zod contracts", () => {
    const vlm = VlmWindowOutputSchema.parse({
      window_id: "038-w000",
      t_start_ms: 0,
      t_end_ms: 60_000,
      caption: "Prep phase",
      events: [
        {
          type: "CONTACT",
          t_ms: 12_000,
          camera: "A",
          actor: "circulator",
          targets: ["mayo_stand"],
          description: "Circulator bumps mayo stand",
          confidence: 0.9,
        },
      ],
    });
    expect(vlm.events).toHaveLength(1);

    const manifest = ManifestSchema.parse({
      cartridge_id: "038",
      video_file: "038.mp4",
      video_sha256: "abc",
      video_size_bytes: 1000,
      duration_ms: 60_000,
      graph_sha256: "def",
      seed_size_bytes: 500,
      rl_size_bytes: 400,
      compression_ratio: 2.0,
      counts: {
        entities: 6,
        zones: 2,
        windows: 1,
        events: 1,
        contacts: 1,
        corrections: 0,
      },
      compiled_at: "2026-12-07T00:00:00.000Z",
    });

    const seed = SeedPayloadSchema.parse({
      version: "1.0",
      preset_embeddings: [
        {
          id: "p1",
          label: "Breach",
          query_text: "circulator touches mayo stand",
          embedding: zeroVec(),
        },
      ],
      manifest,
    });
    expect(seed.preset_embeddings[0]?.embedding).toHaveLength(EMBEDDING_DIM);

    const report = HealingReportSchema.parse({
      cartridge_id: "038",
      passes: 1,
      anomalies_before: 2,
      anomalies_after: 0,
      rejected_unknown_ids: ["unknown_person"],
      anomalies: [],
      corrections: [],
    });
    expect(report.rejected_unknown_ids).toEqual(["unknown_person"]);
  });
});

describe("packages/core sterility rules & mock embedder (T0.4)", () => {
  it("computes sterile_from_ms, breach contacts, and reset boundaries", () => {
    expect(computeSterileFromMs("always_sterile", [])).toBe(0);
    expect(computeSterileFromMs("never_sterile", [5_000])).toBeNull();
    expect(computeSterileFromMs("after_event:DRAPE", [])).toBeNull();
    expect(computeSterileFromMs("after_event:DRAPE", [15_000, 8_000])).toBe(8_000);

    expect(isSterileAt({ sterile_from_ms: 8_000 }, 7_999)).toBe(false);
    expect(isSterileAt({ sterile_from_ms: 8_000 }, 8_000)).toBe(true);

    expect(
      isBreachContact({ sterile_from_ms: null }, { sterile_from_ms: 0 }, 1_000),
    ).toEqual({
      breach: true,
      nonSterileSide: "a",
      sterileSide: "b",
    });
    expect(
      isBreachContact({ sterile_from_ms: 0 }, { sterile_from_ms: 0 }, 1_000),
    ).toEqual({
      breach: false,
    });

    expect(hasResetBetween([5_000, 10_000], 5_000, 10_000)).toBe(false);
    expect(hasResetBetween([5_000, 7_500], 5_000, 10_000)).toBe(true);
    expect(mergeVirtualResets([5_000], [{ entity: "scalpel", t_ms: 8_000 }], "scalpel")).toEqual([
      5_000,
      8_000,
    ]);

    const resets = extractEntityResets(
      [
        { id: "r1", type: "REGLOVE", t_ms: 30_000 },
        { id: "r2", type: "CONTACT", t_ms: 20_000 },
        { id: "r3", type: "DRAPE", t_ms: 5_000 },
      ],
      [
        { event_id: "r1", entity_id: "scrub_nurse", role: "actor" },
        { event_id: "r2", entity_id: "scrub_nurse", role: "actor" },
        { event_id: "r3", entity_id: "patient_site", role: "target" },
      ],
    );
    expect(resets.get("scrub_nurse")).toEqual([30_000]);
    expect(resets.get("patient_site")).toEqual([5_000]);
  });

  it("produces deterministic 384-dim unit-norm offline mock embeddings", async () => {
    const embedder = createMockEmbedder();
    expect(embedder.mode).toBe("mock");
    expect(createEmbedder().mode).toBe("mock");

    const v1 = await embedder.embed("circulator touches sterile mayo stand drape");
    const v2 = await embedder.embed("circulator touches sterile mayo stand drape");
    const vRelated = await embedder.embed("sterile mayo stand touched by circulator");
    const vUnrelated = await embedder.embed("anesthesia ventilator monitor calibration");

    expect(v1).toHaveLength(EMBEDDING_DIM);
    expect(v1).toEqual(v2);

    const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
    expect(norm).toBeCloseTo(1, 6);
    expect(cosineSimilarity(v1, vRelated)).toBeGreaterThan(cosineSimilarity(v1, vUnrelated));
  });
});

describe("packages/core oracle edge-case regressions (T0.4)", () => {
  it("propagates across equal timestamps (t1 === t2) and respects exact-boundary resets", () => {
    // Regression 1: equal timestamps ev1(t=10000) -> ev2(t=10000) -> ev3(t=20000)
    // AND a reset at exact boundary t=10000 on mayo_stand must NOT block t=10000 -> t=10000
    const graph = buildMinimalGraph();
    const mayo = graph.entities.find((e) => e.id === "mayo_stand");
    if (!mayo) throw new Error("missing mayo_stand");
    mayo.reset_ms = [10_000];

    const breaches = oracleBreaches(graph);
    expect(breaches).toHaveLength(1);
    expect(breaches[0]?.event_id).toBe("ev1");

    const prop = oraclePropagation(graph, {
      sourceEntity: "mayo_stand",
      t0: 10_000,
    });
    expect(prop).toEqual([
      { entity: "scalpel", contaminated_at_ms: 10_000, witness_chain: ["ev2"] },
      { entity: "patient_site", contaminated_at_ms: 20_000, witness_chain: ["ev2", "ev3"] },
    ]);

    // Exact boundary reset on scalpel at t=10_000 or t=20_000 is NOT strictly between (10_000 < rt < 20_000)
    const boundaryReset = oracleProtocolBreaches(graph, {
      entity: "scalpel",
      t_contaminated: 10_000,
      virtualResets: [
        { entity: "scalpel", t_ms: 10_000 },
        { entity: "scalpel", t_ms: 20_000 },
      ],
    });
    expect(boundaryReset).toHaveLength(1);

    // Strictly interior reset at t=15_000 blocks the protocol breach
    const interiorReset = oracleProtocolBreaches(graph, {
      entity: "scalpel",
      t_contaminated: 10_000,
      virtualResets: [{ entity: "scalpel", t_ms: 15_000 }],
    });
    expect(interiorReset).toHaveLength(0);
  });

  it("handles re-contamination in a later reset epoch and rejects unknown entities", () => {
    // Regression 2: scalpel contaminated at 10s, sterilized at 15s (blocks 20s contact),
    // then re-contaminated by a new breach at 25s -> contacts patient_site at 30s!
    const graph = buildMinimalGraph({
      entities: [
        {
          id: "circulator",
          kind: "Actor",
          role: "Circulator",
          visual_signature: "Non-sterile",
          sterile_field: false,
          sterile_from_ms: null,
          reset_ms: [],
        },
        {
          id: "scalpel",
          kind: "Instrument",
          role: "Scalpel",
          visual_signature: "Blade",
          sterile_field: true,
          sterile_from_ms: 0,
          reset_ms: [15_000],
        },
        {
          id: "mayo_stand",
          kind: "Equipment",
          role: "Mayo stand",
          visual_signature: "Blue drape",
          sterile_field: true,
          sterile_from_ms: 0,
          reset_ms: [],
        },
        {
          id: "patient_site",
          kind: "Equipment",
          role: "Patient site",
          visual_signature: "Draped site",
          sterile_field: true,
          sterile_from_ms: 0,
          reset_ms: [],
        },
      ],
      contacts: [
        { from: "circulator", to: "mayo_stand", t_ms: 10_000, event_id: "ev1", camera: "A", confidence: 0.9 },
        { from: "mayo_stand", to: "scalpel", t_ms: 10_000, event_id: "ev2", camera: "A", confidence: 0.9 },
        // Blocked by scalpel's reset at 15_000:
        { from: "scalpel", to: "patient_site", t_ms: 20_000, event_id: "ev3", camera: "B", confidence: 0.9 },
        // Re-contamination of scalpel AFTER reset at 15_000:
        { from: "mayo_stand", to: "scalpel", t_ms: 25_000, event_id: "ev4", camera: "A", confidence: 0.9 },
        { from: "scalpel", to: "patient_site", t_ms: 30_000, event_id: "ev5", camera: "B", confidence: 0.9 },
      ],
    });

    const allContaminated = oracleAllContaminated(graph);
    expect(allContaminated).toEqual([
      { entity: "mayo_stand", contaminated_at_ms: 10_000, witness_chain: ["ev1"] },
      { entity: "scalpel", contaminated_at_ms: 10_000, witness_chain: ["ev1", "ev2"] },
      {
        entity: "patient_site",
        contaminated_at_ms: 30_000,
        witness_chain: ["ev1", "ev4", "ev5"],
      },
    ]);

    // What-If cutting ev1 does not mutate graph
    const beforeSnapshot = JSON.stringify(graph);
    const whatIf = oracleWhatIf(graph, { cut: ["ev1"] });
    expect(whatIf.entities_saved).toEqual(["mayo_stand", "patient_site", "scalpel"]);
    expect(whatIf.protocol_breaches_prevented).toBe(1);
    expect(JSON.stringify(graph)).toBe(beforeSnapshot);

    const sig = oracleSignature(graph);
    expect(sig.breach_count).toBe(1);
    expect(sig.total_resets).toBe(1);

    // Reject unknown entities in graph contacts
    const badGraph = buildMinimalGraph({
      contacts: [
        { from: "circulator", to: "unregistered_tool", t_ms: 10_000, event_id: "ev_bad", camera: "A", confidence: 0.9 },
      ],
    });
    expect(() => oracleBreaches(badGraph)).toThrow(/unknown entity "unregistered_tool"/);
    expect(() =>
      oraclePropagation(graph, { sourceEntity: "nonexistent", t0: 0 }),
    ).toThrow(/Unknown sourceEntity/);
  });

  it("separates real sterile breaches from routine perimeter/console/postop interactions and passive DRAPE statuses", () => {
    expect(isPassiveResetDescription("The Mako robotic arm is covered in its sterile protective drape.")).toBe(true);
    expect(isPassiveResetDescription("Patient site remains draped in sterile surgical drapes.")).toBe(true);
    expect(isPassiveResetDescription("The scrub nurse removes her sterile gown and gloves.")).toBe(true);
    expect(isPassiveResetDescription("Scrub nurse begins sterile draping of the Mako robotic arm.")).toBe(false);

    expect(shouldRemapToMakoConsole("The non-sterile circulator touches the Mako robot console screen.")).toBe(true);
    expect(shouldRemapToMakoConsole("The non-sterile circulator touches the draped Mako robot, posing a potential sterile field breach.")).toBe(false);

    expect(
      detectPostopStartMs([
        { type: "PHASE", t_ms: 60_000, description: "Preparation phase" },
        { type: "PHASE", t_ms: 2_262_000, description: "The surgical phase transitions to postoperative as the patient is undraped." },
      ]),
    ).toBe(2_262_000);

    expect(
      classifyBoundaryInteraction({
        eventType: "BREACH_SUSPECT",
        description: "The non-sterile circulator touches the draped Mako robot, posing a potential sterile field breach.",
        nonSterileId: "circulator",
        sterileId: "mako_robot",
        nonSterilePolicy: "never_sterile",
        t_ms: 2_053_000,
        postopStartMs: 2_261_000,
      }),
    ).toBe("physical_contact");

    expect(
      classifyBoundaryInteraction({
        eventType: "CONTACT",
        description: "The non-sterile circulating nurse secures the back of the main surgeon's gown",
        nonSterileId: "circulator",
        sterileId: "surgeon_main",
        nonSterilePolicy: "never_sterile",
        t_ms: 655_000,
        postopStartMs: 2_261_000,
      }),
    ).toBe("aseptic_assist");

    expect(
      classifyBoundaryInteraction({
        eventType: "CONTACT",
        description: "Circulator walks near the instrument table area.",
        nonSterileId: "circulator",
        sterileId: "mayo_stand",
        nonSterilePolicy: "never_sterile",
        t_ms: 1_000_000,
        postopStartMs: null,
      }),
    ).toBe("proximity");

    expect(
      classifyBoundaryInteraction({
        eventType: "CONTACT",
        description: "The circulator assists in removing the sterile drapes from the patient.",
        nonSterileId: "circulator",
        sterileId: "patient_site",
        nonSterilePolicy: "never_sterile",
        t_ms: 2_261_000,
        postopStartMs: 2_261_000,
      }),
    ).toBe("postop_undraping");
  });
});
