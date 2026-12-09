import { ArrowDown, Check, Copy } from "lucide-react";
import { useState } from "react";
import { useApp } from "../store/appStore";
import { HeroCompressionFigure } from "./HeroCompressionFigure";

const CLI_CMD = "video2relate compile surgery.mp4 --out scene.rl";

export function HeroSection({ onJumpToViewer, onJumpToBench }: { onJumpToViewer: () => void; onJumpToBench: () => void }) {
  const { index, benchSummary, cartridge } = useApp();
  const [copied, setCopied] = useState(false);

  const ratio = cartridge?.manifest.compression_ratio;
  const ratioText = ratio !== null && ratio !== undefined ? `${Math.round(ratio)}×` : "23×";

  const copyCli = (): void => {
    void navigator.clipboard?.writeText(CLI_CMD).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <section className="mx-auto w-full max-w-[1320px] px-5 pt-10 pb-12 lg:px-8 lg:pt-14 lg:pb-16">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1.12fr)] lg:gap-12">
        <div className="space-y-6">
          <div className="space-y-4">
            <h1 className="font-editorial text-[40px] leading-[1.06] font-normal tracking-[-0.02em] text-[var(--fg-primary)] sm:text-[52px]">
              Turn hours of video into a single <code className="font-mono text-[0.78em] font-medium text-[var(--accent)]">.rl</code> graph.
            </h1>
            <p className="max-w-[54ch] text-[16px] leading-[1.6] text-[var(--fg-secondary)]">
              <strong className="font-semibold text-[var(--fg-primary)]">video2relate</strong> is a compilation method for{" "}
              <strong className="font-semibold text-[var(--fg-primary)]">Relate by Neo4j</strong>. Multi-camera footage becomes a local, single-file
              causal graph — <span className="tabular font-medium text-[var(--fg-primary)]">{ratioText} smaller</span> than the raw{" "}
              <code className="font-mono text-[0.9em]">.mp4</code> — that Claude Code, Cursor, MCP agents, or this browser query directly in Cypher 25.
            </p>
          </div>

          {/* One clean CLI primitive line */}
          <div className="flex max-w-[520px] items-center justify-between gap-3 rounded-[7px] border border-[var(--border-default)] bg-[var(--surface-1)] px-3.5 py-2.5">
            <code className="overflow-x-auto font-mono text-[12.5px] whitespace-nowrap text-[var(--fg-primary)]">
              <span className="mr-2 text-[var(--fg-muted)] select-none">$</span>
              {CLI_CMD}
            </code>
            <button
              type="button"
              onClick={copyCli}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]"
              aria-label="Copy compile command"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#2e7d52]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>

          {/* Primary actions */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={onJumpToViewer}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[6px] bg-[var(--fg-primary)] px-4 text-[13.5px] font-medium text-white transition-colors hover:bg-[#232730] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <span>Inspect live .rl viewer</span>
              <ArrowDown className="h-4 w-4" />
            </button>

            {index?.bench && (
              <button
                type="button"
                onClick={onJumpToBench}
                className="cursor-pointer border-b border-[var(--fg-primary)] pb-0.5 text-[13.5px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {benchSummary
                  ? `Benchmark: ${benchSummary.relateAcc} vs ${benchSummary.llmAcc} Video-LLM`
                  : "See 12-question benchmark"}
              </button>
            )}
          </div>
        </div>

        <div>
          <HeroCompressionFigure />
        </div>
      </div>
    </section>
  );
}
