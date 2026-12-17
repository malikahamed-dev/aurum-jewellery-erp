import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  CircleAlert,
  FileText,
  History,
  MapPin,
  PackageCheck,
  Phone,
  ReceiptText,
  ShieldAlert,
  Sparkles,
  UserRound,
} from "lucide-react";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, formatDateTime, formatWeight, toNumber, cn } from "@/lib/utils";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PieceArt } from "@/components/piece-art";
import { WholesaleActions } from "@/components/wholesale/order-actions";

export const metadata = { title: "Wholesale order" };

function D(v: { toString(): string } | null | undefined) {
  return Number(v?.toString() ?? 0);
}

export default async function WholesaleOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requirePermission("wholesale.view"), params]);

  const order = await prisma.salesOrder.findUnique({
    where: { id },
    include: {
      party: { include: { dealerProfile: true } },
      location: true,
      lines: {
        include: {
          stockObject: {
            include: {
              item: {
                include: {
                  variant: {
                    include: { design: { select: { name: true, collection: true, imageKey: true, category: { select: { name: true } } } } },
                  },
                },
              },
            },
          },
        },
        orderBy: { description: "asc" },
      },
      invoices: {
        select: { id: true, invoiceNo: true, status: true, businessDate: true, grandTotal: true, amountPaid: true, creditTotal: true },
      },
    },
  });

  if (!order) notFound();
  if (!user.allLocations && !user.locations.some((l) => l.id === order.locationId)) notFound();

  const invoiceIds = order.invoices.map((i) => i.id);
  const [exposureInvoices, otherOpenAgg, movements, users] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { partyId: order.partyId, status: { not: "CANCELLED" } },
      select: { id: true, grandTotal: true, amountPaid: true, creditTotal: true },
    }),
    prisma.salesOrder.aggregate({
      where: { partyId: order.partyId, status: "CONFIRMED", id: { not: order.id } },
      _sum: { grandTotal: true },
    }),
    prisma.stockMovement.findMany({
      where: {
        OR: [
          { referenceType: "SALES_ORDER", referenceId: order.id },
          ...(invoiceIds.length ? [{ referenceType: "SALES_INVOICE", referenceId: { in: invoiceIds } }] : []),
        ],
      },
      include: {
        lines: {
          include: {
            location: { select: { code: true } },
            stockObject: { include: { item: { select: { itemCode: true } } } },
          },
        },
      },
      orderBy: [{ businessDate: "desc" }, { postedAt: "desc" }],
    }),
    prisma.user.findMany({
      where: { id: { in: [order.createdById, order.approvedById].filter((x): x is string => Boolean(x)) } },
      select: { id: true, name: true },
    }),
  ]);

  const userName = new Map(users.map((u) => [u.id, u.name]));
  const unpaid = exposureInvoices.reduce(
    (s, i) => s + Math.max(0, D(i.grandTotal) - D(i.amountPaid) - D(i.creditTotal)),
    0,
  );
  const openOrders = D(otherOpenAgg._sum.grandTotal);
  const exposure = unpaid + openOrders;
  const grand = D(order.grandTotal);
  const projected = exposure + (order.status === "QUOTATION" ? grand : 0);
  const dealer = order.party.dealerProfile;
  const creditLimit = dealer ? D(dealer.creditLimit) : 0;
  const creditPct = creditLimit > 0 ? Math.min(100, (projected / creditLimit) * 100) : 0;
  const overLimit = creditLimit > 0 && projected > creditLimit;

  const expired = order.status === "QUOTATION" && order.validUntil && order.validUntil.getTime() < Date.now();
  const canApprove = can(user, "wholesale.approve");
  const canDispatch = can(user, "wholesale.dispatch");
  const canCreate = can(user, "wholesale.create");

  const totalPieces = order.lines.reduce((s, l) => s + l.quantity, 0);
  const totalNet = order.lines.reduce((s, l) => s + D(l.netWeight), 0);
  const showIgst = order.lines.some((l) => D(l.igstAmount) > 0);
  const cgst = order.lines.reduce((s, l) => s + D(l.cgstAmount), 0);
  const sgst = order.lines.reduce((s, l) => s + D(l.sgstAmount), 0);
  const igst = order.lines.reduce((s, l) => s + D(l.igstAmount), 0);

  return (
    <div className="animate-rise">
      <Link
        href="/wholesale"
        className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood"
      >
        <ChevronLeft className="size-3.5" /> Wholesale order book
      </Link>

      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="eyebrow mb-1.5">Wholesale quotation &amp; order</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="num font-display text-[1.65rem] font-medium leading-tight text-ink sm:text-[1.9rem]">{order.orderNo}</h1>
            <StatusBadge status={order.status} />
            {expired ? <Badge tone="crimson">Expired</Badge> : null}
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.84rem] text-ink-soft">
            <Link href={`/parties/${order.partyId}`} className="font-medium text-ink hover:text-oxblood hover:underline">
              {order.party.name}
            </Link>
            {order.party.dealerProfile?.firmName ? <span className="text-ink-mute">· {order.party.dealerProfile.firmName}</span> : null}
            <span className="text-ink-faint">·</span>
            <span>{order.location.name}</span>
          </p>
        </div>
        <WholesaleActions
          orderId={order.id}
          orderNo={order.orderNo}
          status={order.status}
          canApprove={canApprove}
          canDispatch={canDispatch}
          canCreate={canCreate}
          grandTotalLabel={formatINR(order.grandTotal, { decimals: 0 })}
        />
      </div>

      {/* ── Lifecycle strip ───────────────────────────────────── */}
      <div className="card mb-5 overflow-hidden">
        <div className="grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
          {[
            {
              title: "Quotation",
              caption: order.createdAt ? formatDate(order.createdAt, "d MMM, HH:mm") : "Prepared",
              state: "done",
            },
            {
              title: "Confirmed",
              caption: order.approvedAt ? formatDate(order.approvedAt, "d MMM, HH:mm") : "Reserves the pieces",
              state: order.status === "QUOTATION" ? (expired ? "blocked" : "current") : "done",
            },
            {
              title: "Dispatched",
              caption: order.completedAt ? formatDate(order.completedAt, "d MMM, HH:mm") : "Raises the tax invoice",
              state: order.status === "CONFIRMED" ? "current" : order.status === "COMPLETED" ? "done" : order.status === "CANCELLED" ? "muted" : "upcoming",
            },
            {
              title: "Invoiced",
              caption: order.invoices[0]?.invoiceNo ?? "On dispatch",
              state: order.status === "COMPLETED" ? "done" : "upcoming",
            },
          ].map((step, i) => (
            <div key={step.title} className="flex items-start gap-2.5 px-4 py-3">
              <span
                className={cn(
                  "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-[0.66rem] font-bold",
                  step.state === "done" && "border-moss-line bg-moss-soft text-moss",
                  step.state === "current" && "border-oxblood bg-oxblood text-[#fdf6ec]",
                  step.state === "blocked" && "border-crimson-line bg-crimson-soft text-crimson",
                  (step.state === "upcoming" || step.state === "muted") && "border-line bg-surface-2 text-ink-mute",
                )}
              >
                {step.state === "done" ? <BadgeCheck className="size-3.5" /> : step.state === "blocked" ? <CircleAlert className="size-3.5" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className={cn("text-[0.8rem] font-semibold", step.state === "upcoming" || step.state === "muted" ? "text-ink-mute" : "text-ink")}>
                  {step.title}
                </p>
                <p className="mt-0.5 truncate text-[0.68rem] text-ink-mute">{step.caption}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Contextual banners ────────────────────────────────── */}
      {order.status === "QUOTATION" ? (
        <div className={cn("mb-5 flex items-start gap-3 rounded-2xl border px-4 py-3.5", expired ? "border-crimson-line bg-crimson-soft/50" : "border-brass-line bg-brass-soft/50")}>
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", expired ? "bg-crimson text-white" : "bg-brass text-white")}>
            {expired ? <CircleAlert className="size-4" /> : <Sparkles className="size-4" />}
          </span>
          <div className="min-w-0 flex-1 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">
              {expired ? "This quotation has expired." : "This is a quotation — stock is not yet held."}
            </p>
            <p className="mt-0.5">
              {expired
                ? "Metal rates have moved on since it was prepared. Create a fresh quotation so the dealer gets current pricing."
                : `Confirming reserves ${totalPieces} piece${totalPieces === 1 ? "" : "s"} at ${order.location.code} and checks the dealer’s credit limit. Dispatch is a separate step that raises the tax invoice.`}
            </p>
          </div>
        </div>
      ) : order.status === "CONFIRMED" ? (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-slateblue-line bg-slateblue-soft/50 px-4 py-3.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slateblue text-white">
            <PackageCheck className="size-4" />
          </span>
          <div className="min-w-0 flex-1 text-[0.8rem] leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">Order confirmed — pieces are reserved at {order.location.code}.</p>
            <p className="mt-0.5">
              Reserved stock cannot be sold at the counter or transferred. Dispatching raises the wholesale tax invoice, posts the sale to the stock ledger and releases the reservation.
            </p>
          </div>
        </div>
      ) : order.status === "COMPLETED" && order.invoices[0] ? (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-moss-line bg-moss-soft/60 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-moss text-white">
              <ReceiptText className="size-4" />
            </span>
            <div className="text-[0.8rem] leading-relaxed text-ink-soft">
              <p className="font-semibold text-ink">Dispatched on tax invoice {order.invoices[0].invoiceNo}.</p>
              <p className="mt-0.5">
                Billed {formatDate(order.invoices[0].businessDate, "d MMM yyyy")} · {formatINR(order.invoices[0].grandTotal)} ·{" "}
                {D(order.invoices[0].amountPaid) + D(order.invoices[0].creditTotal) >= D(order.invoices[0].grandTotal) ? "settled" : `${formatINR(D(order.invoices[0].grandTotal) - D(order.invoices[0].amountPaid) - D(order.invoices[0].creditTotal))} outstanding`}
              </p>
            </div>
          </div>
          <Link
            href={`/invoices/${order.invoices[0].id}`}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-[0.6rem] border border-line-strong bg-surface px-3.5 text-[0.8rem] font-medium text-ink transition-colors hover:border-brass sm:self-auto"
          >
            View invoice <ArrowRight className="size-3.5" />
          </Link>
        </div>
      ) : order.status === "CANCELLED" ? (
        <div className="mb-5 flex items-center gap-2.5 rounded-2xl border border-line bg-surface-2/70 px-4 py-3 text-[0.8rem] text-ink-soft">
          <CircleAlert className="size-4 shrink-0 text-ink-mute" />
          This order was cancelled. Any reservation it held has been released back to available stock.
        </div>
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* ── Left column ─────────────────────────────────────── */}
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow={`${totalPieces} piece${totalPieces === 1 ? "" : "s"} · ${formatWeight(totalNet, "g", 3)} net`}
              title="Pieces on this order"
              subtitle="Prices are snapshotted from the metal rate at the time the quotation was prepared."
            />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Piece</th>
                    <th className="th-right">Net wt</th>
                    <th className="th-right">Rate / g</th>
                    <th className="th-right">Gross value</th>
                    <th className="th-right">Trade disc.</th>
                    <th className="th-right">Taxable</th>
                    <th className="th-right">GST</th>
                    <th className="th-right">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((l) => {
                    const item = l.stockObject.item;
                    const design = item?.variant.design;
                    const gst = D(l.cgstAmount) + D(l.sgstAmount) + D(l.igstAmount);
                    return (
                      <tr key={l.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <PieceArt imageKey={item?.imageKey ?? design?.imageKey ?? null} className="size-11 shrink-0" rounded="rounded-lg" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{design?.name ?? l.description}</p>
                              <p className="mt-0.5 truncate text-[0.7rem] text-ink-mute">
                                {item ? (
                                  <Link href={`/inventory/${item.id}`} className="num hover:text-oxblood hover:underline">
                                    {item.itemCode}
                                  </Link>
                                ) : (
                                  "—"
                                )}
                                {" · "}
                                {design?.category.name ?? "Jewellery"} · {l.purity} · {formatWeight(l.grossWeight, "g", 3)} gross
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(l.netWeight, "g", 3)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(l.metalRate)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">
                          {formatINR(D(l.metalValue) + D(l.makingCharge) + D(l.wastageAmount) + D(l.stoneValue) + D(l.otherCharges))}
                        </td>
                        <td className="num td-right whitespace-nowrap text-moss">
                          {D(l.discount) > 0 ? `−${formatINR(l.discount)}` : "—"}
                        </td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(l.taxableValue)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">
                          {formatINR(gst)}
                          <span className="block text-[0.64rem] text-ink-mute">
                            {D(l.igstRate) > 0 ? `${D(l.igstRate)}% IGST` : `${D(l.cgstRate) + D(l.sgstRate)}%`}
                          </span>
                        </td>
                        <td className="num td-right whitespace-nowrap font-semibold text-ink">{formatINR(l.lineTotal)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Stock ledger"
              title="Ledger postings"
              subtitle="Reservations, releases and the sale are permanently recorded against this order."
            />
            {movements.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center">
                <span className="grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                  <History className="size-4" />
                </span>
                <p className="text-[0.82rem] font-medium text-ink">Nothing posted yet</p>
                <p className="max-w-sm text-[0.74rem] leading-relaxed text-ink-mute">
                  A quotation does not touch the stock ledger. Confirming writes the reservation; dispatching writes the sale.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line/70 border-t border-line">
                {movements.map((m) => (
                  <li key={m.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="num text-[0.8rem] font-semibold text-ink">{m.movementNo}</span>
                        <Badge tone={m.type === "SALE" ? "oxblood" : m.type === "TRANSFER_RESERVE" ? "slate" : "neutral"} size="sm">
                          {m.type.replaceAll("_", " ").toLowerCase()}
                        </Badge>
                      </div>
                      <span className="text-[0.7rem] text-ink-mute">
                        {formatDate(m.businessDate, "d MMM yyyy")} · {movementActor(m.createdById ? userName.get(m.createdById) : null)}
                      </span>
                    </div>
                    {m.notes ? <p className="mt-1 text-[0.74rem] text-ink-soft">{m.notes}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.lines.map((line) => {
                        const code = line.stockObject.item?.itemCode ?? "Piece";
                        return (
                          <span
                            key={line.id}
                            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/70 px-2 py-0.5 text-[0.66rem] text-ink-soft"
                          >
                            <span className="num font-medium text-ink">{code}</span>
                            <span className="text-ink-mute">
                              {line.location.code} · {line.bucket.toLowerCase()}
                            </span>
                            <span className={cn("num font-semibold", D(line.quantityDelta) < 0 ? "text-crimson" : "text-moss")}>
                              {D(line.quantityDelta) > 0 ? "+" : ""}
                              {D(line.quantityDelta)}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* ── Right column ────────────────────────────────────── */}
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="Summary" title="Order value" />
            <CardBody className="pt-2">
              <dl className="space-y-1.5 text-[0.8rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Gross value</dt>
                  <dd className="num text-ink-soft">{formatINR(order.subtotal)}</dd>
                </div>
                {D(order.discountTotal) > 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-moss">Trade discount</dt>
                    <dd className="num text-moss">−{formatINR(order.discountTotal)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Taxable value</dt>
                  <dd className="num text-ink-soft">{formatINR(order.taxableValue)}</dd>
                </div>
                {showIgst ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">IGST · inter-state</dt>
                    <dd className="num text-ink-soft">{formatINR(igst)}</dd>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-mute">CGST</dt>
                      <dd className="num text-ink-soft">{formatINR(cgst)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-mute">SGST</dt>
                      <dd className="num text-ink-soft">{formatINR(sgst)}</dd>
                    </div>
                  </>
                )}
                {D(order.roundOff) !== 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">Round off</dt>
                    <dd className="num text-ink-soft">{formatINR(order.roundOff)}</dd>
                  </div>
                ) : null}
                <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-ink/15 pt-2.5">
                  <dt className="font-display text-[1rem] font-semibold text-ink">Order total</dt>
                  <dd className="num font-display text-[1.3rem] font-semibold text-oxblood">{formatINR(order.grandTotal)}</dd>
                </div>
              </dl>

              <dl className="mt-4 space-y-2 border-t border-dashed border-line pt-3 text-[0.76rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Prepared</dt>
                  <dd className="text-right text-ink-soft">
                    {formatDate(order.createdAt, "d MMM yyyy, HH:mm")}
                    {order.createdById && userName.get(order.createdById) ? ` · ${userName.get(order.createdById)}` : ""}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Valid until</dt>
                  <dd className={cn("text-right", expired ? "font-semibold text-crimson" : "text-ink-soft")}>
                    {order.validUntil ? formatDate(order.validUntil, "d MMM yyyy") : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Expected delivery</dt>
                  <dd className="text-right text-ink-soft">
                    {order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate, "d MMM yyyy") : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Payment terms</dt>
                  <dd className="text-right text-ink-soft">{order.paymentTermsDays > 0 ? `Credit ${order.paymentTermsDays} days from invoice` : "Due on dispatch"}</dd>
                </div>
                {order.approvedAt ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">Confirmed</dt>
                    <dd className="text-right text-ink-soft">
                      {formatDate(order.approvedAt, "d MMM yyyy, HH:mm")}
                      {order.approvedById && userName.get(order.approvedById) ? ` · ${userName.get(order.approvedById)}` : ""}
                    </dd>
                  </div>
                ) : null}
                {order.completedAt ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">Dispatched</dt>
                    <dd className="text-right text-ink-soft">{formatDate(order.completedAt, "d MMM yyyy, HH:mm")}</dd>
                  </div>
                ) : null}
              </dl>

              {order.notes ? (
                <div className="mt-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5 text-[0.76rem] leading-relaxed text-ink-soft">
                  <p className="mb-0.5 flex items-center gap-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">
                    <FileText className="size-3" /> Notes
                  </p>
                  <p className="whitespace-pre-line">{order.notes}</p>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Dealer"
              title={order.party.dealerProfile?.firmName ?? order.party.name}
              subtitle={order.party.city ? `${order.party.city}${order.party.state ? `, ${order.party.state}` : ""}` : (order.party.state ?? undefined)}
              action={
                <Link href={`/parties/${order.partyId}`} className="text-[0.74rem] font-semibold text-oxblood hover:underline">
                  Profile
                </Link>
              }
            />
            <CardBody className="space-y-3 pt-2">
              <div className="flex items-center gap-2.5 text-[0.78rem] text-ink-soft">
                <UserRound className="size-3.5 shrink-0 text-ink-mute" />
                <span className="truncate">{order.party.name}</span>
              </div>
              {order.party.phone ? (
                <div className="flex items-center gap-2.5 text-[0.78rem] text-ink-soft">
                  <Phone className="size-3.5 shrink-0 text-ink-mute" />
                  <span className="num">{order.party.phone}</span>
                </div>
              ) : null}
              {order.party.gstin ? (
                <div className="flex items-center gap-2.5 text-[0.78rem] text-ink-soft">
                  <MapPin className="size-3.5 shrink-0 text-ink-mute" />
                  <span className="num">{order.party.gstin}</span>
                </div>
              ) : null}

              {dealer ? (
                <div className="border-t border-dashed border-line pt-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone="brass" size="sm">
                      {dealer.priceTier}
                    </Badge>
                    <Badge tone="neutral" size="sm">
                      {D(dealer.discountPct)}% trade discount
                    </Badge>
                  </div>
                  {creditLimit > 0 ? (
                    <>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-[0.74rem]">
                        <span className="text-ink-mute">Credit utilisation{order.status === "QUOTATION" ? " incl. this quote" : ""}</span>
                        <span className={cn("num font-semibold", overLimit ? "text-crimson" : "text-ink")}>
                          {formatINR(projected, { compact: true, decimals: 2 })} / {formatINR(creditLimit, { compact: true, decimals: 2 })}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn("h-full rounded-full", overLimit ? "bg-crimson" : creditPct > 80 ? "bg-ochre" : "bg-gradient-to-r from-brass to-brass-deep")}
                          style={{ width: `${Math.max(3, creditPct)}%` }}
                        />
                      </div>
                      {overLimit ? (
                        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-crimson-line bg-crimson-soft/60 px-2.5 py-2 text-[0.7rem] leading-snug text-crimson">
                          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                          Confirming exceeds the credit limit by {formatINR(projected - creditLimit)}. Collect an advance or revise the order.
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[0.68rem] text-ink-mute">
                          Unpaid invoices {formatINR(unpaid, { compact: true, decimals: 1 })} · other confirmed orders {formatINR(openOrders, { compact: true, decimals: 1 })}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-[0.72rem] text-ink-mute">No credit limit set — payment due on dispatch.</p>
                  )}
                </div>
              ) : null}
            </CardBody>
          </Card>

          {order.invoices.length > 0 ? (
            <Card>
              <CardHeader eyebrow="Invoices" title="Raised from this order" />
              <CardBody className="space-y-2 pt-2">
                {order.invoices.map((inv) => {
                  const bal = Math.max(0, D(inv.grandTotal) - D(inv.amountPaid) - D(inv.creditTotal));
                  return (
                    <Link
                      key={inv.id}
                      href={`/invoices/${inv.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 transition-colors hover:border-brass-line hover:bg-brass-soft/30"
                    >
                      <div>
                        <p className="num text-[0.82rem] font-semibold text-oxblood">{inv.invoiceNo}</p>
                        <p className="mt-0.5 text-[0.68rem] text-ink-mute">{formatDate(inv.businessDate, "d MMM yyyy")}</p>
                      </div>
                      <div className="text-right">
                        <p className="num text-[0.82rem] font-semibold text-ink">{formatINR(inv.grandTotal)}</p>
                        <p className={cn("text-[0.66rem]", bal > 0.5 ? "text-ochre" : "text-moss")}>
                          {bal > 0.5 ? `${formatINR(bal)} due` : "Settled"}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      <p className="mt-5 text-[0.7rem] text-ink-faint">
        Order prepared {formatDateTime(order.createdAt)} · Last updated {formatDateTime(order.updatedAt)}
      </p>
    </div>
  );
}

function movementActor(name: string | null | undefined) {
  return name ?? "System";
}
