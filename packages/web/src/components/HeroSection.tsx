import { ArrowDown, Check, Copy } from "lucide-react";
import { useState } from "react";
import { fmtBytes } from "../lib/time";
import { useApp } from "../store/appStore";
import { HeroCompressionFigure } from "./HeroCompressionFigure";

const CLI_CMD = "video2relate compile surgery.mp4 --out scene.rl";

export function HeroSection({ onJumpToViewer, onJumpToBench }: { onJumpToViewer: () => void; onJumpToBench: () => void }) {
  const { index, benchSummary, cartridge } = useApp();
  const [copied, setCopied] = useState(false);

  const m = cartridge?.manifest;
  const ratio = m?.compression_ratio;
  const ratioText = ratio !== null && ratio !== undefined ? `${Math.round(ratio)}×` : "23×";
  const rlBytes = m?.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "11.5 MB";

  const copyCli = (): void => {
    void navigator.clipboard?.writeText(CLI_CMD).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <section className="mx-auto w-full max-w-[1320px] px-5 pt-10 pb-10 lg:px-8 lg:pt-12 lg:pb-14">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.96fr)_minmax(0,1.16fr)] lg:gap-12">
        <div className="animate-fade-up space-y-5">
          <div className="space-y-3.5">
            <h1 className="font-editorial text-[40px] leading-[1.05] font-normal tracking-[-0.02em] text-[var(--fg-primary)] sm:text-[52px]">
              Turn hours of video into a single <code className="font-mono text-[0.78em] font-medium text-[var(--accent)]">.rl</code> graph.
            </h1>
            <p className="max-w-[48ch] text-[15.5px] leading-[1.55] text-[var(--fg-secondary)]">
              Compile multi-camera video once into a local <strong className="font-semibold text-[var(--fg-primary)]">Relate by Neo4j</strong>{" "}
              file — <span className="tabular font-medium text-[var(--fg-primary)]">{ratioText} smaller</span>, queryable in milliseconds by Claude
              Code, Cursor, MCP, or this browser.
            </p>
          </div>

          <div className="flex max-w-[500px] items-center justify-between gap-3 rounded-[7px] border border-[var(--border-default)] bg-[var(--surface-1)] px-3.5 py-2.5">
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

          <div className="flex flex-wrap items-center gap-5 pt-0.5">
            <button
              type="button"
              onClick={onJumpToViewer}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[6px] bg-[var(--fg-primary)] px-4 text-[13.5px] font-medium text-white transition-transform duration-150 hover:-translate-y-px hover:bg-[#232730] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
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
                {benchSummary ? `${benchSummary.relateAcc} vs ${benchSummary.llmAcc} Video-LLM` : "12-question benchmark"}
              </button>
            )}
          </div>

          {/* Crisp 3-figure measured proof bar (zero marketing fluff) */}
          <dl className="grid max-w-[500px] grid-cols-3 gap-4 border-t border-[var(--border-subtle)] pt-4">
            <div>
              <dt className="text-[11px] text-[var(--fg-muted)]">Portable file</dt>
              <dd className="font-mono text-[14px] font-semibold text-[var(--fg-primary)] tabular">{rlBytes}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--fg-muted)]">Query accuracy</dt>
              <dd className="font-mono text-[14px] font-semibold text-[#1f5c3b] tabular">{benchSummary?.relateAcc ?? "100.0%"}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--fg-muted)]">Median query</dt>
              <dd className="font-mono text-[14px] font-semibold text-[var(--accent)] tabular">{benchSummary?.relateP50 ?? "4.45 ms"}</dd>
            </div>
          </dl>
        </div>

        <div className="animate-fade-up" style={{ animationDelay: "90ms" }}>
          <HeroCompressionFigure />
        </div>
      </div>
    </section>
  );
}
