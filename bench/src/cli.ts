#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  CanonicalGraphSchema,
  createLocalEmbedder,
  createMockEmbedder,
  loadDotEnv,
  loadRegistry,
} from "@v2r/core";
import { FrameRagRunner, createGeminiFrameRagSynthesizer } from "../runners/frameRag.js";
import { RelateTemplateRunner } from "../runners/relateTemplate.js";
import { VideoLlmRunner, createGeminiVideoLlmResponder } from "../runners/videoLlm.js";
import { loadQuestionsYaml, runBenchmark, type BenchmarkRunner } from "./index.js";

function parseArgs(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token || !token.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags.set(token.slice(2), next);
      i++;
    } else {
      flags.set(token.slice(2), "true");
    }
  }
  return flags;
}

async function main(): Promise<void> {
  loadDotEnv();
  const flags = parseArgs(process.argv.slice(2));
  const cartridgeDir = resolve(flags.get("cartridge") ?? "cartridges/038");
  const questionsPath = resolve(flags.get("questions") ?? "bench/questions.yaml");
  const registryPath = resolve(flags.get("registry") ?? "registry/mmor-or.yaml");
  const queriesDir = resolve(flags.get("queries") ?? "queries");
  const rawDir = resolve(flags.get("raw-dir") ?? "bench/results/raw");
  const summaryPath = resolve(flags.get("summary") ?? "bench/results/summary.md");
  const videoPath = flags.get("video");
  const limit = flags.get("limit") ? Number(flags.get("limit")) : undefined;
  const offline = flags.get("offline") === "true";

  const registry = loadRegistry(registryPath);
  const graph = CanonicalGraphSchema.parse(
    JSON.parse(readFileSync(join(cartridgeDir, "graph.json"), "utf8")) as unknown,
  );
  const questionsFile = loadQuestionsYaml(questionsPath);
  const scopedQuestions =
    limit && Number.isFinite(limit) && limit > 0
      ? { ...questionsFile, questions: questionsFile.questions.slice(0, limit) }
      : questionsFile;

  const embedder = offline ? createMockEmbedder() : createLocalEmbedder();
  const runners: BenchmarkRunner[] = [];

  if (!offline && videoPath && (process.env["GEMINI_API_KEY"] || process.env["OPENROUTER_API_KEY"])) {
    runners.push(
      new VideoLlmRunner(createGeminiVideoLlmResponder({ videoPath })),
    );
    runners.push(
      new FrameRagRunner({
        graph,
        embedder,
        synthesizer: createGeminiFrameRagSynthesizer(),
      }),
    );
  } else {
    runners.push(new VideoLlmRunner());
    runners.push(new FrameRagRunner({ graph, embedder }));
  }

  runners.push(
    new RelateTemplateRunner({
      rlPath: join(cartridgeDir, "scene.rl"),
      queriesDir,
      embedder,
    }),
  );

  const report = await runBenchmark({
    questionsFile: scopedQuestions,
    runners,
    registry,
    durationMs: graph.cartridge.duration_ms,
    rawCacheDir: rawDir,
  });

  mkdirSync(dirname(summaryPath), { recursive: true });
  const md = [
    `# Benchmark Summary — Cartridge \`${report.cartridge_id}\``,
    "",
    report.summary_markdown,
    "",
  ].join("\n");
  writeFileSync(summaryPath, md, "utf8");
  process.stdout.write(`${report.summary_markdown}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
