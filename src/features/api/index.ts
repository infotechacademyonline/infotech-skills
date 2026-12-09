/**
 * The shapes /api/v1 promises.
 *
 * Browser-safe on purpose: no database, no `server-only`. A future mobile
 * app, a typed fetch client, or a test can import these types without
 * dragging Drizzle and a connection string along with them - which is the
 * whole reason the feature barrels are split this way.
 *
 * These types ARE the contract. The database rows behind them may be
 * renamed, split or re-typed freely; these may not change incompatibly
 * while they are served at /v1. That sentence is what the "v1" in the URL
 * means, and it is the only reason to put a version in a path at all.
 */

/**
 * Money, as an integer and a currency - never a float, and never a
 * formatted string.
 *
 * `amountCents: 1999` and `currency: 'USD'`. Two reasons it is not 19.99:
 * floating point cannot hold a cent exactly (the bug src/lib/money.ts
 * exists to prevent), and a formatted string bakes in a locale the server
 * cannot know. A client in Lagos and one in Berlin want different
 * separators and symbol placement for the same integer, so formatting is
 * the client's job and the amount is ours.
 */
export interface MoneyJson {
  amountCents: number;
  currency: string;
}

export interface TrackJson {
  slug: string;
  name: string;
}

/** A product as the shop grid knows it. */
export interface ProductSummaryJson {
  slug: string;
  title: string;
  subtitle: string | null;
  level: string;
  isFree: boolean;
  membersIncluded: boolean;
  /** Null for a free product: no price row at all, which is not zero. */
  price: MoneyJson | null;
  tracks: TrackJson[];
}

/** A product as its own page knows it. Adds the long-form fields. */
export interface ProductDetailJson extends ProductSummaryJson {
  descriptionMd: string | null;
  type: string;
  pageCount: number | null;
  versionLabel: string | null;
  coverUrl: string | null;
}

export interface OrderItemJson {
  productSlug: string;
  productTitle: string;
  quantity: number;
  unitAmountCents: number;
  lineTotalCents: number;
}

/**
 * An order, with the payment plumbing deliberately absent.
 *
 * No `email`, no `stripeCheckoutSessionId`, no `stripePaymentIntentId`,
 * no `userId`. The row carries all four; this does not. A Stripe session
 * id is a capability - it is what /checkout/success looks an order up by -
 * and the owner's email is personal data that the client already knows if
 * it needs to. See the serialiser: the mapping is written out field by
 * field so that adding a column to `orders` can never widen this.
 */
export interface OrderJson {
  id: string;
  status: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  createdAt: string;
  items: OrderItemJson[];
}

/**
 * An order WITHOUT its line items, as the list endpoint returns it.
 *
 * A separate type rather than `OrderJson` with an empty array, because
 * the two mean different things. `items: []` would claim an order has no
 * line items; this type declines to say. The list runs one query and
 * does not join them - fetching items for twenty orders is the N+1 that
 * the account page was written to avoid - so a client that needs them
 * asks for the single order.
 */
export interface OrderSummaryJson {
  id: string;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: string;
}

/** One live right to read something. */
export interface EntitlementJson {
  productSlug: string;
  productTitle: string;
  access: string;
  source: string;
  /** Null means it does not expire. */
  endsAt: string | null;
  grantedAt: string;
}

/** Pagination, when a response is a page of a longer list. */
export interface PageMeta {
  page: number;
  perPage: number;
  total: number;
  pageCount: number;
}

/**
 * Every success looks like this, and every failure like ApiError.
 *
 * The envelope costs a level of nesting and buys two things. A list
 * response can gain `meta` without changing the shape of `data`, and a
 * client can tell success from failure by looking at the body alone -
 * useful because the layers between us and a mobile app (proxies, service
 * workers, offline caches) are not always careful with status codes.
 */
export interface ApiSuccess<T> {
  data: T;
  meta?: PageMeta;
}

export interface ApiError {
  error: {
    /** Stable, machine-readable, safe to branch on: 'ISK-API-404'. */
    code: string;
    /** For a human reading logs. Never branch on this; it may be reworded. */
    message: string;
  };
}
