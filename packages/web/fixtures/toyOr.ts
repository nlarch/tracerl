/**
 * Synthetic deterministic operating-room fixtures for the web app.
 *
 * Local stand-in for `fixtures/toy-or` (Track 0, not on `main` yet — see
 * SYNC_NOTES.md). Hand-crafted, NOT derived from MM-OR annotations.
 *
 * `toy-or` encodes the canonical test traps:
 *  - 1 breach origin (circulator touches the draped instrument table)
 *  - a 3-hop monotonic chain table -> saw -> surgeon_main -> patient_site
 *  - 1 REGLOVE reset that blocks the surgeon -> scrub nurse branch
 *  - 1 STERILIZE reset that blocks the saw -> scrub nurse branch
 *  - 1 backward-in-time trap (scrub nurse touched the table BEFORE the breach)
 *  - unremediated critical contacts (saw -> surgeon, surgeon -> patient site)
 */
import type { Camera, EntityKind, EventType, SeedPayload } from "../src/domain/schema";
import { RESET_TYPES } from "../src/domain/schema";
import { encodeVector, hashEmbed } from "../src/domain/vectors";

interface EntityDef {
  id: string;
  kind: EntityKind;
  role: string;
  label: string;
  /** true = sterile from t=0; "DRAPE" = sterile from its DRAPE event; false = never sterile. */
  sterile: boolean | "DRAPE";
}

interface EventDef {
  id: string;
  type: EventType;
  at: string; // MM:SS
  camera: Camera;
  description: string;
  actor?: string;
  targets?: string[];
  /** Physical contacts materialized as CONTACT edges. */
  contacts?: [string, string][];
  confidence?: number;
}

interface FixtureDef {
  id: string;
  title: string;
  duration: string;
  entities: EntityDef[];
  events: EventDef[];
  presets: { id: string; label: string; text: string }[];
}

const ENTITIES: EntityDef[] = [
  { id: "circulator", kind: "Actor", role: "circulating_nurse", label: "Circulating nurse", sterile: false },
  { id: "scrub_nurse", kind: "Actor", role: "scrub_nurse", label: "Scrub nurse", sterile: true },
  { id: "surgeon_main", kind: "Actor", role: "surgeon", label: "Lead surgeon", sterile: true },
  { id: "instrument_table", kind: "Equipment", role: "back_table", label: "Instrument table", sterile: "DRAPE" },
  { id: "patient_site", kind: "Equipment", role: "surgical_site", label: "Patient surgical site", sterile: "DRAPE" },
  { id: "saw", kind: "Instrument", role: "oscillating_saw", label: "Oscillating saw", sterile: true },
];

const PRESETS = [
  { id: "glove_breach", label: "Glove / hand breach", text: "non-sterile hand touches sterile drape glove" },
  { id: "saw_handling", label: "Saw handling", text: "surgeon picks up oscillating saw from instrument table" },
  { id: "site_contact", label: "Patient site contact", text: "instrument contacts patient surgical site" },
];

