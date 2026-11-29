# syntax=docker/dockerfile:1.7
# MARIS Docker images (spec Part 36): one Dockerfile, a target per image.
#   docker build -f deploy/Dockerfile --target api    -t maris/api:<version> .
#   docker build -f deploy/Dockerfile --target web    -t maris/web:<version> .
#   docker build -f deploy/Dockerfile --target worker -t maris/worker:<version> .
# Images hold no key, token or password: every secret comes from the environment at run time.
# A registry behind a TLS-inspecting proxy: pass its CA bundle with --secret id=ca,src=<file>.

ARG NODE_IMAGE=node:22-alpine
ARG PNPM_VERSION=10.28.0

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
ENV CI=true NEXT_TELEMETRY_DISABLED=1 npm_config_cafile=/etc/ssl/certs/ca-certificates.crt
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    npm install -g --no-fund --no-audit pnpm@${PNPM_VERSION}

# ---------------------------------------------------------------- build everything once
FROM base AS build
WORKDIR /src
COPY . .
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
# One site behind the reverse proxy: the browser calls the API on the same address.
ENV NEXT_PUBLIC_API_URL=/api/v1 NEXT_OUTPUT=standalone
RUN pnpm build

# ---------------------------------------------------------------- production dependencies only
FROM base AS prod-deps
WORKDIR /app
COPY --from=build /src/package.json /src/pnpm-lock.yaml /src/pnpm-workspace.yaml ./
COPY --from=build /src/apps/api/package.json apps/api/
COPY --from=build /src/apps/worker/package.json apps/worker/
COPY --from=build /src/packages/contracts/package.json packages/contracts/
COPY --from=build /src/packages/db/package.json packages/db/
COPY --from=build /src/packages/sdk/package.json packages/sdk/
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile --filter "@maris/api..." --filter "@maris/worker..."

# ---------------------------------------------------------------- API (also runs migrations)
FROM ${NODE_IMAGE} AS api
# git: AI Development Studio keeps repositories on the server.
ARG API_APK_PACKAGES=git
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    if [ -n "$API_APK_PACKAGES" ]; then apk add --no-cache $API_APK_PACKAGES; fi
WORKDIR /app
ENV NODE_ENV=production API_PORT=4000 FILE_STORAGE_DIR=/data/uploads DEV_WORKSPACE_DIR=/data/dev
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/packages packages
COPY --from=prod-deps /app/apps/api apps/api
COPY --from=build /src/packages/contracts/dist packages/contracts/dist
COPY --from=build /src/packages/sdk/dist packages/sdk/dist
COPY --from=build /src/packages/db/dist packages/db/dist
COPY --from=build /src/packages/db/migrations packages/db/migrations
COPY --from=build /src/apps/api/dist apps/api/dist
RUN mkdir -p /data/uploads /data/dev && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/api/v1/health || exit 1
CMD ["node", "apps/api/dist/main.js"]

# ---------------------------------------------------------------- Web (Next.js standalone server)
FROM ${NODE_IMAGE} AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /src/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /src/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/ || exit 1
CMD ["node", "apps/web/server.js"]

# ---------------------------------------------------------------- Worker (a Linux machine for MARIS jobs)
FROM ${NODE_IMAGE} AS worker
# FFmpeg for video jobs. Code Runner jobs need Docker on the host: install the Worker there directly.
ARG WORKER_APK_PACKAGES=ffmpeg
RUN --mount=type=secret,id=ca,target=/etc/ssl/certs/ca-certificates.crt,required=false \
    if [ -n "$WORKER_APK_PACKAGES" ]; then apk add --no-cache $WORKER_APK_PACKAGES; fi
WORKDIR /app
ENV NODE_ENV=production MARIS_WORKER_HOME=/home/node/.maris-worker
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/packages/contracts packages/contracts
COPY --from=prod-deps /app/apps/worker apps/worker
COPY --from=build /src/packages/contracts/dist packages/contracts/dist
COPY --from=build /src/apps/worker/dist apps/worker/dist
RUN mkdir -p /home/node/.maris-worker && chown node:node /home/node/.maris-worker
USER node
VOLUME /home/node/.maris-worker
ENTRYPOINT ["node", "apps/worker/dist/cli.js"]
CMD ["run", "--monitor-only"]
