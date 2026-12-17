import { Prisma, type StockBucket, type StockKind, type StockMovementType } from "@prisma/client";
import Decimal from "decimal.js";
import { nextDocumentNumber } from "./sequence";

export type Tx = Prisma.TransactionClient;

export interface LedgerLineInput {
  stockObjectId: string;
  locationId: string;
  bucket: StockBucket;
  quantityDelta?: string | number;
  netWeightDelta?: string | number;
  fineWeightDelta?: string | number;
  caratsDelta?: string | number;
  transferLineId?: string;
}

export interface PostMovementInput {
  type: StockMovementType;
  businessDate: Date;
  createdById?: string | null;
  referenceType?: string;
  referenceId?: string;
  notes?: string;
  lines: LedgerLineInput[];
}

const ZERO = new Decimal(0);

function balanceKey(stockObjectId: string, locationId: string, bucket: StockBucket) {
  return `${stockObjectId}|${locationId}|${bucket}`;
}

function lineKey(line: Pick<LedgerLineInput, "stockObjectId" | "locationId" | "bucket">) {
  return balanceKey(line.stockObjectId, line.locationId, line.bucket);
}

/**
 * The single write path into stock. Posts an immutable movement and updates the balance
 * projection in the same transaction.
 *
 * Concurrency: affected StockObject rows are locked in a deterministic order, so two
 * terminals selling or transferring the same piece serialise here. Any negative balance,
 * or a serialized piece existing in more than one bucket at once, aborts the transaction.
 */
