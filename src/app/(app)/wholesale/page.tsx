import Link from "next/link";
import { CircleDollarSign, FileSignature, Handshake, Plus, Truck } from "lucide-react";
import { Prisma, type OrderStatus } from "@prisma/client";
import { requirePermission, getActiveLocation, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, toNumber, cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Wholesale" };

const PAGE_SIZE = 15;
const STATUSES: OrderStatus[] = ["QUOTATION", "CONFIRMED", "COMPLETED", "CANCELLED"];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function WholesalePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("wholesale.view"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: true });
  const activeId = active.mode === "single" ? active.location.id : null;

  const q = (one(sp.q) ?? "").trim();
  const rawStatus = one(sp.status);
  const status = STATUSES.includes(rawStatus as OrderStatus) ? (rawStatus as OrderStatus) : undefined;
  const page = parsePage(one(sp.page));

  const scope = activeId ? { locationId: activeId } : {};
  const where: Prisma.SalesOrderWhereInput = {
    ...scope,
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { orderNo: { contains: q, mode: "insensitive" } },
            { party: { name: { contains: q, mode: "insensitive" } } },
            { party: { dealerProfile: { firmName: { contains: q, mode: "insensitive" } } } },
            { party: { city: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [orders, total, allInScope, monthDone, openInvoices] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        party: {
          select: { id: true, name: true, city: true, state: true, dealerProfile: { select: { firmName: true } } },
        },
        location: { select: { code: true, name: true } },
        _count: { select: { lines: true, invoices: true } },
      },
    }),
    prisma.salesOrder.count({ where }),
    prisma.salesOrder.findMany({
      where: { ...scope, status: { in: ["QUOTATION", "CONFIRMED"] } },
      select: { status: true, grandTotal: true },
    }),
    prisma.salesOrder.findMany({
      where: { ...scope, status: "COMPLETED", completedAt: { gte: monthStart } },
      select: { grandTotal: true },
    }),
    prisma.salesInvoice.findMany({
      where: { ...scope, channel: "WHOLESALE", status: { not: "CANCELLED" } },
      select: { grandTotal: true, amountPaid: true, creditTotal: true },
    }),
  ]);

  const quotations = allInScope.filter((o) => o.status === "QUOTATION");
  const confirmed = allInScope.filter((o) => o.status === "CONFIRMED");
  const quotationValue = quotations.reduce((s, o) => s + toNumber(o.grandTotal), 0);
  const confirmedValue = confirmed.reduce((s, o) => s + toNumber(o.grandTotal), 0);
  const monthValue = monthDone.reduce((s, o) => s + toNumber(o.grandTotal), 0);
  const receivables = openInvoices.reduce(
    (s, i) => s + Math.max(0, toNumber(i.grandTotal) - toNumber(i.amountPaid) - toNumber(i.creditTotal)),
    0,
  );

  const filterParams: Record<string, string | undefined> = { q: q || undefined, status };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Dealer desk · wholesale order book"
        title="Wholesale"
        description="Quotations for the trade, confirmed orders with stock set aside, and dispatches that raise the tax invoice."
        actions={
          can(user, "wholesale.create") ? (
            <Link
              href="/wholesale/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-colors hover:bg-oxblood-deep"
            >
              <Plus className="size-4" /> New quotation
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Quotations out"
          value={formatINR(quotationValue, { compact: true, decimals: 2 })}
          icon={FileSignature}
          accent="brass"
          hint={`${quotations.length} awaiting dealer decision`}
        />
        <StatCard
          label="Confirmed · stock reserved"
          value={formatINR(confirmedValue, { compact: true, decimals: 2 })}
          icon={Handshake}
          accent="slate"
          hint={`${confirmed.length} order${confirmed.length === 1 ? "" : "s"} to dispatch`}
        />
        <StatCard
          label="Dispatched this month"
          value={formatINR(monthValue, { compact: true, decimals: 2 })}
          icon={Truck}
          accent="moss"
          hint={`Since ${formatDate(monthStart, "d MMM")}`}
        />
        <StatCard
          label="Dealer receivables"
          value={formatINR(receivables, { compact: true, decimals: 2 })}
          icon={CircleDollarSign}
          accent="ochre"
          hint="Unpaid wholesale invoices in view"
        />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="border-b border-line px-4 py-3.5">
          <FilterForm className="w-full" searchPlaceholder="Search order no., dealer or city…" searchDefault={q}>
            <FilterSelect name="status" defaultValue={status ?? ""} label="Status">
              <option value="">All statuses</option>
              <option value="QUOTATION">Quotation</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </FilterSelect>
          </FilterForm>
        </div>

        {orders.length === 0 ? (
          <EmptyState
            icon={Handshake}
            title={status || q ? "No orders match these filters" : "The wholesale order book is empty"}
            description="Prepare a quotation for a dealer from stock on hand. Confirming the order reserves the pieces against it."
            action={
              can(user, "wholesale.create") ? (
                <Link href="/wholesale/new" className="text-[0.8rem] font-semibold text-oxblood hover:underline">
                  Create the first quotation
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
                  <th>Dealer</th>
                  <th>Issued from</th>
                  <th>Date</th>
                  <th>Valid until</th>
                  <th className="th-center">Pieces</th>
                  <th className="th-right">Order value</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const overdue =
                    o.status === "QUOTATION" && o.validUntil && o.validUntil.getTime() < Date.now();
                  return (
                    <tr key={o.id} className="group">
                      <td>
                        <Link href={`/wholesale/${o.id}`} className="num font-semibold text-oxblood hover:underline">
                          {o.orderNo}
                        </Link>
                        {o._count.invoices > 0 ? (
                          <span className="ml-1.5 inline-block align-middle">
                            <Badge tone="moss" size="sm">
                              Invoiced
                            </Badge>
                          </span>
                        ) : null}
                      </td>
                      <td className="max-w-[14rem]">
                        <span className="block truncate font-medium text-ink">{o.party.name}</span>
                        <span className="block truncate text-[0.69rem] text-ink-mute">
                          {[o.party.dealerProfile?.firmName, o.party.city].filter(Boolean).join(" · ") || "—"}
                        </span>
                      </td>
                      <td>
                        <span
                          className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft"
                          title={o.location.name}
                        >
                          {o.location.code}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{formatDate(o.createdAt, "dd MMM yyyy")}</td>
                      <td className={cn("whitespace-nowrap", overdue ? "font-semibold text-crimson" : "text-ink-soft")}>
                        {o.validUntil ? formatDate(o.validUntil, "dd MMM yyyy") : "—"}
                        {overdue ? <span className="block text-[0.62rem] font-medium uppercase tracking-wider">Expired</span> : null}
                      </td>
                      <td className="num td-center text-ink-soft">{o._count.lines}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(o.grandTotal)}</td>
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
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/wholesale" params={filterParams} />
        </div>
      </Card>
    </div>
  );
}
