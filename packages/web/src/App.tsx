import { useEffect } from "react";
import { useApp } from "./store/appStore";
import { MetricsBar } from "./components/MetricsBar";
import { Headline } from "./components/Headline";
import { Footer } from "./components/Footer";
import { SwimlaneView } from "./components/SwimlaneView";
import { ProvenancePanel } from "./components/ProvenancePanel";
import { Workbench } from "./components/Workbench";
import { CartridgeSelector } from "./components/CartridgeSelector";

export function App() {
  const { status, error, init, cartridge } = useApp();
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-800 px-4 py-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xl font-bold tracking-tight">
            Video2<span className="text-red-400">Relate</span>
          </h1>
          <span className="text-xs text-slate-400">surgical video → causal graph, queried in your browser</span>
        </div>
        {cartridge && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cartridge.manifest.synthetic ? "bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/40" : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"}`}
            data-testid="cartridge-badge"
            title={cartridge.manifest.title}
          >
            {cartridge.manifest.synthetic ? "SYNTHETIC FIXTURE" : "MM-OR"} · {cartridge.id}
          </span>
        )}
        <CartridgeSelector />
        <div className="ml-auto">
          <MetricsBar />
        </div>
      </header>
      <main className="flex-1 space-y-4 px-4 py-4" data-testid="app-main" data-status={status}>
        {status === "booting" && !cartridge && (
          <div className="flex items-center gap-3 text-slate-300" data-testid="boot-loading">
            <span className="h-3 w-3 animate-ping rounded-full bg-red-400" />
            Booting Relate WASM and hydrating the cartridge…
          </div>
        )}
        {status === "error" && (
          <div role="alert" className="rounded-lg border border-red-800 bg-red-950/50 p-4 text-red-200" data-testid="boot-error">
            <b>Could not load the cartridge.</b> {error}
          </div>
        )}
        {cartridge && (
          <>
            <Headline />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <SwimlaneView />
              <ProvenancePanel />
            </div>
            <Workbench />
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
