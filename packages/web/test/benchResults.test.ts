import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readBenchResults } from "../scripts/benchResults";

describe("bench/results are copied verbatim", () => {
  it("returns null without results", () => {
    expect(readBenchResults(join(tmpdir(), "v2r-no-bench-here"))).toBeNull();
  });
  it("parses the summary.md table shape written by bench/ (cell text untouched)", () => {
    const dir = mkdtempSync(join(tmpdir(), "v2r-bench-"));
    writeFileSync(join(dir, "summary.md"), "# x\n\n| Runner | A |\n|---|---:|\n| r1 | v1 |\n| r2 | v2 |\n");
    expect(readBenchResults(dir)).toEqual({ tables: [{ source: "bench/results/summary.md", columns: ["Runner", "A"], rows: [["r1", "v1"], ["r2", "v2"]] }] });
  });
  it("falls back to a results JSON `metrics` array", () => {
    const dir = mkdtempSync(join(tmpdir(), "v2r-bench-"));
    writeFileSync(join(dir, "038.json"), JSON.stringify({ metrics: [{ runner_id: "r1", x: "v" }] }));
    expect(readBenchResults(dir)?.tables[0]?.rows).toEqual([["r1", "v"]]);
  });
});
