import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunnerAnswerSchema, type RunnerAnswer, type RunnerId } from "./types.js";

export function getRawResultPath(rawDir: string, runnerId: RunnerId, questionId: string): string {
  return join(rawDir, runnerId, `${questionId}.json`);
}

export function readCachedRunnerAnswer(
  rawDir: string,
  runnerId: RunnerId,
  questionId: string,
): RunnerAnswer | null {
  const path = getRawResultPath(rawDir, runnerId, questionId);
  if (!existsSync(path)) {
    return null;
  }
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  return RunnerAnswerSchema.parse(raw);
}

export function writeCachedRunnerAnswer(rawDir: string, answer: RunnerAnswer): string {
  const validated = RunnerAnswerSchema.parse(answer);
  const path = getRawResultPath(rawDir, validated.runner_id, validated.question_id);
  mkdirSync(join(rawDir, validated.runner_id), { recursive: true });
  writeFileSync(path, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  return path;
}
