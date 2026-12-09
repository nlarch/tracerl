import { useMemo, useState } from "react";
import { fmtBytes, mmss } from "../lib/time";
import { useApp } from "../store/appStore";

interface DotCell {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  tone: "bright" | "mid" | "accent" | "bg";
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Generates an algorithmic halftone dot-matrix of a surgical robotic arm
 * approaching a sterile operating target, evoking raw multi-camera video frames
 * prior to Relate graph compilation.
 */
function buildArmMatrix(): DotCell[] {
  const dots: DotCell[] = [];
  const cols = 28;
  const rows = 20;
  const startX = 28;
  const startY = 36;
  const step = 9.2;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = startX + col * step;
      const cy = startY + row * step;

      // Articulated robotic arm segments (pedestal -> shoulder -> elbow -> wrist -> end effector)
      const dPedestal = distToSegment(cx, cy, 52, 206, 98, 206);
      const dLower = distToSegment(cx, cy, 68, 198, 128, 124);
      const dUpper = distToSegment(cx, cy, 128, 124, 204, 96);
      const dWrist = distToSegment(cx, cy, 204, 96, 232, 134);
      const dTip = distToSegment(cx, cy, 232, 134, 244, 152);
      const dShoulder = Math.hypot(cx - 72, cy - 194);
      const dElbow = Math.hypot(cx - 128, cy - 124);
      const dJoint = Math.hypot(cx - 204, cy - 96);
      const dTarget = Math.hypot(cx - 248, cy - 166);

      const onArm =
        dPedestal < 11 ||
        dLower < 12.5 ||
        dUpper < 10 ||
        dWrist < 7.5 ||
        dTip < 4.5 ||
        dShoulder < 15 ||
        dElbow < 15 ||
        dJoint < 12;

      const onHalo =
        !onArm &&
        (dPedestal < 17 ||
          dLower < 19 ||
          dUpper < 16 ||
          dWrist < 13 ||
          dElbow < 21 ||
          dJoint < 18);

      if (dTarget < 13) {
        dots.push({
          cx,
          cy,
          r: dTarget < 6 ? 2.5 : 1.7,
          opacity: dTarget < 6 ? 0.96 : 0.65,
          tone: "accent",
        });
      } else if (onArm) {
        const core = dLower < 6 || dUpper < 5 || dElbow < 8 || dJoint < 6;
        dots.push({
          cx,
          cy,
          r: core ? 2.6 : 2.0,
          opacity: core ? 0.96 : 0.78,
          tone: "bright",
        });
      } else if (onHalo) {
        dots.push({
          cx,
          cy,
          r: 1.25,
          opacity: 0.34,
          tone: "mid",
        });
      } else if ((row + col) % 2 === 0) {
        dots.push({
          cx,
          cy,
          r: 0.85,
          opacity: 0.14,
          tone: "bg",
        });
      }
    }
  }
  return dots;
}

interface MotifNode {
  id: string;
  label: string;
  x: number;
  y: number;
  r: number;
  fill: string;
  ring: string;
}

const GRAPH_NODES: MotifNode[] = [
  { id: "circ", label: "Circulator", x: 404, y: 126, r: 17, fill: "#F06A5B", ring: "#F9ACA3" },
  { id: "mako", label: "Mako Arm", x: 486, y: 82, r: 20, fill: "#7CE3EA", ring: "#BCEFF3" },
  { id: "surg", label: "Surgeon", x: 568, y: 124, r: 17, fill: "#8FA8FA", ring: "#C4D1FC" },
  { id: "scrub", label: "Scrub Nurse", x: 484, y: 178, r: 15, fill: "#7CC850", ring: "#B7E39C" },
  { id: "site", label: "Patient Site", x: 568, y: 192, r: 14, fill: "#E5E7EB", ring: "#FFFFFF" },
];

const GRAPH_EDGES: { from: string; to: string; highlight?: boolean }[] = [
  { from: "circ", to: "mako", highlight: true },
  { from: "mako", to: "surg" },
  { from: "mako", to: "scrub" },
  { from: "scrub", to: "surg" },
  { from: "surg", to: "site" },
  { from: "scrub", to: "site" },
];

/**
 * Signature hero visual (LanceDB dot-matrix × Relate circular graph):
 * visually demonstrates raw multi-camera video frames compressing into
 * a compact, mathematically structured .rl causal graph.
 */
