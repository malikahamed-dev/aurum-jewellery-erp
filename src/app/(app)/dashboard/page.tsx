import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BadgeIndianRupee,
  Boxes,
  CalendarDays,
  CircleDollarSign,
  Coins,
  Gem,
  PackageCheck,
  ReceiptText,
  Scale,
  Sparkles,
  TrendingUp,
  Truck,
} from "lucide-react";
import {
  eachDayOfInterval,
  format,
  isSameDay,
  startOfDay,
  startOfMonth,
  subDays,
} from "date-fns";
import { Prisma } from "@prisma/client";
import { requirePermission, can, getActiveLocation } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatWeight, formatDate, formatDateTime, timeAgo, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { PieceArt } from "@/components/piece-art";
import { SalesTrendChart, CategoryMixChart, type TrendPoint, type MixSlice } from "@/components/dashboard/charts";

export const metadata = { title: "Dashboard" };

const D = (v: Prisma.Decimal | string | number | null | undefined) => toNumber(v ?? 0);

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function bucketTone(status: string) {
  if (status === "REQUESTED" || status === "ALLOCATED" || status === "ORDERED") return "ochre";
  if (status === "DISPATCHED" || status === "PARTIALLY_RECEIVED" || status === "PARTIALLY_PAID") return "slate";
  if (status === "QUOTATION") return "brass";
  return "neutral";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const [user, params] = await Promise.all([requirePermission("dashboard.view"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: true });
  const activeId = active.mode === "single" ? active.location.id : null;
  const scope = activeId ? { locationId: activeId } : {};

  const now = new Date();
  const todayStart = startOfDay(now);
  const yesterdayStart = subDays(todayStart, 1);
  const monthStart = startOfMonth(now);
  const trendStart = startOfDay(subDays(now, 13));
  const mixStart = startOfDay(subDays(now, 29));

  const [
    invoices,
    lines,
    returns,
    openInvoices,
    balances,
    pendingTransfers,
    openPurchases,
    lowStockRaw,
    variants,
    recentAudit,
    locations,
  ] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { ...scope, status: { not: "CANCELLED" }, businessDate: { gte: trendStart } },
      select: { id: true, businessDate: true, channel: true, grandTotal: true, status: true },
    }),
    prisma.salesInvoiceLine.findMany({
      where: {
        invoice: { ...scope, status: { not: "CANCELLED" }, businessDate: { gte: mixStart } },
      },
      select: {
        quantity: true,
        lineTotal: true,
        invoice: { select: { channel: true, locationId: true } },
        stockObject: {
          select: {
            item: {
              select: {
                itemCode: true,
                imageKey: true,
                variant: { select: { design: { select: { name: true, imageKey: true, category: { select: { name: true } } } } } },
              },
            },
          },
        },
      },
    }),
    prisma.salesReturn.findMany({
      where: { ...scope, createdAt: { gte: trendStart } },
      select: { createdAt: true, totalAmount: true },
    }),
    prisma.salesInvoice.findMany({
      where: { ...scope, status: { not: "CANCELLED" } },
      select: {
        id: true,
        invoiceNo: true,
        channel: true,
        customerName: true,
        businessDate: true,
        grandTotal: true,
        amountPaid: true,
        creditTotal: true,
        party: { select: { name: true } },
      },
    }),
    prisma.stockBalance.findMany({
      where: {
        ...(activeId ? { locationId: activeId } : {}),
        bucket: { in: ["AVAILABLE", "RESERVED", "IN_TRANSIT", "QUARANTINE"] },
        stockObject: { kind: "PIECE" },
      },
      select: {
        quantity: true,
        bucket: true,
        netWeight: true,
        stockObject: {
          select: {
            item: { select: { totalCost: true, metalType: true, purity: true } },
          },
        },
      },
    }),
    prisma.stockTransfer.findMany({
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
      include: {
        lines: { select: { id: true } },
        fromLocation: { select: { code: true, name: true } },
        toLocation: { select: { code: true, name: true } },
      },
      orderBy: { requestedAt: "desc" },
      take: 5,
    }),
    prisma.purchaseOrder.findMany({
      where: { ...scope, status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } },
      include: { supplier: { select: { name: true } } },
      orderBy: { expectedDate: "asc" },
      take: 4,
    }),
    prisma.inventoryItem.groupBy({
      by: ["variantId"],
      where: {
        lifecycleStatus: "IN_STOCK",
        stockObject: {
          balances: {
            some: { bucket: "AVAILABLE", quantity: { gt: 0 }, ...(activeId ? { locationId: activeId } : {}) },
          },
        },
      },
      _count: { _all: true },
    }),
    prisma.productVariant.findMany({
      where: { isActive: true },
      include: { design: { select: { name: true, imageKey: true, category: { select: { name: true } } } } },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 9,
      ...(activeId ? { where: { OR: [{ locationId: activeId }, { locationId: null }] } } : {}),
    }),
    prisma.location.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const locationName = new Map(locations.map((l) => [l.id, l.name]));

  // ── Sales metrics ──────────────────────────────────────────────
  const sumWhere = (from: Date, to?: Date, channel?: "RETAIL" | "WHOLESALE") =>
    invoices
      .filter((i) => i.businessDate >= from && (!to || i.businessDate < to) && (!channel || i.channel === channel))
      .reduce((s, i) => s + D(i.grandTotal), 0);

  const todayGross = sumWhere(todayStart);
  const yesterdayGross = sumWhere(yesterdayStart, todayStart);
  const todayReturns = returns.filter((r) => r.createdAt >= todayStart).reduce((s, r) => s + D(r.totalAmount), 0);
  const todaySales = todayGross - todayReturns;
  const mtdSales = invoices.filter((i) => i.businessDate >= monthStart).reduce((s, i) => s + D(i.grandTotal), 0);
  const mtdReturns = returns.filter((r) => r.createdAt >= monthStart).reduce((s, r) => s + D(r.totalAmount), 0);
  const monthNet = mtdSales - mtdReturns;

  const todayDeltaPct = yesterdayGross > 0 ? ((todayGross - yesterdayGross) / yesterdayGross) * 100 : todayGross > 0 ? 100 : 0;

  const open = openInvoices
    .map((i) => ({ ...i, balance: D(i.grandTotal) - D(i.amountPaid) - D(i.creditTotal) }))
    .filter((i) => i.balance > 0.5)
    .sort((a, b) => b.balance - a.balance);
  const receivables = open.reduce((s, i) => s + i.balance, 0);
  const wholesaleDue = open.filter((i) => i.channel === "WHOLESALE").reduce((s, i) => s + i.balance, 0);

  const stockPieces = balances.filter((b) => b.bucket === "AVAILABLE").reduce((s, b) => s + D(b.quantity), 0);
  const reservedPieces = balances.filter((b) => b.bucket === "RESERVED").reduce((s, b) => s + D(b.quantity), 0);
  const transitPieces = balances.filter((b) => b.bucket === "IN_TRANSIT").reduce((s, b) => s + D(b.quantity), 0);
  const quarantinePieces = balances.filter((b) => b.bucket === "QUARANTINE").reduce((s, b) => s + D(b.quantity), 0);
  const stockValue = balances.reduce((s, b) => s + D(b.quantity) * D(b.stockObject.item?.totalCost), 0);
  const goldWeight = balances
    .filter((b) => b.bucket === "AVAILABLE" && b.stockObject.item?.metalType === "GOLD")
    .reduce((s, b) => s + D(b.netWeight), 0);
  const silverWeight = balances
    .filter((b) => b.bucket === "AVAILABLE" && b.stockObject.item?.metalType === "SILVER")
    .reduce((s, b) => s + D(b.netWeight), 0);
  const canSeeCost = can(user, "inventory.cost");

  // ── Trend ──────────────────────────────────────────────────────
  const days = eachDayOfInterval({ start: trendStart, end: todayStart });
  const trend: TrendPoint[] = days.map((d) => {
    const dayInvoices = invoices.filter((i) => isSameDay(i.businessDate, d));
    const retail = dayInvoices.filter((i) => i.channel === "RETAIL").reduce((s, i) => s + D(i.grandTotal), 0);
    const retailReturns = returns.filter((r) => isSameDay(r.createdAt, d)).reduce((s, r) => s + D(r.totalAmount), 0);
    const wholesale = dayInvoices.filter((i) => i.channel === "WHOLESALE").reduce((s, i) => s + D(i.grandTotal), 0);
    return {
      label: format(d, "d MMM"),
      full: format(d, "EEE, d MMM"),
      retail: Math.max(0, Math.round(retail - retailReturns)),
      wholesale: Math.round(wholesale),
    };
  });
  const fortnightTotal = trend.reduce((s, t) => s + t.retail + t.wholesale, 0);

  // ── Mix & top designs (last 30 days) ───────────────────────────
  const categoryTotals = new Map<string, number>();
  const designTotals = new Map<string, { name: string; imageKey: string | null; qty: number; revenue: number; category: string }>();
  for (const l of lines) {
    const design = l.stockObject.item?.variant.design;
    if (!design) continue;
    const amount = D(l.lineTotal);
    categoryTotals.set(design.category.name, (categoryTotals.get(design.category.name) ?? 0) + amount);
    const entry = designTotals.get(design.name) ?? {
      name: design.name,
      imageKey: design.imageKey,
      qty: 0,
      revenue: 0,
      category: design.category.name,
    };
    entry.qty += l.quantity;
    entry.revenue += amount;
    designTotals.set(design.name, entry);
  }
  const mix: MixSlice[] = [...categoryTotals.entries()]
    .map(([name, value]) => ({ name, value: Math.round(value) }))
    .sort((a, b) => b.value - a.value);
  const topDesigns = [...designTotals.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  // ── Branch performance (last 30 days) ──────────────────────────
  const branchMap = new Map<string, { revenue: number; bills: number }>();
  for (const l of lines) {
    const locId = l.invoice.locationId;
    const entry = branchMap.get(locId) ?? { revenue: 0, bills: 0 };
    entry.revenue += D(l.lineTotal);
    branchMap.set(locId, entry);
  }
  const branches = [...branchMap.entries()]
    .map(([id, v]) => ({ id, name: locationName.get(id) ?? "Location", pieces: v.bills, revenue: v.revenue }))
    .sort((a, b) => b.revenue - a.revenue);
  const branchMax = Math.max(1, ...branches.map((b) => b.revenue));

  // ── Low stock ──────────────────────────────────────────────────
  const countByVariant = new Map(lowStockRaw.map((r) => [r.variantId, r._count._all]));
  const lowStock = variants
    .map((v) => ({ ...v, available: countByVariant.get(v.id) ?? 0 }))
    .filter((v) => v.available < v.reorderLevel)
    .sort((a, b) => a.available - b.available || b.reorderLevel - a.reorderLevel)
    .slice(0, 4);

  // ── Unified attention list ─────────────────────────────────────
  type Attention = { key: string; title: string; detail: string; href: string; tag: string; tone: string };
  const attention: Attention[] = [];
  for (const t of pendingTransfers) {
    attention.push({
      key: `tr-${t.id}`,
      title: t.status === "REQUESTED" ? "Transfer awaiting approval" : t.status === "ALLOCATED" ? "Allocated transfer to dispatch" : t.status === "DISPATCHED" ? "Shipment awaiting receipt" : "Partially received transfer",
      detail: `${t.transferNo} · ${t.fromLocation.code} → ${t.toLocation.code} · ${t.lines.length} piece${t.lines.length === 1 ? "" : "s"} · ${t.status === "REQUESTED" ? "Awaiting warehouse approval" : "Action at " + (t.status === "ALLOCATED" ? t.fromLocation.code : t.toLocation.code)}`,
      href: `/transfers/${t.id}`,
      tag: t.status,
      tone: bucketTone(t.status),
    });
  }
  for (const p of openPurchases.slice(0, 2)) {
    attention.push({
      key: `po-${p.id}`,
      title: p.status === "PARTIALLY_RECEIVED" ? "Purchase order part received" : "Purchase order in transit",
      detail: `${p.orderNo} · ${p.supplier.name} · expected ${p.expectedDate ? formatDate(p.expectedDate, "d MMM") : "—"}`,
      href: `/purchases/${p.id}`,
      tag: p.status,
      tone: "brass",
    });
  }
  attention.splice(5);

  const hour = now.getHours();
  const timeGreeting = greeting();

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={`${formatDate(now, "EEEE, d MMMM yyyy")} · ${active.mode === "all" ? "All locations" : `${active.location.name} (${active.location.code})`}`}
        title={
          <>
            {timeGreeting}, <span className="italic text-oxblood">{user.name.split(" ")[0]}</span>.
          </>
        }
        description={
          active.mode === "all"
            ? "The consolidated position of the house — every counter, the vault and the wholesale desk on one page."
            : `How ${active.location.name} is trading today, and what needs the counter’s attention next.`
        }
        actions={
          <>
            {can(user, "pos.use") ? (
              <Link
                href="/pos"
                className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-colors hover:bg-oxblood-deep"
              >
                <Sparkles className="size-4" /> Open the counter
              </Link>
            ) : null}
            <Link
              href="/reports"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] border border-line-strong bg-surface px-4 text-[0.83rem] font-medium text-ink transition-colors hover:border-brass hover:bg-brass-soft/50"
            >
              View reports <ArrowRight className="size-3.5" />
            </Link>
          </>
        }
      />

      {params.denied ? (
        <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-ochre-line bg-ochre-soft px-4 py-3 text-[0.82rem] text-ochre">
          <AlertTriangle className="size-4 shrink-0" />
          You don&apos;t have access to that screen with your current role. Ask an owner to review your permissions.
        </div>
      ) : null}

      {/* ── KPI row ───────────────────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Today’s sales"
          value={formatINR(todaySales, { decimals: 0 })}
          icon={BadgeIndianRupee}
          accent="oxblood"
          delta={
            yesterdayGross > 0
              ? { value: `${Math.abs(todayDeltaPct).toFixed(1)}%`, direction: todayDeltaPct >= 0 ? "up" : "down" }
              : undefined
          }
          hint={yesterdayGross > 0 ? "vs yesterday" : "First billing day"}
        />
        <StatCard
          label="Month to date · net"
          value={formatINR(monthNet, { compact: true, decimals: 2 })}
          icon={TrendingUp}
          accent="brass"
          hint={`Since ${formatDate(monthStart, "d MMM")} · after ${formatINR(mtdReturns, { compact: true, decimals: 1 })} returns`}
        />
        <StatCard
          label="Outstanding receivables"
          value={formatINR(receivables, { compact: true, decimals: 2 })}
          icon={CircleDollarSign}
          accent="ochre"
          hint={`${open.length} open invoice${open.length === 1 ? "" : "s"} · ${formatINR(wholesaleDue, { compact: true, decimals: 1 })} wholesale`}
        />
        {canSeeCost ? (
          <StatCard
            label="Stock at cost"
            value={formatINR(stockValue, { compact: true, decimals: 2 })}
            icon={Boxes}
            accent="moss"
            hint={`${Math.round(stockPieces)} pieces available · ${formatWeight(goldWeight, "g", 1)} gold`}
          />
        ) : (
          <StatCard
            label="Pieces available"
            value={Math.round(stockPieces).toString()}
            icon={Boxes}
            accent="moss"
            hint={`${Math.round(reservedPieces)} reserved · ${Math.round(transitPieces)} in transit`}
          />
        )}
      </div>

      {/* ── Trend + attention ─────────────────────────────────── */}
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Last 14 days"
            title="Sales rhythm"
            subtitle={`${formatINR(fortnightTotal, { compact: true, decimals: 2 })} billed across retail and wholesale`}
            action={
              <div className="flex items-center gap-4 text-[0.72rem] text-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-oxblood" /> Retail
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-brass" /> Wholesale
                </span>
              </div>
            }
          />
          <CardBody className="pt-1">
            <SalesTrendChart data={trend} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line pt-3 text-[0.74rem] text-ink-mute">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5" />
                {formatDate(trendStart, "d MMM")} – {formatDate(now, "d MMM yyyy")}
              </span>
              <span>
                Daily average <span className="num font-semibold text-ink">{formatINR(fortnightTotal / 14, { decimals: 0 })}</span>
              </span>
            </div>
          </CardBody>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            eyebrow="What’s next"
            title="Needs attention"
            subtitle="Documents waiting on someone in the house"
            action={
              <Link href="/transfers" className="text-[0.74rem] font-semibold text-oxblood hover:underline">
                All transfers
              </Link>
            }
          />
          <CardBody className="flex-1 space-y-2">
            {attention.length ? (
              attention.map((a) => (
                <Link
                  key={a.key}
                  href={a.href}
                  className="group flex items-start gap-3 rounded-xl border border-transparent px-2.5 py-2.5 transition-colors hover:border-line hover:bg-surface-2/70"
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border",
                      a.tag === "DISPATCHED" || a.tag === "PARTIALLY_RECEIVED"
                        ? "border-slateblue-line bg-slateblue-soft text-slateblue"
                        : a.tag === "ALLOCATED"
                          ? "border-slateblue-line bg-slateblue-soft text-slateblue"
                          : "border-ochre-line bg-ochre-soft text-ochre",
                    )}
                  >
                    {a.key.startsWith("tr") ? <Truck className="size-4" /> : <PackageCheck className="size-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[0.82rem] font-semibold text-ink group-hover:text-oxblood">{a.title}</span>
                      <StatusBadge status={a.tag} size="sm" />
                    </span>
                    <span className="mt-0.5 block truncate text-[0.72rem] text-ink-mute">{a.detail}</span>
                  </span>
                </Link>
              ))
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
                <span className="grid size-10 place-items-center rounded-full border border-moss-line bg-moss-soft text-moss">
                  <PackageCheck className="size-5" />
                </span>
                <p className="font-display text-[1rem] text-ink">Nothing pending</p>
                <p className="max-w-[14rem] text-[0.76rem] leading-relaxed text-ink-mute">
                  Every transfer and purchase order is settled for this location.
                </p>
              </div>
            )}
          </CardBody>
          <div className="border-t border-line px-5 py-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="num text-[0.95rem] font-semibold text-ink">{Math.round(reservedPieces)}</p>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-ink-mute">Reserved</p>
              </div>
              <div className="border-x border-line">
                <p className="num text-[0.95rem] font-semibold text-ink">{Math.round(transitPieces)}</p>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-ink-mute">In transit</p>
              </div>
              <div>
                <p className="num text-[0.95rem] font-semibold text-ink">{Math.round(quarantinePieces)}</p>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-ink-mute">Quarantine</p>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* ── Mix · top designs · branches ──────────────────────── */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader eyebrow="Last 30 days" title="What the house is selling" subtitle="Share of billed value by category" />
          <CardBody>
            <CategoryMixChart data={mix} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Last 30 days"
            title="House favourites"
            subtitle="Designs that brought in the most value"
            action={
              <Link href="/inventory" className="text-[0.74rem] font-semibold text-oxblood hover:underline">
                Catalogue
              </Link>
            }
          />
          <CardBody className="space-y-2.5 pt-1">
            {topDesigns.length ? (
              topDesigns.map((d, i) => (
                <div key={d.name} className="flex items-center gap-3">
                  <span className="num w-4 shrink-0 text-center font-display text-[0.86rem] font-semibold text-brass-deep">{i + 1}</span>
                  <PieceArt imageKey={d.imageKey} className="size-10" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.82rem] font-semibold text-ink">{d.name}</p>
                    <p className="truncate text-[0.7rem] text-ink-mute">
                      {d.category} · {d.qty} piece{d.qty === 1 ? "" : "s"}
                    </p>
                  </div>
                  <span className="num shrink-0 text-[0.8rem] font-semibold text-ink">{formatINR(d.revenue, { compact: true, decimals: 1 })}</span>
                </div>
              ))
            ) : (
              <p className="py-8 text-center text-[0.8rem] text-ink-mute">No sales recorded in the last 30 days.</p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader eyebrow="Last 30 days" title="Counter performance" subtitle="Billed value by location" />
          <CardBody className="space-y-4 pt-1">
            {branches.map((b) => (
              <div key={b.id}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <span className="truncate text-[0.82rem] font-semibold text-ink">{b.name}</span>
                  <span className="num text-[0.82rem] font-semibold text-ink">{formatINR(b.revenue, { compact: true, decimals: 1 })}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-oxblood to-[#93384a]"
                    style={{ width: `${Math.max(4, (b.revenue / branchMax) * 100)}%` }}
                  />
                </div>
                <p className="mt-1 text-[0.68rem] text-ink-mute">{b.pieces} pieces sold</p>
              </div>
            ))}
            {!branches.length ? <p className="py-8 text-center text-[0.8rem] text-ink-mute">No sales in this period.</p> : null}
          </CardBody>
        </Card>
      </div>

      {/* ── Activity + stock health ───────────────────────────── */}
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            eyebrow="Ledger activity"
            title="Recently posted"
            subtitle="Every entry is written to the audit trail"
            action={
              can(user, "audit.view") ? (
                <Link href="/audit" className="text-[0.74rem] font-semibold text-oxblood hover:underline">
                  Full audit trail
                </Link>
              ) : null
            }
          />
          <div className="border-t border-line">
            <ul className="divide-y divide-line/70">
              {recentAudit.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-5 py-3">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brass" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.82rem] leading-snug text-ink">{a.summary}</p>
                    <p className="mt-0.5 text-[0.7rem] text-ink-mute">
                      {a.actorName} · {a.action.replaceAll("_", " ").toLowerCase()} · {formatDateTime(a.createdAt)}
                    </p>
                  </div>
                  <span className="hidden shrink-0 text-[0.68rem] text-ink-faint sm:block">{timeAgo(a.createdAt)}</span>
                </li>
              ))}
              {!recentAudit.length ? (
                <li className="px-5 py-8 text-center text-[0.8rem] text-ink-mute">No activity yet.</li>
              ) : null}
            </ul>
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader eyebrow="Vault & counters" title="Stock composition" subtitle={active.mode === "all" ? "Across every location" : active.location.name} />
            <CardBody className="pt-2">
              <dl className="grid grid-cols-2 gap-x-4">
                <div className="border-b border-dashed border-line/80 py-2.5">
                  <dt className="flex items-center gap-1.5 text-[0.7rem] text-ink-mute">
                    <Coins className="size-3.5 text-brass-deep" /> Gold · available
                  </dt>
                  <dd className="num mt-0.5 text-[0.95rem] font-semibold text-ink">{formatWeight(goldWeight, "g", 1)}</dd>
                </div>
                <div className="border-b border-dashed border-line/80 py-2.5">
                  <dt className="flex items-center gap-1.5 text-[0.7rem] text-ink-mute">
                    <Scale className="size-3.5 text-slateblue" /> Silver · available
                  </dt>
                  <dd className="num mt-0.5 text-[0.95rem] font-semibold text-ink">{formatWeight(silverWeight, "g", 0)}</dd>
                </div>
                <div className="py-2.5">
                  <dt className="flex items-center gap-1.5 text-[0.7rem] text-ink-mute">
                    <Gem className="size-3.5 text-oxblood" /> Pieces in vault
                  </dt>
                  <dd className="num mt-0.5 text-[0.95rem] font-semibold text-ink">{Math.round(stockPieces)} available</dd>
                </div>
                <div className="py-2.5">
                  <dt className="flex items-center gap-1.5 text-[0.7rem] text-ink-mute">
                    <ReceiptText className="size-3.5 text-ink-mute" /> Stock cover
                  </dt>
                  <dd className="mt-0.5 text-[0.95rem] font-semibold text-ink">
                    {lowStock.length ? (
                      <span className="text-ochre">{lowStock.length} variant{lowStock.length === 1 ? "" : "s"} low</span>
                    ) : (
                      <span className="text-moss">Healthy</span>
                    )}
                  </dd>
                </div>
              </dl>
            </CardBody>
          </Card>

          <Card className="flex-1">
            <CardHeader
              eyebrow="Reorder watch"
              title="Running low"
              subtitle="Available pieces below the reorder level"
              action={
                <Link href="/inventory?status=low" className="text-[0.74rem] font-semibold text-oxblood hover:underline">
                  Review
                </Link>
              }
            />
            <CardBody className="space-y-2.5 pt-1">
              {lowStock.length ? (
                lowStock.map((v) => (
                  <div key={v.id} className="flex items-center gap-3">
                    <PieceArt imageKey={v.design.imageKey} className="size-9" rounded="rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.8rem] font-semibold text-ink">{v.design.name}</p>
                      <p className="truncate text-[0.68rem] text-ink-mute">
                        {v.sku} · {v.design.category.name}
                      </p>
                    </div>
                    <Badge tone={v.available === 0 ? "crimson" : "ochre"} size="sm">
                      {v.available} / {v.reorderLevel}
                    </Badge>
                  </div>
                ))
              ) : (
                <p className="py-5 text-center text-[0.8rem] text-moss">Every design is above its reorder level.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
