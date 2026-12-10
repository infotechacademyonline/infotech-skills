# The `/api/v1` HTTP API

A read-only JSON surface over the same services the website's pages use.

It exists so that a mobile app, a partner integration, or a script can
read the catalogue and a customer's own records without anybody having to
split the backend out of the Next.js application. Those handlers are also
the seam along which such a split would happen, should a real reason for
one ever arrive — they are the only code that already speaks HTTP rather
than function calls.

## What `v1` promises

The shapes in [`src/features/api/index.ts`](../src/features/api/index.ts)
will not change incompatibly while they are served at `/v1`. Fields may
be **added**; they will not be removed, renamed, or re-typed. A change
that breaks a client gets a `/v2`, served alongside.

That sentence is the only reason to put a version in a URL. Without it
the `v1` is decoration.

## The endpoints

| Method | Path                     | Who                      | Cached                 |
| ------ | ------------------------ | ------------------------ | ---------------------- |
| GET    | `/api/v1/products`       | anyone                   | `public, s-maxage=300` |
| GET    | `/api/v1/products/:slug` | anyone                   | `public, s-maxage=300` |
| GET    | `/api/v1/orders`         | the signed-in person     | never                  |
| GET    | `/api/v1/orders/:id`     | the person who placed it | never                  |
| GET    | `/api/v1/library`        | the signed-in person     | never                  |

`/api/v1/products` accepts the same query parameters as `/shop`: `track`,
`level`, `q`, `sort`, `page`, `perPage`. A parameter it cannot understand
falls back to the default rather than producing a 400, so that the two
surfaces never disagree about what the catalogue is. `perPage` is capped.

`/api/v1/library` lists LIVE entitlements, not past purchases, and the
difference is visible to a client: a refunded workbook disappears from the
response, while the order that bought it stays in `/api/v1/orders` with
status `refunded`. That is deliberate rather than inconsistent. An order
records something that happened and cannot stop having happened; an
entitlement records permission that is true now. A client deciding whether
to show a download button must read the library, never the orders.

## The envelope

Success:

```json
{ "data": { "slug": "algebra-1", "title": "Algebra I" } }
```

A list adds pagination:

```json
{
  "data": [{ "slug": "algebra-1" }],
  "meta": { "page": 1, "perPage": 12, "total": 19, "pageCount": 2 }
}
```

Failure:

```json
{ "error": { "code": "ISK-API-404", "message": "No such order." } }
```

Branch on `code`, never on `message` — the message may be reworded, the
code may not.

| Code          | Status | Means                                   |
| ------------- | ------ | --------------------------------------- |
| `ISK-API-400` | 400    | The request was malformed.              |
| `ISK-API-401` | 401    | Nobody is signed in.                    |
| `ISK-API-404` | 404    | No such thing — **or** it is not yours. |
| `ISK-API-500` | 500    | Our fault. Retry is reasonable.         |

## Authentication

The session cookie, the same one the website uses. There is no API key
and no bearer token yet; a client that is not a browser would need one,
and that is deliberately not designed until something actually needs it.

Two behaviours worth knowing:

- An unauthenticated request gets **401**, never a redirect to
  `/sign-in`. A redirect is not an answer an HTTP client can use.
- The session is read with the cookie cache disabled, so a session
  revoked seconds ago is already invalid here.

## Why 404 and not 403

An order that exists but belongs to somebody else answers **404**, the
same as one that does not exist.

A 403 would confirm the id is real. Anybody holding a list of ids could
then sort it into real and fake by reading status codes alone. The owner
check lives in the SQL `WHERE` clause, so "not yours" and "no such order"
are genuinely one outcome rather than two branches that have to agree.

## Money

Always an integer of the smallest currency unit, plus a currency code:

```json
{ "amountCents": 1999, "currency": "USD" }
```

Never a float — `0.07 * 3` is `0.21000000000000002`, and a cent cannot be
represented exactly in binary floating point. Never a formatted string
either: the server cannot know the reader's locale, so formatting is the
client's job and the amount is ours.

A free product has `"price": null`. That is **not** a price of zero; it
has no price row at all.

## Dates

ISO 8601, in UTC, always with the `Z`. A `null` date means "does not
expire" and is never an epoch.

## What the API deliberately does not expose

This list is the security design, not an omission:

- **Storage keys and checksums.** A storage key _is_ the download. The
  catalogue is public, so publishing one would hand over every paid
  workbook. Issuing a download is a separate, short-lived, single-use
  concern (phase 4).
- **Stripe session and payment-intent ids.** A checkout session id is a
  capability — `/checkout/success` looks an order up _by_ it — so
  publishing one turns a read into a key.
- **Email addresses and user ids.** Personal data and internal handles.
- **Primary keys.** Products are addressed by slug. An id a client can
  see is an id a client will depend on, at which point it is no longer
  internal.

The mechanism behind that list is worth more than the list: every field
is mapped **by hand** in
[`serialisers.ts`](../src/features/api/server/serialisers.ts). There is
no `{ ...row }` anywhere. Adding a column to a table is therefore inert
here by default, which is the only safe direction for a boundary to fail
in. Tests assert the _absence_ of each secret above, and a mutation that
replaces a mapping with a spread fails them.

## Caching

Two stances and nothing between them:

- **Public** for the catalogue: identical bytes for everybody, so a CDN
  may hold them 5 minutes and serve stale for a further minute.
- **`private, no-store`** for anything derived from a session, plus
  `Vary: Cookie`. `no-store` rather than `max-age=0` because only
  `no-store` forbids writing to disk, and a shared machine is where a
  cached copy of somebody's order history does its damage.

**Every error is `no-store`**, whatever the endpoint. Cache a 404 for a
product about to be published, or a 401 caused by one visitor's missing
cookie, and a CDN serves it to everybody for the next five minutes.

## Not implemented

Stated plainly so nobody assumes otherwise:

- **No writes.** No POST, PATCH or DELETE. Checkout happens through a
  Server Action, not here.
- **No API keys or tokens**, so no non-browser client can authenticate.
- **No rate limiting of its own.** The catalogue is cacheable and the
  owner-scoped endpoints need a session, but neither is a substitute.
  Blueprint §17 covers edge rate limiting.
- **No download endpoint.** Phase 4.
