"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth";
import { guard } from "@/lib/action";
import {
  cancelWholesaleOrder,
  confirmWholesaleOrder,
  createWholesaleOrder,
  dispatchWholesaleOrder,
} from "@/services/sales";

const createSchema = z.object({
  locationId: z.string().min(1),
  partyId: z.string().min(1, "Select a dealer."),
  stockObjectIds: z.array(z.string().min(1)).min(1, "Add at least one piece to the quotation.").max(60),
  validUntil: z.string().nullable().optional(),
  expectedDeliveryDate: z.string().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});

function parseDate(value: string | null | undefined, label: string) {
  if (!value) return null;
  const d = new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) throw new Error(`Enter a valid ${label}.`);
  return d;
}

export async function createWholesaleOrderAction(input: z.infer<typeof createSchema>) {
  return guard(async () => {
    const user = await authorize("wholesale.create");
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the quotation details.");
    const result = await createWholesaleOrder(
      {
        partyId: parsed.data.partyId,
        stockObjectIds: parsed.data.stockObjectIds,
        validUntil: parseDate(parsed.data.validUntil, "validity date"),
        expectedDeliveryDate: parseDate(parsed.data.expectedDeliveryDate, "delivery date"),
        notes: parsed.data.notes,
      },
      user,
      parsed.data.locationId,
    );
    revalidatePath("/wholesale");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return result;
  });
}

export async function confirmWholesaleOrderAction(orderId: string) {
  return guard(async () => {
    const user = await authorize("wholesale.approve");
    if (!z.string().min(1).safeParse(orderId).success) throw new Error("Invalid order.");
    const result = await confirmWholesaleOrder(orderId, user);
    revalidatePath(`/wholesale/${orderId}`);
    revalidatePath("/wholesale");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return result;
  });
}

export async function cancelWholesaleOrderAction(orderId: string) {
  return guard(async () => {
    const user = await authorize("wholesale.create");
    if (!z.string().min(1).safeParse(orderId).success) throw new Error("Invalid order.");
    const result = await cancelWholesaleOrder(orderId, user);
    revalidatePath(`/wholesale/${orderId}`);
    revalidatePath("/wholesale");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return result;
  });
}

export async function dispatchWholesaleOrderAction(orderId: string) {
  return guard(async () => {
    const user = await authorize("wholesale.dispatch");
    if (!z.string().min(1).safeParse(orderId).success) throw new Error("Invalid order.");
    const result = await dispatchWholesaleOrder(orderId, user);
    revalidatePath(`/wholesale/${orderId}`);
    revalidatePath("/wholesale");
    revalidatePath("/invoices");
    revalidatePath("/inventory");
    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return result;
  });
}
