import { Dialog } from "@base-ui/react/dialog";
import { AlertTriangle, Keyboard, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CartridgeSelector } from "./components/CartridgeSelector";
import { Footer } from "./components/Footer";
import { Headline } from "./components/Headline";
import { HeroSection } from "./components/HeroSection";
import { MethodSection } from "./components/MethodSection";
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

const VIEWER_TABS: { id: Tab; label: string }[] = [
  { id: "replay", label: "Graph" },
  { id: "whatif", label: "What-If" },
  { id: "lab", label: "Cypher 25" },
  { id: "diff", label: "Cross-Surgery Diff" },
  { id: "bench", label: "Benchmark" },
];

const SHORTCUTS: [string, string][] = [
  ["1 – 5", "Switch viewer tab (Graph, What-If, Cypher 25, Diff, Benchmark)"],
  ["Space", "Play / pause chain replay"],
  ["← / →", "Step causal hop backward / forward"],
  ["Esc", "Clear event selection or close dialog"],
  ["Ctrl/⌘ + Wheel", "Zoom timeline around cursor"],
  ["Shift + Wheel", "Pan timeline horizontally"],
];

export function App() {
  const { status, error, init, cartridge, index, tab, setTab, selectEvent, scenario, benchSummary } = useApp();
  const [helpOpen, setHelpOpen] = useState(false);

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

  const scrollToViewer = (targetTab?: Tab): void => {
    if (targetTab) setTab(targetTab);
    document.getElementById("viewer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const visibleTabs = VIEWER_TABS.filter((t) => t.id !== "bench" || !!index?.bench);
  const activeWhatIfCount = scenario.cut.length + scenario.virtual_resets.length + (scenario.virtual_breaches?.length ?? 0);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface-0)] text-[var(--fg-primary)]">
      {/* Minimal editorial header — zero webcoder logo box, zero telemetry soup */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 w-full max-w-[1320px] items-center justify-between gap-4 px-5 lg:px-8">
          <div className="flex items-baseline gap-3">
            <a href="#" className="text-[15.5px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
              video2relate
            </a>
            <span className="text-[var(--border-strong)]" aria-hidden="true">
              /
            </span>
            <span className="text-[12.5px] text-[var(--fg-secondary)]">
              Built on <strong className="font-medium text-[var(--fg-primary)]">Relate by Neo4j</strong>
            </span>
          </div>

          <nav className="flex items-center gap-6 text-[13px]" aria-label="Page sections">
            <a href="#method" className="hidden text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] sm:inline">
              Method
            </a>
            <button
              type="button"
              onClick={() => scrollToViewer()}
              className="cursor-pointer text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
            >
              Live .rl Viewer
            </button>
            {index?.bench && (
              <button
                type="button"
                onClick={() => scrollToViewer("bench")}
                className="hidden cursor-pointer text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] sm:inline"
              >
                Benchmark
              </button>
            )}

            <Dialog.Root open={helpOpen} onOpenChange={setHelpOpen}>
              <Dialog.Trigger
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] text-[var(--fg-secondary)] transition-colors hover:border-[var(--fg-primary)] hover:text-[var(--fg-primary)]"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
                <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-1)] p-4 shadow-xl shadow-black/15 outline-none">
                  <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <Dialog.Title className="text-xs font-semibold text-[var(--fg-primary)]">Keyboard Shortcuts</Dialog.Title>
                    <Dialog.Close
                      aria-label="Close shortcuts"
                      className="cursor-pointer rounded-[4px] p-1 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]"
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
          </nav>
        </div>
      </header>

      <main className="flex-1" data-testid="app-main" data-status={status}>
        {/* Act 1: Method + Dot-Matrix-to-Graph Signature Visual */}
        <HeroSection onJumpToViewer={() => scrollToViewer()} onJumpToBench={() => scrollToViewer("bench")} />

        {/* Act 2: Editorial 01 / 02 / 03 Architecture */}
        <MethodSection />

        {/* Act 3: Explicit Live Browser Viewer over a Compiled .rl File */}
        <section id="viewer" className="mx-auto w-full max-w-[1320px] scroll-mt-16 px-5 lg:px-8">
          <div className="border-t border-[var(--fg-primary)] pt-8">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-[680px] space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {cartridge && (
                    <code
                      className="rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-1)] px-2 py-0.5 font-mono text-[11.5px] font-medium text-[var(--accent)]"
                      data-testid="cartridge-badge"
                    >
                      cartridges/{cartridge.id}/scene.rl
                    </code>
                  )}
                </div>
                <h2 className="font-editorial text-[30px] leading-[1.15] font-normal tracking-[-0.015em] text-[var(--fg-primary)] sm:text-[36px]">
                  Inspect a compiled .rl file live.
                </h2>
                <p className="text-[14px] leading-relaxed text-[var(--fg-secondary)]">
                  This viewer is a browser interface sitting directly on top of a compiled{" "}
                  <code className="font-mono text-[12.5px] text-[var(--fg-primary)]">.rl</code> graph via Relate WASM. Switch cartridges on the
                  right — the exact same file works unchanged in Claude Code, Cursor, or the Relate CLI.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <CartridgeSelector />
                <MetricsBar />
              </div>
            </div>

            {status === "booting" && !cartridge && (
              <div
                className="flex min-h-[280px] items-center justify-center rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-1)] p-8"
                data-testid="boot-loading"
              >
                <div className="flex items-center gap-3 text-[13px] font-medium text-[var(--fg-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                  <span>Loading Relate WASM and hydrating scene.rl…</span>
                </div>
              </div>
            )}

            {status === "error" && (
              <div className="mb-4" data-testid="boot-error">
                <div role="alert" className="flex items-center gap-3 rounded-[8px] border border-[#f0c0ba] bg-[#fdeceb] px-4 py-3 text-xs text-[#7c1d15]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#d63d2e]" />
                  <div>
                    <span className="font-semibold">Could not load the cartridge.</span> {error}
                  </div>
                  <Button size="xs" className="ml-auto" onClick={() => void init()}>
                    Retry
                  </Button>
                </div>
              </div>
            )}

            {cartridge && (
              <div className="overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-1)]">
                {/* Crisp underlined editorial tabs */}
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-5">
                  <nav className="flex items-center gap-6 overflow-x-auto whitespace-nowrap" role="tablist" aria-label="Viewer modes">
                    {visibleTabs.map((t) => {
                      const isSelected = tab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          data-testid={`tab-${t.id}`}
                          onClick={() => setTab(t.id)}
                          className={`relative -mb-px inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 text-[13px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] ${
                            isSelected
                              ? "border-[var(--fg-primary)] font-semibold text-[var(--fg-primary)]"
                              : "border-transparent font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                          }`}
                        >
                          <span>{t.label}</span>
                          {t.id === "whatif" && activeWhatIfCount > 0 && (
                            <span className="rounded-full bg-[#ebf7f0] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1f5c3b] tabular">
                              {activeWhatIfCount}
                            </span>
                          )}
                          {t.id === "bench" && benchSummary && (
                            <span className="font-mono text-[11px] font-medium text-[#1f5c3b] tabular">{benchSummary.relateAcc}</span>
                          )}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* Single clinical verdict strip */}
                <Headline />

                {/* Active workspace */}
                <Workbench />

                {/* Contact timeline docked directly beneath */}
                <div className="border-t border-[var(--border-subtle)]">
                  <SwimlaneView />
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
