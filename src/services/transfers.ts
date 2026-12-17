import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { assertLocationAccess, type SessionUser } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { internalLines, postMovement, type Tx } from "@/lib/ledger";
import { prisma } from "@/lib/prisma";
import { nextDocumentNumber } from "@/lib/sequence";
import { financialYear } from "@/lib/utils";

function hasLocationAccess(user: SessionUser, locationId: string) {
  return user.allLocations || user.locations.some((l) => l.id === locationId);
}

export interface TransferInput {
  fromLocationId: string;
  toLocationId: string;
  stockObjectIds: string[];
  notes?: string;
}

export async function createTransfer(input: TransferInput, user: SessionUser) {
  if (input.fromLocationId === input.toLocationId) throw new Error("Source and destination locations must be different.");
  if (!input.stockObjectIds.length) throw new Error("Select at least one piece to transfer.");
  if (new Set(input.stockObjectIds).size !== input.stockObjectIds.length) throw new Error("A piece is listed twice in this transfer.");
  if (!hasLocationAccess(user, input.fromLocationId) && !hasLocationAccess(user, input.toLocationId)) {
    throw new Error("You do not have access to either location in this transfer.");
  }

  return prisma.$transaction(async (tx) => {
    const [from, to] = await Promise.all([
      tx.location.findUnique({ where: { id: input.fromLocationId } }),
      tx.location.findUnique({ where: { id: input.toLocationId } }),
    ]);
    if (!from || !to) throw new Error("Source or destination location not found.");
    if (from.status !== "ACTIVE" || to.status !== "ACTIVE") throw new Error("Transfers can only be raised between active locations.");

    for (const id of input.stockObjectIds) {
      const item = await tx.inventoryItem.findUnique({
        where: { id },
        include: { variant: { include: { design: true } } },
      });
      if (!item) throw new Error("A selected piece no longer exists.");
      const available = await tx.stockBalance.findFirst({
        where: { stockObjectId: id, locationId: from.id, bucket: "AVAILABLE", quantity: { gt: 0 } },
      });
      if (!available) {
        throw new Error(`${item.variant.design.name} (${item.itemCode}) is not available at ${from.name}.`);
      }
    }

    const fy = financialYear();
    const transferNo = await nextDocumentNumber(tx, `TRANSFER:${fy}`, `TR/${fy}/`, 4);
    const transfer = await tx.stockTransfer.create({
      data: {
        transferNo,
        fromLocationId: from.id,
        toLocationId: to.id,
        status: "REQUESTED",
        requestedById: user.id,
        notes: input.notes?.trim() || null,
        lines: {
          create: input.stockObjectIds.map((id) => ({ stockObjectId: id, requestedQty: 1 })),
        },
      },
    });

    await writeAudit(tx, {
      actor: user,
      action: "TRANSFER_REQUESTED",
      entityType: "StockTransfer",
      entityId: transfer.id,
      locationId: from.id,
      summary: `Transfer ${transferNo} requested: ${from.name} → ${to.name}, ${input.stockObjectIds.length} piece(s)`,
    });

    return { id: transfer.id, transferNo };
  });
}

export async function approveAndAllocateTransfer(transferId: string, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUniqueOrThrow({
      where: { id: transferId },
      include: { fromLocation: true, lines: true },
    });
    if (!hasLocationAccess(user, transfer.fromLocationId)) {
      throw new Error("Only a user with access to the fulfilling location can approve and allocate this transfer.");
    }
    if (transfer.status !== "REQUESTED") throw new Error("This transfer is not awaiting approval.");

    for (const line of transfer.lines) {
      const balance = await tx.stockBalance.findFirst({
        where: { stockObjectId: line.stockObjectId, locationId: transfer.fromLocationId, bucket: "AVAILABLE", quantity: { gt: 0 } },
      });
      if (!balance) {
        const item = await tx.inventoryItem.findUnique({ where: { id: line.stockObjectId } });
        throw new Error(`Piece ${item?.itemCode ?? ""} is no longer available at ${transfer.fromLocation.name}. Remove it from the request and try again.`);
      }
    }

    await postMovement(tx, {
      type: "TRANSFER_RESERVE",
      businessDate: new Date(),
      createdById: user.id,
      referenceType: "STOCK_TRANSFER",
      referenceId: transfer.id,
      notes: `Allocated to transfer ${transfer.transferNo}`,
      lines: transfer.lines.flatMap((line) =>
        internalLines({
          stockObjectId: line.stockObjectId,
          locationId: transfer.fromLocationId,
          fromBucket: "AVAILABLE",
          toBucket: "RESERVED",
          quantity: 1,
          transferLineId: line.id,
        }),
      ),
    });

    await tx.stockTransfer.update({
      where: { id: transfer.id },
      data: { status: "ALLOCATED", approvedById: user.id, approvedAt: new Date() },
    });

    await writeAudit(tx, {
      actor: user,
      action: "TRANSFER_APPROVED",
      entityType: "StockTransfer",
      entityId: transfer.id,
      locationId: transfer.fromLocationId,
      summary: `Transfer ${transfer.transferNo} approved; ${transfer.lines.length} piece(s) reserved at ${transfer.fromLocation.name}`,
    });

    return { id: transfer.id };
  });
}

