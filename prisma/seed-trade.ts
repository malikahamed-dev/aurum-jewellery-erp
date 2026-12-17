/* eslint-disable no-console */
/** Trading history for the seed: retail bills, wholesale orders, receipts and returns. */
import { Prisma, type PaymentMethod } from "@prisma/client";
import { computeInvoiceTotals, computePricing } from "../src/lib/pricing";
import { prisma as db } from "../src/lib/prisma";
import {
  cancelWholesaleOrder,
  confirmWholesaleOrder,
  createRetailInvoice,
  createSalesReturn,
  createWholesaleOrder,
  dispatchWholesaleOrder,
  recordPayment,
} from "../src/services/sales";
import { DAY, daysAgo, pickWeighted, round, type PieceInfo, type SeedContext } from "./seed-types";

// ───────────────────────────── pricing helpers ─────────────────────────────

function latestRate(ctx: SeedContext, metalType: string, purity: string) {
  for (let i = ctx.rates.length - 1; i >= 0; i--) {
    const r = ctx.rates[i]!;
    if (r.metalType === metalType && r.purity === purity) return r.ratePerGram;
  }
  throw new Error(`No seeded rate for ${metalType} ${purity}`);
}

function quotePiece(ctx: SeedContext, piece: PieceInfo, discount: string, interState: boolean) {
  return computePricing({
    netWeight: piece.netWeight,
    ratePerGram: String(latestRate(ctx, piece.metalType, piece.purity)),
    makingType: piece.makingType,
    makingValue: piece.makingValue,
    wastagePct: piece.wastagePct,
    stoneValue: piece.stoneValue,
    otherCharges: "0",
    discount,
    gstRate: piece.gstRate,
    interState,
  });
}

function ref(prefix: string, n: number) {
  return `${prefix}-${String(n).padStart(5, "0")}`;
}

// ───────────────────────────── retail ─────────────────────────────

interface RetailRec {
  id: string;
  invoiceNo: string;
  date: Date;
  locationCode: string;
  partyKey: string;
  lines: Array<{ id: string; stockObjectId: string; description: string }>;
}

interface CreditRec {
  invoiceId: string;
  invoiceNo: string;
  date: Date;
  locationCode: string;
  outstanding: number;
}

function takeRetailPiece(ctx: SeedContext, locationCode: string): PieceInfo | null {
  const pool = ctx.pools[locationCode]!;
  const candidates = locationCode === "AHM" ? pool.filter((p) => p.pace !== "slow") : pool;
  if (!candidates.length) return null;
  const piece = pickWeighted(
    candidates,
    (p) => (p.pace === "fast" ? 5 : p.pace === "medium" ? 2.2 : 0.45),
    ctx.rng,
  );
  pool.splice(pool.indexOf(piece), 1);
  return piece;
}

