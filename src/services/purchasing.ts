import { Prisma, type MakingType } from "@prisma/client";
import Decimal from "decimal.js";
import { assertLocationAccess, can, type SessionUser } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { postMovement, type Tx } from "@/lib/ledger";
import { prisma } from "@/lib/prisma";
import { round2, round3 } from "@/lib/pricing";
import { nextDocumentNumber } from "@/lib/sequence";
import { financialYear } from "@/lib/utils";

const D = (v: Prisma.Decimal | string | number) => new Decimal(v.toString());
const dec = (v: string | number | Prisma.Decimal | null | undefined) => new Decimal(v?.toString() ?? 0);
const moneyStr = (v: Decimal) => round2(v).toFixed(2);

export interface PurchaseOrderInput {
  supplierId: string;
  locationId: string;
  expectedDate?: Date | null;
  notes?: string;
  lines: {
    variantId: string;
    quantity: number;
    estimatedGrossWeight: string;
    estimatedNetWeight: string;
    ratePerGram: string;
    makingType: MakingType;
    makingValue: string;
    wastagePct: string;
    stoneValuePerPiece: string;
  }[];
}

function unitPurchaseValue(params: {
  netWeight: Decimal;
  ratePerGram: Decimal;
  makingType: MakingType;
  makingValue: Decimal;
  wastagePct: Decimal;
  stoneValue: Decimal;
}) {
  const metal = round2(params.netWeight.mul(params.ratePerGram));
  const wastage = round2(metal.mul(params.wastagePct).div(100));
  const making =
    params.makingType === "PERCENT"
      ? round2(metal.mul(params.makingValue).div(100))
      : params.makingType === "PER_GRAM"
        ? round2(params.netWeight.mul(params.makingValue))
        : round2(params.makingValue);
  const stone = round2(params.stoneValue);
  return { metal, wastage, making, stone, total: round2(metal.plus(wastage).plus(making).plus(stone)) };
}

export async function createPurchaseOrder(input: PurchaseOrderInput, user: SessionUser) {
  assertLocationAccess(user, input.locationId);
  if (!input.lines.length) throw new Error("Add at least one line to the purchase order.");

  return prisma.$transaction(async (tx) => {
    const supplier = await tx.party.findUnique({
      where: { id: input.supplierId },
      include: { supplierProfile: true },
    });
    if (!supplier) throw new Error("Supplier not found.");
    if (!supplier.supplierProfile) throw new Error("Select a supplier. Add a supplier profile to the party first.");

    const fy = financialYear();
    let subtotal = dec(0);
    let taxAmount = dec(0);
    const prepared: Array<{
      variantId: string;
      description: string;
      metalType: "GOLD" | "SILVER" | "PLATINUM";
      purity: string;
      fineness: number;
      quantity: number;
      estimatedGrossWeight: string;
      estimatedNetWeight: string;
      ratePerGram: string;
      makingType: MakingType;
      makingValue: string;
      wastagePct: string;
      stoneValuePerPiece: string;
      lineTotal: string;
    }> = [];

    for (const line of input.lines) {
      const variant = await tx.productVariant.findUnique({
        where: { id: line.variantId },
        include: { design: { include: { category: true } } },
      });
      if (!variant) throw new Error("A selected design variant no longer exists.");
      if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new Error("Quantity must be a whole number of at least 1.");

      const net = dec(line.estimatedNetWeight);
      const gross = dec(line.estimatedGrossWeight);
      if (!net.gt(0) || gross.lt(net)) throw new Error("Estimated net weight must be positive and cannot exceed gross weight.");

      const unit = unitPurchaseValue({
        netWeight: net,
        ratePerGram: dec(line.ratePerGram),
        makingType: line.makingType,
        makingValue: dec(line.makingValue),
        wastagePct: dec(line.wastagePct),
        stoneValue: dec(line.stoneValuePerPiece),
      });
      if (!unit.metal.gt(0)) throw new Error("Metal rate must be greater than zero.");

      const lineTotal = round2(unit.total.mul(line.quantity));
      const lineTax = round2(lineTotal.mul(D(variant.design.category.gstRate)).div(100));
      subtotal = subtotal.plus(lineTotal);
      taxAmount = taxAmount.plus(lineTax);

      prepared.push({
        variantId: variant.id,
        description: `${variant.design.name} · ${variant.sku}`,
        metalType: variant.metalType,
        purity: variant.purity,
        fineness: variant.fineness,
        quantity: line.quantity,
        estimatedGrossWeight: round3(gross).toFixed(3),
        estimatedNetWeight: round3(net).toFixed(3),
        ratePerGram: moneyStr(dec(line.ratePerGram)),
        makingType: line.makingType,
        makingValue: moneyStr(dec(line.makingValue)),
        wastagePct: round2(dec(line.wastagePct)).toFixed(2),
        stoneValuePerPiece: moneyStr(dec(line.stoneValuePerPiece)),
        lineTotal: moneyStr(lineTotal),
      });
    }

    const orderNo = await nextDocumentNumber(tx, `PURCHASE_ORDER:${fy}`, `PO/${fy}/`, 4);
    const totalAmount = round2(subtotal.plus(taxAmount));

    const order = await tx.purchaseOrder.create({
      data: {
        orderNo,
        supplierId: supplier.id,
        locationId: input.locationId,
        status: "ORDERED",
        expectedDate: input.expectedDate ?? null,
        notes: input.notes?.trim() || null,
        subtotal: moneyStr(subtotal),
        taxAmount: moneyStr(taxAmount),
        totalAmount: moneyStr(totalAmount),
        createdById: user.id,
        lines: { create: prepared },
      },
      include: { lines: true },
    });

    await writeAudit(tx, {
      actor: user,
      action: "PURCHASE_ORDER_CREATED",
      entityType: "PurchaseOrder",
      entityId: order.id,
      locationId: input.locationId,
      summary: `Purchase order ${orderNo} placed with ${supplier.name} for ${moneyStr(totalAmount)}`,
    });

    return { id: order.id, orderNo };
  });
}

