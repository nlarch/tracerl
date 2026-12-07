import { execFile } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { writeDualCamOverlayPng } from "./overlayPng.js";

const execFileAsync = promisify(execFile);

export interface PreprocessOptions {
  width?: number;
  height?: number;
  fps?: number;
  dividerWidthPx?: number;
  leftLabel?: string;
  rightLabel?: string;
  overlayPngPath?: string;
}

const DEFAULT_PREPROCESS: Omit<Required<PreprocessOptions>, "overlayPngPath"> = {
  width: 1280,
  height: 480,
  fps: 1,
  dividerWidthPx: 16,
  leftLabel: "CAM A: OVERHEAD TABLE & MAKO",
  rightLabel: "CAM B: INSTRUMENT TABLE & ROOM",
};

/**
 * Builds deterministic `ffmpeg` arguments to condition a 1920x720 side-by-side surgery video
 * into a 1280x480 1fps dual-view stream with an opaque >=16px center divider, CAM A/B labels,
 * and every frame encoded as a keyframe (`-g 1`) for exact 60s/15s window slicing.
 *
 * Uses a pre-rendered RGBA PNG overlay when `overlayPngPath` is supplied (does not require
 * ffmpeg `drawtext` / libfreetype).
 */
export function buildFfmpegConditionArgs(
  inputMp4: string,
  outputMp4: string,
  options: PreprocessOptions = {},
): string[] {
  const cfg = { ...DEFAULT_PREPROCESS, ...options };
  if (cfg.dividerWidthPx < 16) {
    throw new RangeError(`dividerWidthPx must be >= 16, got ${cfg.dividerWidthPx}`);
  }
  const dividerX = Math.floor((cfg.width - cfg.dividerWidthPx) / 2);

  if (options.overlayPngPath) {
    const filterComplex = `[0:v]fps=${cfg.fps},scale=${cfg.width}:${cfg.height}:flags=lanczos[base];[base][1:v]overlay=0:0:format=auto[out]`;
    return [
      "-y",
      "-i",
      inputMp4,
      "-i",
      options.overlayPngPath,
      "-filter_complex",
      filterComplex,
      "-map",
      "[out]",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-g",
      "1",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      outputMp4,
    ];
  }

  const vfParts = [
    `fps=${cfg.fps}`,
    `scale=${cfg.width}:${cfg.height}:flags=lanczos`,
    `drawbox=x=${dividerX}:y=0:w=${cfg.dividerWidthPx}:h=${cfg.height}:color=black@1.0:t=fill`,
  ];

  return [
    "-y",
    "-i",
    inputMp4,
    "-vf",
    vfParts.join(","),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-g",
    "1",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outputMp4,
  ];
}

/**
 * Safely deletes a temporary `work/` directory (idempotent).
 */
export function cleanupWorkDir(workDir: string): void {
  rmSync(workDir, { recursive: true, force: true });
}

/**
 * Executes `ffmpeg` conditioning into `outputMp4` using a generated PNG overlay
 * (`CAM A` / `CAM B` banners + opaque >=16px center bar), cleaning up `outputMp4` on failure.
 */
export async function runFfmpegConditioning(
  inputMp4: string,
  outputMp4: string,
  options: PreprocessOptions = {},
  ffmpegBin = "ffmpeg",
): Promise<string> {
  const outDir = dirname(outputMp4);
  mkdirSync(outDir, { recursive: true });
  const overlayPngPath =
    options.overlayPngPath ??
    writeDualCamOverlayPng(join(outDir, "overlay_base.png"), {
      width: options.width,
      height: options.height,
      dividerWidthPx: options.dividerWidthPx,
      leftLabel: options.leftLabel,
      rightLabel: options.rightLabel,
    });
  const args = buildFfmpegConditionArgs(inputMp4, outputMp4, {
    ...options,
    overlayPngPath,
  });
  try {
    await execFileAsync(ffmpegBin, args, { maxBuffer: 10 * 1024 * 1024 });
    return outputMp4;
  } catch (err) {
    rmSync(outputMp4, { force: true });
    throw err;
  }
}

/**
 * Probes video duration in milliseconds using `ffprobe`.
 */
export async function probeVideoDurationMs(
  videoPath: string,
  ffprobeBin = "ffprobe",
): Promise<number> {
  const { stdout } = await execFileAsync(ffprobeBin, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    videoPath,
  ]);
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error(`Unable to parse duration from ffprobe output: "${stdout.trim()}"`);
  }
  return Math.round(seconds * 1000);
}
