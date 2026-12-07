export function Footer() {
  return (
    <footer className="border-t border-slate-800 px-4 py-3 text-[11px] leading-relaxed text-slate-400" data-testid="footer">
      <p>
        <span className="font-semibold text-amber-300">Research prototype — not a medical device.</span> Outputs are
        machine-perceived from video and must not be used for clinical or infection-control decisions.
      </p>
      <p>
        Source videos: MM-OR — Özsoy et al., “MM-OR: A Large Multimodal Operating Room Dataset for Semantic Understanding
        of High-Intensity Surgical Environments”, CVPR 2025. MM-OR ground-truth scene graphs are never used. Synthetic
        <code className="mx-1 text-slate-300">toy-or</code> cartridges are hand-made fixtures. Graph engine: Relate v1.5.0
        (WASM, in-browser, no server, no API key).
      </p>
    </footer>
  );
}
