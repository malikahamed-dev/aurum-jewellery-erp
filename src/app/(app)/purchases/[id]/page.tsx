import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Banknote,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  Clock,
  MapPin,
  PackageCheck,
  Phone,
  ReceiptIndianRupee,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, formatDateTime, formatWeight, cn, toNumber } from "@/lib/utils";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { GrnDialog, SupplierPaymentDialog, type GrnLineOption } from "@/components/purchasing/po-actions";

export const metadata = { title: "Purchase order" };

function D(v: { toString(): string } | null | undefined) {
  return Number(v?.toString() ?? 0);
}

const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
  ADJUSTMENT: "Adjustment",
};

export default async function PurchaseOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requirePermission("purchase.view"), params]);

  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: { include: { supplierProfile: true } },
      location: true,
      lines: {
        include: { variant: { include: { design: { select: { name: true, imageKey: true, category: { select: { name: true } } } } } } },
        orderBy: { id: "asc" },
      },
      receipts: {
        include: {
          location: { select: { code: true } },
          lines: {
            include: {
              item: { select: { id: true, itemCode: true, netWeight: true, grossWeight: true, purity: true } },
              variant: { include: { design: { select: { name: true } } } },
            },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { receivedDate: "desc" },
      },
      payments: { orderBy: { paymentDate: "desc" } },
    },
  });

  if (!po) notFound();
  const hasAccess = user.allLocations || user.locations.some((l) => l.id === po.locationId);
  if (!hasAccess) notFound();

  const creator = po.createdById ? await prisma.user.findUnique({ where: { id: po.createdById }, select: { name: true } }) : null;
  const receiptUserIds = [...new Set(po.receipts.map((r) => r.postedById).filter((x): x is string => Boolean(x)))];
  const receiptUsers = receiptUserIds.length
    ? await prisma.user.findMany({ where: { id: { in: receiptUserIds } }, select: { id: true, name: true } })
    : [];
  const userMap = new Map(receiptUsers.map((u) => [u.id, u.name]));

  const totalOrdered = po.lines.reduce((s, l) => s + l.quantity, 0);
  const totalReceived = po.lines.reduce((s, l) => s + l.receivedQty, 0);
  const balance = Math.max(0, toNumber(po.totalAmount) - toNumber(po.amountPaid));
  const paidPct = toNumber(po.totalAmount) > 0 ? Math.min(100, (toNumber(po.amountPaid) / toNumber(po.totalAmount)) * 100) : 0;
  const receivedPct = totalOrdered > 0 ? Math.min(100, (totalReceived / totalOrdered) * 100) : 0;
  const isOpen = po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";
  const overdue = isOpen && po.expectedDate && po.expectedDate.getTime() < Date.now();
  const supplier = po.supplier;
  const profile = supplier.supplierProfile;

  const grnLines: GrnLineOption[] = po.lines
    .filter((l) => l.quantity - l.receivedQty > 0)
    .map((l) => ({
      id: l.id,
      description: l.description,
      purity: l.purity,
      remaining: l.quantity - l.receivedQty,
      estimatedGrossWeight: l.estimatedGrossWeight.toFixed(3),
      ratePerGram: l.ratePerGram.toFixed(2),
      makingType: l.makingType,
      makingValue: l.makingValue.toFixed(2),
      wastagePct: l.wastagePct.toFixed(2),
      stoneValuePerPiece: l.stoneValuePerPiece.toFixed(2),
    }));

  const steps = [
    { title: "Order placed", at: po.orderDate, who: creator?.name ?? "—", caption: `${totalOrdered} piece${totalOrdered === 1 ? "" : "s"} ordered from ${supplier.name}.` },
    {
      title: "Goods received",
      at: po.receipts[0]?.receivedDate ?? null,
      who: po.receipts[0]?.postedById ? (userMap.get(po.receipts[0].postedById!) ?? "Team member") : null,
      caption:
        totalReceived === 0
          ? "No pieces received yet. Post a goods receipt when the parcel arrives."
          : totalReceived >= totalOrdered
            ? "All ordered pieces are in stock."
            : `${totalReceived} of ${totalOrdered} pieces received so far.`,
    },
    {
      title: "Settled with supplier",
      at: balance <= 0.5 && toNumber(po.totalAmount) > 0 ? po.payments[0]?.paymentDate ?? null : null,
      who: null,
      caption: balance <= 0.5 && toNumber(po.totalAmount) > 0 ? "Purchase order fully paid." : `${formatINR(balance)} still payable to the supplier.`,
    },
  ];

  return (
    <div className="animate-rise">
      <Link href="/purchases" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Purchases
      </Link>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-1.5">Purchase order</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="num font-display text-[1.65rem] font-medium leading-tight text-ink sm:text-[1.9rem]">{po.orderNo}</h1>
            <StatusBadge status={po.status} />
            {overdue ? <Badge tone="crimson" size="sm">Overdue</Badge> : null}
          </div>
          <p className="mt-1.5 text-[0.84rem] text-ink-soft">
            {supplier.name} · {totalOrdered} piece{totalOrdered === 1 ? "" : "s"} · placed {formatDate(po.orderDate, "d MMM yyyy")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOpen && can(user, "purchase.receive") && grnLines.length > 0 ? (
            <GrnDialog purchaseOrderId={po.id} orderNo={po.orderNo} lines={grnLines} />
          ) : null}
          {can(user, "finance.payment") && balance > 0.5 ? (
            <SupplierPaymentDialog purchaseOrderId={po.id} orderNo={po.orderNo} supplierName={supplier.name} balance={balance} />
          ) : null}
        </div>
      </div>

      {/* Order at a glance */}
      <div className="card paper-grain relative mb-5 overflow-hidden">
        <div className="grid gap-0 md:grid-cols-[1.35fr_1fr]">
          <div className="flex items-start gap-3 px-5 py-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink-soft">
              <Truck className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Supplier</p>
              <Link href={`/parties/${supplier.id}`} className="mt-0.5 block font-display text-[1.15rem] font-medium leading-tight text-ink hover:text-oxblood hover:underline">
                {supplier.name}
              </Link>
              <p className="mt-0.5 text-[0.74rem] text-ink-mute">
                {profile?.category ?? "Supplier"}
                {supplier.phone ? ` · ${supplier.phone}` : ""}
                {profile && profile.paymentTermsDays > 0 ? ` · ${profile.paymentTermsDays}-day terms` : ""}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.68rem]">
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-ink-soft">
                  <MapPin className="size-3" /> Receive into {po.location.code} · {po.location.name}
                </span>
                {po.expectedDate ? (
                  <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", overdue ? "border-crimson-line bg-crimson-soft/60 text-crimson" : "border-line bg-surface text-ink-soft")}>
                    <CalendarClock className="size-3" /> {overdue ? "Was due" : "Expected"} {formatDate(po.expectedDate, "d MMM yyyy")}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-px border-t border-line bg-line md:border-l md:border-t-0">
            <div className="bg-surface px-4 py-4">
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Order value</p>
              <p className="num mt-1 font-display text-[1.3rem] font-semibold leading-tight text-ink">{formatINR(po.totalAmount)}</p>
              <p className="mt-0.5 text-[0.68rem] text-ink-mute">incl. {formatINR(po.taxAmount)} GST</p>
            </div>
            <div className="bg-surface px-4 py-4">
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Balance payable</p>
              <p className={cn("num mt-1 font-display text-[1.3rem] font-semibold leading-tight", balance > 0.5 ? "text-ochre" : "text-moss")}>{balance > 0.5 ? formatINR(balance) : "Settled"}</p>
              <p className="mt-0.5 text-[0.68rem] text-ink-mute">{formatINR(po.amountPaid)} paid</p>
            </div>
            <div className="col-span-2 bg-surface px-4 py-3.5">
              <div className="mb-1.5 flex items-center justify-between text-[0.7rem]">
                <span className="text-ink-mute">Receiving progress</span>
                <span className="num font-semibold text-ink">
                  {totalReceived} / {totalOrdered} pieces
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className={cn("h-full rounded-full", receivedPct >= 100 ? "bg-moss" : "bg-gradient-to-r from-brass to-brass-deep")} style={{ width: `${receivedPct}%` }} />
              </div>
              <div className="mb-1.5 mt-3 flex items-center justify-between text-[0.7rem]">
                <span className="text-ink-mute">Payment progress</span>
                <span className="num font-semibold text-ink">{Math.round(paidPct)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className={cn("h-full rounded-full", paidPct >= 100 ? "bg-moss" : "bg-oxblood/70")} style={{ width: `${paidPct}%` }} />
              </div>
            </div>
          </div>
        </div>
        {po.notes ? (
          <div className="border-t border-dashed border-line bg-surface/60 px-5 py-3 text-[0.78rem] leading-relaxed text-ink-soft">
            <span className="mr-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Notes</span>
            <span className="whitespace-pre-line">{po.notes}</span>
          </div>
        ) : null}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          {/* Lines */}
          <Card className="overflow-hidden">
            <CardHeader eyebrow={`${po.lines.length} line${po.lines.length === 1 ? "" : "s"} · ${totalOrdered} piece${totalOrdered === 1 ? "" : "s"}`} title="Ordered pieces" />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Design</th>
                    <th>Purity</th>
                    <th className="th-right">Est. gross</th>
                    <th className="th-right">Est. net</th>
                    <th className="th-right">Rate / g</th>
                    <th>Making</th>
                    <th className="th-right">Line total</th>
                    <th className="th-center">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {po.lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <p className="font-semibold text-ink">{l.variant?.design.name ?? l.description}</p>
                        <p className="mt-0.5 text-[0.69rem] text-ink-mute">
                          {l.variant?.design.category.name ?? "Jewellery"} · qty {l.quantity}
                          {l.variant ? ` · ${l.variant.sku}` : ""}
                        </p>
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">
                        {l.purity}
                        <span className="block text-[0.64rem] text-ink-mute">{l.metalType.charAt(0) + l.metalType.slice(1).toLowerCase()}</span>
                      </td>
                      <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(l.estimatedGrossWeight, "g", 3)}</td>
                      <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(l.estimatedNetWeight, "g", 3)}</td>
                      <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(l.ratePerGram)}</td>
                      <td className="whitespace-nowrap text-[0.74rem] text-ink-soft">
                        {l.makingType === "PERCENT" ? `${D(l.makingValue)}% of metal` : l.makingType === "PER_GRAM" ? `${formatINR(l.makingValue)}/g` : formatINR(l.makingValue)}
                        {D(l.wastagePct) > 0 ? <span className="block text-[0.64rem] text-ink-mute">+ {D(l.wastagePct)}% wastage</span> : null}
                      </td>
                      <td className="num td-right font-semibold text-ink">{formatINR(l.lineTotal)}</td>
                      <td className="td-center">
                        <div className="mx-auto w-20">
                          <p className="num mb-1 text-center text-[0.7rem] font-semibold text-ink">
                            {l.receivedQty} / {l.quantity}
                          </p>
                          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                            <div className={cn("h-full rounded-full", l.receivedQty >= l.quantity ? "bg-moss" : l.receivedQty > 0 ? "bg-brass" : "bg-transparent")} style={{ width: `${Math.min(100, (l.receivedQty / Math.max(1, l.quantity)) * 100)}%` }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line bg-surface-2/40 px-4 py-3">
              <div className="ml-auto w-full max-w-xs space-y-1.5 text-[0.78rem]">
                <div className="flex justify-between text-ink-soft">
                  <span>Subtotal</span>
                  <span className="num font-medium text-ink">{formatINR(po.subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-soft">
                  <span>GST</span>
                  <span className="num font-medium text-ink">{formatINR(po.taxAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-line pt-1.5 font-semibold text-ink">
                  <span>Order total</span>
                  <span className="num font-display text-[1.02rem] text-oxblood">{formatINR(po.totalAmount)}</span>
                </div>
              </div>
            </div>
          </Card>

          {/* Goods receipts */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Inward stock"
              title="Goods receipts"
              subtitle="Each receipt creates serialized pieces and posts a purchase movement to the stock ledger."
            />
            {po.receipts.length === 0 ? (
              <div className="border-t border-line px-5 py-10 text-center">
                <span className="mx-auto mb-3 grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                  <PackageCheck className="size-4" />
                </span>
                <p className="text-[0.82rem] font-medium text-ink">Nothing received yet</p>
                <p className="mx-auto mt-1 max-w-sm text-[0.74rem] leading-relaxed text-ink-mute">
                  When the supplier’s parcel arrives, post a goods receipt to weigh each piece and bring it into available stock at {po.location.code}.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line/70 border-t border-line">
                {po.receipts.map((grn) => (
                  <li key={grn.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="num text-[0.84rem] font-semibold text-ink">{grn.grnNo}</span>
                          <Badge tone={grn.status === "POSTED" ? "moss" : "neutral"} size="sm">
                            {grn.status.toLowerCase()}
                          </Badge>
                          <span className="text-[0.7rem] text-ink-mute">
                            {grn.lines.length} piece{grn.lines.length === 1 ? "" : "s"} · {formatWeight(grn.lines.reduce((s, l) => s + D(l.netWeight), 0), "g", 3)} net
                          </span>
                        </div>
                        <p className="mt-1 text-[0.72rem] text-ink-mute">
                          Received {formatDate(grn.receivedDate, "d MMM yyyy")}
                          {grn.supplierInvoiceNo ? ` · supplier invoice ${grn.supplierInvoiceNo}${grn.supplierInvoiceDate ? ` dated ${formatDate(grn.supplierInvoiceDate, "d MMM yyyy")}` : ""}` : ""}
                          {grn.postedById ? ` · posted by ${userMap.get(grn.postedById) ?? "team member"}` : ""}
                        </p>
                        {grn.notes ? <p className="mt-1 text-[0.74rem] text-ink-soft">{grn.notes}</p> : null}
                      </div>
                      <span className="num text-[0.82rem] font-semibold text-ink">{formatINR(grn.lines.reduce((s, l) => s + D(l.lineTotal), 0))}</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {grn.lines.map((l) => (
                        <Link
                          key={l.id}
                          href={l.item ? `/inventory/${l.item.id}` : "/inventory"}
                          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/70 px-2 py-0.5 text-[0.66rem] text-ink-soft transition-colors hover:border-brass hover:text-oxblood"
                        >
                          <span className="num font-semibold text-ink">{l.item?.itemCode ?? l.description}</span>
                          <span className="text-ink-mute">
                            {formatWeight(l.netWeight, "g", 3)} · {l.purity}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Payments */}
          <Card className="overflow-hidden">
            <CardHeader eyebrow="Settlement" title="Payments to supplier" />
            {po.payments.length === 0 ? (
              <div className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No payments recorded against this purchase order yet.</div>
            ) : (
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Date</th>
                      <th>Method</th>
                      <th>Reference</th>
                      <th className="th-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {po.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="num font-semibold text-ink">{p.paymentNo}</td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(p.paymentDate, "dd MMM yyyy")}</td>
                        <td className="text-ink-soft">{METHOD_LABEL[p.method] ?? p.method}</td>
                        <td className="text-ink-soft">
                          {p.reference ?? "—"}
                          {p.notes ? <span className="block text-[0.68rem] text-ink-mute">{p.notes}</span> : null}
                        </td>
                        <td className="num td-right font-semibold text-moss">{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="Progress" title="Order timeline" />
            <CardBody className="pt-1">
              <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[0.68rem] before:top-2 before:w-px before:bg-line">
                {steps.map((s, i) => {
                  const done = Boolean(s.at);
                  const current = !done && (i === 0 || Boolean(steps[i - 1]?.at)) && po.status !== "CANCELLED";
                  return (
                    <li key={s.title} className="relative flex gap-3">
                      <span
                        className={cn(
                          "relative z-10 mt-0.5 grid size-[1.4rem] shrink-0 place-items-center rounded-full border text-[0.6rem] font-bold",
                          done && "border-moss-line bg-moss text-white",
                          current && "border-oxblood bg-oxblood text-[#fdf6ec]",
                          !done && !current && "border-line bg-surface text-ink-faint",
                        )}
                      >
                        {done ? <CheckCircle2 className="size-3.5" /> : i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-[0.8rem] font-semibold leading-tight", done || current ? "text-ink" : "text-ink-mute")}>{s.title}</p>
                        {s.at ? (
                          <p className="mt-0.5 text-[0.68rem] text-ink-mute">
                            {formatDate(s.at, "d MMM yyyy")} · {s.who}
                          </p>
                        ) : null}
                        <p className="mt-0.5 text-[0.7rem] leading-relaxed text-ink-soft">{s.caption}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardBody>
          </Card>

          <Card>
            <CardHeader eyebrow="Supplier" title="Contact & terms" />
            <CardBody className="space-y-2.5 pt-2 text-[0.78rem]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <UserRound className="size-3.5" /> Party
                </span>
                <Link href={`/parties/${supplier.id}`} className="text-right font-medium text-oxblood hover:underline">
                  {supplier.name}
                </Link>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Phone className="size-3.5" /> Phone
                </span>
                <span className="text-right text-ink-soft">{supplier.phone ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">GSTIN</span>
                <span className="num text-right text-ink-soft">{supplier.gstin ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">City / State</span>
                <span className="text-right text-ink-soft">{[supplier.city, supplier.state].filter(Boolean).join(", ") || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <ReceiptIndianRupee className="size-3.5" /> Payment terms
                </span>
                <span className="text-right text-ink-soft">{profile && profile.paymentTermsDays > 0 ? `${profile.paymentTermsDays} days` : "On delivery"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">Category</span>
                <span className="text-right text-ink-soft">{profile?.category ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <MapPin className="size-3.5" /> Receiving location
                </span>
                <span className="text-right text-ink-soft">
                  {po.location.code} · {po.location.name}
                </span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader eyebrow="Reference" title="Record details" />
            <CardBody className="space-y-2 pt-2 text-[0.75rem]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <ClipboardList className="size-3.5" /> Order no.
                </span>
                <span className="num font-medium text-ink">{po.orderNo}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Clock className="size-3.5" /> Created
                </span>
                <span className="text-right text-ink-soft">{formatDateTime(po.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Banknote className="size-3.5" /> Paid to date
                </span>
                <span className="num text-right font-medium text-ink">{formatINR(po.amountPaid)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Wallet className="size-3.5" /> Outstanding
                </span>
                <span className={cn("num text-right font-semibold", balance > 0.5 ? "text-ochre" : "text-moss")}>{formatINR(balance)}</span>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
