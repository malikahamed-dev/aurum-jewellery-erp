"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize, requireActiveLocation } from "@/lib/auth";
import { guard } from "@/lib/action";
import { prisma } from "@/lib/prisma";
import {
  createRetailInvoice,
  createSalesReturn,
  recordPayment,
  type RetailSaleInput,
} from "@/services/sales";

const paymentMethod = z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]);
const decimalString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter a valid amount with up to 2 decimals.");

const retailSchema = z.object({
  partyId: z.string().trim().min(1).nullable().optional(),
  customerName: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(20).optional(),
  lines: z
    .array(
      z.object({
        stockObjectId: z.string().min(1),
        discount: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,2})?$/, "Discount must be a positive amount.")
          .optional(),
      }),
    )
    .min(1, "Add at least one piece to the bill.")
    .max(30),
  payments: z
    .array(
      z.object({
        method: paymentMethod,
        amount: decimalString,
        reference: z.string().trim().max(80).optional(),
      }),
    )
    .max(6),
  notes: z.string().trim().max(500).optional(),
});

export async function createRetailInvoiceAction(input: RetailSaleInput) {
  return guard(async () => {
    const user = await authorize("pos.use");
    const parsed = retailSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Check the bill details and try again.");
    }
    const location = await requireActiveLocation(user);
    const result = await createRetailInvoice(
      {
        partyId: parsed.data.partyId ?? null,
        customerName: parsed.data.customerName,
        customerPhone: parsed.data.customerPhone,
        lines: parsed.data.lines,
        payments: parsed.data.payments,
        notes: parsed.data.notes,
      },
      user,
      location.id,
    );
    revalidatePath("/pos");
    revalidatePath("/invoices");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return result;
  });
}

const receiptSchema = z.object({
  invoiceId: z.string().min(1),
  amount: decimalString,
  method: paymentMethod,
  reference: z.string().trim().max(80).optional(),
  paymentDate: z.string().optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function recordInvoiceReceiptAction(input: z.infer<typeof receiptSchema>) {
  return guard(async () => {
    const user = await authorize("finance.payment");
    const parsed = receiptSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the payment details.");
    const invoice = await prisma.salesInvoice.findUnique({ where: { id: parsed.data.invoiceId } });
    if (!invoice) throw new Error("Invoice not found.");
    const paymentDate = parsed.data.paymentDate ? new Date(`${parsed.data.paymentDate}T12:00:00`) : undefined;
    if (paymentDate && Number.isNaN(paymentDate.getTime())) throw new Error("Enter a valid payment date.");

    const result = await recordPayment(
      {
        type: "CUSTOMER_RECEIPT",
        invoiceId: invoice.id,
        amount: parsed.data.amount,
        method: parsed.data.method,
        reference: parsed.data.reference,
        paymentDate,
        notes: parsed.data.notes,
      },
      user,
      invoice.locationId,
    );
    revalidatePath(`/invoices/${invoice.id}`);
    revalidatePath("/invoices");
    revalidatePath("/finance");
    revalidatePath("/parties");
    revalidatePath("/dashboard");
    return result;
  });
}

const returnSchema = z.object({
  invoiceId: z.string().min(1),
  invoiceLineIds: z.array(z.string().min(1)).min(1, "Select at least one piece to return."),
  restock: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export async function createSalesReturnAction(input: z.infer<typeof returnSchema>) {
  return guard(async () => {
    const user = await authorize("sales.return");
    const parsed = returnSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the return details.");
    const result = await createSalesReturn(parsed.data, user);
    revalidatePath(`/invoices/${parsed.data.invoiceId}`);
    revalidatePath("/invoices");
    revalidatePath("/inventory");
    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return result;
  });
}
