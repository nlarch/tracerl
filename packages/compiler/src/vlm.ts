import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { VlmWindowOutputSchema, type Registry, type VlmWindowOutput } from "@v2r/core";
import {
  computeCacheKey,
  readVlmCache,
  writeRawVlmCache,
  type CachedVlmEntry,
} from "./cache.js";
import { buildWindowPrompt } from "./prompt.js";
import type { WindowSpec } from "./windowing.js";

export interface PerceptionRequest {
  window: WindowSpec;
  segmentPath: string;
  systemPrompt: string;
  userPrompt: string;
}

export interface PerceptionRawResponse {
  rawText: string;
  model: string;
}

export interface PerceptionProvider {
  readonly modelId: string;
  perceiveWindow(req: PerceptionRequest): Promise<PerceptionRawResponse>;
}

/**
 * Strips optional markdown code fences or leading/trailing prose around a JSON object.
 */
export function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /```(?:json)?\s*\n?([\s\S]*?)\n?```/i.exec(trimmed);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : trimmed;
  if (candidate.startsWith("{") && candidate.endsWith("}")) {
    return candidate;
  }
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

/**
 * Normalizes event timestamps to global video milliseconds when a VLM emits
 * segment-relative offsets (`0..windowDuration`) on windows with `t_start_ms > 0`,
 * and clamps small boundary jitter (`<= 2000 ms`) into `[t_start_ms, t_end_ms]`.
 */
function normalizeEventTimestamp(tMs: number, win: WindowSpec): number {
  const winDur = Math.max(0, win.t_end_ms - win.t_start_ms);
  let normalized = Math.round(tMs);
  if (
    win.t_start_ms > 0 &&
    normalized < win.t_start_ms &&
    normalized <= winDur + 2_000
  ) {
    normalized += win.t_start_ms;
  }
  if (normalized >= win.t_start_ms - 2_000 && normalized < win.t_start_ms) {
    normalized = win.t_start_ms;
  } else if (normalized > win.t_end_ms && normalized <= win.t_end_ms + 2_000) {
    normalized = win.t_end_ms;
  }
  return Math.max(0, normalized);
}

/**
 * Parses and validates raw VLM response text against `VlmWindowOutputSchema`.
 */
export function parseAndValidateVlmOutput(
  rawText: string,
  expectedWindow: WindowSpec,
): VlmWindowOutput {
  const cleaned = extractJsonText(rawText);
  const parsedJson: unknown = JSON.parse(cleaned);
  if (parsedJson && typeof parsedJson === "object" && Array.isArray((parsedJson as { events?: unknown }).events)) {
    const obj = parsedJson as { events: Array<Record<string, unknown>> };
    obj.events = obj.events.map((ev) => {
      if (!ev || typeof ev !== "object") return ev;
      const copy: Record<string, unknown> = { ...ev };
      if ((copy["actor"] === undefined || copy["actor"] === null || copy["actor"] === "") && copy["type"] === "PHASE") {
        copy["actor"] = "surgeon_main";
      }
      if (!Array.isArray(copy["targets"])) {
        copy["targets"] = [];
      }
      if (typeof copy["confidence"] === "number") {
        copy["confidence"] = Math.max(0, Math.min(1, copy["confidence"]));
      } else {
        copy["confidence"] = 0.85;
      }
      return copy;
    });
  }
  const validated = VlmWindowOutputSchema.parse(parsedJson);
  return {
    ...validated,
    window_id: expectedWindow.window_id,
    t_start_ms: expectedWindow.t_start_ms,
    t_end_ms: expectedWindow.t_end_ms,
    events: validated.events.map((ev) => ({
      ...ev,
      t_ms: normalizeEventTimestamp(ev.t_ms, expectedWindow),
    })),
  };
}

/**
 * Runs VLM perception for one window with idempotent disk caching:
 * 1. Returns cached `parsed_output` if `cache_key` matches.
 * 2. Retries transient provider errors with exponential backoff (max 3 retries).
 * 3. ALWAYS persists raw API response to `cache/<id>/vlm/<window_id>.json` BEFORE parsing.
 */
