import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import type { Registry } from "@v2r/core";
import { readCachedRunnerAnswer, writeCachedRunnerAnswer } from "./cache.js";
import { aggregateRunnerMetrics, formatSummaryMarkdown, scoreAnswer } from "./scoring.js";
import {
  BenchmarkQuestionsFileSchema,
  type BenchmarkQuestionsFile,
  type BenchmarkRunner,
  type RunnerMetrics,
  type ScoredQuestionResult,
} from "./types.js";

export const BENCH_VERSION = "0.1.0";

export * from "./types.js";
export * from "./cache.js";
export * from "./scoring.js";

/**
 * Loads and validates a `questions.yaml` benchmark file via Zod.
 */
export function loadQuestionsYaml(filePath: string): BenchmarkQuestionsFile {
  const raw: unknown = parseYaml(readFileSync(filePath, "utf8"));
  return BenchmarkQuestionsFileSchema.parse(raw);
}

export interface RunBenchmarkOptions {
  questionsFile: BenchmarkQuestionsFile;
  runners: readonly BenchmarkRunner[];
  registry: Registry;
  durationMs: number;
  rawCacheDir?: string;
}

export interface BenchmarkReport {
  cartridge_id: string;
  results: ScoredQuestionResult[];
  metrics: RunnerMetrics[];
  summary_markdown: string;
}

/**
 * Executes a list of `BenchmarkRunner`s over frozen `questions.yaml`, caching raw answers
 * when `rawCacheDir` is supplied, and returns scored results + summary Markdown table.
 */
export async function runBenchmark(options: RunBenchmarkOptions): Promise<BenchmarkReport> {
  const { questionsFile, runners, registry, durationMs, rawCacheDir } = options;
  const allScored: ScoredQuestionResult[] = [];
  const allMetrics: RunnerMetrics[] = [];

  for (const runner of runners) {
    const runnerScored: ScoredQuestionResult[] = [];
    for (const q of questionsFile.questions) {
      let answer = rawCacheDir ? readCachedRunnerAnswer(rawCacheDir, runner.id, q.id) : null;
      if (answer) {
        answer = { ...answer, cached: true };
      } else {
        answer = await runner.answer(q);
        if (rawCacheDir) {
          writeCachedRunnerAnswer(rawCacheDir, answer);
        }
      }
      const scored = scoreAnswer(q, answer, { registry, durationMs });
      runnerScored.push(scored);
      allScored.push(scored);
    }
    allMetrics.push(aggregateRunnerMetrics(runner.id, runnerScored));
  }

  return {
    cartridge_id: questionsFile.cartridge_id,
    results: allScored,
    metrics: allMetrics,
    summary_markdown: formatSummaryMarkdown(allMetrics),
  };
}
