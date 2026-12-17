import { prisma } from "@/lib/prisma";
import { toNumber } from "@/lib/utils";

export type ReportKind = "sales" | "inventory" | "finance" | "gst";

export interface ReportRange {
  from: Date;
  to: Date;
  locationIds: string[];
  locationLabel: string;
}

function endExclusive(to: Date) {
  const d = new Date(to);
  d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOf(from: Date) {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  return d;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface InvoiceRow {
  id: string;
  invoiceNo: string;
  date: Date;
  party: string | null;
  location: string;
  channel: string;
  status: string;
  taxableValue: number;
  tax: number;
  grandTotal: number;
  amountPaid: number;
  balance: number;
}

export interface GroupRow {
  label: string;
  count: number;
  taxable: number;
  tax: number;
  total: number;
  secondary?: string;
}

export interface SalesReport {
  kind: "sales";
  from: Date;
  to: Date;
  locationLabel: string;
  totals: {
    invoiceCount: number;
    subtotal: number;
    discount: number;
    taxable: number;
    tax: number;
    grandTotal: number;
    collected: number;
    outstanding: number;
    returnsCount: number;
    returnsTotal: number;
    avgTicket: number;
  };
  byDay: Array<{ date: string; count: number; total: number; taxable: number }>;
  byLocation: GroupRow[];
  byChannel: GroupRow[];
  byMetal: Array<{ metal: string; count: number; netWeight: number; taxable: number; total: number }>;
  topDesigns: Array<{ description: string; count: number; netWeight: number; total: number }>;
  paymentMix: Array<{ method: string; count: number; amount: number }>;
  invoices: InvoiceRow[];
}

export async function getSalesReport(range: ReportRange): Promise<SalesReport> {
  const from = startOf(range.from);
  const toEx = endExclusive(range.to);
  const baseWhere = { locationId: { in: range.locationIds }, businessDate: { gte: from, lt: toEx }, status: { not: "CANCELLED" as const } };

  const [invoices, returns] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: baseWhere,
      include: {
        party: { select: { name: true } },
        location: { select: { code: true, name: true } },
        lines: { select: { description: true, metalType: true, netWeight: true, taxableValue: true, lineTotal: true, quantity: true } },
      },
      orderBy: [{ businessDate: "asc" }, { invoiceNo: "asc" }],
    }),
    prisma.salesReturn.findMany({ where: { locationId: { in: range.locationIds }, createdAt: { gte: from, lt: toEx } }, select: { totalAmount: true } }),
  ]);

  const paymentRows = await prisma.payment.findMany({
    where: { locationId: { in: range.locationIds }, paymentDate: { gte: from, lt: toEx }, status: "COMPLETED" },
    select: { method: true, amount: true, type: true },
  });

  let subtotal = 0;
  let discount = 0;
  let taxable = 0;
  let tax = 0;
  let grand = 0;
  let paid = 0;

  const dayMap = new Map<string, { count: number; total: number; taxable: number }>();
  const locMap = new Map<string, GroupRow>();
  const chanMap = new Map<string, GroupRow>();
  const metalMap = new Map<string, { metal: string; count: number; netWeight: number; taxable: number; total: number }>();
  const designMap = new Map<string, { description: string; count: number; netWeight: number; total: number }>();
  const rows: InvoiceRow[] = [];

  for (const inv of invoices) {
    const invTax = toNumber(inv.cgstTotal) + toNumber(inv.sgstTotal) + toNumber(inv.igstTotal);
    const t = toNumber(inv.taxableValue);
    const g = toNumber(inv.grandTotal);
    const p = toNumber(inv.amountPaid);
    subtotal += toNumber(inv.subtotal);
    discount += toNumber(inv.discountTotal);
    taxable += t;
    tax += invTax;
    grand += g;
    paid += p;

    const dayKey = inv.businessDate.toISOString().slice(0, 10);
    const day = dayMap.get(dayKey) ?? { count: 0, total: 0, taxable: 0 };
    day.count += 1;
    day.total += g;
    day.taxable += t;
    dayMap.set(dayKey, day);

    const locLabel = `${inv.location.code} · ${inv.location.name}`;
    const loc = locMap.get(locLabel) ?? { label: locLabel, count: 0, taxable: 0, tax: 0, total: 0 };
    loc.count += 1;
    loc.taxable += t;
    loc.tax += invTax;
    loc.total += g;
    locMap.set(locLabel, loc);

    const chLabel = inv.channel === "WHOLESALE" ? "Wholesale" : "Retail";
    const ch = chanMap.get(chLabel) ?? { label: chLabel, count: 0, taxable: 0, tax: 0, total: 0 };
    ch.count += 1;
    ch.taxable += t;
    ch.tax += invTax;
    ch.total += g;
    chanMap.set(chLabel, ch);

    for (const line of inv.lines) {
      const m = metalMap.get(line.metalType) ?? { metal: line.metalType, count: 0, netWeight: 0, taxable: 0, total: 0 };
      m.count += line.quantity;
      m.netWeight += toNumber(line.netWeight);
      m.taxable += toNumber(line.taxableValue);
      m.total += toNumber(line.lineTotal);
      metalMap.set(line.metalType, m);

      const d = designMap.get(line.description) ?? { description: line.description, count: 0, netWeight: 0, total: 0 };
      d.count += line.quantity;
      d.netWeight += toNumber(line.netWeight);
      d.total += toNumber(line.lineTotal);
      designMap.set(line.description, d);
    }

    rows.push({
      id: inv.id,
      invoiceNo: inv.invoiceNo,
      date: inv.businessDate,
      party: inv.party?.name ?? inv.customerName ?? null,
      location: inv.location.code,
      channel: inv.channel,
      status: inv.status,
      taxableValue: r2(t),
      tax: r2(invTax),
      grandTotal: r2(g),
      amountPaid: r2(p),
      balance: r2(Math.max(0, g - p)),
    });
  }

  const methodMap = new Map<string, { method: string; count: number; amount: number }>();
  for (const p of paymentRows) {
    if (p.type !== "CUSTOMER_RECEIPT") continue;
    const m = methodMap.get(p.method) ?? { method: p.method, count: 0, amount: 0 };
    m.count += 1;
    m.amount += toNumber(p.amount);
    methodMap.set(p.method, m);
  }

  return {
    kind: "sales",
    from: range.from,
    to: range.to,
    locationLabel: range.locationLabel,
    totals: {
      invoiceCount: invoices.length,
      subtotal: r2(subtotal),
      discount: r2(discount),
      taxable: r2(taxable),
      tax: r2(tax),
      grandTotal: r2(grand),
      collected: r2(paid),
      outstanding: r2(Math.max(0, grand - paid)),
      returnsCount: returns.length,
      returnsTotal: r2(returns.reduce((s, r) => s + toNumber(r.totalAmount), 0)),
      avgTicket: invoices.length ? r2(grand / invoices.length) : 0,
    },
    byDay: [...dayMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({ date, count: v.count, total: r2(v.total), taxable: r2(v.taxable) })),
    byLocation: [...locMap.values()].map((g) => ({ ...g, taxable: r2(g.taxable), tax: r2(g.tax), total: r2(g.total) })),
    byChannel: [...chanMap.values()].map((g) => ({ ...g, taxable: r2(g.taxable), tax: r2(g.tax), total: r2(g.total) })),
    byMetal: [...metalMap.values()].map((m) => ({ ...m, netWeight: r2(m.netWeight), taxable: r2(m.taxable), total: r2(m.total) })),
    topDesigns: [...designMap.values()].sort((a, b) => b.total - a.total).slice(0, 12).map((d) => ({ ...d, netWeight: r2(d.netWeight), total: r2(d.total) })),
    paymentMix: [...methodMap.values()].map((m) => ({ ...m, amount: r2(m.amount) })).sort((a, b) => b.amount - a.amount),
    invoices: rows,
  };
}

