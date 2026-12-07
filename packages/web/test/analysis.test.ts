import { describe, expect, it } from "vitest";
import { buildSeed, TOY_CHAIN } from "../fixtures/synthetic";
import { classifyContacts, diffScenario, runCausal } from "../src/domain/analysis";
import { BASELINE } from "../src/domain/oracle";
import { newEngine } from "./wasmNode";

describe("swimlane edge states on toy-chain", () => {
  const seed = buildSeed(TOY_CHAIN);
  const eng = newEngine();
  eng.hydrate(seed);
  const base = runCausal(eng, seed, BASELINE);

  it("colours the breach red, the 3 hops amber, the rest by sterility", () => {
    const st = classifyContacts(seed, base, null, null);
    const byEvent = Object.fromEntries([...st].map(([c, s]) => [c.event_id, s]));
    expect(byEvent).toMatchObject({ E05: "breach", E07: "propagation", E08: "propagation", E09: "propagation", E04: "sterile" });
  });

  it("what-if cut of E07 marks it cut and downstream hops saved", () => {
    const sc = { cut: ["E07"], virtual_resets: [] };
    const scen = runCausal(eng, seed, sc);
    const st = classifyContacts(seed, base, scen, sc);
    const byEvent = Object.fromEntries([...st].map(([c, s]) => [c.event_id, s]));
    expect(byEvent).toMatchObject({ E05: "breach", E07: "cut", E08: "saved", E09: "saved" });
    const d = diffScenario(base, scen);
    expect(d.saved.sort()).toEqual(["patient_site", "saw", "surgeon_main"]);
    expect(d.protocolPrevented).toBe(2);
    expect(d.breachesPrevented).toBe(0);
  });
});
