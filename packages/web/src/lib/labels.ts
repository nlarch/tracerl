const SHORT_ENTITY_LABELS: Record<string, string> = {
  circulator: "Circulating Nurse",
  scrub_nurse: "Scrub Nurse",
  surgeon_main: "Lead Surgeon",
  surgeon_assist: "Assistant Surgeon",
  anesthesiologist: "Anesthesiologist",
  mako_robot: "Mako Robotic Arm",
  mako_console: "Mako Console",
  patient_site: "Patient Incision Site",
  instrument_table: "Instrument Table",
  mayo_stand: "Mayo Stand",
  c_arm: "C-Arm Imaging",
  retractor: "Tissue Retractor",
  saw_handpiece: "Bone Saw",
  scalpel: "Scalpel",
  drill: "Surgical Drill",
  suction_tube: "Suction Tube",
  implant_tray: "Implant Tray",
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  CONTACT: "Physical contact",
  HANDOVER: "Instrument handover",
  PICKUP: "Instrument pickup",
  PLACE: "Instrument placement",
  DRAPE: "Sterile drape",
  REPLACE: "Sterile replacement",
  STERILIZE: "Sterilization",
  REGLOVE: "Reglove reset",
  REGOWN: "Regown reset",
  ENTER_ZONE: "Zone entry",
  EXIT_ZONE: "Zone exit",
  BREACH_SUSPECT: "Suspected breach",
  PHASE: "Surgical phase",
  BREACH_SIM: "Simulated breach",
};

export function shortEntityLabel(id: string, fallback?: string): string {
  return SHORT_ENTITY_LABELS[id] ?? fallback ?? id;
}

export function humanEventType(type: string): string {
  return EVENT_TYPE_LABELS[type] ?? type;
}

export function humanCamera(camera: string): string {
  if (camera === "A") return "Overhead cam";
  if (camera === "B") return "Room cam";
  return "Dual cam";
}

export function cleanPhaseTitle(description: string): string {
  return description
    .replace(/^Phase:\s*/i, "")
    .replace(/^The surgical team (?:is |continues |performs )?(?:in (?:the )?)?/i, "")
    .replace(/\s+phase\b.*$/i, "")
    .replace(/\.$/, "")
    .trim();
}
