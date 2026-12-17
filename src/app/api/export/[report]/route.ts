import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { authorize, getActiveLocation, getAllowedLocations, can, type SessionUser } from "@/lib/auth";
import { parseDateInput, toDateInput, formatDate, toNumber } from "@/lib/utils";
import {
  getFinanceReport,
  getGstReport,
  getInventoryReport,
  getSalesReport,
  type ReportRange,
} from "@/lib/reports";

export const runtime = "nodejs";

const BRAND = "6C1F2C";
const HEAD_BG = "F3EADB";

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FF3B2A1E" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${HEAD_BG}` } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = { bottom: { style: "thin", color: { argb: "FFD8C9B0" } } };
  });
  row.height = 20;
}

function titleBlock(ws: ExcelJS.Worksheet, title: string, subtitle: string, colSpan: number) {
  ws.mergeCells(1, 1, 1, colSpan);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 16, color: { argb: `FF${BRAND}` }, name: "Georgia" };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colSpan);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { size: 9, color: { argb: "FF7A6A5A" } };
  ws.getRow(2).height = 16;
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

function numCell(cell: ExcelJS.Cell, format = "#,##0.00") {
  cell.numFmt = format;
  cell.alignment = { horizontal: "right" };
}

function sectionRow(ws: ExcelJS.Worksheet, title: string, colSpan: number) {
  const row = ws.addRow([title]);
  ws.mergeCells(row.number, 1, row.number, colSpan);
  const cell = ws.getCell(row.number, 1);
  cell.font = { bold: true, size: 11, color: { argb: `FF${BRAND}` } };
  row.height = 20;
  return row;
}

