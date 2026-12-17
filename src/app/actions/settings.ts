"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard, type ActionResult } from "@/lib/action";
import { writeAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDateTime, formatINR } from "@/lib/utils";

const METAL_LABEL = {
  GOLD: "Gold",
  SILVER: "Silver",
  PLATINUM: "Platinum",
} as const;

const publishRateSchema = z.object({
  metalType: z.enum(["GOLD", "SILVER", "PLATINUM"], { message: "Choose gold, silver or platinum." }),
  purity: z
    .string()
    .trim()
    .min(1, "Enter a purity label such as 22K or 925.")
    .max(16, "Keep the purity label under 16 characters."),
  fineness: z.coerce
    .number({ message: "Enter the fineness as a whole number." })
    .int("Fineness must be a whole number.")
    .min(1, "Fineness must be between 1 and 1000.")
    .max(1000, "Fineness must be between 1 and 1000."),
  ratePerGram: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter a rate per gram with up to 2 decimal places.")
    .refine((value) => Number(value) > 0, "Rate per gram must be greater than zero."),
  effectiveFrom: z.string().trim().optional().nullable(),
  source: z.string().trim().max(60, "Keep the source under 60 characters.").optional().nullable(),
});

export type PublishRateInput = z.input<typeof publishRateSchema>;
export type PublishRateResult = ActionResult<{ id: string; label: string; ratePerGram: string }>;

/** Publishes a new metal rate. Rates are append-only; the latest effective rate wins. */
export async function publishRateAction(input: PublishRateInput): Promise<PublishRateResult> {
  return guard(async () => {
    const user = await authorize("rates.manage");
    const parsed = publishRateSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Check the rate details and try again.");
    }
    const { metalType, purity, fineness, ratePerGram } = parsed.data;
    const source = parsed.data.source?.trim() || "Manual";

    let effectiveFrom = new Date();
    if (parsed.data.effectiveFrom) {
      const candidate = new Date(parsed.data.effectiveFrom);
      if (Number.isNaN(candidate.getTime())) {
        throw new Error("Enter a valid effective date and time, or leave it blank to use now.");
      }
      const year = candidate.getFullYear();
      if (year < 2000 || year > 2100) {
        throw new Error("The effective date is outside the supported range.");
      }
      effectiveFrom = candidate;
    }

    const label = `${METAL_LABEL[metalType]} ${purity}`;

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.metalRate.create({
        data: {
          metalType,
          purity,
          fineness,
          ratePerGram,
          effectiveFrom,
          source,
        },
        select: { id: true, ratePerGram: true },
      });

      await writeAudit(tx, {
        actor: { id: user.id, name: user.name },
        action: "RATE_PUBLISHED",
        entityType: "MetalRate",
        entityId: row.id,
        summary: `${label} (${fineness}) rate published at ${formatINR(row.ratePerGram, { decimals: 2 })}/g, effective ${formatDateTime(effectiveFrom)}`,
        metadata: {
          metalType,
          purity,
          fineness,
          ratePerGram: row.ratePerGram.toFixed(2),
          effectiveFrom: effectiveFrom.toISOString(),
          source,
        },
      });

      return row;
    });

    revalidatePath("/settings");
    revalidatePath("/dashboard");

    return { id: created.id, label, ratePerGram: created.ratePerGram.toFixed(2) };
  });
}
