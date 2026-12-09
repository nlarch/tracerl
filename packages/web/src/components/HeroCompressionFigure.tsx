import { useEffect, useMemo, useState } from "react";
import { fmtBytes, mmss } from "../lib/time";
import { useApp } from "../store/appStore";

interface DotCell {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  tone: "bright" | "mid" | "accent" | "bg";
  col: number;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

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
        (dPedestal < 17 || dLower < 19 || dUpper < 16 || dWrist < 13 || dElbow < 21 || dJoint < 18);

      if (dTarget < 13) {
        dots.push({
          cx,
          cy,
          r: dTarget < 6 ? 2.5 : 1.7,
          opacity: dTarget < 6 ? 0.96 : 0.65,
          tone: "accent",
          col,
        });
      } else if (onArm) {
        const core = dLower < 6 || dUpper < 5 || dElbow < 8 || dJoint < 6;
        dots.push({
          cx,
          cy,
          r: core ? 2.6 : 2.0,
          opacity: core ? 0.96 : 0.78,
          tone: "bright",
          col,
        });
      } else if (onHalo) {
        dots.push({ cx, cy, r: 1.25, opacity: 0.34, tone: "mid", col });
      } else if ((row + col) % 2 === 0) {
        dots.push({ cx, cy, r: 0.85, opacity: 0.14, tone: "bg", col });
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

const GRAPH_EDGES: { id: string; from: string; to: string; highlight?: boolean; delay: string; dur: string }[] = [
  { id: "e-cm", from: "circ", to: "mako", highlight: true, delay: "0s", dur: "2.2s" },
  { id: "e-ms", from: "mako", to: "surg", delay: "0.7s", dur: "2.5s" },
  { id: "e-mn", from: "mako", to: "scrub", delay: "0.9s", dur: "2.6s" },
  { id: "e-ns", from: "scrub", to: "surg", delay: "1.4s", dur: "2.8s" },
  { id: "e-sp", from: "surg", to: "site", delay: "1.5s", dur: "2.4s" },
  { id: "e-np", from: "scrub", to: "site", delay: "1.8s", dur: "2.6s" },
];

const COMPRESS_PATHS = [
  { id: "cp-top", d: "M 288 52 C 322 52, 326 116, 352 124", dur: "2.6s", begin: "0s" },
  { id: "cp-mid", d: "M 288 125 L 352 125", dur: "2.1s", begin: "0.45s" },
  { id: "cp-bot", d: "M 288 198 C 322 198, 326 134, 352 126", dur: "2.6s", begin: "0.9s" },
];

const SEQUENCE_IDS = ["circ", "mako", "surg", "scrub", "site"] as const;

/**
 * Kinetic signature hero visual (LanceDB dot-matrix × Relate circular graph):
 * live temporal scan sweep -> streaming compression packets -> .rl core -> animated causal graph.
 */
export function HeroCompressionFigure() {
  const { cartridge } = useApp();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pulseStep, setPulseStep] = useState(0);
  const dots = useMemo(() => buildArmMatrix(), []);
  const nodeById = useMemo(() => new Map(GRAPH_NODES.map((n) => [n.id, n])), []);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setPulseStep((s) => (s + 1) % SEQUENCE_IDS.length);
    }, 1150);
    return () => window.clearInterval(id);
  }, []);

  const manifest = cartridge?.manifest;
  const videoBytes = manifest?.video?.bytes ?? null;
  const rlBytes = manifest?.artifacts.rl_bytes ?? null;
  const ratio = manifest?.compression_ratio ?? null;
  const durationMs = cartridge?.seed.cartridge.duration_ms ?? null;

  const activeNodeId = hoveredId ?? SEQUENCE_IDS[pulseStep] ?? "mako";

  const leftCaption =
    videoBytes !== null && durationMs !== null
      ? `surgery_${cartridge?.id ?? "038"}.mp4 · ${fmtBytes(videoBytes)} · ${mmss(durationMs)}`
      : "multi-camera .mp4 stream";

  const rightCaption =
    rlBytes !== null && ratio !== null
      ? `scene.rl · ${fmtBytes(rlBytes)} (${Math.round(ratio)}× smaller)`
      : "scene.rl · Relate graph file";

  return (
    <figure className="overflow-hidden rounded-[10px] border border-[var(--code-border)] bg-[var(--code-bg)] text-[var(--code-fg)] shadow-[0_14px_38px_-24px_rgba(13,15,18,0.5)]">
      <svg
        viewBox="0 0 620 268"
        className="block h-auto w-full"
        role="img"
        aria-label="Animated diagram showing a surgical robotic arm dot-matrix video stream compressing into circular Relate graph nodes"
      >
        <defs>
          <linearGradient id="scan-beam" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#7CE3EA" stopOpacity="0" />
            <stop offset="65%" stopColor="#7CE3EA" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#7CE3EA" stopOpacity="0.65" />
          </linearGradient>
          <clipPath id="matrix-frame-clip">
            <rect x="20" y="24" width="268" height="202" rx="4" />
          </clipPath>
          <marker id="hero-arrow-muted" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#647084" />
          </marker>
          <marker id="hero-arrow-hot" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#F06A5B" />
          </marker>
          <marker id="hero-arrow-cyan" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#7CE3EA" />
          </marker>
        </defs>

        {/* Left frame box enclosing the video dot-matrix */}
        <rect x="20" y="24" width="268" height="202" rx="4" fill="#13161C" stroke="#252A34" strokeWidth="1" />

        {/* Animated temporal scan beam sweeping across the dot-matrix */}
        <g clipPath="url(#matrix-frame-clip)">
          <rect x="0" y="24" width="38" height="202" fill="url(#scan-beam)" className="animate-scan-sweep" />
        </g>

        {/* Robotic arm dot-matrix */}
        {dots.map((d, i) => (
          <circle
            key={i}
            cx={d.cx}
            cy={d.cy}
            r={d.r}
            fill={d.tone === "accent" ? "#F06A5B" : d.tone === "bright" ? "#F1F5F9" : d.tone === "mid" ? "#94A3B8" : "#64748B"}
            fillOpacity={d.opacity}
          >
            {d.tone === "accent" && (
              <animate attributeName="fill-opacity" values="0.45;1;0.45" dur="2.2s" repeatCount="indefinite" />
            )}
          </circle>
        ))}

        {/* Compression fibers + live streaming packets into .rl */}
        {COMPRESS_PATHS.map((p) => (
          <g key={p.id}>
            <path
              id={p.id}
              d={p.d}
              stroke="#343B48"
              strokeWidth="1"
              fill="none"
              strokeDasharray={p.id === "cp-mid" ? undefined : "3 3"}
            />
            <circle r="2.3" fill="#7CE3EA">
              <animateMotion dur={p.dur} begin={p.begin} repeatCount="indefinite" rotate="auto">
                <mpath href={`#${p.id}`} />
              </animateMotion>
              <animate attributeName="opacity" values="0;1;1;0" dur={p.dur} begin={p.begin} repeatCount="indefinite" />
            </circle>
          </g>
        ))}

        {/* Pulsing .rl core junction */}
        <g transform="translate(352, 125)">
          <circle r="16" fill="none" stroke="#7CE3EA" strokeWidth="1" className="animate-pulse-ring" />
          <circle r="16" fill="#0E1014" stroke="#7CE3EA" strokeWidth="1.35" />
          <text y="3.5" textAnchor="middle" fill="#7CE3EA" className="font-mono text-[10px] font-semibold">
            .rl
          </text>
        </g>

        <line x1="368" y1="125" x2="386" y2="125" stroke="#7CE3EA" strokeWidth="1.35" />

        {/* Right: living circular Relate graph */}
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
          const pathId = `hero-edge-${e.id}`;
          const isTouched = activeNodeId === e.from || activeNodeId === e.to;
          const strokeColor = e.highlight ? "#F06A5B" : isTouched ? "#7CE3EA" : "#434C5E";

          return (
            <g key={e.id}>
              <path
                id={pathId}
                d={`M ${x1} ${y1} L ${x2} ${y2}`}
                fill="none"
                stroke={strokeColor}
                strokeWidth={e.highlight ? 1.85 : isTouched ? 1.5 : 1.05}
                style={{ transition: "stroke 260ms ease, stroke-width 260ms ease" }}
                markerEnd={e.highlight ? "url(#hero-arrow-hot)" : isTouched ? "url(#hero-arrow-cyan)" : "url(#hero-arrow-muted)"}
              />
              <circle r={e.highlight ? 2.6 : 1.9} fill={e.highlight ? "#F06A5B" : "#7CE3EA"}>
                <animateMotion dur={e.dur} begin={e.delay} repeatCount="indefinite">
                  <mpath href={`#${pathId}`} />
                </animateMotion>
                <animate attributeName="opacity" values="0;0.95;0.95;0" dur={e.dur} begin={e.delay} repeatCount="indefinite" />
              </circle>
            </g>
          );
        })}

        {GRAPH_NODES.map((n) => {
          const isFocused = activeNodeId === n.id;
          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredId(n.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {isFocused && <circle r={n.r + 5} fill="none" stroke={n.ring} strokeWidth="1.2" className="animate-pulse-ring" />}
              <circle
                r={isFocused ? n.r + 1.5 : n.r}
                fill={n.fill}
                stroke="#0E1014"
                strokeWidth="2"
                style={{ transition: "r 220ms ease" }}
              />
              <text
                y={n.r + 15}
                textAnchor="middle"
                fill={isFocused ? "#FFFFFF" : "#C5CBD6"}
                className="pointer-events-none font-sans text-[10px] font-medium"
                style={{ transition: "fill 220ms ease" }}
              >
                {n.label}
              </text>
            </g>
          );
        })}

        {/* Quiet bottom figure footer */}
        <line x1="20" y1="242" x2="600" y2="242" stroke="#1E232C" strokeWidth="1" />
        <text x="20" y="257" fill="#9AA2B1" className="font-mono text-[10px]">
          {leftCaption}
        </text>
        <text x="600" y="257" textAnchor="end" fill="#7CE3EA" className="font-mono text-[10px] font-medium">
          {rightCaption}
        </text>
      </svg>
    </figure>
  );
}