export async function perceiveWindowWithCache(options: {
  provider: PerceptionProvider;
  cacheRootDir: string;
  registry: Registry;
  window: WindowSpec;
  segmentPath: string;
  segmentHash?: string;
  previousCaption?: string;
  maxRetries?: number;
  baseDelayMs?: number;
}): Promise<VlmWindowOutput> {
  const {
    provider,
    cacheRootDir,
    registry,
    window,
    segmentPath,
    previousCaption,
    maxRetries = 4,
    baseDelayMs = 2000,
  } = options;

  const built = buildWindowPrompt({ registry, window, previousCaption });
  const segmentHash =
    options.segmentHash ??
    createHash("sha256").update(readFileSync(segmentPath)).digest("hex");
  const cacheKey = computeCacheKey({
    windowId: window.window_id,
    segmentHash,
    promptHash: built.promptHash,
    model: provider.modelId,
    registryVersion: registry.version,
  });

  const existing = readVlmCache(cacheRootDir, window.window_id);
  const matchesExisting =
    existing &&
    (existing.cache_key === cacheKey ||
      (existing.prompt_hash === built.promptHash &&
        existing.model === provider.modelId &&
        existing.registry_version === registry.version &&
        existing.t_start_ms === window.t_start_ms &&
        existing.t_end_ms === window.t_end_ms));
  if (matchesExisting && existing.parsed_output) {
    return existing.parsed_output;
  }
  if (matchesExisting && existing.raw_response_text) {
    try {
      const rescued = parseAndValidateVlmOutput(existing.raw_response_text, window);
      writeRawVlmCache(cacheRootDir, {
        ...existing,
        parsed_output: rescued,
        parse_error: undefined,
      });
      return rescued;
    } catch {
      // Fall through to re-query provider if raw cached response cannot be parsed
    }
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const rawResp = await provider.perceiveWindow({
        window,
        segmentPath,
        systemPrompt: built.systemPrompt,
        userPrompt: built.userPrompt,
      });

      const baseEntry: CachedVlmEntry = {
        cache_key: cacheKey,
        window_id: window.window_id,
        t_start_ms: window.t_start_ms,
        t_end_ms: window.t_end_ms,
        model: rawResp.model,
        prompt_hash: built.promptHash,
        registry_version: registry.version,
        raw_response_text: rawResp.rawText,
        cached_at: new Date().toISOString(),
      };

      // Write raw response to disk BEFORE parsing
      writeRawVlmCache(cacheRootDir, baseEntry);

      try {
        const parsedOutput = parseAndValidateVlmOutput(rawResp.rawText, window);
        writeRawVlmCache(cacheRootDir, {
          ...baseEntry,
          parsed_output: parsedOutput,
        });
        return parsedOutput;
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        writeRawVlmCache(cacheRootDir, {
          ...baseEntry,
          parse_error: msg,
        });
        throw parseErr;
      }
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const waitMs = baseDelayMs * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Deterministic offline `PerceptionProvider` for unit tests and mocked pipeline verification.
 */
export class MockPerceptionProvider implements PerceptionProvider {
  readonly modelId = "mock-gemini-offline";
  private readonly responder: (req: PerceptionRequest) => string;

  constructor(responder?: (req: PerceptionRequest) => string) {
    this.responder =
      responder ??
      ((req) =>
        JSON.stringify({
          window_id: req.window.window_id,
          t_start_ms: req.window.t_start_ms,
          t_end_ms: req.window.t_end_ms,
          caption: `Observed window ${req.window.window_id}`,
          events: [],
        }));
  }

  async perceiveWindow(req: PerceptionRequest): Promise<PerceptionRawResponse> {
    return {
      rawText: this.responder(req),
      model: this.modelId,
    };
  }
}

/**
 * Live Gemini VLM provider (temperature 0, strict JSON `responseSchema`).
 * Lazily imports `@google/genai` only when invoked.
 */
export class GeminiPerceptionProvider implements PerceptionProvider {
  readonly modelId: string;
  private readonly apiKey: string;

  constructor(options: { apiKey?: string; modelId?: string } = {}) {
    const key = options.apiKey ?? process.env["GEMINI_API_KEY"];
    if (!key) {
      throw new Error("GEMINI_API_KEY is required for GeminiPerceptionProvider");
    }
    this.apiKey = key;
    this.modelId = options.modelId ?? process.env["GEMINI_MODEL"] ?? "gemini-2.5-flash";
  }

  async perceiveWindow(req: PerceptionRequest): Promise<PerceptionRawResponse> {
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey: this.apiKey });
    const videoBase64 = readFileSync(req.segmentPath).toString("base64");

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        window_id: { type: Type.STRING },
        t_start_ms: { type: Type.INTEGER },
        t_end_ms: { type: Type.INTEGER },
        caption: { type: Type.STRING },
        events: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                enum: [
                  "CONTACT",
                  "HANDOVER",
                  "PICKUP",
                  "PLACE",
                  "DRAPE",
                  "REPLACE",
                  "STERILIZE",
                  "REGLOVE",
                  "REGOWN",
                  "ENTER_ZONE",
                  "EXIT_ZONE",
                  "BREACH_SUSPECT",
                  "PHASE",
                ],
              },
              t_ms: { type: Type.INTEGER },
              camera: { type: Type.STRING, enum: ["A", "B", "AB"] },
              actor: { type: Type.STRING },
              targets: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              zone: { type: Type.STRING, nullable: true },
              description: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
            },
            required: ["type", "t_ms", "camera", "actor", "targets", "description", "confidence"],
          },
        },
      },
      required: ["window_id", "t_start_ms", "t_end_ms", "caption", "events"],
    };

    const response = await ai.models.generateContent({
      model: this.modelId,
      config: {
        temperature: 0,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema,
        systemInstruction: req.systemPrompt,
      },
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: "video/mp4", data: videoBase64 } },
            { text: req.userPrompt },
          ],
        },
      ],
    });

    const rawText = response.text ?? "";
    if (!rawText) {
      throw new Error(`Gemini returned empty text for ${req.window.window_id}`);
    }
    return { rawText, model: this.modelId };
  }
}

