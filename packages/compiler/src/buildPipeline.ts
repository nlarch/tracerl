import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  HealingReportSchema,
  createMockEmbedder,
  exportSeed,
  loadRegistry,
  writeCartridgeIsolated,
  type CanonicalGraph,
  type Embedder,
  type HealingReport,
  type Manifest,
} from "@v2r/core";
import { loadCachedVlmOutputs } from "./cache.js";
import { mergeWindowsToCanonicalGraph } from "./merge.js";
import { runSelfHealing } from "./healing.js";
import { cleanupWorkDir, probeVideoDurationMs, runFfmpegConditioning } from "./preprocess.js";
import {
  createDefaultPerceptionProvider,
  perceiveWindowWithCache,
  type PerceptionProvider,
} from "./vlm.js";
import { computeWindows, extractWindowSegment } from "./windowing.js";

async function sha256FileStream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export type HealingHook = (
  graph: CanonicalGraph,
  options: { maxPasses: number; rejectedUnknownIds: string[] },
) => Promise<{ graph: CanonicalGraph; report: HealingReport }>;

export interface BuildFromCacheOptions {
  cacheDir: string;
  registryPath: string;
  outDir: string;
  cartridgeId?: string;
  videoFile?: string;
  videoSha256?: string;
  videoSizeBytes?: number;
  durationMs?: number;
  compiledAt?: string;
  embedder?: Embedder;
  maxHealPasses?: number;
  healer?: HealingHook;
  /** Preserve video_file, video_sha256, video_size_bytes, duration_ms from existing outDir/manifest.json if present. */
  preserveExistingMeta?: boolean;
}

export interface BuildResult {
  graph: CanonicalGraph;
  manifest: Manifest;
  healingReport: HealingReport;
  outDir: string;
}

/**
 * Offline deterministic cartridge build from `cache/<id>/vlm/*.json`.
 * Requires zero API keys and produces byte-identical `graph.json` across runs.
 */
export async function buildFromCache(options: BuildFromCacheOptions): Promise<BuildResult> {
  const existingManifestPath = join(options.outDir, "manifest.json");
  const existingMeta =
    options.preserveExistingMeta && existsSync(existingManifestPath)
      ? (JSON.parse(readFileSync(existingManifestPath, "utf8")) as Partial<Manifest>)
      : null;

  const {
    cacheDir,
    registryPath,
    outDir,
    cartridgeId = basename(cacheDir),
    videoFile = existingMeta?.video_file ?? `${basename(cacheDir)}.mp4`,
    videoSha256 = existingMeta?.video_sha256 ?? "cached-offline-build",
    videoSizeBytes = existingMeta?.video_size_bytes ?? 0,
    compiledAt = "2026-12-08T00:00:00.000Z",
    embedder = createMockEmbedder(),
    maxHealPasses = 2,
    healer,
  } = options;

  const registry = loadRegistry(registryPath);
  const { outputs, vlmModel, promptHash } = loadCachedVlmOutputs(cacheDir);
  const maxWinEnd = outputs.reduce((mx, w) => Math.max(mx, w.t_end_ms), 0);
  const durationMs = options.durationMs ?? existingMeta?.duration_ms ?? maxWinEnd;

  const { graph: mergedGraph, rejectedUnknownIds } = await mergeWindowsToCanonicalGraph({
    cartridgeId,
    videoFile,
    videoSha256,
    durationMs,
    vlmModel,
    promptHash,
    compiledAt,
    registry,
    windows: outputs,
    embedder,
  });

  let finalGraph = mergedGraph;
  let healingReport: HealingReport = HealingReportSchema.parse({
    cartridge_id: cartridgeId,
    passes: 0,
    anomalies_before: 0,
    anomalies_after: 0,
    rejected_unknown_ids: rejectedUnknownIds,
    anomalies: [],
    corrections: [],
  });

  const activeHealer: HealingHook =
    healer ??
    ((graph, healOpts) =>
      runSelfHealing(graph, {
        maxPasses: healOpts.maxPasses,
        rejectedUnknownIds: healOpts.rejectedUnknownIds,
        registry,
      }));

  if (maxHealPasses > 0) {
    const healed = await activeHealer(mergedGraph, {
      maxPasses: maxHealPasses,
      rejectedUnknownIds,
    });
    finalGraph = healed.graph;
    healingReport = healed.report;
  }

  mkdirSync(outDir, { recursive: true });
  const graphPath = join(outDir, "graph.json");
  const rlPath = join(outDir, "scene.rl");
  const seedPath = join(outDir, "scene.seed.json");
  const manifestPath = join(outDir, "manifest.json");
  const healingPath = join(outDir, "healing_report.json");

  writeFileSync(graphPath, `${JSON.stringify(finalGraph, null, 2)}\n`, "utf8");
  writeCartridgeIsolated(finalGraph, rlPath);
  const rlSizeBytes = statSync(rlPath).size;

  const { manifest } = await exportSeed(finalGraph, {
    rlSizeBytes,
    videoSizeBytes,
    embedder,
    outSeedPath: seedPath,
    outManifestPath: manifestPath,
  });

  writeFileSync(healingPath, `${JSON.stringify(healingReport, null, 2)}\n`, "utf8");

  return {
    graph: finalGraph,
    manifest,
    healingReport,
    outDir,
  };
}