export async function dispatchTransfer(
  transferId: string,
  user: SessionUser,
  details: { carrier?: string; trackingNo?: string; notes?: string } = {},
) {
  return prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUniqueOrThrow({
      where: { id: transferId },
      include: { fromLocation: true, toLocation: true, lines: true },
    });
    if (!hasLocationAccess(user, transfer.fromLocationId)) {
      throw new Error("Only a user at the dispatching location can dispatch this transfer.");
    }
    if (transfer.status !== "ALLOCATED") throw new Error("Approve and allocate the transfer before dispatching it.");

    for (const line of transfer.lines) {
      const reserved = await tx.stockBalance.findFirst({
        where: { stockObjectId: line.stockObjectId, locationId: transfer.fromLocationId, bucket: "RESERVED", quantity: { gte: 1 } },
      });
      if (!reserved) throw new Error("An allocated piece is missing from the reserved stock. Re-check the transfer before dispatching.");
    }

    await postMovement(tx, {
      type: "TRANSFER_DISPATCH",
      businessDate: new Date(),
      createdById: user.id,
      referenceType: "STOCK_TRANSFER",
      referenceId: transfer.id,
      notes: `Dispatched on transfer ${transfer.transferNo}${details.carrier ? ` via ${details.carrier}` : ""}`,
      lines: transfer.lines.flatMap((line) =>
        internalLines({
          stockObjectId: line.stockObjectId,
          locationId: transfer.fromLocationId,
          fromBucket: "RESERVED",
          toBucket: "IN_TRANSIT",
          quantity: 1,
          transferLineId: line.id,
        }),
      ),
    });

    await tx.stockTransferLine.updateMany({ where: { transferId: transfer.id }, data: { dispatchedQty: 1 } });
    await tx.stockTransfer.update({
      where: { id: transfer.id },
      data: {
        status: "DISPATCHED",
        dispatchedById: user.id,
        dispatchedAt: new Date(),
        carrier: details.carrier?.trim() || null,
        trackingNo: details.trackingNo?.trim() || null,
        notes: details.notes?.trim() ? `${transfer.notes ? `${transfer.notes}\n` : ""}${details.notes.trim()}` : transfer.notes,
      },
    });

    await writeAudit(tx, {
      actor: user,
      action: "TRANSFER_DISPATCHED",
      entityType: "StockTransfer",
      entityId: transfer.id,
      locationId: transfer.fromLocationId,
      summary: `Transfer ${transfer.transferNo} dispatched from ${transfer.fromLocation.name}; ${transfer.lines.length} piece(s) now in transit`,
    });

    return { id: transfer.id };
  });
}

export interface ReceiveDecision {
  lineId: string;
  decision: "ACCEPT" | "REJECT";
}

