/**
 * Per-question benchmark view for the Witness Benchmark sheet: each question
 * of bench/questions.yaml with every runner's cached raw answer
 * (bench/results/raw/<runner>/<id>.json), scored by the bench harness's own
 * `scoreAnswer`. Nothing is re-asked and nothing is typed by hand. The file is
 * only written if the per-question scores reproduce summary.md exactly.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { RunnerId } from "../../../bench/src/types";
import { BenchQuestions } from "../src/domain/schema";

const RUNNERS: RunnerId[] = ["video_llm", "frame_rag", "relate_template"];

export async function buildBenchQuestions(
  repoRoot: string,
  summary: { columns: string[]; rows: string[][] } | undefined,
  durationMs: number,
): Promise<BenchQuestions | null> {
  const qPath = join(repoRoot, "bench/questions.yaml");
  const rawDir = join(repoRoot, "bench/results/raw");
  const regPath = join(repoRoot, "registry/mmor-or.yaml");
  if (!existsSync(qPath) || !existsSync(rawDir) || !existsSync(regPath) || !summary) return null;
  // @v2r/core (imported by the bench scorer) loads the native Relate library,
  // which some build hosts cannot load (older glibc). Then skip this file:
  // the Benchmark sheet falls back to the summary view.
  let core: typeof import("@v2r/core");
  let bench: typeof import("../../../bench/src/index");
  try {
    core = await import("@v2r/core");
    bench = await import("../../../bench/src/index");
  } catch (e) {
    console.warn(
      `[bench] per-question scoring unavailable on this host: ${String(e).split("\n")[0]}`,
    );
    return null;
  }
  const { loadQuestionsYaml, readCachedRunnerAnswer, scoreAnswer } = bench;
  const registry = core.loadRegistry(regPath);
  const file = loadQuestionsYaml(qPath);

  const questions = file.questions.map((q) => {
    const answers = RUNNERS.map((runner) => {
      const a = readCachedRunnerAnswer(rawDir, runner, q.id);
      if (!a) return null;
      const s = scoreAnswer(q, a, { registry, durationMs });
      return {
        runner,
        answer: a.answer_text,
        correct: s.semantic_match,
        hallucinated: s.hallucinated,
        latency_ms: a.latency_ms,
      };
    });
    if (answers.some((x) => x === null)) return null;
    return {
      id: q.id,
      category: q.category,
      prompt: q.prompt.replace(/\s+/g, " ").trim(),
      expected: q.expected_exact_answer,
      answers: answers.filter((x): x is NonNullable<typeof x> => x !== null),
    };
  });
  if (questions.some((q) => q === null)) return null;
  const qs = questions.filter((q): q is NonNullable<typeof q> => q !== null);

  // Must reproduce summary.md: accuracy and hallucination rate per runner.
  const col = (re: RegExp): number => summary.columns.findIndex((c) => re.test(c));
  const accI = col(/accuracy/i);
  const halI = col(/hallucination/i);
  for (const row of summary.rows) {
    const runner = row[0] as RunnerId;
    const mine = qs.map((q) => q.answers.find((a) => a.runner === runner));
    if (mine.some((a) => !a)) return null;
    const pct = (n: number): string => ((n / qs.length) * 100).toFixed(1);
    const acc = pct(mine.filter((a) => a?.correct).length);
    const hal = pct(mine.filter((a) => a?.hallucinated).length);
    if (acc !== row[accI] || hal !== row[halI]) {
      console.warn(
        `[bench] per-question scores for ${runner} (${acc}/${hal}) differ from summary.md (${row[accI]}/${row[halI]}); not emitted`,
      );
      return null;
    }
  }
  return BenchQuestions.parse({
    source: "bench/questions.yaml + bench/results/raw, scored by bench/src/scoring.ts",
    questions: qs,
  });
}
