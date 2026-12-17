import Link from "next/link";
import { BadgeIndianRupee, CircleDollarSign, Plus, ReceiptText, RotateCcw } from "lucide-react";
import { Prisma, type InvoiceStatus, type SalesChannel } from "@prisma/client";
import { requirePermission, getActiveLocation, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Invoices" };

const PAGE_SIZE = 15;
const STATUSES: InvoiceStatus[] = ["ISSUED", "PARTIALLY_PAID", "PAID", "CANCELLED"];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

function parseDay(value: string | undefined, end = false) {
  if (!value) return undefined;
  const d = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("sales.view"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: true });
  const activeId = active.mode === "single" ? active.location.id : null;

  const q = (one(sp.q) ?? "").trim();
  const rawStatus = one(sp.status);
  const status = STATUSES.includes(rawStatus as InvoiceStatus) ? (rawStatus as InvoiceStatus) : undefined;
  const rawChannel = one(sp.channel);
  const channel = rawChannel === "RETAIL" || rawChannel === "WHOLESALE" ? (rawChannel as SalesChannel) : undefined;
  const from = parseDay(one(sp.from));
  const to = parseDay(one(sp.to), true);
  const locParam = activeId ? null : one(sp.location) || null;
  const page = parsePage(one(sp.page));

  const locations = activeId
    ? []
    : await prisma.location.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" } });

  const where: Prisma.SalesInvoiceWhereInput = {
    ...(activeId ? { locationId: activeId } : locParam ? { locationId: locParam } : {}),
    ...(status ? { status } : {}),
    ...(channel ? { channel } : {}),
    ...(from || to
      ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
    ...(q
      ? {
          OR: [
            { invoiceNo: { contains: q, mode: "insensitive" } },
            { customerName: { contains: q, mode: "insensitive" } },
            { customerPhone: { contains: q } },
            { party: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [invoices, total, financials] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      orderBy: [{ businessDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        party: { select: { name: true } },
        location: { select: { code: true, name: true } },
        _count: { select: { lines: true, returns: true } },
      },
    }),
    prisma.salesInvoice.count({ where }),
    prisma.salesInvoice.findMany({
      where,
      select: { grandTotal: true, amountPaid: true, creditTotal: true, status: true },
    }),
  ]);

  const billed = financials.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + toNumber(i.grandTotal), 0);
  const collected = financials.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + toNumber(i.amountPaid), 0);
  const credited = financials.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + toNumber(i.creditTotal), 0);
  const outstanding = Math.max(0, billed - collected - credited);
  const openCount = financials.filter(
    (i) => i.status !== "CANCELLED" && toNumber(i.grandTotal) - toNumber(i.amountPaid) - toNumber(i.creditTotal) > 0.5,
  ).length;

  const exportParams: Record<string, string | undefined> = {
    q: q || undefined,
    status,
    channel,
    from: one(sp.from),
    to: one(sp.to),
    location: locParam ?? undefined,
  };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Trade ledger"
        title="Invoices"
        description="Every retail bill and wholesale dispatch, with payments and credit notes reconciled against the original."
        actions={
          can(user, "pos.use") ? (
            <Link
              href="/pos"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-colors hover:bg-oxblood-deep"
            >
              <Plus className="size-4" /> New sale
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Billed · matching filters" value={formatINR(billed, { compact: true, decimals: 2 })} icon={ReceiptText} accent="oxblood" hint={`${financials.filter((i) => i.status !== "CANCELLED").length} live invoice${financials.filter((i) => i.status !== "CANCELLED").length === 1 ? "" : "s"}`} />
        <StatCard label="Collected" value={formatINR(collected, { compact: true, decimals: 2 })} icon={BadgeIndianRupee} accent="moss" hint={billed > 0 ? `${((collected / billed) * 100).toFixed(0)}% of billed value` : "No billing yet"} />
        <StatCard label="Outstanding" value={formatINR(outstanding, { compact: true, decimals: 2 })} icon={CircleDollarSign} accent="ochre" hint={`${openCount} open invoice${openCount === 1 ? "" : "s"}`} />
        <StatCard label="Credit notes" value={formatINR(credited, { compact: true, decimals: 2 })} icon={RotateCcw} accent="slate" hint="Returns adjusted against invoices" />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="border-b border-line px-4 py-3.5">
          <FilterForm className="w-full" searchPlaceholder="Search invoice no., customer or phone…" searchDefault={q}>
            <FilterSelect name="channel" defaultValue={channel ?? ""} label="Channel">
              <option value="">All channels</option>
              <option value="RETAIL">Retail</option>
              <option value="WHOLESALE">Wholesale</option>
            </FilterSelect>
            <FilterSelect name="status" defaultValue={status ?? ""} label="Status">
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s === "PARTIALLY_PAID" ? "Part paid" : s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </FilterSelect>
            {!activeId && locations.length ? (
              <FilterSelect name="location" defaultValue={locParam ?? ""} label="Location">
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name}
                  </option>
                ))}
              </FilterSelect>
            ) : null}
            <label className="flex items-center gap-1.5 text-[0.72rem] text-ink-mute">
              <span className="sr-only">From date</span>
              <input type="date" name="from" defaultValue={one(sp.from) ?? ""} className="field field-sm !h-9 w-[9.4rem]" aria-label="From date" />
            </label>
            <span className="text-[0.7rem] text-ink-faint">to</span>
            <label className="flex items-center gap-1.5 text-[0.72rem] text-ink-mute">
              <span className="sr-only">To date</span>
              <input type="date" name="to" defaultValue={one(sp.to) ?? ""} className="field field-sm !h-9 w-[9.4rem]" aria-label="To date" />
            </label>
          </FilterForm>
        </div>

        {invoices.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No invoices match these filters"
            description="Try a wider date range or clear the search. New bills posted at the counter will appear here immediately."
            action={
              <Link href="/invoices" className="text-[0.8rem] font-semibold text-oxblood hover:underline">
                Clear filters
              </Link>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Channel</th>
                  <th>Location</th>
                  <th className="th-center">Pieces</th>
                  <th className="th-right">Grand total</th>
                  <th className="th-right">Paid</th>
                  <th className="th-right">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => {
                  const grand = toNumber(inv.grandTotal);
                  const paid = toNumber(inv.amountPaid);
                  const credit = toNumber(inv.creditTotal);
                  const balance = Math.max(0, grand - paid - credit);
                  return (
                    <tr key={inv.id} className="group">
                      <td>
                        <Link href={`/invoices/${inv.id}`} className="num font-semibold text-oxblood hover:underline">
                          {inv.invoiceNo}
                        </Link>
                        {inv._count.returns > 0 ? (
                          <span className="ml-1.5 inline-block align-middle">
                            <Badge tone="slate" size="sm">
                              {inv._count.returns} return{inv._count.returns === 1 ? "" : "s"}
                            </Badge>
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{formatDate(inv.businessDate, "dd MMM yyyy")}</td>
                      <td className="max-w-[13rem]">
                        <span className="block truncate font-medium text-ink">{inv.customerName ?? inv.party?.name ?? "—"}</span>
                        {inv.customerPhone ? <span className="num block text-[0.7rem] text-ink-mute">{inv.customerPhone}</span> : null}
                      </td>
                      <td>
                        <Badge tone={inv.channel === "RETAIL" ? "oxblood" : "brass"} size="sm">
                          {inv.channel === "RETAIL" ? "Retail" : "Wholesale"}
                        </Badge>
                      </td>
                      <td>
                        <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft" title={inv.location.name}>
                          {inv.location.code}
                        </span>
                      </td>
                      <td className="num td-center text-ink-soft">{inv._count.lines}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(inv.grandTotal)}</td>
                      <td className="num td-right text-ink-soft">{formatINR(inv.amountPaid)}</td>
                      <td className={cn("num td-right font-semibold", balance > 0.5 ? "text-ochre" : "text-ink-faint")}>
                        {balance > 0.5 ? formatINR(balance) : "—"}
                      </td>
                      <td>
                        <StatusBadge status={inv.status} size="sm" />
                        {credit > 0 ? <span className="num mt-0.5 block text-[0.64rem] text-ink-mute">CN {formatINR(credit, { decimals: 0 })}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line">
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/invoices" params={exportParams} />
        </div>
      </Card>
    </div>
  );
}
