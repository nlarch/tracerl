import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CanonicalGraphSchema,
  computeSterileFromMs,
  cosineSimilarity,
  createMockEmbedder,
  extractEntityResets,
  loadRegistry,
  msToAnchoredIso,
  oracleAllContaminated,
  oracleBreaches,
  oraclePropagation,
  oracleProtocolBreaches,
  oracleSignature,
  oracleWhatIf,
  type Camera,
  type CanonicalGraph,
  type ContactEdge,
  type EventNode,
  type EventType,
  type InZoneEdge,
  type InvolvesEdge,
} from "../../packages/core/src/index.js";

const ENTITY_IDS = [
  "circulator",
  "mayo_stand",
  "scrub_nurse",
  "scalpel",
  "surgeon_main",
  "patient_site",
] as const;

interface RawFixtureEvent {
  id: string;
  type: EventType;
  t_ms: number;
  camera: Camera;
  actor: string;
  targets: string[];
  zone?: string;
  description: string;
  confidence: number;
  window_id: string;
}

const RAW_EVENTS: RawFixtureEvent[] = [
  {
    id: "ev01",
    type: "PHASE",
    t_ms: 0,
    camera: "AB",
    actor: "surgeon_main",
    targets: [],
    description: "Pre-incision room setup and sterile draping phase begins",
    confidence: 0.99,
    window_id: "toy-or-w000",
  },
  {
    id: "ev02",
    type: "ENTER_ZONE",
    t_ms: 2_000,
    camera: "B",
    actor: "circulator",
    targets: [],
    zone: "non_sterile_perimeter",
    description: "Circulator enters non-sterile perimeter near supply cart",
    confidence: 0.96,
    window_id: "toy-or-w000",
  },
  {
    id: "ev03",
    type: "DRAPE",
    t_ms: 5_000,
    camera: "A",
    actor: "scrub_nurse",
    targets: ["patient_site"],
    description: "Scrub nurse places sterile surgical drape over patient site",
    confidence: 0.98,
    window_id: "toy-or-w000",
  },
  {
    id: "ev04",
    type: "CONTACT",
    t_ms: 10_000,
    camera: "A",
    actor: "mayo_stand",
    targets: ["patient_site"],
    description: "Sterile mayo stand positioned against draped patient site prior to breach",
    confidence: 0.94,
    window_id: "toy-or-w000",
  },
  {
    id: "ev05",
    type: "PICKUP",
    t_ms: 15_000,
    camera: "B",
    actor: "scrub_nurse",
    targets: ["scalpel"],
    description: "Scrub nurse picks up sterile scalpel from tray",
    confidence: 0.95,
    window_id: "toy-or-w000",
  },
  {
    id: "ev06",
    type: "CONTACT",
    t_ms: 20_000,
    camera: "A",
    actor: "circulator",
    targets: ["mayo_stand"],
    description: "Non-sterile circulator brushes sleeve against sterile mayo stand",
    confidence: 0.97,
    window_id: "toy-or-w000",
  },
  {
    id: "ev07",
    type: "BREACH_SUSPECT",
    t_ms: 22_000,
    camera: "A",
    actor: "circulator",
    targets: ["mayo_stand"],
    description: "Suspected sterile boundary breach observed at mayo stand",
    confidence: 0.92,
    window_id: "toy-or-w000",
  },
  {
    id: "ev08",
    type: "CONTACT",
    t_ms: 30_000,
    camera: "B",
    actor: "scrub_nurse",
    targets: ["mayo_stand"],
    description: "Scrub nurse touches contaminated mayo stand surface",
    confidence: 0.95,
    window_id: "toy-or-w000",
  },
  {
    id: "ev09",
    type: "HANDOVER",
    t_ms: 40_000,
    camera: "AB",
    actor: "scrub_nurse",
    targets: ["scalpel"],
    description: "Scrub nurse hands scalpel with contaminated gloves",
    confidence: 0.96,
    window_id: "toy-or-w000",
  },
  {
    id: "ev10",
    type: "REGLOVE",
    t_ms: 45_000,
    camera: "B",
    actor: "scrub_nurse",
    targets: [],
    description: "Scrub nurse performs sterile reglove procedure",
    confidence: 0.98,
    window_id: "toy-or-w000",
  },
  {
    id: "ev11",
    type: "CONTACT",
    t_ms: 50_000,
    camera: "A",
    actor: "scalpel",
    targets: ["surgeon_main"],
    description: "Contaminated scalpel contacts primary surgeon glove without sterilization",
    confidence: 0.97,
    window_id: "toy-or-w001",
  },
  {
    id: "ev12",
    type: "PHASE",
    t_ms: 55_000,
    camera: "AB",
    actor: "surgeon_main",
    targets: [],
    description: "Primary surgical incision phase begins",
    confidence: 0.99,
    window_id: "toy-or-w001",
  },
  {
    id: "ev13",
    type: "CONTACT",
    t_ms: 60_000,
    camera: "A",
    actor: "scrub_nurse",
    targets: ["patient_site"],
    description: "Regloved scrub nurse touches patient site drape",
    confidence: 0.94,
    window_id: "toy-or-w001",
  },
  {
    id: "ev14",
    type: "PLACE",
    t_ms: 65_000,
    camera: "B",
    actor: "surgeon_main",
    targets: ["scalpel"],
    description: "Primary surgeon sets scalpel back onto tray",
    confidence: 0.93,
    window_id: "toy-or-w001",
  },
  {
    id: "ev15",
    type: "EXIT_ZONE",
    t_ms: 70_000,
    camera: "B",
    actor: "circulator",
    targets: [],
    zone: "non_sterile_perimeter",
    description: "Circulator exits operating room perimeter",
    confidence: 0.95,
    window_id: "toy-or-w001",
  },
  {
    id: "ev16",
    type: "PHASE",
    t_ms: 75_000,
    camera: "AB",
    actor: "surgeon_main",
    targets: [],
    description: "Closure and post-procedure sterility audit phase",
    confidence: 0.99,
    window_id: "toy-or-w001",
  },
];

