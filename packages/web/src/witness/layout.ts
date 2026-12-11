/**
 * Drawing positions for the operating-room plan (viewBox 800 × 470). This is
 * presentation only: zones are drawn where MM-OR cameras place them, entities
 * missing from the table fall back to a ring so other cartridges still render.
 */
export const PLAN_W = 800;
export const PLAN_H = 470;

export interface Zone {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sterile: boolean;
}

export const ZONES: Zone[] = [
  { id: "mako_bay", label: "Mako bay", x: 60, y: 140, w: 180, h: 200, sterile: true },
  {
    id: "sterile_field_zone",
    label: "Sterile field",
    x: 262,
    y: 120,
    w: 300,
    h: 240,
    sterile: true,
  },
  {
    id: "instrument_table_zone",
    label: "Instrument table",
    x: 590,
    y: 140,
    w: 180,
    h: 200,
    sterile: true,
  },
];

const POS: Record<string, [number, number]> = {
  anesthesiologist: [410, 62],
  circulator: [150, 410],
  mako_console: [64, 410],
  c_arm: [560, 420],
  mako_robot: [150, 240],
  patient_site: [412, 238],
  surgeon_main: [322, 186],
  surgeon_assist: [502, 186],
  drill: [298, 296],
  suction_tube: [362, 318],
  retractor: [430, 326],
  saw_handpiece: [498, 304],
  instrument_table: [680, 238],
  scrub_nurse: [626, 304],
  mayo_stand: [732, 184],
  implant_tray: [736, 300],
  scalpel: [636, 180],
};

/** Stretches the 470-high reference drawing to height `h`, keeping the 12 px margins. */
export function stretchY(y: number, h: number): number {
  return Math.round(12 + ((y - 12) * (h - 24)) / (PLAN_H - 24));
}

export function positions(ids: string[], h = PLAN_H): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const unknown = ids.filter((id) => !POS[id]);
  for (const id of ids) {
    const p = POS[id];
    if (p) out.set(id, { x: p[0], y: stretchY(p[1], h) });
  }
  unknown.forEach((id, i) => {
    const a = (i / Math.max(1, unknown.length)) * Math.PI * 2;
    out.set(id, {
      x: Math.round(400 + Math.cos(a) * 330),
      y: stretchY(Math.round(235 + Math.sin(a) * 190), h),
    });
  });
  return out;
}

/** Slightly bowed edge so parallel contacts stay readable. */
export function curve(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const cx = (a.x + b.x) / 2 - dy * 0.14;
  const cy = (a.y + b.y) / 2 + dx * 0.14;
  return `M${a.x} ${a.y} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`;
}

export function glyph(kind: string, x: number, y: number): string {
  if (kind === "Actor") return `M${x - 8} ${y} a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0`;
  if (kind === "Equipment") return `M${x - 7} ${y - 7} h14 v14 h-14 Z`;
  return `M${x} ${y - 8} l8 8 l-8 8 l-8 -8 Z`;
}
