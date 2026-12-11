import { useEffect, useMemo, useRef, useState } from "react";
import type { SeedPayload } from "../domain/schema";
import { PLAN_H, PLAN_W, ZONES, curve, glyph, positions, stretchY } from "./layout";
import { contactPairs, isSterile, type IncidentView } from "./model";

const HOP_S = 0.45;
const LABEL = {
  fontFamily: "'Archivo Variable', sans-serif",
  fontStretch: "68%",
  fontSize: 11,
  letterSpacing: "0.07em",
} as const;

interface Props {
  seed: SeedPayload;
  incident: IncidentView;
  /** Changes when the scenario changes, to replay the spread animation. */
  playKey: string;
}

export function OrPlan({ seed, incident, playKey }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(PLAN_H);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e || e.contentRect.width === 0) return;
      const fit = (PLAN_W * e.contentRect.height) / e.contentRect.width;
      setH(Math.round(Math.min(760, Math.max(PLAN_H, fit))));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pos = useMemo(
    () =>
      positions(
        seed.entities.map((e) => e.id),
        h,
      ),
    [seed, h],
  );
  const pairs = useMemo(() => contactPairs(seed.contacts), [seed]);
  const hopOf = new Map<string, number>([
    [incident.target, 0],
    ...incident.downstream.map((d) => [d.entity, d.hop] as [string, number]),
  ]);
  const at = (id: string): { x: number; y: number } =>
    pos.get(id) ?? { x: PLAN_W / 2, y: PLAN_H / 2 };
  const root = at(incident.target);

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }}>
      <svg
        role="img"
        aria-label={`Operating room plan: ${seed.entities.length} entities joined by their contacts. Breach ${incident.source} to ${incident.target}; ${incident.downstream.length} entities reached downstream.`}
        viewBox={`0 0 ${PLAN_W} ${h}`}
        style={{ display: "block", width: "100%", height: "100%", overflow: "visible" }}
      >
        <defs>
          <pattern
            id="w-hatch"
            width="7"
            height="7"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="7" stroke="#ECECEC" strokeWidth="2" />
          </pattern>
          <filter id="w-soft" x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow
              dx="0"
              dy="1.5"
              stdDeviation="1.4"
              floodColor="#111111"
              floodOpacity="0.28"
            />
          </filter>
        </defs>
        <rect
          x="12"
          y="12"
          width="776"
          height={h - 24}
          rx="8"
          fill="none"
          stroke="#B5B5B5"
          strokeDasharray="2 5"
        />
        <text x="26" y="33" style={LABEL} fill="#8C8C8C">
          NON-STERILE PERIMETER
        </text>
        {ZONES.map((z) => (
          <g key={z.id}>
            <rect
              x={z.x}
              y={stretchY(z.y, h)}
              width={z.w}
              height={stretchY(z.y + z.h, h) - stretchY(z.y, h)}
              rx="6"
              fill="url(#w-hatch)"
              stroke="#111111"
              strokeOpacity="0.45"
            />
            <text x={z.x + 10} y={stretchY(z.y, h) + 18} style={LABEL} fill="#5A5A5A">
              {z.label.toUpperCase()}
            </text>
          </g>
        ))}
        {pairs.map(([a, b], i) => (
          <path
            key={`${a}|${b}`}
            className="w-draw"
            pathLength={1}
            d={curve(at(a), at(b))}
            fill="none"
            stroke="#C4C4C4"
            strokeWidth="1"
            style={{ animationDelay: `${0.6 + i * 0.04}s` }}
          />
        ))}
        <path
          key={`breach-${playKey}`}
          className="w-draw"
          pathLength={1}
          d={curve(at(incident.source), root)}
          fill="none"
          stroke="var(--w-red)"
          strokeWidth="2.5"
          style={{ animationDelay: playKey === "base" ? "2.3s" : "0.2s" }}
        />
        <g key={`spread-${playKey}`}>
          {incident.edges.map((e) => {
            const d = curve(at(e.from), at(e.to));
            return (
              <g key={`${e.from}>${e.to}`}>
                <path
                  className="w-draw"
                  pathLength={1}
                  d={d}
                  fill="none"
                  stroke="var(--w-red)"
                  strokeWidth="1.8"
                  style={{ animationDelay: `${e.hop * HOP_S}s` }}
                />
                <circle
                  className="w-dotp"
                  r="3"
                  fill="var(--w-red)"
                  style={{ animationDelay: `${e.hop * HOP_S + 0.9}s` }}
                >
                  <animateMotion dur="1.8s" repeatCount="indefinite" path={d} />
                </circle>
              </g>
            );
          })}
        </g>
        <circle
          className="w-ring"
          cx={root.x}
          cy={root.y}
          r="11"
          fill="none"
          stroke="var(--w-red)"
          strokeWidth="1.5"
        />
        {seed.entities.map((ent, i) => {
          const p = at(ent.id);
          const hop = hopOf.get(ent.id);
          const isRoot = ent.id === incident.target;
          const isSource = ent.id === incident.source;
          let fill = isSterile(ent) ? "#111111" : "#FFFFFF";
          let stroke = "#111111";
          let lc = "#3A3A3A";
          let fw = 400;
          if (isRoot) [fill, stroke, lc, fw] = ["#C81E1E", "#C81E1E", "#C81E1E", 700];
          else if (hop !== undefined)
            [fill, stroke, lc, fw] = ["#FAD4D0", "#C81E1E", "#C81E1E", 700];
          else if (isSource) [stroke, lc, fw] = ["#C81E1E", "#C81E1E", 700];
          return (
            <g key={ent.id} className="w-node" style={{ animationDelay: `${0.15 + i * 0.05}s` }}>
              <path
                className="w-fill"
                d={glyph(ent.kind, p.x, p.y)}
                fill={fill}
                stroke={stroke}
                strokeWidth="1.6"
                filter="url(#w-soft)"
                style={{ transitionDelay: hop && hop > 0 ? `${hop * HOP_S + 0.5}s` : "0s" }}
              />
              <text
                x={p.x}
                y={p.y + 25}
                textAnchor="middle"
                style={{
                  fontFamily: "'Archivo Variable', sans-serif",
                  fontStretch: "72%",
                  fontSize: 11.5,
                  fontWeight: fw,
                }}
                fill={lc}
              >
                {ent.id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const KEY: [string, string, string, string][] = [
  ["Actor", "Actor", "#111111", "#111111"],
  ["Equipment", "Equipment", "#111111", "#111111"],
  ["Instrument", "Instrument", "#111111", "#111111"],
  ["Actor", "Non-sterile", "#FFFFFF", "#111111"],
  ["Equipment", "Breach target", "#C81E1E", "#C81E1E"],
  ["Equipment", "Contaminated", "#FAD4D0", "#C81E1E"],
];

export function PlanKey() {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "4px 18px",
        fontSize: 12.5,
        color: "var(--w-3)",
      }}
    >
      {KEY.map(([kind, label, fill, stroke]) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg aria-hidden="true" width="14" height="14" viewBox="-9 -9 18 18">
            <path
              d={glyph(kind, 0, 0)}
              fill={fill}
              stroke={stroke}
              strokeWidth="1.6"
              transform="scale(0.8)"
            />
          </svg>
          {label}
        </span>
      ))}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <svg aria-hidden="true" width="16" height="14" viewBox="0 0 16 14">
          <rect
            x="1"
            y="1"
            width="14"
            height="12"
            rx="2"
            fill="url(#w-hatch)"
            stroke="#111111"
            strokeOpacity="0.45"
          />
        </svg>
        Sterile zone
      </span>
    </div>
  );
}
