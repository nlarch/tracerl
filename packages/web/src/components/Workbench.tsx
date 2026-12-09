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

export function Workbench() {
  const { tab, index } = useApp();
  const safeTab: Tab = tab === "bench" && !index?.bench ? "replay" : tab;

  return (
    <section className="bg-[var(--surface-1)]" aria-label="Live .rl workspace">
      <div role="tabpanel" key={safeTab} className="animate-tab-reveal p-5">
        {RENDERERS[safeTab]()}
      </div>
    </section>
  );
}
