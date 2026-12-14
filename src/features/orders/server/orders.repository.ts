/**
 * orders.repository.ts
 * Every SQL statement that touches the orders and order_items tables.
 * Called by: orders.service.ts, and nothing else.
 *
 * Same split as the catalog and entitlements features: this file knows about
 * Drizzle and columns, the service knows about rules, the application only
 * ever sees the service.
 *
 * The one idea to take away from this file is compare-and-set. Every status
 * change below names the status it expects to find and refuses the write if
 * the row has moved on. That is what makes the Stripe webhook safe without a
 * lock, and it is explained in full above `transitionStatus`.
 */
import 'server-only';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { orderItems, orders, products } from '@/db/schema';
import type { OrderStatus } from '../status';

/** One line being bought, already priced by the caller from our own tables. */
export interface NewOrderItem {
  productId: string;
  priceId: string;
  unitAmountCents: number;
  quantity: number;
}

export interface NewOrder {
  /** Null only for a guest checkout, which this phase does not yet build. */
  userId: string | null;
  email: string;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  items: readonly NewOrderItem[];
}

export interface OrderItemRow {
  id: string;
  productId: string;
  productSlug: string;
  productTitle: string;
  priceId: string;
  unitAmountCents: number;
  quantity: number;
}

export interface OrderRow {
  id: string;
  userId: string | null;
  email: string;
  status: OrderStatus;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: OrderItemRow[];
}

