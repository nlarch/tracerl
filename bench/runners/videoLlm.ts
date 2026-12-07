import { execFile } from "node:child_process";
import { readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Type } from "@google/genai";
import type { BenchmarkQuestion, BenchmarkRunner, RunnerAnswer } from "../src/types.js";

const execFileAsync = promisify(execFile);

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
 * Computes USD cost from token counts using Gemini 2.5 Flash published rates
 * ($0.30 / 1M input tokens, $2.50 / 1M output tokens) by default.
 */
export function estimateGeminiUsdCost(
  inputTokens: number,
  outputTokens: number,
  rates = { inputPerMillion: 0.3, outputPerMillion: 2.5 },
): number {
  const cost =
    (inputTokens / 1_000_000) * rates.inputPerMillion +
    (outputTokens / 1_000_000) * rates.outputPerMillion;
  return Number(cost.toFixed(6));
}

function createOpenRouterVideoLlmResponder(options: {
  videoPath: string;
  apiKey: string;
  modelId: string;
}): VideoLlmResponder {
  const model = options.modelId.includes("/") ? options.modelId : `google/${options.modelId}`;
  let dataUrlPromise: Promise<string> | null = null;

  const ensureVideoDataUrl = async (): Promise<string> => {
    if (!dataUrlPromise) {
      dataUrlPromise = (async () => {
        const sizeBytes = statSync(options.videoPath).size;
        if (sizeBytes <= 14 * 1024 * 1024) {
          return `data:video/mp4;base64,${readFileSync(options.videoPath).toString("base64")}`;
        }
        // Compact 0.25fps 640x240 stream so a 47-min video fits cleanly within inline base64 limits
        const tmpOut = join(tmpdir(), `v2r-bench-video-${process.pid}.mp4`);
        try {
          await execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-i",
              options.videoPath,
              "-vf",
              "fps=0.25,scale=640:240:flags=lanczos",
              "-an",
              "-c:v",
              "libx264",
              "-preset",
              "ultrafast",
              "-crf",
              "34",
              "-pix_fmt",
              "yuv420p",
              tmpOut,
            ],
            { maxBuffer: 10 * 1024 * 1024 },
          );
          const b64 = readFileSync(tmpOut).toString("base64");
          return `data:video/mp4;base64,${b64}`;
        } finally {
          rmSync(tmpOut, { force: true });
        }
      })();
    }
    return dataUrlPromise;
  };

  return async (question: BenchmarkQuestion) => {
    const videoUrl = await ensureVideoDataUrl();
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Video2Relate-Bench",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are analyzing a full surgical video. Answer strictly based on observed video evidence using canonical entity IDs when possible and millisecond timestamps. Return valid JSON { answer_text, cited_entities, cited_timestamps_ms }.",
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `${question.prompt}\nReturn ONLY JSON { answer_text, cited_entities, cited_timestamps_ms }.`,
              },
              { type: "video_url", video_url: { url: videoUrl } },
            ],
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
    const content = payload.choices?.[0]?.message?.content ?? "{}";
    const fenced = /```(?:json)?\s*\n?([\s\S]*?)\n?```/i.exec(content.trim());
    const cleaned = fenced?.[1] ? fenced[1].trim() : content.trim();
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

/**
 * Creates a live Gemini Video-LLM responder (auto-routing to OpenRouter for `sk-or-` keys
 * or Google AI Studio Files API for native `GEMINI_API_KEY`).
 */
export function createGeminiVideoLlmResponder(options: {
  videoPath: string;
  apiKey?: string;
  modelId?: string;
}): VideoLlmResponder {
  const openRouterKey = process.env["OPENROUTER_API_KEY"];
  const geminiKey = process.env["GEMINI_API_KEY"];
  const apiKey = options.apiKey ?? openRouterKey ?? geminiKey;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY or OPENROUTER_API_KEY is required for live VideoLlmRunner");
  }
  const modelId = options.modelId ?? process.env["GEMINI_MODEL"];

  if (apiKey.startsWith("sk-or-") || (!options.apiKey && openRouterKey && !geminiKey)) {
    return createOpenRouterVideoLlmResponder({
      videoPath: options.videoPath,
      apiKey,
      modelId: modelId ?? "google/gemini-3.5-flash-lite",
    });
  }
  const nativeModelId = modelId ?? "gemini-2.5-flash";

  let uploadedFilePromise: Promise<{ uri: string; mimeType: string }> | null = null;

  const ensureUploaded = async (): Promise<{ uri: string; mimeType: string }> => {
    if (!uploadedFilePromise) {
      uploadedFilePromise = (async () => {
        const { GoogleGenAI } = await import("@google/genai");
        const ai = new GoogleGenAI({ apiKey });
        let file = await ai.files.upload({
          file: options.videoPath,
          config: { mimeType: "video/mp4" },
        });
        while (file.state === "PROCESSING") {
          await new Promise((r) => setTimeout(r, 3000));
          if (!file.name) break;
          file = await ai.files.get({ name: file.name });
        }
        if (file.state === "FAILED" || !file.uri) {
          throw new Error(`Gemini file upload failed for ${options.videoPath}: ${file.state}`);
        }
        return { uri: file.uri, mimeType: file.mimeType ?? "video/mp4" };
      })();
    }
    return uploadedFilePromise;
  };

  return async (question: BenchmarkQuestion) => {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const fileRef = await ensureUploaded();

    const response = await ai.models.generateContent({
      model: nativeModelId,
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
          "You are analyzing a full surgical video. Answer strictly based on observed video evidence using canonical entity IDs when possible and millisecond timestamps.",
      },
      contents: [
        {
          role: "user",
          parts: [
            { fileData: { fileUri: fileRef.uri, mimeType: fileRef.mimeType } },
            {
              text: `${question.prompt}\nReturn JSON { answer_text, cited_entities, cited_timestamps_ms }.`,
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
