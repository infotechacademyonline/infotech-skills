/**
 * index.ts
 * The versions feature's browser-safe surface.
 * Called by: the admin panel's forms later; the CLI uses ./server.
 *
 * Only the pure file-kind rules live here. Nothing that touches the bucket
 * or the database can be imported from a component.
 */
export {
  looksLikeContentType,
  PUBLISHABLE_EXTENSIONS,
  type PublishableExtension,
  publishableContentType,
} from './content-types';