async function runRetail(ctx: SeedContext, invoices: RetailRec[], credits: CreditRec[]) {
  const { users, rng } = ctx;
  const PAY_METHODS: PaymentMethod[] = ["UPI", "CARD", "CASH", "BANK_TRANSFER", "CHEQUE"];
  let refCounter = 41000;

  for (let d = 60; d >= 0; d--) {
    const dow = daysAgo(d, 12, 0).getDay();
    let bills = dow === 0 || dow === 6 ? 2 : 1;
    if (rng() < 0.2) bills += 1;
    if (rng() < 0.12) bills -= 1;
    if (d === 0) bills = Math.min(bills, 2);

    for (let b = 0; b < bills; b++) {
      let locationCode = rng() < 0.62 ? "JB" : "AHM";
      let first = takeRetailPiece(ctx, locationCode);
      if (!first) {
        locationCode = "JB";
        first = takeRetailPiece(ctx, "JB");
      }
      if (!first) continue;
      const billPieces: PieceInfo[] = [first];
      if (rng() < 0.3) {
        const second = takeRetailPiece(ctx, locationCode);
        if (second) billPieces.push(second);
      }

      const partyOptions = locationCode === "JB" ? ["ananya", "vikram"] : ["kavita"];
      const useCustomer = rng() < 0.38;
      const partyKey = useCustomer ? partyOptions[Math.floor(rng() * partyOptions.length)]! : "walkin";
      const partyId = partyKey === "walkin" ? null : ctx.partyIds[partyKey]!;

      // Dates are clamped to the past, including today's bills.
      const saleDate =
        d === 0
          ? new Date(Date.now() - Math.floor((1 + rng() * 4) * 3600 * 1000))
          : daysAgo(d, 11 + Math.floor(rng() * 9), Math.floor(rng() * 60));

      // Auspicious round-rupee discounts on a subset of bills.
      let discount = "0";
      const baseGross = Number(quotePiece(ctx, billPieces[0]!, "0", false).grossValue);
      if (rng() < 0.42 && baseGross > 6000) {
        const options = [251, 501, 1100, 2100, 3100].filter((x) => x <= baseGross * 0.05);
        if (options.length) discount = String(options[Math.floor(rng() * options.length)]);
      }

      const breakdowns = billPieces.map((p, i) => quotePiece(ctx, p, i === 0 ? discount : "0", false));
      const totals = computeInvoiceTotals(breakdowns);
      const grand = Number(totals.grandTotal);

      const roll = rng();
      const method: PaymentMethod = roll < 0.5 ? "UPI" : roll < 0.78 ? "CARD" : roll < 0.93 ? "CASH" : "BANK_TRANSFER";
      const payments: Array<{ method: PaymentMethod; amount: string; reference?: string }> = [];

      if (partyKey === "walkin") {
        if (grand >= 25000 && rng() < 0.22) {
          const upi = Math.round((grand * 0.6) / 100) * 100;
          payments.push(
            { method: "UPI", amount: upi.toFixed(2), reference: ref("UPI", ++refCounter) },
            { method: "CASH", amount: (grand - upi).toFixed(2) },
          );
        } else {
          payments.push({
            method,
            amount: grand.toFixed(2),
            reference: method === "CASH" ? undefined : ref(method === "BANK_TRANSFER" ? "NEFT" : method, ++refCounter),
          });
        }
      } else if (rng() < 0.55) {
        const m: PaymentMethod = rng() < 0.5 ? "UPI" : "CARD";
        payments.push({ method: m, amount: grand.toFixed(2), reference: ref(m, ++refCounter) });
      } else {
        const frac = 0.3 + rng() * 0.35;
        let amount = Math.round((grand * frac) / 500) * 500;
        if (amount >= grand) amount = Math.floor((grand * 0.75) / 100) * 100;
        if (amount <= 0) amount = Math.min(grand, 500);
        const m: PaymentMethod = rng() < 0.55 ? "BANK_TRANSFER" : "CHEQUE";
        payments.push({ method: m, amount: amount.toFixed(2), reference: ref(m === "BANK_TRANSFER" ? "NEFT" : "CHQ", ++refCounter) });
      }

      const seller = locationCode === "JB" ? (discount !== "0" ? users.branch : users.cashier) : users.ahmedabad;
      let created: { id: string; invoiceNo: string };
      try {
        created = await createRetailInvoice(
          {
            partyId,
            lines: billPieces.map((p, i) => ({ stockObjectId: p.id, discount: i === 0 ? discount : "0" })),
            payments,
            notes: discount !== "0" ? "Counter discount approved." : undefined,
          },
          seller,
          ctx.locationByCode[locationCode]!.id,
        );
      } catch (error) {
        console.error("Retail bill failed", {
          locationCode,
          partyKey,
          discount,
          grand,
          totals,
          payments,
          pieces: billPieces.map((p) => ({
            sku: p.variantSku,
            metal: p.metalType,
            purity: p.purity,
            net: p.netWeight,
            stone: p.stoneValue,
            making: `${p.makingType} ${p.makingValue}`,
            wastage: p.wastagePct,
            gst: p.gstRate,
            rate: latestRate(ctx, p.metalType, p.purity),
          })),
          breakdowns,
        });
        throw error;
      }

      await db.salesInvoice.update({
        where: { id: created.id },
        data: { businessDate: saleDate, issuedAt: saleDate, createdAt: saleDate },
      });
      await db.stockMovement.updateMany({
        where: { referenceType: "SALES_INVOICE", referenceId: created.id },
        data: { businessDate: saleDate, postedAt: saleDate },
      });
      await db.payment.updateMany({ where: { invoiceId: created.id }, data: { paymentDate: saleDate, createdAt: saleDate } });

      const saved = await db.salesInvoice.findUniqueOrThrow({ where: { id: created.id }, include: { lines: true } });
      invoices.push({
        id: saved.id,
        invoiceNo: saved.invoiceNo,
        date: saleDate,
        locationCode,
        partyKey,
        lines: saved.lines.map((l) => ({ id: l.id, stockObjectId: l.stockObjectId, description: l.description })),
      });

      const paid = payments.reduce((a, p) => a + Number(p.amount), 0);
      if (grand - paid > 1) {
        credits.push({ invoiceId: saved.id, invoiceNo: saved.invoiceNo, date: saleDate, locationCode, outstanding: round(grand - paid, 2) });
      }
    }
  }
  console.log(`  retail invoices: ${invoices.length} (credit bills: ${credits.length})`);
}