export async function receiveTransfer(
  transferId: string,
  user: SessionUser,
  decisions: ReceiveDecision[],
) {
  if (!decisions.length) throw new Error("Choose at least one line to receive.");

  return prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUniqueOrThrow({
      where: { id: transferId },
      include: { fromLocation: true, toLocation: true, lines: true },
    });
    if (!hasLocationAccess(user, transfer.toLocationId)) {
      throw new Error("Only a user at the destination location can receive this transfer.");
    }
    if (transfer.status !== "DISPATCHED" && transfer.status !== "PARTIALLY_RECEIVED") {
      throw new Error("This transfer is not out for delivery or awaiting receipt.");
    }

    const pending = transfer.lines.filter(
      (l) => new Decimal(l.dispatchedQty.toString()).gt(0) && new Decimal(l.receivedQty.toString()).plus(l.rejectedQty.toString()).lt(l.dispatchedQty.toString()),
    );
    for (const d of decisions) {
      const line = pending.find((l) => l.id === d.lineId);
      if (!line) throw new Error("A selected line is not pending receipt on this transfer.");
    }
    if (new Set(decisions.map((d) => d.lineId)).size !== decisions.length) throw new Error("A line was submitted twice.");

    const accepted = decisions.filter((d) => d.decision === "ACCEPT");
    const rejected = decisions.filter((d) => d.decision === "REJECT");

    async function postGroup(
      group: ReceiveDecision[],
      type: "TRANSFER_RECEIVE" | "TRANSFER_REJECT",
      targetBucket: "AVAILABLE" | "QUARANTINE",
      label: string,
    ) {
      if (!group.length) return;
      const lines = group.flatMap((d) => {
        const line = pending.find((l) => l.id === d.lineId)!;
        return [
          {
            stockObjectId: line.stockObjectId,
            locationId: transfer.fromLocationId,
            bucket: "IN_TRANSIT" as const,
            quantityDelta: -1,
            transferLineId: line.id,
          },
          {
            stockObjectId: line.stockObjectId,
            locationId: transfer.toLocationId,
            bucket: targetBucket,
            quantityDelta: 1,
            transferLineId: line.id,
          },
        ];
      });
      await postMovement(tx, {
        type,
        businessDate: new Date(),
        createdById: user.id,
        referenceType: "STOCK_TRANSFER",
        referenceId: transfer.id,
        notes: `${label} on transfer ${transfer.transferNo}`,
        lines,
      });
    }

    await postGroup(accepted, "TRANSFER_RECEIVE", "AVAILABLE", "Accepted at destination");
    await postGroup(rejected, "TRANSFER_REJECT", "QUARANTINE", "Rejected at destination — held in quarantine");

    for (const d of decisions) {
      if (d.decision === "ACCEPT") {
        await tx.stockTransferLine.update({ where: { id: d.lineId }, data: { receivedQty: { increment: 1 } } });
      } else {
        await tx.stockTransferLine.update({ where: { id: d.lineId }, data: { rejectedQty: { increment: 1 } } });
      }
    }

    const refreshed = await tx.stockTransferLine.findMany({ where: { transferId: transfer.id } });
    const allDone = refreshed.every(
      (l) => new Decimal(l.dispatchedQty.toString()).gt(0) && new Decimal(l.receivedQty.toString()).plus(l.rejectedQty.toString()).gte(l.dispatchedQty.toString()),
    );

    await tx.stockTransfer.update({
      where: { id: transfer.id },
      data: {
        status: allDone ? "COMPLETED" : "PARTIALLY_RECEIVED",
        receivedById: user.id,
        receivedAt: new Date(),
      },
    });

    await writeAudit(tx, {
      actor: user,
      action: "TRANSFER_RECEIVED",
      entityType: "StockTransfer",
      entityId: transfer.id,
      locationId: transfer.toLocationId,
      summary: `Transfer ${transfer.transferNo} received at ${transfer.toLocation.name}: ${accepted.length} accepted, ${rejected.length} rejected${allDone ? " — completed" : " — partial"}`,
    });

    return { id: transfer.id, completed: allDone, accepted: accepted.length, rejected: rejected.length };
  });
}

export async function cancelTransfer(transferId: string, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUniqueOrThrow({
      where: { id: transferId },
      include: { fromLocation: true, toLocation: true, lines: true },
    });
    if (!hasLocationAccess(user, transfer.fromLocationId) && !hasLocationAccess(user, transfer.toLocationId)) {
      throw new Error("You do not have access to this transfer.");
    }
    if (transfer.status === "CANCELLED") return { id: transfer.id };

    if (transfer.status === "REQUESTED") {
      await tx.stockTransfer.update({ where: { id: transfer.id }, data: { status: "CANCELLED" } });
    } else if (transfer.status === "ALLOCATED") {
      await postMovement(tx, {
        type: "TRANSFER_RELEASE",
        businessDate: new Date(),
        createdById: user.id,
        referenceType: "STOCK_TRANSFER",
        referenceId: transfer.id,
        notes: `Transfer ${transfer.transferNo} cancelled — reservation released`,
        lines: transfer.lines.flatMap((line) =>
          internalLines({
            stockObjectId: line.stockObjectId,
            locationId: transfer.fromLocationId,
            fromBucket: "RESERVED",
            toBucket: "AVAILABLE",
            quantity: 1,
            transferLineId: line.id,
          }),
        ),
      });
      await tx.stockTransfer.update({ where: { id: transfer.id }, data: { status: "CANCELLED" } });
    } else {
      throw new Error("Dispatched stock cannot be cancelled. Receive it, or reject lines into quarantine at the destination.");
    }

    await writeAudit(tx, {
      actor: user,
      action: "TRANSFER_CANCELLED",
      entityType: "StockTransfer",
      entityId: transfer.id,
      locationId: transfer.fromLocationId,
      summary: `Transfer ${transfer.transferNo} cancelled`,
    });

    return { id: transfer.id };
  });
}

export type { Tx };
export async function transferBalanceSummary(_tx: Tx) {
  // Reserved for reporting helpers; kept here to keep transfer queries discoverable.
  return null;
}
