"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard, type ActionResult } from "@/lib/action";
import { writeAudit } from "@/lib/audit";
import { assertLocationAccess, authorize } from "@/lib/auth";
import { internalLines, postMovement } from "@/lib/ledger";
import { prisma } from "@/lib/prisma";

const ADJUSTABLE_BUCKETS = ["AVAILABLE", "QUARANTINE", "DAMAGED", "AT_REPAIR"] as const;

const BUCKET_LABEL: Record<(typeof ADJUSTABLE_BUCKETS)[number], string> = {
  AVAILABLE: "Available",
  QUARANTINE: "Quarantine",
  DAMAGED: "Damaged",
  AT_REPAIR: "At repair",
};

const adjustSchema = z
  .object({
    itemId: z.string().trim().min(1, "Choose a piece to adjust."),
    locationId: z.string().trim().min(1, "Choose the location holding the piece."),
    fromBucket: z.enum(ADJUSTABLE_BUCKETS, { message: "Choose the bucket the piece is moving from." }),
    toBucket: z.enum(ADJUSTABLE_BUCKETS, { message: "Choose the bucket the piece is moving to." }),
    reason: z
      .string()
      .trim()
      .min(3, "Give a short reason for the adjustment.")
      .max(280, "Keep the reason under 280 characters."),
  })
  .refine((value) => value.fromBucket !== value.toBucket, {
    message: "The target bucket must be different from the current bucket.",
    path: ["toBucket"],
  });

export type AdjustPieceInput = z.input<typeof adjustSchema>;
export type AdjustPieceResult = ActionResult<{ movementNo: string }>;

/**
 * Moves a serialized piece between two physical buckets at one location by posting an
 * ADJUSTMENT movement through the stock ledger. Lifecycle status is left untouched —
 * the ledger is the single source of truth for where a piece sits.
 */
export async function adjustPieceAction(input: AdjustPieceInput): Promise<AdjustPieceResult> {
  return guard(async () => {
    const user = await authorize("inventory.adjust");
    const parsed = adjustSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Check the adjustment details and try again.");
    }
    const { itemId, locationId, fromBucket, toBucket, reason } = parsed.data;
    assertLocationAccess(user, locationId);

    const outcome = await prisma.$transaction(async (tx) => {
      const location = await tx.location.findUnique({
        where: { id: locationId },
        select: { id: true, code: true, name: true, status: true },
      });
      if (!location || location.status !== "ACTIVE") {
        throw new Error("That location is no longer active. Refresh the page and try again.");
      }

      const item = await tx.inventoryItem.findUnique({
        where: { id: itemId },
        select: {
          id: true,
          itemCode: true,
          lifecycleStatus: true,
          variant: { select: { design: { select: { name: true } } } },
          stockObject: {
            select: {
              balances: {
                where: { locationId, bucket: fromBucket },
                select: { quantity: true },
              },
            },
          },
        },
      });
      if (!item) throw new Error("That piece no longer exists. Refresh the page and try again.");

      const held = item.stockObject.balances[0];
      if (!held || new Prisma.Decimal(held.quantity.toString()).lte(0)) {
        throw new Error(
          `${item.variant.design.name} (${item.itemCode}) is no longer in ${BUCKET_LABEL[fromBucket]} at ${location.name}. Refresh and try again.`,
        );
      }
      if (item.lifecycleStatus === "SCRAPPED") {
        throw new Error("A scrapped piece cannot be moved between stock buckets.");
      }

      const movement = await postMovement(tx, {
        type: "ADJUSTMENT",
        businessDate: new Date(),
        createdById: user.id,
        referenceType: "INVENTORY_ITEM",
        referenceId: item.id,
        notes: `${BUCKET_LABEL[fromBucket]} → ${BUCKET_LABEL[toBucket]} at ${location.code}: ${reason}`,
        lines: internalLines({
          stockObjectId: item.id,
          locationId: location.id,
          fromBucket,
          toBucket,
          quantity: 1,
        }),
      });

      await writeAudit(tx, {
        actor: { id: user.id, name: user.name },
        action: "STOCK_ADJUSTED",
        entityType: "InventoryItem",
        entityId: item.id,
        locationId: location.id,
        summary: `${item.variant.design.name} (${item.itemCode}) moved ${BUCKET_LABEL[fromBucket]} → ${BUCKET_LABEL[toBucket]} at ${location.name}: ${reason}`,
        metadata: {
          itemCode: item.itemCode,
          movementNo: movement.movementNo,
          fromBucket,
          toBucket,
          locationCode: location.code,
          reason,
        },
      });

      return { movementNo: movement.movementNo };
    });

    revalidatePath("/inventory");
    revalidatePath(`/inventory/${itemId}`);
    revalidatePath("/inventory/lots");
    revalidatePath("/audit");
    revalidatePath("/dashboard");

    return outcome;
  });
}
