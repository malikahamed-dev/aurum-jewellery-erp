import Link from "next/link";
import { History, ScrollText, ShieldCheck, UserRound } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDateTime, cn, initials } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Audit trail" };

const PAGE_SIZE = 25;

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

const ENTITY_LABEL: Record<string, string> = {
  SalesInvoice: "Invoice",
  SalesOrder: "Wholesale order",
  PurchaseOrder: "Purchase order",
  GoodsReceipt: "Goods receipt",
  StockTransfer: "Transfer",
  InventoryItem: "Piece",
  Party: "Party",
  Payment: "Payment",
  MetalRate: "Metal rate",
  ProductDesign: "Design",
  User: "User",
};

function entityHref(entityType: string, entityId: string | null): string | null {
  if (!entityId) return null;
  switch (entityType) {
    case "SalesInvoice":
      return `/invoices/${entityId}`;
    case "SalesOrder":
      return `/wholesale/${entityId}`;
    case "PurchaseOrder":
      return `/purchases/${entityId}`;
    case "StockTransfer":
      return `/transfers/${entityId}`;
    case "InventoryItem":
      return `/inventory/${entityId}`;
    case "Party":
      return `/parties/${entityId}`;
    case "Payment":
      return "/finance?tab=payments";
    default:
      return null;
  }
}

