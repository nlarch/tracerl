export function Footer() {
  return (
    <footer className="mt-16 border-t border-[var(--border-subtle)] bg-[var(--surface-0)]" data-testid="footer">
      <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-6 text-[12px] text-[var(--fg-muted)] lg:px-8">
        <span>
          <strong className="font-semibold text-[var(--fg-primary)]">Research prototype — not a medical device.</strong> Outputs are machine-perceived
          from video and must not be used for clinical decisions.
        </span>
        <span>
          Dataset: MM-OR (Özsoy et al., CVPR 2025, no GT graphs) · Synthetic <code className="font-mono text-[var(--fg-primary)]">toy-or</code> · Relate
          by Neo4j v1.5.0 WASM offline
        </span>
      </div>
    </footer>
  );
}
