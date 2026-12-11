# Dockerfile
# Builds the production image for the Next.js app.
# Used by: `pnpm image:build`, the prod-like compose profile, and later the
# AWS deploy (blueprint section 19).
#
# Why a MULTI-STAGE build
# -----------------------
# A naive Dockerfile copies the source in, installs everything and ships the
# result. That image contains the compiler, the test runner, the linter,
# every dev dependency and the whole source tree - hundreds of megabytes of
# things that cannot run and can only be attacked.
#
# Each `FROM` below starts a NEW image. Only what is explicitly COPY'd
# forward survives. So the toolchain exists in `builder`, does its work, and
# is then left behind: the final image holds the compiled server and little
# else.
#
# The stages:
#   base     pinned Node + pnpm, shared by the others
#   deps     node_modules only, so it re-caches only when the lockfile moves
#   builder  runs `next build`
#   runner   what actually ships

# ---------------------------------------------------------------- base ----
# Pinned to a DIGEST, not only a tag. `node:24-alpine` is a moving target:
# the same tag points at different bytes next month, so a rebuild could
# quietly change the runtime underneath you - and "it worked yesterday"
# becomes unanswerable. A digest cannot move.
#
# The tag is kept beside it for readability; Docker uses the digest.
# Update it deliberately:
#   docker pull node:24-alpine
#   docker image inspect node:24-alpine --format '{{index .RepoDigests 0}}'
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS base

# Alpine is ~5 MB against ~350 MB for the Debian-based default. The trade:
# it uses musl rather than glibc, so a native addon compiled for glibc will
# not load. We DO have one now - sharp, which the reader uses to watermark
# pages - and it ships a musl build, so this still holds. Anything added
# later that does not means moving to node:24-slim.
#
# libc6-compat covers the handful of prebuilt binaries that assume glibc.
#
# font-dejavu and fontconfig are NOT decoration. This image has no fonts
# at all otherwise - /usr/share/fonts does not even exist - and sharp
# draws the watermark by rendering SVG text, which needs a font to come
# out of librsvg. Without them every page is served UNMARKED and looks
# perfectly fine: valid WebP, no error, no warning, and a leak that
# traces to nobody. markPage now refuses rather than serving such a
# page, so missing fonts here are a 500 rather than a silent hole - but
# the fix is to have fonts.
RUN apk add --no-cache libc6-compat font-dejavu fontconfig

# corepack ships with Node and installs the EXACT pnpm named in
# package.json's `packageManager` field, so the image builds with the same
# pnpm that produced the lockfile.
RUN corepack enable

WORKDIR /app

# ---------------------------------------------------------------- deps ----
FROM base AS deps

# Only the two files that decide what gets installed. Copying the whole
# source here would make every source edit invalidate the install layer and
# re-download the world on each build.
COPY package.json pnpm-lock.yaml ./

# --frozen-lockfile refuses to resolve anything the lockfile does not
# already pin. An image must never silently take a newer version than the
# one that was tested.
#
# The cache mount keeps pnpm's content-addressable store between builds
# without baking it into a layer of the image.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# ------------------------------------------------------------- builder ----
FROM base AS builder

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_ values are substituted into the BROWSER bundle at build time,
# so they have to be present now; there is no later moment to inject them.
# That is also why they are not secrets: whatever you put here is readable
# by anyone who opens the page and reads the source.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

# Compiling is not running. The build has no database and no Stripe key, and
# it should not have: giving a build real secrets means every image layer
# and every CI log becomes a place they can leak from. See the long note in
# src/lib/env.ts.
#
# The container opts back IN at startup: src/instrumentation.ts validates
# the environment before the first request and exits non-zero if it is
# wrong, so a misconfigured container dies instead of joining the load
# balancer and serving 500s.
ENV SKIP_ENV_VALIDATION=true
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm build

# -------------------------------------------------------------- runner ----
FROM base AS runner

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# 0.0.0.0, not localhost. A server bound to localhost INSIDE a container is
# reachable only from inside that container, so the published port appears
# to do nothing and the health check fails with no error in the logs.
ENV HOSTNAME=0.0.0.0

# Run as a NON-ROOT user.
#
# A container's root is the host's root as far as several kernel escape
# routes are concerned. More immediately: if an attacker gets code execution
# inside the container, root lets them rewrite the application files and
# install tools. `node` cannot.
#
# The node image already ships a `node` user (uid 1000); using it rather
# than creating one keeps file ownership predictable.
USER node

WORKDIR /app

# `output: 'standalone'` in next.config.ts produced .next/standalone: the
# server plus ONLY the node_modules it actually imports, traced file by
# file. That is why no `pnpm install` happens in this stage - there is
# nothing left to install.
COPY --from=builder --chown=node:node /app/.next/standalone ./
# Static assets and the public folder are deliberately NOT placed inside
# standalone by Next.js; the server expects to find them beside it.
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

EXPOSE 3000

# The orchestrator (compose here, ECS later) uses this to decide whether the
# container is fit for traffic. Without it, a container whose database is
# unreachable keeps receiving requests and returning 500s, because the
# PROCESS is alive even though the APP is not.
#
# start-period gives the server time to boot without counting those seconds
# as failures.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# server.js is what standalone generates. Note there is no `pnpm` and no
# `next` in this command: neither is in the final image.
CMD ["node", "server.js"]
