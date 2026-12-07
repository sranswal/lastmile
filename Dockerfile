# Production image for LASTMILE.
# NEXT_PUBLIC_* values are compiled into the browser bundle, so they are build arguments.
# Server secrets (DATABASE_URL, FIREBASE_*, GEMINI_*) are runtime environment variables only.
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build && pnpm prune --prod

FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
# On CPU-limited hosts (Render Free: 0.1 CPU) Node's 250 ms per-address connect timer can expire
# before a starved process finishes connecting, failing database connections. Allow 2.5 s.
ENV NODE_OPTIONS=--network-family-autoselection-attempt-timeout=2500
RUN addgroup -S lastmile && adduser -S lastmile -G lastmile
COPY --from=build --chown=lastmile:lastmile /app/package.json ./
COPY --from=build --chown=lastmile:lastmile /app/node_modules ./node_modules
COPY --from=build --chown=lastmile:lastmile /app/.next ./.next
COPY --from=build --chown=lastmile:lastmile /app/next.config.ts ./
USER lastmile
EXPOSE 3000
# next start reads PORT (Cloud Run injects it); bind every interface so the platform can reach it.
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
