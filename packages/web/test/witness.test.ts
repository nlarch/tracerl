import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { runCausal } from "../src/domain/analysis";
import { SeedPayload } from "../src/domain/schema";
import { CANONICAL } from "../src/queries/cypher";
import { CONSOLE_ORDER, EXCERPTS, excerptFragments } from "../src/witness/excerpts";
import { contactPairs, deriveIncident, logPct, parseBench, resetTimes } from "../src/witness/model";
import { defaultWhatIf, hasWhatIf, spreadAt, whatIf, whatIfId } from "../src/witness/story";
import { activeAt, between, buildTimeModel, lastAtOrBefore } from "../src/witness/timeModel";
import { newEngine } from "./wasmNode";

const norm = (s: string): string => s.replace(/\s+/g, " ");

describe("console excerpts", () => {
  for (const id of CONSOLE_ORDER) {
    test(`${id} excerpt is verbatim from the canonical file`, () => {
      const file = norm(CANONICAL[id]);
      for (const line of EXCERPTS[id].lines) {
        for (const frag of excerptFragments(line.t))
          expect(file, `${id}: "${frag}"`).toContain(frag);
      }
    });
  }
});

describe("bench parsing", () => {
  test("reads the summary table columns by name", () => {
    const rows = parseBench({
      columns: [
        "Runner",
        "Questions",
        "Task Accuracy (±15s %)",
        "Entity F1 (%)",
        "Hallucination Rate (%)",
        "p50 Latency (ms)",
        "p95 Latency (ms)",
        "Total Tokens",
        "Query Cost (USD)",
      ],
      rows: [["relate_template", "12", "100.0", "83.3", "0.0", "4.45", "52.41", "0", "$0.0000"]],
    });
    expect(rows[0]).toMatchObject({
      name: "Witness, Cypher 25",
      questions: 12,
      accuracy: 100,
      p50: 4.45,
      cost: "$0.0000",
    });
  });
  test("returns nothing when a column is missing", () => {
    expect(parseBench({ columns: ["Runner"], rows: [["x"]] })).toEqual([]);
  });
  test("log axis spans 1 ms to 10 s", () => {
    expect(logPct(1)).toBe(0);
    expect(logPct(10_000)).toBe(100);
    expect(logPct(100)).toBeCloseTo(50);
  });
});

const seedPath = "public/cartridges/038/scene.seed.json";
describe.skipIf(!existsSync(seedPath))("incident view on cartridge 038 (Relate WASM)", () => {
  const seed = SeedPayload.parse(JSON.parse(readFileSync(seedPath, "utf8")));
  const engine = newEngine();
  engine.hydrate(seed);
  const base = runCausal(engine, seed, { cut: [], virtual_resets: [] });
  const shifted = runCausal(engine, seed, {
    cut: [],
    virtual_resets: [],
    virtual_breaches: [
      {
        event_id: "038-whatif-mako-2240",
        source: "circulator",
        target: "mako_robot",
        t_ms: 1_360_000,
      },
    ],
  });

  test("the recorded 34:13 breach is contained", () => {
    const last = base.breaches.at(-1);
    expect(last?.t_ms).toBe(2_053_000);
    const v = deriveIncident(seed, base, last!.event_id)!;
    expect(v.source).toBe("circulator");
    expect(v.target).toBe("mako_robot");
    expect(v.downstream).toEqual([]);
    expect(v.nextTouch).toBeNull();
    expect(v.caption).toMatch(/draped Mako robot/);
  });

  test("the same contact at 22:40 spreads through the team", () => {
    const v = deriveIncident(seed, shifted, "038-whatif-mako-2240")!;
    expect(v.downstream.length).toBe(11);
    expect(v.hops).toBe(4);
    expect(v.downstream[0]).toMatchObject({ entity: "surgeon_main", via: "mako_robot", hop: 1 });
    expect(v.criticalTargets).toEqual([
      "mako_robot",
      "patient_site",
      "surgeon_assist",
      "surgeon_main",
    ]);
    // Monotonicity: every edge happens after the breach.
    for (const e of v.edges) expect(e.t_ms).toBeGreaterThanOrEqual(1_360_000);
  });

  test("plan inputs come from the seed", () => {
    expect(contactPairs(seed.contacts).length).toBeGreaterThan(10);
    expect(resetTimes(seed).length).toBeGreaterThan(0);
  });
});

