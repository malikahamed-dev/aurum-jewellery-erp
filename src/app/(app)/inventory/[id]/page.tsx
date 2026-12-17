import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowDownRight,
  ArrowUpRight,
  Barcode,
  ChevronLeft,
  CircleDollarSign,
  Gem,
  History,
  Landmark,
  MapPin,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatWeight, formatDate, formatDateTime, cn, toNumber } from "@/lib/utils";
import { computePricing } from "@/lib/pricing";
import { getLatestRateMap } from "@/services/rates";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PieceArt } from "@/components/piece-art";
import { AdjustDialog } from "@/components/inventory/adjust-dialog";
import { bucketLabel, humanise, makingLabel, metalLabel, metalTone } from "@/components/inventory/labels";

export const metadata = { title: "Piece detail" };

const MOVEMENT_LABEL: Record<string, string> = {
  OPENING: "Opening stock",
  PURCHASE_RECEIPT: "Purchase receipt",
  SALE: "Sale",
  SALES_RETURN: "Sales return",
  TRANSFER_RESERVE: "Transfer reserved",
  TRANSFER_RELEASE: "Transfer released",
  TRANSFER_DISPATCH: "Transfer dispatched",
  TRANSFER_RECEIVE: "Transfer received",
  TRANSFER_REJECT: "Transfer rejected",
  ADJUSTMENT: "Adjustment",
};

const MOVEMENT_TONE: Record<string, "moss" | "oxblood" | "slate" | "ochre" | "brass" | "neutral" | "violet" | "crimson"> = {
  OPENING: "neutral",
  PURCHASE_RECEIPT: "moss",
  SALE: "oxblood",
  SALES_RETURN: "brass",
  TRANSFER_RESERVE: "slate",
  TRANSFER_RELEASE: "neutral",
  TRANSFER_DISPATCH: "slate",
  TRANSFER_RECEIVE: "moss",
  TRANSFER_REJECT: "ochre",
  ADJUSTMENT: "brass",
};

function D(v: { toString(): string } | null | undefined) {
  return Number(v?.toString() ?? 0);
}

