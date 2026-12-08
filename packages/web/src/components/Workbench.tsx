import type { ReactNode } from "react";
import { useApp, type Tab } from "../store/appStore";
import { BenchPanel } from "./BenchPanel";
import { DiffView } from "./DiffView";
import { QueryLab } from "./QueryLab";
import { ReplayPanel } from "./ReplayPanel";
import { WhatIfPanel } from "./WhatIfPanel";

const RENDERERS: Record<Tab, () => ReactNode> = {
  replay: () => <ReplayPanel />,
  whatif: () => <WhatIfPanel />,
  lab: () => <QueryLab />,
  diff: () => <DiffView />,
  bench: () => <BenchPanel />,
};

/**
 * Pure active workspace viewport (tab navigation lives in the unified Top Bar).
 */
export function Workbench() {
  const { tab, index } = useApp();
  const safeTab: Tab = tab === "bench" && !index?.bench ? "replay" : tab;

  return (
    <section className="flex h-full min-h-0 flex-col bg-[var(--surface-1)]" aria-label="Workspace">
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-3">
        {RENDERERS[safeTab]()}
      </div>
    </section>
  );
}
