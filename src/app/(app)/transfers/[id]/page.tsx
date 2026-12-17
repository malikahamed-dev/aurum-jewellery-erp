import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock,
  History,
  MapPin,
  Phone,
  Truck,
  UserRound,
} from "lucide-react";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDate, formatDateTime, formatWeight, cn } from "@/lib/utils";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PieceArt } from "@/components/piece-art";
import { TransferActions, type PendingReceiveLine } from "@/components/transfers/transfer-actions";

export const metadata = { title: "Stock transfer" };

function D(v: { toString(): string } | null | undefined) {
  return Number(v?.toString() ?? 0);
}

export default async function TransferDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requirePermission("transfer.view"), params]);

  const transfer = await prisma.stockTransfer.findUnique({
    where: { id },
    include: {
      fromLocation: true,
      toLocation: true,
      lines: {
        include: {
          stockObject: {
            include: {
              item: {
                include: {
                  variant: {
                    include: {
                      design: { select: { name: true, collection: true, imageKey: true, category: { select: { name: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!transfer) notFound();
  const hasFromAccess = user.allLocations || user.locations.some((l) => l.id === transfer.fromLocationId);
  const hasToAccess = user.allLocations || user.locations.some((l) => l.id === transfer.toLocationId);
  if (!hasFromAccess && !hasToAccess) notFound();

  const movements = await prisma.stockMovement.findMany({
    where: { referenceType: "STOCK_TRANSFER", referenceId: transfer.id },
    include: {
      lines: {
        include: {
          location: { select: { code: true } },
          stockObject: { include: { item: { select: { itemCode: true } } } },
        },
      },
    },
    orderBy: [{ postedAt: "desc" }],
  });

  const userIds = [
    transfer.requestedById,
    transfer.approvedById,
    transfer.dispatchedById,
    transfer.receivedById,
  ].filter((x): x is string => Boolean(x));
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const actor = (userId: string | null) => (userId ? (userName.get(userId) ?? "Team member") : "—");

  const status = transfer.status;
  const cancelled = status === "CANCELLED";
  const statusIndex =
    status === "REQUESTED" ? 0 : status === "ALLOCATED" ? 1 : status === "DISPATCHED" ? 2 : status === "PARTIALLY_RECEIVED" ? 3 : status === "COMPLETED" ? 4 : -1;

  const pendingLines: PendingReceiveLine[] = transfer.lines
    .filter(
      (l) =>
        D(l.dispatchedQty) > 0 &&
        D(l.receivedQty) + D(l.rejectedQty) < D(l.dispatchedQty),
    )
    .map((l) => ({
      id: l.id,
      itemCode: l.stockObject.item?.itemCode ?? "Piece",
      designName: l.stockObject.item?.variant.design.name ?? "Jewellery piece",
      purity: l.stockObject.item?.purity ?? "",
      netWeight: D(l.stockObject.item?.netWeight).toFixed(3),
    }));

  const totalPieces = transfer.lines.length;
  const totalNet = transfer.lines.reduce((s, l) => s + D(l.stockObject.item?.netWeight), 0);
  const dispatchedTotal = transfer.lines.reduce((s, l) => s + D(l.dispatchedQty), 0);
  const doneTotal = transfer.lines.reduce((s, l) => s + D(l.receivedQty) + D(l.rejectedQty), 0);
  const pendingCount = pendingLines.length;

  const steps = [
    {
      title: "Requested",
      who: actor(transfer.requestedById),
      at: transfer.requestedAt,
      caption: `${transfer.fromLocation.code} asked to send ${totalPieces} piece${totalPieces === 1 ? "" : "s"} to ${transfer.toLocation.code}.`,
    },
    {
      title: "Approved & allocated",
      who: transfer.approvedById ? actor(transfer.approvedById) : null,
      at: transfer.approvedAt,
      caption: "Pieces reserved at the fulfilling location.",
    },
    {
      title: "Dispatched",
      who: transfer.dispatchedById ? actor(transfer.dispatchedById) : null,
      at: transfer.dispatchedAt,
      caption: transfer.carrier ? `Handed over to ${transfer.carrier}${transfer.trackingNo ? ` · ${transfer.trackingNo}` : ""}.` : "Pieces moved into transit.",
    },
    {
      title: "Received at destination",
      who: transfer.receivedById ? actor(transfer.receivedById) : null,
      at: transfer.receivedAt,
      caption:
        status === "COMPLETED"
          ? "All pieces accounted for — accepted into stock or quarantined."
          : status === "PARTIALLY_RECEIVED"
            ? "Part of the parcel has been checked in; the rest is still in transit."
            : "Accepted pieces become available; rejected pieces go to quarantine.",
    },
  ];

  return (
    <div className="animate-rise">
      <Link href="/transfers" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Stock transfers
      </Link>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-1.5">Inter-location stock transfer</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="num font-display text-[1.65rem] font-medium leading-tight text-ink sm:text-[1.9rem]">{transfer.transferNo}</h1>
            <StatusBadge status={status} />
          </div>
          <p className="mt-1.5 text-[0.84rem] text-ink-soft">
            {totalPieces} piece{totalPieces === 1 ? "" : "s"} · {formatWeight(totalNet, "g", 3)} net · requested {formatDate(transfer.requestedAt, "d MMM yyyy")}
          </p>
        </div>
        <Badge tone={status === "COMPLETED" ? "moss" : status === "CANCELLED" ? "neutral" : "oxblood"} size="lg" className="self-start sm:self-auto">
          {status === "DISPATCHED" || status === "PARTIALLY_RECEIVED" ? "In transit" : status === "ALLOCATED" ? "Awaiting dispatch" : status === "REQUESTED" ? "Awaiting approval" : status === "COMPLETED" ? "Settled" : "Cancelled"}
        </Badge>
      </div>

      {/* Route hero */}
      <div className="card paper-grain relative mb-5 overflow-hidden">
        <div className="grid items-stretch gap-0 sm:grid-cols-[1fr_auto_1fr]">
          <div className="flex items-start gap-3 px-5 py-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink-soft">
              <MapPin className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">From</p>
              <p className="mt-0.5 font-display text-[1.15rem] font-medium leading-tight text-ink">{transfer.fromLocation.name}</p>
              <p className="mt-0.5 text-[0.74rem] text-ink-mute">
                {transfer.fromLocation.code}
                {transfer.fromLocation.city ? ` · ${transfer.fromLocation.city}` : ""}
                {transfer.fromLocation.state ? `, ${transfer.fromLocation.state}` : ""}
              </p>
              {transfer.dispatchedAt ? (
                <p className="mt-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[0.66rem] text-ink-soft">
                  <Truck className="size-3" /> Left {formatDate(transfer.dispatchedAt, "d MMM, HH:mm")}
                </p>
              ) : null}
            </div>
          </div>
          <div className="relative grid place-items-center px-3 py-2">
            <div className="hidden h-full w-px bg-line sm:block" />
            <span
              className={cn(
                "relative z-10 grid size-10 place-items-center rounded-full border shadow-sm",
                status === "COMPLETED"
                  ? "border-moss-line bg-moss text-white"
                  : status === "CANCELLED"
                    ? "border-line bg-surface-2 text-ink-mute"
                    : "border-oxblood-line bg-oxblood text-[#fdf6ec]",
              )}
            >
              {status === "COMPLETED" ? <CheckCircle2 className="size-4.5" /> : status === "CANCELLED" ? <Ban className="size-4" /> : <ArrowRight className="size-4" />}
            </span>
            {status === "DISPATCHED" || status === "PARTIALLY_RECEIVED" ? (
              <span className="absolute right-[-2rem] top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded-full border border-slateblue-line bg-slateblue-soft px-2 py-0.5 text-[0.6rem] font-semibold text-slateblue lg:inline-flex">
                <Truck className="size-3" /> In transit
              </span>
            ) : null}
          </div>
          <div className="flex items-start gap-3 px-5 py-5 sm:justify-end sm:text-right">
            <div className="min-w-0 sm:order-2">
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">To</p>
              <p className="mt-0.5 font-display text-[1.15rem] font-medium leading-tight text-ink">{transfer.toLocation.name}</p>
              <p className="mt-0.5 text-[0.74rem] text-ink-mute">
                {transfer.toLocation.code}
                {transfer.toLocation.city ? ` · ${transfer.toLocation.city}` : ""}
                {transfer.toLocation.state ? `, ${transfer.toLocation.state}` : ""}
              </p>
              {transfer.receivedAt ? (
                <p className="mt-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[0.66rem] text-ink-soft">
                  <Clock className="size-3" /> Checked in {formatDate(transfer.receivedAt, "d MMM, HH:mm")}
                </p>
              ) : null}
            </div>
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-oxblood-line bg-oxblood-soft text-oxblood sm:order-1">
              <ArrowLeftRight className="size-5" />
            </span>
          </div>
        </div>
        {transfer.notes ? (
          <div className="border-t border-dashed border-line bg-surface/60 px-5 py-3 text-[0.78rem] leading-relaxed text-ink-soft">
            <span className="mr-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Notes</span>
            <span className="whitespace-pre-line">{transfer.notes}</span>
          </div>
        ) : null}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          {/* Action panel */}
          {status !== "COMPLETED" && !cancelled ? (
            <Card>
              <CardHeader
                eyebrow="Next step"
                title={
                  status === "REQUESTED"
                    ? "Approve this request"
                    : status === "ALLOCATED"
                      ? "Dispatch the parcel"
                      : "Receive at destination"
                }
                subtitle={
                  status === "REQUESTED"
                    ? "Approval reserves the pieces at the fulfilling location so they cannot be sold or transferred elsewhere."
                    : status === "ALLOCATED"
                      ? "Dispatch records the handover and moves the pieces into transit."
                      : "Check off what arrived. In-transit stock is not available at the destination until receipt is posted."
                }
              />
              <CardBody>
                <TransferActions
                  transferId={transfer.id}
                  transferNo={transfer.transferNo}
                  status={status}
                  canApprove={can(user, "transfer.approve")}
                  canDispatch={can(user, "transfer.dispatch")}
                  canReceive={can(user, "transfer.receive")}
                  canCreate={can(user, "transfer.create")}
                  hasFromAccess={hasFromAccess}
                  hasToAccess={hasToAccess}
                  fromCode={transfer.fromLocation.code}
                  toCode={transfer.toLocation.code}
                  pendingLines={pendingLines}
                  pendingCount={pendingCount}
                />
              </CardBody>
            </Card>
          ) : cancelled ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-surface-2/70 px-4 py-3 text-[0.8rem] text-ink-soft">
              <CircleAlert className="size-4 shrink-0 text-ink-mute" />
              This transfer was cancelled. {transfer.approvedAt ? "Any reserved pieces were returned to available stock." : "No stock was reserved."}
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-moss-line bg-moss-soft/60 px-4 py-3.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-moss text-white">
                <CheckCircle2 className="size-4" />
              </span>
              <div className="text-[0.8rem] leading-relaxed text-ink-soft">
                <p className="font-semibold text-ink">Transfer complete.</p>
                <p className="mt-0.5">
                  {transfer.lines.filter((l) => D(l.receivedQty) > 0).length} piece{transfer.lines.filter((l) => D(l.receivedQty) > 0).length === 1 ? "" : "s"} accepted into available stock at {transfer.toLocation.code}
                  {transfer.lines.some((l) => D(l.rejectedQty) > 0)
                    ? ` · ${transfer.lines.filter((l) => D(l.rejectedQty) > 0).length} quarantined at ${transfer.toLocation.code}.`
                    : "."}
                </p>
              </div>
            </div>
          )}

          {/* Lines */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow={`${totalPieces} piece${totalPieces === 1 ? "" : "s"} · ${formatWeight(totalNet, "g", 3)} net`}
              title="Pieces in this transfer"
            />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Piece</th>
                    <th>Purity</th>
                    <th className="th-right">Net wt</th>
                    <th className="th-center">Requested</th>
                    <th className="th-center">Dispatched</th>
                    <th className="th-center">Received</th>
                    <th className="th-center">Rejected</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {transfer.lines.map((l) => {
                    const item = l.stockObject.item;
                    const design = item?.variant.design;
                    const req = D(l.requestedQty);
                    const disp = D(l.dispatchedQty);
                    const rec = D(l.receivedQty);
                    const rej = D(l.rejectedQty);
                    const state = rej > 0 && rec + rej >= disp ? "quarantine" : disp === 0 ? "allocated" : rec + rej >= disp ? "received" : "transit";
                    return (
                      <tr key={l.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <PieceArt imageKey={item?.imageKey ?? design?.imageKey ?? null} className="size-10 shrink-0" rounded="rounded-lg" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{design?.name ?? "Jewellery piece"}</p>
                              <p className="mt-0.5 truncate text-[0.69rem] text-ink-mute">
                                {item ? (
                                  <Link href={`/inventory/${item.id}`} className="num hover:text-oxblood hover:underline">
                                    {item.itemCode}
                                  </Link>
                                ) : (
                                  "—"
                                )}
                                {" · "}
                                {design?.category.name ?? "Jewellery"} · {formatWeight(item?.grossWeight, "g", 3)} gross
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-ink-soft">
                          {item?.purity ?? "—"}
                          <span className="block text-[0.64rem] text-ink-mute">{item?.metalType.charAt(0) ?? ""}{(item?.metalType.slice(1) ?? "").toLowerCase()}</span>
                        </td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(item?.netWeight, "g", 3)}</td>
                        <td className="num td-center text-ink-soft">{req}</td>
                        <td className="num td-center text-ink-soft">{disp}</td>
                        <td className={cn("num td-center font-semibold", rec > 0 ? "text-moss" : "text-ink-faint")}>{rec}</td>
                        <td className={cn("num td-center font-semibold", rej > 0 ? "text-ochre" : "text-ink-faint")}>{rej}</td>
                        <td>
                          {state === "allocated" ? (
                            <Badge tone="slate" size="sm">Reserved at source</Badge>
                          ) : state === "transit" ? (
                            <Badge tone="violet" size="sm">In transit</Badge>
                          ) : state === "received" ? (
                            <Badge tone="moss" size="sm">Received</Badge>
                          ) : (
                            <Badge tone="ochre" size="sm">Quarantined</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {dispatchedTotal > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/40 px-4 py-3 text-[0.76rem]">
                <span className="text-ink-mute">
                  Received {doneTotal} of {dispatchedTotal} dispatched piece{dispatchedTotal === 1 ? "" : "s"}
                </span>
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className={cn("h-full rounded-full", doneTotal >= dispatchedTotal ? "bg-moss" : "bg-slateblue")}
                    style={{ width: `${Math.min(100, (doneTotal / Math.max(1, dispatchedTotal)) * 100)}%` }}
                  />
                </div>
              </div>
            ) : null}
          </Card>

          {/* Ledger */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Stock ledger"
              title="Ledger postings"
              subtitle="Every reservation, dispatch and receipt is an immutable movement on the stock ledger."
            />
            {movements.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <span className="mx-auto mb-3 grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                  <History className="size-4" />
                </span>
                <p className="text-[0.82rem] font-medium text-ink">Nothing posted yet</p>
                <p className="mx-auto mt-1 max-w-sm text-[0.74rem] leading-relaxed text-ink-mute">
                  A transfer request does not move stock. The ledger is written when it is approved, dispatched and received.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line/70 border-t border-line">
                {movements.map((m) => (
                  <li key={m.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="num text-[0.8rem] font-semibold text-ink">{m.movementNo}</span>
                        <Badge tone={m.type === "TRANSFER_RECEIVE" ? "moss" : m.type === "TRANSFER_DISPATCH" ? "slate" : m.type === "TRANSFER_REJECT" ? "ochre" : "neutral"} size="sm">
                          {m.type.replaceAll("_", " ").toLowerCase()}
                        </Badge>
                      </div>
                      <span className="text-[0.7rem] text-ink-mute">
                        {formatDate(m.businessDate, "d MMM yyyy")} · {formatDateTime(m.postedAt).split(", ").slice(-1)[0]}
                      </span>
                    </div>
                    {m.notes ? <p className="mt-1 text-[0.74rem] text-ink-soft">{m.notes}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.lines.slice(0, 12).map((line) => (
                        <span key={line.id} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/70 px-2 py-0.5 text-[0.66rem] text-ink-soft">
                          <span className="num font-medium text-ink">{line.stockObject.item?.itemCode ?? "Piece"}</span>
                          <span className="text-ink-mute">
                            {line.location.code} · {line.bucket.toLowerCase().replaceAll("_", " ")}
                          </span>
                          <span className={cn("num font-semibold", D(line.quantityDelta) < 0 ? "text-crimson" : "text-moss")}>
                            {D(line.quantityDelta) > 0 ? "+" : ""}
                            {D(line.quantityDelta)}
                          </span>
                        </span>
                      ))}
                      {m.lines.length > 12 ? <span className="text-[0.66rem] text-ink-mute">+{m.lines.length - 12} more lines</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="Progress" title="Timeline" />
            <CardBody className="pt-1">
              <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[0.68rem] before:top-2 before:w-px before:bg-line">
                {steps.map((s, i) => {
                  const done = statusIndex > i || status === "COMPLETED";
                  const current = statusIndex === i && !cancelled && status !== "COMPLETED";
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
                            {formatDate(s.at, "d MMM yyyy, HH:mm")}
                            {s.who ? ` · ${s.who}` : ""}
                          </p>
                        ) : null}
                        <p className="mt-0.5 text-[0.7rem] leading-relaxed text-ink-soft">{cancelled && i > 0 ? "—" : s.caption}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {cancelled ? (
                <p className="mt-4 rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[0.72rem] text-ink-soft">Cancelled after step {Math.max(1, statusIndex + 1)}.</p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader eyebrow="Logistics" title="Carrier & references" />
            <CardBody className="space-y-2.5 pt-2 text-[0.78rem]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Truck className="size-3.5" /> Carrier
                </span>
                <span className="text-right font-medium text-ink">{transfer.carrier ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">Tracking no.</span>
                <span className="num text-right font-medium text-ink">{transfer.trackingNo ?? "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <UserRound className="size-3.5" /> Requested by
                </span>
                <span className="text-right text-ink-soft">{actor(transfer.requestedById)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">Approved by</span>
                <span className="text-right text-ink-soft">{transfer.approvedById ? actor(transfer.approvedById) : "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-mute">Received by</span>
                <span className="text-right text-ink-soft">{transfer.receivedById ? actor(transfer.receivedById) : "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-mute">
                  <Phone className="size-3.5" /> Destination
                </span>
                <span className="text-right text-ink-soft">
                  {transfer.toLocation.phone ?? transfer.toLocation.code}
                </span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader eyebrow="House rule" title="Stock in transit" />
            <CardBody className="pt-1 text-[0.75rem] leading-relaxed text-ink-soft">
              Dispatched pieces sit in an <strong className="font-semibold text-ink">in-transit</strong> bucket at the sending location. They are never
              sellable or reservable at {transfer.toLocation.code} until someone there posts the receipt — accepted lines become available, rejected
              lines are quarantined for inspection.
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
