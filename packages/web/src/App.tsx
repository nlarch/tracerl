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
    <div className="flex min-h-full flex-col bg-[#080b10] text-slate-100">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-800/80 bg-[#0a0e15] px-5 py-2.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-lg font-semibold tracking-tight text-slate-100">
            Video2<span className="text-red-400">Relate</span>
          </h1>
          <span className="hidden text-xs text-slate-500 md:inline">Surgical Black Box · Local Causal Memory</span>
        </div>
        {cartridge && (
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
              cartridge.manifest.synthetic
                ? "border-slate-700 bg-slate-900 text-slate-300"
                : "border-teal-500/30 bg-teal-500/10 text-teal-300"
            }`}
            data-testid="cartridge-badge"
            title={cartridge.manifest.title}
          >
            {cartridge.manifest.synthetic ? "SYNTHETIC" : "MM-OR"} · {cartridge.id}
          </span>
        )}
        <CartridgeSelector />
        <div className="ml-auto">
          <MetricsBar />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 px-5 py-4" data-testid="app-main" data-status={status}>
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
