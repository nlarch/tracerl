import { z } from "zod";

export const RunnerIdSchema = z.enum(["video_llm", "frame_rag", "relate_template"]);
export type RunnerId = z.infer<typeof RunnerIdSchema>;

export const QueryKindSchema = z.enum(["q0", "q1", "q2", "q3", "q4", "q5"]);
export type QueryKind = z.infer<typeof QueryKindSchema>;

export const BenchmarkQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  prompt: z.string().min(1),
  query_kind: QueryKindSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  expected_entities: z.array(z.string()),
  expected_timestamps_ms: z.array(z.number().int().nonnegative()),
  expected_exact_answer: z.string().min(1),
});
export type BenchmarkQuestion = z.infer<typeof BenchmarkQuestionSchema>;

export const BenchmarkQuestionsFileSchema = z.object({
  version: z.string().min(1),
  cartridge_id: z.string().min(1),
  description: z.string().optional(),
  questions: z.array(BenchmarkQuestionSchema).min(1),
});
export type BenchmarkQuestionsFile = z.infer<typeof BenchmarkQuestionsFileSchema>;

export const RunnerAnswerSchema = z.object({
  question_id: z.string().min(1),
  runner_id: RunnerIdSchema,
  answer_text: z.string(),
  cited_entities: z.array(z.string()),
  cited_timestamps_ms: z.array(z.number().int()),
  latency_ms: z.number().nonnegative(),
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  usd_cost: z.number().nonnegative(),
  cached: z.boolean().default(false),
});
export type RunnerAnswer = z.infer<typeof RunnerAnswerSchema>;

export interface ScoredQuestionResult extends RunnerAnswer {
  exact_match: boolean;
  /** Semantic / tolerance-based pass: entity F1 >= 0.75 & timestamps within ±15s, or semantic negation credit. */
  semantic_match: boolean;
  /** Set F1 score (0..1) on canonical entity IDs cited vs expected. */
  entity_f1: number;
  /** Temporal accuracy (0..1): fraction of expected timestamps matched within ±15s. */
  temporal_acc_15s: number;
  hallucinated: boolean;
  hallucination_reasons: string[];
}

export interface RunnerMetrics {
  runner_id: RunnerId;
  total_questions: number;
  exact_accuracy_pct: number;
  semantic_accuracy_pct: number;
  mean_entity_f1_pct: number;
  hallucination_rate_pct: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  total_tokens: number;
  total_usd_cost: number;
}

export interface BenchmarkRunner {
  readonly id: RunnerId;
  answer(question: BenchmarkQuestion): Promise<RunnerAnswer>;
}