export const TOY_OR: FixtureDef = {
  id: "toy-or",
  title: "Toy OR — synthetic breach chain",
  duration: "04:00",
  entities: ENTITIES,
  presets: PRESETS,
  events: [
    { id: "E01", type: "PHASE", at: "00:05", camera: "AB", description: "Phase: room preparation" },
    { id: "E02", type: "DRAPE", at: "00:15", camera: "B", description: "Scrub nurse drapes the instrument table", actor: "scrub_nurse", targets: ["instrument_table"] },
    { id: "E03", type: "DRAPE", at: "00:25", camera: "A", description: "Lead surgeon drapes the patient surgical site", actor: "surgeon_main", targets: ["patient_site"] },
    { id: "E04", type: "CONTACT", at: "01:00", camera: "B", description: "Scrub nurse arranges trays on the draped instrument table", actor: "scrub_nurse", targets: ["instrument_table"], contacts: [["scrub_nurse", "instrument_table"]] },
    { id: "E05", type: "CONTACT", at: "01:10", camera: "B", description: "Circulating nurse leans over and touches the sterile instrument table with a non-sterile hand", actor: "circulator", targets: ["instrument_table"], contacts: [["circulator", "instrument_table"]], confidence: 0.91 },
    { id: "E06", type: "BREACH_SUSPECT", at: "01:11", camera: "B", description: "Suspected sterility breach at the instrument table", actor: "circulator", targets: ["instrument_table"], confidence: 0.84 },
    { id: "E07", type: "PLACE", at: "01:25", camera: "B", description: "Oscillating saw is laid down on the contaminated instrument table", targets: ["saw", "instrument_table"], contacts: [["saw", "instrument_table"]] },
    { id: "E08", type: "PICKUP", at: "01:40", camera: "A", description: "Lead surgeon picks up the oscillating saw from the instrument table", actor: "surgeon_main", targets: ["saw"], contacts: [["surgeon_main", "saw"]] },
    { id: "E09", type: "CONTACT", at: "01:55", camera: "A", description: "Lead surgeon's glove contacts the patient surgical site", actor: "surgeon_main", targets: ["patient_site"], contacts: [["surgeon_main", "patient_site"]] },
    { id: "E10", type: "REGLOVE", at: "02:10", camera: "A", description: "Lead surgeon changes gloves", actor: "surgeon_main" },
    { id: "E11", type: "HANDOVER", at: "02:30", camera: "AB", description: "Lead surgeon hands a sponge to the scrub nurse", actor: "surgeon_main", targets: ["scrub_nurse"], contacts: [["surgeon_main", "scrub_nurse"]] },
    { id: "E12", type: "PHASE", at: "02:40", camera: "AB", description: "Phase: bone preparation" },
    { id: "E13", type: "STERILIZE", at: "02:45", camera: "B", description: "Oscillating saw is swapped for a freshly sterilized unit", actor: "scrub_nurse", targets: ["saw"] },
    { id: "E14", type: "PICKUP", at: "03:00", camera: "B", description: "Scrub nurse picks up the oscillating saw", actor: "scrub_nurse", targets: ["saw"], contacts: [["scrub_nurse", "saw"]] },
    { id: "E15", type: "EXIT_ZONE", at: "03:20", camera: "B", description: "Circulating nurse leaves the sterile zone", actor: "circulator" },
    { id: "E16", type: "PHASE", at: "03:40", camera: "AB", description: "Phase: closure" },
  ],
};

export const TOY_OR_B: FixtureDef = {
  id: "toy-or-b",
  title: "Toy OR B — contained breach + late table breach",
  duration: "04:30",
  entities: ENTITIES,
  presets: PRESETS,
  events: [
    { id: "B01", type: "PHASE", at: "00:05", camera: "AB", description: "Phase: room preparation" },
    { id: "B02", type: "DRAPE", at: "00:20", camera: "B", description: "Scrub nurse drapes the instrument table", actor: "scrub_nurse", targets: ["instrument_table"] },
    { id: "B03", type: "DRAPE", at: "00:30", camera: "A", description: "Lead surgeon drapes the patient surgical site", actor: "surgeon_main", targets: ["patient_site"] },
    { id: "B04", type: "CONTACT", at: "01:30", camera: "A", description: "Circulating nurse ties the gown and touches the surgeon's sterile sleeve", actor: "circulator", targets: ["surgeon_main"], contacts: [["circulator", "surgeon_main"]], confidence: 0.78 },
    { id: "B05", type: "REGOWN", at: "01:45", camera: "A", description: "Lead surgeon re-gowns before touching anything", actor: "surgeon_main" },
    { id: "B06", type: "CONTACT", at: "02:00", camera: "A", description: "Lead surgeon touches the patient surgical site", actor: "surgeon_main", targets: ["patient_site"], contacts: [["surgeon_main", "patient_site"]] },
    { id: "B07", type: "PHASE", at: "02:30", camera: "AB", description: "Phase: bone preparation" },
    { id: "B08", type: "CONTACT", at: "03:00", camera: "B", description: "Circulating nurse brushes the sterile instrument table while opening a pack", actor: "circulator", targets: ["instrument_table"], contacts: [["circulator", "instrument_table"]], confidence: 0.88 },
    { id: "B09", type: "PICKUP", at: "03:10", camera: "B", description: "Scrub nurse picks up the oscillating saw from the instrument table", actor: "scrub_nurse", targets: ["saw"], contacts: [["scrub_nurse", "instrument_table"], ["scrub_nurse", "saw"]] },
    { id: "B10", type: "HANDOVER", at: "03:25", camera: "AB", description: "Scrub nurse hands the oscillating saw to the lead surgeon", actor: "scrub_nurse", targets: ["surgeon_main", "saw"], contacts: [["scrub_nurse", "surgeon_main"], ["surgeon_main", "saw"]] },
    { id: "B11", type: "PHASE", at: "04:00", camera: "AB", description: "Phase: closure" },
  ],
};

