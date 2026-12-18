import { Prisma, type MetalType, type PaymentMethod } from "@prisma/client";
import Decimal from "decimal.js";
import { assertLocationAccess, can, type SessionUser } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { internalLines, postMovement, type Tx } from "@/lib/ledger";
import { computeInvoiceTotals, computePricing, money, round2, round3, type PricingBreakdown } from "@/lib/pricing";
import { nextDocumentNumber } from "@/lib/sequence";
import { financialYear } from "@/lib/utils";

const D = (v: Prisma.Decimal | string | number) => new Decimal(v.toString());
const dec = (v: string | number | Prisma.Decimal | undefined | null) => new Decimal(v?.toString() ?? 0);

export function invoiceBalance(invoice: { grandTotal: Prisma.Decimal; amountPaid: Prisma.Decimal; creditTotal: Prisma.Decimal }) {
  return round2(D(invoice.grandTotal).minus(D(invoice.amountPaid)).minus(D(invoice.creditTotal)));
}

function settlementStatus(grandTotal: Decimal, amountPaid: Decimal, creditTotal: Decimal) {
  if (amountPaid.plus(creditTotal).gte(grandTotal)) return "PAID" as const;
  if (amountPaid.gt(0)) return "PARTIALLY_PAID" as const;
  return "ISSUED" as const;
}

