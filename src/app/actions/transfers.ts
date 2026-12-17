"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth";
import { guard } from "@/lib/action";
import {
  approveAndAllocateTransfer,
  cancelTransfer,
  createTransfer,
  dispatchTransfer,
  receiveTransfer,
} from "@/services/transfers";

function revalidateTransfer(id?: string) {
  revalidatePath("/transfers");
  if (id) revalidatePath(`/transfers/${id}`);
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/pos");
}

const createSchema = z.object({
  fromLocationId: z.string().min(1, "Choose the source location."),
  toLocationId: z.string().min(1, "Choose the destination location."),
  stockObjectIds: z.array(z.string().min(1)).min(1, "Select at least one piece to transfer.").max(200),
  notes: z.string().trim().max(500).optional(),
});

export async function createTransferAction(input: z.infer<typeof createSchema>) {
  return guard(async () => {
    const user = await authorize("transfer.create");
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the transfer details.");
    const result = await createTransfer(parsed.data, user);
    revalidateTransfer(result.id);
    return result;
  });
}

export async function approveTransferAction(id: string) {
  return guard(async () => {
    const user = await authorize("transfer.approve");
    if (!z.string().min(1).safeParse(id).success) throw new Error("Invalid transfer.");
    const result = await approveAndAllocateTransfer(id, user);
    revalidateTransfer(id);
    return result;
  });
}

const dispatchSchema = z.object({
  carrier: z.string().trim().max(80).optional(),
  trackingNo: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function dispatchTransferAction(id: string, details: z.infer<typeof dispatchSchema>) {
  return guard(async () => {
    const user = await authorize("transfer.dispatch");
    if (!z.string().min(1).safeParse(id).success) throw new Error("Invalid transfer.");
    const parsed = dispatchSchema.safeParse(details);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the dispatch details.");
    const result = await dispatchTransfer(id, user, parsed.data);
    revalidateTransfer(id);
    return result;
  });
}

const receiveSchema = z.object({
  decisions: z
    .array(
      z.object({
        lineId: z.string().min(1),
        decision: z.enum(["ACCEPT", "REJECT"]),
      }),
    )
    .min(1, "Choose at least one line to receive."),
});

export async function receiveTransferAction(id: string, decisions: { lineId: string; decision: "ACCEPT" | "REJECT" }[]) {
  return guard(async () => {
    const user = await authorize("transfer.receive");
    if (!z.string().min(1).safeParse(id).success) throw new Error("Invalid transfer.");
    const parsed = receiveSchema.safeParse({ decisions });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the received lines.");
    const result = await receiveTransfer(id, user, parsed.data.decisions);
    revalidateTransfer(id);
    return result;
  });
}

export async function cancelTransferAction(id: string) {
  return guard(async () => {
    const user = await authorize("transfer.create");
    if (!z.string().min(1).safeParse(id).success) throw new Error("Invalid transfer.");
    const result = await cancelTransfer(id, user);
    revalidateTransfer(id);
    return result;
  });
}
