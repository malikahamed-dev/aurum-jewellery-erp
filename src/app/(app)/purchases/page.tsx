import Link from "next/link";
import { CalendarClock, ClipboardList, FilePlus2, PackageCheck, Wallet } from "lucide-react";
import { Prisma, type PurchaseOrderStatus } from "@prisma/client";
import { requirePermission, getActiveLocation, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Purchases" };

const PAGE_SIZE = 15;
const STATUSES: PurchaseOrderStatus[] = ["ORDERED", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("purchase.view"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: true });
  const activeId = active.mode === "single" ? active.location.id : null;
  const scope = activeId ? { locationId: activeId } : {};

  const q = (one(sp.q) ?? "").trim();
  const rawStatus = one(sp.status);
  const status = STATUSES.includes(rawStatus as PurchaseOrderStatus) ? (rawStatus as PurchaseOrderStatus) : undefined;
  const page = parsePage(one(sp.page));

  const where: Prisma.PurchaseOrderWhereInput = {
    ...scope,
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { orderNo: { contains: q, mode: "insensitive" } },
            { supplier: { name: { contains: q, mode: "insensitive" } } },
            { supplier: { supplierProfile: { category: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const [orders, total, openOrders, monthLines, allNonCancelled] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where,
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        supplier: { select: { id: true, name: true, supplierProfile: { select: { category: true } } } },
        location: { select: { code: true, name: true } },
        lines: { select: { quantity: true, receivedQty: true } },
        _count: { select: { receipts: true } },
      },
    }),
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.findMany({
      where: { ...scope, status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } },
      select: { totalAmount: true, amountPaid: true, lines: { select: { quantity: true, receivedQty: true } } },
    }),
    prisma.goodsReceiptLine.findMany({
      where: { grn: { ...scope, status: "POSTED", receivedDate: { gte: monthStart } } },
      select: { lineTotal: true },
    }),
    prisma.purchaseOrder.findMany({
      where: { ...scope, status: { not: "CANCELLED" } },
      select: { totalAmount: true, amountPaid: true },
    }),
  ]);

  const openValue = openOrders.reduce((s, o) => s + toNumber(o.totalAmount), 0);
  const openPieces = openOrders.reduce(
    (s, o) => s + o.lines.reduce((x, l) => x + Math.max(0, l.quantity - l.receivedQty), 0),
    0,
  );
  const receivedThisMonth = monthLines.reduce((s, l) => s + toNumber(l.lineTotal), 0);
  const dues = allNonCancelled.reduce((s, o) => s + Math.max(0, toNumber(o.totalAmount) - toNumber(o.amountPaid)), 0);

  const filterParams: Record<string, string | undefined> = { q: q || undefined, status };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Supply chain · purchase orders & receipts"
        title="Purchases"
        description="Purchase orders placed with suppliers, goods receipts that bring pieces into stock, and what is still owed."
        actions={
          can(user, "purchase.create") ? (
            <Link
              href="/purchases/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-colors hover:bg-oxblood-deep"
            >
              <FilePlus2 className="size-4" /> New purchase order
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Open order value" value={formatINR(openValue, { compact: true, decimals: 2 })} icon={ClipboardList} accent="oxblood" hint={`${openOrders.length} order${openOrders.length === 1 ? "" : "s"} · ${openPieces} piece${openPieces === 1 ? "" : "s"} awaited`} />
        <StatCard label="Received this month" value={formatINR(receivedThisMonth, { compact: true, decimals: 2 })} icon={PackageCheck} accent="moss" hint={`Cost of pieces posted since ${formatDate(monthStart, "d MMM")}`} />
        <StatCard label="Supplier dues" value={formatINR(dues, { compact: true, decimals: 2 })} icon={Wallet} accent="ochre" hint="Unpaid balance across purchase orders" />
        <StatCard label="Orders in view" value={String(allNonCancelled.length)} icon={CalendarClock} accent="brass" hint={active.mode === "single" ? active.location.name : "Across every location"} />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="border-b border-line px-4 py-3.5">
          <FilterForm className="w-full" searchPlaceholder="Search PO no. or supplier…" searchDefault={q}>
            <FilterSelect name="status" defaultValue={status ?? ""} label="Status">
              <option value="">All statuses</option>
              <option value="ORDERED">Ordered</option>
              <option value="PARTIALLY_RECEIVED">Part received</option>
              <option value="RECEIVED">Received</option>
              <option value="CANCELLED">Cancelled</option>
            </FilterSelect>
          </FilterForm>
        </div>

        {orders.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={status || q ? "No purchase orders match these filters" : "No purchase orders yet"}
            description="Place a purchase order for a supplier. When the parcel arrives, post a goods receipt to create serialized pieces in stock."
            action={
              can(user, "purchase.create") ? (
                <Link href="/purchases/new" className="text-[0.8rem] font-semibold text-oxblood hover:underline">
                  Create a purchase order
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Supplier</th>
                  <th>Location</th>
                  <th>Ordered</th>
                  <th>Expected</th>
                  <th className="th-center">Pieces</th>
                  <th>Receiving</th>
                  <th className="th-right">Total</th>
                  <th className="th-right">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const ordered = o.lines.reduce((s, l) => s + l.quantity, 0);
                  const received = o.lines.reduce((s, l) => s + l.receivedQty, 0);
                  const open = o.status === "ORDERED" || o.status === "PARTIALLY_RECEIVED";
                  const overdue = open && o.expectedDate && o.expectedDate.getTime() < Date.now();
                  const balance = Math.max(0, toNumber(o.totalAmount) - toNumber(o.amountPaid));
                  return (
                    <tr key={o.id} className="group">
                      <td>
                        <Link href={`/purchases/${o.id}`} className="num font-semibold text-oxblood hover:underline">
                          {o.orderNo}
                        </Link>
                        {o._count.receipts > 0 ? (
                          <span className="ml-1.5 inline-block align-top text-[0.62rem] font-medium uppercase tracking-wider text-ink-mute">
                            {o._count.receipts} GRN{o._count.receipts === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </td>
                      <td className="max-w-[13rem]">
                        <Link href={`/parties/${o.supplier.id}`} className="block truncate font-medium text-ink hover:text-oxblood hover:underline">
                          {o.supplier.name}
                        </Link>
                        <span className="block truncate text-[0.69rem] text-ink-mute">{o.supplier.supplierProfile?.category ?? "Supplier"}</span>
                      </td>
                      <td>
                        <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft" title={o.location.name}>
                          {o.location.code}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{formatDate(o.orderDate, "dd MMM yyyy")}</td>
                      <td className={cn("whitespace-nowrap", overdue ? "font-semibold text-crimson" : "text-ink-soft")}>
                        {o.expectedDate ? formatDate(o.expectedDate, "dd MMM yyyy") : "—"}
                        {overdue ? <span className="block text-[0.62rem] font-medium uppercase tracking-wider">Overdue</span> : null}
                      </td>
                      <td className="num td-center text-ink-soft">{ordered}</td>
                      <td>
                        <div className="min-w-[5.5rem]">
                          <div className="mb-1 flex items-baseline justify-between gap-2 text-[0.68rem]">
                            <span className="num font-semibold text-ink">
                              {received} / {ordered}
                            </span>
                            <span className="text-ink-mute">{ordered > 0 ? Math.round((received / ordered) * 100) : 0}%</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                            <div className={cn("h-full rounded-full", received >= ordered && ordered > 0 ? "bg-moss" : "bg-gradient-to-r from-brass to-brass-deep")} style={{ width: `${ordered > 0 ? Math.min(100, (received / ordered) * 100) : 0}%` }} />
                          </div>
                        </div>
                      </td>
                      <td className="num td-right font-semibold text-ink">{formatINR(o.totalAmount)}</td>
                      <td className={cn("num td-right font-semibold", balance > 0.5 ? "text-ochre" : "text-ink-faint")}>{balance > 0.5 ? formatINR(balance) : "—"}</td>
                      <td>
                        <StatusBadge status={o.status} size="sm" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line">
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/purchases" params={filterParams} />
        </div>
      </Card>
    </div>
  );
}
