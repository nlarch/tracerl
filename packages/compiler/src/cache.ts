import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { VlmWindowOutputSchema, type VlmWindowOutput } from "@v2r/core";

export const CachedVlmEntrySchema = z.object({
  cache_key: z.string().min(1),
  window_id: z.string().min(1),
  t_start_ms: z.number().int().nonnegative(),
  t_end_ms: z.number().int().nonnegative(),
  model: z.string().min(1),
  prompt_hash: z.string().min(1),
  registry_version: z.string().min(1),
  raw_response_text: z.string(),
  parsed_output: VlmWindowOutputSchema.optional(),
  parse_error: z.string().optional(),
  cached_at: z.string().min(1),
});
export type CachedVlmEntry = z.infer<typeof CachedVlmEntrySchema>;

/**
 * Computes a deterministic cache key from segment content hash, prompt hash, model, and registry version.
 */
export function computeCacheKey(input: {
  windowId: string;
  segmentHash: string;
  promptHash: string;
  model: string;
  registryVersion: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        input.windowId,
        input.segmentHash,
        input.promptHash,
        input.model,
        input.registryVersion,
      ]),
    )
    .digest("hex");
}

export function getVlmCacheDir(cacheRootDir: string): string {
  return join(cacheRootDir, "vlm");
}

export function getVlmCacheFilePath(cacheRootDir: string, windowId: string): string {
  return join(getVlmCacheDir(cacheRootDir), `${windowId}.json`);
}

/**
 * Persists raw VLM output to `cache/<id>/vlm/<window_id>.json` BEFORE parsing.
 */
export function writeRawVlmCache(cacheRootDir: string, entry: CachedVlmEntry): string {
  const dir = getVlmCacheDir(cacheRootDir);
  mkdirSync(dir, { recursive: true });
  const filePath = getVlmCacheFilePath(cacheRootDir, entry.window_id);
  const validated = CachedVlmEntrySchema.parse(entry);
  writeFileSync(filePath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  return filePath;
}

/**
 * Reads a cached window entry if present and valid against `CachedVlmEntrySchema`.
 */
export function readVlmCache(cacheRootDir: string, windowId: string): CachedVlmEntry | null {
  const filePath = getVlmCacheFilePath(cacheRootDir, windowId);
  if (!existsSync(filePath)) {
    return null;
  }
  const raw: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  return CachedVlmEntrySchema.parse(raw);
}

/**
 * Loads all parsed `VlmWindowOutput` entries from `cache/<id>/vlm/` sorted deterministically.
 */
export function loadCachedVlmOutputs(cacheRootDir: string): {
  outputs: VlmWindowOutput[];
  vlmModel: string;
  promptHash: string;
} {
  const dir = getVlmCacheDir(cacheRootDir);
  if (!existsSync(dir)) {
    throw new Error(`VLM cache directory does not exist: ${dir}`);
  }
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (files.length === 0) {
    throw new Error(`No cached VLM window files found in ${dir}`);
  }

  const entries: CachedVlmEntry[] = [];
  for (const file of files) {
    const raw: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const parsed = CachedVlmEntrySchema.parse(raw);
    if (!parsed.parsed_output) {
      throw new Error(
        `Cached window "${parsed.window_id}" has no parsed_output (parse_error=${parsed.parse_error ?? "none"})`,
      );
    }
    entries.push(parsed);
  }

  entries.sort((a, b) => {
    if (a.t_start_ms !== b.t_start_ms) return a.t_start_ms - b.t_start_ms;
    return a.window_id.localeCompare(b.window_id);
  });

  const first = entries[0];
  return {
    outputs: entries.map((e) => e.parsed_output as VlmWindowOutput),
    vlmModel: first?.model ?? "cached",
    promptHash: first?.prompt_hash ?? "cached",
  };
}
