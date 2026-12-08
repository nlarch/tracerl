export function Footer() {
  return (
    <footer
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-1.5 text-[11px] text-[var(--fg-muted)]"
      data-testid="footer"
    >
      <span>
        <span className="font-semibold text-amber-800">Research prototype — not a medical device.</span> Outputs are machine-perceived from video and
        must not be used for clinical decisions.
      </span>
      <span>
        Dataset: MM-OR (Özsoy et al., CVPR 2025, no GT graphs) · Synthetic <code className="font-mono text-[var(--fg-secondary)]">toy-or</code> · Relate
        v1.5.0 WASM offline
      </span>
    </footer>
  );
}
