import { useApp } from "../store/appStore";

export function CartridgeSelector() {
  const { index, cartridge, switchCartridge, status } = useApp();
  if (!index) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-slate-400">
      Cartridge
      <select
        className="rounded bg-slate-800 px-2 py-1 font-mono text-slate-100 ring-1 ring-slate-700 focus-visible:outline focus-visible:outline-sky-400"
        value={cartridge?.id ?? index.default}
        disabled={status === "booting"}
        onChange={(e) => void switchCartridge(e.target.value)}
        data-testid="cartridge-select"
      >
        {index.cartridges.map((c) => (
          <option key={c.id} value={c.id} disabled={!c.path}>
            {c.label}
            {c.path ? "" : " — pending backend"}
          </option>
        ))}
      </select>
    </label>
  );
}
