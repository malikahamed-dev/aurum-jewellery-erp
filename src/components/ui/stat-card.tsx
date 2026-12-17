import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  delta,
  icon: Icon,
  accent = "oxblood",
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  delta?: { value: string; direction: "up" | "down" | "flat"; good?: boolean };
  icon?: LucideIcon;
  accent?: "oxblood" | "brass" | "moss" | "slate" | "ochre";
  className?: string;
}) {
  const accentMap = {
    oxblood: "bg-oxblood-soft text-oxblood border-oxblood-line/60",
    brass: "bg-brass-soft text-brass-deep border-brass-line/70",
    moss: "bg-moss-soft text-moss border-moss-line/70",
    slate: "bg-slateblue-soft text-slateblue border-slateblue-line/70",
    ochre: "bg-ochre-soft text-ochre border-ochre-line/70",
  } as const;
  const good = delta?.good ?? delta?.direction === "up";
  return (
    <div className={cn("card relative overflow-hidden p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.13em] text-ink-mute">{label}</p>
        {Icon ? (
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border", accentMap[accent])}>
            <Icon className="size-4" />
          </span>
        ) : null}
      </div>
      <p className="kpi-value mt-2.5 text-[1.7rem] sm:text-[1.9rem]">{value}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        {delta ? (
          <span
            className={cn(
              "num inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.68rem] font-semibold",
              delta.direction === "flat"
                ? "bg-surface-2 text-ink-mute"
                : good
                  ? "bg-moss-soft text-moss"
                  : "bg-crimson-soft text-crimson",
            )}
          >
            {delta.direction === "up" ? <ArrowUpRight className="size-3" /> : delta.direction === "down" ? <ArrowDownRight className="size-3" /> : null}
            {delta.value}
          </span>
        ) : null}
        {hint ? <span className="text-[0.72rem] leading-snug text-ink-mute">{hint}</span> : null}
      </div>
    </div>
  );
}
