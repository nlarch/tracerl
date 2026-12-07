import {
  cosineSimilarity,
  createMockEmbedder,
  type CanonicalGraph,
  type Embedder,
} from "@v2r/core";
import type { BenchmarkQuestion, BenchmarkRunner, RunnerAnswer } from "../src/types.js";

/**
 * Runner B: Frame-RAG baseline retrieving top-k P2 window captions + event descriptions
 * over local/mock embeddings.
 */
export class FrameRagRunner implements BenchmarkRunner {
  readonly id = "frame_rag" as const;
  private readonly graph: CanonicalGraph;
  private readonly embedder: Embedder;
  private readonly topK: number;

  constructor(options: { graph: CanonicalGraph; embedder?: Embedder; topK?: number }) {
    this.graph = options.graph;
    this.embedder = options.embedder ?? createMockEmbedder();
    this.topK = options.topK ?? 3;
  }

  async answer(question: BenchmarkQuestion): Promise<RunnerAnswer> {
    const t0 = performance.now();
    const qVec = await this.embedder.embed(question.prompt);

    const windowDocs = await Promise.all(
      this.graph.windows.map(async (w) => ({
        id: w.id,
        t_ms: w.t_start_ms,
        text: w.caption,
        vec: await this.embedder.embed(w.caption),
      })),
    );

    const ranked = windowDocs
      .map((doc) => ({
        ...doc,
        score: cosineSimilarity(qVec, doc.vec),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, this.topK);

    const latencyMs = Number((performance.now() - t0).toFixed(3));
    return {
      question_id: question.id,
      runner_id: this.id,
      answer_text: ranked.map((r) => `${r.id}@${r.t_ms}:${r.text}`).join(" | "),
      cited_entities: [],
      cited_timestamps_ms: ranked.map((r) => r.t_ms),
      latency_ms: latencyMs,
      input_tokens: Math.max(10, Math.round(question.prompt.length / 4)),
      output_tokens: 60,
      usd_cost: 0,
      cached: false,
    };
  }
}
