/**
 * Checks on path parameters, which are the only values here that arrive
 * from a stranger with no form in between.
 */
import { z } from 'zod';

const uuid = z.uuid();

/**
 * Whether a path parameter could possibly be one of our ids.
 *
 * Not paranoia, and not validation for its own sake - it fixes a real
 * fault that an end-to-end test caught. `orders.id` is a `uuid` column,
 * so a request for /api/v1/orders/not-a-uuid sends Postgres a malformed
 * literal and the driver throws. Unhandled, the route answers 500.
 *
 * That is wrong three times over. It reports a server fault for what is
 * only a wrong URL; it writes a database error to the log for every
 * scanner that walks the path; and 500 invites a client to retry
 * something that can never succeed.
 *
 * An id that could not exist is simply not found, so this lets the
 * handler answer 404 without asking the database at all - which also
 * means a junk id costs no query.
 *
 * `z.uuid()` accepts any version, which is what we want: the ids are
 * UUIDv7 today, and pinning the version here would turn a future change
 * of id scheme into a puzzling 404.
 */
export const isUuid = (value: string): boolean => uuid.safeParse(value).success;
