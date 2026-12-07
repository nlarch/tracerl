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
 * Parses and validates raw VLM response text against `VlmWindowOutputSchema`.
 */
export function parseAndValidateVlmOutput(
  rawText: string,
  expectedWindow: WindowSpec,
): VlmWindowOutput {
  const cleaned = extractJsonText(rawText);
  const parsedJson: unknown = JSON.parse(cleaned);
  const validated = VlmWindowOutputSchema.parse(parsedJson);
  return {
    ...validated,
    window_id: expectedWindow.window_id,
    t_start_ms: expectedWindow.t_start_ms,
    t_end_ms: expectedWindow.t_end_ms,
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
    maxRetries = 3,
    baseDelayMs = 50,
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
  if (existing && existing.cache_key === cacheKey && existing.parsed_output) {
    return existing.parsed_output;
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
 * Live Gemini VLM provider (temperature 0, strict JSON mime type).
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
    this.modelId = options.modelId ?? "gemini-2.5-flash";
  }

  async perceiveWindow(req: PerceptionRequest): Promise<PerceptionRawResponse> {
    const modName = "@google/genai";
    const mod = (await import(modName)) as {
      GoogleGenAI: new (opts: { apiKey: string }) => {
        models: {
          generateContent: (args: Record<string, unknown>) => Promise<{ text?: string }>;
        };
      };
    };
    const ai = new mod.GoogleGenAI({ apiKey: this.apiKey });
    const videoBase64 = readFileSync(req.segmentPath).toString("base64");

    const response = await ai.models.generateContent({
      model: this.modelId,
      config: {
        temperature: 0,
        responseMimeType: "application/json",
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
