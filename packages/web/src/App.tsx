import { Dialog } from "@base-ui/react/dialog";
import { AlertTriangle, GitBranch, Keyboard, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { CartridgeSelector } from "./components/CartridgeSelector";
import { Footer } from "./components/Footer";
import { Headline } from "./components/Headline";
import { MetricsBar } from "./components/MetricsBar";
import { ProvenancePanel } from "./components/ProvenancePanel";
import { SwimlaneView } from "./components/SwimlaneView";
import { Badge } from "./components/ui/Badge";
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

const SHORTCUTS: [string, string][] = [
  ["1 – 5", "Switch workbench tab"],
  ["Space", "Play / pause chain replay (Replay tab)"],
  ["← / →", "Step causal hop backward / forward"],
  ["Esc", "Clear event selection or close modal"],
  ["Ctrl/⌘ + Wheel", "Zoom swimlane around cursor"],
  ["Shift + Wheel", "Pan swimlane horizontally"],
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
  const { status, error, init, cartridge, index, setTab, selectEvent } = useApp();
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

  return (
    <div className="flex min-h-full flex-col bg-[var(--surface-0)] text-[var(--fg-primary)] lg:h-dvh lg:overflow-hidden">
      <header className="flex h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3">
        <div className="flex items-center gap-2">
          <GitBranch className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
          <h1 className="text-[13px] font-semibold tracking-tight text-[var(--fg-primary)]">Video2Relate</h1>
          <span className="hidden text-[11px] text-[var(--fg-muted)] xl:inline">Surgical Causal Black Box</span>
        </div>

        <span className="h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

        {cartridge && (
          <Badge tone={cartridge.manifest.synthetic ? "neutral" : "sterile"} data-testid="cartridge-badge" title={cartridge.manifest.title}>
            {cartridge.manifest.synthetic ? "SYNTHETIC" : "MM-OR"} · {cartridge.id}
          </Badge>
        )}
        <CartridgeSelector />

        <div className="ml-auto flex items-center gap-2">
          <MetricsBar />
          <Dialog.Root open={helpOpen} onOpenChange={setHelpOpen}>
            <Dialog.Trigger
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-2)] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/65" />
              <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-1)] p-4 shadow-2xl shadow-black/70 outline-none">
                <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <Dialog.Title className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-primary)]">
                    Keyboard Shortcuts
                  </Dialog.Title>
                  <Dialog.Close className="rounded-[4px] p-1 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]">
                    <X className="h-3.5 w-3.5" />
                  </Dialog.Close>
                </div>
                <dl className="divide-y divide-[var(--border-subtle)] text-xs">
                  {SHORTCUTS.map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between py-1.5">
                      <dt className="text-[var(--fg-secondary)]">{desc}</dt>
                      <dd className="rounded-[3px] border border-[var(--border-default)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-primary)]">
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

      {cartridge && <Headline />}

      <main className="flex min-h-0 flex-1 flex-col" data-testid="app-main" data-status={status}>
        {status === "booting" && !cartridge && (
          <div className="flex flex-1 items-center justify-center p-6" data-testid="boot-loading">
            <div className="flex items-center gap-3 rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-1)] px-4 py-2.5 font-mono text-xs text-[var(--fg-secondary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
              <span>Hydrating Relate WASM (:memory:)…</span>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="p-4" data-testid="boot-error">
            <div role="alert" className="flex items-center gap-3 rounded-[4px] border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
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
                <Panel defaultSize="46%" minSize="28%">
                  <Group orientation="horizontal" id="v2r-top-split">
                    <Panel defaultSize="76%" minSize="45%">
                      <SwimlaneView />
                    </Panel>
                    <Separator className="w-[3px] bg-[var(--border-subtle)] transition-colors hover:bg-[var(--accent)] focus-visible:bg-[var(--accent)] focus-visible:outline-none" />
                    <Panel defaultSize="24%" minSize={260}>
                      <ProvenancePanel />
                    </Panel>
                  </Group>
                </Panel>
                <Separator className="h-[3px] bg-[var(--border-subtle)] transition-colors hover:bg-[var(--accent)] focus-visible:bg-[var(--accent)] focus-visible:outline-none" />
                <Panel defaultSize="54%" minSize="30%">
                  <Workbench />
                </Panel>
              </Group>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              <SwimlaneView />
              <ProvenancePanel />
              <Workbench />
            </div>
          ))}
      </main>

      <Footer />
    </div>
  );
}
