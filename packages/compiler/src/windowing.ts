import { execFile } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { formatMsAsHms, writeDualCamOverlayPng } from "./overlayPng.js";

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
 * Builds deterministic `ffmpeg` arguments to extract one window segment `[t_start_ms, t_end_ms]`
 * from an all-keyframe conditioned stream, optionally burning a per-window global timecode banner.
 */
export function buildFfmpegSegmentArgs(
  conditionedMp4: string,
  window: WindowSpec,
  outSegmentMp4: string,
  overlayPngPath?: string,
): string[] {
  const ss = (window.t_start_ms / 1000).toFixed(3);
  const duration = Math.max(0.001, (window.t_end_ms - window.t_start_ms) / 1000).toFixed(3);

  if (overlayPngPath) {
    return [
      "-y",
      "-ss",
      ss,
      "-t",
      duration,
      "-i",
      conditionedMp4,
      "-i",
      overlayPngPath,
      "-filter_complex",
      "[0:v][1:v]overlay=0:0:format=auto[out]",
      "-map",
      "[out]",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "28",
      "-g",
      "15",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      outSegmentMp4,
    ];
  }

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
 * Extracts a window segment `.mp4` using `ffmpeg` with a global timecode overlay banner.
 */
export async function extractWindowSegment(
  conditionedMp4: string,
  window: WindowSpec,
  outSegmentMp4: string,
  ffmpegBin = "ffmpeg",
): Promise<string> {
  const outDir = dirname(outSegmentMp4);
  mkdirSync(outDir, { recursive: true });
  const overlayPath = join(outDir, `${window.window_id}_tc.png`);
  const bottomLabel = `GLOBAL TC ${formatMsAsHms(window.t_start_ms)} - ${formatMsAsHms(window.t_end_ms)}`;
  writeDualCamOverlayPng(overlayPath, { bottomLabel });
  try {
    const args = buildFfmpegSegmentArgs(conditionedMp4, window, outSegmentMp4, overlayPath);
    await execFileAsync(ffmpegBin, args, { maxBuffer: 10 * 1024 * 1024 });
    return outSegmentMp4;
  } finally {
    rmSync(overlayPath, { force: true });
  }
}