async function runFollowUpReceipts(ctx: SeedContext, credits: CreditRec[]) {
  let n = 0;
  let seq = 52000;
  for (const c of credits) {
    const age = (Date.now() - c.date.getTime()) / DAY;
    if (age < 8 || ctx.rng() > 0.65) continue;
    const current = await db.salesInvoice.findUniqueOrThrow({ where: { id: c.invoiceId } });
    const balance = Number(current.grandTotal) - Number(current.amountPaid) - Number(current.creditTotal);
    if (balance <= 600) continue;
    let amount = ctx.rng() < 0.4 ? Math.round((balance * 0.5) / 500) * 500 : balance;
    if (amount >= balance) amount = balance;
    if (amount < 100) continue;
    const paidAt = new Date(Math.min(c.date.getTime() + (4 + ctx.rng() * 5) * DAY, Date.now() - 45 * 60 * 1000));
    const method: PaymentMethod = ctx.rng() < 0.6 ? "BANK_TRANSFER" : "UPI";
    const payment = await recordPayment(
      {
        type: "CUSTOMER_RECEIPT",
        invoiceId: c.invoiceId,
        amount: amount.toFixed(2),
        method,
        reference: ref(method === "BANK_TRANSFER" ? "NEFT" : "UPI", ++seq),
        paymentDate: paidAt,
        notes: `Part settlement against ${c.invoiceNo}`,
      },
      ctx.users.accounts,
      ctx.locationByCode[c.locationCode]!.id,
    );
    await db.payment.update({ where: { id: payment.id }, data: { createdAt: paidAt } });
    n += 1;
  }
  console.log(`  follow-up credit receipts: ${n}`);
}

// ───────────────────────────── wholesale ─────────────────────────────

function takeWholesalePieces(ctx: SeedContext, locationCode: string, count: number) {
  const pool = ctx.pools[locationCode]!;
  const chosen: PieceInfo[] = [];
  for (let i = 0; i < count; i++) {
    if (!pool.length) throw new Error(`Wholesale pool at ${locationCode} ran out`);
    const piece = pickWeighted(pool, (p) => (p.pace === "slow" ? 3.2 : p.pace === "medium" ? 2.6 : 1.1), ctx.rng);
    pool.splice(pool.indexOf(piece), 1);
    chosen.push(piece);
  }
  return chosen;
}

async function backdateOrder(
  orderId: string,
  dates: { orderDate: Date; approvedAt?: Date; completedAt?: Date; cancelledAt?: Date },
) {
  const data: Prisma.SalesOrderUncheckedUpdateInput = {
    orderDate: dates.orderDate,
    createdAt: dates.orderDate,
    validUntil: new Date(dates.orderDate.getTime() + 7 * DAY),
  };
  if (dates.approvedAt) data.approvedAt = dates.approvedAt;
  if (dates.completedAt && !dates.cancelledAt) data.completedAt = dates.completedAt;
  await db.salesOrder.update({ where: { id: orderId }, data });

  const reserveDate = dates.approvedAt ?? dates.orderDate;
  await db.stockMovement.updateMany({
    where: { referenceType: "SALES_ORDER", referenceId: orderId, type: { in: ["TRANSFER_RESERVE", "TRANSFER_RELEASE"] } },
    data: { businessDate: reserveDate, postedAt: reserveDate },
  });
  if (dates.cancelledAt) {
    await db.stockMovement.updateMany({
      where: { referenceType: "SALES_ORDER", referenceId: orderId, type: "TRANSFER_RELEASE" },
      data: { businessDate: dates.cancelledAt, postedAt: dates.cancelledAt },
    });
  }
  const invoices = await db.salesInvoice.findMany({ where: { salesOrderId: orderId } });
  for (const inv of invoices) {
    const invDate = dates.completedAt ?? dates.orderDate;
    await db.salesInvoice.update({ where: { id: inv.id }, data: { businessDate: invDate, issuedAt: invDate, createdAt: invDate } });
    await db.stockMovement.updateMany({
      where: { referenceType: "SALES_INVOICE", referenceId: inv.id },
      data: { businessDate: invDate, postedAt: invDate },
    });
  }
}