export async function postMovement(tx: Tx, input: PostMovementInput) {
  if (!input.lines.length) throw new Error("A stock movement needs at least one line.");

  const movementNo = await nextDocumentNumber(tx, "STOCK_MOVEMENT", "MV-", 6);
  const movement = await tx.stockMovement.create({
    data: {
      movementNo,
      type: input.type,
      businessDate: input.businessDate,
      createdById: input.createdById ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      notes: input.notes ?? null,
    },
    select: { id: true, movementNo: true },
  });

  const objectIds = [...new Set(input.lines.map((l) => l.stockObjectId))].sort();
  const objects = await tx.stockObject.findMany({
    where: { id: { in: objectIds } },
    select: { id: true, kind: true },
  });
  if (objects.length !== objectIds.length) {
    throw new Error("One or more stock objects no longer exist.");
  }
  const kindByObject = new Map<string, StockKind>(objects.map((o) => [o.id, o.kind]));

  for (const id of objectIds) {
    await tx.$queryRaw`SELECT "id" FROM "StockObject" WHERE "id" = ${id} FOR UPDATE`;
  }

  const existing = await tx.stockBalance.findMany({
    where: { stockObjectId: { in: objectIds } },
  });

  type BalanceState = {
    stockObjectId: string;
    locationId: string;
    bucket: StockBucket;
    quantity: Decimal;
    netWeight: Decimal;
    fineWeight: Decimal;
    carats: Decimal;
  };

  const state = new Map<string, BalanceState>();
  for (const row of existing) {
    state.set(balanceKey(row.stockObjectId, row.locationId, row.bucket), {
      stockObjectId: row.stockObjectId,
      locationId: row.locationId,
      bucket: row.bucket,
      quantity: new Decimal(row.quantity.toString()),
      netWeight: new Decimal(row.netWeight.toString()),
      fineWeight: new Decimal(row.fineWeight.toString()),
      carats: new Decimal(row.carats.toString()),
    });
  }

  for (const line of input.lines) {
    const key = lineKey(line);
    const current = state.get(key) ?? {
      stockObjectId: line.stockObjectId,
      locationId: line.locationId,
      bucket: line.bucket,
      quantity: new Decimal(0),
      netWeight: new Decimal(0),
      fineWeight: new Decimal(0),
      carats: new Decimal(0),
    };
    current.quantity = current.quantity.plus(line.quantityDelta ?? 0);
    current.netWeight = current.netWeight.plus(line.netWeightDelta ?? 0);
    current.fineWeight = current.fineWeight.plus(line.fineWeightDelta ?? 0);
    current.carats = current.carats.plus(line.caratsDelta ?? 0);
    state.set(key, current);
  }

  // Validate every affected bucket and the serialized-piece invariant.
  const touchedKeys = new Set(input.lines.map(lineKey));
  const pieceTotals = new Map<string, Decimal>();

  for (const stateRow of state.values()) {
    const isTouched = touchedKeys.has(balanceKey(stateRow.stockObjectId, stateRow.locationId, stateRow.bucket));
    if (isTouched) {
      if (
        stateRow.quantity.lt(0) ||
        stateRow.netWeight.lt(0) ||
        stateRow.fineWeight.lt(0) ||
        stateRow.carats.lt(0)
      ) {
        const label = stateRow.bucket === "AVAILABLE" ? "available" : stateRow.bucket.toLowerCase();
        throw new Error(
          `Insufficient ${label} stock. The balance would become negative, so the operation was stopped.`,
        );
      }
    }
    if (kindByObject.get(stateRow.stockObjectId) === "PIECE") {
      const prev = pieceTotals.get(stateRow.stockObjectId) ?? ZERO;
      pieceTotals.set(stateRow.stockObjectId, prev.plus(stateRow.quantity));
    }
  }

  for (const [objectId, total] of pieceTotals) {
    if (kindByObject.get(objectId) === "PIECE" && (total.gt(1) || total.lt(0) || !total.isInteger())) {
      throw new Error("A serialized piece cannot exist in more than one stock state at once.");
    }
  }

  for (const key of touchedKeys) {
    const row = state.get(key)!;
    const allZero =
      row.quantity.isZero() && row.netWeight.isZero() && row.fineWeight.isZero() && row.carats.isZero();

    if (allZero) {
      await tx.stockBalance.deleteMany({
        where: {
          stockObjectId: row.stockObjectId,
          locationId: row.locationId,
          bucket: row.bucket,
        },
      });
    } else {
      await tx.stockBalance.upsert({
        where: {
          stockObjectId_locationId_bucket: {
            stockObjectId: row.stockObjectId,
            locationId: row.locationId,
            bucket: row.bucket,
          },
        },
        create: {
          stockObjectId: row.stockObjectId,
          locationId: row.locationId,
          bucket: row.bucket,
          quantity: row.quantity.toString(),
          netWeight: row.netWeight.toString(),
          fineWeight: row.fineWeight.toString(),
          carats: row.carats.toString(),
        },
        update: {
          quantity: row.quantity.toString(),
          netWeight: row.netWeight.toString(),
          fineWeight: row.fineWeight.toString(),
          carats: row.carats.toString(),
        },
      });
    }
  }

  await tx.stockMovementLine.createMany({
    data: input.lines.map((line) => ({
      movementId: movement.id,
      stockObjectId: line.stockObjectId,
      locationId: line.locationId,
      bucket: line.bucket,
      quantityDelta: new Prisma.Decimal(line.quantityDelta ?? 0),
      netWeightDelta: new Prisma.Decimal(line.netWeightDelta ?? 0),
      fineWeightDelta: new Prisma.Decimal(line.fineWeightDelta ?? 0),
      caratsDelta: new Prisma.Decimal(line.caratsDelta ?? 0),
      transferLineId: line.transferLineId ?? null,
    })),
  });

  return movement;
}

