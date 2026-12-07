import { describe, expect, it } from "vitest";
import { checkVideoDuration, checkVideoFile, clipFor } from "../src/lib/replay";
import type { Manifest } from "../src/domain/schema";

const real: Manifest = {
  id: "038", title: "038", synthetic: false,
  video: { file: "surgery_038.mp4", bytes: 1_000_000_000, duration_ms: 2_820_000 },
  artifacts: { seed_bytes: 1, rl_bytes: 1 }, compression_ratio: null, healing: null, counts: { nodes: 1, edges: 1, events: 1, entities: 1 },
  healing_fixes_count: 0, generated_by: "test",
};
const synthetic: Manifest = { ...real, id: "toy", synthetic: true, video: null };

describe("clipFor (auto-seek window)", () => {
  it("is [t-2s, t+2s]", () => expect(clipFor(83_000, 600)).toEqual({ startS: 81, endS: 85 }));
  it("clamps at 0", () => expect(clipFor(500, 600)).toEqual({ startS: 0, endS: 2.5 }));
  it("clamps at the end of the video", () => expect(clipFor(599_000, 600)).toEqual({ startS: 597, endS: 600 }));
  it("works before metadata is known", () => expect(clipFor(10_000, null)).toEqual({ startS: 8, endS: 12 }));
  it("never inverts when t is past the end", () => {
    const c = clipFor(700_000, 600);
    expect(c.startS).toBeLessThanOrEqual(c.endS);
  });
});

describe("video validation vs manifest.json", () => {
  it("rejects non-mp4", () => expect(checkVideoFile({ name: "a.mov", size: 1, type: "video/quicktime" }, real)[0]?.level).toBe("error"));
  it("accepts matching size", () => expect(checkVideoFile({ name: "x.mp4", size: 1_000_000_000, type: "video/mp4" }, real)[0]?.level).toBe("ok"));
  it("warns on size mismatch", () => expect(checkVideoFile({ name: "x.mp4", size: 500, type: "video/mp4" }, real)[0]?.level).toBe("warn"));
  it("warns when the cartridge has no reference video", () =>
    expect(checkVideoFile({ name: "x.mp4", size: 5, type: "video/mp4" }, synthetic)[0]?.level).toBe("warn"));
  it("duration within 2 s is ok, beyond is an error for real cartridges", () => {
    expect(checkVideoDuration(2821, real, 0).level).toBe("ok");
    expect(checkVideoDuration(2700, real, 0).level).toBe("error");
    expect(checkVideoDuration(30, synthetic, 80_000).level).toBe("warn");
  });
});
