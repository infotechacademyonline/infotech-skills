# Running the shop on AWS Lightsail

The site is a container. Lightsail Container Service runs containers,
gives you HTTPS without configuring a certificate, and health-checks a
new version before it takes traffic. That last part is what makes
deploying safe: a broken build does not replace a working one, it just
fails to start.

The database stays on **Neon**. Lightsail has no managed Postgres worth
having, and moving the data is a separate job with its own risks.

## What a deploy actually does

`.github/workflows/deploy.yml`, after CI goes green on `main`:

1. migrates the production database
2. builds the image, stamped with the commit SHA
3. pushes it to the container service
4. deploys it behind a health check on `/api/health`
5. waits for the rollout
6. **reads `/api/health` back and fails unless the live version is the
   commit it just built**

Step 6 is the one that earns its place. A 200 from the site only proves
something is serving — and after a failed switch, the thing serving is
the _previous_ image. Comparing versions is the difference between
"the site is up" and "my change is live".

**The workflow is dormant until you configure it.** It is gated on a
repository variable, so until `LIGHTSAIL_SERVICE` exists it is skipped,
not failed, and `main` stays green.

## Cost

A **micro** container service is about **$10/month** (1 GB RAM, 0.25
vCPU). Nano at $7 exists; Next.js in production is comfortable in 1 GB
and tight in 512 MB, and an out-of-memory container restarts under load,
which is worse than three dollars.

Neon and the S3 bucket are billed separately and are both small.

## 1. Create the container service

Lightsail console → **Containers** → **Create container service**.

- **Region: `us-east-1`**, the same region as your S3 bucket. Traffic
  between them then stays inside the region instead of being billed and
  routed across one.
- **Power: Micro**. **Scale: 1.**
- Name it something you will recognise: `infotech-skills`.
- **Do not** create a deployment in the wizard. It will offer to deploy
  a sample container; skip it. The workflow creates the first real one.

Note the service name. It goes in `LIGHTSAIL_SERVICE` below.

## 2. An IAM user for the pipeline

Create a policy — same place as the storage one, and this is a
**second, separate** user from the one the app uses for S3:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DeployToOneContainerService",
      "Effect": "Allow",
      "Action": [
        "lightsail:GetContainerServices",
        "lightsail:GetContainerImages",
        "lightsail:GetContainerLog",
        "lightsail:GetContainerServiceDeployments",
        "lightsail:CreateContainerServiceDeployment",
        "lightsail:CreateContainerServiceRegistryLogin",
        "lightsail:RegisterContainerImage"
      ],
      "Resource": "*"
    }
  ]
}
```

Two honest notes on this policy.

**`CreateContainerServiceRegistryLogin` is the non-obvious one.** The
AWS CLI cannot push a local image by itself; the `lightsailctl` plugin
does it, and that call is how it gets credentials for the registry.
Leave it out and the push fails with an access error that says nothing
about logins.

**`"Resource": "*"`.** Lightsail's actions are largely account-wide and
do not take per-service ARNs the way S3 does. I have not been able to
confirm from AWS's own documentation which of these accept a resource
restriction. If a deploy fails with an `AccessDenied`, the error names
the exact action it wanted — add it rather than widening to full access.

Create an IAM user (no console access), attach the policy, create an
access key.

## 3. Tell GitHub about it

**Repository → Settings → Secrets and variables → Actions.**

### Variables (not secret — these are visible in logs)

| Variable            | Value                                  |
| ------------------- | -------------------------------------- |
| `LIGHTSAIL_SERVICE` | the service name from step 1           |
| `AWS_REGION`        | `us-east-1`                            |
| `SITE_URL`          | the full public URL, no trailing slash |

Setting `LIGHTSAIL_SERVICE` is what switches the workflow on. Set it
last.

For the first deploy, use the Lightsail-issued URL as `SITE_URL` — the
console shows it once the service exists, and it already has HTTPS.
Move to your own domain afterwards (step 5).

### Secrets

| Secret                                                            | Notes                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------- |
| `AWS_ACCESS_KEY_ID`                                               | the deploy user from step 2                             |
| `AWS_SECRET_ACCESS_KEY`                                           |                                                         |
| `PRODUCTION_DATABASE_URL`                                         | the Neon connection string                              |
| `BETTER_AUTH_SECRET`                                              |                                                         |
| `STRIPE_SECRET_KEY`                                               |                                                         |
| `STRIPE_WEBHOOK_SECRET`                                           | **per endpoint** — see step 5                           |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASSWORD` `EMAIL_FROM`  |                                                         |
| `S3_BUCKET` `S3_REGION` `S3_ACCESS_KEY_ID` `S3_SECRET_ACCESS_KEY` | the **app's** S3 user, not the deploy user              |
| `GOOGLE_CLIENT_ID` `GOOGLE_CLIENT_SECRET`                         | optional; omit and Google sign-in is simply not offered |