async function latestRate(tx: Tx, metalType: MetalType, purity: string) {
  const rate = await tx.metalRate.findFirst({
    where: { metalType, purity },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  if (!rate) {
    throw new Error(`No ${metalType} ${purity} rate is configured. Add it in Settings before selling.`);
  }
  return rate;
}

const itemInclude = {
  variant: { include: { design: { include: { category: true } } } },
} satisfies Prisma.InventoryItemInclude;

type PricedItem = Prisma.InventoryItemGetPayload<{ include: typeof itemInclude }>;

async function requireAvailablePiece(tx: Tx, stockObjectId: string, locationId: string): Promise<PricedItem> {
  const object = await tx.stockObject.findUnique({
    where: { id: stockObjectId },
    include: { item: { include: itemInclude } },
  });
  if (!object?.item) throw new Error("Only serialized jewellery pieces can be sold from this screen.");
  const balance = await tx.stockBalance.findFirst({
    where: { stockObjectId, locationId, bucket: "AVAILABLE", quantity: { gt: 0 } },
  });
  if (!balance) {
    throw new Error(
      `Piece ${object.item.itemCode} (${object.item.variant.design.name}) is no longer available for sale. It may be sold, reserved or moved to another location.`,
    );
  }
  return object.item;
}

interface PricedLineInput {
  item: PricedItem;
  ratePerGram: string;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  discount: string;
  interState: boolean;
}

function buildPricing(item: PricedItem, opts: Omit<PricedLineInput, "item" | "interState"> & { interState: boolean }): PricingBreakdown {
  return computePricing({
    netWeight: item.netWeight.toString(),
    ratePerGram: opts.ratePerGram,
    makingType: opts.makingType,
    makingValue: opts.makingValue,
    wastagePct: opts.wastagePct,
    stoneValue: item.stoneValue.toString(),
    otherCharges: "0",
    discount: opts.discount,
    gstRate: item.variant.design.category.gstRate.toString(),
    interState: opts.interState,
  });
}

function snapshotLine(item: PricedItem, p: PricingBreakdown, hsnCode: string, ratePerGram: string) {
  return {
    stockObjectId: item.id,
    description: `${item.variant.design.name} · ${item.itemCode}`,
    hsnCode,
    quantity: 1,
    grossWeight: item.grossWeight,
    netWeight: item.netWeight,
    stoneWeight: item.stoneWeight,
    purity: item.purity,
    fineness: item.fineness,
    metalType: item.metalType,
    metalRate: ratePerGram,
    metalValue: p.metalValue,
    makingCharge: p.makingCharge,
    wastageAmount: p.wastageAmount,
    stoneValue: p.stoneValue,
    otherCharges: p.otherCharges,
    discount: p.discount,
    taxableValue: p.taxableValue,
    cgstRate: p.cgstRate,
    cgstAmount: p.cgstAmount,
    sgstRate: p.sgstRate,
    sgstAmount: p.sgstAmount,
    igstRate: p.igstRate,
    igstAmount: p.igstAmount,
    lineTotal: p.lineTotal,
    costBasis: item.totalCost,
  };
}

function rateUsed(item: PricedItem, ratePerGram: string) {
  return { ratePerGram, hsnCode: item.variant.design.category.hsnCode };
}

async function resolveWalkIn(tx: Tx) {
  const party = await tx.party.findFirst({ where: { name: "Walk-in Customer" } });
  if (!party) throw new Error("Walk-in customer record is missing. Run `npm run db:bootstrap` to restore it.");
  return party;
}

// ───────────────────────────── Retail sale ─────────────────────────────

export interface RetailSaleInput {
  partyId?: string | null;
  customerName?: string;
  customerPhone?: string;
  lines: { stockObjectId: string; discount?: string }[];
  payments: { method: PaymentMethod; amount: string; reference?: string }[];
  notes?: string;
}

export async function createRetailInvoice(input: RetailSaleInput, user: SessionUser, locationId: string) {
  assertLocationAccess(user, locationId);
  if (!input.lines.length) throw new Error("Add at least one piece to the bill.");

  const ids = input.lines.map((l) => l.stockObjectId);
  if (new Set(ids).size !== ids.length) throw new Error("The same piece appears twice on this bill.");

  for (const l of input.lines) {
    const d = dec(l.discount);
    if (d.isNegative()) throw new Error("Discount cannot be negative.");
    if (d.gt(0) && !can(user, "sales.discount")) {
      throw new Error("You do not have permission to grant discounts. Ask a branch manager to approve this sale.");
    }
  }

  return prismaTx(async (tx) => {
    const location = await tx.location.findUniqueOrThrow({ where: { id: locationId } });
    const fy = financialYear();

    const party = input.partyId
      ? await tx.party.findUniqueOrThrow({ where: { id: input.partyId } })
      : await resolveWalkIn(tx);
    const isWalkIn = !input.partyId || party.name === "Walk-in Customer";
    const interState = Boolean(
      party.gstin && party.state && location.state && party.state.trim().toLowerCase() !== location.state.trim().toLowerCase(),
    );

    const priced: Array<{ item: PricedItem; breakdown: PricingBreakdown; meta: { ratePerGram: string; hsnCode: string } }> = [];

    for (const line of input.lines) {
      const item = await requireAvailablePiece(tx, line.stockObjectId, locationId);
      const rate = await latestRate(tx, item.metalType, item.purity);
      const breakdown = buildPricing(item, {
        ratePerGram: rate.ratePerGram.toString(),
        makingType: item.variant.makingType,
        makingValue: item.variant.makingValue.toString(),
        wastagePct: item.variant.wastagePct.toString(),
        discount: line.discount ?? "0",
        interState,
      });
      priced.push({
        item,
        breakdown,
        meta: { ratePerGram: rate.ratePerGram.toString(), hsnCode: item.variant.design.category.hsnCode },
      });
    }

    const totals = computeInvoiceTotals(priced.map((p) => p.breakdown));
    const grand = dec(totals.grandTotal);

    const cleanPayments = input.payments
      .map((p) => ({ ...p, amount: dec(p.amount) }))
      .filter((p) => p.amount.gt(0));
    for (const p of cleanPayments) {
      if (p.amount.isNegative()) throw new Error("Payment amount cannot be negative.");
    }
    const paid = cleanPayments.reduce((sum, p) => sum.plus(p.amount), dec(0));
    if (paid.gt(grand)) throw new Error("Payments exceed the invoice total.");
    if (isWalkIn && !paid.eq(grand)) {
      throw new Error("Walk-in sales must be paid in full. Select a customer to record a credit sale.");
    }
    if (!isWalkIn && paid.lt(grand) && !input.partyId) {
      throw new Error("Select a customer before leaving a balance due.");
    }

    const invoiceNo = await nextDocumentNumber(tx, `INVOICE:${location.code}:${fy}`, `INV/${location.code}/${fy}/`, 4);
    const invoice = await tx.salesInvoice.create({
      data: {
        invoiceNo,
        channel: "RETAIL",
        locationId,
        partyId: party.id,
        customerName: input.customerName?.trim() || (isWalkIn ? "Walk-in Customer" : party.name),
        customerPhone: input.customerPhone?.trim() || party.phone,
        status: settlementStatus(grand, paid, dec(0)),
        businessDate: new Date(),
        createdById: user.id,
        placeOfSupply: party.state ?? location.state,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxableValue: totals.taxableValue,
        cgstTotal: totals.cgstTotal,
        sgstTotal: totals.sgstTotal,
        igstTotal: totals.igstTotal,
        roundOff: totals.roundOff,
        grandTotal: totals.grandTotal,
        amountPaid: money(paid),
        notes: input.notes?.trim() || null,
        lines: {
          create: priced.map((p) => snapshotLine(p.item, p.breakdown, p.meta.hsnCode, p.meta.ratePerGram)),
        },
      },
      include: { lines: true },
    });

    await postMovement(tx, {
      type: "SALE",
      businessDate: invoice.businessDate,
      createdById: user.id,
      referenceType: "SALES_INVOICE",
      referenceId: invoice.id,
      notes: `Retail sale ${invoiceNo}`,
      lines: priced.map((p) => ({
        stockObjectId: p.item.id,
        locationId,
        bucket: "AVAILABLE" as const,
        quantityDelta: -1,
      })),
    });

    await tx.inventoryItem.updateMany({
      where: { id: { in: priced.map((p) => p.item.id) } },
      data: { lifecycleStatus: "SOLD" },
    });

    for (const p of cleanPayments) {
      const paymentNo = await nextDocumentNumber(tx, `RECEIPT:${fy}`, `RCPT/${fy}/`, 4);
      await tx.payment.create({
        data: {
          paymentNo,
          type: "CUSTOMER_RECEIPT",
          partyId: party.id,
          locationId,
          invoiceId: invoice.id,
          amount: money(p.amount),
          method: p.method,
          reference: p.reference?.trim() || null,
          createdById: user.id,
        },
      });
    }

    await writeAudit(tx, {
      actor: user,
      action: "SALE_CREATED",
      entityType: "SalesInvoice",
      entityId: invoice.id,
      locationId,
      summary: `Retail invoice ${invoiceNo} for ${priced.length} piece(s), ${money(grand)}`,
      metadata: { invoiceNo, grandTotal: totals.grandTotal, pieces: priced.length },
    });

    return { id: invoice.id, invoiceNo, grandTotal: totals.grandTotal, changeDue: money(paid.minus(grand)) };
  });
}

// ───────────────────────────── Wholesale ─────────────────────────────

export interface WholesaleOrderInput {
  partyId: string;
  stockObjectIds: string[];
  validUntil?: Date | null;
  expectedDeliveryDate?: Date | null;
  notes?: string;
}

async function buildWholesaleLines(
  tx: Tx,
  stockObjectIds: string[],
  locationId: string,
  dealerDiscountPct: Decimal,
  party: { gstin: string | null; state: string | null },
  location: { state: string | null },
) {
  const interState = Boolean(
    party.gstin && party.state && location.state && party.state.trim().toLowerCase() !== location.state.trim().toLowerCase(),
  );
  const lines = [];
  for (const id of stockObjectIds) {
    const item = await requireAvailablePiece(tx, id, locationId);
    const rate = await latestRate(tx, item.metalType, item.purity);
    const base = buildPricing(item, {
      ratePerGram: rate.ratePerGram.toString(),
      makingType: item.variant.makingType,
      makingValue: item.variant.makingValue.toString(),
      wastagePct: item.variant.wastagePct.toString(),
      discount: "0",
      interState,
    });
    const dealerDiscount = round2(dec(base.grossValue).mul(dealerDiscountPct).div(100));
    const breakdown = buildPricing(item, {
      ratePerGram: rate.ratePerGram.toString(),
      makingType: item.variant.makingType,
      makingValue: item.variant.makingValue.toString(),
      wastagePct: item.variant.wastagePct.toString(),
      discount: dealerDiscount.toFixed(2),
      interState,
    });
    lines.push({
      item,
      breakdown,
      meta: rateUsed(item, rate.ratePerGram.toString()),
      dealerDiscountPct: dealerDiscountPct.toString(),
    });
  }
  return lines;
}

export async function createWholesaleOrder(input: WholesaleOrderInput, user: SessionUser, locationId: string) {
  assertLocationAccess(user, locationId);
  if (!input.stockObjectIds.length) throw new Error("Add at least one piece to the quotation.");
  if (new Set(input.stockObjectIds).size !== input.stockObjectIds.length) {
    throw new Error("The same piece appears twice in this quotation.");
  }

  return prismaTx(async (tx) => {
    const party = await tx.party.findUnique({
      where: { id: input.partyId },
      include: { dealerProfile: true },
    });
    if (!party) throw new Error("Dealer not found.");
    if (!party.dealerProfile) throw new Error("Select a dealer to create a wholesale quotation. Convert the party to a dealer first.");

    const location = await tx.location.findUniqueOrThrow({ where: { id: locationId } });
    const lines = await buildWholesaleLines(
      tx,
      input.stockObjectIds,
      locationId,
      D(party.dealerProfile.discountPct),
      party,
      location,
    );
    const totals = computeInvoiceTotals(lines.map((l) => l.breakdown));
    const fy = financialYear();
    const orderNo = await nextDocumentNumber(tx, `WHOLESALE_ORDER:${fy}`, `WS/${fy}/`, 4);

    const order = await tx.salesOrder.create({
      data: {
        orderNo,
        channel: "WHOLESALE",
        partyId: party.id,
        locationId,
        status: "QUOTATION",
        validUntil: input.validUntil ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        paymentTermsDays: party.dealerProfile.creditDays,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxableValue: totals.taxableValue,
        taxAmount: totals.taxTotal,
        roundOff: totals.roundOff,
        grandTotal: totals.grandTotal,
        notes: input.notes?.trim() || null,
        createdById: user.id,
        lines: {
          create: lines.map((l) => ({
            stockObjectId: l.item.id,
            description: `${l.item.variant.design.name} · ${l.item.itemCode}`,
            hsnCode: l.meta.hsnCode,
            quantity: 1,
            grossWeight: l.item.grossWeight,
            netWeight: l.item.netWeight,
            stoneWeight: l.item.stoneWeight,
            purity: l.item.purity,
            fineness: l.item.fineness,
            metalType: l.item.metalType,
            metalRate: l.meta.ratePerGram,
            metalValue: l.breakdown.metalValue,
            makingCharge: l.breakdown.makingCharge,
            wastageAmount: l.breakdown.wastageAmount,
            stoneValue: l.breakdown.stoneValue,
            otherCharges: l.breakdown.otherCharges,
            discount: l.breakdown.discount,
            taxableValue: l.breakdown.taxableValue,
            cgstRate: l.breakdown.cgstRate,
            cgstAmount: l.breakdown.cgstAmount,
            sgstRate: l.breakdown.sgstRate,
            sgstAmount: l.breakdown.sgstAmount,
            igstRate: l.breakdown.igstRate,
            igstAmount: l.breakdown.igstAmount,
            lineTotal: l.breakdown.lineTotal,
            costBasis: l.item.totalCost,
          })),
        },
      },
    });

    await writeAudit(tx, {
      actor: user,
      action: "WHOLESALE_QUOTE_CREATED",
      entityType: "SalesOrder",
      entityId: order.id,
      locationId,
      summary: `Wholesale quotation ${orderNo} for ${party.name}, ${totals.grandTotal}`,
    });

    return { id: order.id, orderNo };
  });
}

/** Unpaid invoice balances + confirmed (unbilled) order value, for credit-limit decisions. */
export async function dealerExposure(tx: Tx, partyId: string) {
  const invoices = await tx.salesInvoice.findMany({
    where: { partyId, status: { not: "CANCELLED" } },
    select: { grandTotal: true, amountPaid: true, creditTotal: true },
  });
  const unpaid = invoices.reduce((sum, inv) => sum.plus(invoiceBalance(inv)), dec(0));
  const openOrders = await tx.salesOrder.aggregate({
    where: { partyId, status: "CONFIRMED" },
    _sum: { grandTotal: true },
  });
  return { unpaid, openOrders: dec(openOrders._sum.grandTotal ?? 0), total: unpaid.plus(dec(openOrders._sum.grandTotal ?? 0)) };
}

export async function confirmWholesaleOrder(orderId: string, user: SessionUser) {
  return prismaTx(async (tx) => {
    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { party: { include: { dealerProfile: true } }, location: true, lines: true },
    });
    assertLocationAccess(user, order.locationId);
    if (!can(user, "wholesale.approve")) throw new Error("You do not have permission to confirm wholesale orders.");
    if (order.status !== "QUOTATION") throw new Error("Only a quotation can be confirmed.");

    if (order.validUntil && order.validUntil.getTime() < Date.now()) {
      throw new Error("This quotation has expired. Create a fresh quotation so the customer gets current metal rates.");
    }

    const dealer = order.party.dealerProfile;
    if (!dealer) throw new Error("The party no longer has a dealer profile.");
    if (D(dealer.creditLimit).gt(0)) {
      const exposure = await dealerExposure(tx, order.partyId);
      const projected = exposure.total.plus(D(order.grandTotal));
      if (projected.gt(D(dealer.creditLimit))) {
        const over = money(projected.minus(D(dealer.creditLimit)));
        throw new Error(
          `Credit limit exceeded by ₹${over}. Collect an advance or revise the order. Current exposure is ₹${money(exposure.total)} against a limit of ₹${money(D(dealer.creditLimit))}.`,
        );
      }
    }

    // Re-validate availability inside the transaction and reserve every piece.
    for (const line of order.lines) {
      const item = await tx.inventoryItem.findUnique({ where: { id: line.stockObjectId } });
      if (!item) throw new Error("A quoted piece no longer exists.");
      const available = await tx.stockBalance.findFirst({
        where: { stockObjectId: line.stockObjectId, locationId: order.locationId, bucket: "AVAILABLE", quantity: { gt: 0 } },
      });
      if (!available) {
        throw new Error(`Piece ${item.itemCode} is no longer available. Remove it from the quotation and reprice.`);
      }
    }

    await postMovement(tx, {
      type: "TRANSFER_RESERVE",
      businessDate: new Date(),
      createdById: user.id,
      referenceType: "SALES_ORDER",
      referenceId: order.id,
      notes: `Reserved for wholesale order ${order.orderNo}`,
      lines: order.lines.flatMap((l) =>
        internalLines({
          stockObjectId: l.stockObjectId,
          locationId: order.locationId,
          fromBucket: "AVAILABLE",
          toBucket: "RESERVED",
          quantity: 1,
        }),
      ),
    });

    await tx.salesOrder.update({
      where: { id: order.id },
      data: { status: "CONFIRMED", approvedById: user.id, approvedAt: new Date() },
    });

    await writeAudit(tx, {
      actor: user,
      action: "WHOLESALE_ORDER_CONFIRMED",
      entityType: "SalesOrder",
      entityId: order.id,
      locationId: order.locationId,
      summary: `Order ${order.orderNo} confirmed and ${order.lines.length} piece(s) reserved`,
    });

    return { id: order.id, orderNo: order.orderNo };
  });
}

