/**
 * docs/mcp.md investigation prompts: their reference Cypher runs read-only on a
 * real `.rl` (Node SDK = relate serve engine) and gives the fixture's known answers.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPARE_EXTRAS, NEXT_TWO_MINUTES, runPrompts } from "../scripts/mcpPrompts";

const root = resolve(import.meta.dirname, "../../..");
const expected = JSON.parse(readFileSync(resolve(root, "fixtures/toy-or/expected.json"), "utf8")) as {
  q0_breaches: { event_id: string }[];
  q1_propagation_from_mayo_stand: { entity: string; contaminated_at_ms: number }[];
  q3_protocol_breaches_scalpel: { entity: string; critical_target: string; event_id: string }[];
  q5_signature: { circulator_sterile_boundary_degree: number; total_resets: number };
};

describe("docs/mcp.md prompts on fixtures/toy-or/scene.rl (read-only, Node SDK)", () => {
  const r = runPrompts(resolve(root, "fixtures/toy-or/scene.rl"));
  it("prompt 1: first breach + next two minutes in time order", () => {
    expect(r.breaches.map((b) => b.event_id)).toEqual(expected.q0_breaches.map((b) => b.event_id));
    const ts = r.nextTwoMinutes.map((x) => Number(x.t_ms));
    expect(ts.length).toBeGreaterThan(0);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });
  it("prompt 2: witness chain (canonical q1)", () => {
    expect(r.chain.map((c) => [c.entity, c.contaminated_at_ms])).toEqual(expected.q1_propagation_from_mayo_stand.map((c) => [c.entity, c.contaminated_at_ms]));
  });
  it("prompt 3: protocol breaches (canonical q3)", () => {
    for (const p of expected.q3_protocol_breaches_scalpel) {
      expect(r.protocol.some((x) => x.entity === p.entity && x.critical_target === p.critical_target && x.event_id === p.event_id)).toBe(true);
    }
  });
  it("prompt 4: signature (canonical q5) + extras", () => {
    expect(r.signature.circulator_sterile_boundary_degree).toBe(expected.q5_signature.circulator_sterile_boundary_degree);
    expect(r.signature.total_resets).toBe(expected.q5_signature.total_resets);
    expect(Number(r.extras.duration_ms)).toBeGreaterThan(0);
  });
  it("docs/mcp.md quotes the reference statements verbatim", () => {
    const doc = readFileSync(resolve(root, "docs/mcp.md"), "utf8");
    expect(doc).toContain(NEXT_TWO_MINUTES);
    expect(doc).toContain(COMPARE_EXTRAS);
  });
});
