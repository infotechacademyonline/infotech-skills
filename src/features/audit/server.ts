import 'server-only';

/**
 * server.ts
 * The audit log, wired to the real database.
 * Called by: the publish CLI and the admin area.
 */
import { getDb } from '@/db';
import type { Db } from '@/db/client';
import { createAuditRepository } from './server/audit.repository';
import { createAuditService } from './server/audit.service';

export function audit(db?: Db) {
  return createAuditService(createAuditRepository(db ?? getDb()));
}

export type { AuditEventRow } from '@/db/schema/audit';
export { AUDIT_ACTIONS, type AuditAction } from './actions';
export type { Actor } from './server/audit.service';
