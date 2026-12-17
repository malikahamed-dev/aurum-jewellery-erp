"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth";
import { guard, type ActionResult } from "@/lib/action";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { PRICE_TIERS, type PartyFormValues } from "@/components/parties/party-form";

function numberField(label: string, opts: { integer?: boolean; max?: number } = {}) {
  return z.preprocess(
    (value) => {
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed === "") return 0;
        return Number(trimmed);
      }
      return value;
    },
    z
      .number({ invalid_type_error: `${label} must be a number.` })
      .finite(`${label} must be a valid number.`)
      .min(0, `${label} cannot be negative.`)
      .refine((n) => !opts.integer || Number.isInteger(n), `${label} must be a whole number.`)
      .refine((n) => opts.max === undefined || n <= opts.max, `${label} cannot exceed ${opts.max}.`),
  );
}

function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Too long — keep this under ${max} characters.`)
    .optional()
    .default("")
    .transform((v) => (v.length ? v : null));
}

const partySchema = z
  .object({
    type: z.enum(["INDIVIDUAL", "BUSINESS"], { errorMap: () => ({ message: "Choose a party type." }) }),
    name: z.string().trim().min(1, "Party name is required.").max(160, "Party name is too long."),
    phone: optionalText(30),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .optional()
      .default("")
      .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address or leave it blank.")
      .transform((v) => (v.length ? v : null)),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .max(20, "GSTIN looks too long.")
      .optional()
      .default("")
      .transform((v) => (v.length ? v : null)),
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .max(20, "PAN looks too long.")
      .optional()
      .default("")
      .transform((v) => (v.length ? v : null)),
    address: optionalText(400),
    city: optionalText(80),
    state: optionalText(80),
    pincode: optionalText(12),
    notes: optionalText(1000),
    isCustomer: z.boolean(),
    isDealer: z.boolean(),
    isSupplier: z.boolean(),
    customerCreditLimit: numberField("Customer credit limit"),
    customerCreditDays: numberField("Customer credit days", { integer: true, max: 3650 }),
    dealerFirmName: optionalText(160),
    dealerPriceTier: z.enum(PRICE_TIERS, { errorMap: () => ({ message: "Choose a valid price tier." }) }),
    dealerDiscountPct: numberField("Dealer discount", { max: 100 }),
    dealerCreditLimit: numberField("Dealer credit limit"),
    dealerCreditDays: numberField("Dealer credit days", { integer: true, max: 3650 }),
    supplierCategory: optionalText(120),
    supplierPaymentTermsDays: numberField("Supplier payment terms", { integer: true, max: 3650 }),
  })
  .refine((v) => v.isCustomer || v.isDealer || v.isSupplier, {
    message: "Select at least one role — customer, dealer or supplier.",
    path: ["isCustomer"],
  });

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the details and try again.";
}

function roleLabels(d: { isCustomer: boolean; isDealer: boolean; isSupplier: boolean }) {
  const labels: string[] = [];
  if (d.isCustomer) labels.push("Customer");
  if (d.isDealer) labels.push("Dealer");
  if (d.isSupplier) labels.push("Supplier");
  return labels.join(", ");
}

function baseData(d: z.infer<typeof partySchema>) {
  return {
    type: d.type,
    name: d.name,
    phone: d.phone,
    email: d.email,
    gstin: d.gstin,
    pan: d.pan,
    address: d.address,
    city: d.city,
    state: d.state,
    pincode: d.pincode,
    notes: d.notes,
  };
}

export async function createPartyAction(
  input: PartyFormValues,
): Promise<ActionResult<{ id: string; name: string }>> {
  return guard(async () => {
    const user = await authorize("party.manage");
    const parsed = partySchema.safeParse(input);
    if (!parsed.success) throw new Error(firstIssue(parsed.error));
    const d = parsed.data;

    const created = await prisma.$transaction(async (tx) => {
      const party = await tx.party.create({ data: baseData(d) });

      if (d.isCustomer) {
        await tx.customerProfile.create({
          data: {
            partyId: party.id,
            creditLimit: d.customerCreditLimit.toFixed(2),
            creditDays: d.customerCreditDays,
          },
        });
      }
      if (d.isDealer) {
        await tx.dealerProfile.create({
          data: {
            partyId: party.id,
            firmName: d.dealerFirmName,
            priceTier: d.dealerPriceTier,
            discountPct: d.dealerDiscountPct.toFixed(2),
            creditLimit: d.dealerCreditLimit.toFixed(2),
            creditDays: d.dealerCreditDays,
          },
        });
      }
      if (d.isSupplier) {
        await tx.supplierProfile.create({
          data: {
            partyId: party.id,
            category: d.supplierCategory,
            paymentTermsDays: d.supplierPaymentTermsDays,
          },
        });
      }

      await writeAudit(tx, {
        actor: user,
        action: "PARTY_CREATED",
        entityType: "Party",
        entityId: party.id,
        summary: `Party “${party.name}” added as ${roleLabels(d)}`,
        metadata: {
          name: party.name,
          roles: { customer: d.isCustomer, dealer: d.isDealer, supplier: d.isSupplier },
          city: d.city,
        },
      });

      return party;
    });

    revalidatePath("/parties");
    revalidatePath("/finance");
    revalidatePath("/dashboard");
    return { id: created.id, name: created.name };
  });
}

export async function updatePartyAction(
  partyId: string,
  input: PartyFormValues,
): Promise<ActionResult<{ id: string }>> {
  return guard(async () => {
    const user = await authorize("party.manage");
    if (!partyId) throw new Error("Party reference is missing.");
    const parsed = partySchema.safeParse(input);
    if (!parsed.success) throw new Error(firstIssue(parsed.error));
    const d = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.party.findUnique({
        where: { id: partyId },
        include: {
          customerProfile: true,
          dealerProfile: true,
          supplierProfile: true,
          _count: { select: { invoices: true, salesOrders: true, purchaseOrders: true } },
        },
      });
      if (!existing) throw new Error("That party no longer exists. Refresh the page and try again.");

      // Never strip a role that still has documents relying on its profile.
      if (existing.customerProfile && !d.isCustomer && existing._count.invoices > 0) {
        throw new Error(
          `The Customer role cannot be removed — ${existing._count.invoices} invoice${existing._count.invoices === 1 ? " is" : "s are"} on record for this party.`,
        );
      }
      if (existing.dealerProfile && !d.isDealer && existing._count.salesOrders > 0) {
        throw new Error(
          `The Dealer role cannot be removed — ${existing._count.salesOrders} wholesale order${existing._count.salesOrders === 1 ? " is" : "s are"} on record for this party.`,
        );
      }
      if (existing.supplierProfile && !d.isSupplier && existing._count.purchaseOrders > 0) {
        throw new Error(
          `The Supplier role cannot be removed — ${existing._count.purchaseOrders} purchase order${existing._count.purchaseOrders === 1 ? " is" : "s are"} on record for this party.`,
        );
      }

      const party = await tx.party.update({ where: { id: partyId }, data: baseData(d) });

      if (d.isCustomer) {
        const data = { creditLimit: d.customerCreditLimit.toFixed(2), creditDays: d.customerCreditDays };
        await tx.customerProfile.upsert({
          where: { partyId },
          create: { partyId, ...data },
          update: data,
        });
      } else if (existing.customerProfile) {
        await tx.customerProfile.delete({ where: { partyId } });
      }

      if (d.isDealer) {
        const data = {
          firmName: d.dealerFirmName,
          priceTier: d.dealerPriceTier,
          discountPct: d.dealerDiscountPct.toFixed(2),
          creditLimit: d.dealerCreditLimit.toFixed(2),
          creditDays: d.dealerCreditDays,
        };
        await tx.dealerProfile.upsert({
          where: { partyId },
          create: { partyId, ...data },
          update: data,
        });
      } else if (existing.dealerProfile) {
        await tx.dealerProfile.delete({ where: { partyId } });
      }

      if (d.isSupplier) {
        const data = { category: d.supplierCategory, paymentTermsDays: d.supplierPaymentTermsDays };
        await tx.supplierProfile.upsert({
          where: { partyId },
          create: { partyId, ...data },
          update: data,
        });
      } else if (existing.supplierProfile) {
        await tx.supplierProfile.delete({ where: { partyId } });
      }

      await writeAudit(tx, {
        actor: user,
        action: "PARTY_UPDATED",
        entityType: "Party",
        entityId: party.id,
        summary: `Party “${party.name}” updated · ${roleLabels(d)}`,
        metadata: {
          name: party.name,
          roles: { customer: d.isCustomer, dealer: d.isDealer, supplier: d.isSupplier },
        },
      });

      return party;
    });

    revalidatePath("/parties");
    revalidatePath(`/parties/${updated.id}`);
    revalidatePath("/finance");
    return { id: updated.id };
  });
}
