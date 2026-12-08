import { Dialog } from "@base-ui/react/dialog";
import { AlertTriangle, BarChart3, GitCompare, Keyboard, Network, Scissors, Terminal, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { CartridgeSelector } from "./components/CartridgeSelector";
import { Footer } from "./components/Footer";
import { Headline } from "./components/Headline";
import { MetricsBar } from "./components/MetricsBar";
import { SwimlaneView } from "./components/SwimlaneView";
import { Button } from "./components/ui/Button";
import { Workbench } from "./components/Workbench";
import { useApp, type Tab } from "./store/appStore";

const TAB_KEYS: Record<string, Tab> = {
  "1": "replay",
  "2": "whatif",
  "3": "lab",
  "4": "diff",
  "5": "bench",
};

const NAV_TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "replay", label: "Graph", icon: Network },
  { id: "whatif", label: "What-If", icon: Scissors },
  { id: "lab", label: "Cypher 25", icon: Terminal },
  { id: "diff", label: "Diff", icon: GitCompare },
  { id: "bench", label: "Benchmark", icon: BarChart3 },
];

const SHORTCUTS: [string, string][] = [
  ["1 – 5", "Switch view (Graph, What-If, Cypher 25, Diff, Benchmark)"],
  ["Space", "Play / pause chain replay"],
  ["← / →", "Step causal hop backward / forward"],
  ["Esc", "Clear event selection or close dialog"],
  ["Ctrl/⌘ + Wheel", "Zoom timeline around cursor"],
  ["Shift + Wheel", "Pan timeline horizontally"],
];

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (): void => setDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return desktop;
}

export function App() {
  const { status, error, init, cartridge, index, tab, setTab, selectEvent, scenario, benchSummary } = useApp();
  const [helpOpen, setHelpOpen] = useState(false);
  const isDesktop = useIsDesktop();

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        if (helpOpen) setHelpOpen(false);
        else selectEvent(null);
        return;
      }
      const mapped = TAB_KEYS[e.key];
      if (mapped && (mapped !== "bench" || index?.bench)) {
        e.preventDefault();
        setTab(mapped);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [helpOpen, index?.bench, selectEvent, setTab]);

  const visibleTabs = NAV_TABS.filter((t) => t.id !== "bench" || !!index?.bench);
  const activeWhatIfCount = scenario.cut.length + scenario.virtual_resets.length + (scenario.virtual_breaches?.length ?? 0);

  return (
    <div className="flex min-h-full flex-col bg-[var(--surface-0)] text-[var(--fg-primary)] lg:h-dvh lg:overflow-hidden">
      {/* Unified Bar 1: Brand (Relate by Neo4j) + Surgery Selector + 5 Tabs + Telemetry */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-1.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--accent)] text-white" aria-hidden="true">
            <Network className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <h1 className="text-[14px] font-semibold tracking-tight text-[var(--fg-primary)]">Video2Relate</h1>
            <span className="hidden text-[11px] font-medium text-[var(--fg-muted)] xl:inline">Relate by Neo4j</span>
          </div>
        </div>

        <CartridgeSelector />
        {cartridge && (
          <span className="sr-only" data-testid="cartridge-badge">
            {cartridge.id}
          </span>
        )}

        <span className="hidden h-4 w-px bg-[var(--border-subtle)] md:inline-block" aria-hidden="true" />

        <nav className="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap" role="tablist" aria-label="Workspace views">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const isSelected = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-xs whitespace-nowrap transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] ${
                  isSelected
                    ? "bg-[var(--accent-muted)] font-semibold text-[var(--accent-hover)]"
                    : "font-medium text-[var(--fg-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{t.label}</span>
                {t.id === "whatif" && activeWhatIfCount > 0 && (
                  <span className="rounded-[4px] bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 tabular">
                    {activeWhatIfCount}
                  </span>
                )}
                {t.id === "bench" && benchSummary && (
                  <span className="hidden rounded-[4px] bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 tabular lg:inline">
                    {benchSummary.relateAcc}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <MetricsBar />
          <Dialog.Root open={helpOpen} onOpenChange={setHelpOpen}>
            <Dialog.Trigger
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border-default)] bg-[var(--surface-0)] text-[var(--fg-secondary)] transition-[background-color,border-color,color] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 z-50 bg-slate-900/35" />
              <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-1)] p-4 shadow-xl shadow-slate-900/15 outline-none">
                <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <Dialog.Title className="text-xs font-semibold text-[var(--fg-primary)]">Keyboard Shortcuts</Dialog.Title>
                  <Dialog.Close
                    aria-label="Close shortcuts"
                    className="rounded-[4px] p-1 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Dialog.Close>
                </div>
                <dl className="divide-y divide-[var(--border-subtle)] text-xs">
                  {SHORTCUTS.map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between py-1.5">
                      <dt className="text-[var(--fg-secondary)]">{desc}</dt>
                      <dd className="rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-primary)]">
                        {k}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </header>

      {/* Unified Bar 2: Single Verdict Strip */}
      {cartridge && <Headline />}

      <main className="flex min-h-0 flex-1 flex-col" data-testid="app-main" data-status={status}>
        {status === "booting" && !cartridge && (
          <div className="flex flex-1 items-center justify-center p-6" data-testid="boot-loading">
            <div className="flex items-center gap-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-1)] px-4 py-3 text-xs font-medium text-[var(--fg-secondary)] shadow-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
              <span>Hydrating Relate WASM (:memory:)…</span>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="p-4" data-testid="boot-error">
            <div role="alert" className="flex items-center gap-3 rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <div>
                <span className="font-semibold">Could not load the cartridge.</span> {error}
              </div>
              <Button size="xs" className="ml-auto" onClick={() => void init()}>
                Retry
              </Button>
            </div>
          </div>
        )}

        {cartridge &&
          (isDesktop ? (
            <div className="min-h-0 flex-1">
              <Group orientation="vertical" id="v2r-main-split">
                <Panel defaultSize="70%" minSize="46%">
                  <Workbench />
                </Panel>
                <Separator className="h-[3px] bg-[var(--border-subtle)] transition-[background-color] hover:bg-[var(--accent)] focus-visible:bg-[var(--accent)] focus-visible:outline-none" />
                <Panel defaultSize="30%" minSize="20%">
                  <SwimlaneView />
                </Panel>
              </Group>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              <Workbench />
              <SwimlaneView />
            </div>
          ))}
      </main>

      <Footer />
    </div>
  );
}
