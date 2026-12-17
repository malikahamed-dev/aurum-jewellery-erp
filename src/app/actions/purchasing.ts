"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth";
import { guard } from "@/lib/action";
import { prisma } from "@/lib/prisma";
import { createPurchaseOrder, postGoodsReceipt } from "@/services/purchasing";
import { recordPayment } from "@/services/sales";

const weight = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,3})?$/, "Enter a weight in grams with up to 3 decimals.");
const money = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter an amount with up to 2 decimals.");

const poSchema = z.object({
  supplierId: z.string().min(1, "Select a supplier."),
  locationId: z.string().min(1, "Select the receiving location."),
  expectedDate: z.string().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().min(1, "Choose a design variant."),
        quantity: z.coerce.number().int().min(1, "Quantity must be at least 1.").max(500),
        estimatedGrossWeight: weight,
        estimatedNetWeight: weight,
        ratePerGram: money,
        makingType: z.enum(["PERCENT", "PER_GRAM", "FLAT"]),
        makingValue: money,
        wastagePct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Wastage must be a percentage."),
        stoneValuePerPiece: money,
      }),
    )
    .min(1, "Add at least one line to the purchase order.")
    .max(40),
});

function parseOptionalDate(value: string | null | undefined, label: string) {
  if (!value) return null;
  const d = new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) throw new Error(`Enter a valid ${label}.`);
  return d;
}

export type PurchaseOrderActionInput = z.input<typeof poSchema>;

export async function createPurchaseOrderAction(input: PurchaseOrderActionInput) {
  return guard(async () => {
    const user = await authorize("purchase.create");
    const parsed = poSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the purchase order details.");
    const result = await createPurchaseOrder(
      {
        supplierId: parsed.data.supplierId,
        locationId: parsed.data.locationId,
        expectedDate: parseOptionalDate(parsed.data.expectedDate, "expected date"),
        notes: parsed.data.notes,
        lines: parsed.data.lines,
      },
      user,
    );
    revalidatePath("/purchases");
    revalidatePath("/dashboard");
    return result;
  });
}

const optionalWeight = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,3})?$/, "Enter a weight in grams with up to 3 decimals.")
  .optional();

const grnSchema = z.object({
  purchaseOrderId: z.string().min(1),
  receivedDate: z.string().nullable().optional(),
  supplierInvoiceNo: z.string().trim().max(60).optional(),
  supplierInvoiceDate: z.string().nullable().optional(),
  notes: z.string().trim().max(300).optional(),
  lines: z
    .array(
      z.object({
        purchaseOrderLineId: z.string().min(1),
        grossWeight: weight,
        netWeight: weight,
        stoneWeight: weight,
        otherDeduction: optionalWeight,
        ratePerGram: optionalWeight,
        makingCost: money.optional(),
        stoneCost: money.optional(),
        otherCost: money.optional(),
        hallmarkNo: z.string().trim().max(40).optional(),
        huid: z.string().trim().max(20).optional(),
        certificateNo: z.string().trim().max(40).optional(),
      }),
    )
    .min(1, "Add at least one received piece."),
});

export type GoodsReceiptActionInput = z.input<typeof grnSchema>;

export async function postGoodsReceiptAction(input: GoodsReceiptActionInput) {
  return guard(async () => {
    const user = await authorize("purchase.receive");
    const parsed = grnSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the received weights and try again.");
    const result = await postGoodsReceipt(
      {
        purchaseOrderId: parsed.data.purchaseOrderId,
        receivedDate: parseOptionalDate(parsed.data.receivedDate, "received date") ?? undefined,
        supplierInvoiceNo: parsed.data.supplierInvoiceNo?.trim() || undefined,
        supplierInvoiceDate: parseOptionalDate(parsed.data.supplierInvoiceDate, "supplier invoice date"),
        notes: parsed.data.notes?.trim() || undefined,
        lines: parsed.data.lines.map((l) => ({
          ...l,
          ratePerGram: l.ratePerGram || undefined,
        })),
      },
      user,
    );
    revalidatePath(`/purchases/${input.purchaseOrderId}`);
    revalidatePath("/purchases");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return result;
  });
}

const supplierPaySchema = z.object({
  purchaseOrderId: z.string().min(1),
  amount: money,
  method: z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]),
  reference: z.string().trim().max(80).optional(),
  paymentDate: z.string().optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function recordSupplierPaymentAction(input: z.infer<typeof supplierPaySchema>) {
  return guard(async () => {
    const user = await authorize("finance.payment");
    const parsed = supplierPaySchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the payment details.");
    if (Number(parsed.data.amount) <= 0) throw new Error("Payment amount must be greater than zero.");
    const po = await prisma.purchaseOrder.findUnique({ where: { id: parsed.data.purchaseOrderId } });
    if (!po) throw new Error("Purchase order not found.");
    const paymentDate = parsed.data.paymentDate ? new Date(`${parsed.data.paymentDate}T12:00:00`) : undefined;
    if (paymentDate && Number.isNaN(paymentDate.getTime())) throw new Error("Enter a valid payment date.");
    const result = await recordPayment(
      {
        type: "SUPPLIER_PAYMENT",
        purchaseOrderId: po.id,
        amount: parsed.data.amount,
        method: parsed.data.method,
        reference: parsed.data.reference,
        paymentDate,
        notes: parsed.data.notes,
      },
      user,
      po.locationId,
    );
    revalidatePath(`/purchases/${po.id}`);
    revalidatePath("/purchases");
    revalidatePath("/finance");
    revalidatePath("/parties");
    revalidatePath("/dashboard");
    return result;
  });
}