function actionTone(action: string): "oxblood" | "brass" | "moss" | "slate" | "ochre" | "crimson" | "neutral" {
  if (action.includes("CANCEL") || action.includes("RETURN") || action.includes("REJECT") || action.includes("VOID")) return "crimson";
  if (action.includes("PAYMENT") || action.includes("RECEIPT") || action.includes("REFUND")) return "moss";
  if (action.includes("RATE")) return "brass";
  if (action.includes("TRANSFER") || action.includes("ADJUST")) return "slate";
  if (action.includes("ORDER") || action.includes("INVOICE") || action.includes("RECEIPT") && action.includes("GOODS")) return "oxblood";
  return "neutral";
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("audit.view"), searchParams]);

  const q = (one(sp.q) ?? "").trim();
  const actor = (one(sp.actor) ?? "").trim();
  const action = (one(sp.action) ?? "").trim();
  const entity = (one(sp.entity) ?? "").trim();
  const fromRaw = one(sp.from);
  const toRaw = one(sp.to);
  const page = parsePage(one(sp.page));

  const from = fromRaw ? new Date(`${fromRaw}T00:00:00`) : undefined;
  const to = toRaw ? new Date(`${toRaw}T23:59:59.999`) : undefined;
  const validFrom = from && !Number.isNaN(from.getTime()) ? from : undefined;
  const validTo = to && !Number.isNaN(to.getTime()) ? to : undefined;

  const where: Prisma.AuditLogWhereInput = {
    AND: [
      actor ? { actorName: actor } : {},
      action ? { action } : {},
      entity ? { entityType: entity } : {},
      validFrom || validTo ? { createdAt: { ...(validFrom ? { gte: validFrom } : {}), ...(validTo ? { lte: validTo } : {}) } } : {},
      q
        ? {
            OR: [
              { summary: { contains: q, mode: "insensitive" } },
              { actorName: { contains: q, mode: "insensitive" } },
              { entityId: { contains: q, mode: "insensitive" } },
            ],
          }
        : {},
    ],
  };

  const [rows, total, actorsRaw, actionsRaw, entitiesRaw, todayCount, weekCount] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ["actorName"], _count: { _all: true }, orderBy: { actorName: "asc" } }),
    prisma.auditLog.groupBy({ by: ["action"], _count: { _all: true }, orderBy: { action: "asc" } }),
    prisma.auditLog.groupBy({ by: ["entityType"], _count: { _all: true }, orderBy: { entityType: "asc" } }),
    prisma.auditLog.count({ where: { createdAt: { gte: startOfDay(new Date()) } } }),
    prisma.auditLog.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
  ]);

  const filtered = Boolean(q || actor || action || entity || validFrom || validTo);
  const filterParams: Record<string, string | undefined> = {
    q: q || undefined,
    actor: actor || undefined,
    action: action || undefined,
    entity: entity || undefined,
    from: fromRaw || undefined,
    to: toRaw || undefined,
  };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Governance"
        title="Audit trail"
        description="An append-only record of who changed what, when and from where — invoices, payments, stock movements, transfers, rate publications and master data."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total entries" value={String(actorsRaw.reduce((s, a) => s + a._count._all, 0))} icon={ScrollText} accent="brass" hint="Every recorded action since go-live" />
        <StatCard label="Today" value={String(todayCount)} icon={History} accent="oxblood" hint="Entries written since midnight" />
        <StatCard label="Last 7 days" value={String(weekCount)} icon={ShieldCheck} accent="moss" hint="Rolling week of activity" />
        <StatCard label="People acting" value={String(actorsRaw.length)} icon={UserRound} accent="slate" hint={`${actionsRaw.length} distinct action types`} />
      </div>

      {rows.length === 0 && !filtered && total === 0 ? (
        <Card className="mt-5 overflow-hidden">
          <EmptyState icon={ScrollText} title="No audit entries yet" description="As soon as invoices, payments, stock movements or settings change, they will be recorded here." />
        </Card>
      ) : (
        <Card className="mt-5 overflow-hidden">
          <div className="border-b border-line px-4 py-3.5">
            <FilterForm
              searchPlaceholder="Search summary, person or entity ID…"
              searchDefault={q}
              className="w-full"
            >
              <FilterSelect name="actor" defaultValue={actor} label="Person">
                <option value="">Anyone</option>
                {actorsRaw.map((a) => (
                  <option key={a.actorName} value={a.actorName}>
                    {a.actorName} ({a._count._all})
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect name="action" defaultValue={action} label="Action">
                <option value="">All actions</option>
                {actionsRaw.map((a) => (
                  <option key={a.action} value={a.action}>
                    {a.action.replace(/_/g, " ")} ({a._count._all})
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect name="entity" defaultValue={entity} label="Record type">
                <option value="">All record types</option>
                {entitiesRaw.map((e) => (
                  <option key={e.entityType} value={e.entityType}>
                    {ENTITY_LABEL[e.entityType] ?? e.entityType} ({e._count._all})
                  </option>
                ))}
              </FilterSelect>
              <div className="flex items-end gap-1.5">
                <div>
                  <label htmlFor="audit-from" className="label text-[0.62rem]">
                    From
                  </label>
                  <input id="audit-from" type="date" name="from" defaultValue={fromRaw ?? ""} className="field field-sm !h-9 w-[9rem]" />
                </div>
                <div>
                  <label htmlFor="audit-to" className="label text-[0.62rem]">
                    To
                  </label>
                  <input id="audit-to" type="date" name="to" defaultValue={toRaw ?? ""} className="field field-sm !h-9 w-[9rem]" />
                </div>
              </div>
            </FilterForm>
          </div>

          {rows.length === 0 ? (
            <EmptyState
              icon={History}
              title="No entries match these filters"
              description="Try widening the date range, clearing the search text or choosing “Anyone”."
            />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Person</th>
                    <th>Action</th>
                    <th>Record</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((log) => {
                    const href = entityHref(log.entityType, log.entityId);
                    const tone = actionTone(log.action);
                    return (
                      <tr key={log.id} className="align-top">
                        <td className="whitespace-nowrap">
                          <span className="block text-[0.76rem] font-medium text-ink">{formatDateTime(log.createdAt)}</span>
                          <span className="block text-[0.66rem] text-ink-faint">#{log.id.slice(-6)}</span>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "grid size-7 shrink-0 place-items-center rounded-full border font-display text-[0.62rem] font-semibold",
                                log.actorName === user.name
                                  ? "border-oxblood-line bg-oxblood-soft text-oxblood"
                                  : "border-line bg-surface-2 text-ink-soft",
                              )}
                            >
                              {initials(log.actorName)}
                            </span>
                            <span className="whitespace-nowrap text-[0.78rem] font-medium text-ink">{log.actorName}</span>
                          </div>
                        </td>
                        <td>
                          <Badge tone={tone} size="sm" className="num !tracking-[0.06em]">
                            {log.action.replace(/_/g, " ")}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="block text-[0.66rem] font-semibold uppercase tracking-[0.1em] text-ink-mute">
                            {ENTITY_LABEL[log.entityType] ?? log.entityType.replace(/([a-z])([A-Z])/g, "$1 $2")}
                          </span>
                          {href && log.entityId ? (
                            <Link href={href} className="num mt-0.5 inline-block text-[0.74rem] font-medium text-oxblood hover:underline">
                              {log.entityId.length > 14 ? `${log.entityId.slice(0, 6)}…${log.entityId.slice(-4)}` : log.entityId}
                            </Link>
                          ) : log.entityId ? (
                            <span className="num mt-0.5 block text-[0.7rem] text-ink-mute">{log.entityId.slice(0, 12)}</span>
                          ) : (
                            <span className="mt-0.5 block text-[0.7rem] text-ink-faint">—</span>
                          )}
                        </td>
                        <td>
                          <p className="max-w-[38rem] text-[0.78rem] leading-relaxed text-ink-soft">{log.summary}</p>
                          {log.metadata && typeof log.metadata === "object" && Object.keys(log.metadata as Record<string, unknown>).length > 0 ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-[0.66rem] font-medium text-ink-mute hover:text-oxblood">Details</summary>
                              <pre className="mt-1.5 max-w-[38rem] overflow-x-auto rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[0.66rem] leading-relaxed text-ink-soft">
                                {JSON.stringify(log.metadata, null, 2)}
                              </pre>
                            </details>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-line">
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/audit" params={filterParams} />
          </div>
        </Card>
      )}

      <p className="mt-4 flex items-start gap-1.5 text-[0.72rem] leading-relaxed text-ink-mute">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-brass-deep" />
        Audit entries are written inside the same database transaction as the action they describe, so a change can never commit without its trail.
      </p>
    </div>
  );
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
