import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, ChevronLeft, FileText, MapPin, ReceiptText, ShieldCheck } from "lucide-react";
import { Prisma } from "@prisma/client";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { BRAND } from "@/lib/brand";
import { invoiceBalance } from "@/services/sales";
import { formatINR, formatDate, formatWeight, formatDateTime, toNumber, toDateInput, cn } from "@/lib/utils";
import { amountInWords } from "@/lib/words";
import { Crest } from "@/components/brand/crest";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PrintButton, RecordReceiptDialog, ReturnDialog, type ReturnableLine } from "@/components/sales/invoice-actions";

export const metadata = { title: "Invoice" };

function methodLabel(m: string) {
  return (
    {
      CASH: "Cash",
      UPI: "UPI",
      CARD: "Card",
      BANK_TRANSFER: "Bank transfer",
      CHEQUE: "Cheque",
    }[m] ?? m
  );
}

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const [user, { id }, sp] = await Promise.all([requirePermission("sales.view"), params, searchParams]);

  const invoice = await prisma.salesInvoice.findUnique({
    where: { id },
    include: {
      location: true,
      party: { include: { dealerProfile: true } },
      salesOrder: { select: { id: true, orderNo: true } },
      lines: {
        include: {
          stockObject: {
            include: {
              item: {
                include: { variant: { include: { design: { select: { name: true, collection: true, imageKey: true } } } } },
              },
            },
          },
        },
        orderBy: { description: "asc" },
      },
      payments: { orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }] },
      returns: { include: { lines: true }, orderBy: { createdAt: "asc" } },
    },
  });

  if (!invoice) notFound();
  if (invoice.channel === "WHOLESALE" && !can(user, "wholesale.view")) redirect("/dashboard?denied=1");
  if (!user.allLocations && !user.locations.some((l) => l.id === invoice.locationId)) notFound();

  const userIds = [
    ...new Set(
      [invoice.createdById, ...invoice.payments.map((p) => p.createdById), ...invoice.returns.map((r) => r.createdById)].filter(
        (x): x is string => Boolean(x),
      ),
    ),
  ];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const balance = toNumber(invoiceBalance(invoice));
  const isCancelled = invoice.status === "CANCELLED";
  const canReceipt = can(user, "finance.payment") && balance > 0.5 && !isCancelled;
  const returnable: ReturnableLine[] = invoice.lines
    .filter((l) => l.returnedQty < l.quantity)
    .map((l) => ({
      id: l.id,
      description: `${l.description} · ${l.purity} · ${formatWeight(l.netWeight, "g", 3)}`,
      lineTotal: l.lineTotal.toFixed(2),
      returned: l.returnedQty > 0,
    }));
  const canReturn = can(user, "sales.return") && returnable.length > 0 && !isCancelled;

  const isInterState = toNumber(invoice.igstTotal) > 0;
  const showCgst = invoice.lines.some((l) => toNumber(l.cgstAmount) > 0);
  const showSgst = invoice.lines.some((l) => toNumber(l.sgstAmount) > 0);
  const showIgst = invoice.lines.some((l) => toNumber(l.igstAmount) > 0);
  const gstRates = [...new Set(invoice.lines.map((l) => toNumber(l.igstRate) || toNumber(l.cgstRate) * 2))];
  const rateLabel = gstRates.length === 1 ? `@ ${gstRates[0]}%` : "";
  const totalQty = invoice.lines.reduce((s, l) => s + l.quantity, 0);

  return (
    <div className="animate-rise">
      {/* ── Screen-only header & actions ─────────────────── */}
      <div className="no-print">
        <Link
          href="/invoices"
          className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood"
        >
          <ChevronLeft className="size-3.5" /> All invoices
        </Link>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow mb-1.5">{invoice.channel === "RETAIL" ? "Retail tax invoice" : "Wholesale tax invoice"}</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[1.65rem] font-medium leading-tight text-ink sm:text-[1.9rem]">{invoice.invoiceNo}</h1>
              <StatusBadge status={invoice.status} />
              <Badge tone={invoice.channel === "RETAIL" ? "oxblood" : "brass"}>{invoice.channel === "RETAIL" ? "Retail" : "Wholesale"}</Badge>
            </div>
            <p className="mt-1.5 text-[0.84rem] text-ink-soft">
              {invoice.customerName ?? invoice.party?.name} · {formatDate(invoice.businessDate, "d MMM yyyy")} · {invoice.location.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PrintButton />
            {canReceipt ? (
              <RecordReceiptDialog
                invoiceId={invoice.id}
                invoiceNo={invoice.invoiceNo}
                customerName={invoice.customerName ?? invoice.party?.name ?? "Customer"}
                balance={balance.toFixed(2)}
                today={toDateInput(new Date())}
              />
            ) : null}
            {canReturn ? <ReturnDialog invoiceId={invoice.id} invoiceNo={invoice.invoiceNo} lines={returnable} /> : null}
          </div>
        </div>

        {sp.created === "1" ? (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-moss-line bg-moss-soft/80 px-4 py-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-moss text-white">
              <CheckCircle2 className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-[1.05rem] font-medium text-ink">Invoice posted to the ledger.</p>
              <p className="mt-0.5 text-[0.8rem] leading-relaxed text-ink-soft">
                Stock has been deducted, the payment is recorded and rates are frozen on this document. Print a copy for the customer or record a receipt below.
              </p>
            </div>
          </div>
        ) : null}

      </div>

      {/* ── Paper invoice ─────────────────────────────────── */}
      <article className="print-root mx-auto max-w-[56rem]">
        <div className="print-area card overflow-hidden">
          <div className="h-1.5 w-full bg-gradient-to-r from-oxblood via-[#8a2b3a] to-brass" />

          {/* Letterhead */}
          <div className="flex flex-col justify-between gap-5 px-6 pb-5 pt-6 sm:flex-row sm:px-9 sm:pt-8">
            <div className="flex items-start gap-3.5">
              <span className="grid size-13 shrink-0 place-items-center rounded-xl border border-brass-line bg-brass-soft/60 text-brass-deep">
                <Crest className="size-10" />
              </span>
              <div>
                <p className="font-display text-[1.7rem] font-semibold leading-none tracking-[0.02em] text-ink">Aurum</p>
                <p className="mt-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-brass-deep">Jewels Pvt. Ltd.</p>
                <p className="mt-2 max-w-[17rem] text-[0.72rem] leading-relaxed text-ink-mute">
                  {BRAND.address}
                  <br />
                  GSTIN {BRAND.gstin} · {BRAND.phone}
                  <br />
                  {BRAND.email}
                </p>
              </div>
            </div>
            <div className="sm:text-right">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-oxblood-line bg-oxblood-soft px-3 py-1 text-[0.62rem] font-bold uppercase tracking-[0.18em] text-oxblood">
                <ReceiptText className="size-3" /> Tax Invoice
              </span>
              <p className="num mt-3 font-display text-[1.25rem] font-semibold text-ink">{invoice.invoiceNo}</p>
              <dl className="mt-1.5 space-y-0.5 text-[0.74rem] text-ink-soft">
                <div className="flex gap-2 sm:justify-end">
                  <dt className="text-ink-mute">Date</dt>
                  <dd className="num font-medium text-ink">{formatDate(invoice.businessDate, "dd MMM yyyy")}</dd>
                </div>
                <div className="flex gap-2 sm:justify-end">
                  <dt className="text-ink-mute">Place of supply</dt>
                  <dd className="font-medium text-ink">{invoice.placeOfSupply ?? invoice.location.state ?? "—"}</dd>
                </div>
                {invoice.salesOrder ? (
                  <div className="flex gap-2 sm:justify-end">
                    <dt className="text-ink-mute">Order</dt>
                    <dd className="num font-medium text-ink">
                      <Link href={`/wholesale/${invoice.salesOrder.id}`} className="link">
                        {invoice.salesOrder.orderNo}
                      </Link>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>

          <div className="mx-6 h-px bg-gradient-to-r from-line via-brass-line to-line sm:mx-9" />

          {/* Parties */}
          <div className="grid gap-5 px-6 py-5 sm:grid-cols-2 sm:px-9">
            <div>
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Billed to</p>
              <p className="mt-1.5 font-display text-[1.15rem] font-medium leading-tight text-ink">
                {invoice.customerName ?? invoice.party?.name ?? "Walk-in Customer"}
              </p>
              <div className="mt-1 space-y-0.5 text-[0.78rem] leading-relaxed text-ink-soft">
                {invoice.customerPhone ? <p className="num">{invoice.customerPhone}</p> : null}
                {invoice.party && invoice.party.name !== invoice.customerName ? <p>{invoice.party.name}</p> : null}
                {invoice.party?.gstin ? <p className="num">GSTIN {invoice.party.gstin}</p> : null}
                {invoice.party?.address ? (
                  <p>
                    {invoice.party.address}
                    {invoice.party.city ? `, ${invoice.party.city}` : ""}
                    {invoice.party.state ? `, ${invoice.party.state}` : ""}
                    {invoice.party.pincode ? ` ${invoice.party.pincode}` : ""}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Issued from</p>
              <p className="mt-1.5 font-display text-[1.08rem] font-medium leading-tight text-ink">{invoice.location.name}</p>
              <div className="mt-1 space-y-0.5 text-[0.76rem] leading-relaxed text-ink-soft">
                {invoice.location.address ? (
                  <p>
                    {invoice.location.address}
                    {invoice.location.city ? `, ${invoice.location.city}` : ""}
                  </p>
                ) : null}
                {invoice.location.gstin ? <p className="num">GSTIN {invoice.location.gstin}</p> : null}
                {invoice.location.phone ? <p className="num">{invoice.location.phone}</p> : null}
                <p>
                  Channel: <span className="font-medium text-ink">{invoice.channel === "RETAIL" ? "Retail" : "Wholesale"}</span>
                  {invoice.createdById && userName.get(invoice.createdById) ? ` · Billed by ${userName.get(invoice.createdById)}` : ""}
                </p>
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="overflow-x-auto px-4 sm:px-6">
            <table className="w-full min-w-[40rem] border-collapse text-[0.78rem]">
              <thead>
                <tr className="border-y border-line-strong bg-surface-2/70 text-[0.6rem] uppercase tracking-[0.12em] text-ink-mute">
                  <th className="px-2.5 py-2.5 text-left font-semibold">#</th>
                  <th className="px-2.5 py-2.5 text-left font-semibold">Description</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">Net wt</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">Rate / g</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">Taxable</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">GST</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((line, i) => {
                  const gstAmt = toNumber(line.cgstAmount) + toNumber(line.sgstAmount) + toNumber(line.igstAmount);
                  const gstRate = toNumber(line.igstRate) || toNumber(line.cgstRate) + toNumber(line.sgstRate);
                  return (
                    <tr key={line.id} className="border-b border-line/70 align-top">
                      <td className="num px-2.5 py-3 text-ink-mute">{String(i + 1).padStart(2, "0")}</td>
                      <td className="px-2.5 py-3">
                        <p className="font-semibold text-ink">{line.description}</p>
                        <p className="mt-0.5 text-[0.7rem] leading-relaxed text-ink-mute">
                          HSN {line.hsnCode} · {line.purity} · {line.metalType.charAt(0) + line.metalType.slice(1).toLowerCase()}
                          {line.stoneWeight && toNumber(line.stoneWeight) > 0 ? ` · Stones ${formatWeight(line.stoneWeight, "g", 3)}` : ""}
                        </p>
                        <p className="num mt-0.5 text-[0.68rem] text-ink-mute">
                          Metal {formatINR(line.metalValue, { decimals: 0 })}
                          {toNumber(line.makingCharge) > 0 ? ` + Making ${formatINR(line.makingCharge, { decimals: 0 })}` : ""}
                          {toNumber(line.wastageAmount) > 0 ? ` + Wastage ${formatINR(line.wastageAmount, { decimals: 0 })}` : ""}
                          {toNumber(line.stoneValue) > 0 ? ` + Stones ${formatINR(line.stoneValue, { decimals: 0 })}` : ""}
                          {toNumber(line.discount) > 0 ? ` − Discount ${formatINR(line.discount, { decimals: 0 })}` : ""}
                        </p>
                        {line.returnedQty > 0 ? (
                          <p className="mt-1 inline-block rounded border border-slateblue-line bg-slateblue-soft px-1.5 py-0.5 text-[0.62rem] font-medium text-slateblue">
                            Returned × {line.returnedQty}
                          </p>
                        ) : null}
                      </td>
                      <td className="num whitespace-nowrap px-2.5 py-3 text-right text-ink-soft">{formatWeight(line.netWeight, "g", 3)}</td>
                      <td className="num whitespace-nowrap px-2.5 py-3 text-right text-ink-soft">{formatINR(line.metalRate)}</td>
                      <td className="num whitespace-nowrap px-2.5 py-3 text-right text-ink">{formatINR(line.taxableValue)}</td>
                      <td className="num whitespace-nowrap px-2.5 py-3 text-right text-ink-soft">
                        {formatINR(gstAmt)}
                        <span className="block text-[0.64rem] text-ink-mute">{gstRate}%</span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-3 text-right font-semibold text-ink">{formatINR(line.lineTotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Totals & words */}
          <div className="grid gap-6 px-6 pb-6 pt-5 sm:px-9 lg:grid-cols-[1fr_20rem]">
            <div className="space-y-4">
              <div>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Amount in words</p>
                <p className="mt-1 font-display text-[0.98rem] font-medium leading-snug text-ink">{amountInWords(invoice.grandTotal.toString())}</p>
              </div>

              {showCgst || showSgst || showIgst ? (
                <div className="rounded-xl border border-line bg-surface-2/50 px-3.5 py-3 text-[0.72rem]">
                  <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Tax summary</p>
                  <p className="mt-1 leading-relaxed text-ink-soft">
                    {isInterState ? (
                      <>
                        Inter-state supply · IGST {rateLabel} on taxable value <span className="num font-medium text-ink">{formatINR(invoice.taxableValue)}</span>
                      </>
                    ) : (
                      <>
                        Intra-state supply · CGST + SGST {rateLabel ? rateLabel.replace("@ ", "@ ") : ""} on taxable value{" "}
                        <span className="num font-medium text-ink">{formatINR(invoice.taxableValue)}</span>
                      </>
                    )}
                  </p>
                </div>
              ) : null}

              {invoice.notes ? (
                <div>
                  <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Notes</p>
                  <p className="mt-1 whitespace-pre-line text-[0.76rem] leading-relaxed text-ink-soft">{invoice.notes}</p>
                </div>
              ) : null}

              <div className="flex items-start gap-2 rounded-xl border border-brass-line/70 bg-brass-soft/40 px-3.5 py-2.5 text-[0.7rem] leading-relaxed text-brass-deep">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Metal rate, making charges and GST on this invoice are snapshotted at the time of issue. Exchange and buy-back are subject to
                  inspection and the prevailing rate on the day of return.
                </span>
              </div>
            </div>

            <div>
              <dl className="rounded-xl border border-line bg-surface-2/40 px-4 py-3 text-[0.8rem]">
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-mute">Gross value</dt>
                  <dd className="num text-ink-soft">{formatINR(invoice.subtotal)}</dd>
                </div>
                {toNumber(invoice.discountTotal) > 0 ? (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-moss">Discount</dt>
                    <dd className="num text-moss">−{formatINR(invoice.discountTotal)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-mute">Taxable value</dt>
                  <dd className="num text-ink-soft">{formatINR(invoice.taxableValue)}</dd>
                </div>
                {toNumber(invoice.cgstTotal) > 0 ? (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-ink-mute">CGST</dt>
                    <dd className="num text-ink-soft">{formatINR(invoice.cgstTotal)}</dd>
                  </div>
                ) : null}
                {toNumber(invoice.sgstTotal) > 0 ? (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-ink-mute">SGST</dt>
                    <dd className="num text-ink-soft">{formatINR(invoice.sgstTotal)}</dd>
                  </div>
                ) : null}
                {toNumber(invoice.igstTotal) > 0 ? (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-ink-mute">IGST</dt>
                    <dd className="num text-ink-soft">{formatINR(invoice.igstTotal)}</dd>
                  </div>
                ) : null}
                {toNumber(invoice.roundOff) !== 0 ? (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-ink-mute">Round off</dt>
                    <dd className="num text-ink-soft">{toNumber(invoice.roundOff) > 0 ? "+" : ""}{formatINR(invoice.roundOff)}</dd>
                  </div>
                ) : null}
                <div className="mt-1.5 flex items-baseline justify-between gap-3 border-t border-ink/15 pt-2.5">
                  <dt className="font-display text-[1rem] font-semibold text-ink">Grand total</dt>
                  <dd className="num font-display text-[1.35rem] font-semibold text-oxblood">{formatINR(invoice.grandTotal)}</dd>
                </div>
                <div className="mt-2 flex justify-between gap-3 border-t border-dashed border-line pt-2 text-[0.76rem]">
                  <dt className="text-ink-mute">Paid ({invoice.payments.length} receipt{invoice.payments.length === 1 ? "" : "s"})</dt>
                  <dd className="num text-ink-soft">{formatINR(invoice.amountPaid)}</dd>
                </div>
                {toNumber(invoice.creditTotal) > 0 ? (
                  <div className="flex justify-between gap-3 py-1 text-[0.76rem]">
                    <dt className="text-ink-mute">Credit notes</dt>
                    <dd className="num text-ink-soft">−{formatINR(invoice.creditTotal)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3 border-t border-line pt-2 text-[0.82rem]">
                  <dt className="font-semibold text-ink">Balance due</dt>
                  <dd className={cn("num font-semibold", balance > 0.5 ? "text-ochre" : "text-moss")}>
                    {balance > 0.5 ? formatINR(balance) : "Settled"}
                  </dd>
                </div>
              </dl>
              <div className="mt-2 flex justify-end">
                <StatusBadge status={invoice.status} />
              </div>
            </div>
          </div>

          {/* Payments & returns on paper */}
          {(invoice.payments.length > 0 || invoice.returns.length > 0) && (
            <div className="grid gap-6 border-t border-line px-6 py-5 sm:px-9 lg:grid-cols-2">
              <div>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Receipts against this invoice</p>
                {invoice.payments.length ? (
                  <table className="mt-2 w-full text-[0.74rem]">
                    <tbody>
                      {invoice.payments.map((p) => (
                        <tr key={p.id} className="border-b border-line/60 last:border-b-0">
                          <td className="py-1.5 pr-2">
                            <span className="num font-medium text-ink">{p.paymentNo}</span>
                            <span className="block text-[0.66rem] text-ink-mute">
                              {formatDate(p.paymentDate, "dd MMM yyyy")} · {methodLabel(p.method)}
                              {p.reference ? ` · ${p.reference}` : ""}
                            </span>
                          </td>
                          <td className="num py-1.5 text-right font-semibold text-ink">{formatINR(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="mt-1.5 text-[0.76rem] text-ink-mute">No receipts recorded yet.</p>
                )}
              </div>
              <div>
                <p className="text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-ink-mute">Credit notes & returns</p>
                {invoice.returns.length ? (
                  <ul className="mt-2 space-y-2">
                    {invoice.returns.map((r) => (
                      <li key={r.id} className="flex items-start justify-between gap-3 border-b border-line/60 pb-2 text-[0.74rem] last:border-b-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="num font-medium text-ink">{r.returnNo}</p>
                          <p className="text-[0.66rem] leading-relaxed text-ink-mute">
                            {formatDate(r.createdAt, "dd MMM yyyy")} · {r.restock ? "Restocked" : "Quarantined"} · {r.lines.length} piece{r.lines.length === 1 ? "" : "s"}
                            {r.reason ? ` · ${r.reason}` : ""}
                          </p>
                        </div>
                        <span className="num shrink-0 font-semibold text-ink">−{formatINR(r.totalAmount)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[0.76rem] text-ink-mute">No returns have been recorded against this invoice.</p>
                )}
              </div>
            </div>
          )}

          {/* Signature */}
          <div className="flex flex-col justify-between gap-6 border-t border-line bg-surface-2/40 px-6 py-6 sm:flex-row sm:items-end sm:px-9">
            <div className="text-[0.7rem] leading-relaxed text-ink-mute">
              <p className="font-semibold uppercase tracking-[0.14em] text-ink-soft">Declaration</p>
              <p className="mt-1 max-w-md">
                We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct. Goods
                once sold are accepted for exchange or return only as per house policy.
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5">
                <MapPin className="size-3" /> Issued at {invoice.location.city ?? invoice.location.state ?? "India"} · {totalQty} piece{totalQty === 1 ? "" : "s"}
              </p>
            </div>
            <div className="w-56 shrink-0 text-center">
              <div className="h-10" />
              <div className="border-t border-ink/40 pt-1.5">
                <p className="font-display text-[0.95rem] font-medium text-ink">For Aurum Jewels Pvt. Ltd.</p>
                <p className="text-[0.66rem] text-ink-mute">Authorised signatory</p>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-2.5 text-[0.62rem] text-ink-faint sm:px-9">
            <span>Computer-generated tax invoice · {formatDateTime(invoice.issuedAt)}</span>
            <span className="inline-flex items-center gap-1.5 font-display italic text-brass-deep">
              <FileText className="size-3" /> Thank you for choosing Aurum
            </span>
          </div>
        </div>
      </article>

      {/* ── Screen-only footer actions ─────────────────────── */}
      <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-3 text-[0.78rem] text-ink-mute">
        <Link href="/invoices" className="inline-flex items-center gap-1 font-medium text-ink-soft hover:text-oxblood">
          <ChevronLeft className="size-3.5" /> Back to invoices
        </Link>
        <div className="flex items-center gap-3">
          {invoice.channel === "WHOLESALE" && invoice.salesOrder ? (
            <Link href={`/wholesale/${invoice.salesOrder.id}`} className="link font-medium">
              View wholesale order {invoice.salesOrder.orderNo}
            </Link>
          ) : null}
          {balance > 0.5 && !isCancelled && !can(user, "finance.payment") ? (
            <span className="text-ink-mute">Outstanding {formatINR(balance)} — an accountant can record the receipt.</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
