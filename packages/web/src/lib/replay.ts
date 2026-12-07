/**
 * Pure replay logic (unit-tested): clip window around a chain event and
 * validation of a locally dropped .mp4 against manifest.json.
 */
import type { Manifest } from "../domain/schema";

export const PRE_ROLL_MS = 2000;
export const POST_ROLL_MS = 2000;
export const DURATION_TOLERANCE_MS = 2000;
export const SIZE_TOLERANCE = 0.01;

export interface Clip {
  startS: number;
  endS: number;
}

/** [t - 2 s, t + 2 s] clamped to the video, in seconds (HTMLMediaElement units). */
export function clipFor(tMs: number, videoDurationS: number | null): Clip {
  const max = videoDurationS !== null && Number.isFinite(videoDurationS) ? videoDurationS : Number.POSITIVE_INFINITY;
  const startS = Math.min(Math.max(0, (tMs - PRE_ROLL_MS) / 1000), max);
  const endS = Math.min(Math.max(startS, (tMs + POST_ROLL_MS) / 1000), max);
  return { startS, endS };
}

export type VideoCheck =
  | { level: "ok"; message: string }
  | { level: "warn"; message: string }
  | { level: "error"; message: string };

export function checkVideoFile(file: { name: string; size: number; type: string }, manifest: Manifest): VideoCheck[] {
  const out: VideoCheck[] = [];
  if (!/\.mp4$/i.test(file.name) && file.type !== "video/mp4") {
    out.push({ level: "error", message: `${file.name} is not an .mp4 file.` });
    return out;
  }
  const ref = manifest.video;
  if (!ref) {
    out.push({ level: "warn", message: "This cartridge has no source video in manifest.json: timestamps are synthetic, sync is best-effort." });
    return out;
  }
  if (ref.bytes === null) {
    out.push({ level: "warn", message: `manifest.json does not record the size of ${ref.file}: only the duration will be checked.` });
    return out;
  }
  const rel = Math.abs(file.size - ref.bytes) / ref.bytes;
  if (rel <= SIZE_TOLERANCE) out.push({ level: "ok", message: `Size matches ${ref.file}.` });
  else out.push({ level: "warn", message: `Size differs from ${ref.file} by ${(rel * 100).toFixed(1)}%: is this the same video?` });
  return out;
}

export function checkVideoDuration(durationS: number, manifest: Manifest, cartridgeDurationMs: number): VideoCheck {
  const refMs = manifest.video?.duration_ms ?? cartridgeDurationMs;
  const diff = Math.abs(durationS * 1000 - refMs);
  if (diff <= DURATION_TOLERANCE_MS) return { level: "ok", message: "Duration matches the cartridge." };
  return {
    level: manifest.video ? "error" : "warn",
    message: `Video lasts ${Math.round(durationS)} s but the cartridge covers ${Math.round(refMs / 1000)} s: timestamps will not line up.`,
  };
}
