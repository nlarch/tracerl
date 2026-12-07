import { Type } from "@google/genai";
import {
  cosineSimilarity,
  createMockEmbedder,
  type CanonicalGraph,
  type Embedder,
} from "@v2r/core";
import type { BenchmarkQuestion, BenchmarkRunner, RunnerAnswer } from "../src/types.js";
import { estimateGeminiUsdCost } from "./videoLlm.js";

export interface RetrievedRagDoc {
  id: string;
  t_ms: number;
  text: string;
  score: number;
}

export type FrameRagSynthesizer = (
  question: BenchmarkQuestion,
  docs: readonly RetrievedRagDoc[],
) => Promise<{
  answer_text: string;
  cited_entities: string[];
  cited_timestamps_ms: number[];
  input_tokens: number;
  output_tokens: number;
  usd_cost: number;
}>;

/**
 * Creates a live Gemini text synthesizer for the Frame-RAG baseline over retrieved P2 docs.
 */
export function createGeminiFrameRagSynthesizer(options: {
  apiKey?: string;
  modelId?: string;
} = {}): FrameRagSynthesizer {
  const openRouterKey = process.env["OPENROUTER_API_KEY"];
  const geminiKey = process.env["GEMINI_API_KEY"];
  const apiKey = options.apiKey ?? openRouterKey ?? geminiKey;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY or OPENROUTER_API_KEY is required for live Frame-RAG synthesis");
  }
  const modelId = options.modelId ?? process.env["GEMINI_MODEL"];

  if (apiKey.startsWith("sk-or-") || (!options.apiKey && openRouterKey && !geminiKey)) {
    const resolvedOr = modelId ?? "google/gemini-3.5-flash-lite";
    const orModel = resolvedOr.includes("/") ? resolvedOr : `google/${resolvedOr}`;
    return async (question, docs) => {
      const context = docs
        .map(
          (d, i) => `[${i + 1}] id=${d.id} t_ms=${d.t_ms} score=${d.score.toFixed(3)}: ${d.text}`,
        )
        .join("\n");
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Video2Relate-Bench",
        },
        body: JSON.stringify({
          model: orModel,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "Answer the surgical question using ONLY the retrieved video window captions and event snippets below. Return JSON { answer_text, cited_entities, cited_timestamps_ms }.",
            },
            {
              role: "user",
              content: `Retrieved snippets:\n${context}\n\nQuestion: ${question.prompt}\nReturn ONLY JSON { answer_text, cited_entities, cited_timestamps_ms }.`,
            },
          ],
        }),
      });
      const bodyText = await response.text();
      if (!response.ok) {
        throw new Error(`OpenRouter HTTP ${response.status}: ${bodyText.slice(0, 400)}`);
      }
      const payload = JSON.parse(bodyText) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
      };
      const rawContent = payload.choices?.[0]?.message?.content ?? "{}";
      const fenced = /```(?:json)?\s*\n?([\s\S]*?)\n?```/i.exec(rawContent.trim());
      const cleaned = fenced?.[1] ? fenced[1].trim() : rawContent.trim();
      const first = cleaned.indexOf("{");
      const last = cleaned.lastIndexOf("}");
      const jsonStr = first !== -1 && last > first ? cleaned.slice(first, last + 1) : cleaned;
      const parsed = JSON.parse(jsonStr) as {
        answer_text?: string;
        cited_entities?: string[];
        cited_timestamps_ms?: number[];
      };
      const inputTokens = payload.usage?.prompt_tokens ?? 0;
      const outputTokens = payload.usage?.completion_tokens ?? 0;
      const usdCost =
        typeof payload.usage?.cost === "number"
          ? Number(payload.usage.cost.toFixed(6))
          : estimateGeminiUsdCost(inputTokens, outputTokens);
      return {
        answer_text: String(parsed.answer_text ?? ""),
        cited_entities: Array.isArray(parsed.cited_entities) ? parsed.cited_entities : [],
        cited_timestamps_ms: Array.isArray(parsed.cited_timestamps_ms)
          ? parsed.cited_timestamps_ms.map((n) => Math.trunc(Number(n)))
          : [],
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        usd_cost: usdCost,
      };
    };
  }

  return async (question, docs) => {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const context = docs
      .map((d, i) => `[${i + 1}] id=${d.id} t_ms=${d.t_ms} score=${d.score.toFixed(3)}: ${d.text}`)
      .join("\n");

    const response = await ai.models.generateContent({
      model: modelId ?? "gemini-2.5-flash",
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer_text: { type: Type.STRING },
            cited_entities: { type: Type.ARRAY, items: { type: Type.STRING } },
            cited_timestamps_ms: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          },
          required: ["answer_text", "cited_entities", "cited_timestamps_ms"],
        },
        systemInstruction:
          "Answer the surgical question using ONLY the retrieved video window captions and event snippets below.",
      },
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Retrieved snippets:\n${context}\n\nQuestion: ${question.prompt}\nReturn JSON { answer_text, cited_entities, cited_timestamps_ms }.`,
            },
          ],
        },
      ],
    });

    const parsed = JSON.parse(response.text ?? "{}") as {
      answer_text?: string;
      cited_entities?: string[];
      cited_timestamps_ms?: number[];
    };
    const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

    return {
      answer_text: String(parsed.answer_text ?? ""),
      cited_entities: Array.isArray(parsed.cited_entities) ? parsed.cited_entities : [],
      cited_timestamps_ms: Array.isArray(parsed.cited_timestamps_ms)
        ? parsed.cited_timestamps_ms.map((n) => Math.trunc(Number(n)))
        : [],
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      usd_cost: estimateGeminiUsdCost(inputTokens, outputTokens),
    };
  };
}

/**
 * Runner B: Frame-RAG baseline retrieving top-k P2 window captions + event descriptions
 * over local/mock embeddings, with optional LLM synthesis.
 */
export class FrameRagRunner implements BenchmarkRunner {
  readonly id = "frame_rag" as const;
  private readonly graph: CanonicalGraph;
  private readonly embedder: Embedder;
  private readonly topK: number;
  private readonly synthesizer?: FrameRagSynthesizer;
  private cachedDocsPromise: Promise<Array<{ id: string; t_ms: number; text: string; vec: number[] }>> | null =
    null;

  constructor(options: {
    graph: CanonicalGraph;
    embedder?: Embedder;
    topK?: number;
    synthesizer?: FrameRagSynthesizer;
  }) {
    this.graph = options.graph;
    this.embedder = options.embedder ?? createMockEmbedder();
    this.topK = options.topK ?? 5;
    this.synthesizer = options.synthesizer;
  }

  private async getIndexedDocs(): Promise<
    Array<{ id: string; t_ms: number; text: string; vec: number[] }>
  > {
    if (!this.cachedDocsPromise) {
      this.cachedDocsPromise = (async () => {
        const winTexts = this.graph.windows.map((w) => w.caption);
        const winVecs = await this.embedder.embedBatch(winTexts);
        const winDocs = this.graph.windows.map((w, idx) => ({
          id: w.id,
          t_ms: w.t_start_ms,
          text: w.caption,
          vec: winVecs[idx] ?? [],
        }));
        const evDocs = this.graph.events.map((ev) => ({
          id: ev.id,
          t_ms: ev.t_ms,
          text: `${ev.type}: ${ev.description}`,
          vec: ev.embedding,
        }));
        return [...winDocs, ...evDocs];
      })();
    }
    return this.cachedDocsPromise;
  }

  async answer(question: BenchmarkQuestion): Promise<RunnerAnswer> {
    const t0 = performance.now();
    const qVec = await this.embedder.embed(question.prompt);
    const docs = await this.getIndexedDocs();

    const ranked: RetrievedRagDoc[] = docs
      .map((doc) => ({
        id: doc.id,
        t_ms: doc.t_ms,
        text: doc.text,
        score: cosineSimilarity(qVec, doc.vec),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, this.topK);

    if (this.synthesizer) {
      const synth = await this.synthesizer(question, ranked);
      const latencyMs = Number((performance.now() - t0).toFixed(3));
      return {
        question_id: question.id,
        runner_id: this.id,
        answer_text: synth.answer_text,
        cited_entities: synth.cited_entities,
        cited_timestamps_ms: synth.cited_timestamps_ms,
        latency_ms: latencyMs,
        input_tokens: synth.input_tokens,
        output_tokens: synth.output_tokens,
        usd_cost: synth.usd_cost,
        cached: false,
      };
    }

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
