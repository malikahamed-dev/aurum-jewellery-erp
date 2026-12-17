import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowUpRight,
  Building2,
  ChevronLeft,
  CreditCard,
  FileText,
  Mail,
  MapPin,
  Phone,
  ReceiptIndianRupee,
  Store,
  UserRound,
  Wallet,
} from "lucide-react";
import { requirePermission, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, initials, cn, toNumber } from "@/lib/utils";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PartyDialog } from "@/components/parties/party-dialog";
import { PRICE_TIER_LABEL, type PartyFormParty, type PriceTier } from "@/components/parties/party-form";

export const metadata = { title: "Party profile" };

const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
};

export default async function PartyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requirePermission("party.view"), params]);

  const party = await prisma.party.findUnique({
    where: { id },
    include: {
      customerProfile: true,
      dealerProfile: true,
      supplierProfile: true,
      invoices: {
        orderBy: { businessDate: "desc" },
        take: 12,
        include: { location: { select: { code: true } } },
      },
      salesOrders: {
        orderBy: { createdAt: "desc" },
        take: 8,
        include: {
          location: { select: { code: true } },
          invoices: { select: { grandTotal: true, amountPaid: true, status: true } },
        },
      },
      purchaseOrders: { orderBy: { orderDate: "desc" }, take: 8, include: { location: { select: { code: true } } } },
      payments: {
        orderBy: { paymentDate: "desc" },
        take: 10,
        include: {
          invoice: { select: { id: true, invoiceNo: true } },
          purchaseOrder: { select: { id: true, orderNo: true } },
        },
      },
    },
  });

  if (!party) notFound();

  const [aggInvoice, aggPo] = await Promise.all([
    prisma.salesInvoice.aggregate({
      where: { partyId: party.id, status: { not: "CANCELLED" } },
      _sum: { grandTotal: true, amountPaid: true },
      _count: { _all: true },
    }),
    prisma.purchaseOrder.aggregate({
      where: { supplierId: party.id, status: { not: "CANCELLED" } },
      _sum: { totalAmount: true, amountPaid: true },
      _count: { _all: true },
    }),
  ]);

  const lifetimeBilled = toNumber(aggInvoice._sum.grandTotal);
  const receivable = Math.max(0, lifetimeBilled - toNumber(aggInvoice._sum.amountPaid));
  const lifetimePurchased = toNumber(aggPo._sum.totalAmount);
  const payable = Math.max(0, lifetimePurchased - toNumber(aggPo._sum.amountPaid));
  const orderBook = await prisma.salesOrder.findMany({
    where: { partyId: party.id, status: { notIn: ["CANCELLED", "QUOTATION"] } },
    select: { status: true, grandTotal: true, invoices: { select: { amountPaid: true, grandTotal: true, status: true } } },
  });
  const dealerOpen = orderBook
    .flatMap((o) => o.invoices)
    .filter((i) => i.status !== "CANCELLED")
    .reduce((s, i) => s + Math.max(0, toNumber(i.grandTotal) - toNumber(i.amountPaid)), 0);

  const formParty: PartyFormParty = {
    id: party.id,
    type: party.type,
    name: party.name,
    phone: party.phone,
    email: party.email,
    gstin: party.gstin,
    pan: party.pan,
    address: party.address,
    city: party.city,
    state: party.state,
    pincode: party.pincode,
    notes: party.notes,
    customerProfile: party.customerProfile
      ? { creditLimit: party.customerProfile.creditLimit.toFixed(2), creditDays: party.customerProfile.creditDays }
      : null,
    dealerProfile: party.dealerProfile
      ? {
          firmName: party.dealerProfile.firmName,
          priceTier: party.dealerProfile.priceTier,
          discountPct: party.dealerProfile.discountPct.toFixed(2),
          creditLimit: party.dealerProfile.creditLimit.toFixed(2),
          creditDays: party.dealerProfile.creditDays,
        }
      : null,
    supplierProfile: party.supplierProfile
      ? { category: party.supplierProfile.category, paymentTermsDays: party.supplierProfile.paymentTermsDays }
      : null,
  };

  const isBusiness = party.type === "BUSINESS";
  const canManage = can(user, "party.manage");
  const tier = party.dealerProfile?.priceTier as PriceTier | undefined;

  return (
    <div className="animate-rise">
      <Link href="/parties" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Parties
      </Link>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-start gap-4">
          <span
            className={cn(
              "grid size-14 shrink-0 place-items-center rounded-2xl border font-display text-[1.25rem] font-semibold sm:size-16",
              isBusiness ? "border-brass-line bg-brass-soft text-brass-deep" : "border-line bg-surface-2 text-ink-soft",
            )}
          >
            {initials(party.name)}
          </span>
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">{isBusiness ? "Business party" : "Individual party"}</p>
            <h1 className="font-display text-[1.55rem] font-medium leading-tight text-ink sm:text-[1.85rem]">{party.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {party.customerProfile ? <Badge tone="oxblood">Customer</Badge> : null}
              {party.dealerProfile ? <Badge tone="brass">Dealer</Badge> : null}
              {party.supplierProfile ? <Badge tone="slate">Supplier</Badge> : null}
              {party.city ? (
                <span className="text-[0.76rem] text-ink-mute">
                  {party.city}
                  {party.state ? `, ${party.state}` : ""}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage ? <PartyDialog mode="edit" party={formParty} triggerVariant="outline" triggerLabel="Edit party" /> : null}
          {party.customerProfile && can(user, "pos.use") ? (
            <Link href="/pos" className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] transition-colors hover:bg-oxblood-deep">
              <FileText className="size-4" /> New sale
            </Link>
          ) : null}
          {party.dealerProfile && can(user, "wholesale.create") ? (
            <Link href="/wholesale/new" className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] transition-colors hover:bg-oxblood-deep">
              <Store className="size-4" /> New quotation
            </Link>
          ) : null}
          {party.supplierProfile && can(user, "purchase.create") ? (
            <Link href="/purchases/new" className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-4 text-[0.83rem] font-medium text-[#fdf6ec] transition-colors hover:bg-oxblood-deep">
              <ReceiptIndianRupee className="size-4" /> New purchase order
            </Link>
          ) : null}
        </div>
      </div>

      {/* Money strip */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card flex items-start justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Receivable from party</p>
            <p className={cn("num mt-1.5 font-display text-[1.5rem] font-semibold leading-none", receivable > 0.5 ? "text-ochre" : "text-ink")}>{formatINR(receivable)}</p>
            <p className="mt-1.5 text-[0.7rem] text-ink-mute">Across {aggInvoice._count._all} invoice{aggInvoice._count._all === 1 ? "" : "s"}</p>
          </div>
          <span className="grid size-9 place-items-center rounded-xl border border-ochre-line bg-ochre-soft text-ochre">
            <Wallet className="size-4" />
          </span>
        </div>
        <div className="card flex items-start justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Payable to party</p>
            <p className={cn("num mt-1.5 font-display text-[1.5rem] font-semibold leading-none", payable > 0.5 ? "text-slateblue" : "text-ink")}>{formatINR(payable)}</p>
            <p className="mt-1.5 text-[0.7rem] text-ink-mute">Across {aggPo._count._all} purchase order{aggPo._count._all === 1 ? "" : "s"}</p>
          </div>
          <span className="grid size-9 place-items-center rounded-xl border border-slateblue-line bg-slateblue-soft text-slateblue">
            <CreditCard className="size-4" />
          </span>
        </div>
        <div className="card px-4 py-4">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Lifetime billed</p>
          <p className="num mt-1.5 font-display text-[1.5rem] font-semibold leading-none text-ink">{formatINR(lifetimeBilled, { compact: true, decimals: 2 })}</p>
          <p className="mt-1.5 text-[0.7rem] text-ink-mute">{formatINR(aggInvoice._sum.amountPaid)} collected</p>
        </div>
        <div className="card px-4 py-4">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Lifetime purchased</p>
          <p className="num mt-1.5 font-display text-[1.5rem] font-semibold leading-none text-ink">{formatINR(lifetimePurchased, { compact: true, decimals: 2 })}</p>
          <p className="mt-1.5 text-[0.7rem] text-ink-mute">{formatINR(aggPo._sum.amountPaid)} paid to them</p>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {party.customerProfile ? (
            <Card className="overflow-hidden">
              <CardHeader
                eyebrow={`${aggInvoice._count._all} invoice${aggInvoice._count._all === 1 ? "" : "s"} on record`}
                title="Retail invoices"
                subtitle="Invoices raised in this party’s name as a retail customer."
              />
              {party.invoices.length === 0 ? (
                <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No invoices raised for this customer yet.</p>
              ) : (
                <div className="table-scroll border-t border-line">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Date</th>
                        <th>Location</th>
                        <th>Channel</th>
                        <th className="th-right">Total</th>
                        <th className="th-right">Balance</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {party.invoices.map((inv) => {
                        const bal = Math.max(0, toNumber(inv.grandTotal) - toNumber(inv.amountPaid));
                        return (
                          <tr key={inv.id}>
                            <td>
                              <Link href={`/invoices/${inv.id}`} className="num font-semibold text-oxblood hover:underline">
                                {inv.invoiceNo}
                              </Link>
                            </td>
                            <td className="whitespace-nowrap text-ink-soft">{formatDate(inv.businessDate, "dd MMM yyyy")}</td>
                            <td className="text-ink-soft">{inv.location.code}</td>
                            <td>
                              <Badge tone={inv.channel === "WHOLESALE" ? "brass" : "oxblood"} size="sm">
                                {inv.channel === "WHOLESALE" ? "Wholesale" : "Retail"}
                              </Badge>
                            </td>
                            <td className="num td-right font-semibold text-ink">{formatINR(inv.grandTotal)}</td>
                            <td className={cn("num td-right font-semibold", bal > 0.5 && inv.status !== "CANCELLED" ? "text-ochre" : "text-ink-faint")}>{inv.status === "CANCELLED" ? "—" : bal > 0.5 ? formatINR(bal) : "Paid"}</td>
                            <td>
                              <StatusBadge status={inv.status} size="sm" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="border-t border-line bg-surface-2/40 px-4 py-2.5 text-right">
                <Link href="/invoices" className="text-[0.76rem] font-semibold text-oxblood hover:underline">
                  View all invoices →
                </Link>
              </div>
            </Card>
          ) : null}

          {party.dealerProfile ? (
            <Card className="overflow-hidden">
              <CardHeader
                eyebrow="Wholesale order book"
                title="Dealer orders & quotations"
                subtitle={dealerOpen > 0.5 ? `${formatINR(dealerOpen)} confirmed and awaiting settlement on dispatched or confirmed orders.` : "No confirmed orders awaiting settlement."}
              />
              {party.salesOrders.length === 0 ? (
                <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No wholesale quotations or orders for this dealer yet.</p>
              ) : (
                <div className="table-scroll border-t border-line">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Date</th>
                        <th>Location</th>
                        <th className="th-right">Total</th>
                        <th className="th-right">Balance</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {party.salesOrders.map((o) => {
                        const bal = o.invoices
                          .filter((i) => i.status !== "CANCELLED")
                          .reduce((s, i) => s + Math.max(0, toNumber(i.grandTotal) - toNumber(i.amountPaid)), 0);
                        return (
                          <tr key={o.id}>
                            <td>
                              <Link href={`/wholesale/${o.id}`} className="num font-semibold text-oxblood hover:underline">
                                {o.orderNo}
                              </Link>
                            </td>
                            <td className="whitespace-nowrap text-ink-soft">{formatDate(o.createdAt, "dd MMM yyyy")}</td>
                            <td className="text-ink-soft">{o.location.code}</td>
                            <td className="num td-right font-semibold text-ink">{formatINR(o.grandTotal)}</td>
                            <td className={cn("num td-right font-semibold", bal > 0.5 && o.status !== "QUOTATION" && o.status !== "CANCELLED" ? "text-ochre" : "text-ink-faint")}>
                              {o.status === "QUOTATION" || o.status === "CANCELLED" ? "—" : bal > 0.5 ? formatINR(bal) : "Settled"}
                            </td>
                            <td>
                              <StatusBadge status={o.status} size="sm" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {party.supplierProfile ? (
            <Card className="overflow-hidden">
              <CardHeader eyebrow="Procurement" title="Purchase orders with this supplier" />
              {party.purchaseOrders.length === 0 ? (
                <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No purchase orders placed with this supplier yet.</p>
              ) : (
                <div className="table-scroll border-t border-line">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Date</th>
                        <th>Location</th>
                        <th className="th-right">Total</th>
                        <th className="th-right">Balance</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {party.purchaseOrders.map((o) => {
                        const bal = Math.max(0, toNumber(o.totalAmount) - toNumber(o.amountPaid));
                        return (
                          <tr key={o.id}>
                            <td>
                              <Link href={`/purchases/${o.id}`} className="num font-semibold text-oxblood hover:underline">
                                {o.orderNo}
                              </Link>
                            </td>
                            <td className="whitespace-nowrap text-ink-soft">{formatDate(o.orderDate, "dd MMM yyyy")}</td>
                            <td className="text-ink-soft">{o.location.code}</td>
                            <td className="num td-right font-semibold text-ink">{formatINR(o.totalAmount)}</td>
                            <td className={cn("num td-right font-semibold", bal > 0.5 ? "text-ochre" : "text-ink-faint")}>{bal > 0.5 ? formatINR(bal) : "Paid"}</td>
                            <td>
                              <StatusBadge status={o.status} size="sm" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {/* Payments */}
          <Card className="overflow-hidden">
            <CardHeader eyebrow="Money trail" title="Recent payments" />
            {party.payments.length === 0 ? (
              <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No payments recorded with this party yet.</p>
            ) : (
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Against</th>
                      <th>Method</th>
                      <th className="th-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {party.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="num font-semibold text-ink">{p.paymentNo}</td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(p.paymentDate, "dd MMM yyyy")}</td>
                        <td>
                          <StatusBadge status={p.type} size="sm" />
                        </td>
                        <td>
                          {p.invoice ? (
                            <Link href={`/invoices/${p.invoice.id}`} className="num text-oxblood hover:underline">
                              {p.invoice.invoiceNo}
                            </Link>
                          ) : p.purchaseOrder ? (
                            <Link href={`/purchases/${p.purchaseOrder.id}`} className="num text-oxblood hover:underline">
                              {p.purchaseOrder.orderNo}
                            </Link>
                          ) : (
                            <span className="text-ink-mute">On account</span>
                          )}
                        </td>
                        <td className="text-ink-soft">{METHOD_LABEL[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ""}</td>
                        <td className={cn("num td-right font-semibold", p.type === "SUPPLIER_PAYMENT" || p.type === "REFUND" ? "text-crimson" : "text-moss")}>{formatINR(p.amount)}</td>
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
            <CardHeader eyebrow="Contact" title="Details" />
            <CardBody className="space-y-3 pt-1 text-[0.8rem]">
              <div className="flex items-start gap-2.5">
                <Phone className="mt-0.5 size-3.5 shrink-0 text-ink-mute" />
                <span className="text-ink-soft">{party.phone ?? "No phone on record"}</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 size-3.5 shrink-0 text-ink-mute" />
                <span className="break-all text-ink-soft">{party.email ?? "No email on record"}</span>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-ink-mute" />
                <span className="whitespace-pre-line text-ink-soft">
                  {[party.address, [party.city, party.state].filter(Boolean).join(", "), party.pincode].filter(Boolean).join("\n") || "No address on record"}
                </span>
              </div>
              <dl className="space-y-2 border-t border-dashed border-line pt-3 text-[0.78rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">GSTIN</dt>
                  <dd className="num font-medium text-ink">{party.gstin ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">PAN</dt>
                  <dd className="num font-medium text-ink">{party.pan ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Party type</dt>
                  <dd className="font-medium text-ink">{isBusiness ? "Business" : "Individual"}</dd>
                </div>
              </dl>
              {party.notes ? (
                <p className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[0.74rem] leading-relaxed whitespace-pre-line text-ink-soft">{party.notes}</p>
              ) : null}
            </CardBody>
          </Card>

          {party.customerProfile ? (
            <Card>
              <CardHeader eyebrow="Role terms" title="As a customer" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.8rem]">
                  <TermRow label="Credit limit" value={formatINR(party.customerProfile.creditLimit)} />
                  <TermRow label="Credit days" value={party.customerProfile.creditDays > 0 ? `${party.customerProfile.creditDays} days` : "Cash / immediate"} />
                  <TermRow label="Outstanding" value={formatINR(receivable)} strong />
                </dl>
                {toNumber(party.customerProfile.creditLimit) > 0 ? (
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[0.68rem] text-ink-mute">
                      <span>Credit utilisation</span>
                      <span className="num font-semibold text-ink">
                        {Math.min(100, Math.round((receivable / toNumber(party.customerProfile.creditLimit)) * 100))}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn("h-full rounded-full", receivable > toNumber(party.customerProfile.creditLimit) ? "bg-crimson" : "bg-oxblood/75")}
                        style={{ width: `${Math.min(100, (receivable / toNumber(party.customerProfile.creditLimit)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {party.dealerProfile ? (
            <Card>
              <CardHeader eyebrow="Role terms" title="As a dealer" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.8rem]">
                  <TermRow label="Firm name" value={party.dealerProfile.firmName ?? "—"} />
                  <TermRow label="Price tier" value={tier ? PRICE_TIER_LABEL[tier] ?? tier : "Standard"} />
                  <TermRow label="Trade discount" value={`${toNumber(party.dealerProfile.discountPct)}%`} />
                  <TermRow label="Credit limit" value={formatINR(party.dealerProfile.creditLimit)} />
                  <TermRow label="Credit days" value={party.dealerProfile.creditDays > 0 ? `${party.dealerProfile.creditDays} days` : "Cash / immediate"} />
                  <TermRow label="Open on orders" value={formatINR(dealerOpen)} strong />
                </dl>
                {toNumber(party.dealerProfile.creditLimit) > 0 ? (
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[0.68rem] text-ink-mute">
                      <span>Credit utilisation</span>
                      <span className="num font-semibold text-ink">
                        {Math.min(100, Math.round((dealerOpen / toNumber(party.dealerProfile.creditLimit)) * 100))}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn("h-full rounded-full", dealerOpen > toNumber(party.dealerProfile.creditLimit) ? "bg-crimson" : "bg-brass")}
                        style={{ width: `${Math.min(100, (dealerOpen / toNumber(party.dealerProfile.creditLimit)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {party.supplierProfile ? (
            <Card>
              <CardHeader eyebrow="Role terms" title="As a supplier" />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.8rem]">
                  <TermRow label="Category" value={party.supplierProfile.category ?? "—"} />
                  <TermRow label="Payment terms" value={party.supplierProfile.paymentTermsDays > 0 ? `${party.supplierProfile.paymentTermsDays} days` : "On delivery"} />
                  <TermRow label="Outstanding payable" value={formatINR(payable)} strong />
                </dl>
              </CardBody>
            </Card>
          ) : null}

          <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-2/50 px-4 py-3.5 text-[0.72rem] leading-relaxed text-ink-mute">
            {isBusiness ? <Building2 className="mt-0.5 size-3.5 shrink-0 text-brass-deep" /> : <UserRound className="mt-0.5 size-3.5 shrink-0 text-oxblood" />}
            <span>
              Party records are shared across all locations. Credit limits and trade terms apply wherever this party does business with you.{" "}
              <Link href="/finance" className="inline-flex items-center gap-0.5 font-semibold text-oxblood hover:underline">
                Open finance <ArrowUpRight className="size-3" />
              </Link>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function TermRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="text-ink-mute">{label}</dt>
      <dd className={cn("text-right", strong ? "num font-semibold text-ink" : "text-ink-soft")}>{value}</dd>
    </div>
  );
}
