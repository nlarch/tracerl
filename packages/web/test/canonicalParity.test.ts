/**
 * Strict parity: the web WASM pipeline (src/queries/cypher.ts + the ADR-001
 * frontier driver src/domain/propagate.ts) === the CANONICAL backend queries
 * `queries/q0..q5.cypher`, executed verbatim in the same Relate WASM engine on
 * the same hydrated graph. Runs on fixtures/toy-or, the web demo fixtures,
 * random graphs, and every real cartridge present in `cartridges/`.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCausal, type Analysis } from "../src/domain/analysis";
import { BASELINE, type Scenario } from "../src/domain/oracle";
import type { SeedPayload } from "../src/domain/schema";
import { signatureOf } from "../src/domain/signature";
import { decodeVector } from "../src/domain/vectors";
import { CANONICAL, CRITICAL_TARGETS, Q2, Q2_LIMIT } from "../src/queries/cypher";
import { buildStressCartridge } from "../fixtures/stressOr";
import type { RelateEngine } from "../src/db/engine";
import { FIXTURES, buildSeed } from "../fixtures/synthetic";
import { coreCartridgeToWeb, graphToWebSeed, mockPresets } from "../scripts/coreAdapter";
import { mulberry32, randomSeed } from "./support/randomSeed";
import { newEngine } from "./wasmNode";

const root = resolve(import.meta.dirname, "../../..");
const file = (name: string): string => readFileSync(resolve(root, "queries", name), "utf8");

describe("web copies of queries/*.cypher are byte-identical to the canonical files", () => {
  for (const [id, name] of [
    ["q0", "q0_breaches.cypher"],
    ["q1", "q1_propagation.cypher"],
    ["q2", "q2_hybrid.cypher"],
    ["q3", "q3_protocol_breach.cypher"],
    ["q4", "q4_whatif.cypher"],
    ["q5", "q5_signature.cypher"],
  ] as const) {
    it(name, () => expect(CANONICAL[id]).toBe(file(name)));
  }
});

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v);
const str = (v: unknown): string => String(v);

/** Canonical Q4 → (entity -> earliest contamination) + protocol breach keys. */
function canonicalQ4(eng: RelateEngine, sc: Scenario): { earliest: Map<string, number>; protocol: Set<string> } {
  const rows = eng.run<Row>(CANONICAL.q4, { cut: sc.cut, virtual_resets: sc.virtual_resets, critical_targets: [...CRITICAL_TARGETS] }).rows;
  const earliest = new Map<string, number>();
  const protocol = new Set<string>();
  for (const r of rows) {
    const e = str(r.entity);
    const t = num(r.t_contaminated);
    if (!earliest.has(e) || t < (earliest.get(e) ?? Infinity)) earliest.set(e, t);
    const pb = r.protocol_breach as Row | null;
    if (pb) protocol.add(`${str(pb.entity)}|${str(pb.critical_target)}|${str(pb.event_id)}`);
  }
  return { earliest, protocol };
}

const webEarliest = (a: Analysis): Map<string, number> => new Map(a.contaminated.map((c) => [c.entity, c.contaminated_at_ms]));
const webProtocol = (a: Analysis): Set<string> => new Set(a.protocol.map((p) => `${p.contaminated}|${p.critical_target}|${p.event_id}`));
const sorted = <K, V>(m: Map<K, V>): [K, V][] => [...m.entries()].sort((x, y) => String(x[0]).localeCompare(String(y[0])));

/**
 * `propagation: false` skips running q1_propagation.cypher / q4_whatif.cypher
 * verbatim: on 1-hour graphs they take > 10 s PER BREACH in WASM (logged in
 * SYNC_NOTES.md); Q0, Q2, Q3 and Q5 stay verbatim-checked there.
 */
function assertParity(seed: SeedPayload, scenarios: Scenario[], opts: { q2?: boolean; propagation?: boolean } = {}): void {
  const heavy = opts.propagation ?? true;
  const eng = newEngine();
  eng.hydrate(seed);
  try {
    for (const sc of scenarios) {
      const web = runCausal(eng, seed, sc);

      // Q0 verbatim.
      const q0 = eng.run<Row>(CANONICAL.q0, { cut: sc.cut }).rows.map((r) => [str(r.event_id), num(r.t_ms), str(r.non_sterile_entity), str(r.sterile_entity)]);
      expect(web.breaches.map((b) => [b.event_id, b.t_ms, b.source, b.target])).toEqual(q0);

      // Q1 verbatim, once per breach origin ($src = sterile side, $t0 = breach time).
      if (heavy && sc.virtual_resets.length === 0) {
        const union = new Map<string, number>();
        const put = (e: string, t: number): void => {
          if (!union.has(e) || t < (union.get(e) ?? Infinity)) union.set(e, t);
        };
        for (const b of web.breaches) {
          put(b.target, b.t_ms);
          for (const r of eng.run<Row>(CANONICAL.q1, { src: b.target, t0: b.t_ms, cut: sc.cut, virtual_resets: [] }).rows) {
            put(str(r.entity), num(r.contaminated_at_ms));
          }
        }
        expect(sorted(webEarliest(web))).toEqual(sorted(union));
      }

      // Q4 verbatim (Q1 + Q3 per breach, $cut / $virtual_resets in-query).
      if (heavy) {
        const q4 = canonicalQ4(eng, sc);
        expect(sorted(webEarliest(web))).toEqual(sorted(q4.earliest));
        expect([...webProtocol(web)].sort()).toEqual([...q4.protocol].sort());
      }

      // Q3 verbatim, per contaminated state, must be contained in the web result.
      const q3 = new Set<string>();
      for (const c of web.contaminated) {
        for (const r of eng.run<Row>(CANONICAL.q3, {
          entity: c.entity,
          t_contaminated: c.contaminated_at_ms,
          cut: sc.cut,
          virtual_resets: sc.virtual_resets,
          critical_targets: [...CRITICAL_TARGETS],
        }).rows) {
          q3.add(`${str(r.entity)}|${str(r.critical_target)}|${str(r.event_id)}`);
        }
      }
      for (const k of q3) expect(webProtocol(web).has(k)).toBe(true);
    }

    // Q2 verbatim: same WRRF ranking as the web statement for every preset.
    if (opts.q2) {
      for (const p of seed.preset_embeddings) {
        const qvec = decodeVector(p.vector, seed.embedding.encoding);
        const canon = eng.run<Row>(CANONICAL.q2, { qvec, qtext: p.text, limit: Q2_LIMIT }).rows.map((r) => str(r.event_id));
        const web = eng.run<Row>(Q2, { qvec, qtext: p.text, limit: Q2_LIMIT }).rows.map((r) => str(r.event_id));
        expect(web).toEqual(canon);
      }
    }

    // Q5 verbatim.
    const q5 = eng.run<Row>(CANONICAL.q5, {}).rows[0] ?? {};
    const sig = signatureOf(eng, seed);
    expect(sig.healing_fixes).toBe(num(q5.healing_fixes_count));
    expect(sig.total_resets).toBe(num(q5.total_resets));
    expect(sig.circulator_sterile_degree).toBe(num(q5.circulator_sterile_boundary_degree));
    expect(sig.phases).toBe((q5.phases as unknown[]).length);
  } finally {
    eng.dispose();
  }
}