/**
 * Live OpenRouter VLM provider (`https://openrouter.ai/api/v1/chat/completions`),
 * routing `google/gemini-2.5-flash` with base64 MP4 `video_url` and JSON output mode.
 */
export class OpenRouterPerceptionProvider implements PerceptionProvider {
  readonly modelId: string;
  private readonly apiKey: string;

  constructor(options: { apiKey?: string; modelId?: string } = {}) {
    const key =
      options.apiKey ??
      process.env["OPENROUTER_API_KEY"] ??
      process.env["GEMINI_API_KEY"];
    if (!key) {
      throw new Error("OPENROUTER_API_KEY or GEMINI_API_KEY is required for OpenRouterPerceptionProvider");
    }
    this.apiKey = key;
    const rawModel = options.modelId ?? process.env["GEMINI_MODEL"] ?? "google/gemini-3.5-flash";
    this.modelId = rawModel.includes("/") ? rawModel : `google/${rawModel}`;
  }

  async perceiveWindow(req: PerceptionRequest): Promise<PerceptionRawResponse> {
    const videoBase64 = readFileSync(req.segmentPath).toString("base64");
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Video2Relate",
      },
      body: JSON.stringify({
        model: this.modelId,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: req.systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: req.userPrompt },
              {
                type: "video_url",
                video_url: { url: `data:video/mp4;base64,${videoBase64}` },
              },
            ],
          },
        ],
      }),
    });

    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(
        `OpenRouter HTTP ${response.status} for ${req.window.window_id}: ${bodyText.slice(0, 500)}`,
      );
    }

    const parsed = JSON.parse(bodyText) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (parsed.error?.message) {
      throw new Error(`OpenRouter error for ${req.window.window_id}: ${parsed.error.message}`);
    }
    const rawText = parsed.choices?.[0]?.message?.content ?? "";
    if (!rawText) {
      throw new Error(`OpenRouter returned empty content for ${req.window.window_id}`);
    }
    return { rawText, model: this.modelId };
  }
}

/**
 * Selects OpenRouter when `OPENROUTER_API_KEY` is set or the provided key starts with `sk-or-`,
 * otherwise uses Google AI Studio `GeminiPerceptionProvider`.
 */
export function createDefaultPerceptionProvider(
  options: { apiKey?: string; modelId?: string } = {},
): PerceptionProvider {
  const explicit = options.apiKey;
  const openRouterKey = process.env["OPENROUTER_API_KEY"];
  const geminiKey = process.env["GEMINI_API_KEY"];
  const key = explicit ?? openRouterKey ?? geminiKey;
  if (!key) {
    throw new Error("GEMINI_API_KEY or OPENROUTER_API_KEY is required");
  }
  if (key.startsWith("sk-or-") || (!explicit && openRouterKey && !geminiKey)) {
    return new OpenRouterPerceptionProvider({ apiKey: key, modelId: options.modelId });
  }
  return new GeminiPerceptionProvider({ apiKey: key, modelId: options.modelId });
}
