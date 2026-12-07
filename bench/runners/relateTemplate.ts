import { Database } from "@relate/relate";
import {
  createMockEmbedder,
  createNodeQueryAdapter,
  runQ0Breaches,
  runQ1Propagation,
  runQ2Hybrid,
  runQ3ProtocolBreaches,
  runQ4WhatIf,
  runQ5Signature,
  type Embedder,
} from "@v2r/core";
import type { BenchmarkQuestion, BenchmarkRunner, RunnerAnswer } from "../src/types.js";

/**
 * Runner C1: Relate Cypher 25 template runner executing directly against a compiled `.rl` bundle.
 */
export class RelateTemplateRunner implements BenchmarkRunner {
  readonly id = "relate_template" as const;
  private readonly rlPath: string;
  private readonly queriesDir?: string;
  private readonly embedder: Embedder;

  constructor(options: { rlPath: string; queriesDir?: string; embedder?: Embedder }) {
    this.rlPath = options.rlPath;
    this.queriesDir = options.queriesDir;
    this.embedder = options.embedder ?? createMockEmbedder();
  }

  async answer(question: BenchmarkQuestion): Promise<RunnerAnswer> {
    const db = Database.open(this.rlPath, { readOnly: true });
    const adapter = createNodeQueryAdapter(db.connect());

    let answerText = "";
    const citedEntities = new Set<string>();
    const citedTimestamps: number[] = [];
    let latencyMs = 0;

    if (question.query_kind === "q0") {
      const res = runQ0Breaches(adapter, {
        cut: Array.isArray(question.params["cut"])
          ? (question.params["cut"] as string[])
          : [],
        queriesDir: this.queriesDir,
      });
      latencyMs = res.elapsedMs;
      answerText =
        res.data
          .map((b) => {
            citedEntities.add(b.non_sterile_entity);
            citedEntities.add(b.sterile_entity);
            citedTimestamps.push(b.t_ms);
            return `${b.non_sterile_entity}->${b.sterile_entity}@${b.t_ms}`;
          })
          .join(",") || "none";
    } else if (question.query_kind === "q1") {
      const res = runQ1Propagation(adapter, {
        src: String(question.params["src"] ?? ""),
        t0: Number(question.params["t0"] ?? 0),
        cut: Array.isArray(question.params["cut"])
          ? (question.params["cut"] as string[])
          : [],
        queriesDir: this.queriesDir,
      });
      latencyMs = res.elapsedMs;
      answerText =
        res.data
          .map((h) => {
            citedEntities.add(h.entity);
            citedTimestamps.push(h.contaminated_at_ms);
            return `${h.entity}@${h.contaminated_at_ms}`;
          })
          .join(",") || "none";
    } else if (question.query_kind === "q2") {
      const qtext = String(question.params["qtext"] ?? question.prompt);
      const qvec = await this.embedder.embed(qtext);
      const res = runQ2Hybrid(adapter, {
        qvec,
        qtext,
        limit: Number(question.params["limit"] ?? 5),
        queriesDir: this.queriesDir,
      });
      latencyMs = res.elapsedMs;
      answerText = res.data[0]?.event_id ?? "";
      if (res.data[0]) {
        citedTimestamps.push(res.data[0].t_ms);
      }
    } else if (question.query_kind === "q3") {
      const res = runQ3ProtocolBreaches(adapter, {
        entity: String(question.params["entity"] ?? ""),
        t_contaminated: Number(question.params["t_contaminated"] ?? 0),
        queriesDir: this.queriesDir,
      });
      latencyMs = res.elapsedMs;
      answerText =
        res.data
          .map((b) => {
            citedEntities.add(b.entity);
            citedEntities.add(b.critical_target);
            citedTimestamps.push(b.t_ms);
            return `${b.entity}->${b.critical_target}@${b.t_ms}`;
          })
          .join(",") || "none";
    } else if (question.query_kind === "q4") {
      const res = runQ4WhatIf(adapter, {
        cut: Array.isArray(question.params["cut"])
          ? (question.params["cut"] as string[])
          : [],
        queriesDir: this.queriesDir,
      });
      latencyMs = res.elapsedMs;
      for (const e of res.data.entities_saved) {
        citedEntities.add(e);
      }
      answerText = `saved=${res.data.entities_saved.length};prevented=${res.data.protocol_breaches_prevented}`;
    } else {
      const res = runQ5Signature(adapter, { queriesDir: this.queriesDir });
      latencyMs = res.elapsedMs;
      for (const e of res.data.contaminated_entities) {
        citedEntities.add(e);
      }
      answerText = `breaches=${res.data.breach_count};contaminated=${res.data.contaminated_entities.length}`;
    }

    return {
      question_id: question.id,
      runner_id: this.id,
      answer_text: answerText,
      cited_entities: Array.from(citedEntities).sort(),
      cited_timestamps_ms: citedTimestamps,
      latency_ms: latencyMs,
      input_tokens: 0,
      output_tokens: 0,
      usd_cost: 0,
      cached: false,
    };
  }
}
