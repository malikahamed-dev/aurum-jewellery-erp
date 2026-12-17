import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarClock, Scale, TrendingUp, Wallet } from "lucide-react";
import { Prisma, type PaymentType } from "@prisma/client";
import { requirePermission, getActiveLocation, getAllowedLocations, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatDate, cn, toNumber } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Pagination, parsePage } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { RecordReceiptDialog } from "@/components/sales/invoice-actions";
import { SupplierPaymentDialog } from "@/components/purchasing/po-actions";

export const metadata = { title: "Finance" };

const PAGE_SIZE = 15;
const AGES = [
  { key: "0-30", label: "0–30 days", min: 0, max: 30 },
  { key: "31-60", label: "31–60 days", min: 31, max: 60 },
  { key: "61-90", label: "61–90 days", min: 61, max: 90 },
  { key: "90+", label: "Over 90 days", min: 91, max: Infinity },
] as const;

const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
};

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

function daysSince(date: Date) {
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
}

function ageTone(days: number) {
  if (days > 90) return "crimson" as const;
  if (days > 60) return "ochre" as const;
  if (days > 30) return "brass" as const;
  return "neutral" as const;
}

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("finance.view"), searchParams]);
  const [active, allowed] = await Promise.all([getActiveLocation(user, { allowAll: true }), getAllowedLocations(user)]);
  const activeId = active.mode === "single" ? active.location.id : null;
  const scopeIds = activeId ? [activeId] : allowed.map((l) => l.id);
  const canPay = can(user, "finance.payment");

  const rawTab = one(sp.tab);
  const tab = rawTab === "payables" ? "payables" : rawTab === "payments" ? "payments" : "receivables";
  const q = (one(sp.q) ?? "").trim().toLowerCase();
  const rawType = one(sp.type);
  const payType = rawType === "CUSTOMER_RECEIPT" || rawType === "SUPPLIER_PAYMENT" || rawType === "REFUND" ? (rawType as PaymentType) : undefined;
  const page = parsePage(one(sp.page));
  const today = new Date().toISOString().slice(0, 10);

  const [openInvoicesRaw, openPosRaw, paymentsRaw, monthReceipts] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { partyId: { not: null }, status: { in: ["ISSUED", "PARTIALLY_PAID"] }, locationId: { in: scopeIds } },
      include: { party: { select: { id: true, name: true, phone: true } }, location: { select: { code: true } } },
      orderBy: { businessDate: "asc" },
    }),
    prisma.purchaseOrder.findMany({
      where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED", "RECEIVED"] }, locationId: { in: scopeIds } },
      include: { supplier: { select: { id: true, name: true } }, location: { select: { code: true } } },
      orderBy: { orderDate: "asc" },
    }),
    prisma.payment.findMany({
      where: { locationId: { in: scopeIds }, ...(payType ? { type: payType } : {}) },
      include: {
        party: { select: { id: true, name: true } },
        location: { select: { code: true } },
        invoice: { select: { id: true, invoiceNo: true } },
        purchaseOrder: { select: { id: true, orderNo: true } },
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.payment.aggregate({
      where: { locationId: { in: scopeIds }, type: "CUSTOMER_RECEIPT", status: "COMPLETED", paymentDate: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } },
      _sum: { amount: true },
    }),
  ]);

  const receivables = openInvoicesRaw
    .map((inv) => {
      const balance = Math.max(0, toNumber(inv.grandTotal) - toNumber(inv.amountPaid));
      return { inv, balance, age: daysSince(inv.businessDate) };
    })
    .filter((r) => r.balance > 0.5);
  const payables = openPosRaw
    .map((po) => {
      const balance = Math.max(0, toNumber(po.totalAmount) - toNumber(po.amountPaid));
      return { po, balance, age: daysSince(po.orderDate) };
    })
    .filter((r) => r.balance > 0.5);

  const totalReceivable = receivables.reduce((s, r) => s + r.balance, 0);
  const overdue = receivables.filter((r) => r.age > 30).reduce((s, r) => s + r.balance, 0);
  const totalPayable = payables.reduce((s, r) => s + r.balance, 0);
  const netPosition = totalReceivable - totalPayable;

  const ageBuckets = AGES.map((a) => ({
    ...a,
    amount: receivables.filter((r) => r.age >= a.min && r.age <= a.max).reduce((s, r) => s + r.balance, 0),
    count: receivables.filter((r) => r.age >= a.min && r.age <= a.max).length,
  }));

  const filteredReceivables = q
    ? receivables.filter((r) => `${r.inv.invoiceNo} ${r.inv.party?.name ?? ""} ${r.inv.party?.phone ?? ""} ${r.inv.location.code}`.toLowerCase().includes(q))
    : receivables;
  const sortedReceivables = [...filteredReceivables].sort((a, b) => b.age - a.age);
  const recPage = sortedReceivables.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const filteredPayables = q
    ? payables.filter((r) => `${r.po.orderNo} ${r.po.supplier.name} ${r.po.location.code}`.toLowerCase().includes(q))
    : payables;
  const sortedPayables = [...filteredPayables].sort((a, b) => b.age - a.age);
  const payPage = sortedPayables.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const filteredPayments = q
    ? paymentsRaw.filter((p) =>
        `${p.paymentNo} ${p.party.name} ${p.reference ?? ""} ${p.invoice?.invoiceNo ?? ""} ${p.purchaseOrder?.orderNo ?? ""}`.toLowerCase().includes(q),
      )
    : paymentsRaw;
  const payTotal = filteredPayments.length;
  const paymentPage = filteredPayments.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const tabs = [
    { key: "receivables", label: "Receivables", count: receivables.length, amount: totalReceivable },
    { key: "payables", label: "Payables", count: payables.length, amount: totalPayable },
    { key: "payments", label: "Payments", count: paymentsRaw.length, amount: null as number | null },
  ];

  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/finance?${s}` : "/finance";
  };

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={active.mode === "single" ? `Ledger & settlements · ${active.location.name}` : "Ledger & settlements · all locations"}
        title="Finance"
        description="Who owes you, who you owe, and every rupee that moved. Receivables age from the invoice date so slow payers surface first."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Receivables outstanding" value={formatINR(totalReceivable, { compact: true, decimals: 2 })} icon={ArrowDownLeft} accent="ochre" hint={`${receivables.length} open invoice${receivables.length === 1 ? "" : "s"}`} />
        <StatCard label="Overdue over 30 days" value={formatINR(overdue, { compact: true, decimals: 2 })} icon={CalendarClock} accent="oxblood" hint={totalReceivable > 0 ? `${Math.round((overdue / totalReceivable) * 100)}% of receivables` : "Nothing overdue"} />
        <StatCard label="Payables to suppliers" value={formatINR(totalPayable, { compact: true, decimals: 2 })} icon={ArrowUpRight} accent="slate" hint={`${payables.length} purchase order${payables.length === 1 ? "" : "s"} with a balance`} />
        <StatCard
          label="Net position"
          value={`${netPosition < 0 ? "−" : ""}${formatINR(Math.abs(netPosition), { compact: true, decimals: 2 })}`}
          icon={Scale}
          accent={netPosition >= 0 ? "moss" : "brass"}
          hint={`${formatINR(monthReceipts._sum.amount ?? 0, { compact: true, decimals: 2 })} collected this month`}
        />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.74rem]">
            {tabs.map((t) => (
              <Link
                key={t.key}
                href={qs({ tab: t.key, type: t.key === "payments" ? payType : undefined })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors",
                  tab === t.key ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
                )}
              >
                {t.label}
                <span className={cn("num rounded-full px-1.5 text-[0.64rem] font-bold", tab === t.key ? "bg-oxblood-soft text-oxblood" : "bg-surface-3 text-ink-mute")}>{t.count}</span>
              </Link>
            ))}
          </div>
          <form method="get" className="flex w-full items-center gap-2 lg:w-72">
            <input type="hidden" name="tab" value={tab} />
            {payType ? <input type="hidden" name="type" value={payType} /> : null}
            <input
              name="q"
              defaultValue={one(sp.q) ?? ""}
              placeholder={tab === "receivables" ? "Search invoice or customer…" : tab === "payables" ? "Search PO or supplier…" : "Search payment, party, reference…"}
              className="field field-sm !h-9"
              aria-label="Search"
            />
          </form>
        </div>

        {tab === "receivables" ? (
          <>
            {/* Ageing strip */}
            <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
              {ageBuckets.map((b) => (
                <div key={b.key} className="bg-surface px-4 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[0.64rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">{b.label}</p>
                    <span className="num text-[0.66rem] text-ink-mute">{b.count}</span>
                  </div>
                  <p className={cn("num mt-1 font-display text-[1.05rem] font-semibold", b.amount > 0.5 && b.key === "90+" ? "text-crimson" : b.amount > 0.5 && b.key !== "0-30" ? "text-ochre" : "text-ink")}>
                    {formatINR(b.amount, { compact: b.amount >= 100000, decimals: 2 })}
                  </p>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-3">
                    <div className={cn("h-full rounded-full", b.key === "90+" ? "bg-crimson" : b.key === "0-30" ? "bg-moss" : "bg-ochre")} style={{ width: `${totalReceivable > 0 ? Math.min(100, (b.amount / totalReceivable) * 100) : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
            {recPage.length === 0 ? (
              <EmptyState
                icon={Wallet}
                title={q ? "No open invoices match that search" : "Every invoice is settled"}
                description={q ? "Try a different invoice number or customer name." : "There is nothing outstanding from customers in this view. New credit sales and part-paid invoices will appear here."}
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Customer</th>
                      <th>Location</th>
                      <th>Invoice date</th>
                      <th className="th-center">Age</th>
                      <th className="th-right">Invoice total</th>
                      <th className="th-right">Received</th>
                      <th className="th-right">Balance due</th>
                      {canPay ? <th className="th-right no-print">Action</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {recPage.map(({ inv, balance, age }) => (
                      <tr key={inv.id}>
                        <td>
                          <Link href={`/invoices/${inv.id}`} className="num font-semibold text-oxblood hover:underline">
                            {inv.invoiceNo}
                          </Link>
                          <span className="mt-0.5 block text-[0.66rem] text-ink-mute">{inv.channel === "WHOLESALE" ? "Wholesale" : "Retail"}</span>
                        </td>
                        <td>
                          {inv.party ? (
                            <Link href={`/parties/${inv.party.id}`} className="font-medium text-ink hover:text-oxblood hover:underline">
                              {inv.party.name}
                            </Link>
                          ) : (
                            <span className="text-ink-soft">{inv.customerName ?? "Walk-in customer"}</span>
                          )}
                          {inv.party?.phone ? <span className="block text-[0.68rem] text-ink-mute">{inv.party.phone}</span> : null}
                        </td>
                        <td>
                          <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft">{inv.location.code}</span>
                        </td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(inv.businessDate, "dd MMM yyyy")}</td>
                        <td className="td-center">
                          <Badge tone={ageTone(age)} size="sm">
                            {age}d
                          </Badge>
                        </td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(inv.grandTotal)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(inv.amountPaid)}</td>
                        <td className="num td-right whitespace-nowrap font-semibold text-ochre">{formatINR(balance)}</td>
                        {canPay ? (
                          <td className="td-right no-print">
                            <div className="inline-flex [&>button]:!h-8 [&>button]:!px-3 [&>button]:!text-[0.74rem]">
                              <RecordReceiptDialog
                                invoiceId={inv.id}
                                invoiceNo={inv.invoiceNo}
                                customerName={inv.party?.name ?? inv.customerName ?? "Walk-in customer"}
                                balance={balance.toFixed(2)}
                                today={today}
                              />
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="border-t border-line">
              <Pagination page={page} pageSize={PAGE_SIZE} total={sortedReceivables.length} basePath="/finance" params={{ tab: "receivables", q: q || undefined }} />
            </div>
          </>
        ) : null}

        {tab === "payables" ? (
          <>
            {payPage.length === 0 ? (
              <EmptyState
                icon={Banknote}
                title={q ? "No purchase orders match that search" : "No supplier dues"}
                description={q ? "Try a different PO number or supplier name." : "Every purchase order in this view is fully paid."}
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Purchase order</th>
                      <th>Supplier</th>
                      <th>Location</th>
                      <th>Order date</th>
                      <th className="th-center">Age</th>
                      <th className="th-right">Order total</th>
                      <th className="th-right">Paid</th>
                      <th className="th-right">Balance due</th>
                      {canPay ? <th className="th-right no-print">Action</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {payPage.map(({ po, balance, age }) => (
                      <tr key={po.id}>
                        <td>
                          <Link href={`/purchases/${po.id}`} className="num font-semibold text-oxblood hover:underline">
                            {po.orderNo}
                          </Link>
                          <span className="mt-0.5 block text-[0.66rem] text-ink-mute">
                            <StatusBadge status={po.status} size="sm" />
                          </span>
                        </td>
                        <td>
                          <Link href={`/parties/${po.supplier.id}`} className="font-medium text-ink hover:text-oxblood hover:underline">
                            {po.supplier.name}
                          </Link>
                        </td>
                        <td>
                          <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft">{po.location.code}</span>
                        </td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(po.orderDate, "dd MMM yyyy")}</td>
                        <td className="td-center">
                          <Badge tone={ageTone(age)} size="sm">
                            {age}d
                          </Badge>
                        </td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(po.totalAmount)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(po.amountPaid)}</td>
                        <td className="num td-right whitespace-nowrap font-semibold text-slateblue">{formatINR(balance)}</td>
                        {canPay ? (
                          <td className="td-right no-print">
                            {po.status === "RECEIVED" || po.status === "PARTIALLY_RECEIVED" || po.status === "ORDERED" ? (
                              <div className="inline-flex [&>button]:!h-8 [&>button]:!px-3 [&>button]:!text-[0.74rem]">
                                <SupplierPaymentDialog purchaseOrderId={po.id} orderNo={po.orderNo} supplierName={po.supplier.name} balance={Number(balance.toFixed(2))} />
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="border-t border-line">
              <Pagination page={page} pageSize={PAGE_SIZE} total={sortedPayables.length} basePath="/finance" params={{ tab: "payables", q: q || undefined }} />
            </div>
          </>
        ) : null}

        {tab === "payments" ? (
          <>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/30 px-4 py-2.5">
              {[
                { key: "", label: "All payments" },
                { key: "CUSTOMER_RECEIPT", label: "Customer receipts" },
                { key: "SUPPLIER_PAYMENT", label: "Supplier payments" },
                { key: "REFUND", label: "Refunds" },
              ].map((t) => {
                const isActive = (payType ?? "") === t.key;
                return (
                  <Link
                    key={t.key || "all"}
                    href={qs({ tab: "payments", type: t.key || undefined, q: q || undefined })}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[0.72rem] font-medium transition-colors",
                      isActive ? "border-oxblood bg-oxblood text-[#fdf6ec]" : "border-line bg-surface text-ink-soft hover:border-brass",
                    )}
                  >
                    {t.label}
                  </Link>
                );
              })}
            </div>
            {paymentPage.length === 0 ? (
              <EmptyState icon={Banknote} title="No payments match these filters" description="Customer receipts, supplier payments and refunds appear here as they are posted." />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Date</th>
                      <th>Party</th>
                      <th>Type</th>
                      <th>Against</th>
                      <th>Method</th>
                      <th>Location</th>
                      <th className="th-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentPage.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <span className="num font-semibold text-ink">{p.paymentNo}</span>
                          {p.status === "VOID" ? (
                            <span className="mt-0.5 block">
                              <StatusBadge status="VOID" size="sm" />
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(p.paymentDate, "dd MMM yyyy")}</td>
                        <td>
                          <Link href={`/parties/${p.party.id}`} className="font-medium text-ink hover:text-oxblood hover:underline">
                            {p.party.name}
                          </Link>
                        </td>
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
                        <td className="text-ink-soft">
                          {METHOD_LABEL[p.method] ?? p.method}
                          {p.reference ? <span className="block text-[0.66rem] text-ink-mute">{p.reference}</span> : null}
                        </td>
                        <td>
                          <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[0.66rem] font-bold tracking-wider text-ink-soft">{p.location.code}</span>
                        </td>
                        <td className={cn("num td-right whitespace-nowrap font-semibold", p.type === "CUSTOMER_RECEIPT" ? "text-moss" : "text-crimson")}>
                          {p.type === "CUSTOMER_RECEIPT" ? "+" : "−"}
                          {formatINR(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="border-t border-line">
              <Pagination page={page} pageSize={PAGE_SIZE} total={payTotal} basePath="/finance" params={{ tab: "payments", q: q || undefined, type: payType }} />
            </div>
          </>
        ) : null}
      </Card>

      <p className="mt-4 flex items-center gap-1.5 text-[0.72rem] text-ink-mute">
        <TrendingUp className="size-3.5" /> Payments post straight to the linked invoice or purchase order and update its balance and status in the same transaction.
      </p>
    </div>
  );
}
