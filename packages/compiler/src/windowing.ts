import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface WindowSpec {
  window_id: string;
  index: number;
  t_start_ms: number;
  t_end_ms: number;
}

/**
 * Slices `durationMs` into deterministic overlapping windows (`windowSec` = 60s,
 * `overlapSec` = 15s -> `stride` = 45s) with IDs `<cartridgeId>-w<NNN>`.
 */
export function computeWindows(
  cartridgeId: string,
  durationMs: number,
  windowSec = 60,
  overlapSec = 15,
): WindowSpec[] {
  if (durationMs < 0 || !Number.isFinite(durationMs)) {
    throw new RangeError(`durationMs must be >= 0, got ${durationMs}`);
  }
  if (windowSec <= 0 || overlapSec < 0 || overlapSec >= windowSec) {
    throw new RangeError(
      `Invalid window/overlap configuration: windowSec=${windowSec}, overlapSec=${overlapSec}`,
    );
  }
  if (durationMs === 0) {
    return [];
  }

  const windowMs = windowSec * 1000;
  const strideMs = (windowSec - overlapSec) * 1000;
  const windows: WindowSpec[] = [];

  let index = 0;
  let startMs = 0;

  while (startMs < durationMs) {
    const endMs = Math.min(durationMs, startMs + windowMs);
    const padded = String(index).padStart(3, "0");
    windows.push({
      window_id: `${cartridgeId}-w${padded}`,
      index,
      t_start_ms: startMs,
      t_end_ms: endMs,
    });
    if (endMs >= durationMs) {
      break;
    }
    startMs += strideMs;
    index++;
  }

  return windows;
}

/**
 * Builds deterministic `ffmpeg` arguments to extract one window segment `[t_start_ms, t_end_ms]`.
 */
export function buildFfmpegSegmentArgs(
  conditionedMp4: string,
  window: WindowSpec,
  outSegmentMp4: string,
): string[] {
  const ss = (window.t_start_ms / 1000).toFixed(3);
  const duration = Math.max(0.001, (window.t_end_ms - window.t_start_ms) / 1000).toFixed(3);
  return [
    "-y",
    "-ss",
    ss,
    "-i",
    conditionedMp4,
    "-t",
    duration,
    "-c",
    "copy",
    "-avoid_negative_ts",
    "make_zero",
    outSegmentMp4,
  ];
}

/**
 * Extracts a window segment `.mp4` using `ffmpeg`.
 */
export async function extractWindowSegment(
  conditionedMp4: string,
  window: WindowSpec,
  outSegmentMp4: string,
  ffmpegBin = "ffmpeg",
): Promise<string> {
  mkdirSync(dirname(outSegmentMp4), { recursive: true });
  const args = buildFfmpegSegmentArgs(conditionedMp4, window, outSegmentMp4);
  await execFileAsync(ffmpegBin, args);
  return outSegmentMp4;
}
