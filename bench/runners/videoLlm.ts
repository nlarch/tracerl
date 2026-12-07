import type { BenchmarkQuestion, BenchmarkRunner, RunnerAnswer } from "../src/types.js";

export interface VideoLlmResponder {
  (question: BenchmarkQuestion): Promise<{
    answer_text: string;
    cited_entities: string[];
    cited_timestamps_ms: number[];
    input_tokens: number;
    output_tokens: number;
    usd_cost: number;
  }>;
}

/**
 * Runner A: Raw Video-LLM baseline (pluggable responder; defaults to deterministic offline mock).
 */
export class VideoLlmRunner implements BenchmarkRunner {
  readonly id = "video_llm" as const;
  private readonly responder: VideoLlmResponder;

  constructor(responder?: VideoLlmResponder) {
    this.responder =
      responder ??
      (async (q) => ({
        answer_text: `unstructured_video_llm_guess:${q.id}`,
        cited_entities: [],
        cited_timestamps_ms: [],
        input_tokens: 1200,
        output_tokens: 85,
        usd_cost: 0.0015,
      }));
  }

  async answer(question: BenchmarkQuestion): Promise<RunnerAnswer> {
    const t0 = performance.now();
    const res = await this.responder(question);
    const latencyMs = Number((performance.now() - t0).toFixed(3));
    return {
      question_id: question.id,
      runner_id: this.id,
      answer_text: res.answer_text,
      cited_entities: res.cited_entities,
      cited_timestamps_ms: res.cited_timestamps_ms,
      latency_ms: latencyMs,
      input_tokens: res.input_tokens,
      output_tokens: res.output_tokens,
      usd_cost: res.usd_cost,
      cached: false,
    };
  }
}
