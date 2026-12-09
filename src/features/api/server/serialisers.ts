/**
 * Database rows in, contract shapes out - one function per shape, every
 * field written by hand.
 *
 * The temptation here is `{ ...row }`, and it is worth being explicit
 * about why that is forbidden rather than merely discouraged. An `orders`
 * row carries `email`, `stripe_checkout_session_id` and
 * `stripe_payment_intent_id`. A spread publishes all three today; worse,
 * it publishes whatever column somebody adds next year, in a file they
 * never opened, with no test failing. This is the same lesson the sessions
 * repository learned when a bare `select()` would have handed session
 * TOKENS to a caller that only wanted a count.
 *
 * So the rule is: a field reaches the public API because somebody typed
 * its name in this file. Adding a column is then inert by default, which
 * is the only safe direction for a boundary to fail in.
 */
import type { Money } from '@/lib/money';
import type {
  EntitlementJson,
  MoneyJson,
  OrderItemJson,
  OrderJson,
  OrderSummaryJson,
  ProductDetailJson,
  ProductSummaryJson,
  TrackJson,
} from '../index';

/**
 * A Date to an ISO 8601 string, explicitly.
 *
 * `JSON.stringify` would do this on its own, and that is precisely the
 * problem: it would do it silently and identically for a field we meant
 * to serialise and one we forgot to remove. Converting on purpose also
 * pins the format - always UTC, always with the Z - rather than leaving
 * it to whatever the host's locale does.
 */
export const isoDate = (value: Date): string => value.toISOString();

export const isoDateOrNull = (value: Date | null): string | null =>
  value === null ? null : isoDate(value);

/**
 * Money to its JSON form.
 *
 * Mapped field by field even though the shapes match today, because
 * `Money` is ours to change and `MoneyJson` is not. The day somebody adds
 * a `displayLocale` to Money, this function is why it does not appear in
 * a published response.
 */
export const moneyJson = (value: Money | null): MoneyJson | null =>
  value === null
    ? null
    : { amountCents: value.amountCents, currency: value.currency };

export const trackJson = (track: {
  slug: string;
  name: string;
}): TrackJson => ({
  slug: track.slug,
  name: track.name,
});

/*
 * Structural parameter types rather than imports of the service's own
 * return types. The serialiser needs the fields it reads and nothing
 * more, so a change to an unrelated part of ShopProduct cannot break
 * this file - and a test can call it with a literal.
 */
interface ProductSummarySource {
  slug: string;
  title: string;
  subtitle: string | null;
  level: string;
  isFree: boolean;
  membersIncluded: boolean;
  price: Money | null;
  tracks: { slug: string; name: string }[];
}

export const productSummaryJson = (
  product: ProductSummarySource,
): ProductSummaryJson => ({
  slug: product.slug,
  title: product.title,
  subtitle: product.subtitle,
  level: product.level,
  isFree: product.isFree,
  membersIncluded: product.membersIncluded,
  price: moneyJson(product.price),
  tracks: product.tracks.map(trackJson),
});

interface ProductDetailSource extends ProductSummarySource {
  descriptionMd: string | null;
  type: string;
  pageCount: number | null;
  versionLabel: string | null;
  cover: { url: string } | null;
}

/**
 * The product page's shape, minus two fields.
 *
 * `id` is dropped: the browser needs it to post a Buy form, but an HTTP
 * client addresses products by slug and has no use for the primary key.
 * Publishing an internal id invites clients to depend on it, and then it
 * is no longer internal.
 *
 * `storageKey` and `checksum` never reach here at all - the service does
 * not return them. Said out loud because it is the single most important
 * omission on this endpoint: a storage key IS the download, so publishing
 * one would hand every paid workbook to anybody who asked for the
 * product page.
 */
export const productDetailJson = (
  product: ProductDetailSource,
): ProductDetailJson => ({
  ...productSummaryJson(product),
  descriptionMd: product.descriptionMd,
  type: product.type,
  pageCount: product.pageCount,
  versionLabel: product.versionLabel,
  coverUrl: product.cover?.url ?? null,
});

interface OrderItemSource {
  productSlug: string;
  productTitle: string;
  quantity: number;
  unitAmountCents: number;
}

export const orderItemJson = (item: OrderItemSource): OrderItemJson => ({
  productSlug: item.productSlug,
  productTitle: item.productTitle,
  quantity: item.quantity,
  unitAmountCents: item.unitAmountCents,
  /*
   * Computed here rather than stored. The multiplication is trivial, but
   * doing it once on the server means twelve clients cannot each get it
   * subtly wrong - and integers multiply exactly, so there is no rounding
   * question to get wrong in the first place.
   */
  lineTotalCents: item.unitAmountCents * item.quantity,
});

interface OrderSource {
  id: string;
  status: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  createdAt: Date;
  items: OrderItemSource[];
}

/**
 * An order, with the payment plumbing left behind.
 *
 * Absent, each for its own reason: `email` and `userId` are personal data
 * the client already has if it is entitled to it; `updatedAt` is internal
 * bookkeeping; and the two Stripe ids are capabilities, not facts - a
 * checkout session id is what /checkout/success looks an order up BY, so
 * handing it out turns a read into a key.
 */
export const orderJson = (order: OrderSource): OrderJson => ({
  id: order.id,
  status: order.status,
  subtotalCents: order.subtotalCents,
  discountCents: order.discountCents,
  taxCents: order.taxCents,
  totalCents: order.totalCents,
  currency: order.currency,
  createdAt: isoDate(order.createdAt),
  items: order.items.map(orderItemJson),
});

/**
 * The list shape: the five fields somebody scanning their purchase
 * history actually reads, and no line items.
 *
 * Note what is NOT simply reused here. `orderJson` would be wrong even
 * with the items removed, because this source has no `items` to map -
 * `listForUser` does not select them. Making that a separate function
 * means the type system knows which rows carry items and which do not.
 */
export const orderSummaryJson = (order: {
  id: string;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: Date;
}): OrderSummaryJson => ({
  id: order.id,
  status: order.status,
  totalCents: order.totalCents,
  currency: order.currency,
  createdAt: isoDate(order.createdAt),
});

interface EntitlementSource {
  productSlug: string;
  productTitle: string;
  access: string;
  source: string;
  endsAt: Date | null;
  createdAt: Date;
}

/**
 * A live right to read something.
 *
 * `id`, `productId` and `orderId` are all dropped. The entitlement id is
 * internal, and `orderId` in particular is a join key that says which
 * payment justified the grant - useful to us, nobody's business over
 * HTTP. `createdAt` is renamed to `grantedAt`, because that is what the
 * date means to somebody reading their own library.
 */
export const entitlementJson = (
  entitlement: EntitlementSource,
): EntitlementJson => ({
  productSlug: entitlement.productSlug,
  productTitle: entitlement.productTitle,
  access: entitlement.access,
  source: entitlement.source,
  endsAt: isoDateOrNull(entitlement.endsAt),
  grantedAt: isoDate(entitlement.createdAt),
});
