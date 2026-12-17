import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser, getActiveLocation, getAllowedLocations, can, getSessionUser } from "@/lib/auth";
import { buildNav } from "@/lib/nav";
import { financialYear, formatDate } from "@/lib/utils";
import { getLatestRates } from "@/services/rates";
import { prisma } from "@/lib/prisma";
import { Wordmark } from "@/components/brand/crest";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { LocationSwitcher } from "@/components/layout/location-switcher";
import { UserMenu } from "@/components/layout/user-menu";
import { RateTicker, RateStrip } from "@/components/layout/rate-ticker";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [active, locations, rates] = await Promise.all([
    getActiveLocation(user, { allowAll: true }),
    getAllowedLocations(user),
    getLatestRates(),
  ]);
  const activeId = active.mode === "single" ? active.location.id : null;

  const [pendingTransfers, openPurchases] = await Promise.all([
    can(user, "transfer.view")
      ? prisma.stockTransfer.count({
          where: {
            status: { in: ["REQUESTED", "ALLOCATED", "DISPATCHED", "PARTIALLY_RECEIVED"] },
            ...(activeId
              ? {
                  OR: [
                    { fromLocationId: activeId, status: { in: ["REQUESTED", "ALLOCATED"] as const } },
                    { toLocationId: activeId, status: { in: ["DISPATCHED", "PARTIALLY_RECEIVED"] as const } },
                  ],
                }
              : {}),
          },
        })
      : Promise.resolve(0),
    can(user, "purchase.view")
      ? prisma.purchaseOrder.count({
          where: {
            status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] },
            ...(activeId ? { locationId: activeId } : {}),
          },
        })
      : Promise.resolve(0),
  ]);

  const sections = buildNav(user.permissions, { transfers: pendingTransfers, purchases: openPurchases });
  const fy = financialYear();
  const today = formatDate(new Date(), "EEE, dd MMM yyyy");

  return (
    <div className="min-h-screen">
      {/* ── Desktop sidebar ─────────────────────────────────── */}
      <aside className="no-print paper-grain fixed inset-y-0 left-0 z-40 hidden w-[16.5rem] flex-col overflow-hidden bg-espresso text-[#f7efdf] lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(500px 340px at 0% 0%, rgba(179,138,74,0.2), transparent 65%), radial-gradient(460px 420px at 100% 100%, rgba(108,31,44,0.45), transparent 70%)",
          }}
        />
        <div className="relative flex h-16 items-center border-b border-white/[0.07] px-5">
          <Link href="/dashboard" aria-label="Aurum dashboard">
            <Wordmark tone="light" />
          </Link>
        </div>

        <div className="scroll-slim relative flex-1 overflow-y-auto px-3.5 py-5">
          <SidebarNav sections={sections} />
        </div>

        <div className="relative border-t border-white/[0.07] p-3.5">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3.5 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-[#d8b982]/80">Financial year</span>
              <span className="flex items-center gap-1.5 text-[0.62rem] font-medium text-[#b9d6c4]">
                <span className="size-1.5 rounded-full bg-[#7fbf9a] shadow-[0_0_0_3px_rgba(127,191,154,0.15)]" />
                Ledger live
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-display text-[1.3rem] font-medium tracking-tight text-[#fbf4e6]">{fy}</span>
              <span className="text-[0.68rem] text-[#d9c9b1]/60">1 Apr – 31 Mar</span>
            </div>
          </div>
          <p className="mt-3 px-1 text-[0.64rem] leading-relaxed text-[#d9c9b1]/45">
            {user.name} · {user.role.name}
          </p>
        </div>
      </aside>

      {/* ── Main column ─────────────────────────────────────── */}
      <div className="lg:pl-[16.5rem]">
        <header className="no-print sticky top-0 z-30 border-b border-line bg-parchment/88 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <MobileNav sections={sections} fy={fy} />
            <LocationSwitcher active={active} locations={locations} allLocations={user.allLocations} />

            <div className="ml-auto hidden items-center gap-3 xl:flex">
              <RateTicker rates={rates} />
            </div>

            <div className="ml-auto flex items-center gap-1.5 xl:ml-2">
              {can(user, "pos.use") ? (
                <Link
                  href="/pos"
                  className="hidden h-10 items-center gap-1.5 rounded-xl bg-oxblood px-3.5 text-[0.8rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-all hover:bg-oxblood-deep sm:inline-flex"
                >
                  <Plus className="size-4" />
                  New sale
                </Link>
              ) : null}
              <UserMenu user={user} />
            </div>
          </div>
          <RateStrip rates={rates} />
        </header>

        <main className="mx-auto w-full max-w-[92rem] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>

        <footer className="no-print mx-auto flex w-full max-w-[92rem] flex-col gap-1 px-4 pb-8 pt-2 text-[0.7rem] text-ink-mute sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} Aurum Jewels Pvt. Ltd. · Every gram accounted for.</span>
          <span className="num">{today}</span>
        </footer>
      </div>
    </div>
  );
}