export async function cancelWholesaleOrder(orderId: string, user: SessionUser) {
  return prismaTx(async (tx) => {
    const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    assertLocationAccess(user, order.locationId);
    if (order.status === "QUOTATION") {
      await tx.salesOrder.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      return { id: order.id };
    }
    if (order.status === "CONFIRMED") {
      await postMovement(tx, {
        type: "TRANSFER_RELEASE",
        businessDate: new Date(),
        createdById: user.id,
        referenceType: "SALES_ORDER",
        referenceId: order.id,
        notes: `Order ${order.orderNo} cancelled — reservation released`,
        lines: order.lines.flatMap((l) =>
          internalLines({
            stockObjectId: l.stockObjectId,
            locationId: order.locationId,
            fromBucket: "RESERVED",
            toBucket: "AVAILABLE",
            quantity: 1,
          }),
        ),
      });
      await tx.salesOrder.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      await writeAudit(tx, {
        actor: user,
        action: "WHOLESALE_ORDER_CANCELLED",
        entityType: "SalesOrder",
        entityId: order.id,
        locationId: order.locationId,
        summary: `Confirmed order ${order.orderNo} cancelled and stock released`,
      });
      return { id: order.id };
    }
    throw new Error("A dispatched or completed order cannot be cancelled. Use a sales return instead.");
  });
}