function resolveRange(user: SessionUser, sp: URLSearchParams) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const fallbackFrom = new Date(today);
  fallbackFrom.setDate(fallbackFrom.getDate() - 29);
  const from = parseDateInput(sp.get("from")) ?? fallbackFrom;
  const to = parseDateInput(sp.get("to")) ?? today;
  return { from, to, activeId: null as string | null, code: sp.get("loc") };
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ report: string }> },
) {
  try {
    const user = await authorize("report.export");
    const { report } = await ctx.params;
    if (!["sales", "inventory", "finance", "gst"].includes(report)) {
      return NextResponse.json({ error: "Unknown report." }, { status: 404 });
    }

    const url = new URL(request.url);
    const { from, to } = resolveRange(user, url.searchParams);
    const [active, allowed] = await Promise.all([
      getActiveLocation(user, { allowAll: true }),
      getAllowedLocations(user),
    ]);
    const activeId = active.mode === "single" ? active.location.id : null;
    const locationIds = activeId ? [activeId] : allowed.map((l) => l.id);
    const locationLabel = active.mode === "single" ? `${active.location.name} (${active.location.code})` : "All locations";
    const range: ReportRange = { from, to, locationIds, locationLabel };
    const period = `${formatDate(from, "d MMM yyyy")} – ${formatDate(to, "d MMM yyyy")}`;
    const subtitle = `Aurum Jewellery ERP · ${locationLabel} · ${period} · generated ${formatDate(new Date(), "d MMM yyyy, HH:mm")} by ${user.name}`;

    const wb = new ExcelJS.Workbook();
    wb.creator = "Aurum Jewellery ERP";
    wb.created = new Date();
    let fileName = `aurum-${report}-${toDateInput(from)}-to-${toDateInput(to)}.xlsx`;

    if (report === "sales") {
      const r = await getSalesReport(range);
      const ws = wb.addWorksheet("Sales register", { views: [{ state: "frozen", ySplit: 5 }] });
      setWidths(ws, [16, 13, 26, 8, 11, 15, 13, 16, 13, 13]);
      titleBlock(ws, "Sales register", subtitle, 10);
      ws.addRow([]);

      const head = ws.addRow(["Invoice", "Date", "Party", "Loc", "Channel", "Taxable value", "GST", "Invoice value", "Balance due", "Status"]);
      styleHeader(head);

      for (const inv of r.invoices) {
        const row = ws.addRow([
          inv.invoiceNo,
          formatDate(inv.date, "dd MMM yyyy"),
          inv.party ?? "Walk-in customer",
          inv.location,
          inv.channel === "WHOLESALE" ? "Wholesale" : "Retail",
          inv.taxableValue,
          inv.tax,
          inv.grandTotal,
          inv.balance,
          inv.status.replace("_", " "),
        ]);
        [6, 7, 8, 9].forEach((c) => numCell(row.getCell(c)));
      }
      const tot = ws.addRow([
        "TOTAL",
        "",
        `${r.totals.invoiceCount} invoices`,
        "",
        "",
        r.totals.taxable,
        r.totals.tax,
        r.totals.grandTotal,
        r.totals.outstanding,
        "",
      ]);
      tot.font = { bold: true };
      [6, 7, 8, 9].forEach((c) => numCell(tot.getCell(c)));

      ws.addRow([]);
      const summary = wb.addWorksheet("Summary");
      setWidths(summary, [34, 22]);
      titleBlock(summary, "Sales summary", subtitle, 2);
      summary.addRow([]);
      const sHead = summary.addRow(["Measure", "Value"]);
      styleHeader(sHead);
      const sRows: Array<[string, number | string, boolean?]> = [
        ["Invoices raised", r.totals.invoiceCount],
        ["Gross subtotal", r.totals.subtotal, true],
        ["Discounts given", r.totals.discount, true],
        ["Taxable value", r.totals.taxable, true],
        ["GST collected", r.totals.tax, true],
        ["Invoice value", r.totals.grandTotal, true],
        ["Collected against these invoices", r.totals.collected, true],
        ["Outstanding against these invoices", r.totals.outstanding, true],
        ["Average invoice value", r.totals.avgTicket, true],
        ["Sales returns issued", r.totals.returnsCount],
        ["Value of sales returns", r.totals.returnsTotal, true],
      ];
      for (const [label, value, money] of sRows) {
        const row = summary.addRow([label, value]);
        row.getCell(1).font = { bold: false };
        if (money) numCell(row.getCell(2));
      }
      summary.addRow([]);
      sectionRow(summary, "By day", 2);
      const dHead = summary.addRow(["Date", "Invoices", "Taxable", "Invoice value"]);
      styleHeader(dHead);
      for (const d of r.byDay) {
        const row = summary.addRow([formatDate(`${d.date}T00:00:00`, "dd MMM yyyy"), d.count, d.taxable, d.total]);
        numCell(row.getCell(3));
        numCell(row.getCell(4));
      }
      summary.addRow([]);
      sectionRow(summary, "By location", 2);
      const lHead = summary.addRow(["Location", "Invoices", "Taxable", "Tax", "Value"]);
      styleHeader(lHead);
      for (const l of r.byLocation) {
        const row = summary.addRow([l.label, l.count, l.taxable, l.tax, l.total]);
        [3, 4, 5].forEach((c) => numCell(row.getCell(c)));
      }
      summary.addRow([]);
      sectionRow(summary, "By channel", 2);
      const cHead = summary.addRow(["Channel", "Invoices", "Taxable", "Tax", "Value"]);
      styleHeader(cHead);
      for (const c of r.byChannel) {
        const row = summary.addRow([c.label, c.count, c.taxable, c.tax, c.total]);
        [3, 4, 5].forEach((x) => numCell(row.getCell(x)));
      }
      summary.addRow([]);
      sectionRow(summary, "Top designs", 2);
      const tHead = summary.addRow(["Design", "Pieces", "Net weight (g)", "Value"]);
      styleHeader(tHead);
      for (const d of r.topDesigns) {
        const row = summary.addRow([d.description, d.count, d.netWeight, d.total]);
        numCell(row.getCell(3), "#,##0.000");
        numCell(row.getCell(4));
      }
      summary.addRow([]);
      sectionRow(summary, "Collections by mode", 2);
      const mHead = summary.addRow(["Mode", "Receipts", "Amount"]);
      styleHeader(mHead);
      for (const m of r.paymentMix) {
        const row = summary.addRow([m.method.replace("_", " "), m.count, m.amount]);
        numCell(row.getCell(3));
      }
      fileName = `aurum-sales-register-${toDateInput(from)}-to-${toDateInput(to)}.xlsx`;
    }

    if (report === "inventory") {
      const includeCost = can(user, "inventory.cost");
      const r = await getInventoryReport(range, includeCost);
      const ws = wb.addWorksheet("Position by location", { views: [{ state: "frozen", ySplit: 5 }] });
      setWidths(ws, [34, 12, 12, 12, 13, 12, 18]);
      titleBlock(ws, "Stock & valuation report", subtitle, 7);
      ws.addRow([]);
      const head = ws.addRow(["Location", "Available", "Reserved", "In transit", "Quarantine", "Other", "Cost value"]);
      styleHeader(head);
      for (const l of r.byLocation) {
        const row = ws.addRow([l.location, l.available, l.reserved, l.inTransit, l.quarantine, l.other, includeCost ? l.costValue : "—"]);
        [2, 3, 4, 5, 6].forEach((c) => numCell(row.getCell(c), "#,##0"));
        if (includeCost) numCell(row.getCell(7));
      }
      ws.addRow([]);
      sectionRow(ws, "Pieces by bucket", 7);
      const bHead = ws.addRow(["Bucket", "Pieces", "Cost value"]);
      styleHeader(bHead);
      for (const b of r.byBucket) {
        const row = ws.addRow([b.bucket.replace("_", " "), b.pieces, includeCost ? b.costValue : "—"]);
        numCell(row.getCell(2), "#,##0");
        if (includeCost) numCell(row.getCell(3));
      }
      ws.addRow([]);
      sectionRow(ws, "Stock by category", 7);
      const cHead = ws.addRow(["Category", "Available", "Held / other", "Available net weight (g)", "Cost value"]);
      styleHeader(cHead);
      for (const c of r.byCategory) {
        const row = ws.addRow([c.category, c.available, c.held, c.netWeight, includeCost ? c.costValue : "—"]);
        numCell(row.getCell(2), "#,##0");
        numCell(row.getCell(3), "#,##0");
        numCell(row.getCell(4), "#,##0.000");
        if (includeCost) numCell(row.getCell(5));
      }
      ws.addRow([]);
      sectionRow(ws, "Metal lots", 7);
      const mlHead = ws.addRow(["Lot code", "Metal", "Purity", "Location", "Bucket", "Net weight (g)", "Fine weight (g)", "Value"]);
      styleHeader(mlHead);
      for (const l of r.metalLots) {
        const row = ws.addRow([l.lotCode, l.metal, l.purity, l.location, l.bucket.replace("_", " "), l.netWeight, l.fineWeight, includeCost ? l.value : "—"]);
        numCell(row.getCell(6), "#,##0.000");
        numCell(row.getCell(7), "#,##0.000");
        if (includeCost) numCell(row.getCell(8));
      }
      ws.addRow([]);
      sectionRow(ws, "Stone lots", 7);
      const slHead = ws.addRow(["Lot code", "Stone", "Quality", "Location", "Bucket", "Carats", "Value"]);
      styleHeader(slHead);
      for (const l of r.stoneLots) {
        const row = ws.addRow([l.lotCode, l.stone, l.quality, l.location, l.bucket.replace("_", " "), l.carats, includeCost ? l.value : "—"]);
        numCell(row.getCell(6), "#,##0.000");
        if (includeCost) numCell(row.getCell(7));
      }
      ws.addRow([]);
      sectionRow(ws, "Reorder watchlist", 7);
      const rHead = ws.addRow(["Design", "SKU", "Category", "Purity", "Available", "Reorder level", "Shortfall"]);
      styleHeader(rHead);
      for (const l of r.lowStock) {
        const row = ws.addRow([l.design, l.sku, l.category, l.purity, l.available, l.reorderLevel, l.gap]);
        [5, 6, 7].forEach((c) => numCell(row.getCell(c), "#,##0"));
      }
      fileName = `aurum-stock-valuation-${toDateInput(to)}.xlsx`;
    }

    if (report === "finance") {
      const r = await getFinanceReport(range);
      const ws = wb.addWorksheet("Ageing & balances");
      setWidths(ws, [28, 12, 18]);
      titleBlock(ws, "Receivables & payables", subtitle, 3);
      ws.addRow([]);
      const kHead = ws.addRow(["Measure", "Value"]);
      styleHeader(kHead);
      const top: Array<[string, number]> = [
        ["Total receivables outstanding", r.receivableTotal],
        ["Total payables outstanding", r.payableTotal],
        ["Net position", r.receivableTotal - r.payableTotal],
        ["Customer receipts in period", r.movements.receipts],
        ["Supplier payments in period", r.movements.supplierPayments],
        ["Refunds in period", r.movements.refunds],
      ];
      for (const [label, value] of top) {
        const row = ws.addRow([label, value]);
        numCell(row.getCell(2));
      }
      ws.addRow([]);
      sectionRow(ws, "Receivables ageing", 3);
      let h = ws.addRow(["Ageing bucket", "Invoices", "Amount"]);
      styleHeader(h);
      for (const a of r.receivableAgeing) {
        const row = ws.addRow([a.bucket, a.count, a.amount]);
        numCell(row.getCell(2), "#,##0");
        numCell(row.getCell(3));
      }
      ws.addRow([]);
      sectionRow(ws, "Payables ageing", 3);
      h = ws.addRow(["Ageing bucket", "Orders", "Amount"]);
      styleHeader(h);
      for (const a of r.payableAgeing) {
        const row = ws.addRow([a.bucket, a.count, a.amount]);
        numCell(row.getCell(2), "#,##0");
        numCell(row.getCell(3));
      }
      ws.addRow([]);
      sectionRow(ws, "Largest debtors", 3);
      h = ws.addRow(["Customer", "Oldest (days)", "Outstanding"]);
      styleHeader(h);
      for (const d of r.topDebtors) {
        const row = ws.addRow([d.party, d.oldestDays, d.balance]);
        numCell(row.getCell(2), "#,##0");
        numCell(row.getCell(3));
      }
      ws.addRow([]);
      sectionRow(ws, "Largest creditors", 3);
      h = ws.addRow(["Supplier", "Oldest (days)", "Outstanding"]);
      styleHeader(h);
      for (const c of r.topCreditors) {
        const row = ws.addRow([c.party, c.oldestDays, c.balance]);
        numCell(row.getCell(2), "#,##0");
        numCell(row.getCell(3));
      }

      const pay = wb.addWorksheet("Payment movement", { views: [{ state: "frozen", ySplit: 5 }] });
      setWidths(pay, [16, 13, 26, 18, 18, 20, 8, 15]);
      titleBlock(pay, "Payments in period", subtitle, 8);
      pay.addRow([]);
      h = pay.addRow(["Payment", "Date", "Party", "Type", "Against", "Mode / reference", "Loc", "Amount"]);
      styleHeader(h);
      for (const p of r.receipts) {
        const row = pay.addRow([
          p.paymentNo,
          formatDate(p.date, "dd MMM yyyy"),
          p.party,
          p.type.replace("_", " "),
          p.against ?? "On account",
          `${p.method.replace("_", " ")}${p.reference ? ` · ${p.reference}` : ""}`,
          p.location,
          p.amount,
        ]);
        numCell(row.getCell(8));
      }
      fileName = `aurum-receivables-payables-${toDateInput(from)}-to-${toDateInput(to)}.xlsx`;
    }

    if (report === "gst") {
      const r = await getGstReport(range);
      const sum = wb.addWorksheet("GST summary", { views: [{ state: "frozen", ySplit: 5 }] });
      setWidths(sum, [16, 22, 16, 14, 14, 14, 16]);
      titleBlock(sum, "GST summary", subtitle, 7);
      sum.addRow([]);

      let h = sum.addRow(["Rate-wise summary", "Taxable value", "CGST", "SGST", "IGST", "Total tax", "Invoice value"]);
      styleHeader(h);
      for (const x of r.byRate) {
        const row = sum.addRow([`${x.rate}%`, x.taxable, x.cgst, x.sgst, x.igst, x.totalTax, x.invoiceValue]);
        [2, 3, 4, 5, 6, 7].forEach((c) => numCell(row.getCell(c)));
      }
      const t = sum.addRow([
        "TOTAL",
        r.totals.taxable,
        r.totals.cgst,
        r.totals.sgst,
        r.totals.igst,
        r.totals.totalTax,
        r.totals.invoiceValue,
      ]);
      t.font = { bold: true };
      [2, 3, 4, 5, 6, 7].forEach((c) => numCell(t.getCell(c)));

      sum.addRow([]);
      sectionRow(sum, "HSN summary", 7);
      h = sum.addRow(["HSN", "Rate %", "Quantity", "Taxable value", "CGST", "SGST", "IGST"]);
      styleHeader(h);
      for (const x of r.byHsn) {
        const row = sum.addRow([x.hsn, x.rate, x.quantity, x.taxable, x.cgst, x.sgst, x.igst]);
        numCell(row.getCell(2), "0.00");
        numCell(row.getCell(3), "#,##0");
        [4, 5, 6, 7].forEach((c) => numCell(row.getCell(c)));
      }

      const sup = wb.addWorksheet("Supply register", { views: [{ state: "frozen", ySplit: 5 }] });
      setWidths(sup, [16, 13, 26, 18, 8, 18, 15, 12, 12, 12, 16]);
      titleBlock(sup, "Supply register", subtitle, 11);
      sup.addRow([]);
      h = sup.addRow(["Invoice", "Date", "Recipient", "GSTIN", "Loc", "Place of supply", "Taxable", "CGST", "SGST", "IGST", "Invoice value"]);
      styleHeader(h);
      for (const s of r.supplies) {
        const row = sup.addRow([
          s.invoiceNo,
          formatDate(s.date, "dd MMM yyyy"),
          s.party ?? "Walk-in customer",
          s.gstin ?? "",
          s.location,
          s.placeOfSupply ?? "",
          s.taxable,
          s.cgst,
          s.sgst,
          s.igst,
          s.grandTotal,
        ]);
        [7, 8, 9, 10, 11].forEach((c) => numCell(row.getCell(c)));
      }
      fileName = `aurum-gst-summary-${toDateInput(from)}-to-${toDateInput(to)}.xlsx`;
    }

    const bytes = await wb.xlsx.writeBuffer();
    const body = Buffer.from(bytes as ArrayBuffer);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Export failed.";
    return NextResponse.json({ error: message }, { status: message.includes("permission") || message.includes("session") ? 403 : 500 });
  }
}