export interface CompileVideoOptions {
  videoPath: string;
  cartridgeId: string;
  registryPath: string;
  outDir: string;
  cacheDir?: string;
  workDir?: string;
  windowSec?: number;
  overlapSec?: number;
  concurrency?: number;
  maxHealPasses?: number;
  provider?: PerceptionProvider;
  embedder?: Embedder;
  healer?: HealingHook;
}

/**
 * Full P0 -> P6 compilation pipeline with `work/` cleanup guaranteed in `finally`.
 */
export async function compileVideo(options: CompileVideoOptions): Promise<BuildResult> {
  const {
    videoPath,
    cartridgeId,
    registryPath,
    outDir,
    cacheDir = join("cache", cartridgeId),
    workDir = join("work", cartridgeId),
    windowSec = 60,
    overlapSec = 15,
    concurrency = 6,
    maxHealPasses = 2,
    embedder = createMockEmbedder(),
    healer,
  } = options;

  if (!existsSync(videoPath)) {
    throw new Error(`Input video not found: ${videoPath}`);
  }

  const registry = loadRegistry(registryPath);
  const provider = options.provider ?? createDefaultPerceptionProvider();
  const videoSizeBytes = statSync(videoPath).size;
  const videoSha256 = await sha256FileStream(videoPath);

  try {
    mkdirSync(workDir, { recursive: true });
    const conditionedMp4 = join(workDir, "conditioned.mp4");
    await runFfmpegConditioning(videoPath, conditionedMp4);
    const durationMs = await probeVideoDurationMs(conditionedMp4);
    const windows = computeWindows(cartridgeId, durationMs, windowSec, overlapSec);

    // Extract segments
    const segmentPaths = new Map<string, string>();
    for (const win of windows) {
      const segPath = join(workDir, `${win.window_id}.mp4`);
      await extractWindowSegment(conditionedMp4, win, segPath);
      segmentPaths.set(win.window_id, segPath);
    }

    // Bounded-concurrency perception (sequential caption chaining within batches or index order)
    let previousCaption: string | undefined;
    for (let i = 0; i < windows.length; i += concurrency) {
      const batch = windows.slice(i, i + concurrency);
      const outputs = await Promise.all(
        batch.map((win) => {
          const segPath = segmentPaths.get(win.window_id);
          if (!segPath) throw new Error(`Missing segment path for ${win.window_id}`);
          return perceiveWindowWithCache({
            provider,
            cacheRootDir: cacheDir,
            registry,
            window: win,
            segmentPath: segPath,
            previousCaption,
          });
        }),
      );
      previousCaption = outputs[outputs.length - 1]?.caption ?? previousCaption;
    }

    return await buildFromCache({
      cacheDir,
      registryPath,
      outDir,
      cartridgeId,
      videoFile: basename(videoPath),
      videoSha256,
      videoSizeBytes,
      durationMs,
      compiledAt: new Date().toISOString(),
      embedder,
      maxHealPasses,
      healer,
    });
  } finally {
    cleanupWorkDir(workDir);
  }
}
