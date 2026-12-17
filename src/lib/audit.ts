import type { Prisma } from "@prisma/client";

interface AuditWriter {
  auditLog: {
    create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown>;
  };
}

export interface AuditInput {
  actor?: { id: string; name: string } | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Prisma.InputJsonValue;
  locationId?: string | null;
}

/** Writes an audit entry inside the caller's transaction so state and trail commit together. */
export async function writeAudit(tx: AuditWriter, input: AuditInput) {
  await tx.auditLog.create({
    data: {
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.name ?? "System",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      metadata: input.metadata,
      locationId: input.locationId ?? null,
    },
  });
}
