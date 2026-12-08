import 'server-only';

/**
 * sessions.ts
 * The one way in to session management.
 * Called by: the account page and the Server Actions.
 *
 * Mirrors catalog() and entitlements(): callers ask for `sessions()` and
 * never learn whether there is a repository, a service or a cache behind
 * it. The instance is built once and reused, because building it opens
 * nothing - the database pool is already shared.
 */

import { getDb } from '@/db';
import { createSessionsRepository } from './sessions.repository';
import { createSessionsService } from './sessions.service';

let cached: ReturnType<typeof createSessionsService> | undefined;

export function sessions() {
  cached ??= createSessionsService(createSessionsRepository(getDb()));
  return cached;
}

export type { ActiveSession } from './sessions.service';
