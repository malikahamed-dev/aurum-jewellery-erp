import Link from "next/link";
import { ArrowLeftRight, CheckCircle2, ClipboardCheck, PackageOpen, Plus, Truck } from "lucide-react";
import { Prisma, type TransferStatus } from "@prisma/client";
import { requirePermission, getActiveLocation, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDate, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Stock transfers" };

const PAGE_SIZE = 15;
const STATUSES: TransferStatus[] = ["REQUESTED", "ALLOCATED", "DISPATCHED", "PARTIALLY_RECEIVED", "COMPLETED", "CANCELLED"];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("transfer.view"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: true });
  const activeId = active.mode === "single" ? active.location.id : null;
  const activeName = active.mode === "single" ? active.location.name : null;

  const q = (one(sp.q) ?? "").trim();
  const rawStatus = one(sp.status);
  const status = STATUSES.includes(rawStatus as TransferStatus) ? (rawStatus as TransferStatus) : undefined;
  const rawDir = one(sp.direction);
  const direction = activeId && (rawDir === "incoming" || rawDir === "outgoing") ? rawDir : null;
  const page = parsePage(one(sp.page));

  const relevant: Prisma.StockTransferWhereInput = activeId
    ? direction === "incoming"
      ? { toLocationId: activeId }
      : direction === "outgoing"
        ? { fromLocationId: activeId }
        : { OR: [{ fromLocationId: activeId }, { toLocationId: activeId }] }
    : {};

  const where: Prisma.StockTransferWhereInput = {
    AND: [
      relevant,
      status ? { status } : {},
      q
        ? {
            OR: [
              { transferNo: { contains: q, mode: "insensitive" } },
              { fromLocation: { name: { contains: q, mode: "insensitive" } } },
              { toLocation: { name: { contains: q, mode: "insensitive" } } },
              { fromLocation: { city: { contains: q, mode: "insensitive" } } },
              { toLocation: { city: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {},
    ],
  };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [transfers, total, scopeAll, monthDone] = await Promise.all([
    prisma.stockTransfer.findMany({
      where,
      orderBy: [{ requestedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        fromLocation: { select: { code: true, name: true, city: true } },
        toLocation: { select: { code: true, name: true, city: true } },
        lines: { select: { dispatchedQty: true, receivedQty: true, rejectedQty: true, requestedQty: true } },
      },
    }),
    prisma.stockTransfer.count({ where }),
    prisma.stockTransfer.findMany({
      where: relevant,
      select: { status: true, fromLocationId: true, toLocationId: true },
    }),
    prisma.stockTransfer.count({
      where: { AND: [relevant, { status: "COMPLETED", receivedAt: { gte: monthStart } }] },
    }),
  ]);

  const count = (...s: TransferStatus[]) => scopeAll.filter((t) => s.includes(t.status as TransferStatus)).length;
  const awaiting = count("REQUESTED");
  const toDispatch = count("ALLOCATED");
  const inTransit = count("DISPATCHED", "PARTIALLY_RECEIVED");

  const filterParams: Record<string, string | undefined> = { q: q || undefined, status, direction: direction ?? undefined };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={activeId ? `Stock movement · ${activeName}` : "Stock movement · all locations"}
        title="Stock transfers"
        description="Move serialized pieces between the warehouse and branches. Stock in transit is never available at the destination until it is received."
        actions={
          can(user, "transfer.create") ? (
            <Link
              href="/transfers/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.65)] transition-colors hover:bg-oxblood-deep"
            >
              <Plus className="size-4" /> Request transfer
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Awaiting approval" value={String(awaiting)} icon={ClipboardCheck} accent="ochre" hint="REQUESTED · source must approve" />
        <StatCard label="To dispatch" value={String(toDispatch)} icon={PackageOpen} accent="slate" hint="ALLOCATED · pieces reserved at source" />
        <StatCard label="In transit" value={String(inTransit)} icon={Truck} accent="oxblood" hint="DISPATCHED · awaiting receipt at destination" />
        <StatCard label="Completed this month" value={String(monthDone)} icon={CheckCircle2} accent="moss" hint={`Settled since ${formatDate(monthStart, "d MMM")}`} />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <FilterForm className="w-full lg:flex-1" searchPlaceholder="Search transfer no. or city…" searchDefault={q}>
            <FilterSelect name="status" defaultValue={status ?? ""} label="Status">
              <option value="">All statuses</option>
              <option value="REQUESTED">Requested</option>
              <option value="ALLOCATED">Allocated</option>
              <option value="DISPATCHED">Dispatched</option>
              <option value="PARTIALLY_RECEIVED">Part received</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </FilterSelect>
            {activeId ? (
              <FilterSelect name="direction" defaultValue={direction ?? ""} label="Direction">
                <option value="">Both ways</option>
                <option value="incoming">Incoming</option>
                <option value="outgoing">Outgoing</option>
              </FilterSelect>
            ) : null}
          </FilterForm>
          {activeId ? (
            <div className="flex shrink-0 items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.72rem]">
              {[
                { key: "", label: "Both ways" },
                { key: "incoming", label: "Incoming" },
                { key: "outgoing", label: "Outgoing" },
              ].map((d) => {
                const params = new URLSearchParams();
                if (q) params.set("q", q);
                if (status) params.set("status", status);
                if (d.key) params.set("direction", d.key);
                const href = params.toString() ? `/transfers?${params.toString()}` : "/transfers";
                const isActive = (direction ?? "") === d.key;
                return (
                  <Link
                    key={d.key || "all"}
                    href={href}
                    className={cn(
                      "rounded-lg px-2.5 py-1.5 font-medium transition-colors",
                      isActive ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
                    )}
                  >
                    {d.label}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>

        {transfers.length === 0 ? (
          <EmptyState
            icon={ArrowLeftRight}
            title={status || q || direction ? "No transfers match these filters" : "No transfers yet"}
            description={
              activeId
                ? `Nothing has been requested in or out of ${activeName} yet. Raise a request to pull pieces from the warehouse or another branch.`
                : "Raise a transfer to move pieces between the warehouse and branches. Each step is recorded in the stock ledger."
            }
            action={
              can(user, "transfer.create") ? (
                <Link href="/transfers/new" className="text-[0.8rem] font-semibold text-oxblood hover:underline">
                  Request a transfer
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Transfer</th>
                  <th>Route</th>
                  <th className="th-center">Pieces</th>
                  <th>Status</th>
                  <th>Requested</th>
                  <th>Dispatched</th>
                  <th>Carrier</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((t) => {
                  const pieces = t.lines.length;
                  const done = t.lines.reduce((s, l) => s + toNumber(l.receivedQty) + toNumber(l.rejectedQty), 0);
                  const dispatched = t.lines.reduce((s, l) => s + toNumber(l.dispatchedQty), 0);
                  return (
                    <tr key={t.id} className="group">
                      <td>
                        <Link href={`/transfers/${t.id}`} className="num font-semibold text-oxblood hover:underline">
                          {t.transferNo}
                        </Link>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft" title={t.fromLocation.name}>
                            {t.fromLocation.code}
                          </span>
                          <ArrowLeftRight className="size-3 text-brass-deep" />
                          <span className="inline-flex items-center rounded-md border border-oxblood-line bg-oxblood-soft px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-oxblood" title={t.toLocation.name}>
                            {t.toLocation.code}
                          </span>
                          <span className="hidden truncate text-[0.72rem] text-ink-mute sm:inline">
                            {t.fromLocation.city ?? t.fromLocation.name} → {t.toLocation.city ?? t.toLocation.name}
                          </span>
                        </div>
                      </td>
                      <td className="num td-center font-medium text-ink">{pieces}</td>
                      <td>
                        <StatusBadge status={t.status} size="sm" />
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{formatDate(t.requestedAt, "dd MMM yyyy")}</td>
                      <td className="whitespace-nowrap text-ink-soft">{t.dispatchedAt ? formatDate(t.dispatchedAt, "dd MMM yyyy") : "—"}</td>
                      <td className="max-w-[9rem] truncate text-ink-soft">{t.carrier ?? "—"}</td>
                      <td>
                        {dispatched > 0 ? (
                          <div className="min-w-[5.5rem]">
                            <div className="mb-1 flex items-baseline justify-between text-[0.68rem]">
                              <span className="num font-semibold text-ink">
                                {done} / {dispatched}
                              </span>
                              <span className="text-ink-mute">{done >= dispatched ? "complete" : "pending"}</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                              <div
                                className={cn("h-full rounded-full", done >= dispatched ? "bg-moss" : "bg-slateblue")}
                                style={{ width: `${Math.min(100, (done / dispatched) * 100)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[0.72rem] text-ink-faint">Not dispatched</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line">
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/transfers" params={filterParams} />
        </div>
      </Card>
    </div>
  );
}
