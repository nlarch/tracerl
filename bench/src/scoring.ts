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

const TEMPORAL_TOLERANCE_MS = 15_000;

const NEGATIVE_ANSWER_RE =
  /\b(none\b|no\s+(other\s+)?(sterile\s+)?(entit|breach|contaminat|downstream|critical)|zero\s+(entit|breach|contaminat)|0\s+(entit|breach|contaminat)|not\s+contaminated|no\s+downstream)/i;

function extractEntitiesFromText(text: string, registry: Registry): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase();
  for (const e of registry.entities) {
    if (lower.includes(e.id.toLowerCase())) {
      found.push(e.id);
    }
  }
  return found;
}

function extractTimestampsFromText(text: string): number[] {
  const out: number[] = [];
  // Match MM:SS or H:MM:SS timestamps
  for (const m of text.matchAll(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const c = m[3] !== undefined ? Number(m[3]) : null;
    if (c !== null) {
      out.push((a * 3600 + b * 60 + c) * 1000);
    } else if (b < 60) {
      out.push((a * 60 + b) * 1000);
    }
  }
  // Match explicit millisecond literals like 125000ms or @2053000
  for (const m of text.matchAll(/(?:@|t=|\b)(\d{4,7})\s*(?:ms\b)?/gi)) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) out.push(val);
  }
  return out;
}

function computeSetF1(predicted: ReadonlySet<string>, expected: ReadonlySet<string>): number {
  if (expected.size === 0 && predicted.size === 0) return 1;
  if (expected.size === 0 || predicted.size === 0) return 0;
  let tp = 0;
  for (const item of predicted) {
    if (expected.has(item)) tp++;
  }
  if (tp === 0) return 0;
  const prec = tp / predicted.size;
  const rec = tp / expected.size;
  return (2 * prec * rec) / (prec + rec);
}

function computeTemporalRecall(
  predictedMs: readonly number[],
  expectedMs: readonly number[],
  toleranceMs = TEMPORAL_TOLERANCE_MS,
): number {
  if (expectedMs.length === 0) return 1;
  if (predictedMs.length === 0) return 0;
  let matched = 0;
  for (const exp of expectedMs) {
    if (predictedMs.some((p) => Math.abs(p - exp) <= toleranceMs)) {
      matched++;
    }
  }
  return matched / expectedMs.length;
}

/**
 * Evaluates a runner's answer against both strict exact string AND fair semantic/tolerance
 * criteria (entity Set F1, ±15 s temporal tolerance, semantic negation credit) while
 * flagging hallucinations (unknown entity IDs, out-of-range timestamps, or backward-in-time sequences).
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

  const predEntities = new Set<string>([
    ...answer.cited_entities.filter((e) => isKnownEntity(options.registry, e)),
    ...extractEntitiesFromText(answer.answer_text, options.registry),
  ]);
  const expEntities = new Set<string>(question.expected_entities);
  const predTimestamps = [
    ...answer.cited_timestamps_ms,
    ...extractTimestampsFromText(answer.answer_text),
  ];

  const entityF1 = computeSetF1(predEntities, expEntities);
  const temporalAcc = computeTemporalRecall(predTimestamps, question.expected_timestamps_ms);

  let semanticMatch = exactMatch;
  if (!semanticMatch) {
    const expTrim = question.expected_exact_answer.trim().toLowerCase();
    if (expTrim === "none") {
      semanticMatch =
        NEGATIVE_ANSWER_RE.test(answer.answer_text) ||
        (answer.cited_entities.length === 0 && answer.answer_text.trim().toLowerCase() === "none");
    } else if (question.query_kind === "q2") {
      // Hybrid retrieval: credit either exact event_id match OR timestamp within ±15 s
      semanticMatch =
        answer.answer_text.includes(question.expected_exact_answer.trim()) ||
        (question.expected_timestamps_ms.length > 0 && temporalAcc >= 1.0);
    } else if (question.query_kind === "q4" || question.query_kind === "q5") {
      // Structured numeric/entity summary: require matching key counts or entity F1 >= 0.8
      const nums = question.expected_exact_answer.match(/\d+/g) ?? [];
      const allNumsPresent =
        nums.length > 0 && nums.every((n) => new RegExp(`\\b${n}\\b`).test(answer.answer_text));
      semanticMatch = allNumsPresent && (expEntities.size === 0 || entityF1 >= 0.75);
    } else {
      const entOk = expEntities.size === 0 ? true : entityF1 >= 0.75;
      const timeOk = question.expected_timestamps_ms.length === 0 ? true : temporalAcc >= 0.75;
      semanticMatch = entOk && timeOk;
    }
  }

  return {
    ...answer,
    exact_match: exactMatch,
    semantic_match: semanticMatch,
    entity_f1: Number(entityF1.toFixed(4)),
    temporal_acc_15s: Number(temporalAcc.toFixed(4)),
    hallucinated: hallucinationReasons.length > 0,
    hallucination_reasons: hallucinationReasons,
  };
}

/**
 * Aggregates per-runner metrics (semantic ±15s accuracy, entity F1, hallucination rate, p50/p95 latency, tokens, USD cost).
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
      semantic_accuracy_pct: 0,
      mean_entity_f1_pct: 0,
      hallucination_rate_pct: 0,
      latency_p50_ms: 0,
      latency_p95_ms: 0,
      total_tokens: 0,
      total_usd_cost: 0,
    };
  }

  const exactCount = scored.filter((s) => s.exact_match).length;
  const semanticCount = scored.filter((s) => s.semantic_match).length;
  const meanEntityF1 = scored.reduce((acc, s) => acc + s.entity_f1, 0) / total;
  const hallucinatedCount = scored.filter((s) => s.hallucinated).length;
  const latencies = scored.map((s) => s.latency_ms);
  const totalTokens = scored.reduce((acc, s) => acc + s.input_tokens + s.output_tokens, 0);
  const totalCost = scored.reduce((acc, s) => acc + s.usd_cost, 0);

  return {
    runner_id: runnerId,
    total_questions: total,
    exact_accuracy_pct: Number(((exactCount / total) * 100).toFixed(2)),
    semantic_accuracy_pct: Number(((semanticCount / total) * 100).toFixed(2)),
    mean_entity_f1_pct: Number((meanEntityF1 * 100).toFixed(2)),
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
    "| Runner | Questions | Task Accuracy (±15s %) | Entity F1 (%) | Hallucination Rate (%) | p50 Latency (ms) | p95 Latency (ms) | Total Tokens | Query Cost (USD) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = metrics.map(
    (m) =>
      `| ${m.runner_id} | ${m.total_questions} | ${m.semantic_accuracy_pct.toFixed(1)} | ${m.mean_entity_f1_pct.toFixed(1)} | ${m.hallucination_rate_pct.toFixed(1)} | ${m.latency_p50_ms.toFixed(2)} | ${m.latency_p95_ms.toFixed(2)} | ${m.total_tokens} | $${m.total_usd_cost.toFixed(4)} |`,
  );
  return [...header, ...rows].join("\n");
}