export function HeroCompressionFigure() {
  const { cartridge } = useApp();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const dots = useMemo(() => buildArmMatrix(), []);
  const nodeById = useMemo(() => new Map(GRAPH_NODES.map((n) => [n.id, n])), []);

  const manifest = cartridge?.manifest;
  const videoBytes = manifest?.video?.bytes ?? null;
  const rlBytes = manifest?.artifacts.rl_bytes ?? null;
  const ratio = manifest?.compression_ratio ?? null;
  const durationMs = cartridge?.seed.cartridge.duration_ms ?? null;

  const leftCaption =
    videoBytes !== null && durationMs !== null
      ? `surgery_${cartridge?.id ?? "038"}.mp4 · ${fmtBytes(videoBytes)} · ${mmss(durationMs)}`
      : "multi-camera .mp4 stream";

  const rightCaption =
    rlBytes !== null && ratio !== null
      ? `scene.rl · ${fmtBytes(rlBytes)} (${Math.round(ratio)}× smaller)`
      : "scene.rl · Relate graph file";

  return (
    <figure className="overflow-hidden rounded-[10px] border border-[var(--code-border)] bg-[var(--code-bg)] text-[var(--code-fg)]">
      <svg
        viewBox="0 0 620 264"
        className="block h-auto w-full"
        role="img"
        aria-label="Diagram showing a surgical robotic arm dot-matrix video frame compressing into circular Relate graph nodes"
      >
        <defs>
          <marker id="hero-arrow-muted" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#647084" />
          </marker>
          <marker id="hero-arrow-hot" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#F06A5B" />
          </marker>
        </defs>

        {/* Left frame box enclosing the video dot-matrix */}
        <rect x="20" y="24" width="268" height="202" rx="4" fill="#13161C" stroke="#252A34" strokeWidth="1" />

        {/* Robotic arm dot-matrix */}
        {dots.map((d, i) => (
          <circle
            key={i}
            cx={d.cx}
            cy={d.cy}
            r={d.r}
            fill={d.tone === "accent" ? "#F06A5B" : d.tone === "bright" ? "#F1F5F9" : d.tone === "mid" ? "#94A3B8" : "#64748B"}
            fillOpacity={d.opacity}
          />
        ))}

        {/* Compression projection lines from video frame to .rl operator */}
        <g stroke="#343B48" strokeWidth="1" fill="none">
          <path d="M 288 52 C 322 52, 326 116, 352 124" strokeDasharray="3 3" />
          <path d="M 288 125 L 352 125" />
          <path d="M 288 198 C 322 198, 326 134, 352 126" strokeDasharray="3 3" />
        </g>

        {/* Minimalist .rl compression junction */}
        <g transform="translate(352, 125)">
          <circle r="16" fill="#0E1014" stroke="#7CE3EA" strokeWidth="1.25" />
          <text y="3.5" textAnchor="middle" fill="#7CE3EA" className="font-mono text-[10px] font-semibold">
            .rl
          </text>
        </g>

        <line x1="368" y1="125" x2="386" y2="125" stroke="#7CE3EA" strokeWidth="1.25" />

        {/* Right: mathematical circular Relate graph */}
        {GRAPH_EDGES.map((e) => {
          const a = nodeById.get(e.from);
          const b = nodeById.get(e.to);
          if (!a || !b) return null;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const x1 = a.x + (dx / dist) * (a.r + 3);
          const y1 = a.y + (dy / dist) * (a.r + 3);
          const x2 = b.x - (dx / dist) * (b.r + 6);
          const y2 = b.y - (dy / dist) * (b.r + 6);
          const active = hoveredId ? hoveredId === e.from || hoveredId === e.to : Boolean(e.highlight);
          return (
            <line
              key={`${e.from}-${e.to}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={e.highlight ? "#F06A5B" : active ? "#CBD5E1" : "#434C5E"}
              strokeWidth={e.highlight ? 1.85 : active ? 1.4 : 1.05}
              markerEnd={e.highlight ? "url(#hero-arrow-hot)" : "url(#hero-arrow-muted)"}
            />
          );
        })}

        {GRAPH_NODES.map((n) => {
          const isHovered = hoveredId === n.id;
          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredId(n.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {isHovered && <circle r={n.r + 5} fill="none" stroke={n.ring} strokeWidth="1.2" strokeOpacity="0.8" />}
              <circle r={n.r} fill={n.fill} stroke="#0E1014" strokeWidth="2" />
              <text
                y={n.r + 14}
                textAnchor="middle"
                fill={isHovered ? "#FFFFFF" : "#C5CBD6"}
                className="pointer-events-none font-sans text-[10px] font-medium"
              >
                {n.label}
              </text>
            </g>
          );
        })}

        {/* Quiet bottom figure footer */}
        <line x1="20" y1="238" x2="600" y2="238" stroke="#1E232C" strokeWidth="1" />
        <text x="20" y="253" fill="#9AA2B1" className="font-mono text-[10px]">
          {leftCaption}
        </text>
        <text x="600" y="253" textAnchor="end" fill="#7CE3EA" className="font-mono text-[10px] font-medium">
          {rightCaption}
        </text>
      </svg>
    </figure>
  );
}
