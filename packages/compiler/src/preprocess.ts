import { execFile } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface PreprocessOptions {
  width?: number;
  height?: number;
  fps?: number;
  dividerWidthPx?: number;
  leftLabel?: string;
  rightLabel?: string;
}

const DEFAULT_PREPROCESS: Required<PreprocessOptions> = {
  width: 1280,
  height: 480,
  fps: 1,
  dividerWidthPx: 16,
  leftLabel: "CAM A: OVERHEAD TABLE & MAKO",
  rightLabel: "CAM B: INSTRUMENT TABLE & ROOM",
};

function escapeDrawtext(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Builds deterministic `ffmpeg` arguments to condition a 1920x720 side-by-side surgery video
 * into a 1280x480 1fps dual-view stream with an opaque >=16px center divider, CAM A/B labels,
 * and a live global `HH:MM:SS` timecode.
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
  const rightX = dividerX + cfg.dividerWidthPx + 12;

  const vfParts = [
    `fps=${cfg.fps}`,
    `scale=${cfg.width}:${cfg.height}:flags=lanczos`,
    `drawbox=x=${dividerX}:y=0:w=${cfg.dividerWidthPx}:h=${cfg.height}:color=black@1.0:t=fill`,
    `drawtext=text='${escapeDrawtext(cfg.leftLabel)}':x=12:y=10:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=4`,
    `drawtext=text='${escapeDrawtext(cfg.rightLabel)}':x=${rightX}:y=10:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=4`,
    `drawtext=text='TC %{pts\\:hms}':x=${dividerX - 95}:y=${cfg.height - 32}:fontsize=18:fontcolor=yellow:box=1:boxcolor=black@0.8:boxborderw=4`,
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
 * Executes `ffmpeg` conditioning into `outputMp4`, cleaning up `outputMp4` on failure.
 */
export async function runFfmpegConditioning(
  inputMp4: string,
  outputMp4: string,
  options: PreprocessOptions = {},
  ffmpegBin = "ffmpeg",
): Promise<string> {
  mkdirSync(dirname(outputMp4), { recursive: true });
  const args = buildFfmpegConditionArgs(inputMp4, outputMp4, options);
  try {
    await execFileAsync(ffmpegBin, args);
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