interface WsPlan {
  dealer: string;
  location: "MUM" | "AHM" | "JB";
  days: number;
  count: number;
  outcome: "completed" | "confirmed" | "quotation" | "cancelled";
  payFrac?: number;
  payDays?: number;
  method?: PaymentMethod;
  notes: string;
}

const WS_PLANS: WsPlan[] = [
  { dealer: "shreeji", location: "MUM", days: 36, count: 2, outcome: "completed", payFrac: 1, payDays: 25, method: "BANK_TRANSFER", notes: "Bridal necklace and kada for the Mumbai showroom." },
  { dealer: "shreeji", location: "MUM", days: 28, count: 3, outcome: "completed", payFrac: 1, payDays: 19, method: "BANK_TRANSFER", notes: "Diamond line necklace and tennis bracelet." },
  { dealer: "rajputana", location: "MUM", days: 24, count: 2, outcome: "completed", payFrac: 0.6, payDays: 14, method: "CHEQUE", notes: "Earrings and chain set for the Jaipur showroom." },
  { dealer: "swarnim", location: "MUM", days: 20, count: 2, outcome: "completed", notes: "18K diamond studs and mangalsutra. Payment due in 30 days." },
  { dealer: "shreeji", location: "MUM", days: 14, count: 2, outcome: "completed", payFrac: 1, payDays: 6, method: "BANK_TRANSFER", notes: "Repeat order — polki choker and kada." },
  { dealer: "rajputana", location: "JB", days: 9, count: 1, outcome: "completed", notes: "Local wholesale: temple necklace." },
  { dealer: "swarnim", location: "AHM", days: 6, count: 2, outcome: "completed", payFrac: 0.5, payDays: 3, method: "UPI", notes: "Ahmedabad dealer order — 18K studs and solitaire ring." },
  { dealer: "shreeji", location: "MUM", days: 2, count: 3, outcome: "confirmed", notes: "Confirmed for Friday delivery. Advance awaited." },
  { dealer: "swarnim", location: "AHM", days: 1, count: 2, outcome: "confirmed", notes: "Confirmed over WhatsApp; dispatch on Monday." },
  { dealer: "rajputana", location: "JB", days: 3, count: 2, outcome: "cancelled", notes: "Dealer cancelled — stock released back to the counter." },
  { dealer: "rajputana", location: "JB", days: 1, count: 2, outcome: "quotation", notes: "Quotation shared for the upcoming wedding order." },
  { dealer: "shreeji", location: "MUM", days: 0, count: 3, outcome: "quotation", notes: "Fresh quotation at today's rate for the festive consignment." },
];

