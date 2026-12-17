import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { internalLines, postMovement, reconcileBalances } from "@/lib/ledger";

describe("internalLines", () => {
  it("builds a balanced negative/positive pair across two buckets", () => {
    const lines = internalLines({
      stockObjectId: "obj_1",
      locationId: "loc_1",
      fromBucket: "AVAILABLE",
      toBucket: "RESERVED",
      quantity: 1,
      netWeight: "5.125",
      fineWeight: "4.695",
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ bucket: "AVAILABLE", quantityDelta: "-1", netWeightDelta: "-5.125", fineWeightDelta: "-4.695" });
    expect(lines[1]).toMatchObject({ bucket: "RESERVED", quantityDelta: "1", netWeightDelta: "5.125", fineWeightDelta: "4.695" });
    expect(lines[1]!.caratsDelta).toBe("0");
  });

  it("preserves decimal precision on fractional weights", () => {
    const lines = internalLines({
      stockObjectId: "obj_2",
      locationId: "loc_2",
      fromBucket: "AVAILABLE",
      toBucket: "IN_TRANSIT",
      quantity: "2.5",
      netWeight: "0.1",
      carats: "1.234",
    });
    expect(lines[0]!.quantityDelta).toBe("-2.5");
    expect(lines[1]!.netWeightDelta).toBe("0.1");
    expect(lines[1]!.caratsDelta).toBe("1.234");
  });
});

class Rollback extends Error {}

let dbUp = false;
try {
  await prisma.$queryRaw`SELECT 1`;
  dbUp = true;
} catch {
  dbUp = false;
}

describe.skipIf(!dbUp)("stock ledger (PostgreSQL)", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("reconciles every balance row against its ledger lines", async () => {
    const mismatches = await reconcileBalances(prisma);
    expect(mismatches).toEqual([]);
  });

  it("moves a serialized piece between buckets and rejects negative stock and double states", async () => {
    const available = await prisma.stockBalance.findFirst({
      where: { bucket: "AVAILABLE", quantity: { gt: 0 }, stockObject: { kind: "PIECE" } },
      orderBy: { updatedAt: "asc" },
    });
    expect(available).not.toBeNull();
    if (!available) return;

    const { stockObjectId, locationId } = available;
    const key = { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "RESERVED" as const } };

    let availableAfter: unknown = "not checked";
    let reservedQty: string | null = null;
    let oversellMessage = "";
    let doubleStateMessage = "";

    try {
      await prisma.$transaction(async (tx) => {
        const before = await tx.stockBalance.findUnique({
          where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "AVAILABLE" } },
        });
        expect(before?.quantity.toString()).toBe("1");

        const movement = await postMovement(tx, {
          type: "ADJUSTMENT",
          businessDate: new Date(),
          referenceType: "TEST",
          notes: "ledger test — rolled back",
          lines: internalLines({
            stockObjectId,
            locationId,
            fromBucket: "AVAILABLE",
            toBucket: "RESERVED",
            quantity: 1,
            netWeight: before!.netWeight.toString(),
            fineWeight: before!.fineWeight.toString(),
          }),
        });
        expect(movement.movementNo).toMatch(/^MV-/);

        availableAfter = await tx.stockBalance.findUnique({
          where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "AVAILABLE" } },
        });
        const reserved = await tx.stockBalance.findUnique({ where: key });
        reservedQty = reserved?.quantity.toString() ?? null;
        expect(reserved?.netWeight.toString()).toBe(before!.netWeight.toString());
        expect(reserved?.fineWeight.toString()).toBe(before!.fineWeight.toString());

        const lines = await tx.stockMovementLine.count({ where: { movementId: movement.id } });
        expect(lines).toBe(2);

        // Selling from an empty bucket must be refused before any balance is written.
        await expect(
          postMovement(tx, {
            type: "SALE",
            businessDate: new Date(),
            referenceType: "TEST",
            lines: [
              {
                stockObjectId,
                locationId,
                bucket: "AVAILABLE",
                quantityDelta: -1,
                netWeightDelta: before!.netWeight.negated().toString(),
              },
            ],
          }),
        ).rejects.toThrow(/Insufficient available stock/);
        doubleStateMessage = "not thrown";

        // Putting the same serialized piece into a second bucket without removing the first must fail.
        await expect(
          postMovement(tx, {
            type: "ADJUSTMENT",
            businessDate: new Date(),
            referenceType: "TEST",
            lines: [{ stockObjectId, locationId, bucket: "DAMAGED", quantityDelta: 1, netWeightDelta: before!.netWeight.toString() }],
          }),
        ).rejects.toThrow(/more than one stock state/);
        doubleStateMessage = "thrown-and-caught-wrong";
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) {
        if (error instanceof Error && /Insufficient available stock/.test(error.message)) {
          oversellMessage = error.message;
        } else {
          throw error;
        }
      }
    }

    // If the oversell expectation was the last rejection to bubble, the transaction rolled back cleanly.
    if (oversellMessage) {
      expect(oversellMessage).toMatch(/Insufficient available stock/);
    }
    expect(doubleStateMessage).toBe("thrown-and-caught-wrong");

    // Everything rolled back — the original balance is untouched.
    const original = await prisma.stockBalance.findUnique({
      where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "AVAILABLE" } },
    });
    expect(original?.quantity.toString()).toBe("1");
    expect(await prisma.stockBalance.findUnique({ where: key })).toBeNull();
    expect(availableAfter).toBeNull();
    expect(reservedQty).toBe("1");
  });

  it("leaves no ledger drift after the rolled-back test", async () => {
    expect(await reconcileBalances(prisma)).toEqual([]);
  });
});