export async function dispatchWholesaleOrder(orderId: string, user: SessionUser) {
  return prismaTx(async (tx) => {
    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: { party: true, location: true, lines: true },
    });
    assertLocationAccess(user, order.locationId);
    if (!can(user, "wholesale.dispatch")) throw new Error("You do not have permission to dispatch wholesale orders.");
    if (order.status !== "CONFIRMED") throw new Error("Confirm the order before dispatching it.");

    // Every line must still be reserved for this order.
    for (const line of order.lines) {
      const reserved = await tx.stockBalance.findFirst({
        where: { stockObjectId: line.stockObjectId, locationId: order.locationId, bucket: "RESERVED", quantity: { gte: 1 } },
      });
      if (!reserved) throw new Error("A reserved piece is missing from this location. Re-check the order before dispatching.");
    }

    const fy = financialYear();
    const invoiceNo = await nextDocumentNumber(tx, `INVOICE:${order.location.code}:${fy}`, `INV/${order.location.code}/${fy}/`, 4);
    const dueDate = new Date(Date.now() + order.paymentTermsDays * 24 * 60 * 60 * 1000);

    const invoice = await tx.salesInvoice.create({
      data: {
        invoiceNo,
        channel: "WHOLESALE",
        locationId: order.locationId,
        partyId: order.partyId,
        customerName: order.party.name,
        customerPhone: order.party.phone,
        salesOrderId: order.id,
        status: "ISSUED",
        businessDate: new Date(),
        createdById: user.id,
        placeOfSupply: order.party.state ?? order.location.state,
        subtotal: order.subtotal,
        discountTotal: order.discountTotal,
        taxableValue: order.taxableValue,
        cgstTotal: order.lines.reduce((s, l) => s.plus(D(l.cgstAmount)), dec(0)).toFixed(2),
        sgstTotal: order.lines.reduce((s, l) => s.plus(D(l.sgstAmount)), dec(0)).toFixed(2),
        igstTotal: order.lines.reduce((s, l) => s.plus(D(l.igstAmount)), dec(0)).toFixed(2),
        roundOff: order.roundOff,
        grandTotal: order.grandTotal,
        amountPaid: "0",
        notes: order.notes ? `${order.notes}\nPayment due ${dueDate.toLocaleDateString("en-IN")}` : `Payment due ${dueDate.toLocaleDateString("en-IN")}`,
        lines: {
          create: order.lines.map((l) => ({
            stockObjectId: l.stockObjectId,
            description: l.description,
            hsnCode: l.hsnCode,
            quantity: l.quantity,
            grossWeight: l.grossWeight,
            netWeight: l.netWeight,
            stoneWeight: l.stoneWeight,
            purity: l.purity,
            fineness: l.fineness,
            metalType: l.metalType,
            metalRate: l.metalRate,
            metalValue: l.metalValue,
            makingCharge: l.makingCharge,
            wastageAmount: l.wastageAmount,
            stoneValue: l.stoneValue,
            otherCharges: l.otherCharges,
            discount: l.discount,
            taxableValue: l.taxableValue,
            cgstRate: l.cgstRate,
            cgstAmount: l.cgstAmount,
            sgstRate: l.sgstRate,
            sgstAmount: l.sgstAmount,
            igstRate: l.igstRate,
            igstAmount: l.igstAmount,
            lineTotal: l.lineTotal,
            costBasis: l.costBasis,
          })),
        },
      },
    });

    await postMovement(tx, {
      type: "SALE",
      businessDate: invoice.businessDate,
      createdById: user.id,
      referenceType: "SALES_INVOICE",
      referenceId: invoice.id,
      notes: `Wholesale dispatch for order ${order.orderNo}`,
      lines: order.lines.map((l) => ({
        stockObjectId: l.stockObjectId,
        locationId: order.locationId,
        bucket: "RESERVED" as const,
        quantityDelta: -1,
      })),
    });

    await tx.inventoryItem.updateMany({
      where: { id: { in: order.lines.map((l) => l.stockObjectId) } },
      data: { lifecycleStatus: "SOLD" },
    });

    await tx.salesOrder.update({
      where: { id: order.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });

    await writeAudit(tx, {
      actor: user,
      action: "WHOLESALE_DISPATCHED",
      entityType: "SalesInvoice",
      entityId: invoice.id,
      locationId: order.locationId,
      summary: `Wholesale order ${order.orderNo} dispatched on invoice ${invoiceNo}`,
    });

    return { invoiceId: invoice.id, invoiceNo };
  });
}

