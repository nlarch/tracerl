import { Check, Copy } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Button } from "./Button";

const TOKEN_RE =
  /(\/\/[^\n]*|'[^']*'|\$[A-Za-z_][A-Za-z0-9_]*|:[A-Za-z_][A-Za-z0-9_]*|\b(?:CYPHER|OPTIONAL|MATCH|CALL|SEARCH|IN|VECTOR|FULLTEXT|INDEX|FOR|LIMIT|SCORE|AS|WHERE|WITH|UNWIND|DISTINCT|RETURN|ORDER|BY|ASC|DESC|AND|OR|NOT|IS|NULL|TRUE|FALSE|NONE|ANY|ALL|EXISTS|CASE|WHEN|THEN|ELSE|END|COLLECT|COALESCE|MIN|MAX|COUNT|SIZE|RANGE)\b|\b\d+(?:\.\d+)?\b)/gi;

function tokenClass(tok: string): string {
  if (tok.startsWith("//")) return "text-[var(--fg-muted)] italic";
  if (tok.startsWith("'")) return "text-emerald-300";
  if (tok.startsWith("$")) return "text-amber-300";
  if (tok.startsWith(":")) return "text-sky-300";
  if (/^\d/.test(tok)) return "text-amber-200";
  return "text-zinc-100 font-semibold";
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

export function CypherCode({ code, className = "" }: { code: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const nodes = useMemo(() => highlightCypher(code), [code]);

  const onCopy = (): void => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <div className={`relative rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-0)] ${className}`}>
      <Button
        size="xs"
        variant="ghost"
        onClick={onCopy}
        className="absolute top-1.5 right-1.5 z-10 border border-[var(--border-subtle)] bg-[var(--surface-1)]"
        aria-label="Copy Cypher query"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </Button>
      <pre className="max-h-56 overflow-auto p-2.5 pr-20 font-mono text-[11px] leading-relaxed text-[var(--fg-secondary)]">
        {nodes}
      </pre>
    </div>
  );
}