export interface InventoryReport {
  kind: "inventory";
  asOf: Date;
  locationLabel: string;
  includeCost: boolean;
  totals: { availablePieces: number; heldPieces: number; unsellablePieces: number; totalCostValue: number; metalFineWeight: number; metalValue: number; stoneCarats: number; stoneValue: number };
  byBucket: Array<{ bucket: string; pieces: number; costValue: number }>;
  byLocation: Array<{ location: string; available: number; reserved: number; inTransit: number; quarantine: number; other: number; costValue: number }>;
  byCategory: Array<{ category: string; available: number; held: number; netWeight: number; costValue: number }>;
  metalLots: Array<{ lotCode: string; metal: string; purity: string; location: string; bucket: string; netWeight: number; fineWeight: number; value: number }>;
  stoneLots: Array<{ lotCode: string; stone: string; quality: string; location: string; bucket: string; carats: number; value: number }>;
  lowStock: Array<{ design: string; sku: string; category: string; purity: string; available: number; reorderLevel: number; gap: number }>;
}

export async function getInventoryReport(range: ReportRange, includeCost: boolean): Promise<InventoryReport> {
  const locations = await prisma.location.findMany({ where: { id: { in: range.locationIds } }, select: { id: true, code: true, name: true } });
  const locMapName = new Map(locations.map((l) => [l.id, `${l.code} · ${l.name}`]));

  const [balances, variants] = await Promise.all([
    prisma.stockBalance.findMany({
      where: { locationId: { in: range.locationIds }, quantity: { gt: 0 } },
      include: {
        location: { select: { code: true } },
        stockObject: {
          include: {
            item: {
              include: {
                variant: { include: { design: { include: { category: { select: { name: true } } } } } },
              },
            },
            metalLot: true,
            stoneLot: true,
          },
        },
      },
    }),
    prisma.productVariant.findMany({
      where: { isActive: true, design: { isActive: true } },
      include: { design: { include: { category: { select: { name: true } } } } },
      orderBy: [{ design: { name: "asc" } }, { sku: "asc" }],
    }),
  ]);

  const bucketMap = new Map<string, { bucket: string; pieces: number; costValue: number }>();
  const locMap = new Map<string, { location: string; available: number; reserved: number; inTransit: number; quarantine: number; other: number; costValue: number }>();
  const catMap = new Map<string, { category: string; available: number; held: number; netWeight: number; costValue: number }>();
  const variantAvail = new Map<string, number>();
  const metalLots: InventoryReport["metalLots"] = [];
  const stoneLots: InventoryReport["stoneLots"] = [];

  let availablePieces = 0;
  let heldPieces = 0;
  let unsellablePieces = 0;
  let totalCostValue = 0;
  let metalFineWeight = 0;
  let metalValue = 0;
  let stoneCarats = 0;
  let stoneValue = 0;

  for (const b of balances) {
    const locKey = locMapName.get(b.locationId) ?? b.location.code;
    const locRow =
      locMap.get(locKey) ?? { location: locKey, available: 0, reserved: 0, inTransit: 0, quarantine: 0, other: 0, costValue: 0 };
    const piece = b.stockObject.item;
    if (piece) {
      const cost = includeCost ? toNumber(piece.totalCost) : 0;
      const bucketRow = bucketMap.get(b.bucket) ?? { bucket: b.bucket, pieces: 0, costValue: 0 };
      bucketRow.pieces += 1;
      bucketRow.costValue += cost;
      bucketMap.set(b.bucket, bucketRow);

      if (b.bucket === "AVAILABLE") {
        availablePieces += 1;
        locRow.available += 1;
        variantAvail.set(piece.variantId, (variantAvail.get(piece.variantId) ?? 0) + 1);
      } else if (b.bucket === "RESERVED") {
        heldPieces += 1;
        locRow.reserved += 1;
      } else if (b.bucket === "IN_TRANSIT") {
        heldPieces += 1;
        locRow.inTransit += 1;
      } else if (b.bucket === "QUARANTINE") {
        unsellablePieces += 1;
        locRow.quarantine += 1;
      } else {
        unsellablePieces += 1;
        locRow.other += 1;
      }
      locRow.costValue += cost;
      totalCostValue += cost;

      const catName = piece.variant.design.category.name;
      const catRow = catMap.get(catName) ?? { category: catName, available: 0, held: 0, netWeight: 0, costValue: 0 };
      if (b.bucket === "AVAILABLE") {
        catRow.available += 1;
        catRow.netWeight += toNumber(piece.netWeight);
      } else {
        catRow.held += 1;
      }
      catRow.costValue += cost;
      catMap.set(catName, catRow);
    } else if (b.stockObject.metalLot) {
      const lot = b.stockObject.metalLot;
      const net = toNumber(b.netWeight);
      const value = includeCost ? net * toNumber(lot.costPerGram) : 0;
      metalLots.push({
        lotCode: lot.lotCode,
        metal: lot.metalType,
        purity: lot.purity,
        location: locKey,
        bucket: b.bucket,
        netWeight: r2(net),
        fineWeight: r2(toNumber(b.fineWeight)),
        value: r2(value),
      });
      if (b.bucket === "AVAILABLE") {
        metalFineWeight += toNumber(b.fineWeight);
        metalValue += value;
      }
    } else if (b.stockObject.stoneLot) {
      const lot = b.stockObject.stoneLot;
      const carats = toNumber(b.carats);
      const value = includeCost ? carats * toNumber(lot.costPerCarat) : 0;
      stoneLots.push({
        lotCode: lot.lotCode,
        stone: lot.stoneType,
        quality: [lot.shape, lot.color, lot.clarity].filter(Boolean).join(" · "),
        location: locKey,
        bucket: b.bucket,
        carats: r3(carats),
        value: r2(value),
      });
      if (b.bucket === "AVAILABLE") {
        stoneCarats += carats;
        stoneValue += value;
      }
    }
    locMap.set(locKey, locRow);
  }

  const lowStock = variants
    .map((v) => ({ v, available: variantAvail.get(v.id) ?? 0 }))
    .filter((r) => r.available < r.v.reorderLevel)
    .map((r) => ({
      design: r.v.design.name,
      sku: r.v.sku,
      category: r.v.design.category.name,
      purity: `${r.v.metalType.charAt(0)}${r.v.metalType.slice(1).toLowerCase()} ${r.v.purity}`,
      available: r.available,
      reorderLevel: r.v.reorderLevel,
      gap: r.v.reorderLevel - r.available,
    }))
    .sort((a, b) => b.gap - a.gap || a.available - b.available);

  return {
    kind: "inventory",
    asOf: new Date(),
    locationLabel: range.locationLabel,
    includeCost,
    totals: {
      availablePieces,
      heldPieces,
      unsellablePieces,
      totalCostValue: r2(totalCostValue),
      metalFineWeight: r3(metalFineWeight),
      metalValue: r2(metalValue),
      stoneCarats: r3(stoneCarats),
      stoneValue: r2(stoneValue),
    },
    byBucket: [...bucketMap.values()].map((b) => ({ ...b, costValue: r2(b.costValue) })),
    byLocation: [...locMap.values()].map((l) => ({ ...l, costValue: r2(l.costValue) })),
    byCategory: [...catMap.values()].map((c) => ({ ...c, netWeight: r3(c.netWeight), costValue: r2(c.costValue) })),
    metalLots,
    stoneLots,
    lowStock,
  };
}