// ───────────────────────────── Payments ─────────────────────────────

export interface PaymentInput {
  type: "CUSTOMER_RECEIPT" | "SUPPLIER_PAYMENT";
  invoiceId?: string;
  purchaseOrderId?: string;
  amount: string;
  method: PaymentMethod;
  reference?: string;
  paymentDate?: Date;
  notes?: string;
}

export async function recordPayment(input: PaymentInput, user: SessionUser, locationId: string) {
  assertLocationAccess(user, locationId);
  const amount = dec(input.amount);
  if (!amount.gt(0)) throw new Error("Payment amount must be greater than zero.");

  return prismaTx(async (tx) => {
    const fy = financialYear();

    if (input.type === "CUSTOMER_RECEIPT") {
      if (!input.invoiceId) throw new Error("Select an invoice to receive payment against.");
      const invoice = await tx.salesInvoice.findUniqueOrThrow({ where: { id: input.invoiceId } });
      assertLocationAccess(user, invoice.locationId);
      if (invoice.channel === "WHOLESALE" && !can(user, "wholesale.view")) {
        throw new Error("You do not have permission to record wholesale receipts.");
      }
      if (invoice.status === "CANCELLED") throw new Error("This invoice is cancelled.");
      const balance = invoiceBalance(invoice);
      if (balance.lte(0)) throw new Error("This invoice has no outstanding balance.");
      if (amount.gt(balance)) throw new Error(`Payment exceeds the outstanding balance of ₹${money(balance)}.`);
      if (!invoice.partyId) throw new Error("This invoice has no customer party attached.");

      const paymentNo = await nextDocumentNumber(tx, `RECEIPT:${fy}`, `RCPT/${fy}/`, 4);
      const newPaid = D(invoice.amountPaid).plus(amount);
      const payment = await tx.payment.create({
        data: {
          paymentNo,
          type: "CUSTOMER_RECEIPT",
          partyId: invoice.partyId,
          locationId: invoice.locationId,
          invoiceId: invoice.id,
          amount: money(amount),
          method: input.method,
          reference: input.reference?.trim() || null,
          paymentDate: input.paymentDate ?? new Date(),
          notes: input.notes?.trim() || null,
          createdById: user.id,
        },
      });
      await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: money(newPaid),
          status: settlementStatus(D(invoice.grandTotal), newPaid, D(invoice.creditTotal)),
        },
      });
      await writeAudit(tx, {
        actor: user,
        action: "PAYMENT_RECEIVED",
        entityType: "Payment",
        entityId: payment.id,
        locationId: invoice.locationId,
        summary: `Receipt ${paymentNo} of ₹${money(amount)} against ${invoice.invoiceNo}`,
      });
      return { id: payment.id, paymentNo };
    }

    if (!input.purchaseOrderId) throw new Error("Select a purchase order to pay against.");
    const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: input.purchaseOrderId } });
    assertLocationAccess(user, po.locationId);
    if (po.status === "DRAFT" || po.status === "CANCELLED") throw new Error("This purchase order is not payable.");
    const outstanding = round2(D(po.totalAmount).minus(D(po.amountPaid)));
    if (outstanding.lte(0)) throw new Error("This purchase order is fully paid.");
    if (amount.gt(outstanding)) throw new Error(`Payment exceeds the supplier balance of ₹${money(outstanding)}.`);
    const paymentNo = await nextDocumentNumber(tx, `SUPPLIER_PAYMENT:${fy}`, `PAY/${fy}/`, 4);
    const payment = await tx.payment.create({
      data: {
        paymentNo,
        type: "SUPPLIER_PAYMENT",
        partyId: po.supplierId,
        locationId: po.locationId,
        purchaseOrderId: po.id,
        amount: money(amount),
        method: input.method,
        reference: input.reference?.trim() || null,
        paymentDate: input.paymentDate ?? new Date(),
        notes: input.notes?.trim() || null,
        createdById: user.id,
      },
    });
    await tx.purchaseOrder.update({
      where: { id: po.id },
      data: { amountPaid: money(D(po.amountPaid).plus(amount)) },
    });
    await writeAudit(tx, {
      actor: user,
      action: "SUPPLIER_PAID",
      entityType: "Payment",
      entityId: payment.id,
      locationId: po.locationId,
      summary: `Payment ${paymentNo} of ₹${money(amount)} to supplier against ${po.orderNo}`,
    });
    return { id: payment.id, paymentNo };
  });
}

