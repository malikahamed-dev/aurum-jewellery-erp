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
    const [location, variant] = await Promise.all([
      prisma.location.findFirst({ orderBy: [{ isPrimary: "desc" }, { code: "asc" }] }),
      prisma.productVariant.findFirst({ orderBy: { sku: "asc" } }),
    ]);
    expect(location).not.toBeNull();
    expect(variant).not.toBeNull();
    if (!location || !variant) return;

    const netWeight = "5.000";
    const fineWeight = "4.580";
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let stockObjectId = "";
    let reservedQty: string | null = null;
    let availableAfter: unknown = "not checked";

    const attempt = prisma.$transaction(async (tx) => {
      // A temporary piece that only exists inside this transaction — everything rolls back at the end.
      const object = await tx.stockObject.create({
        data: {
          kind: "PIECE",
          item: {
            create: {
              itemCode: `TST-${tag}`,
              barcode: `TSTB-${tag}`,
              variantId: variant.id,
              metalType: variant.metalType,
              purity: variant.purity,
              fineness: variant.fineness,
              grossWeight: netWeight,
              netWeight,
              acquiredAt: new Date(),
            },
          },
        },
        select: { id: true },
      });
      stockObjectId = object.id;
      const locationId = location.id;

      const opening = await postMovement(tx, {
        type: "OPENING",
        businessDate: new Date(),
        referenceType: "TEST",
        notes: "ledger test — rolled back",
        lines: [
          {
            stockObjectId,
            locationId,
            bucket: "AVAILABLE",
            quantityDelta: 1,
            netWeightDelta: netWeight,
            fineWeightDelta: fineWeight,
          },
        ],
      });
      expect(opening.movementNo).toMatch(/^MV-/);

      const before = await tx.stockBalance.findUnique({
        where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "AVAILABLE" } },
      });
      expect(before?.quantity.toString()).toBe("1");
      expect(before?.netWeight.toFixed(3)).toBe(netWeight);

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
          netWeight,
          fineWeight,
        }),
      });
      expect(movement.movementNo).toMatch(/^MV-/);

      availableAfter = await tx.stockBalance.findUnique({
        where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "AVAILABLE" } },
      });
      const reserved = await tx.stockBalance.findUnique({
        where: { stockObjectId_locationId_bucket: { stockObjectId, locationId, bucket: "RESERVED" } },
      });
      reservedQty = reserved?.quantity.toString() ?? null;
      expect(reserved?.netWeight.toFixed(3)).toBe(netWeight);
      expect(reserved?.fineWeight.toFixed(3)).toBe(fineWeight);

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
              netWeightDelta: netWeight,
            },
          ],
        }),
      ).rejects.toThrow(/Insufficient available stock/);

      // Putting the same serialized piece into a second bucket without removing the first must fail.
      await expect(
        postMovement(tx, {
          type: "ADJUSTMENT",
          businessDate: new Date(),
          referenceType: "TEST",
          lines: [{ stockObjectId, locationId, bucket: "DAMAGED", quantityDelta: 1, netWeightDelta: netWeight }],
        }),
      ).rejects.toThrow(/more than one stock state/);

      throw new Rollback();
    });

    await expect(attempt).rejects.toThrow(Rollback);

    // The rolled-back transaction left no trace: bucket move was observed mid-flight, nothing persisted after.
    expect(availableAfter).toBeNull();
    expect(reservedQty).toBe("1");
    expect(await prisma.stockObject.findUnique({ where: { id: stockObjectId } })).toBeNull();
    expect(await prisma.stockBalance.count({ where: { stockObjectId } })).toBe(0);
    expect(await prisma.stockMovement.count({ where: { referenceType: "TEST" } })).toBe(0);
  });

  it("leaves no ledger drift after the rolled-back test", async () => {
    expect(await reconcileBalances(prisma)).toEqual([]);
  });
});