async function runWholesale(ctx: SeedContext) {
  let seq = 73000;
  const counts: Record<string, number> = { completed: 0, confirmed: 0, quotation: 0, cancelled: 0 };

  for (let idx = 0; idx < WS_PLANS.length; idx++) {
    const plan = WS_PLANS[idx]!;
    const loc = ctx.locationByCode[plan.location]!;
    const creator = plan.location === "JB" ? ctx.users.branch : ctx.users.wholesale;
    const approver = plan.location === "JB" ? ctx.users.branch : ctx.users.owner;
    const orderDate = daysAgo(plan.days, 12, 12 + idx * 3);
    const pieces = takeWholesalePieces(ctx, plan.location, plan.count);

    const created = await createWholesaleOrder(
      {
        partyId: ctx.partyIds[plan.dealer]!,
        stockObjectIds: pieces.map((p) => p.id),
        validUntil: new Date(Date.now() + 7 * DAY),
        expectedDeliveryDate: new Date(orderDate.getTime() + 4 * DAY),
        notes: plan.notes,
      },
      creator,
      loc.id,
    );
    counts[plan.outcome] = (counts[plan.outcome] ?? 0) + 1;

    if (plan.outcome === "quotation") {
      await db.salesOrder.update({
        where: { id: created.id },
        data: { orderDate, createdAt: orderDate, validUntil: new Date(orderDate.getTime() + 7 * DAY) },
      });
      await db.stockMovement.updateMany({
        where: { referenceType: "SALES_ORDER", referenceId: created.id },
        data: { businessDate: orderDate, postedAt: orderDate },
      });
      continue;
    }

    await db.salesOrder.update({ where: { id: created.id }, data: { orderDate, createdAt: orderDate } });
    await confirmWholesaleOrder(created.id, approver);
    const approvedAt = new Date(Math.min(orderDate.getTime() + 4 * 3600 * 1000, Date.now() - 45 * 60 * 1000));

    if (plan.outcome === "cancelled") {
      await cancelWholesaleOrder(created.id, approver);
      const cancelledAt = new Date(Math.min(orderDate.getTime() + 22 * 3600 * 1000, Date.now() - 15 * 60 * 1000));
      await backdateOrder(created.id, { orderDate, approvedAt, cancelledAt });
      for (const p of pieces) {
        p.locationCode = plan.location;
        ctx.pools[plan.location]!.push(p);
      }
      continue;
    }

    if (plan.outcome === "confirmed") {
      await backdateOrder(created.id, { orderDate, approvedAt });
      continue;
    }

    // Completed: dispatch creates the wholesale invoice.
    const dispatchedAt = new Date(Math.min(orderDate.getTime() + 2 * DAY + 3 * 3600 * 1000, Date.now() - 30 * 60 * 1000));
    const dispatched = await dispatchWholesaleOrder(created.id, approver);
    const invoice = await db.salesInvoice.findUniqueOrThrow({ where: { id: dispatched.invoiceId } });
    const grand = Number(invoice.grandTotal);

    if (plan.payFrac && plan.payFrac > 0) {
      const payAt = daysAgo(plan.payDays ?? 0, 13, 20 + idx);
      const amount = plan.payFrac >= 1 ? grand : Math.round((grand * plan.payFrac) / 100) * 100;
      const method: PaymentMethod = plan.method ?? "BANK_TRANSFER";
      const payment = await recordPayment(
        {
          type: "CUSTOMER_RECEIPT",
          invoiceId: invoice.id,
          amount: amount.toFixed(2),
          method,
          reference: ref(method === "BANK_TRANSFER" ? "NEFT" : method === "CHEQUE" ? "CHQ" : "UPI", ++seq),
          paymentDate: payAt,
          notes: `Receipt against ${invoice.invoiceNo}`,
        },
        ctx.users.accounts,
        loc.id,
      );
      await db.payment.update({ where: { id: payment.id }, data: { createdAt: payAt } });
    }
    await backdateOrder(created.id, { orderDate, approvedAt, completedAt: dispatchedAt });
  }
  console.log(`  wholesale orders: ${WS_PLANS.length} (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")})`);
}

// ───────────────────────────── sales returns ─────────────────────────────

