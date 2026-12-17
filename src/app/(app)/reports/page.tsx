import Link from "next/link";
import { CalendarRange, Download, FileSpreadsheet, Info, Printer } from "lucide-react";
import { requirePermission, getActiveLocation, getAllowedLocations, can } from "@/lib/auth";
import { formatINR, formatWeight, formatDate, toDateInput, parseDateInput, cn, toNumber } from "@/lib/utils";
import {
  getFinanceReport,
  getGstReport,
  getInventoryReport,
  getSalesReport,
  type ReportKind,
} from "@/lib/reports";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { PrintButton } from "@/components/sales/invoice-actions";

export const metadata = { title: "Reports" };

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

const TABS: Array<{ key: ReportKind; label: string; hint: string }> = [
  { key: "sales", label: "Sales register", hint: "Invoices, tax and collections for the period" },
  { key: "inventory", label: "Stock & valuation", hint: "On-hand position by location, category and bucket" },
  { key: "finance", label: "Receivables & payables", hint: "Ageing, collections and payment mix" },
  { key: "gst", label: "GST summary", hint: "Rate-wise and HSN-wise output tax" },
];

const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("report.view"), searchParams]);
  const [active, allowed] = await Promise.all([getActiveLocation(user, { allowAll: true }), getAllowedLocations(user)]);
  const activeId = active.mode === "single" ? active.location.id : null;
  const locationIds = activeId ? [activeId] : allowed.map((l) => l.id);
  const locationLabel = active.mode === "single" ? `${active.location.name} (${active.location.code})` : "All locations";
  const canExport = can(user, "report.export");
  const includeCost = can(user, "inventory.cost");

  const rawTab = one(sp.tab);
  const tab: ReportKind = rawTab === "inventory" || rawTab === "finance" || rawTab === "gst" ? rawTab : "sales";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const defaultFrom = new Date(today);
  defaultFrom.setDate(defaultFrom.getDate() - 29);
  const fromDate = parseDateInput(one(sp.from)) ?? defaultFrom;
  const toDate = parseDateInput(one(sp.to)) ?? today;
  const fromStr = toDateInput(fromDate);
  const toStr = toDateInput(toDate);
  const range = { from: fromDate, to: toDate, locationIds, locationLabel };

  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    return p.toString();
  };
  const baseParams = { from: fromStr, to: toStr };

  const tabInfo = TABS.find((t) => t.key === tab)!;

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={active.mode === "single" ? `Reports & exports · ${active.location.name}` : "Reports & exports · all locations"}
        title="Reports"
        description="Board-ready registers built straight from the ledger and invoice tables. Pick a period, review on screen, print, or export to Excel."
      />

      <Card className="no-print mb-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.74rem]">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={`/reports?${qs({ tab: t.key, ...baseParams })}`}
                className={cn(
                  "rounded-lg px-3 py-1.5 font-medium transition-colors",
                  tab === t.key ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
                )}
              >
                {t.label}
              </Link>
            ))}
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="tab" value={tab} />
            <div>
              <label htmlFor="rp-from" className="label text-[0.62rem]">
                From
              </label>
              <input id="rp-from" type="date" name="from" defaultValue={fromStr} className="field field-sm !h-9 w-[9.5rem]" />
            </div>
            <div>
              <label htmlFor="rp-to" className="label text-[0.62rem]">
                To
              </label>
              <input id="rp-to" type="date" name="to" defaultValue={toStr} className="field field-sm !h-9 w-[9.5rem]" />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-oxblood px-3.5 text-[0.8rem] font-medium text-[#fdf6ec] transition-colors hover:bg-oxblood-deep"
            >
              <CalendarRange className="size-3.5" /> Apply
            </button>
          </form>
        </div>
        <div className="flex flex-col gap-3 bg-surface-2/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[0.82rem] font-semibold text-ink">{tabInfo.label}</p>
            <p className="text-[0.72rem] text-ink-mute">
              {tabInfo.hint} · {formatDate(fromDate, "d MMM yyyy")} – {formatDate(toDate, "d MMM yyyy")} · {locationLabel}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PrintButton label="Print report" />
            {canExport ? (
              <a
                href={`/api/export/${tab}?${qs(baseParams)}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-[0.6rem] bg-[#1f6b46] px-4 text-[0.83rem] font-medium text-white shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(31,107,70,0.6)] transition-colors hover:bg-[#185538]"
              >
                <FileSpreadsheet className="size-4" /> Export Excel
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[0.72rem] text-ink-mute">
                <Download className="size-3.5" /> Export needs report.export permission
              </span>
            )}
          </div>
        </div>
      </Card>

      {tab === "sales" ? <SalesReportView report={await getSalesReport(range)} /> : null}
      {tab === "inventory" ? <InventoryReportView report={await getInventoryReport(range, includeCost)} /> : null}
      {tab === "finance" ? <FinanceReportView report={await getFinanceReport(range)} /> : null}
      {tab === "gst" ? <GstReportView report={await getGstReport(range)} /> : null}
    </div>
  );
}

function SectionTitle({ eyebrow, title, note }: { eyebrow?: string; title: string; note?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        {eyebrow ? <p className="eyebrow mb-0.5">{eyebrow}</p> : null}
        <h2 className="font-display text-[1.15rem] font-medium leading-tight text-ink">{title}</h2>
      </div>
      {note ? <p className="text-[0.72rem] text-ink-mute">{note}</p> : null}
    </div>
  );
}

/* ───────────────────────────── Sales ───────────────────────────── */

function SalesReportView({ report }: { report: Awaited<ReturnType<typeof getSalesReport>> }) {
  const t = report.totals;
  const maxDay = Math.max(1, ...report.byDay.map((d) => d.total));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Net sales" value={formatINR(t.grandTotal, { compact: true, decimals: 2 })} icon={FileSpreadsheet} accent="oxblood" hint={`${t.invoiceCount} invoice${t.invoiceCount === 1 ? "" : "s"} · avg ${formatINR(t.avgTicket, { decimals: 0 })}`} />
        <StatCard label="Taxable value" value={formatINR(t.taxable, { compact: true, decimals: 2 })} icon={CalendarRange} accent="brass" hint={`After ${formatINR(t.discount, { decimals: 0 })} discounts`} />
        <StatCard label="GST collected" value={formatINR(t.tax, { compact: true, decimals: 2 })} icon={Info} accent="moss" hint="CGST + SGST + IGST on invoices" />
        <StatCard label="Outstanding from these bills" value={formatINR(t.outstanding, { compact: true, decimals: 2 })} icon={Download} accent="ochre" hint={`${formatINR(t.collected, { compact: true, decimals: 2 })} collected`} />
      </div>

      {t.returnsCount > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-ochre-line bg-ochre-soft/40 px-4 py-2.5 text-[0.78rem] text-ink-soft">
          <Badge tone="ochre" size="sm">Sales returns</Badge>
          {t.returnsCount} credit note{t.returnsCount === 1 ? "" : "s"} issued in this period totalling <span className="num font-semibold text-ink">{formatINR(t.returnsTotal)}</span>. Returns are shown separately and are not netted off the register above.
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Daily rhythm" title="Sales by day" subtitle="Invoices raised per business date, inclusive of tax." />
          {report.byDay.length === 0 ? (
            <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No invoices in this period.</p>
          ) : (
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="th-center">Invoices</th>
                    <th className="th-right">Taxable</th>
                    <th className="th-right">Invoice value</th>
                    <th className="w-[26%]">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byDay.map((d) => (
                    <tr key={d.date}>
                      <td className="whitespace-nowrap font-medium text-ink">{formatDate(`${d.date}T00:00:00`, "dd MMM yyyy")}</td>
                      <td className="num td-center text-ink-soft">{d.count}</td>
                      <td className="num td-right text-ink-soft">{formatINR(d.taxable, { decimals: 0 })}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(d.total, { decimals: 0 })}</td>
                      <td>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full rounded-full bg-gradient-to-r from-brass to-oxblood/80" style={{ width: `${Math.min(100, (d.total / maxDay) * 100)}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-2/60 font-semibold text-ink">
                    <td colSpan={2}>Total · {report.byDay.length} day{report.byDay.length === 1 ? "" : "s"}</td>
                    <td className="num td-right">{formatINR(t.taxable, { decimals: 0 })}</td>
                    <td className="num td-right">{formatINR(t.grandTotal, { decimals: 0 })}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card className="overflow-hidden">
            <CardHeader eyebrow="Mix" title="Channel, location & metal" />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th className="th-center">Bills</th>
                    <th className="th-right">Taxable</th>
                    <th className="th-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byChannel.map((c) => (
                    <tr key={c.label}>
                      <td className="font-medium text-ink">{c.label}</td>
                      <td className="num td-center text-ink-soft">{c.count}</td>
                      <td className="num td-right text-ink-soft">{formatINR(c.taxable)}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Location</th>
                    <th className="th-center">Bills</th>
                    <th className="th-right">Taxable</th>
                    <th className="th-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byLocation.map((c) => (
                    <tr key={c.label}>
                      <td className="font-medium text-ink">{c.label}</td>
                      <td className="num td-center text-ink-soft">{c.count}</td>
                      <td className="num td-right text-ink-soft">{formatINR(c.taxable)}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Metal</th>
                    <th className="th-center">Pieces</th>
                    <th className="th-right">Net weight</th>
                    <th className="th-right">Taxable</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byMetal.map((m) => (
                    <tr key={m.metal}>
                      <td className="font-medium text-ink">{m.metal.charAt(0) + m.metal.slice(1).toLowerCase()}</td>
                      <td className="num td-center text-ink-soft">{m.count}</td>
                      <td className="num td-right text-ink-soft">{formatWeight(m.netWeight, "g", 3)}</td>
                      <td className="num td-right font-semibold text-ink">{formatINR(m.taxable, { decimals: 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader eyebrow="Settlements" title="Collections by mode" subtitle="Customer receipts posted in this period." />
            {report.paymentMix.length === 0 ? (
              <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">No customer receipts in this period.</p>
            ) : (
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Mode</th>
                      <th className="th-center">Receipts</th>
                      <th className="th-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.paymentMix.map((m) => (
                      <tr key={m.method}>
                        <td className="font-medium text-ink">{METHOD_LABEL[m.method] ?? m.method}</td>
                        <td className="num td-center text-ink-soft">{m.count}</td>
                        <td className="num td-right font-semibold text-moss">{formatINR(m.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="Best sellers" title="Top designs by value" subtitle="Grouped by design and variant as printed on the invoice." />
        {report.topDesigns.length === 0 ? (
          <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No invoice lines in this period.</p>
        ) : (
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-10">#</th>
                  <th>Design</th>
                  <th className="th-center">Pieces</th>
                  <th className="th-right">Net weight</th>
                  <th className="th-right">Value</th>
                  <th className="w-[24%]">Share of sales</th>
                </tr>
              </thead>
              <tbody>
                {report.topDesigns.map((d, i) => (
                  <tr key={d.description}>
                    <td className="num text-ink-mute">{String(i + 1).padStart(2, "0")}</td>
                    <td className="font-medium text-ink">{d.description}</td>
                    <td className="num td-center text-ink-soft">{d.count}</td>
                    <td className="num td-right text-ink-soft">{formatWeight(d.netWeight, "g", 3)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(d.total)}</td>
                    <td>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-brass" style={{ width: `${t.grandTotal > 0 ? Math.min(100, (d.total / t.grandTotal) * 100) : 0}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow={`${report.invoices.length} invoice${report.invoices.length === 1 ? "" : "s"}`} title="Sales register" subtitle="Every tax invoice raised in the selected period." />
        {report.invoices.length === 0 ? (
          <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No invoices in this period.</p>
        ) : (
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Party</th>
                  <th>Loc</th>
                  <th>Channel</th>
                  <th className="th-right">Taxable</th>
                  <th className="th-right">GST</th>
                  <th className="th-right">Invoice value</th>
                  <th className="th-right">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <Link href={`/invoices/${inv.id}`} className="num font-semibold text-oxblood hover:underline">
                        {inv.invoiceNo}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap text-ink-soft">{formatDate(inv.date, "dd MMM yyyy")}</td>
                    <td className="max-w-[13rem] truncate font-medium text-ink">{inv.party ?? "Walk-in customer"}</td>
                    <td className="text-ink-soft">{inv.location}</td>
                    <td>
                      <Badge tone={inv.channel === "WHOLESALE" ? "brass" : "oxblood"} size="sm">
                        {inv.channel === "WHOLESALE" ? "Wholesale" : "Retail"}
                      </Badge>
                    </td>
                    <td className="num td-right text-ink-soft">{formatINR(inv.taxableValue)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(inv.tax)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(inv.grandTotal)}</td>
                    <td className={cn("num td-right font-semibold", inv.balance > 0.5 ? "text-ochre" : "text-ink-faint")}>{inv.balance > 0.5 ? formatINR(inv.balance) : "Paid"}</td>
                    <td>
                      <StatusBadge status={inv.status} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold text-ink">
                  <td colSpan={5}>Total · {report.invoices.length} invoices</td>
                  <td className="num td-right">{formatINR(t.taxable)}</td>
                  <td className="num td-right">{formatINR(t.tax)}</td>
                  <td className="num td-right">{formatINR(t.grandTotal)}</td>
                  <td className="num td-right">{formatINR(t.outstanding)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ───────────────────────────── Inventory ───────────────────────────── */

function InventoryReportView({ report }: { report: Awaited<ReturnType<typeof getInventoryReport>> }) {
  const t = report.totals;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Available pieces" value={String(t.availablePieces)} icon={FileSpreadsheet} accent="moss" hint={`${t.heldPieces} held · ${t.unsellablePieces} quarantine / repair`} />
        <StatCard
          label={report.includeCost ? "Pieces value at cost" : "Stock value hidden"}
          value={report.includeCost ? formatINR(t.totalCostValue, { compact: true, decimals: 2 }) : "—"}
          icon={CalendarRange}
          accent="brass"
          hint={report.includeCost ? "Landed cost of all pieces on hand" : "Requires inventory.cost permission"}
        />
        <StatCard label="Bullion on hand" value={formatWeight(t.metalFineWeight, "g", 3)} icon={Info} accent="slate" hint={report.includeCost ? `Fine metal worth ${formatINR(t.metalValue, { compact: true, decimals: 2 })} at cost` : "Available fine metal weight"} />
        <StatCard label="Loose stones on hand" value={formatWeight(t.stoneCarats, "ct", 3)} icon={Download} accent="oxblood" hint={report.includeCost ? `Stone lots worth ${formatINR(t.stoneValue, { compact: true, decimals: 2 })} at cost` : "Available carat weight"} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Where stock sits" title="Position by location" subtitle={`Snapshot as of ${formatDate(report.asOf, "d MMM yyyy, HH:mm")}`} />
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th className="th-right">Available</th>
                  <th className="th-right">Reserved</th>
                  <th className="th-right">In transit</th>
                  <th className="th-right">Quarantine</th>
                  <th className="th-right">Other</th>
                  {report.includeCost ? <th className="th-right">Cost value</th> : null}
                </tr>
              </thead>
              <tbody>
                {report.byLocation.map((l) => (
                  <tr key={l.location}>
                    <td className="font-medium text-ink">{l.location}</td>
                    <td className="num td-right font-semibold text-moss">{l.available}</td>
                    <td className="num td-right text-ink-soft">{l.reserved}</td>
                    <td className="num td-right text-ink-soft">{l.inTransit}</td>
                    <td className="num td-right text-ink-soft">{l.quarantine}</td>
                    <td className="num td-right text-ink-soft">{l.other}</td>
                    {report.includeCost ? <td className="num td-right font-semibold text-ink">{formatINR(l.costValue)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader eyebrow="Ledger buckets" title="Pieces by stock bucket" subtitle="Only AVAILABLE stock is sellable or transferable." />
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bucket</th>
                  <th className="th-right">Pieces</th>
                  {report.includeCost ? <th className="th-right">Cost value</th> : null}
                  <th className="w-[36%]">Distribution</th>
                </tr>
              </thead>
              <tbody>
                {report.byBucket.map((b) => (
                  <tr key={b.bucket}>
                    <td>
                      <StatusBadge status={b.bucket} size="sm" />
                    </td>
                    <td className="num td-right font-semibold text-ink">{b.pieces}</td>
                    {report.includeCost ? <td className="num td-right text-ink-soft">{formatINR(b.costValue)}</td> : null}
                    <td>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            b.bucket === "AVAILABLE" ? "bg-moss" : b.bucket === "RESERVED" || b.bucket === "IN_TRANSIT" ? "bg-slateblue" : "bg-ochre",
                          )}
                          style={{ width: `${t.availablePieces + t.heldPieces + t.unsellablePieces > 0 ? (b.pieces / (t.availablePieces + t.heldPieces + t.unsellablePieces)) * 100 : 0}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="Category view" title="Stock by category" />
        <div className="table-scroll border-t border-line">
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="th-right">Available</th>
                <th className="th-right">Held / other</th>
                <th className="th-right">Available net weight</th>
                {report.includeCost ? <th className="th-right">Cost value</th> : null}
              </tr>
            </thead>
            <tbody>
              {report.byCategory.map((c) => (
                <tr key={c.category}>
                  <td className="font-medium text-ink">{c.category}</td>
                  <td className="num td-right font-semibold text-moss">{c.available}</td>
                  <td className="num td-right text-ink-soft">{c.held}</td>
                  <td className="num td-right text-ink-soft">{formatWeight(c.netWeight, "g", 3)}</td>
                  {report.includeCost ? <td className="num td-right font-semibold text-ink">{formatINR(c.costValue)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Bullion" title="Metal lots" />
          {report.metalLots.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">No metal lots on hand.</p>
          ) : (
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lot</th>
                    <th>Metal</th>
                    <th>Location / bucket</th>
                    <th className="th-right">Net</th>
                    <th className="th-right">Fine</th>
                    {report.includeCost ? <th className="th-right">Value</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {report.metalLots.map((l) => (
                    <tr key={`${l.lotCode}-${l.location}-${l.bucket}`}>
                      <td className="num font-semibold text-ink">{l.lotCode}</td>
                      <td className="text-ink-soft">{l.metal.charAt(0) + l.metal.slice(1).toLowerCase()} {l.purity}</td>
                      <td className="text-ink-soft">{l.location.split(" · ")[0]} · {l.bucket.toLowerCase().replace("_", " ")}</td>
                      <td className="num td-right text-ink-soft">{formatWeight(l.netWeight, "g", 3)}</td>
                      <td className="num td-right font-medium text-ink">{formatWeight(l.fineWeight, "g", 3)}</td>
                      {report.includeCost ? <td className="num td-right font-semibold text-ink">{formatINR(l.value)}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Loose stones" title="Stone lots" />
          {report.stoneLots.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">No stone lots on hand.</p>
          ) : (
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lot</th>
                    <th>Stone / grade</th>
                    <th>Location / bucket</th>
                    <th className="th-right">Carats</th>
                    {report.includeCost ? <th className="th-right">Value</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {report.stoneLots.map((l) => (
                    <tr key={`${l.lotCode}-${l.location}-${l.bucket}`}>
                      <td className="num font-semibold text-ink">{l.lotCode}</td>
                      <td className="text-ink-soft">
                        {l.stone}
                        {l.quality ? <span className="block text-[0.66rem] text-ink-mute">{l.quality}</span> : null}
                      </td>
                      <td className="text-ink-soft">{l.location.split(" · ")[0]} · {l.bucket.toLowerCase().replace("_", " ")}</td>
                      <td className="num td-right font-medium text-ink">{formatWeight(l.carats, "ct", 3)}</td>
                      {report.includeCost ? <td className="num td-right font-semibold text-ink">{formatINR(l.value)}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader eyebrow={`${report.lowStock.length} variant${report.lowStock.length === 1 ? "" : "s"} flagged`} title="Reorder watchlist" subtitle="Active variants whose available pieces are below the reorder level." />
        {report.lowStock.length === 0 ? (
          <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">Every active variant is at or above its reorder level.</p>
        ) : (
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Design</th>
                  <th>SKU</th>
                  <th>Category</th>
                  <th>Purity</th>
                  <th className="th-right">Available</th>
                  <th className="th-right">Reorder level</th>
                  <th className="th-right">Shortfall</th>
                </tr>
              </thead>
              <tbody>
                {report.lowStock.map((l) => (
                  <tr key={l.sku}>
                    <td className="font-medium text-ink">{l.design}</td>
                    <td className="num text-ink-soft">{l.sku}</td>
                    <td className="text-ink-soft">{l.category}</td>
                    <td className="text-ink-soft">{l.purity}</td>
                    <td className={cn("num td-right font-semibold", l.available === 0 ? "text-crimson" : "text-ochre")}>{l.available}</td>
                    <td className="num td-right text-ink-soft">{l.reorderLevel}</td>
                    <td className="num td-right font-semibold text-ink">{l.gap}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ───────────────────────────── Finance ───────────────────────────── */

function FinanceReportView({ report }: { report: Awaited<ReturnType<typeof getFinanceReport>> }) {
  const m = report.movements;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Receivables outstanding" value={formatINR(report.receivableTotal, { compact: true, decimals: 2 })} icon={FileSpreadsheet} accent="ochre" hint="Open customer invoices as of today" />
        <StatCard label="Payables outstanding" value={formatINR(report.payableTotal, { compact: true, decimals: 2 })} icon={CalendarRange} accent="slate" hint="Unpaid supplier purchase orders" />
        <StatCard label="Receipts in period" value={formatINR(m.receipts, { compact: true, decimals: 2 })} icon={Download} accent="moss" hint={`${m.receiptCount} customer receipt${m.receiptCount === 1 ? "" : "s"}`} />
        <StatCard label="Paid to suppliers" value={formatINR(m.supplierPayments + m.refunds, { compact: true, decimals: 2 })} icon={Info} accent="oxblood" hint={`${m.supplierPaymentCount} supplier payment${m.supplierPaymentCount === 1 ? "" : "s"}${m.refundCount ? ` · ${m.refundCount} refund${m.refundCount === 1 ? "" : "s"}` : ""}`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Money owed to you" title="Receivables ageing" subtitle="By days since invoice date, as of today." />
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ageing bucket</th>
                  <th className="th-right">Invoices</th>
                  <th className="th-right">Amount</th>
                  <th className="w-[32%]">Share</th>
                </tr>
              </thead>
              <tbody>
                {report.receivableAgeing.map((a) => (
                  <tr key={a.bucket}>
                    <td className="font-medium text-ink">{a.bucket}</td>
                    <td className="num td-right text-ink-soft">{a.count}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(a.amount)}</td>
                    <td>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div className={cn("h-full rounded-full", a.bucket === "0–30 days" ? "bg-moss" : a.bucket === "Over 90 days" ? "bg-crimson" : "bg-ochre")} style={{ width: `${report.receivableTotal > 0 ? Math.min(100, (a.amount / report.receivableTotal) * 100) : 0}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold text-ink">
                  <td>Total receivable</td>
                  <td className="num td-right">{report.receivableAgeing.reduce((s, a) => s + a.count, 0)}</td>
                  <td className="num td-right">{formatINR(report.receivableTotal)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Money you owe" title="Payables ageing" subtitle="By days since purchase order date, as of today." />
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ageing bucket</th>
                  <th className="th-right">Orders</th>
                  <th className="th-right">Amount</th>
                  <th className="w-[32%]">Share</th>
                </tr>
              </thead>
              <tbody>
                {report.payableAgeing.map((a) => (
                  <tr key={a.bucket}>
                    <td className="font-medium text-ink">{a.bucket}</td>
                    <td className="num td-right text-ink-soft">{a.count}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(a.amount)}</td>
                    <td>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-slateblue" style={{ width: `${report.payableTotal > 0 ? Math.min(100, (a.amount / report.payableTotal) * 100) : 0}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold text-ink">
                  <td>Total payable</td>
                  <td className="num td-right">{report.payableAgeing.reduce((s, a) => s + a.count, 0)}</td>
                  <td className="num td-right">{formatINR(report.payableTotal)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Concentration" title="Largest debtors" />
          {report.topDebtors.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">No outstanding customer balances.</p>
          ) : (
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th className="th-center">Invoices</th>
                    <th className="th-center">Oldest</th>
                    <th className="th-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topDebtors.map((d) => (
                    <tr key={d.party}>
                      <td>
                        <span className="font-medium text-ink">{d.party}</span>
                        {d.phone ? <span className="block text-[0.68rem] text-ink-mute">{d.phone}</span> : null}
                      </td>
                      <td className="num td-center text-ink-soft">{d.invoices}</td>
                      <td className="td-center">
                        <Badge tone={d.oldestDays > 90 ? "crimson" : d.oldestDays > 30 ? "ochre" : "neutral"} size="sm">
                          {d.oldestDays}d
                        </Badge>
                      </td>
                      <td className="num td-right font-semibold text-ink">{formatINR(d.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader eyebrow="Commitments" title="Largest creditors" />
          {report.topCreditors.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-center text-[0.78rem] text-ink-mute">No outstanding supplier balances.</p>
          ) : (
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th className="th-center">Orders</th>
                    <th className="th-center">Oldest</th>
                    <th className="th-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topCreditors.map((c) => (
                    <tr key={c.party}>
                      <td className="font-medium text-ink">{c.party}</td>
                      <td className="num td-center text-ink-soft">{c.orders}</td>
                      <td className="td-center">
                        <Badge tone={c.oldestDays > 90 ? "crimson" : c.oldestDays > 30 ? "ochre" : "neutral"} size="sm">
                          {c.oldestDays}d
                        </Badge>
                      </td>
                      <td className="num td-right font-semibold text-ink">{formatINR(c.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="In the selected period" title="Payment movement" subtitle="Completed receipts, supplier payments and refunds posted in this period." />
        {report.receipts.length === 0 ? (
          <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No payments posted in this period.</p>
        ) : (
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Payment</th>
                  <th>Date</th>
                  <th>Party</th>
                  <th>Type</th>
                  <th>Against</th>
                  <th>Mode / reference</th>
                  <th>Loc</th>
                  <th className="th-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {report.receipts.map((p) => (
                  <tr key={p.paymentNo}>
                    <td className="num font-semibold text-ink">{p.paymentNo}</td>
                    <td className="whitespace-nowrap text-ink-soft">{formatDate(p.date, "dd MMM yyyy")}</td>
                    <td className="font-medium text-ink">{p.party}</td>
                    <td>
                      <StatusBadge status={p.type} size="sm" />
                    </td>
                    <td className="num text-oxblood">{p.against ?? "On account"}</td>
                    <td className="text-ink-soft">
                      {METHOD_LABEL[p.method] ?? p.method}
                      {p.reference ? <span className="block text-[0.66rem] text-ink-mute">{p.reference}</span> : null}
                    </td>
                    <td className="text-ink-soft">{p.location}</td>
                    <td className={cn("num td-right font-semibold", p.type === "CUSTOMER_RECEIPT" ? "text-moss" : "text-crimson")}>
                      {p.type === "CUSTOMER_RECEIPT" ? "+" : "−"}
                      {formatINR(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ───────────────────────────── GST ───────────────────────────── */

function GstReportView({ report }: { report: Awaited<ReturnType<typeof getGstReport>> }) {
  const t = report.totals;
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-ochre-line bg-ochre-soft/40 px-4 py-3 text-[0.78rem] leading-relaxed text-ink-soft">
        <Info className="mt-0.5 size-4 shrink-0 text-ochre" />
        <span>
          <strong className="font-semibold text-ink">Demo tax configuration.</strong> Rates come from the category tax rates set up in this workspace (3% by default, split CGST/SGST for intra-state and IGST for inter-state supplies). Confirm every rate, HSN classification and place-of-supply rule with your tax advisor before filing.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Taxable value" value={formatINR(t.taxable, { compact: true, decimals: 2 })} icon={FileSpreadsheet} accent="oxblood" hint={`${t.invoices} tax invoice${t.invoices === 1 ? "" : "s"}`} />
        <StatCard label="CGST + SGST" value={formatINR(t.cgst + t.sgst, { compact: true, decimals: 2 })} icon={CalendarRange} accent="brass" hint={`CGST ${formatINR(t.cgst, { decimals: 0 })} · SGST ${formatINR(t.sgst, { decimals: 0 })}`} />
        <StatCard label="IGST" value={formatINR(t.igst, { compact: true, decimals: 2 })} icon={Info} accent="slate" hint="Inter-state supplies" />
        <StatCard label="Total output tax" value={formatINR(t.totalTax, { compact: true, decimals: 2 })} icon={Download} accent="moss" hint={`Invoice value ${formatINR(t.invoiceValue, { compact: true, decimals: 2 })}`} />
      </div>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="Rate-wise summary" title="Output tax by GST rate" />
        <div className="table-scroll border-t border-line">
          <table className="data-table">
            <thead>
              <tr>
                <th>GST rate</th>
                <th className="th-right">Taxable value</th>
                <th className="th-right">CGST</th>
                <th className="th-right">SGST</th>
                <th className="th-right">IGST</th>
                <th className="th-right">Total tax</th>
                <th className="th-right">Invoice value</th>
              </tr>
            </thead>
            <tbody>
              {report.byRate.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[0.78rem] text-ink-mute">
                    No taxable supplies in this period.
                  </td>
                </tr>
              ) : (
                report.byRate.map((r) => (
                  <tr key={r.rate}>
                    <td>
                      <Badge tone="brass" size="sm">{r.rate}%</Badge>
                    </td>
                    <td className="num td-right text-ink-soft">{formatINR(r.taxable)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(r.cgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(r.sgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(r.igst)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(r.totalTax)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(r.invoiceValue)}</td>
                  </tr>
                ))
              )}
            </tbody>
            {report.byRate.length > 0 ? (
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold text-ink">
                  <td>Total</td>
                  <td className="num td-right">{formatINR(t.taxable)}</td>
                  <td className="num td-right">{formatINR(t.cgst)}</td>
                  <td className="num td-right">{formatINR(t.sgst)}</td>
                  <td className="num td-right">{formatINR(t.igst)}</td>
                  <td className="num td-right">{formatINR(t.totalTax)}</td>
                  <td className="num td-right">{formatINR(t.invoiceValue)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow="HSN summary" title="Output tax by HSN & rate" subtitle="HSN codes default to 7113 for jewellery categories; confirm classification with your advisor." />
        <div className="table-scroll border-t border-line">
          <table className="data-table">
            <thead>
              <tr>
                <th>HSN</th>
                <th>Rate</th>
                <th className="th-right">Qty</th>
                <th className="th-right">Taxable value</th>
                <th className="th-right">CGST</th>
                <th className="th-right">SGST</th>
                <th className="th-right">IGST</th>
                <th className="th-right">Total tax</th>
              </tr>
            </thead>
            <tbody>
              {report.byHsn.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[0.78rem] text-ink-mute">
                    No invoice lines in this period.
                  </td>
                </tr>
              ) : (
                report.byHsn.map((h) => (
                  <tr key={`${h.hsn}-${h.rate}`}>
                    <td className="num font-semibold text-ink">{h.hsn}</td>
                    <td className="text-ink-soft">{h.rate}%</td>
                    <td className="num td-right text-ink-soft">{h.quantity}</td>
                    <td className="num td-right text-ink-soft">{formatINR(h.taxable)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(h.cgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(h.sgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(h.igst)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(h.totalTax)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader eyebrow={`${report.supplies.length} document${report.supplies.length === 1 ? "" : "s"}`} title="Supply register" subtitle="Invoice-level taxable value and tax split for the selected period." />
        {report.supplies.length === 0 ? (
          <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No taxable supplies in this period.</p>
        ) : (
          <div className="table-scroll border-t border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Recipient</th>
                  <th>GSTIN</th>
                  <th>Loc</th>
                  <th>Place of supply</th>
                  <th className="th-right">Taxable</th>
                  <th className="th-right">CGST</th>
                  <th className="th-right">SGST</th>
                  <th className="th-right">IGST</th>
                  <th className="th-right">Invoice value</th>
                </tr>
              </thead>
              <tbody>
                {report.supplies.map((s) => (
                  <tr key={s.invoiceNo}>
                    <td className="num font-semibold text-oxblood">{s.invoiceNo}</td>
                    <td className="whitespace-nowrap text-ink-soft">{formatDate(s.date, "dd MMM yyyy")}</td>
                    <td className="max-w-[12rem] truncate font-medium text-ink">{s.party ?? "Walk-in customer"}</td>
                    <td className="num text-ink-soft">{s.gstin ?? "—"}</td>
                    <td className="num text-ink-soft">{s.location}</td>
                    <td className="text-ink-soft">{s.placeOfSupply ?? "—"}</td>
                    <td className="num td-right text-ink-soft">{formatINR(s.taxable)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(s.cgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(s.sgst)}</td>
                    <td className="num td-right text-ink-soft">{formatINR(s.igst)}</td>
                    <td className="num td-right font-semibold text-ink">{formatINR(s.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold text-ink">
                  <td colSpan={6}>Total · {report.supplies.length} documents</td>
                  <td className="num td-right">{formatINR(t.taxable)}</td>
                  <td className="num td-right">{formatINR(t.cgst)}</td>
                  <td className="num td-right">{formatINR(t.sgst)}</td>
                  <td className="num td-right">{formatINR(t.igst)}</td>
                  <td className="num td-right">{formatINR(t.invoiceValue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
