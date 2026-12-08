import { Tabs } from "@base-ui/react/tabs";
import { BarChart3, GitCompare, Play, Scissors, Terminal, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useApp, type Tab } from "../store/appStore";
import { BenchPanel } from "./BenchPanel";
import { DiffView } from "./DiffView";
import { QueryLab } from "./QueryLab";
import { ReplayPanel } from "./ReplayPanel";
import { WhatIfPanel } from "./WhatIfPanel";

const TABS: { id: Tab; label: string; keyHint: string; icon: LucideIcon; render: () => ReactNode }[] = [
  { id: "replay", label: "Chain Replay", keyHint: "1", icon: Play, render: () => <ReplayPanel /> },
  { id: "whatif", label: "What-If", keyHint: "2", icon: Scissors, render: () => <WhatIfPanel /> },
  { id: "lab", label: "Query Lab", keyHint: "3", icon: Terminal, render: () => <QueryLab /> },
  { id: "diff", label: "Diff", keyHint: "4", icon: GitCompare, render: () => <DiffView /> },
  { id: "bench", label: "Benchmark", keyHint: "5", icon: BarChart3, render: () => <BenchPanel /> },
];

export function Workbench() {
  const { tab, setTab, index, scenario } = useApp();
  const tabs = TABS.filter((t) => t.id !== "bench" || !!index?.bench);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  const activeWhatIfCount = scenario.cut.length + scenario.virtual_resets.length + (scenario.virtual_breaches?.length ?? 0);

  return (
    <section className="flex h-full flex-col bg-[var(--surface-0)]" aria-label="Workbench">
      <Tabs.Root value={current?.id ?? "replay"} onValueChange={(v) => setTab(v as Tab)} className="flex h-full flex-col">
        <Tabs.List className="flex h-9 shrink-0 items-center gap-0.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const isSelected = current?.id === t.id;
            return (
              <Tabs.Tab
                key={t.id}
                value={t.id}
                data-testid={`tab-${t.id}`}
                className={`inline-flex h-full items-center gap-1.5 border-b-2 px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] ${
                  isSelected
                    ? "border-[var(--accent)] font-medium text-[var(--fg-primary)]"
                    : "border-transparent text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{t.label}</span>
                {t.id === "whatif" && activeWhatIfCount > 0 && (
                  <span className="rounded-[3px] bg-emerald-500/15 px-1 font-mono text-[10px] text-emerald-300 tabular">
                    {activeWhatIfCount}
                  </span>
                )}
                <kbd className="hidden font-mono text-[9px] text-[var(--fg-muted)]/60 md:inline">{t.keyHint}</kbd>
              </Tabs.Tab>
            );
          })}
        </Tabs.List>

        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-3">
          {current?.render()}
        </div>
      </Tabs.Root>
    </section>
  );
}
