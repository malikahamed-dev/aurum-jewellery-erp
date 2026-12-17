import type { Prisma } from "@prisma/client";

/**
 * Atomic, transactional human-readable document numbering.
 * The sequence row is locked by the UPSERT itself, so concurrent postings get distinct numbers.
 * Numbers are never reused, including after cancellations.
 */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  key: string,
  prefix: string,
  width = 4,
) {
  const rows = await tx.$queryRaw<Array<{ nextNumber: number }>>`
    INSERT INTO "DocumentSequence" ("key", "prefix", "nextNumber", "updatedAt")
    VALUES (${key}, ${prefix}, 1, NOW())
    ON CONFLICT ("key") DO UPDATE
      SET "nextNumber" = "DocumentSequence"."nextNumber" + 1,
          "updatedAt" = NOW()
    RETURNING "nextNumber"
  `;
  const value = Number(rows[0]?.nextNumber ?? 1);
  return `${prefix}${String(value).padStart(width, "0")}`;
}