describe.skipIf(!existsSync(seedPath))("time model on cartridge 038", () => {
  const seed = SeedPayload.parse(JSON.parse(readFileSync(seedPath, "utf8")));
  const engine = newEngine();
  engine.hydrate(seed);
  const empty = { cut: [] as string[], virtual_resets: [] as { entity: string; t_ms: number }[] };
  const shiftSc = {
    ...empty,
    virtual_breaches: [
      {
        event_id: "038-whatif-mako-2240",
        source: "circulator",
        target: "mako_robot",
        t_ms: 1_360_000,
      },
    ],
  };
  const base = buildTimeModel(seed, runCausal(engine, seed, empty), empty);
  const shift = buildTimeModel(seed, runCausal(engine, seed, shiftSc), shiftSc);

  test("the 02:05 breach is cleared by the robot's next reset", () => {
    expect(activeAt(base, 124_000).size).toBe(0);
    const at = activeAt(base, 125_000).get("mako_robot");
    expect(at?.hop).toBe(0);
    expect(at?.via).toBe("circulator");
    expect(at?.until).not.toBeNull();
    expect(activeAt(base, at!.until!).has("mako_robot")).toBe(false);
  });

  test("the recorded 34:13 breach holds until the end and reaches nobody", () => {
    const end = activeAt(base, base.duration);
    expect([...end.keys()]).toEqual(["mako_robot"]);
  });

  test("the shifted breach reaches 11 entities in time order, never before 22:40", () => {
    const end = activeAt(shift, shift.duration);
    const downstream = [...end.values()].filter(
      (s) => s.breach === "038-whatif-mako-2240" && s.hop > 0,
    );
    expect(downstream.length).toBe(11);
    for (const s of downstream) expect(s.from).toBeGreaterThanOrEqual(1_360_000);
    expect(activeAt(shift, 1_365_000).get("surgeon_main")).toBeUndefined();
    expect(activeAt(shift, 1_366_000).get("surgeon_main")?.via).toBe("mako_robot");
  });

  test("lookups are ordered and bounded", () => {
    expect(lastAtOrBefore(base.events, -1, (e) => e.t_ms)).toBe(-1);
    const w = between(base.contacts, 0, base.duration);
    expect(w.length).toBe(base.contacts.length);
  });
});

describe.skipIf(!existsSync(seedPath))("what-if step on the real cases", () => {
  const load = (id: string) => {
    const seed = SeedPayload.parse(
      JSON.parse(readFileSync(`public/cartridges/${id}/scene.seed.json`, "utf8")),
    );
    const engine = newEngine();
    engine.hydrate(seed);
    return { id, seed, engine };
  };

  test("038: the contact at 22:40 reaches 11 entities, at 40:00 nobody", () => {
    const c = load("038");
    expect(hasWhatIf(c)).toBe(true);
    expect(spreadAt(c, 1_360_000)).toBe(11);
    expect(spreadAt(c, 2_400_000)).toBe(0);
    expect(defaultWhatIf(c, { points: [], total: 0, ms: 0, done: false })).toBe(1_360_000);
  });

  test("other cases: the default moment is the first peak of the measured profile", () => {
    const risk = {
      points: [
        { t_ms: 30_000, n: 0 },
        { t_ms: 60_000, n: 9 },
        { t_ms: 90_000, n: 11 },
        { t_ms: 120_000, n: 11 },
      ],
      total: 4,
      ms: 1,
      done: true,
    };
    expect(defaultWhatIf({ id: "007" }, risk)).toBe(100_000);
    expect(defaultWhatIf({ id: "007" }, { ...risk, done: false })).toBeNull();
    expect(defaultWhatIf({ id: "007" }, { ...risk, points: [{ t_ms: 30_000, n: 0 }] })).toBeNull();
    expect(whatIf("007", 5).virtual_breaches?.[0]?.event_id).toBe(whatIfId("007"));
  });
});
