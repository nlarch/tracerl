import type { Registry } from "@v2r/core";
import { isKnownEntity } from "@v2r/core";
import type {
  BenchmarkQuestion,
  RunnerAnswer,
  RunnerId,
  RunnerMetrics,
  ScoredQuestionResult,
} from "./types.js";

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? 0;
}

/**
 * Evaluates a runner's answer against ground-truth exact string AND checks for
 * hallucinations (unknown entity IDs, out-of-range timestamps, or backward-in-time sequences).
 */
export function scoreAnswer(
  question: BenchmarkQuestion,
  answer: RunnerAnswer,
  options: { registry: Registry; durationMs: number },
): ScoredQuestionResult {
  const exactMatch = answer.answer_text.trim() === question.expected_exact_answer.trim();
  const hallucinationReasons: string[] = [];

  for (const ent of answer.cited_entities) {
    if (!isKnownEntity(options.registry, ent)) {
      hallucinationReasons.push(`Unknown entity cited: "${ent}"`);
    }
  }

  for (const ts of answer.cited_timestamps_ms) {
    if (ts < 0 || ts > options.durationMs) {
      hallucinationReasons.push(`Out-of-bounds timestamp cited: ${ts} ms`);
    }
  }

  // For causal propagation questions, cited timestamps must be non-decreasing
  if (question.query_kind === "q1") {
    for (let i = 1; i < answer.cited_timestamps_ms.length; i++) {
      const prev = answer.cited_timestamps_ms[i - 1];
      const cur = answer.cited_timestamps_ms[i];
      if (prev !== undefined && cur !== undefined && cur < prev) {
        hallucinationReasons.push(`Non-monotonic propagation timestamp: ${cur} < ${prev}`);
      }
    }
  }

  return {
    ...answer,
    exact_match: exactMatch,
    hallucinated: hallucinationReasons.length > 0,
    hallucination_reasons: hallucinationReasons,
  };
}

/**
 * Aggregates per-runner metrics (accuracy, hallucination rate, p50/p95 latency, tokens, USD cost).
 */
export function aggregateRunnerMetrics(
  runnerId: RunnerId,
  scored: readonly ScoredQuestionResult[],
): RunnerMetrics {
  const total = scored.length;
  if (total === 0) {
    return {
      runner_id: runnerId,
      total_questions: 0,
      exact_accuracy_pct: 0,
      hallucination_rate_pct: 0,
      latency_p50_ms: 0,
      latency_p95_ms: 0,
      total_tokens: 0,
      total_usd_cost: 0,
    };
  }

  const exactCount = scored.filter((s) => s.exact_match).length;
  const hallucinatedCount = scored.filter((s) => s.hallucinated).length;
  const latencies = scored.map((s) => s.latency_ms);
  const totalTokens = scored.reduce((acc, s) => acc + s.input_tokens + s.output_tokens, 0);
  const totalCost = scored.reduce((acc, s) => acc + s.usd_cost, 0);

  return {
    runner_id: runnerId,
    total_questions: total,
    exact_accuracy_pct: Number(((exactCount / total) * 100).toFixed(2)),
    hallucination_rate_pct: Number(((hallucinatedCount / total) * 100).toFixed(2)),
    latency_p50_ms: Number(percentile(latencies, 50).toFixed(2)),
    latency_p95_ms: Number(percentile(latencies, 95).toFixed(2)),
    total_tokens: totalTokens,
    total_usd_cost: Number(totalCost.toFixed(6)),
  };
}

/**
 * Renders measured `RunnerMetrics[]` into a Markdown comparison table (`bench/results/summary.md`).
 */
export function formatSummaryMarkdown(metrics: readonly RunnerMetrics[]): string {
  const header = [
    "| Runner | Questions | Exact Accuracy (%) | Hallucination Rate (%) | p50 Latency (ms) | p95 Latency (ms) | Total Tokens | USD Cost |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = metrics.map(
    (m) =>
      `| ${m.runner_id} | ${m.total_questions} | ${m.exact_accuracy_pct.toFixed(1)} | ${m.hallucination_rate_pct.toFixed(1)} | ${m.latency_p50_ms.toFixed(2)} | ${m.latency_p95_ms.toFixed(2)} | ${m.total_tokens} | $${m.total_usd_cost.toFixed(4)} |`,
  );
  return [...header, ...rows].join("\n");
}