export function createOrdersRepository(db: Db) {
  /*
   * The columns an order is read with, listed once. Written out rather than
   * `select()` so that adding a column to the table never silently widens
   * what every caller receives - the lesson the sessions repository learned
   * the hard way, where `select()` would have handed session TOKENS to a
   * page that only wanted to list devices.
   */
  const orderColumns = {
    id: orders.id,
    userId: orders.userId,
    email: orders.email,
    status: orders.status,
    subtotalCents: orders.subtotalCents,
    discountCents: orders.discountCents,
    taxCents: orders.taxCents,
    totalCents: orders.totalCents,
    currency: orders.currency,
    stripeCheckoutSessionId: orders.stripeCheckoutSessionId,
    stripePaymentIntentId: orders.stripePaymentIntentId,
    createdAt: orders.createdAt,
    updatedAt: orders.updatedAt,
  };

  /**
   * The lines of one order, with each product named for display.
   *
   * Takes the executor rather than closing over `db`, and that is a bug
   * fixed rather than a flourish. Called from inside `create`'s transaction
   * with the pool handle, it would run on a DIFFERENT connection, outside
   * the transaction - so it could not see the rows the transaction had just
   * inserted and had not yet committed. It would have returned an empty
   * list, every time, and on a pool of one connection it can deadlock
   * instead. Passing `tx` in keeps the read on the same connection.
   */
  async function itemsFor(
    executor: Pick<Db, 'select'>,
    orderId: string,
  ): Promise<OrderItemRow[]> {
    return executor
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        productSlug: products.slug,
        productTitle: products.title,
        priceId: orderItems.priceId,
        unitAmountCents: orderItems.unitAmountCents,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(eq(orderItems.orderId, orderId))
      .orderBy(products.title);
  }

  return {
    /**
     * Insert an order and its lines, as one indivisible write.
     *
     * The transaction is not optional. An order row with no items is a
     * charge for nothing: the customer pays, the webhook grants access to
     * the empty set, and the support ticket says "I bought it and my library
     * is empty". Without a transaction that is exactly what a crash between
     * the two inserts produces.
     *
     * Note what is NOT computed here. The four money fields arrive already
     * calculated, because the database's `orders_total_adds_up` check will
     * refuse them if they disagree - so arithmetic belongs in the service,
     * where it can be unit-tested, and the database remains the thing that
     * guarantees nobody skipped it.
     */
    async create(input: NewOrder): Promise<OrderRow> {
      /*
       * An order with no lines is a charge for nothing. Refused here as well
       * as in the service, because `insert().values([])` is also invalid SQL
       * and the error Postgres gives for it explains nothing.
       */
      if (input.items.length === 0) {
        throw new Error('an order must have at least one item');
      }

      return db.transaction(async (tx) => {
        const [order] = await tx
          .insert(orders)
          .values({
            userId: input.userId,
            email: input.email,
            currency: input.currency,
            subtotalCents: input.subtotalCents,
            discountCents: input.discountCents,
            taxCents: input.taxCents,
            totalCents: input.totalCents,
          })
          .returning(orderColumns);

        /* .returning() cannot come back empty after a successful insert. */
        if (!order) throw new Error('insert returned no order row');

        const inserted = await tx
          .insert(orderItems)
          .values(
            input.items.map((item) => ({
              orderId: order.id,
              productId: item.productId,
              priceId: item.priceId,
              unitAmountCents: item.unitAmountCents,
              quantity: item.quantity,
            })),
          )
          .returning({ id: orderItems.id });

        /*
         * Throw rather than return a short list. Inside a transaction a
         * throw rolls the whole thing back, so a partial order never
         * reaches the table - whereas returning what we happened to get
         * would hand the caller a charge for fewer workbooks than the
         * customer is buying.
         */
        if (inserted.length !== input.items.length) {
          throw new Error(
            `expected ${input.items.length} order items, inserted ${inserted.length}`,
          );
        }

        /*
         * Product names need a join, which RETURNING cannot do, so this is
         * a second statement - on `tx`, so it reads inside the transaction.
         */
        return {
          ...order,
          status: order.status as OrderStatus,
          items: await itemsFor(tx, order.id),
        };
      });
    },

    /**
     * Record Stripe's Checkout Session id against a still-pending order.
     *
     * `isNull(stripeCheckoutSessionId)` in the WHERE clause, not an `if`
     * above it. Two simultaneous attempts to start checkout for one order
     * would both read null and both write - the second overwriting a live
     * session id with another, orphaning the first payment page. Putting the
     * condition in the statement makes the database pick a winner.
     *
     * Returns false when nothing was updated: the order is gone, is no
     * longer pending, or already has a session.
     */
    async attachCheckoutSession(
      orderId: string,
      sessionId: string,
    ): Promise<boolean> {
      const updated = await db
        .update(orders)
        .set({ stripeCheckoutSessionId: sessionId })
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.status, 'pending'),
            isNull(orders.stripeCheckoutSessionId),
          ),
        )
        .returning({ id: orders.id });

      return updated.length === 1;
    },

    /**
     * Move an order from one named status to another, atomically.
     *
     * THE important function in this file. `eq(orders.status, from)` sits in
     * the WHERE clause, so the read and the write are a single statement and
     * the database settles who wins. This is compare-and-set, the same idea
     * as an atomic increment.
     *
     * Why it matters, concretely. Stripe guarantees at-least-once delivery,
     * so two copies of `checkout.session.completed` can arrive milliseconds
     * apart and be handled by two containers at once. With a read, then a
     * check in TypeScript, then a write:
     *
     *   container A   reads status = pending
     *   container B   reads status = pending
     *   container A   decides it may proceed, writes paid, grants access
     *   container B   decides it may proceed, writes paid, grants access
     *
     * Both pass their own check, because both read before either wrote. The
     * second grant then collides with the entitlements unique index and
     * becomes a 500, which Stripe retries, which looks like a flaky webhook
     * and is actually a lost update.
     *
     * With the status in the WHERE clause, B's UPDATE matches zero rows and
     * returns false. B stops. No exception, no retry, no duplicate.
     *
     * The caller is still responsible for asking `canTransition` first; this
     * function enforces WHO WINS, not WHICH MOVES ARE LEGAL. Keeping those
     * apart is what lets the legality rules be unit-tested without a
     * database, and it means an illegal move is a bug the service rejects
     * rather than a silent no-op here.
     */
    async transitionStatus(
      orderId: string,
      from: OrderStatus,
      to: OrderStatus,
      fields: { stripePaymentIntentId?: string } = {},
    ): Promise<boolean> {
      const updated = await db
        .update(orders)
        .set({ status: to, ...fields })
        .where(and(eq(orders.id, orderId), eq(orders.status, from)))
        .returning({ id: orders.id });

      return updated.length === 1;
    },

    /** One order with its lines, or null. No ownership check - the service does that. */
    async findById(orderId: string): Promise<OrderRow | null> {
      const [order] = await db
        .select(orderColumns)
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);

      if (!order) return null;
      return {
        ...order,
        status: order.status as OrderStatus,
        items: await itemsFor(db, order.id),
      };
    },

    /**
     * The order a Stripe Checkout Session belongs to.
     *
     * The webhook's way home: Stripe hands us a session id, and the unique
     * index on that column means this returns at most one row.
     */
    async findByCheckoutSessionId(sessionId: string): Promise<OrderRow | null> {
      const [order] = await db
        .select(orderColumns)
        .from(orders)
        .where(eq(orders.stripeCheckoutSessionId, sessionId))
        .limit(1);

      if (!order) return null;
      return {
        ...order,
        status: order.status as OrderStatus,
        items: await itemsFor(db, order.id),
      };
    },

    /**
     * The order a Stripe PaymentIntent belongs to.
     *
     * The refund path's way home, and it needs a different column from the
     * fulfilment path's. A `charge.refunded` event carries a Charge, and a
     * Charge knows its `payment_intent` but not the Checkout Session that
     * started it - so looking a refund up by session id is not merely
     * inconvenient, it is impossible.
     *
     * `orders_stripe_payment_intent_id_key` makes this at most one row, the
     * same guarantee the session lookup has. Without that index this would
     * be a `limit(1)` over an arbitrary order and refunds would revoke
     * whichever row Postgres happened to return first.
     */
    async findByPaymentIntentId(
      paymentIntentId: string,
    ): Promise<OrderRow | null> {
      const [order] = await db
        .select(orderColumns)
        .from(orders)
        .where(eq(orders.stripePaymentIntentId, paymentIntentId))
        .limit(1);

      if (!order) return null;
      return {
        ...order,
        status: order.status as OrderStatus,
        items: await itemsFor(db, order.id),
      };
    },

    /**
     * One order, but only if it belongs to this user.
     *
     * The userId is INSIDE the WHERE clause rather than compared after the
     * fetch. Same rule the sessions repository follows: a check performed
     * after the data is in hand is a check somebody can forget to perform,
     * and the shape of the bug is "customer reads a stranger's receipt by
     * changing a URL".
     */
    async findOwnedById(
      orderId: string,
      userId: string,
    ): Promise<OrderRow | null> {
      const [order] = await db
        .select(orderColumns)
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
        .limit(1);

      if (!order) return null;
      return {
        ...order,
        status: order.status as OrderStatus,
        items: await itemsFor(db, order.id),
      };
    },

    /**
     * One order by its Stripe session id, but only if it belongs to this
     * user.
     *
     * Added in 3.2 for the checkout success page, and the `userId` in the
     * WHERE clause is the whole reason it is a separate method from
     * `findByCheckoutSessionId` above. That one is the WEBHOOK's lookup: it
     * runs with no user, because Stripe is the caller, and it must be able
     * to find any order.
     *
     * This one runs with a session id that arrived in a QUERY STRING, where
     * a customer can read it, share it in a support ticket, or leave it in
     * a referrer header. Unscoped, it would be a way to read a stranger's
     * receipt - amount, email and all - by pasting their session id. So
     * ownership is part of the query, not a comparison made afterwards.
     */
    async findOwnedByCheckoutSessionId(
      sessionId: string,
      userId: string,
    ): Promise<OrderRow | null> {
      const [order] = await db
        .select(orderColumns)
        .from(orders)
        .where(
          and(
            eq(orders.stripeCheckoutSessionId, sessionId),
            eq(orders.userId, userId),
          ),
        )
        .limit(1);

      if (!order) return null;
      return {
        ...order,
        status: order.status as OrderStatus,
        items: await itemsFor(db, order.id),
      };
    },

    /**
     * This user's orders, newest first, without their lines.
     *
     * No items, deliberately: an orders LIST shows a date, a total and a
     * status. Loading every line of every order to render that is the N+1
     * query problem with extra steps, and the detail page fetches them when
     * somebody actually asks.
     */
    /**
     * This person's orders WITH their lines, newest first.
     *
     * `listForUser` below returns orders without items, which is right for
     * a count or a total but useless for a receipt: "Order #abc - $29.00"
     * tells somebody nothing about what they bought. This is the read
     * behind the account pages, so it names the products.
     *
     * Two queries, never one per order. The obvious implementation calls
     * `itemsFor` inside a map and issues one query per row, so a customer
     * with forty orders costs forty-one round trips - and it looks
     * perfectly fine in development, where everyone has two. Instead this
     * fetches the page of orders, then every line belonging to that page in
     * a single `inArray`, and groups them in memory.
     *
     * The `limit` is not optional and has no default. A customer's order
     * history is unbounded, and a read with no limit is a page that gets
     * slower every year somebody keeps buying.
     */
    async listForUserWithItems(
      userId: string,
      limit: number,
    ): Promise<OrderRow[]> {
      const rows = await db
        .select(orderColumns)
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.createdAt))
        .limit(limit);

      if (rows.length === 0) return [];

      const lines = await db
        .select({
          orderId: orderItems.orderId,
          id: orderItems.id,
          productId: orderItems.productId,
          productSlug: products.slug,
          productTitle: products.title,
          priceId: orderItems.priceId,
          unitAmountCents: orderItems.unitAmountCents,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .innerJoin(products, eq(products.id, orderItems.productId))
        .where(
          inArray(
            orderItems.orderId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(products.title);

      const byOrder = new Map<string, OrderItemRow[]>();
      for (const { orderId, ...item } of lines) {
        const bucket = byOrder.get(orderId);
        if (bucket) bucket.push(item);
        else byOrder.set(orderId, [item]);
      }

      return rows.map((r) => ({
        ...r,
        status: r.status as OrderStatus,
        /*
         * An order with no lines is a real possibility, not a bug to throw
         * on: a product can be hard-deleted from the catalogue, and the
         * inner join above then drops its line. The page renders the order
         * with its total and no item names, which is the honest answer.
         */
        items: byOrder.get(r.id) ?? [],
      }));
    },

    async listForUser(userId: string): Promise<Omit<OrderRow, 'items'>[]> {
      const rows = await db
        .select(orderColumns)
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.createdAt));

      return rows.map((r) => ({ ...r, status: r.status as OrderStatus }));
    },

    /**
     * Pending orders older than `minutes`, for the sweep that expires
     * abandoned checkouts and for nightly reconciliation against Stripe.
     *
     * The cutoff is computed by Postgres (`now() - interval`), not by Node.
     * Two machines are two clocks, and a sweep that disagrees with the
     * database about what time it is either expires live checkouts or misses
     * dead ones. Exactly the reasoning behind `ends_at > now()` in the
     * entitlements repository.
     */
    async listStalePending(
      minutes: number,
    ): Promise<Omit<OrderRow, 'items'>[]> {
      const rows = await db
        .select(orderColumns)
        .from(orders)
        .where(
          and(
            eq(orders.status, 'pending'),
            sql`${orders.createdAt} < now() - make_interval(mins => ${minutes})`,
          ),
        )
        .orderBy(orders.createdAt);

      return rows.map((r) => ({ ...r, status: r.status as OrderStatus }));
    },
  };
}
