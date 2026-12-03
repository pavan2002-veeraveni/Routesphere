import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeState?: unknown;
  afterState?: unknown;
  ipAddress?: string;
  requestId?: string;
}

export async function recordAuditLog(entry: AuditEntry): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeState: entry.beforeState !== undefined ? (entry.beforeState as Prisma.InputJsonValue) : Prisma.JsonNull,
      afterState: entry.afterState !== undefined ? (entry.afterState as Prisma.InputJsonValue) : Prisma.JsonNull,
      ipAddress: entry.ipAddress,
      requestId: entry.requestId,
    },
  });
}
