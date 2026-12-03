# syntax=docker/dockerfile:1

# Build from the REPOSITORY ROOT, not from packages/mcp:
#
#   docker build -f packages/mcp/Dockerfile -t triex-mcp .
#
# The server is built against the SDK packages in this checkout (npm
# workspaces), so the image wraps the same SDK commit it was tested with.
# Dockerfile.dockerignore next to this file limits the context to what the
# build reads.

# Pinned to a minor rather than the floating `22-slim`: the npm package this
# image wraps is published with exact-version lock-step, and an image that
# silently changes its runtime underneath a pinned application defeats that.
ARG NODE_VERSION=22.23-slim

# ── build ────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION} AS build
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/markets/package.json packages/markets/
COPY packages/hauling/package.json packages/hauling/
COPY packages/armature/package.json packages/armature/
COPY packages/sdk/package.json packages/sdk/
COPY packages/mcp/package.json packages/mcp/
RUN npm ci --no-audit --no-fund

COPY packages ./packages
RUN npm run build:sdk && npm run build -w @trinaryex/mcp

# ── runtime ──────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Version is stamped at build time by the publish workflow, which has already
# set every workspace package to the release version.
ARG VERSION=0.0.0-dev
LABEL org.opencontainers.image.title="triex-mcp" \
      org.opencontainers.image.description="Keyless, multi-tenant MCP server for Trinary Exchange" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/loash-industries/sdk"

# Production dependencies only. The SDK packages are workspaces, so npm links
# them from packages/ (their dist/ is copied in below) instead of fetching them.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node packages/core/package.json packages/core/
COPY --chown=node:node packages/markets/package.json packages/markets/
COPY --chown=node:node packages/hauling/package.json packages/hauling/
COPY --chown=node:node packages/armature/package.json packages/armature/
COPY --chown=node:node packages/sdk/package.json packages/sdk/
COPY --chown=node:node packages/mcp/package.json packages/mcp/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=build --chown=node:node /app/packages/core/dist packages/core/dist
COPY --from=build --chown=node:node /app/packages/markets/dist packages/markets/dist
COPY --from=build --chown=node:node /app/packages/hauling/dist packages/hauling/dist
COPY --from=build --chown=node:node /app/packages/armature/dist packages/armature/dist
COPY --from=build --chown=node:node /app/packages/sdk/dist packages/sdk/dist
COPY --from=build --chown=node:node /app/packages/mcp/dist packages/mcp/dist

# The server holds no key material and no credential store; it still runs
# unprivileged, and the image ships no shell-accessible secrets.
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/mcp/dist/index.js"]
