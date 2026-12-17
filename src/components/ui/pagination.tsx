import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  pageSize,
  total,
  basePath,
  params = {},
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  params?: Record<string, string | undefined>;
  className?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const hrefFor = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "" && k !== "page") sp.set(k, v);
    }
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  const pages: Array<number | "…"> = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 3) pages.push("…");
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 2) pages.push("…");
    pages.push(totalPages);
  }

  return (
    <div className={cn("flex flex-col items-center justify-between gap-3 px-4 py-3 sm:flex-row", className)}>
      <p className="text-[0.74rem] text-ink-mute">
        Showing <span className="num font-semibold text-ink-soft">{from}–{to}</span> of{" "}
        <span className="num font-semibold text-ink-soft">{total}</span>
      </p>
      <div className="flex items-center gap-1">
        <Link
          href={hrefFor(Math.max(1, page - 1))}
          aria-disabled={page <= 1}
          tabIndex={page <= 1 ? -1 : undefined}
          className={cn(
            "grid size-8 place-items-center rounded-lg border border-line bg-surface text-ink-soft transition-colors hover:border-line-strong hover:text-ink",
            page <= 1 && "pointer-events-none opacity-40",
          )}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
        </Link>
        {pages.map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1 text-[0.76rem] text-ink-mute">
              …
            </span>
          ) : (
            <Link
              key={p}
              href={hrefFor(p)}
              className={cn(
                "num grid h-8 min-w-8 place-items-center rounded-lg px-2 text-[0.78rem] font-medium transition-colors",
                p === page
                  ? "bg-oxblood text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset]"
                  : "text-ink-soft hover:bg-surface-2 hover:text-ink",
              )}
              aria-current={p === page ? "page" : undefined}
            >
              {p}
            </Link>
          ),
        )}
        <Link
          href={hrefFor(Math.min(totalPages, page + 1))}
          aria-disabled={page >= totalPages}
          tabIndex={page >= totalPages ? -1 : undefined}
          className={cn(
            "grid size-8 place-items-center rounded-lg border border-line bg-surface text-ink-soft transition-colors hover:border-line-strong hover:text-ink",
            page >= totalPages && "pointer-events-none opacity-40",
          )}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}

export function parsePage(value: string | undefined) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}
