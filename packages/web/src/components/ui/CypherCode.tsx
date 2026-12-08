import { Check, Copy } from "lucide-react";
import { Fragment, useMemo, useState } from "react";

const TOKEN_RE =
  /(\/\/[^\n]*|'[^']*'|\$[A-Za-z_][A-Za-z0-9_]*|:[A-Za-z_][A-Za-z0-9_]*|\b(?:CYPHER|OPTIONAL|MATCH|CALL|SEARCH|IN|VECTOR|FULLTEXT|INDEX|FOR|LIMIT|SCORE|AS|WHERE|WITH|UNWIND|DISTINCT|RETURN|ORDER|BY|ASC|DESC|AND|OR|NOT|IS|NULL|TRUE|FALSE|NONE|ANY|ALL|EXISTS|CASE|WHEN|THEN|ELSE|END|COLLECT|COALESCE|MIN|MAX|COUNT|SIZE|RANGE)\b|\b\d+(?:\.\d+)?\b)/gi;

function tokenClass(tok: string): string {
  if (tok.startsWith("//")) return "text-slate-400 italic";
  if (tok.startsWith("'")) return "text-emerald-300";
  if (tok.startsWith("$")) return "text-amber-300";
  if (tok.startsWith(":")) return "text-teal-300";
  if (/^\d/.test(tok)) return "text-amber-200";
  return "text-slate-100 font-semibold";
}

function highlightCypher(code: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let idx = 0;
  TOKEN_RE.lastIndex = 0;
  for (const m of code.matchAll(TOKEN_RE)) {
    const start = m.index ?? 0;
    if (start > last) {
      parts.push(<Fragment key={`t-${idx++}`}>{code.slice(last, start)}</Fragment>);
    }
    const val = m[0];
    parts.push(
      <span key={`k-${idx++}`} className={tokenClass(val)}>
        {val}
      </span>,
    );
    last = start + val.length;
  }
  if (last < code.length) {
    parts.push(<Fragment key={`t-${idx++}`}>{code.slice(last)}</Fragment>);
  }
  return parts;
}

export function CypherCode({ code, className = "", maxHeightClass = "max-h-56" }: { code: string; className?: string; maxHeightClass?: string }) {
  const [copied, setCopied] = useState(false);
  const nodes = useMemo(() => highlightCypher(code), [code]);

  const onCopy = (): void => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <div className={`relative rounded-[6px] border border-[var(--code-border)] bg-[var(--code-bg)] ${className}`}>
      <button
        type="button"
        onClick={onCopy}
        aria-label="Copy Cypher query"
        className="absolute top-1.5 right-1.5 z-10 inline-flex h-6 items-center gap-1 rounded-[4px] border border-slate-700 bg-slate-800 px-2 text-[11px] font-medium text-slate-200 transition-[background-color,border-color,color] hover:border-slate-500 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre className={`${maxHeightClass} overflow-auto p-2.5 pr-20 font-mono text-[11px] leading-relaxed text-slate-300`} translate="no">
        {nodes}
      </pre>
    </div>
  );
}
