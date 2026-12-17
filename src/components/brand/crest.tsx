import { cn } from "@/lib/utils";

/** Engraved-seal monogram used across the brand surfaces. */
export function Crest({ className }: { className?: string }) {
  const ticks = Array.from({ length: 32 }, (_, i) => (i * 360) / 32);
  return (
    <svg viewBox="0 0 48 48" className={cn("shrink-0", className)} fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="22.25" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="24" cy="24" r="19.1" stroke="currentColor" strokeWidth="0.6" opacity="0.55" />
      {ticks.map((deg) => (
        <line
          key={deg}
          x1="24"
          y1="2.9"
          x2="24"
          y2="5.1"
          stroke="currentColor"
          strokeWidth="0.75"
          opacity={deg % 90 === 0 ? 0.95 : 0.55}
          transform={`rotate(${deg} 24 24)`}
        />
      ))}
      <text
        x="24"
        y="31.4"
        textAnchor="middle"
        fontFamily="'Fraunces Variable', Fraunces, Georgia, serif"
        fontSize="22"
        fontWeight="600"
        fill="currentColor"
      >
        A
      </text>
    </svg>
  );
}

export function Wordmark({
  className,
  tone = "dark",
  sub = "Jewellery ERP",
}: {
  className?: string;
  tone?: "dark" | "light";
  sub?: string | null;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Crest className={cn("size-10", tone === "light" ? "text-[#e2c182]" : "text-brass-deep")} />
      <div className="leading-none">
        <div
          className={cn(
            "font-display text-[1.55rem] font-semibold tracking-[0.02em]",
            tone === "light" ? "text-[#fbf4e6]" : "text-ink",
          )}
        >
          Aurum
        </div>
        {sub ? (
          <div
            className={cn(
              "mt-1 text-[0.6rem] font-semibold uppercase tracking-[0.28em]",
              tone === "light" ? "text-[#d8b982]/85" : "text-brass-deep",
            )}
          >
            {sub}
          </div>
        ) : null}
      </div>
    </div>
  );
}