function r3(n: number) {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export interface AgeingRow {
  bucket: string;
  count: number;
  amount: number;
}

export interface FinanceReport {
  kind: "finance";
  from: Date;
  to: Date;
  locationLabel: string;
  receivableTotal: number;
  payableTotal: number;
  receivableAgeing: AgeingRow[];
  payableAgeing: AgeingRow[];
  movements: { receipts: number; supplierPayments: number; refunds: number; receiptCount: number; supplierPaymentCount: number; refundCount: number };
  byMethod: Array<{ method: string; receipts: number; payments: number }>;
  topDebtors: Array<{ party: string; phone: string | null; balance: number; oldestDays: number; invoices: number }>;
  topCreditors: Array<{ party: string; balance: number; oldestDays: number; orders: number }>;
  receipts: Array<{ paymentNo: string; date: Date; party: string; type: string; method: string; reference: string | null; against: string | null; location: string; amount: number }>;
}

const AGE_BUCKETS = [
  { label: "0–30 days", min: 0, max: 30 },
  { label: "31–60 days", min: 31, max: 60 },
  { label: "61–90 days", min: 61, max: 90 },
  { label: "Over 90 days", min: 91, max: Number.POSITIVE_INFINITY },
];

function ageDays(date: Date) {
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
}

export async function getFinanceReport(range: ReportRange): Promise<FinanceReport> {
  const from = startOf(range.from);
  const toEx = endExclusive(range.to);

  const [invoices, pos, payments] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { partyId: { not: null }, status: { in: ["ISSUED", "PARTIALLY_PAID"] }, locationId: { in: range.locationIds } },
      include: { party: { select: { name: true, phone: true } }, location: { select: { code: true } } },
    }),
    prisma.purchaseOrder.findMany({
      where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED", "RECEIVED"] }, locationId: { in: range.locationIds } },
      include: { supplier: { select: { name: true } } },
    }),
    prisma.payment.findMany({
      where: { locationId: { in: range.locationIds }, status: "COMPLETED" },
      include: {
        party: { select: { name: true } },
        location: { select: { code: true } },
        invoice: { select: { invoiceNo: true } },
        purchaseOrder: { select: { orderNo: true } },
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),
  ]);

  const recAge = AGE_BUCKETS.map((b) => ({ bucket: b.label, count: 0, amount: 0 }));
  const payAge = AGE_BUCKETS.map((b) => ({ bucket: b.label, count: 0, amount: 0 }));
  const debtorMap = new Map<string, { party: string; phone: string | null; balance: number; oldestDays: number; invoices: number }>();
  const creditorMap = new Map<string, { party: string; balance: number; oldestDays: number; orders: number }>();

  let receivableTotal = 0;
  let payableTotal = 0;

  for (const inv of invoices) {
    const bal = Math.max(0, toNumber(inv.grandTotal) - toNumber(inv.amountPaid));
    if (bal <= 0.5) continue;
    const age = ageDays(inv.businessDate);
    const idx = AGE_BUCKETS.findIndex((b) => age >= b.min && age <= b.max);
    recAge[idx === -1 ? AGE_BUCKETS.length - 1 : idx]!.count += 1;
    recAge[idx === -1 ? AGE_BUCKETS.length - 1 : idx]!.amount += bal;
    receivableTotal += bal;
    const name = inv.party?.name ?? "Unassigned";
    const d = debtorMap.get(name) ?? { party: name, phone: inv.party?.phone ?? null, balance: 0, oldestDays: 0, invoices: 0 };
    d.balance += bal;
    d.oldestDays = Math.max(d.oldestDays, age);
    d.invoices += 1;
    debtorMap.set(name, d);
  }

  for (const po of pos) {
    const bal = Math.max(0, toNumber(po.totalAmount) - toNumber(po.amountPaid));
    if (bal <= 0.5) continue;
    const age = ageDays(po.orderDate);
    const idx = AGE_BUCKETS.findIndex((b) => age >= b.min && age <= b.max);
    payAge[idx === -1 ? AGE_BUCKETS.length - 1 : idx]!.count += 1;
    payAge[idx === -1 ? AGE_BUCKETS.length - 1 : idx]!.amount += bal;
    payableTotal += bal;
    const c = creditorMap.get(po.supplier.name) ?? { party: po.supplier.name, balance: 0, oldestDays: 0, orders: 0 };
    c.balance += bal;
    c.oldestDays = Math.max(c.oldestDays, age);
    c.orders += 1;
    creditorMap.set(po.supplier.name, c);
  }

  const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() < toEx.getTime();
  const periodPayments = payments.filter((p) => inRange(p.paymentDate));
  const movements = { receipts: 0, supplierPayments: 0, refunds: 0, receiptCount: 0, supplierPaymentCount: 0, refundCount: 0 };
  const methodMap = new Map<string, { method: string; receipts: number; payments: number }>();
  for (const p of periodPayments) {
    const amt = toNumber(p.amount);
    const m = methodMap.get(p.method) ?? { method: p.method, receipts: 0, payments: 0 };
    if (p.type === "CUSTOMER_RECEIPT") {
      movements.receipts += amt;
      movements.receiptCount += 1;
      m.receipts += amt;
    } else if (p.type === "SUPPLIER_PAYMENT") {
      movements.supplierPayments += amt;
      movements.supplierPaymentCount += 1;
      m.payments += amt;
    } else {
      movements.refunds += amt;
      movements.refundCount += 1;
      m.payments += amt;
    }
    methodMap.set(p.method, m);
  }

  return {
    kind: "finance",
    from: range.from,
    to: range.to,
    locationLabel: range.locationLabel,
    receivableTotal: r2(receivableTotal),
    payableTotal: r2(payableTotal),
    receivableAgeing: recAge.map((a) => ({ ...a, amount: r2(a.amount) })),
    payableAgeing: payAge.map((a) => ({ ...a, amount: r2(a.amount) })),
    movements: {
      receipts: r2(movements.receipts),
      supplierPayments: r2(movements.supplierPayments),
      refunds: r2(movements.refunds),
      receiptCount: movements.receiptCount,
      supplierPaymentCount: movements.supplierPaymentCount,
      refundCount: movements.refundCount,
    },
    byMethod: [...methodMap.values()].map((m) => ({ ...m, receipts: r2(m.receipts), payments: r2(m.payments) })),
    topDebtors: [...debtorMap.values()].sort((a, b) => b.balance - a.balance).slice(0, 10).map((d) => ({ ...d, balance: r2(d.balance) })),
    topCreditors: [...creditorMap.values()].sort((a, b) => b.balance - a.balance).slice(0, 10).map((c) => ({ ...c, balance: r2(c.balance) })),
    receipts: periodPayments.map((p) => ({
      paymentNo: p.paymentNo,
      date: p.paymentDate,
      party: p.party.name,
      type: p.type,
      method: p.method,
      reference: p.reference,
      against: p.invoice?.invoiceNo ?? p.purchaseOrder?.orderNo ?? null,
      location: p.location.code,
      amount: r2(toNumber(p.amount)),
    })),
  };
}

