import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRegistry, verifyCartridge } from "@v2r/core";
import {
  MockPerceptionProvider,
  buildFfmpegConditionArgs,
  buildFfmpegSegmentArgs,
  buildFromCache,
  buildWindowPrompt,
  cleanupWorkDir,
  computeWindows,
  loadDotEnv,
  mergeWindowsToCanonicalGraph,
  parseAndValidateVlmOutput,
  perceiveWindowWithCache,
  readVlmCache,
  renderDualCamOverlayPng,
  runCli,
  writeRawVlmCache,
} from "../src/index.js";

const REGISTRY_PATH = resolve(import.meta.dirname, "../../../registry/mmor-or.yaml");
const TOY_OR_DIR = resolve(import.meta.dirname, "../../../fixtures/toy-or");

describe("packages/compiler P0-P3 offline pipeline (T1.3)", () => {
  it("builds valid 1280x480 1fps ffmpeg conditioning & segment args and cleans up work/", () => {
    const args = buildFfmpegConditionArgs("/in/raw.mp4", "/work/038/conditioned.mp4");
    const vf = args[args.indexOf("-vf") + 1] ?? "";
    expect(vf).toContain("fps=1");
    expect(vf).toContain("scale=1280:480");
    expect(vf).toContain("drawbox=x=632:y=0:w=16:h=480:color=black@1.0:t=fill");
    expect(args).toContain("-g");
    expect(args[args.indexOf("-g") + 1]).toBe("1");

    const overlayArgs = buildFfmpegConditionArgs("/in/raw.mp4", "/work/038/conditioned.mp4", {
      overlayPngPath: "/work/038/overlay.png",
    });
    expect(overlayArgs).toContain("-filter_complex");
    expect(overlayArgs[overlayArgs.indexOf("-filter_complex") + 1]).toContain("overlay=0:0");

    const png = renderDualCamOverlayPng({ bottomLabel: "GLOBAL TC 00:00:45 - 00:01:45" });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(() =>
      buildFfmpegConditionArgs("/in/raw.mp4", "/out.mp4", { dividerWidthPx: 8 }),
    ).toThrow(/dividerWidthPx/);

    const windows = computeWindows("038", 240_000, 60, 15);
    expect(windows).toEqual([
      { window_id: "038-w000", index: 0, t_start_ms: 0, t_end_ms: 60_000 },
      { window_id: "038-w001", index: 1, t_start_ms: 45_000, t_end_ms: 105_000 },
      { window_id: "038-w002", index: 2, t_start_ms: 90_000, t_end_ms: 150_000 },
      { window_id: "038-w003", index: 3, t_start_ms: 135_000, t_end_ms: 195_000 },
      { window_id: "038-w004", index: 4, t_start_ms: 180_000, t_end_ms: 240_000 },
    ]);
    expect(computeWindows("038", 30_000, 60, 15)).toHaveLength(1);
    expect(computeWindows("038", 0, 60, 15)).toEqual([]);

    const segArgs = buildFfmpegSegmentArgs("/work/038/conditioned.mp4", windows[1]!, "/work/seg.mp4");
    expect(segArgs).toContain("45.000");
    expect(segArgs).toContain("60.000");

    const tmpWork = mkdtempSync(join(tmpdir(), "v2r-work-cleanup-"));
    writeFileSync(join(tmpWork, "temp.mp4"), "stub", "utf8");
    cleanupWorkDir(tmpWork);
    expect(existsSync(tmpWork)).toBe(false);
  });

  it("writes raw VLM response to disk BEFORE parsing, handles malformed JSON, and skips cached hits", async () => {
    const registry = loadRegistry(REGISTRY_PATH);
    const tmpDir = mkdtempSync(join(tmpdir(), "v2r-vlm-cache-"));
    const segPath = join(tmpDir, "seg0.mp4");
    writeFileSync(segPath, "fake-video-bytes", "utf8");
    const win = { window_id: "test-w000", index: 0, t_start_ms: 0, t_end_ms: 60_000 };

    try {
      const prompt = buildWindowPrompt({ registry, window: win });
      expect(prompt.systemPrompt).toContain("two angles of one room");
      expect(prompt.systemPrompt).toContain("circulator");

      // 1. Malformed JSON: must STILL persist raw_response_text before throwing!
      const badProvider = new MockPerceptionProvider(() => "{ malformed json !!!");
      await expect(
        perceiveWindowWithCache({
          provider: badProvider,
          cacheRootDir: tmpDir,
          registry,
          window: win,
          segmentPath: segPath,
          maxRetries: 0,
        }),
      ).rejects.toThrow();

      const badCached = readVlmCache(tmpDir, "test-w000");
      expect(badCached?.raw_response_text).toBe("{ malformed json !!!");
      expect(badCached?.parse_error).toBeDefined();

      // 2. Valid markdown-fenced JSON: succeeds and caches parsed_output; 2nd call skips provider
      let calls = 0;
      const goodProvider = new MockPerceptionProvider(() => {
        calls++;
        return [
          "```json",
          JSON.stringify({
            window_id: "test-w000",
            t_start_ms: 0,
            t_end_ms: 60_000,
            caption: "Circulator touches mayo stand",
            events: [
              {
                type: "CONTACT",
                t_ms: 20_000,
                camera: "A",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "Circulator touches mayo stand",
                confidence: 0.95,
              },
            ],
          }),
          "```",
        ].join("\n");
      });

      const out1 = await perceiveWindowWithCache({
        provider: goodProvider,
        cacheRootDir: tmpDir,
        registry,
        window: win,
        segmentPath: segPath,
      });
      const out2 = await perceiveWindowWithCache({
        provider: goodProvider,
        cacheRootDir: tmpDir,
        registry,
        window: win,
        segmentPath: segPath,
      });
      expect(calls).toBe(1);
      expect(out1).toEqual(out2);

      // 3. Prose-wrapped JSON with updated window ID parses cleanly
      const winProse = { window_id: "test-w001", index: 1, t_start_ms: 45_000, t_end_ms: 105_000 };
      const proseProvider = new MockPerceptionProvider(
        () =>
          `Sure, here is the telemetry:\n${JSON.stringify({
            window_id: "test-w001",
            t_start_ms: 45_000,
            t_end_ms: 105_000,
            caption: "Prose wrapped",
            events: [],
          })}\nDone.`,
      );
      const outProse = await perceiveWindowWithCache({
        provider: proseProvider,
        cacheRootDir: tmpDir,
        registry,
        window: winProse,
        segmentPath: segPath,
      });
      expect(outProse.caption).toBe("Prose wrapped");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("merges <=3s overlap events, rejects unknown IDs, and guarantees deterministic buildFromCache", async () => {
    const registry = loadRegistry(REGISTRY_PATH);
    const tmpDir = mkdtempSync(join(tmpdir(), "v2r-build-cache-"));
    const cacheDir = join(tmpDir, "cache");
    const outA = join(tmpDir, "outA");
    const outB = join(tmpDir, "outB");

    try {
      // Test mergeWindow deduplication & unknown entity rejection
      const merged = await mergeWindowsToCanonicalGraph({
        cartridgeId: "038-test",
        videoFile: "038-test.mp4",
        videoSha256: "abc123",
        durationMs: 105_000,
        vlmModel: "mock-gemini",
        promptHash: "ph1",
        registry,
        windows: [
          {
            window_id: "038-test-w000",
            t_start_ms: 0,
            t_end_ms: 60_000,
            caption: "w0",
            events: [
              {
                type: "CONTACT",
                t_ms: 50_000,
                camera: "A",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "Circulator bumps mayo stand cam A",
                confidence: 0.88,
              },
              {
                type: "CONTACT",
                t_ms: 51_000,
                camera: "A",
                actor: "unregistered_visitor",
                targets: ["mayo_stand"],
                description: "Unknown visitor",
                confidence: 0.7,
              },
            ],
          },
          {
            window_id: "038-test-w001",
            t_start_ms: 45_000,
            t_end_ms: 105_000,
            caption: "w1",
            events: [
              {
                type: "CONTACT",
                t_ms: 52_000,
                camera: "B",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "Circulator bumps mayo stand cam B",
                confidence: 0.94,
              },
              {
                type: "CONTACT",
                t_ms: 70_000,
                camera: "B",
                actor: "scrub_nurse",
                targets: ["mayo_stand"],
                description: "Scrub nurse touches mayo stand",
                confidence: 0.91,
              },
            ],
          },
        ],
      });

      expect(merged.rejectedUnknownIds).toEqual(["unregistered_visitor"]);
      expect(merged.graph.events).toHaveLength(2);
      expect(merged.graph.events[0]?.t_ms).toBe(51_000);
      expect(merged.graph.events[0]?.confidence).toBe(0.94);
      expect(merged.graph.events[0]?.camera).toBe("AB");

      // Boundary regression: 3000ms merges, 3001ms stays distinct
      const boundaryMerged = await mergeWindowsToCanonicalGraph({
        cartridgeId: "038-bnd",
        videoFile: "038-bnd.mp4",
        videoSha256: "abc",
        durationMs: 20_000,
        vlmModel: "mock",
        promptHash: "ph",
        registry,
        windows: [
          {
            window_id: "038-bnd-w000",
            t_start_ms: 0,
            t_end_ms: 20_000,
            caption: "bnd",
            events: [
              {
                type: "CONTACT",
                t_ms: 5_000,
                camera: "A",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "e1",
                confidence: 0.9,
              },
              {
                type: "CONTACT",
                t_ms: 8_000, // exact 3000ms -> merged
                camera: "B",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "e2",
                confidence: 0.8,
              },
              {
                type: "CONTACT",
                t_ms: 11_001, // 4501ms from averaged 6500ms (and >3000ms from 8000ms) -> distinct
                camera: "A",
                actor: "circulator",
                targets: ["mayo_stand"],
                description: "e3",
                confidence: 0.85,
              },
            ],
          },
        ],
      });
      expect(boundaryMerged.graph.events).toHaveLength(2);
      expect(boundaryMerged.graph.events[0]?.t_ms).toBe(6_500);
      expect(boundaryMerged.graph.events[1]?.t_ms).toBe(11_001);

      // Write cached windows to disk and verify buildFromCache determinism across 2 runs
      mkdirSync(join(cacheDir, "vlm"), { recursive: true });
      writeRawVlmCache(cacheDir, {
        cache_key: "k0",
        window_id: "038-test-w000",
        t_start_ms: 0,
        t_end_ms: 60_000,
        model: "mock-gemini",
        prompt_hash: "ph1",
        registry_version: registry.version,
        raw_response_text: "{}",
        parsed_output: {
          window_id: "038-test-w000",
          t_start_ms: 0,
          t_end_ms: 60_000,
          caption: "w0",
          events: [
            {
              type: "CONTACT",
              t_ms: 20_000,
              camera: "A",
              actor: "circulator",
              targets: ["mayo_stand"],
              description: "Circulator touches mayo stand",
              confidence: 0.95,
            },
          ],
        },
        cached_at: "2026-12-07T00:00:00.000Z",
      });

      const resA = await buildFromCache({
        cacheDir,
        registryPath: REGISTRY_PATH,
        outDir: outA,
        cartridgeId: "038-test",
      });
      const resB = await buildFromCache({
        cacheDir,
        registryPath: REGISTRY_PATH,
        outDir: outB,
        cartridgeId: "038-test",
      });

      const graphBytesA = readFileSync(join(outA, "graph.json"), "utf8");
      const graphBytesB = readFileSync(join(outB, "graph.json"), "utf8");
      expect(graphBytesA).toBe(graphBytesB);
      expect(resA.manifest.graph_sha256).toBe(resB.manifest.graph_sha256);

      const verifyReport = await verifyCartridge({
        cartridgeDir: outA,
        registryPath: REGISTRY_PATH,
      });
      expect(verifyReport.passed).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports verify, query, and diff CLI subcommands offline", async () => {
    const verifyRes = await runCli(["verify", TOY_OR_DIR, "--registry", REGISTRY_PATH]);
    expect(verifyRes.exitCode).toBe(0);

    const q0Res = await runCli(["query", TOY_OR_DIR, "q0"]);
    expect(q0Res.exitCode).toBe(0);
    expect(q0Res.stdout).toContain("ev06");

    const diffRes = await runCli(["diff", TOY_OR_DIR, TOY_OR_DIR]);
    expect(diffRes.exitCode).toBe(0);
    expect(diffRes.stdout).toContain('"toy-or"');

    // Relative-to-global timestamp normalization for later windows
    const normalized = parseAndValidateVlmOutput(
      JSON.stringify({
        window_id: "038-w002",
        t_start_ms: 90_000,
        t_end_ms: 150_000,
        caption: "Relative offset test",
        events: [
          {
            type: "PICKUP",
            t_ms: 12_000,
            camera: "B",
            actor: "scrub_nurse",
            targets: ["scalpel"],
            description: "Scrub nurse picks up scalpel",
            confidence: 0.9,
          },
        ],
      }),
      { window_id: "038-w002", index: 2, t_start_ms: 90_000, t_end_ms: 150_000 },
    );
    expect(normalized.events[0]?.t_ms).toBe(102_000);

    // PICKUP materializes :CONTACT edges in mergeWindowsToCanonicalGraph
    const pickupMerged = await mergeWindowsToCanonicalGraph({
      cartridgeId: "038-pickup",
      videoFile: "038.mp4",
      videoSha256: "abc",
      durationMs: 150_000,
      vlmModel: "mock",
      promptHash: "ph",
      registry: loadRegistry(REGISTRY_PATH),
      windows: [normalized],
    });
    expect(pickupMerged.graph.contacts).toHaveLength(1);
    expect(pickupMerged.graph.contacts[0]?.from).toBe("scrub_nurse");
    expect(pickupMerged.graph.contacts[0]?.to).toBe("scalpel");

    // loadDotEnv loads unset vars without overwriting existing ones
    const envDir = mkdtempSync(join(tmpdir(), "v2r-env-"));
    try {
      writeFileSync(join(envDir, ".env"), 'V2R_TEST_ENV_A=hello\nV2R_TEST_ENV_B="world"\n', "utf8");
      process.env["V2R_TEST_ENV_B"] = "keep_me";
      loadDotEnv(envDir);
      expect(process.env["V2R_TEST_ENV_A"]).toBe("hello");
      expect(process.env["V2R_TEST_ENV_B"]).toBe("keep_me");
    } finally {
      delete process.env["V2R_TEST_ENV_A"];
      delete process.env["V2R_TEST_ENV_B"];
      rmSync(envDir, { recursive: true, force: true });
    }
  });
});