export interface GoodsReceiptInput {
  purchaseOrderId: string;
  receivedDate?: Date;
  supplierInvoiceNo?: string;
  supplierInvoiceDate?: Date | null;
  notes?: string;
  lines: {
    purchaseOrderLineId: string;
    grossWeight: string;
    netWeight: string;
    stoneWeight: string;
    otherDeduction?: string;
    ratePerGram?: string;
    makingCost?: string;
    stoneCost?: string;
    otherCost?: string;
    hallmarkNo?: string;
    huid?: string;
    certificateNo?: string;
  }[];
}

export async function postGoodsReceipt(input: GoodsReceiptInput, user: SessionUser) {
  if (!input.lines.length) throw new Error("Add at least one received piece.");
  if (!can(user, "purchase.receive")) throw new Error("You do not have permission to post goods receipts.");

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${input.purchaseOrderId} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUniqueOrThrow({
      where: { id: input.purchaseOrderId },
      include: {
        supplier: true,
        location: true,
        lines: { include: { variant: { include: { design: { include: { category: true } } } } } },
      },
    });
    assertLocationAccess(user, po.locationId);
    if (po.status !== "ORDERED" && po.status !== "PARTIALLY_RECEIVED") {
      throw new Error(`Purchase order ${po.orderNo} cannot receive stock in its current state.`);
    }

    const receivedDate = input.receivedDate ?? new Date();
    const fy = financialYear();
    const grnNo = await nextDocumentNumber(tx, `GOODS_RECEIPT:${po.location.code}:${fy}`, `GRN/${po.location.code}/${fy}/`, 4);

    const grn = await tx.goodsReceipt.create({
      data: {
        grnNo,
        purchaseOrderId: po.id,
        locationId: po.locationId,
        status: "POSTED",
        receivedDate,
        supplierInvoiceNo: input.supplierInvoiceNo?.trim() || null,
        supplierInvoiceDate: input.supplierInvoiceDate ?? null,
        notes: input.notes?.trim() || null,
        createdById: user.id,
        postedById: user.id,
        postedAt: new Date(),
      },
    });

    const remaining = new Map<string, number>();
    for (const line of po.lines) remaining.set(line.id, line.quantity - line.receivedQty);
    const totalsByPoLine = new Map<string, number>();
    const stockObjectIds: string[] = [];
    const createdItems: Array<{ id: string; itemCode: string; barcode: string }> = [];

    for (const line of input.lines) {
      const poLine = po.lines.find((l) => l.id === line.purchaseOrderLineId);
      if (!poLine) throw new Error("A received line does not belong to this purchase order.");
      const left = remaining.get(poLine.id) ?? 0;
      if (left < 1) throw new Error(`“${poLine.description}” is already fully received.`);

      const gross = round3(dec(line.grossWeight));
      const net = round3(dec(line.netWeight));
      const stone = round3(dec(line.stoneWeight));
      const other = round3(dec(line.otherDeduction ?? 0));
      if (!net.gt(0)) throw new Error("Net metal weight must be greater than zero.");
      if (stone.isNegative() || other.isNegative()) throw new Error("Stone weight and deductions cannot be negative.");
      if (!gross.eq(net.plus(stone).plus(other))) {
        throw new Error(
          `Gross weight (${gross.toFixed(3)} g) must equal net metal + stone + other deductions (${net.plus(stone).plus(other).toFixed(3)} g). Adjust the weights before posting.`,
        );
      }
      if (gross.gt(D(poLine.estimatedGrossWeight).mul(1.25))) {
        throw new Error("Received gross weight is more than 25% above the ordered estimate. Revise the purchase order or check the weighing scale.");
      }

      const variant = poLine.variant;
      const rate = dec(line.ratePerGram ?? poLine.ratePerGram);
      const metalCost = round2(net.mul(rate));
      const wastageCost = round2(metalCost.mul(D(poLine.wastagePct)).div(100));
      const defaultMaking =
        poLine.makingType === "PERCENT"
          ? round2(metalCost.mul(D(poLine.makingValue)).div(100))
          : poLine.makingType === "PER_GRAM"
            ? round2(net.mul(D(poLine.makingValue)))
            : round2(D(poLine.makingValue));
      const makingCost = round2(dec(line.makingCost ?? defaultMaking.toFixed(2)));
      const stoneCost = round2(dec(line.stoneCost ?? poLine.stoneValuePerPiece.toString()));
      const otherCost = round2(dec(line.otherCost ?? 0));
      const costPurchase = round2(metalCost.plus(wastageCost));
      const totalCost = round2(costPurchase.plus(makingCost).plus(stoneCost).plus(otherCost));

      const huid = line.huid?.trim() || null;
      if (huid) {
        const dup = await tx.inventoryItem.findUnique({ where: { huid } });
        if (dup) throw new Error(`HUID ${huid} is already recorded against piece ${dup.itemCode}.`);
      }

      const itemCode = await nextDocumentNumber(tx, "ITEM_CODE", "ITM-", 5);
      const barcode = await nextDocumentNumber(tx, "ITEM_BARCODE", "AUR", 7);

      const object = await tx.stockObject.create({
        data: {
          kind: "PIECE",
          item: {
            create: {
              itemCode,
              barcode,
              variantId: poLine.variantId!,
              metalType: poLine.metalType,
              purity: poLine.purity,
              fineness: poLine.fineness,
              grossWeight: gross.toFixed(3),
              netWeight: net.toFixed(3),
              stoneWeight: stone.toFixed(3),
              otherDeduction: other.toFixed(3),
              stoneValue: moneyStr(stoneCost),
              hallmarkNo: line.hallmarkNo?.trim() || null,
              huid,
              certificateNo: line.certificateNo?.trim() || null,
              imageKey: variant?.design.imageKey ?? null,
              costPurchase: moneyStr(costPurchase),
              costMaking: moneyStr(makingCost),
              costStone: moneyStr(stoneCost),
              costOther: moneyStr(otherCost),
              totalCost: moneyStr(totalCost),
              acquiredAt: receivedDate,
              lifecycleStatus: "IN_STOCK",
            },
          },
        },
        include: { item: true },
      });

      await tx.goodsReceiptLine.create({
        data: {
          grnId: grn.id,
          purchaseOrderLineId: poLine.id,
          variantId: poLine.variantId,
          itemId: object.item!.id,
          description: poLine.description,
          metalType: poLine.metalType,
          purity: poLine.purity,
          fineness: poLine.fineness,
          quantity: 1,
          grossWeight: gross.toFixed(3),
          netWeight: net.toFixed(3),
          stoneWeight: stone.toFixed(3),
          otherDeduction: other.toFixed(3),
          ratePerGram: moneyStr(rate),
          makingCost: moneyStr(makingCost),
          stoneCost: moneyStr(stoneCost),
          otherCost: moneyStr(otherCost),
          lineTotal: moneyStr(totalCost),
          hallmarkNo: line.hallmarkNo?.trim() || null,
          huid,
          certificateNo: line.certificateNo?.trim() || null,
        },
      });

      remaining.set(poLine.id, left - 1);
      totalsByPoLine.set(poLine.id, (totalsByPoLine.get(poLine.id) ?? 0) + 1);
      stockObjectIds.push(object.id);
      createdItems.push({ id: object.item!.id, itemCode, barcode });
    }

    await postMovement(tx, {
      type: "PURCHASE_RECEIPT",
      businessDate: receivedDate,
      createdById: user.id,
      referenceType: "GOODS_RECEIPT",
      referenceId: grn.id,
      notes: `Goods received on ${grnNo} against ${po.orderNo}`,
      lines: stockObjectIds.map((id) => ({
        stockObjectId: id,
        locationId: po.locationId,
        bucket: "AVAILABLE" as const,
        quantityDelta: 1,
      })),
    });

    for (const [poLineId, count] of totalsByPoLine) {
      await tx.purchaseOrderLine.update({
        where: { id: poLineId },
        data: { receivedQty: { increment: count } },
      });
    }

    const updatedLines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: po.id } });
    const allReceived = updatedLines.every((l) => l.receivedQty >= l.quantity);
    const anyReceived = updatedLines.some((l) => l.receivedQty > 0);
    await tx.purchaseOrder.update({
      where: { id: po.id },
      data: { status: allReceived ? "RECEIVED" : anyReceived ? "PARTIALLY_RECEIVED" : "ORDERED" },
    });

    await writeAudit(tx, {
      actor: user,
      action: "GOODS_RECEIPT_POSTED",
      entityType: "GoodsReceipt",
      entityId: grn.id,
      locationId: po.locationId,
      summary: `GRN ${grnNo} posted — ${createdItems.length} piece(s) added to stock against ${po.orderNo}`,
      metadata: { grnNo, items: createdItems.map((i) => i.itemCode) },
    });

    return { id: grn.id, grnNo, itemsCreated: createdItems.length };
  });
}
