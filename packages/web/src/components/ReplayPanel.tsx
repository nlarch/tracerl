import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkVideoDuration, checkVideoFile, clipFor, type VideoCheck } from "../lib/replay";
import { mmss } from "../lib/time";
import { useApp } from "../store/appStore";
import { CameraBadge } from "./ProvenancePanel";

const STEP_MS = 1800;
/** Autoplay the chain once per page load so a first-time visitor sees it move. */
let autoplayed = false;

interface LocalVideo {
  url: string;
  name: string;
  checks: VideoCheck[];
}

/**
 * Causal Chain Replay. Default: standalone animated cards (no video needed).
 * Optional: drop the local .mp4 (never uploaded) and each step auto-seeks to
 * [t - 2 s, t + 2 s], in sync with the swimlane cursor.
 */
export function ReplayPanel() {
  const { cartridge, analysis, scenarioAnalysis, replayStep, setReplayStep, selectEvent } = useApp();
  const view = scenarioAnalysis ?? analysis;
  const [focus, setFocus] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [video, setVideo] = useState<LocalVideo | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);
  const stopAtRef = useRef<number | null>(null);

  const deepest = useMemo(
    () => (view ? [...view.contaminated].sort((a, b) => b.witness_chain.length - a.witness_chain.length || b.contaminated_at_ms - a.contaminated_at_ms)[0] : undefined),
    [view],
  );
  const focusRow = view?.contaminated.find((c) => c.entity === focus) ?? deepest;
  const chain = useMemo(() => {
    if (!cartridge || !focusRow) return [];
    const ents = new Map(cartridge.seed.entities.map((e) => [e.id, e.label]));
    return focusRow.witness_chain.map((id, i) => {
      const ev = cartridge.seed.events.find((e) => e.id === id);
      const from = i === 0 ? focusRow.breach_source : focusRow.witness_path[i - 1];
      const to = focusRow.witness_path[i];
      return {
        id,
        hop: i,
        t_ms: ev?.t_ms ?? 0,
        camera: ev?.camera ?? "AB",
        type: ev?.type ?? "CONTACT",
        description: ev?.description ?? id,
        from: from ? (ents.get(from) ?? from) : "?",
        to: to ? (ents.get(to) ?? to) : "?",
      };
    });
  }, [cartridge, focusRow]);

  const step = Math.min(replayStep, Math.max(0, chain.length - 1));
  const current = chain[step];

  // Sync swimlane cursor + video seek on step change.
  useEffect(() => {
    if (!current) return;
    selectEvent(current.id);
    cardRefs.current[step]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const v = videoRef.current;
    if (v && video) {
      const clip = clipFor(current.t_ms, Number.isFinite(v.duration) ? v.duration : null);
      v.currentTime = clip.startS;
      stopAtRef.current = clip.endS;
      void v.play().catch(() => undefined);
    }
  }, [current, step, selectEvent, video]);

  // Auto-advance.
  useEffect(() => {
    if (!playing) return;
    if (step >= chain.length - 1) {
      const t = window.setTimeout(() => setPlaying(false), STEP_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setReplayStep(step + 1), video ? 4200 : STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, step, chain.length, setReplayStep, video]);

  // Revoke the object URL only when it changes or on unmount (check updates keep the same URL).
  const videoUrl = video?.url ?? "";
  useEffect(() => {
    if (!videoUrl) return;
    return () => URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  useEffect(() => {
    if (autoplayed || chain.length < 2) return;
    autoplayed = true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    setReplayStep(0);
    setPlaying(true);
  }, [chain.length, setReplayStep]);

  const onFile = useCallback(
    (file: File | undefined) => {
      if (!file || !cartridge) return;
      const checks = checkVideoFile(file, cartridge.manifest);
      if (checks.some((c) => c.level === "error")) {
        setVideo({ url: "", name: file.name, checks });
        return;
      }
      setVideo({ url: URL.createObjectURL(file), name: file.name, checks });
    },
    [cartridge],
  );

  if (!cartridge || !view) return null;
  if (chain.length === 0) {
    return <p className="text-sm text-slate-400" data-testid="replay-empty">No contamination chain to replay in this cartridge{scenarioAnalysis ? " under the current What-If scenario" : ""}.</p>;
  }

  const label = (id: string): string => cartridge.seed.entities.find((e) => e.id === id)?.label ?? id;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-testid="replay-panel">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              if (!playing && step >= chain.length - 1) setReplayStep(0);
              setPlaying((p) => !p);
            }}
            className="rounded-md bg-red-500 px-3 py-1.5 text-sm font-semibold text-white shadow hover:bg-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300"
            data-testid="replay-play"
          >
            {playing ? "❚❚ Pause" : step > 0 && step < chain.length - 1 ? "▶ Resume" : "▶ Replay the chain"}
          </button>
          <button className="rounded px-2 py-1 text-sm text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-40" onClick={() => setReplayStep(Math.max(0, step - 1))} disabled={step === 0} aria-label="Previous step">
            ◀
          </button>
          <button className="rounded px-2 py-1 text-sm text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-40" onClick={() => setReplayStep(Math.min(chain.length - 1, step + 1))} disabled={step >= chain.length - 1} aria-label="Next step" data-testid="replay-next">
            ▶
          </button>
          <span className="font-mono text-xs text-slate-400" data-testid="replay-progress">
            {step + 1}/{chain.length}
          </span>
          <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
            Chain to
            <select
              className="rounded bg-slate-800 px-2 py-1 text-slate-100 ring-1 ring-slate-700"
              value={focusRow?.entity ?? ""}
              onChange={(e) => {
                setFocus(e.target.value);
                setReplayStep(0);
                setPlaying(false);
              }}
              data-testid="replay-focus"
            >
              {view.contaminated.map((c) => (
                <option key={c.entity} value={c.entity}>
                  {label(c.entity)} ({c.witness_chain.length - 1} hop{c.witness_chain.length - 1 === 1 ? "" : "s"})
                </option>
              ))}
            </select>
          </label>
        </div>
        <ol className="relative space-y-2 border-l-2 border-slate-800 pl-4">
          {chain.map((c, i) => {
            const state = i < step ? "past" : i === step ? "current" : "future";
            return (
              <li
                key={`${c.id}-${i}`}
                ref={(el) => {
                  cardRefs.current[i] = el;
                }}
                onClick={() => {
                  setReplayStep(i);
                  setPlaying(false);
                }}
                className={`relative cursor-pointer rounded-lg border p-3 transition-all duration-300 ${
                  state === "current"
                    ? `animate-pop bg-slate-800/80 shadow-lg shadow-black/40 ${i === 0 ? "border-red-500/70" : "border-amber-500/70"}`
                    : state === "past"
                      ? "border-slate-700 bg-slate-900/60 opacity-80"
                      : "border-slate-800 bg-slate-950/40 opacity-45"
                }`}
                data-testid="replay-card"
                data-state={state}
              >
                <span className={`absolute top-4 -left-[23px] h-3 w-3 rounded-full ring-4 ring-slate-950 ${i === 0 ? "bg-red-500" : state === "future" ? "bg-slate-600" : "bg-amber-400"}`} />
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-semibold">{mmss(c.t_ms)}</span>
                  <CameraBadge camera={c.camera} />
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${i === 0 ? "bg-red-500/20 text-red-300" : "bg-amber-500/20 text-amber-200"}`}>
                    {i === 0 ? "BREACH" : `HOP ${c.hop}`}
                  </span>
                  <span className="text-xs text-slate-400">
                    {c.from} → <b className="text-slate-200">{c.to}</b>
                  </span>
                </div>
                <p className="text-sm text-slate-200">{c.description}</p>
              </li>
            );
          })}
        </ol>
      </div>

      <div
        className={`flex min-h-48 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-3 text-center transition ${dragOver ? "border-sky-400 bg-sky-500/10" : "border-slate-700"}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          onFile(e.dataTransfer.files[0]);
        }}
        data-testid="video-drop"
      >
        {video?.url ? (
          <video
            ref={videoRef}
            src={video.url}
            className="w-full rounded bg-black"
            muted
            playsInline
            controls
            data-testid="replay-video"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const check = checkVideoDuration(v.duration, cartridge.manifest, cartridge.seed.cartridge.duration_ms);
              setVideo((old) => (old ? { ...old, checks: [...old.checks.filter((c) => !c.message.startsWith("Video lasts") && !c.message.startsWith("Duration")), check] } : old));
              if (current) {
                const clip = clipFor(current.t_ms, v.duration);
                v.currentTime = clip.startS;
                stopAtRef.current = clip.endS;
              }
            }}
            onTimeUpdate={(e) => {
              const stop = stopAtRef.current;
              if (stop !== null && e.currentTarget.currentTime >= stop) {
                e.currentTarget.pause();
                stopAtRef.current = null;
              }
            }}
          />
        ) : (
          <>
            <p className="text-sm text-slate-300">Replay works without video.</p>
            <p className="text-xs text-slate-400">
              Have the source file? Drop the <b>.mp4</b> here: it stays on your machine (never uploaded) and each step jumps to [t − 2 s, t + 2 s].
            </p>
          </>
        )}
        <label className="cursor-pointer rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 ring-1 ring-slate-600 hover:bg-slate-700">
          {video?.url ? "Change video" : "Choose .mp4"}
          <input type="file" accept="video/mp4,.mp4" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} data-testid="video-input" />
        </label>
        {video && (
          <ul className="w-full space-y-1 text-left text-[11px]" data-testid="video-checks">
            {video.checks.map((c, i) => (
              <li key={i} className={c.level === "ok" ? "text-emerald-300" : c.level === "warn" ? "text-amber-300" : "text-red-300"}>
                {c.level === "ok" ? "✓" : c.level === "warn" ? "!" : "✕"} {c.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