async function runReturns(ctx: SeedContext, invoices: RetailRec[]) {
  const now = Date.now();
  const age = (i: RetailRec) => (now - i.date.getTime()) / DAY;
  const jbSingle = invoices.filter((i) => i.locationCode === "JB" && age(i) > 9 && i.lines.length === 1);
  const jbAny = invoices.filter((i) => i.locationCode === "JB" && age(i) > 5);
  const ahmAny = invoices.filter((i) => i.locationCode === "AHM" && age(i) > 2 && age(i) < 12);

  const picks: Array<{ invoice: RetailRec; lineIndex: number; restock: boolean; delayDays: number; reason: string }> = [];
  if (jbSingle.length) picks.push({ invoice: jbSingle[Math.floor(jbSingle.length * 0.35)]!, lineIndex: 0, restock: true, delayDays: 2, reason: "Size exchange — customer opted for a larger ring." });
  if (jbAny.length) picks.push({ invoice: jbAny[Math.floor(jbAny.length * 0.45)]!, lineIndex: 0, restock: false, delayDays: 2, reason: "Stone setting found loose on inspection — sent for repair." });
  if (ahmAny.length) picks.push({ invoice: ahmAny[Math.floor(ahmAny.length * 0.5)]!, lineIndex: 0, restock: true, delayDays: 1, reason: "Customer returned within the exchange window; piece inspected and restocked." });

  const usedInvoices = new Set<string>();
  let n = 0;
  for (const pick of picks) {
    if (usedInvoices.has(pick.invoice.id)) continue;
    const line = pick.invoice.lines[pick.lineIndex]!;
    const returnDate = new Date(Math.min(pick.invoice.date.getTime() + pick.delayDays * DAY, now - 20 * 60 * 1000));
    const actor = pick.invoice.locationCode === "JB" ? ctx.users.branch : ctx.users.ahmedabad;
    const created = await createSalesReturn(
      { invoiceId: pick.invoice.id, invoiceLineIds: [line.id], restock: pick.restock, reason: pick.reason },
      actor,
    );
    usedInvoices.add(pick.invoice.id);
    await db.salesReturn.update({ where: { id: created.id }, data: { createdAt: returnDate } });
    await db.stockMovement.updateMany({
      where: { referenceType: "SALES_RETURN", referenceId: created.id },
      data: { businessDate: returnDate, postedAt: returnDate },
    });
    if (pick.restock) {
      const piece = ctx.piecesById.get(line.stockObjectId);
      if (piece) {
        piece.locationCode = pick.invoice.locationCode;
        ctx.pools[pick.invoice.locationCode]!.push(piece);
      }
    }
    n += 1;
  }
  console.log(`  sales returns (credit notes): ${n}`);
}

// ───────────────────────────── audit timeline backfill ─────────────────────────────

async function backfillAuditDates() {
  const setDate = async (entityType: string, rows: Array<{ id: string; at: Date | null }>) => {
    for (const r of rows) {
      if (!r.at) continue;
      await db.auditLog.updateMany({
        where: { entityType, entityId: r.id },
        data: { createdAt: r.at },
      });
    }
  };

  const invoices = await db.salesInvoice.findMany({ select: { id: true, businessDate: true } });
  await setDate("SalesInvoice", invoices.map((i) => ({ id: i.id, at: i.businessDate })));

  const orders = await db.salesOrder.findMany({ select: { id: true, orderDate: true, approvedAt: true } });
  await setDate("SalesOrder", orders.map((o) => ({ id: o.id, at: o.approvedAt ?? o.orderDate })));

  const transfers = await db.stockTransfer.findMany({
    select: { id: true, requestedAt: true, approvedAt: true, dispatchedAt: true, receivedAt: true },
  });
  await setDate(
    "StockTransfer",
    transfers.map((t) => ({ id: t.id, at: t.receivedAt ?? t.dispatchedAt ?? t.approvedAt ?? t.requestedAt })),
  );

  const grns = await db.goodsReceipt.findMany({ select: { id: true, receivedDate: true } });
  await setDate("GoodsReceipt", grns.map((g) => ({ id: g.id, at: g.receivedDate })));

  const pos = await db.purchaseOrder.findMany({ select: { id: true, orderDate: true } });
  await setDate("PurchaseOrder", pos.map((p) => ({ id: p.id, at: p.orderDate })));

  const payments = await db.payment.findMany({ select: { id: true, paymentDate: true } });
  await setDate("Payment", payments.map((p) => ({ id: p.id, at: p.paymentDate })));

  const returns = await db.salesReturn.findMany({ select: { id: true, createdAt: true } });
  await setDate("SalesReturn", returns.map((r) => ({ id: r.id, at: r.createdAt })));

  const openings = await db.stockMovement.findMany({ where: { type: "OPENING" }, select: { id: true, businessDate: true } });
  await setDate("StockMovement", openings.map((m) => ({ id: m.id, at: m.businessDate })));
}

export async function runTrade(ctx: SeedContext) {
  ctx.pools["CW"] ??= [];
  const invoices: RetailRec[] = [];
  const credits: CreditRec[] = [];
  await runRetail(ctx, invoices, credits);
  await runFollowUpReceipts(ctx, credits);
  await runWholesale(ctx);
  await runReturns(ctx, invoices);
  await backfillAuditDates();
  const dates = await db.salesInvoice.aggregate({ _min: { businessDate: true }, _max: { businessDate: true } });
  console.log(
    `  invoice history: ${dates._min.businessDate?.toISOString().slice(0, 10)} → ${dates._max.businessDate?.toISOString().slice(0, 10)}`,
  );
}
