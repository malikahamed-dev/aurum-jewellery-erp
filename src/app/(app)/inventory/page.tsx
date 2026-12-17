import Link from "next/link";
import { AlertTriangle, Boxes, Coins, Gem, Layers, PackageCheck, ShieldAlert, Wallet } from "lucide-react";
import { Prisma, type StockBucket, type MetalType } from "@prisma/client";
import { requirePermission, getActiveLocation, getAllowedLocations, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatWeight, formatDate, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { FilterForm, FilterSelect } from "@/components/ui/filter-form";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { PieceArt } from "@/components/piece-art";
import { metalLabel, metalTone } from "@/components/inventory/labels";

export const metadata = { title: "Inventory" };

const PAGE_SIZE = 15;
const BUCKETS: StockBucket[] = ["AVAILABLE", "RESERVED", "IN_TRANSIT", "QUARANTINE", "DAMAGED", "AT_REPAIR", "WIP"];
const METALS: MetalType[] = ["GOLD", "SILVER", "PLATINUM"];

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("inventory.view"), searchParams]);
  const [active, allowed] = await Promise.all([getActiveLocation(user, { allowAll: true }), getAllowedLocations(user)]);
  const activeId = active.mode === "single" ? active.location.id : null;
  const scopeIds = activeId ? [activeId] : allowed.map((l) => l.id);
  const scopeWhere: Prisma.StockBalanceWhereInput = { locationId: { in: scopeIds } };
  const seeCost = can(user, "inventory.cost");

  const view = one(sp.view) === "low" ? "low" : "pieces";
  const q = (one(sp.q) ?? "").trim();
  const rawBucket = one(sp.bucket);
  const bucket = BUCKETS.includes(rawBucket as StockBucket) ? (rawBucket as StockBucket) : undefined;
  const rawMetal = one(sp.metal);
  const metal = METALS.includes(rawMetal as MetalType) ? (rawMetal as MetalType) : undefined;
  const categoryId = one(sp.category) || undefined;
  const page = parsePage(one(sp.page));

  const [categories, bucketRows, availableRows, lowRows] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.stockBalance.groupBy({
      by: ["bucket"],
      where: { ...scopeWhere, quantity: { gt: 0 }, stockObject: { kind: "PIECE" } },
      _count: { _all: true },
    }),
    prisma.inventoryItem.findMany({
      where: {
        lifecycleStatus: "IN_STOCK",
        stockObject: { balances: { some: { locationId: { in: scopeIds }, bucket: "AVAILABLE", quantity: { gt: 0 } } } },
      },
      select: { variantId: true, totalCost: true },
    }),
    prisma.productVariant.findMany({
      where: { isActive: true, design: { isActive: true } },
      include: { design: { include: { category: { select: { name: true } } } } },
      orderBy: [{ design: { name: "asc" } }, { sku: "asc" }],
    }),
  ]);

  const countByBucket = new Map(bucketRows.map((r) => [r.bucket, r._count._all]));
  const availableCount = countByBucket.get("AVAILABLE") ?? 0;
  const reservedCount = countByBucket.get("RESERVED") ?? 0;
  const transitCount = countByBucket.get("IN_TRANSIT") ?? 0;
  const quarantineCount = (countByBucket.get("QUARANTINE") ?? 0) + (countByBucket.get("DAMAGED") ?? 0) + (countByBucket.get("AT_REPAIR") ?? 0);
  const availableValue = availableRows.reduce((s, r) => s + toNumber(r.totalCost), 0);
  const availableByVariant = new Map<string, number>();
  for (const r of availableRows) availableByVariant.set(r.variantId, (availableByVariant.get(r.variantId) ?? 0) + 1);
  const lowStock = lowRows
    .map((v) => ({
      variant: v,
      available: availableByVariant.get(v.id) ?? 0,
      gap: Math.max(0, v.reorderLevel - (availableByVariant.get(v.id) ?? 0)),
    }))
    .filter((r) => r.available < r.variant.reorderLevel)
    .sort((a, b) => b.gap - a.gap || a.available - b.available);

  const filterParams: Record<string, string | undefined> = {
    view: view === "low" ? "low" : undefined,
    q: q || undefined,
    bucket,
    metal,
    category: categoryId,
  };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={active.mode === "single" ? `Stock on hand · ${active.location.name}` : "Stock on hand · all locations"}
        title="Inventory"
        description="Every serialized piece in the vault and branches, with its live bucket from the stock ledger. Only available pieces can be sold or moved."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/inventory/lots"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] border border-line-strong bg-surface px-3.5 text-[0.8rem] font-medium text-ink-soft transition-colors hover:border-brass hover:text-oxblood"
            >
              <Layers className="size-4" /> Metal &amp; stone lots
            </Link>
            {can(user, "purchase.create") ? (
              <Link
                href="/purchases/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] border border-line-strong bg-surface px-3.5 text-[0.8rem] font-medium text-ink-soft transition-colors hover:border-brass hover:text-oxblood"
              >
                <PackageCheck className="size-4" /> Order stock
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Available pieces" value={String(availableCount)} icon={Gem} accent="moss" hint={active.mode === "single" ? `Ready to sell at ${active.location.code}` : "Ready to sell across all locations"} />
        <StatCard label="Held stock" value={String(reservedCount + transitCount)} icon={Boxes} accent="slate" hint={`${reservedCount} reserved · ${transitCount} in transit`} />
        <StatCard label="Quarantine & repair" value={String(quarantineCount)} icon={ShieldAlert} accent="ochre" hint="Not sellable until released" />
        {seeCost ? (
          <StatCard label="Stock value at cost" value={formatINR(availableValue, { compact: true, decimals: 2 })} icon={Wallet} accent="brass" hint="Landed cost of available pieces" />
        ) : (
          <StatCard label="Low stock alerts" value={String(lowStock.length)} icon={AlertTriangle} accent="oxblood" hint="Variants below reorder level" />
        )}
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.74rem]">
            <Link
              href="/inventory"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors",
                view === "pieces" ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
              )}
            >
              <Gem className="size-3.5" /> Pieces
            </Link>
            <Link
              href="/inventory?view=low"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors",
                view === "low" ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
              )}
            >
              <AlertTriangle className="size-3.5" /> Low stock
              {lowStock.length > 0 ? (
                <span className={cn("num rounded-full px-1.5 text-[0.64rem] font-bold", view === "low" ? "bg-oxblood text-[#fdf6ec]" : "bg-crimson-soft text-crimson")}>{lowStock.length}</span>
              ) : null}
            </Link>
          </div>

          {view === "pieces" ? (
            <FilterForm className="w-full lg:flex-1 lg:justify-end" searchPlaceholder="Search item code, design, SKU, HUID…" searchDefault={q}>
              <FilterSelect name="bucket" defaultValue={bucket ?? ""} label="Status">
                <option value="">All statuses</option>
                {BUCKETS.map((b) => (
                  <option key={b} value={b}>
                    {b.charAt(0) + b.slice(1).toLowerCase().replace("_", " ")}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect name="metal" defaultValue={metal ?? ""} label="Metal">
                <option value="">All metals</option>
                {METALS.map((m) => (
                  <option key={m} value={m}>
                    {metalLabel(m)}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect name="category" defaultValue={categoryId ?? ""} label="Category">
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </FilterSelect>
            </FilterForm>
          ) : null}
        </div>

        {view === "low" ? (
          lowStock.length === 0 ? (
            <EmptyState icon={Coins} title="Every variant is above its reorder level" description="Nothing needs replenishing at the moment. Reorder levels are set per design variant." />
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-line bg-ochre-soft/40 px-4 py-2.5 text-[0.76rem] text-ink-soft">
                <AlertTriangle className="size-3.5 shrink-0 text-ochre" />
                <span>
                  {lowStock.length} variant{lowStock.length === 1 ? "" : "s"} below reorder level{active.mode === "single" ? ` at ${active.location.name}` : " across your locations"}. Counts reflect pieces in the AVAILABLE bucket only.
                </span>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Design</th>
                      <th>SKU</th>
                      <th>Metal / purity</th>
                      <th>Category</th>
                      <th className="th-center">Available</th>
                      <th className="th-center">Reorder at</th>
                      <th className="th-center">Shortfall</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowStock.map(({ variant: v, available, gap }) => (
                      <tr key={v.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <PieceArt imageKey={v.design.imageKey} className="size-10 shrink-0" rounded="rounded-lg" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{v.design.name}</p>
                              <p className="mt-0.5 truncate text-[0.69rem] text-ink-mute">{v.design.collection ?? v.design.code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="num text-ink-soft">{v.sku}</td>
                        <td>
                          <Badge tone={metalTone(v.metalType)} size="sm">
                            {metalLabel(v.metalType)} {v.purity}
                          </Badge>
                        </td>
                        <td className="text-ink-soft">{v.design.category.name}</td>
                        <td className={cn("num td-center font-semibold", available === 0 ? "text-crimson" : "text-ochre")}>{available}</td>
                        <td className="num td-center text-ink-soft">{v.reorderLevel}</td>
                        <td className="num td-center font-semibold text-ink">{gap}</td>
                        <td>{available === 0 ? <Badge tone="crimson" size="sm">Out of stock</Badge> : <Badge tone="ochre" size="sm">Low</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-2/40 px-4 py-3 text-[0.76rem] text-ink-soft">
                <span>Reorder levels live on each design variant. Ask the catalogue owner to adjust them in Settings.</span>
                {can(user, "purchase.create") ? (
                  <Link href="/purchases/new" className="shrink-0 font-semibold text-oxblood hover:underline">
                    Raise a purchase order
                  </Link>
                ) : null}
              </div>
            </>
          )
        ) : (
          <>
            <PiecesTable
              scopeIds={scopeIds}
              q={q}
              bucket={bucket}
              metal={metal}
              categoryId={categoryId}
              page={page}
            />
            <div className="border-t border-line">
              <PiecesFooter scopeIds={scopeIds} q={q} bucket={bucket} metal={metal} categoryId={categoryId} page={page} params={filterParams} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

async function pieceWhere(scopeIds: string[], q: string, bucket: StockBucket | undefined, metal: MetalType | undefined, categoryId: string | undefined) {
  const where: Prisma.StockBalanceWhereInput = {
    locationId: { in: scopeIds },
    quantity: { gt: 0 },
    stockObject: { kind: "PIECE", item: { lifecycleStatus: "IN_STOCK" } },
    ...(bucket ? { bucket } : {}),
    ...(metal || categoryId || q
      ? {
          stockObject: {
            kind: "PIECE",
            item: {
              lifecycleStatus: "IN_STOCK",
              ...(metal ? { metalType: metal } : {}),
              ...(categoryId ? { variant: { design: { categoryId } } } : {}),
              ...(q
                ? {
                    OR: [
                      { itemCode: { contains: q, mode: "insensitive" } },
                      { barcode: { contains: q, mode: "insensitive" } },
                      { huid: { contains: q, mode: "insensitive" } },
                      { hallmarkNo: { contains: q, mode: "insensitive" } },
                      { variant: { sku: { contains: q, mode: "insensitive" } } },
                      { variant: { design: { name: { contains: q, mode: "insensitive" } } } },
                      { variant: { design: { code: { contains: q, mode: "insensitive" } } } },
                    ],
                  }
                : {}),
            },
          },
        }
      : {}),
  };
  return where;
}

async function PiecesTable({
  scopeIds,
  q,
  bucket,
  metal,
  categoryId,
  page,
}: {
  scopeIds: string[];
  q: string;
  bucket: StockBucket | undefined;
  metal: MetalType | undefined;
  categoryId: string | undefined;
  page: number;
}) {
  const user = await requirePermission("inventory.view");
  const seeCost = can(user, "inventory.cost");
  const where = await pieceWhere(scopeIds, q, bucket, metal, categoryId);
  const [rows, total] = await Promise.all([
    prisma.stockBalance.findMany({
      where,
      include: {
        location: { select: { code: true, name: true } },
        stockObject: {
          include: {
            item: {
              include: {
                variant: { include: { design: { include: { category: { select: { name: true } } } } } },
              },
            },
          },
        },
      },
      orderBy: [{ stockObject: { item: { variant: { design: { name: "asc" } } } } }, { stockObject: { item: { itemCode: "asc" } } }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.stockBalance.count({ where }),
  ]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Gem}
        title={q || bucket || metal || categoryId ? "No pieces match these filters" : "No stock on hand yet"}
        description={
          q || bucket || metal || categoryId
            ? "Try clearing a filter or searching by a different item code, design name or HUID."
            : "Receive stock through a purchase order or transfer pieces in from another location."
        }
      />
    );
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>Piece</th>
            <th>Metal / purity</th>
            <th>Category</th>
            <th className="th-right">Net wt</th>
            <th className="th-right">Gross wt</th>
            <th>Location</th>
            <th>Status</th>
            {seeCost ? <th className="th-right">Cost</th> : null}
            <th>Acquired</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const item = b.stockObject.item;
            if (!item) return null;
            const design = item.variant.design;
            return (
              <tr key={b.id} className="group">
                <td>
                  <div className="flex items-center gap-3">
                    <PieceArt imageKey={item.imageKey ?? design.imageKey} className="size-10 shrink-0" rounded="rounded-lg" />
                    <div className="min-w-0">
                      <Link href={`/inventory/${item.id}`} className="block truncate font-semibold text-ink hover:text-oxblood hover:underline">
                        {design.name}
                      </Link>
                      <p className="mt-0.5 truncate text-[0.69rem] text-ink-mute">
                        <span className="num">{item.itemCode}</span> · {item.variant.sku}
                        {item.huid ? <span className="num"> · HUID {item.huid}</span> : null}
                      </p>
                    </div>
                  </div>
                </td>
                <td>
                  <Badge tone={metalTone(item.metalType)} size="sm">
                    {metalLabel(item.metalType)} {item.purity}
                  </Badge>
                </td>
                <td className="text-ink-soft">{design.category.name}</td>
                <td className="num td-right whitespace-nowrap font-medium text-ink">{formatWeight(item.netWeight, "g", 3)}</td>
                <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(item.grossWeight, "g", 3)}</td>
                <td>
                  <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft" title={b.location.name}>
                    {b.location.code}
                  </span>
                </td>
                <td>
                  <StatusBadge status={b.bucket} size="sm" />
                </td>
                {seeCost ? <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(item.totalCost)}</td> : null}
                <td className="whitespace-nowrap text-ink-soft">{formatDate(item.acquiredAt, "dd MMM yyyy")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function PiecesFooter({
  scopeIds,
  q,
  bucket,
  metal,
  categoryId,
  page,
  params,
}: {
  scopeIds: string[];
  q: string;
  bucket: StockBucket | undefined;
  metal: MetalType | undefined;
  categoryId: string | undefined;
  page: number;
  params: Record<string, string | undefined>;
}) {
  const where = await pieceWhere(scopeIds, q, bucket, metal, categoryId);
  const total = await prisma.stockBalance.count({ where });
  return <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/inventory" params={params} />;
}
