import type { ReactNode } from "react";
import { useApp, type Tab } from "../store/appStore";
import { QueryLab } from "./QueryLab";
import { ReplayPanel } from "./ReplayPanel";
import { WhatIfPanel } from "./WhatIfPanel";
import { DiffView } from "./DiffView";

const TABS: { id: Tab; label: string; hint: string; render: () => ReactNode }[] = [
  { id: "replay", label: "Chain Replay", hint: "step through the contamination", render: () => <ReplayPanel /> },
  { id: "whatif", label: "What-If", hint: "cut a link, save entities", render: () => <WhatIfPanel /> },
  { id: "lab", label: "Query Lab", hint: "Q0–Q3 in one click", render: () => <QueryLab /> },
  { id: "diff", label: "Diff", hint: "Q5 across surgeries", render: () => <DiffView /> },
];

export function Workbench() {
  const { tab, setTab } = useApp();
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/40" aria-label="Workbench">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-slate-800 px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={current?.id === t.id}
            onClick={() => setTab(t.id)}
            data-testid={`tab-${t.id}`}
            className={`rounded-t-md px-3 py-1.5 text-sm transition ${
              current?.id === t.id ? "bg-slate-800 font-semibold text-slate-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
            <span className="ml-2 hidden text-[10px] text-slate-500 md:inline">{t.hint}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" className="p-3">
        {current?.render()}
      </div>
    </section>
  );
}