The app refuses to start in production without `BETTER_AUTH_SECRET`,
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. That is deliberate —
a shop that can take money and cannot fulfil orders is a worse failure
than one that will not boot — and it means a missing secret shows up as
a failed health check, not a silent half-working site.

Do not set `S3_ENDPOINT`. It exists only to point the app at LocalStack.

## 4. The first deploy

Set `LIGHTSAIL_SERVICE`, then **Actions → Deploy → Run workflow**.

Watch for these in order: migrations applied, image pushed, rollout
`ACTIVE`, version matches. If the rollout fails, the step prints the
container's last 40 log lines — that is almost always a missing
environment variable, and the app says which one by name.

**Nothing is deployed if an earlier step fails.** Migrations run first,
and the deployment spec is built before any AWS call that changes
anything, so a failure there aborts with the site still on its old
image.

## Getting yourself into the admin panel

New sign-ups get the `customer` role, and the panel's floor is `support`, so
nobody can reach `/admin` until a row is changed directly. There is no
"make me an admin" screen on purpose: that is a door you can never fully
close again.

Signing up through the site also needs a verification email, which is a
problem on a deployment whose mail is not working yet. So there is a script
that goes straight at the database:

```
pnpm staff:create --email you@example.com --password '...' --role owner
```

It reads `DATABASE_URL`, so point that at whichever database you mean and
check the host it prints before it writes. Run it against production by
putting the production URL in front of the command for that one invocation,
rather than leaving it in `.env.local`.

It sets `email_verified` to true, because nobody can click a link that was
never sent, and creates the credential row that password sign-in looks for.
Run it again for an existing email and it updates the role and replaces the
password, so it doubles as a password reset.

Roles, weakest first: `customer`, `support`, `editor`, `admin`, `owner`.
`editor` changes the catalogue; `admin` and above can refund. Give your own
account `owner`.

## 5. Your domain, and the two things that break if you forget

Lightsail → your service → **Custom domains**, attach the domain and
let it issue a certificate; then point DNS at it.

**Keep Vercel running until Lightsail serves the same pages.** Switch
DNS only then. There is no reason to have an outage in the middle.

Once the domain changes, two things need changing with it:

**`SITE_URL`.** It is what signs auth callbacks and what Stripe
redirects back to. Stale value, and sign-in links and checkout returns
go to the old host.

**The Stripe webhook.** Point the endpoint at
`https://yourdomain/api/webhooks/stripe`. Stripe generates a **new
signing secret per endpoint**, so `STRIPE_WEBHOOK_SECRET` must be
updated too. Miss this and payments succeed while orders never leave
pending — money taken, nothing delivered, and nothing in the app
complains.

## The rule migrations have to follow now

Migrations run **before** the new image does. For a few minutes, the
new schema and the **old code** are live together.

So every migration must be safe for the code already running. Add
columns, tables, indexes. Do not drop or rename a thing in the same
release that stops using it — split it over two: one that stops using
it, one that removes it.

This is not theoretical here. `0006` added `download_limit`, and
because Drizzle's bare `.select()` asks for every column the schema
knows about, the _old_ code would have crashed on the _new_ schema had
the order been different.

## Rolling back

Re-run the workflow against the previous commit, or redeploy a previous
image version from the Lightsail console — it keeps them.

**Migrations do not roll back.** That is the main reason for the
expand-only rule above: if every migration is additive, going back to
the previous image is always safe, because the old code simply ignores
what was added.

## What this does not do yet

- **One container, one instance.** A deploy is a brief interruption, not
  a seamless handover. Scale 2 would fix it and doubles the bill.
- **No log drain.** `aws lightsail get-container-log` is all there is;
  nothing is retained anywhere searchable.
- **No alerting.** Nothing tells you the site is down. `/api/health` is
  ready for an uptime monitor, which is the cheapest next thing to add.
- **`REDIS_URL` goes nowhere.** Nothing in the app uses Redis yet. The
  rate limiter is per-instance and in-memory, which is correct for a
  single container and will need revisiting at scale 2.