export default async function InventoryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requirePermission("inventory.view"), params]);
  const seeCost = can(user, "inventory.cost");

  const item = await prisma.inventoryItem.findUnique({
    where: { id },
    include: {
      variant: { include: { design: { include: { category: true } } } },
      stones: true,
      stockObject: {
        include: {
          balances: { include: { location: true }, orderBy: [{ bucket: "asc" }] },
        },
      },
      goodsReceiptLine: {
        include: {
          grn: {
            include: {
              location: { select: { code: true, name: true } },
              purchaseOrder: { include: { supplier: { select: { id: true, name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!item) notFound();

  const heldBalances = item.stockObject.balances.filter((b) => D(b.quantity) > 0);
  const hasAccess = user.allLocations || heldBalances.some((b) => user.locations.some((l) => l.id === b.locationId));
  // Pieces with no balance left (sold / scrapped) are visible to anyone with inventory.view; in-stock pieces are location-scoped.
  if (heldBalances.length > 0 && !hasAccess) notFound();

  const primary = heldBalances[0] ?? null;
  const [movementLines, rates] = await Promise.all([
    prisma.stockMovementLine.findMany({
      where: { stockObjectId: item.id },
      include: {
        movement: true,
        location: { select: { code: true, name: true } },
      },
      orderBy: [{ movement: { postedAt: "desc" } }, { id: "desc" }],
      take: 60,
    }),
    getLatestRateMap(),
  ]);

  const movementIds = [...new Set(movementLines.map((l) => l.movementId))];
  const creatorIds = [...new Set(movementLines.map((l) => l.movement.createdById).filter((x): x is string => Boolean(x)))];
  const creators = creatorIds.length
    ? await prisma.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true } })
    : [];
  const creatorName = new Map(creators.map((u) => [u.id, u.name]));
  void movementIds;

  const design = item.variant.design;
  const category = design.category;
  const rate = rates[`${item.metalType}|${item.purity}`];
  const pricing = rate
    ? computePricing({
        netWeight: item.netWeight.toFixed(3),
        ratePerGram: rate.ratePerGram,
        makingType: item.variant.makingType,
        makingValue: item.variant.makingValue.toFixed(2),
        wastagePct: item.variant.wastagePct.toFixed(2),
        stoneValue: item.stoneValue.toFixed(2),
        gstRate: category.gstRate.toFixed(2),
        interState: false,
      })
    : null;

  const grn = item.goodsReceiptLine?.grn ?? null;
  const lastSaleLine = movementLines.find((l) => l.movement.type === "SALE");
  const saleRef = lastSaleLine?.movement.referenceId;

  return (
    <div className="animate-rise">
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Inventory
      </Link>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-start gap-4">
          <PieceArt imageKey={item.imageKey ?? design.imageKey} className="size-16 shrink-0 sm:size-20" rounded="rounded-2xl" />
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">
              {category.name}
              {design.collection ? ` · ${design.collection}` : ""}
            </p>
            <h1 className="font-display text-[1.55rem] font-medium leading-tight text-ink sm:text-[1.85rem]">{design.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="num inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.74rem] font-semibold text-ink">
                <Barcode className="size-3.5 text-ink-mute" /> {item.itemCode}
              </span>
              <Badge tone={metalTone(item.metalType)} size="md">
                {metalLabel(item.metalType)} · {item.purity} ({item.fineness})
              </Badge>
              <StatusBadge status={item.lifecycleStatus} size="md" />
              {heldBalances.map((b) => (
                <span key={b.id} className="inline-flex items-center gap-1.5">
                  <StatusBadge status={b.bucket} size="md" dot />
                  <span className="text-[0.7rem] font-semibold tracking-wide text-ink-mute">{b.location.code}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {/* Weights & identification */}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader eyebrow="Weights & measure" title="Physical attributes" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.82rem]">
                  <Row label="Gross weight" value={formatWeight(item.grossWeight, "g", 3)} strong />
                  <Row label="Net metal weight" value={formatWeight(item.netWeight, "g", 3)} strong />
                  <Row label="Stone weight" value={formatWeight(item.stoneWeight, "g", 3)} />
                  <Row label="Other deductions" value={formatWeight(item.otherDeduction, "g", 3)} />
                  <Row label="Fine metal content" value={formatWeight((toNumber(item.netWeight) * item.fineness) / 1000, "g", 3)} />
                  <Row label="Variant SKU" value={item.variant.sku} mono />
                  <Row label="Size" value={item.variant.size ?? "—"} />
                  <Row label="Stone summary" value={item.variant.stoneSummary ?? "—"} />
                </dl>
              </CardBody>
            </Card>

            <Card>
              <CardHeader eyebrow="Identity & hallmarking" title="Certification" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.82rem]">
                  <Row label="Barcode" value={item.barcode} mono />
                  <Row label="HUID" value={item.huid ?? "—"} mono />
                  <Row label="Hallmark no." value={item.hallmarkNo ?? "—"} mono />
                  <Row label="Certificate no." value={item.certificateNo ?? "—"} mono />
                  <Row label="Acquired on" value={formatDate(item.acquiredAt, "d MMM yyyy")} />
                  <Row label="Design code" value={design.code} mono />
                  <Row label="Making charge" value={makingLabel(item.variant.makingType, item.variant.makingValue.toFixed(2))} />
                  <Row label="Wastage" value={`${toNumber(item.variant.wastagePct)}%`} />
                </dl>
                {item.conditionNote ? (
                  <p className="mt-3 rounded-lg border border-ochre-line bg-ochre-soft/40 px-3 py-2 text-[0.76rem] text-ink-soft">
                    <span className="font-semibold text-ochre">Condition note · </span>
                    {item.conditionNote}
                  </p>
                ) : null}
              </CardBody>
            </Card>
          </div>

          {item.stones.length > 0 ? (
            <Card className="overflow-hidden">
              <CardHeader eyebrow={`${item.stones.length} stone${item.stones.length === 1 ? "" : "s"} set`} title="Stones in this piece" />
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Stone</th>
                      <th className="th-center">Qty</th>
                      <th className="th-right">Carat weight</th>
                      <th>Colour / clarity</th>
                      <th>Cut</th>
                      <th>Certificate</th>
                      {seeCost ? <th className="th-right">Value</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {item.stones.map((s) => (
                      <tr key={s.id}>
                        <td className="font-medium text-ink">{humanise(s.stoneType)}</td>
                        <td className="num td-center text-ink-soft">{s.quantity}</td>
                        <td className="num td-right text-ink-soft">{formatWeight(s.caratWeight, "ct", 3)}</td>
                        <td className="text-ink-soft">{[s.color, s.clarity].filter(Boolean).join(" / ") || "—"}</td>
                        <td className="text-ink-soft">{s.cut ?? "—"}</td>
                        <td className="num text-ink-soft">{s.certificateNo ?? "—"}</td>
                        {seeCost ? <td className="num td-right font-medium text-ink">{formatINR(s.value)}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {/* Indicative pricing */}
          <Card>
            <CardHeader
              eyebrow="Pricing preview"
              title="Indicative retail price"
              subtitle={
                rate
                  ? `Based on the latest published ${metalLabel(item.metalType)} ${item.purity} rate of ${formatINR(rate.ratePerGram)}/g, the variant’s making charge and ${toNumber(category.gstRate)}% GST. The actual invoice price is locked when the sale is posted.`
                  : "No published metal rate exists for this purity yet. Publish one in Settings to preview pricing."
              }
            />
            {pricing ? (
              <CardBody className="pt-0">
                <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
                  <dl className="divide-y divide-line/70 text-[0.82rem]">
                    <Row label={`Metal value · ${formatWeight(item.netWeight, "g", 3)} × ${formatINR(rate!.ratePerGram)}`} value={formatINR(pricing.metalValue)} />
                    <Row label={`Wastage · ${toNumber(item.variant.wastagePct)}%`} value={formatINR(pricing.wastageAmount)} />
                    <Row label={`Making · ${makingLabel(item.variant.makingType, item.variant.makingValue.toFixed(2))}`} value={formatINR(pricing.makingCharge)} />
                    <Row label="Stone value" value={formatINR(pricing.stoneValue)} />
                    <Row label="Gross value before tax" value={formatINR(pricing.grossValue)} strong />
                  </dl>
                  <div className="rounded-2xl border border-oxblood-line bg-oxblood-soft/40 px-4 py-4">
                    <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-oxblood">Indicative selling price</p>
                    <p className="num mt-1 font-display text-[1.9rem] font-semibold leading-none text-oxblood-deep">{formatINR(pricing.lineTotal)}</p>
                    <p className="mt-1.5 text-[0.72rem] text-ink-soft">Inclusive of GST</p>
                    <dl className="mt-3 space-y-1.5 border-t border-dashed border-oxblood-line pt-3 text-[0.76rem]">
                      <div className="flex justify-between text-ink-soft">
                        <span>Taxable value</span>
                        <span className="num font-medium text-ink">{formatINR(pricing.taxableValue)}</span>
                      </div>
                      <div className="flex justify-between text-ink-soft">
                        <span>
                          CGST {pricing.cgstRate}% + SGST {pricing.sgstRate}%
                        </span>
                        <span className="num font-medium text-ink">{formatINR(pricing.totalTax)}</span>
                      </div>
                      <div className="flex justify-between text-ink-soft">
                        <span>Rate effective from</span>
                        <span className="font-medium text-ink">{formatDate(rate!.effectiveFrom, "d MMM yyyy")}</span>
                      </div>
                    </dl>
                    {can(user, "pos.use") && item.lifecycleStatus === "IN_STOCK" ? (
                      <Link href="/pos" className="mt-3.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[0.6rem] bg-oxblood text-[0.8rem] font-medium text-[#fdf6ec] transition-colors hover:bg-oxblood-deep">
                        <ReceiptText className="size-3.5" /> Sell at POS
                      </Link>
                    ) : null}
                  </div>
                </div>
              </CardBody>
            ) : null}
          </Card>

          {/* Ledger */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Stock ledger"
              title="Movement history"
              subtitle="Every event that touched this piece, newest first. Movements are immutable — corrections are posted as new entries."
            />
            {movementLines.length === 0 ? (
              <div className="border-t border-line px-5 py-10 text-center">
                <span className="mx-auto mb-3 grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                  <History className="size-4" />
                </span>
                <p className="text-[0.82rem] font-medium text-ink">No movements recorded yet</p>
              </div>
            ) : (
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Movement</th>
                      <th>Type</th>
                      <th>Location</th>
                      <th>Bucket</th>
                      <th className="th-right">Qty</th>
                      <th>Date</th>
                      <th>By / note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movementLines.map((l) => {
                      const delta = D(l.quantityDelta);
                      return (
                        <tr key={l.id}>
                          <td>
                            <span className="num font-semibold text-ink">{l.movement.movementNo}</span>
                            <span className="mt-0.5 block text-[0.66rem] text-ink-mute">Ref {humanise(l.movement.type)}</span>
                          </td>
                          <td>
                            <Badge tone={MOVEMENT_TONE[l.movement.type] ?? "neutral"} size="sm">
                              {MOVEMENT_LABEL[l.movement.type] ?? humanise(l.movement.type)}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap text-ink-soft">{l.location.code}</td>
                          <td className="whitespace-nowrap text-ink-soft">{bucketLabel(l.bucket)}</td>
                          <td className={cn("num td-right font-semibold", delta < 0 ? "text-crimson" : "text-moss")}>
                            <span className="inline-flex items-center gap-0.5">
                              {delta < 0 ? <ArrowDownRight className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
                              {delta > 0 ? "+" : ""}
                              {delta}
                            </span>
                          </td>
                          <td className="whitespace-nowrap text-ink-soft">
                            {formatDate(l.movement.businessDate, "dd MMM yyyy")}
                            <span className="block text-[0.66rem] text-ink-mute">{formatDate(l.movement.postedAt, "HH:mm")}</span>
                          </td>
                          <td className="max-w-[16rem]">
                            <span className="block text-[0.74rem] text-ink-soft">{l.movement.createdById ? (creatorName.get(l.movement.createdById) ?? "Team member") : "System"}</span>
                            {l.movement.notes ? <span className="mt-0.5 block truncate text-[0.68rem] text-ink-mute" title={l.movement.notes}>{l.movement.notes}</span> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {saleRef ? (
              <div className="border-t border-line bg-surface-2/40 px-4 py-3 text-[0.76rem] text-ink-soft">
                Last sold on invoice{" "}
                <Link href={`/invoices/${saleRef}`} className="font-semibold text-oxblood hover:underline">
                  view invoice
                </Link>
                {lastSaleLine ? ` on ${formatDate(lastSaleLine.movement.businessDate, "d MMM yyyy")}` : ""}.
              </div>
            ) : null}
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="Current holding" title="Where this piece is" />
            <CardBody className="space-y-3 pt-1">
              {heldBalances.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line px-3 py-4 text-center">
                  <p className="text-[0.8rem] font-semibold text-ink">No stock on hand</p>
                  <p className="mt-1 text-[0.72rem] leading-relaxed text-ink-mute">
                    {item.lifecycleStatus === "SOLD"
                      ? "This piece has been sold. Its ledger history remains for reference and returns."
                      : item.lifecycleStatus === "SCRAPPED"
                        ? "This piece has been scrapped and written off."
                        : "No quantity is currently held in any location."}
                  </p>
                </div>
              ) : (
                heldBalances.map((b) => (
                  <div key={b.id} className="rounded-xl border border-line bg-surface-2/50 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
                        <MapPin className="size-3.5 text-ink-mute" /> {b.location.code} · {b.location.name}
                      </span>
                      <StatusBadge status={b.bucket} size="sm" />
                    </div>
                    <p className="mt-1 text-[0.7rem] text-ink-mute">
                      {b.location.city ?? ""}
                      {b.location.state ? `, ${b.location.state}` : ""} · updated {formatDate(b.updatedAt, "d MMM yyyy, HH:mm")}
                    </p>
                  </div>
                ))
              )}
              {primary && can(user, "inventory.adjust") ? (
                <AdjustDialog
                  itemId={item.id}
                  itemCode={item.itemCode}
                  designName={design.name}
                  locationId={primary.locationId}
                  locationCode={primary.location.code}
                  currentBucket={primary.bucket}
                />
              ) : null}
              {primary && !can(user, "inventory.adjust") ? (
                <p className="text-[0.7rem] leading-relaxed text-ink-mute">Bucket adjustments need the <span className="font-semibold">inventory.adjust</span> permission.</p>
              ) : null}
            </CardBody>
          </Card>

          {seeCost ? (
            <Card>
              <CardHeader eyebrow="Landed cost" title="What this piece cost" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.8rem]">
                  <Row label="Metal (incl. wastage)" value={formatINR(item.costPurchase)} />
                  <Row label="Making" value={formatINR(item.costMaking)} />
                  <Row label="Stones" value={formatINR(item.costStone)} />
                  <Row label="Other costs" value={formatINR(item.costOther)} />
                  <Row label="Total landed cost" value={formatINR(item.totalCost)} strong />
                </dl>
                {pricing ? (
                  <div className="mt-3 rounded-xl border border-moss-line bg-moss-soft/40 px-3 py-2.5">
                    <p className="text-[0.66rem] font-semibold uppercase tracking-[0.12em] text-moss">Indicative gross margin</p>
                    <p className="num mt-0.5 text-[1.05rem] font-semibold text-ink">
                      {formatINR(toNumber(pricing.taxableValue) - toNumber(item.totalCost))}
                      <span className="ml-1.5 text-[0.72rem] font-medium text-ink-soft">
                        {toNumber(pricing.taxableValue) > 0
                          ? `${(((toNumber(pricing.taxableValue) - toNumber(item.totalCost)) / toNumber(pricing.taxableValue)) * 100).toFixed(1)}% of taxable value`
                          : ""}
                      </span>
                    </p>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader eyebrow="Provenance" title="Where it came from" />
            <CardBody className="space-y-2.5 pt-2 text-[0.78rem]">
              {grn ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ink-mute">
                      <Landmark className="size-3.5" /> Supplier
                    </span>
                    <Link href={`/parties/${grn.purchaseOrder.supplier.id}`} className="text-right font-medium text-oxblood hover:underline">
                      {grn.purchaseOrder.supplier.name}
                    </Link>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-mute">Purchase order</span>
                    <Link href={`/purchases/${grn.purchaseOrderId}`} className="num text-right font-medium text-oxblood hover:underline">
                      {grn.purchaseOrder.orderNo}
                    </Link>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-mute">Goods receipt</span>
                    <span className="num text-right font-medium text-ink">{grn.grnNo}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-mute">Received on</span>
                    <span className="text-right text-ink-soft">{formatDate(grn.receivedDate, "d MMM yyyy")}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-mute">Supplier invoice</span>
                    <span className="num text-right text-ink-soft">{grn.supplierInvoiceNo ?? "—"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-mute">Received into</span>
                    <span className="text-right text-ink-soft">{grn.location.code} · {grn.location.name}</span>
                  </div>
                </>
              ) : (
                <p className="text-[0.74rem] leading-relaxed text-ink-mute">
                  No goods receipt is linked to this piece. It may have been loaded as opening stock or migrated from an earlier system.
                </p>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Tag className="size-3.5" /> Item code
                </span>
                <span className="num text-right font-medium text-ink">{item.itemCode}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">Created</span>
                <span className="text-right text-ink-soft">{formatDateTime(item.createdAt)}</span>
              </div>
            </CardBody>
          </Card>

          <div className="rounded-2xl border border-line bg-surface-2/50 px-4 py-3.5 text-[0.72rem] leading-relaxed text-ink-mute">
            <p className="mb-1 inline-flex items-center gap-1.5 font-semibold text-ink-soft">
              <ShieldCheck className="size-3.5 text-moss" /> Ledger-grade record
            </p>
            Weights are stored as exact decimals and the stock ledger is append-only. This page reads the same balance projection that POS, transfers and reports rely on.
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
  mono,
}: {
  label: string;
  value: string;
  strong?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-ink-mute">{label}</dt>
      <dd className={cn("text-right", mono && "num", strong ? "font-semibold text-ink" : "text-ink-soft")}>{value}</dd>
    </div>
  );
}