/** Transfers stock between two buckets at one location (e.g. AVAILABLE → RESERVED). */
export function internalLines(params: {
  stockObjectId: string;
  locationId: string;
  fromBucket: StockBucket;
  toBucket: StockBucket;
  quantity?: string | number;
  netWeight?: string | number;
  fineWeight?: string | number;
  carats?: string | number;
  transferLineId?: string;
}): LedgerLineInput[] {
  const {
    stockObjectId,
    locationId,
    fromBucket,
    toBucket,
    quantity = 0,
    netWeight = 0,
    fineWeight = 0,
    carats = 0,
    transferLineId,
  } = params;
  const neg = (v: string | number) => new Decimal(v).negated().toString();
  return [
    {
      stockObjectId,
      locationId,
      bucket: fromBucket,
      quantityDelta: neg(quantity),
      netWeightDelta: neg(netWeight),
      fineWeightDelta: neg(fineWeight),
      caratsDelta: neg(carats),
      transferLineId,
    },
    {
      stockObjectId,
      locationId,
      bucket: toBucket,
      quantityDelta: new Decimal(quantity).toString(),
      netWeightDelta: new Decimal(netWeight).toString(),
      fineWeightDelta: new Decimal(fineWeight).toString(),
      caratsDelta: new Decimal(carats).toString(),
      transferLineId,
    },
  ];
}

/** Returns a piece's current positive balance row, or null when it is not in stock. */
export async function getPieceBalance(tx: Tx, stockObjectId: string) {
  return tx.stockBalance.findFirst({
    where: { stockObjectId, quantity: { gt: 0 } },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Compares every balance row against the sum of its ledger lines.
 * Returns any object/location/bucket where they disagree.
 */
export async function reconcileBalances(tx: Tx, locationId?: string) {
  const balances = await tx.stockBalance.findMany({
    where: locationId ? { locationId } : undefined,
  });
  const grouped = await tx.stockMovementLine.groupBy({
    by: ["stockObjectId", "locationId", "bucket"],
    where: locationId ? { locationId } : undefined,
    _sum: {
      quantityDelta: true,
      netWeightDelta: true,
      fineWeightDelta: true,
      caratsDelta: true,
    },
  });
  const ledger = new Map(
    grouped.map((g) => [
      balanceKey(g.stockObjectId, g.locationId, g.bucket),
      {
        quantity: new Decimal((g._sum.quantityDelta ?? 0).toString()),
        netWeight: new Decimal((g._sum.netWeightDelta ?? 0).toString()),
        fineWeight: new Decimal((g._sum.fineWeightDelta ?? 0).toString()),
        carats: new Decimal((g._sum.caratsDelta ?? 0).toString()),
      },
    ]),
  );

  const mismatches: Array<{ stockObjectId: string; locationId: string; bucket: string; field: string; balance: string; ledger: string }> = [];

  for (const row of balances) {
    const key = balanceKey(row.stockObjectId, row.locationId, row.bucket);
    const l = ledger.get(key) ?? { quantity: ZERO, netWeight: ZERO, fineWeight: ZERO, carats: ZERO };
    const fields: Array<["quantity" | "netWeight" | "fineWeight" | "carats"]> = [
      ["quantity"],
      ["netWeight"],
      ["fineWeight"],
      ["carats"],
    ];
    for (const [field] of fields) {
      if (!new Decimal(row[field].toString()).eq(l[field])) {
        mismatches.push({
          stockObjectId: row.stockObjectId,
          locationId: row.locationId,
          bucket: row.bucket,
          field,
          balance: row[field].toString(),
          ledger: l[field].toFixed(3),
        });
      }
    }
    ledger.delete(key);
  }

  for (const [key, l] of ledger) {
    if (l.quantity.isZero() && l.netWeight.isZero() && l.fineWeight.isZero() && l.carats.isZero()) continue;
    const [stockObjectId, locationId, bucket] = key.split("|");
    mismatches.push({
      stockObjectId: stockObjectId!,
      locationId: locationId!,
      bucket: bucket!,
      field: "ledger-without-balance",
      balance: "0",
      ledger: l.quantity.isZero() && l.netWeight.isZero() ? l.carats.toFixed(3) : l.quantity.isZero() ? l.netWeight.toFixed(3) : l.quantity.toFixed(3),
    });
  }

  return mismatches;
}
