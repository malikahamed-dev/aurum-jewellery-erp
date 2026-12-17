import Link from "next/link";
import { Building2, HandCoins, Store, Users, UserRound } from "lucide-react";
import { Prisma } from "@prisma/client";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, initials, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { PartyDialog } from "@/components/parties/party-dialog";

export const metadata = { title: "Parties" };

const PAGE_SIZE = 15;

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PartiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("party.view"), searchParams]);
  const canManage = can(user, "party.manage");
  const q = (one(sp.q) ?? "").trim();
  const rawRole = one(sp.role);
  const role = rawRole === "customer" || rawRole === "dealer" || rawRole === "supplier" ? rawRole : undefined;
  const page = parsePage(one(sp.page));

  const roleWhere: Prisma.PartyWhereInput = role === "customer" ? { customerProfile: { isNot: null } } : role === "dealer" ? { dealerProfile: { isNot: null } } : role === "supplier" ? { supplierProfile: { isNot: null } } : {};
  const where: Prisma.PartyWhereInput = {
    AND: [
      roleWhere,
      q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { gstin: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
              { dealerProfile: { firmName: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {},
    ],
  };

  const [parties, total, totalParties, customers, dealers, suppliers] = await Promise.all([
    prisma.party.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        customerProfile: true,
        dealerProfile: true,
        supplierProfile: true,
      },
    }),
    prisma.party.count({ where }),
    prisma.party.count(),
    prisma.party.count({ where: { customerProfile: { isNot: null } } }),
    prisma.party.count({ where: { dealerProfile: { isNot: null } } }),
    prisma.party.count({ where: { supplierProfile: { isNot: null } } }),
  ]);

  const ids = parties.map((p) => p.id);
  const [openInvoices, openPos] = ids.length
    ? await Promise.all([
        prisma.salesInvoice.findMany({
          where: { partyId: { in: ids }, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
          select: { partyId: true, grandTotal: true, amountPaid: true },
        }),
        prisma.purchaseOrder.findMany({
          where: { supplierId: { in: ids }, status: { in: ["ORDERED", "PARTIALLY_RECEIVED", "RECEIVED"] } },
          select: { supplierId: true, totalAmount: true, amountPaid: true },
        }),
      ])
    : [[], []];

  const receivable = new Map<string, number>();
  for (const inv of openInvoices) {
    if (!inv.partyId) continue;
    const bal = Math.max(0, toNumber(inv.grandTotal) - toNumber(inv.amountPaid));
    if (bal > 0.5) receivable.set(inv.partyId, (receivable.get(inv.partyId) ?? 0) + bal);
  }
  const payable = new Map<string, number>();
  for (const po of openPos) {
    const bal = Math.max(0, toNumber(po.totalAmount) - toNumber(po.amountPaid));
    if (bal > 0.5) payable.set(po.supplierId, (payable.get(po.supplierId) ?? 0) + bal);
  }

  const filterParams: Record<string, string | undefined> = { q: q || undefined, role };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Directory"
        title="Parties"
        description="Customers, wholesale dealers and suppliers in one record. A party can hold several roles, each with its own credit and trade terms."
        actions={canManage ? <PartyDialog mode="create" triggerLabel="New party" /> : null}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total parties" value={String(totalParties)} icon={Users} accent="brass" hint="Customers, dealers and suppliers" />
        <StatCard label="Retail customers" value={String(customers)} icon={UserRound} accent="oxblood" hint="Billing profiles on record" />
        <StatCard label="Wholesale dealers" value={String(dealers)} icon={Store} accent="slate" hint="Trade terms & credit limits" />
        <StatCard label="Suppliers" value={String(suppliers)} icon={Building2} accent="moss" hint="Vendors for purchase orders" />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.72rem]">
            {[
              { key: "", label: "All" },
              { key: "customer", label: "Customers" },
              { key: "dealer", label: "Dealers" },
              { key: "supplier", label: "Suppliers" },
            ].map((r) => {
              const active = (role ?? "") === r.key;
              const params = new URLSearchParams();
              if (q) params.set("q", q);
              if (r.key) params.set("role", r.key);
              return (
                <Link
                  key={r.key || "all"}
                  href={params.toString() ? `/parties?${params.toString()}` : "/parties"}
                  className={cn(
                    "rounded-lg px-2.5 py-1.5 font-medium transition-colors",
                    active ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
                  )}
                >
                  {r.label}
                </Link>
              );
            })}
          </div>
          <FilterForm className="w-full lg:flex-1 lg:justify-end" searchPlaceholder="Search name, firm, phone, GSTIN, city…" searchDefault={q}>
            <FilterSelect name="role" defaultValue={role ?? ""} label="Role">
              <option value="">All roles</option>
              <option value="customer">Customers</option>
              <option value="dealer">Dealers</option>
              <option value="supplier">Suppliers</option>
            </FilterSelect>
          </FilterForm>
        </div>

        {parties.length === 0 ? (
          <EmptyState
            icon={HandCoins}
            title={q || role ? "No parties match these filters" : "No parties yet"}
            description={
              q || role
                ? "Try a different search term, or switch the role filter to see everyone."
                : "Add retail customers, wholesale dealers and suppliers to start billing, ordering and tracking credit."
            }
            action={canManage && !q && !role ? <PartyDialog mode="create" triggerLabel="Add your first party" triggerVariant="outline" /> : undefined}
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Party</th>
                  <th>Roles</th>
                  <th>Contact</th>
                  <th>City / State</th>
                  <th>GSTIN</th>
                  <th className="th-right">Receivable</th>
                  <th className="th-right">Payable</th>
                </tr>
              </thead>
              <tbody>
                {parties.map((p) => {
                  const roles: Array<{ label: string; tone: "oxblood" | "brass" | "slate" }> = [];
                  if (p.customerProfile) roles.push({ label: "Customer", tone: "oxblood" });
                  if (p.dealerProfile) roles.push({ label: "Dealer", tone: "brass" });
                  if (p.supplierProfile) roles.push({ label: "Supplier", tone: "slate" });
                  const rec = receivable.get(p.id) ?? 0;
                  const pay = payable.get(p.id) ?? 0;
                  return (
                    <tr key={p.id} className="group">
                      <td>
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              "grid size-9 shrink-0 place-items-center rounded-full border font-display text-[0.76rem] font-semibold",
                              p.type === "BUSINESS" ? "border-brass-line bg-brass-soft text-brass-deep" : "border-line bg-surface-2 text-ink-soft",
                            )}
                          >
                            {initials(p.name)}
                          </span>
                          <div className="min-w-0">
                            <Link href={`/parties/${p.id}`} className="block truncate font-semibold text-ink hover:text-oxblood hover:underline">
                              {p.name}
                            </Link>
                            <p className="mt-0.5 truncate text-[0.69rem] text-ink-mute">
                              {p.type === "BUSINESS" ? "Business" : "Individual"}
                              {p.dealerProfile?.firmName ? ` · ${p.dealerProfile.firmName}` : ""}
                              {p.supplierProfile?.category ? ` · ${p.supplierProfile.category}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {roles.map((r) => (
                            <Badge key={r.label} tone={r.tone} size="sm">
                              {r.label}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className="block whitespace-nowrap text-[0.78rem] text-ink-soft">{p.phone ?? "—"}</span>
                        {p.email ? <span className="block max-w-[12rem] truncate text-[0.68rem] text-ink-mute">{p.email}</span> : null}
                      </td>
                      <td className="text-ink-soft">{[p.city, p.state].filter(Boolean).join(", ") || "—"}</td>
                      <td className="num text-[0.74rem] text-ink-soft">{p.gstin ?? "—"}</td>
                      <td className={cn("num td-right whitespace-nowrap font-semibold", rec > 0.5 ? "text-ochre" : "text-ink-faint")}>
                        {rec > 0.5 ? formatINR(rec) : "—"}
                      </td>
                      <td className={cn("num td-right whitespace-nowrap font-semibold", pay > 0.5 ? "text-slateblue" : "text-ink-faint")}>
                        {pay > 0.5 ? formatINR(pay) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line">
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/parties" params={filterParams} />
        </div>
      </Card>
    </div>
  );
}