export const FIXTURES: FixtureDef[] = [TOY_OR, TOY_OR_B];

export function parseMmSs(s: string): number {
  const m = /^(\d+):(\d{2})$/.exec(s);
  if (!m) throw new Error(`bad MM:SS: ${s}`);
  return (Number(m[1]) * 60 + Number(m[2])) * 1000;
}

const DIM = 384;

export function buildSeed(def: FixtureDef): SeedPayload {
  const events = def.events.map((e, i) => ({ ...e, t_ms: parseMmSs(e.at), seq: i }));
  const entities = def.entities.map((ent) => {
    const drape = events.find((e) => e.type === "DRAPE" && (e.targets ?? []).includes(ent.id));
    const sterile_from_ms = ent.sterile === true ? 0 : ent.sterile === "DRAPE" ? (drape?.t_ms ?? null) : null;
    const reset_ms = events
      .filter((e) => RESET_TYPES.includes(e.type) && e.type !== "DRAPE")
      .filter((e) => (e.type === "REGLOVE" || e.type === "REGOWN" ? e.actor === ent.id : (e.targets ?? []).includes(ent.id)))
      .map((e) => e.t_ms)
      .sort((a, b) => a - b);
    return {
      id: ent.id,
      kind: ent.kind,
      role: ent.role,
      label: ent.label,
      sterile_field: ent.sterile !== false,
      sterile_from_ms,
      reset_ms,
    };
  });
  const duration_ms = parseMmSs(def.duration);
  const windows: SeedPayload["windows"] = [];
  for (let s = 0, n = 0; s < duration_ms; s += 45000, n++) {
    windows.push({
      id: `${def.id}-w${String(n).padStart(3, "0")}`,
      t_start_ms: s,
      t_end_ms: Math.min(s + 60000, duration_ms),
      caption: events
        .filter((e) => e.t_ms >= s && e.t_ms < s + 60000)
        .map((e) => e.description)
        .join(". "),
    });
  }
  const windowFor = (t: number): string | null => windows.find((w) => t >= w.t_start_ms && t < w.t_end_ms)?.id ?? null;
  return {
    format: "v2r-seed",
    version: 1,
    cartridge: { id: def.id, title: def.title, duration_ms, synthetic: true, healing_fixes_count: 0 },
    embedding: { dim: DIM, encoding: "f16-base64", model: "fixture-hash-bow-384 (synthetic, not MiniLM)" },
    entities,
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      t_ms: e.t_ms,
      seq: e.seq,
      camera: e.camera,
      description: e.description,
      confidence: e.confidence ?? 0.95,
      source: "fixture" as const,
      window_id: windowFor(e.t_ms),
      actor: e.actor ?? null,
      targets: e.targets ?? [],
      embedding: encodeVector(hashEmbed(e.description, DIM), "f16-base64"),
      healed: false,
    })),
    contacts: events.flatMap((e) =>
      (e.contacts ?? []).map(([from, to]) => ({
        from,
        to,
        t_ms: e.t_ms,
        event_id: e.id,
        camera: e.camera,
        confidence: e.confidence ?? 0.95,
      })),
    ),
    windows,
    preset_embeddings: def.presets.map((p) => ({ ...p, vector: encodeVector(hashEmbed(p.text, DIM), "f16-base64") })),
  };
}
