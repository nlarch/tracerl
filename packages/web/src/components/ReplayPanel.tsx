import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkVideoDuration, checkVideoFile, clipFor, type VideoCheck } from "../lib/replay";
import { mmss, plural } from "../lib/time";
import { useApp } from "../store/appStore";
import { STRESS_038_VIRTUAL_BREACH } from "./Headline";
import { OrSpatialMap, type SpatialHop } from "./OrSpatialMap";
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
 * Causal Chain Replay paired with the animated 2D OR Spatial Twin.
 * Works 100% standalone with zero video required; optional local .mp4 drag-and-drop
 * stays client-side and auto-seeks to [t - 2 s, t + 2 s] in sync with the swimlane.
 */
export function ReplayPanel() {
  const { cartridge, analysis, scenario, scenarioAnalysis, setScenario, replayStep, setReplayStep, selectEvent, selectedEventId } = useApp();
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
    const vbs = new Map((scenario.virtual_breaches ?? []).map((vb) => [vb.event_id, vb]));
    return focusRow.witness_chain.map((id, i) => {
      const ev = cartridge.seed.events.find((e) => e.id === id);
      const vb = vbs.get(id);
      const fromId = i === 0 ? focusRow.breach_source : (focusRow.witness_path[i - 1] ?? "?");
      const toId = focusRow.witness_path[i] ?? "?";
      return {
        id,
        hop: i,
        t_ms: ev?.t_ms ?? vb?.t_ms ?? 0,
        camera: ev?.camera ?? "AB",
        type: ev?.type ?? (vb ? "BREACH_SIM" : "CONTACT"),
        description: ev?.description ?? vb?.label ?? id,
        fromId,
        toId,
        from: ents.get(fromId) ?? fromId,
        to: ents.get(toId) ?? toId,
      };
    });
  }, [cartridge, focusRow, scenario.virtual_breaches]);

  const spatialHops = useMemo<SpatialHop[]>(
    () => chain.map((c) => ({ id: c.id, fromId: c.fromId, toId: c.toId, t_ms: c.t_ms, camera: c.camera, hop: c.hop })),
    [chain],
  );

  const step = Math.min(replayStep, Math.max(0, chain.length - 1));
  const current = chain[step];

  // Sync swimlane cursor + video seek on step change.
  useEffect(() => {
    if (!current) return;
    const existsInSeed = cartridge?.seed.events.some((e) => e.id === current.id);
    if (existsInSeed) selectEvent(current.id);
    cardRefs.current[step]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const v = videoRef.current;
    if (v && video) {
      const clip = clipFor(current.t_ms, Number.isFinite(v.duration) ? v.duration : null);
      v.currentTime = clip.startS;
      stopAtRef.current = clip.endS;
      void v.play().catch(() => undefined);
    }
  }, [current, step, selectEvent, video, cartridge]);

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

  const selectedEv = cartridge.seed.events.find((e) => e.id === selectedEventId);
  const selectedContact = cartridge.seed.contacts.find((c) => c.event_id === selectedEventId);
  const mapTimeMs = current?.t_ms ?? selectedEv?.t_ms ?? view.breaches.at(-1)?.t_ms ?? 0;
  const mapCamera = current?.camera ?? selectedEv?.camera ?? "AB";
  const activeEdge =
    !current && selectedContact
      ? {
          fromId: selectedContact.from,
          toId: selectedContact.to,
          isBreach: view.breaches.some((b) => b.event_id === selectedContact.event_id),
        }
      : null;

  const handleSelectEntity = (entityId: string): void => {
    const ev = cartridge.seed.events.find((e) => e.actor === entityId || e.targets.includes(entityId));
    if (ev) selectEvent(ev.id);
  };

  const label = (id: string): string => cartridge.seed.entities.find((e) => e.id === id)?.label ?? id;
  const isStress038 = Boolean(scenario.virtual_breaches?.some((vb) => vb.event_id === STRESS_038_VIRTUAL_BREACH.event_id));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" data-testid="replay-panel">
      {/* Left column: Causal Chain Stepper */}
      <div className="space-y-3">
        {chain.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0b1018] p-4" data-testid="replay-empty">
            <p className="text-sm text-slate-300">
              No active contamination chain in this cartridge{scenarioAnalysis ? " under the current What-If scenario" : ""}.
            </p>
            <p className="text-xs text-slate-400">
              Click any contact in the swimlane or entity on the 2D OR Spatial Twin to inspect its provenance.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  if (!playing && step >= chain.length - 1) setReplayStep(0);
                  setPlaying((p) => !p);
                }}
                className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white shadow hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-400"
                data-testid="replay-play"
              >
                {playing ? "❚❚ Pause" : step > 0 && step < chain.length - 1 ? "▶ Resume" : "▶ Replay chain"}
              </button>
              <button
                className="rounded px-2 py-1 text-xs text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-40"
                onClick={() => setReplayStep(Math.max(0, step - 1))}
                disabled={step === 0}
                aria-label="Previous step"
              >
                ◀
              </button>
              <button
                className="rounded px-2 py-1 text-xs text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-40"
                onClick={() => setReplayStep(Math.min(chain.length - 1, step + 1))}
                disabled={step >= chain.length - 1}
                aria-label="Next step"
                data-testid="replay-next"
              >
                ▶
              </button>
              <span className="font-mono text-xs text-slate-400 tabular" data-testid="replay-progress">
                {step + 1}/{chain.length}
              </span>
              <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
                Target
                <select
                  className="rounded border border-slate-700 bg-[#0d121a] px-2 py-1 text-slate-100"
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
                      {label(c.entity)} ({plural(c.witness_chain.length - 1, "hop")})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {cartridge.id === "038" && chain.length === 1 && !isStress038 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">
                <span>
                  <b>Contained incident:</b> Mako resection ended at 30:55, so the 34:13 breach caused 0 downstream hops.
                </span>
                <button
                  type="button"
                  onClick={() => setScenario({ cut: [], virtual_resets: [], virtual_breaches: [STRESS_038_VIRTUAL_BREACH] })}
                  className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/25"
                >
                  Simulate at 22:40 →
                </button>
              </div>
            )}

            <ol className="relative max-h-[340px] space-y-2 overflow-y-auto border-l border-slate-800 pl-4 pr-1">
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
                      if (cartridge.seed.events.some((e) => e.id === c.id)) selectEvent(c.id);
                    }}
                    className={`relative cursor-pointer rounded-lg border p-2.5 transition-all duration-200 ${
                      state === "current"
                        ? `animate-pop bg-[#111824] shadow-lg shadow-black/40 ${i === 0 ? "border-red-500/60" : "border-amber-500/60"}`
                        : state === "past"
                          ? "border-slate-800 bg-[#0b0f17] opacity-80"
                          : "border-slate-800/60 bg-[#090c12] opacity-45"
                    }`}
                    data-testid="replay-card"
                    data-state={state}
                  >
                    <span
                      className={`absolute top-3.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-4 ring-[#080b10] ${
                        i === 0 ? "bg-red-500" : state === "future" ? "bg-slate-700" : "bg-amber-400"
                      }`}
                    />
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold tabular">{mmss(c.t_ms)}</span>
                      <CameraBadge camera={c.camera} />
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          i === 0 ? "bg-red-500/20 text-red-300" : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {i === 0 ? "BREACH" : `HOP ${c.hop}`}
                      </span>
                      <span className="text-xs text-slate-400">
                        {c.from} → <b className="text-slate-200">{c.to}</b>
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{c.description}</p>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>

      {/* Right column: Animated 2D OR Spatial Twin + Compact Optional Local .mp4 Sync */}
      <div className="space-y-2.5">
        {video?.url ? (
          <video
            ref={videoRef}
            src={video.url}
            className="w-full rounded-lg border border-slate-800 bg-black"
            muted
            playsInline
            controls
            data-testid="replay-video"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const check = checkVideoDuration(v.duration, cartridge.manifest, cartridge.seed.cartridge.duration_ms);
              setVideo((old) =>
                old
                  ? { ...old, checks: [...old.checks.filter((c) => !c.message.startsWith("Video lasts") && !c.message.startsWith("Duration")), check] }
                  : old,
              );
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
        ) : null}

        <OrSpatialMap
          seed={cartridge.seed}
          analysis={view}
          currentTimeMs={mapTimeMs}
          activeCamera={mapCamera}
          chainHops={spatialHops}
          activeStepIndex={step}
          activeEdge={activeEdge}
          onSelectEntity={handleSelectEntity}
        />

        {/* Compact, unobtrusive local .mp4 drop bar (never uploaded) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
            dragOver ? "border-teal-400 bg-teal-500/10" : "border-slate-800 bg-[#0b0f17]"
          }`}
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
          <span className="text-slate-400">
            {video?.url ? (
              <>
                Synced local file: <code className="text-slate-200">{video.name}</code>
              </>
            ) : (
              <>Optional: drop local MM-OR <code className="text-slate-300">.mp4</code> to sync clips (never uploaded)</>
            )}
          </span>
          <div className="flex items-center gap-2">
            {video?.url && (
              <button
                type="button"
                onClick={() => setVideo(null)}
                className="rounded px-2 py-0.5 text-[11px] text-slate-400 ring-1 ring-slate-700 hover:text-slate-200"
              >
                Unload
              </button>
            )}
            <label className="cursor-pointer rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700">
              {video?.url ? "Replace .mp4" : "Choose .mp4"}
              <input
                type="file"
                accept="video/mp4,video/*"
                className="sr-only"
                data-testid="video-input"
                onChange={(e) => onFile(e.target.files?.[0])}
              />
            </label>
          </div>
          {video?.checks && video.checks.length > 0 && (
            <ul className="w-full space-y-0.5 text-left text-[11px]" data-testid="video-checks">
              {video.checks.map((c, i) => (
                <li key={i} className={c.level === "error" ? "text-red-400" : c.level === "warn" ? "text-amber-300" : "text-teal-300"}>
                  {c.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
