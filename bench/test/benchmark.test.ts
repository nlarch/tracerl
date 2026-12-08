import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CanonicalGraphSchema, loadRegistry } from "@v2r/core";
import {
  aggregateRunnerMetrics,
  loadQuestionsYaml,
  runBenchmark,
  scoreAnswer,
  type BenchmarkRunner,
} from "../src/index.js";
import { FrameRagRunner } from "../runners/frameRag.js";
import { RelateTemplateRunner } from "../runners/relateTemplate.js";
import { VideoLlmRunner } from "../runners/videoLlm.js";

const REGISTRY_PATH = resolve(import.meta.dirname, "../../registry/mmor-or.yaml");
const TOY_GRAPH_PATH = resolve(import.meta.dirname, "../../fixtures/toy-or/graph.json");
const TOY_RL_PATH = resolve(import.meta.dirname, "../../fixtures/toy-or/scene.rl");
const QUESTIONS_PATH = resolve(import.meta.dirname, "../questions.toy-or.yaml");
const QUERIES_DIR = resolve(import.meta.dirname, "../../queries");

describe("benchmark harness A/B/C1 dry-run & scoring (T1.7 offline prep)", () => {
  it("runs VideoLlm (mock), FrameRag, and RelateTemplate on toy-or with 100% Relate accuracy", async () => {
    const registry = loadRegistry(REGISTRY_PATH);
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const questionsFile = loadQuestionsYaml(QUESTIONS_PATH);
    const tmpCache = mkdtempSync(join(tmpdir(), "v2r-bench-raw-"));

    try {
      const runners = [
        new VideoLlmRunner(),
        new FrameRagRunner({ graph }),
        new RelateTemplateRunner({ rlPath: TOY_RL_PATH, queriesDir: QUERIES_DIR }),
      ];

      const report = await runBenchmark({
        questionsFile,
        runners,
        registry,
        durationMs: graph.cartridge.duration_ms,
        rawCacheDir: tmpCache,
      });

      expect(report.metrics).toHaveLength(3);
      const relateMetrics = report.metrics.find((m) => m.runner_id === "relate_template");
      expect(relateMetrics?.exact_accuracy_pct).toBe(100);
      expect(relateMetrics?.hallucination_rate_pct).toBe(0);
      expect(relateMetrics?.total_questions).toBe(5);
      expect(relateMetrics?.latency_p50_ms).toBeGreaterThan(0);

      expect(report.summary_markdown).toContain("| relate_template |");
      expect(report.summary_markdown).toContain("| video_llm |");
      expect(report.summary_markdown).toContain("| frame_rag |");

      // Second run with cache must mark cached=true and not invoke runner
      let called = 0;
      const countingRunner: BenchmarkRunner = {
        id: "video_llm",
        async answer(q) {
          called++;
          return new VideoLlmRunner().answer(q);
        },
      };
      const cachedRun = await runBenchmark({
        questionsFile,
        runners: [countingRunner],
        registry,
        durationMs: graph.cartridge.duration_ms,
        rawCacheDir: tmpCache,
      });
      expect(called).toBe(0);
      expect(cachedRun.results.every((r) => r.cached)).toBe(true);
    } finally {
      rmSync(tmpCache, { recursive: true, force: true });
    }
  });

  it("detects unknown-entity, out-of-bounds, and backward-in-time hallucinations + rejects invalid YAML", () => {
    const registry = loadRegistry(REGISTRY_PATH);
    const questionsFile = loadQuestionsYaml(QUESTIONS_PATH);
    const q1 = questionsFile.questions.find((q) => q.query_kind === "q1");
    if (!q1) throw new Error("missing q1 question");

    const hallucinated = scoreAnswer(
      q1,
      {
        question_id: q1.id,
        runner_id: "video_llm",
        answer_text: "wrong",
        cited_entities: ["phantom_robot"],
        cited_timestamps_ms: [40_000, 20_000, 999_999],
        latency_ms: 12,
        input_tokens: 100,
        output_tokens: 20,
        usd_cost: 0.001,
        cached: false,
      },
      { registry, durationMs: 80_000 },
    );

    expect(hallucinated.exact_match).toBe(false);
    expect(hallucinated.hallucinated).toBe(true);
    expect(hallucinated.hallucination_reasons).toHaveLength(3);

    expect(aggregateRunnerMetrics("relate_template", [])).toEqual({
      runner_id: "relate_template",
      total_questions: 0,
      exact_accuracy_pct: 0,
      semantic_accuracy_pct: 0,
      mean_entity_f1_pct: 0,
      hallucination_rate_pct: 0,
      latency_p50_ms: 0,
      latency_p95_ms: 0,
      total_tokens: 0,
      total_usd_cost: 0,
    });

    // Fair semantic scoring: prose negation & ±15 s timestamps receive full semantic credit
    const qNone = {
      ...q1,
      expected_entities: [],
      expected_timestamps_ms: [],
      expected_exact_answer: "none",
    };
    const proseNone = scoreAnswer(
      qNone,
      {
        question_id: qNone.id,
        runner_id: "video_llm",
        answer_text: "No other sterile entities are contaminated downstream before the drape reset.",
        cited_entities: [],
        cited_timestamps_ms: [],
        latency_ms: 2500,
        input_tokens: 1000,
        output_tokens: 20,
        usd_cost: 0.01,
        cached: false,
      },
      { registry, durationMs: 80_000 },
    );
    expect(proseNone.exact_match).toBe(false);
    expect(proseNone.semantic_match).toBe(true);
    expect(proseNone.hallucinated).toBe(false);

    const tmpYamlDir = mkdtempSync(join(tmpdir(), "v2r-bad-yaml-"));
    try {
      const badPath = join(tmpYamlDir, "bad.yaml");
      writeFileSync(badPath, "version: '1.0'\nquestions: []\n", "utf8");
      expect(() => loadQuestionsYaml(badPath)).toThrow();
    } finally {
      rmSync(tmpYamlDir, { recursive: true, force: true });
    }
  });

  it("exercises RelateTemplateRunner q2 hybrid search and q5 signature paths", async () => {
    const relate = new RelateTemplateRunner({ rlPath: TOY_RL_PATH, queriesDir: QUERIES_DIR });
    const q2Res = await relate.answer({
      id: "q2_check",
      category: "Q2_HYBRID",
      prompt: "circulator brushes unsterile sleeve against sterile mayo stand",
      query_kind: "q2",
      params: { qtext: "circulator brushes unsterile sleeve against sterile mayo stand", limit: 3 },
      expected_entities: [],
      expected_timestamps_ms: [20_000],
      expected_exact_answer: "ev06",
    });
    expect(q2Res.answer_text).toBe("ev06");
    expect(q2Res.cited_timestamps_ms).toEqual([20_000]);

    const q5Res = await relate.answer({
      id: "q5_check",
      category: "Q5_SIGNATURE",
      prompt: "What is the structural signature?",
      query_kind: "q5",
      params: {},
      expected_entities: [],
      expected_timestamps_ms: [],
      expected_exact_answer: "breaches=1;contaminated=4",
    });
    expect(q5Res.answer_text).toBe("breaches=1;contaminated=4");
  });
});