export async function buildToyOrFixture(): Promise<{
  graph: CanonicalGraph;
  expected: Record<string, unknown>;
}> {
  const registryPath = resolve(import.meta.dirname, "../../registry/mmor-or.yaml");
  const registry = loadRegistry(registryPath);
  const embedder = createMockEmbedder();

  const involves: InvolvesEdge[] = [];
  const contacts: ContactEdge[] = [];
  const inZones: InZoneEdge[] = [];

  for (const ev of RAW_EVENTS) {
    involves.push({ event_id: ev.id, entity_id: ev.actor, role: "actor" });
    for (const target of ev.targets) {
      involves.push({ event_id: ev.id, entity_id: target, role: "target" });
    }

    if (ev.type === "CONTACT" || ev.type === "HANDOVER") {
      for (const target of ev.targets) {
        contacts.push({
          from: ev.actor,
          to: target,
          t_ms: ev.t_ms,
          event_id: ev.id,
          camera: ev.camera,
          confidence: ev.confidence,
        });
      }
      if (ev.type === "HANDOVER" && ev.targets.length > 1) {
        for (let i = 0; i < ev.targets.length; i++) {
          for (let j = i + 1; j < ev.targets.length; j++) {
            const ti = ev.targets[i];
            const tj = ev.targets[j];
            if (ti && tj) {
              contacts.push({
                from: ti,
                to: tj,
                t_ms: ev.t_ms,
                event_id: ev.id,
                camera: ev.camera,
                confidence: ev.confidence,
              });
            }
          }
        }
      }
    }

    if (ev.type === "ENTER_ZONE" && ev.zone) {
      inZones.push({
        entity_id: ev.actor,
        zone_id: ev.zone,
        from_ms: ev.t_ms,
        to_ms: 70_000,
        camera: ev.camera,
      });
    }
  }

  const embeddings = await embedder.embedBatch(RAW_EVENTS.map((e) => e.description));
  const eventNodes: EventNode[] = RAW_EVENTS.map((ev, idx) => {
    const vec = embeddings[idx];
    if (!vec) {
      throw new Error(`Missing embedding for ${ev.id}`);
    }
    return {
      id: ev.id,
      type: ev.type,
      t_ms: ev.t_ms,
      at: msToAnchoredIso(ev.t_ms),
      seq: idx + 1,
      camera: ev.camera,
      description: ev.description,
      confidence: ev.confidence,
      embedding: vec,
      source: "vlm",
      window_id: ev.window_id,
    };
  });

  const resetMap = extractEntityResets(eventNodes, involves);
  const drapeByEntity = new Map<string, number[]>();
  for (const ev of eventNodes) {
    if (ev.type !== "DRAPE") continue;
    for (const inv of involves) {
      if (inv.event_id === ev.id && inv.role === "target") {
        const list = drapeByEntity.get(inv.entity_id) ?? [];
        list.push(ev.t_ms);
        drapeByEntity.set(inv.entity_id, list);
      }
    }
  }

  const entities = ENTITY_IDS.map((id) => {
    const reg = registry.entities.find((e) => e.id === id);
    if (!reg) {
      throw new Error(`Entity "${id}" missing from registry`);
    }
    const sterileFrom = computeSterileFromMs(reg.sterile_policy, drapeByEntity.get(id) ?? []);
    return {
      id: reg.id,
      kind: reg.kind,
      role: reg.role,
      visual_signature: reg.visual_signature,
      sterile_field: sterileFrom !== null,
      sterile_from_ms: sterileFrom,
      reset_ms: resetMap.get(id) ?? [],
    };
  });

  const graph = CanonicalGraphSchema.parse({
    cartridge: {
      id: "toy-or",
      video_file: "toy-or-synthetic.mp4",
      video_sha256: "0000000000000000000000000000000000000000000000000000000000000000",
      duration_ms: 80_000,
      fps: 1,
      compiler_version: "0.1.0",
      vlm_model: "synthetic-deterministic",
      prompt_hash: "toy-or-v1",
      registry_version: registry.version,
      compiled_at: "2026-12-07T00:00:00.000Z",
      healing_fixes_count: 0,
    },
    entities,
    zones: registry.zones.map((z) => ({ id: z.id, sterile: z.sterile })),
    windows: [
      {
        id: "toy-or-w000",
        t_start_ms: 0,
        t_end_ms: 45_000,
        caption: "Draping, circulator breach at mayo stand, handover, and reglove",
      },
      {
        id: "toy-or-w001",
        t_start_ms: 45_000,
        t_end_ms: 80_000,
        caption: "Scalpel critical contact with surgeon_main and post-reglove patient drape touch",
      },
    ],
    events: eventNodes,
    corrections: [],
    contacts,
    involves,
    in_zones: inZones,
  });

  const q0 = oracleBreaches(graph);
  const q1 = oraclePropagation(graph, { sourceEntity: "mayo_stand", t0: 20_000 });
  const q1All = oracleAllContaminated(graph);

  const q2QueryText = "circulator brushes unsterile sleeve against sterile mayo stand";
  const q2Vec = await embedder.embed(q2QueryText);
  const q2Ranked = graph.events
    .map((ev) => ({
      event_id: ev.id,
      score: Number(cosineSimilarity(q2Vec, ev.embedding).toFixed(6)),
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.event_id.localeCompare(b.event_id)));

  const q3 = oracleProtocolBreaches(graph, {
    entity: "scalpel",
    t_contaminated: 40_000,
  });
  const q4CutBreach = oracleWhatIf(graph, { cut: ["ev06"] });
  const q4VirtualReset = oracleWhatIf(graph, {
    virtualResets: [{ entity: "scalpel", t_ms: 45_000 }],
  });
  const q5 = oracleSignature(graph);

  const expected = {
    fixture: "toy-or",
    counts: {
      entities: graph.entities.length,
      events: graph.events.length,
      contacts: graph.contacts.length,
    },
    q0_breaches: q0,
    q1_propagation_from_mayo_stand: q1,
    q1_all_contaminated: q1All,
    q2_preset_top_match: {
      query_text: q2QueryText,
      top_event_id: q2Ranked[0]?.event_id ?? null,
    },
    q3_protocol_breaches_scalpel: q3,
    q4_whatif_cut_ev06: q4CutBreach,
    q4_whatif_virtual_reset_scalpel_45000: q4VirtualReset,
    q5_signature: q5,
  };

  return { graph, expected };
}

const isCliEntry =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(import.meta.filename);

if (isCliEntry) {
  buildToyOrFixture()
    .then(({ graph, expected }) => {
      const dir = import.meta.dirname;
      writeFileSync(resolve(dir, "graph.json"), `${JSON.stringify(graph, null, 2)}\n`, "utf8");
      writeFileSync(
        resolve(dir, "expected.json"),
        `${JSON.stringify(expected, null, 2)}\n`,
        "utf8",
      );
      console.log(
        `Generated fixtures/toy-or/graph.json (${graph.events.length} events, ${graph.entities.length} entities) and expected.json.`,
      );
    })
    .catch((err: unknown) => {
      console.error("Failed to generate toy-or fixture:", err);
      process.exit(1);
    });
}
