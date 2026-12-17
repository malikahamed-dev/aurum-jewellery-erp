import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import type { RateQuote } from "@/services/rates";
import { formatINR, cn } from "@/lib/utils";

function RateChip({ quote, compact = false }: { quote: RateQuote; compact?: boolean }) {
  const up = quote.changeAbs > 0;
  const down = quote.changeAbs < 0;
  return (
    <div className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1", compact ? "" : "hover:bg-surface-2/70")}>
      <span className="flex size-6 items-center justify-center rounded-md bg-brass-soft text-brass-deep">
        {up ? <TrendingUp className="size-3.5" /> : down ? <TrendingDown className="size-3.5" /> : <Minus className="size-3.5" />}
      </span>
      <span className="leading-tight">
        <span className="block text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">{quote.label}</span>
        <span className="num block text-[0.8rem] font-semibold text-ink">
          {formatINR(quote.ratePerGram, { decimals: 0 })}
          <span className="text-[0.65rem] font-normal text-ink-mute">/g</span>
        </span>
      </span>
      <span
        className={cn(
          "num ml-1 rounded-full px-1.5 py-0.5 text-[0.62rem] font-semibold",
          up ? "bg-moss-soft text-moss" : down ? "bg-crimson-soft text-crimson" : "bg-surface-2 text-ink-mute",
        )}
      >
        {up ? "▲" : down ? "▼" : "•"} {Math.abs(quote.changePct).toFixed(2)}%
      </span>
    </div>
  );
}

export function RateTicker({ rates }: { rates: RateQuote[] }) {
  if (!rates.length) return null;
  return (
    <div className="hidden items-center divide-x divide-line/80 rounded-xl border border-line bg-surface/70 px-1 py-1 xl:flex">
      {rates.map((q) => (
        <div key={`${q.metalType}-${q.purity}`} className="px-0.5">
          <RateChip quote={q} />
        </div>
      ))}
    </div>
  );
}

export function RateStrip({ rates }: { rates: RateQuote[] }) {
  if (!rates.length) return null;
  return (
    <div className="no-print scroll-slim flex items-center gap-1 overflow-x-auto border-b border-line bg-surface/60 px-4 py-1.5 xl:hidden">
      {rates.map((q) => (
        <div key={`${q.metalType}-${q.purity}`} className="shrink-0">
          <RateChip quote={q} compact />
        </div>
      ))}
    </div>
  );
}