// ───────────────────────────── Sales returns ─────────────────────────────

export interface SalesReturnInput {
  invoiceId: string;
  invoiceLineIds: string[];
  restock: boolean;
  reason?: string;
}

export async function createSalesReturn(input: SalesReturnInput, user: SessionUser) {
  if (!input.invoiceLineIds.length) throw new Error("Select at least one piece to return.");

  return prismaTx(async (tx) => {
    const invoice = await tx.salesInvoice.findUniqueOrThrow({
      where: { id: input.invoiceId },
      include: { lines: true, returns: { include: { lines: true } } },
    });
    assertLocationAccess(user, invoice.locationId);
    if (invoice.status === "CANCELLED") throw new Error("This invoice is cancelled.");

    const alreadyReturned = new Set<string>();
    for (const ret of invoice.returns) {
      for (const l of ret.lines) alreadyReturned.add(l.invoiceLineId);
    }

    const selected = input.invoiceLineIds.map((id) => {
      const line = invoice.lines.find((l) => l.id === id);
      if (!line) throw new Error("A selected line does not belong to this invoice.");
      if (alreadyReturned.has(line.id) || line.returnedQty >= line.quantity) {
        throw new Error(`“${line.description}” has already been returned.`);
      }
      return line;
    });

    const total = selected.reduce((sum, l) => sum.plus(D(l.lineTotal)), dec(0));
    const remainingCredit = D(invoice.grandTotal).minus(D(invoice.creditTotal));
    if (total.gt(remainingCredit)) throw new Error("Return value exceeds the creditable balance on this invoice.");

    const fy = financialYear();
    const returnNo = await nextDocumentNumber(tx, `SALES_RETURN:${fy}`, `CN/${fy}/`, 4);

    const salesReturn = await tx.salesReturn.create({
      data: {
        returnNo,
        invoiceId: invoice.id,
        locationId: invoice.locationId,
        reason: input.reason?.trim() || null,
        totalAmount: money(total),
        restock: input.restock,
        createdById: user.id,
        lines: {
          create: selected.map((l) => ({
            invoiceLineId: l.id,
            stockObjectId: l.stockObjectId,
            quantity: 1,
            amount: l.lineTotal,
          })),
        },
      },
    });

    await postMovement(tx, {
      type: "SALES_RETURN",
      businessDate: new Date(),
      createdById: user.id,
      referenceType: "SALES_RETURN",
      referenceId: salesReturn.id,
      notes: `Return ${returnNo} against ${invoice.invoiceNo}${input.restock ? " — restocked after inspection" : " — held in quarantine"}`,
      lines: selected.map((l) => ({
        stockObjectId: l.stockObjectId,
        locationId: invoice.locationId,
        bucket: (input.restock ? "AVAILABLE" : "QUARANTINE") as "AVAILABLE" | "QUARANTINE",
        quantityDelta: 1,
      })),
    });

    for (const l of selected) {
      await tx.salesInvoiceLine.update({ where: { id: l.id }, data: { returnedQty: l.returnedQty + 1 } });
      await tx.inventoryItem.update({
        where: { id: l.stockObjectId },
        data: { lifecycleStatus: input.restock ? "IN_STOCK" : "RETURNED" },
      });
    }

    const newCredit = D(invoice.creditTotal).plus(total);
    await tx.salesInvoice.update({
      where: { id: invoice.id },
      data: {
        creditTotal: money(newCredit),
        status: settlementStatus(D(invoice.grandTotal), D(invoice.amountPaid), newCredit),
      },
    });

    await writeAudit(tx, {
      actor: user,
      action: "SALES_RETURN_CREATED",
      entityType: "SalesReturn",
      entityId: salesReturn.id,
      locationId: invoice.locationId,
      summary: `Credit note ${returnNo} of ₹${money(total)} against ${invoice.invoiceNo}${input.restock ? " (restocked)" : " (quarantine)"}`,
    });

    return { id: salesReturn.id, returnNo, total: money(total) };
  });
}

// Uniform transaction wrapper for every service function.
async function prismaTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, { maxWait: 10_000, timeout: 20_000 });
}

// Re-exported for pages that need consistent rounding helpers.
export { round2, round3 };