function scenariosFor(seed: SeedPayload, rng: () => number = mulberry32(1)): Scenario[] {
  const cut = seed.contacts[Math.floor(rng() * seed.contacts.length)]?.event_id;
  const victim = seed.entities[Math.floor(rng() * seed.entities.length)]?.id;
  const mid = Math.floor(seed.cartridge.duration_ms / 2);
  return [
    BASELINE,
    ...(cut ? [{ cut: [cut], virtual_resets: [] }] : []),
    ...(victim ? [{ cut: [], virtual_resets: [{ entity: victim, t_ms: mid }] }] : []),
  ];
}

describe("canonical parity: fixtures/toy-or", async () => {
  const graphRaw: unknown = JSON.parse(readFileSync(resolve(root, "fixtures/toy-or/graph.json"), "utf8"));
  const presets = await mockPresets([
    { id: "a", label: "a", query_text: "circulator brushes unsterile sleeve against sterile mayo stand" },
    { id: "b", label: "b", query_text: "scrub nurse hands scalpel to surgeon" },
  ]);
  const seed = graphToWebSeed(graphRaw, presets, { synthetic: true });
  it("Q0–Q5 incl. what-if cut ev06 and virtual reset scalpel@45s", () => {
    assertParity(seed, [BASELINE, { cut: ["ev06"], virtual_resets: [] }, { cut: [], virtual_resets: [{ entity: "scalpel", t_ms: 45000 }] }], { q2: true });
  });
});

describe("canonical parity: web demo fixtures", () => {
  for (const def of FIXTURES) {
    it(def.id, () => {
      const seed = buildSeed(def);
      assertParity(seed, scenariosFor(seed), { q2: true });
    });
  }
});

describe("canonical parity: random graphs (critical targets + circulator present)", () => {
  const ids = ["circulator", ...CRITICAL_TARGETS, "scrub_nurse", "mayo_stand", "scalpel", "saw"];
  for (let g = 0; g < 30; g++) {
    it(`graph #${g}`, () => {
      const rng = mulberry32(5000 + g);
      const seed = randomSeed(rng, 6 + (g % 4), 14 + (g % 12), 30000, ids);
      assertParity(seed, scenariosFor(seed, rng));
    });
  }
});

describe("canonical parity: synthetic 1-hour cartridge (sim-1h via exportSeed)", () => {
  it("sim-1h", async () => {
    const { seed: core, manifest, report } = await buildStressCartridge(resolve(root, "registry/mmor-or.yaml"));
    const { seed } = coreCartridgeToWeb(JSON.parse(JSON.stringify(core)), manifest, report);
    assertParity(seed, scenariosFor(seed), { q2: true, propagation: false });
  }, 120_000);
});

describe("canonical parity: real cartridges in cartridges/", () => {
  const present = ["038", "007", "008", "038-4min"].filter(
    (id) => existsSync(resolve(root, "cartridges", id, "scene.seed.json")) && existsSync(resolve(root, "cartridges", id, "manifest.json")),
  );
  it.runIf(present.length === 0)("no real cartridge on this branch yet (skipped)", () => expect(present).toEqual([]));
  for (const id of present) {
    it(`cartridge ${id}`, () => {
      const dir = resolve(root, "cartridges", id);
      const healing = resolve(dir, "healing_report.json");
      const { seed } = coreCartridgeToWeb(
        JSON.parse(readFileSync(resolve(dir, "scene.seed.json"), "utf8")),
        JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8")),
        existsSync(healing) ? JSON.parse(readFileSync(healing, "utf8")) : null,
      );
      // Full Q1/Q4 verbatim only when the canonical files stay tractable in WASM.
      assertParity(seed, scenariosFor(seed), { q2: true, propagation: seed.contacts.length <= 300 });
    }, 300_000);
  }
});
