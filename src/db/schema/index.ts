/**
 * index.ts
 * The one place the rest of the app imports database tables from.
 * Called by: drizzle.config.ts, the db client, every repository.
 *
 * Blueprint section 14: no feature reaches into another feature's internals,
 * only its index. Same idea here — callers import from 'src/db/schema', so
 * splitting or renaming a file below never ripples outward.
 *
 * Drizzle Kit also reads this barrel to work out what the database should
 * look like, so a table missing from these exports is a table that silently
 * never gets created.
 */
export * from './_columns';
export * from './_enums';
export * from './audit';
export * from './auth';
export * from './bonuses';
export * from './catalog';
export * from './customer-feedback';
export * from './downloads';
export * from './entitlements';
export * from './orders';
export * from './plans';
export * from './prices';
export * from './product-assets';
export * from './settings';
export * from './subscriptions';
export * from './version-uploads';
export * from './webhook-events';