export interface GstReport {
  kind: "gst";
  from: Date;
  to: Date;
  locationLabel: string;
  totals: { taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number; invoices: number };
  byRate: Array<{ rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number }>;
  byHsn: Array<{ hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number; quantity: number }>;
  supplies: Array<{ invoiceNo: string; date: Date; party: string | null; gstin: string | null; location: string; placeOfSupply: string | null; taxable: number; cgst: number; sgst: number; igst: number; grandTotal: number }>;
}

export async function getGstReport(range: ReportRange): Promise<GstReport> {
  const from = startOf(range.from);
  const toEx = endExclusive(range.to);
  const invoices = await prisma.salesInvoice.findMany({
    where: { locationId: { in: range.locationIds }, businessDate: { gte: from, lt: toEx }, status: { not: "CANCELLED" } },
    include: {
      party: { select: { name: true, gstin: true } },
      location: { select: { code: true } },
      lines: { select: { hsnCode: true, quantity: true, taxableValue: true, cgstRate: true, cgstAmount: true, sgstRate: true, sgstAmount: true, igstRate: true, igstAmount: true, lineTotal: true } },
    },
    orderBy: [{ businessDate: "asc" }, { invoiceNo: "asc" }],
  });

  const rateMap = new Map<number, { rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number }>();
  const hsnMap = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number; quantity: number }>();

  let taxable = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let value = 0;

  const supplies: GstReport["supplies"] = [];

  for (const inv of invoices) {
    const invTaxable = toNumber(inv.taxableValue);
    const invCgst = toNumber(inv.cgstTotal);
    const invSgst = toNumber(inv.sgstTotal);
    const invIgst = toNumber(inv.igstTotal);
    taxable += invTaxable;
    cgst += invCgst;
    sgst += invSgst;
    igst += invIgst;
    value += toNumber(inv.grandTotal);
    supplies.push({
      invoiceNo: inv.invoiceNo,
      date: inv.businessDate,
      party: inv.party?.name ?? inv.customerName ?? null,
      gstin: inv.party?.gstin ?? null,
      location: inv.location.code,
      placeOfSupply: inv.placeOfSupply,
      taxable: r2(invTaxable),
      cgst: r2(invCgst),
      sgst: r2(invSgst),
      igst: r2(invIgst),
      grandTotal: r2(toNumber(inv.grandTotal)),
    });

    for (const line of inv.lines) {
      const rate = r2(toNumber(line.cgstRate) + toNumber(line.sgstRate) + toNumber(line.igstRate));
      const lt = toNumber(line.taxableValue);
      const lc = toNumber(line.cgstAmount);
      const ls = toNumber(line.sgstAmount);
      const li = toNumber(line.igstAmount);
      const lv = toNumber(line.lineTotal);

      const r =
        rateMap.get(rate) ?? { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, invoiceValue: 0 };
      r.taxable += lt;
      r.cgst += lc;
      r.sgst += ls;
      r.igst += li;
      r.totalTax += lc + ls + li;
      r.invoiceValue += lv;
      rateMap.set(rate, r);

      const hsnKey = `${line.hsnCode}|${rate}`;
      const h =
        hsnMap.get(hsnKey) ??
        { hsn: line.hsnCode, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, invoiceValue: 0, quantity: 0 };
      h.taxable += lt;
      h.cgst += lc;
      h.sgst += ls;
      h.igst += li;
      h.totalTax += lc + ls + li;
      h.invoiceValue += lv;
      h.quantity += line.quantity;
      hsnMap.set(hsnKey, h);
    }
  }

  return {
    kind: "gst",
    from: range.from,
    to: range.to,
    locationLabel: range.locationLabel,
    totals: {
      taxable: r2(taxable),
      cgst: r2(cgst),
      sgst: r2(sgst),
      igst: r2(igst),
      totalTax: r2(cgst + sgst + igst),
      invoiceValue: r2(value),
      invoices: invoices.length,
    },
    byRate: [...rateMap.values()].sort((a, b) => a.rate - b.rate).map((x) => ({ ...x, taxable: r2(x.taxable), cgst: r2(x.cgst), sgst: r2(x.sgst), igst: r2(x.igst), totalTax: r2(x.totalTax), invoiceValue: r2(x.invoiceValue) })),
    byHsn: [...hsnMap.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate).map((x) => ({ ...x, taxable: r2(x.taxable), cgst: r2(x.cgst), sgst: r2(x.sgst), igst: r2(x.igst), totalTax: r2(x.totalTax), invoiceValue: r2(x.invoiceValue) })),
    supplies,
  };
}
