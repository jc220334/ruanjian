# syntax=docker/dockerfile:1

ARG NPM_REGISTRY=https://registry.npmmirror.com

FROM node:24-bookworm-slim AS dependencies
ARG NPM_REGISTRY

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV npm_config_registry=$NPM_REGISTRY

RUN corepack enable && corepack prepare pnpm@11.25.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm config set registry "$NPM_REGISTRY" \
  && pnpm install --frozen-lockfile --ignore-scripts

FROM dependencies AS builder
ARG NPM_REGISTRY

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/trip_assistant?schema=public
ENV DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:5432/trip_assistant?schema=public

RUN node node_modules/prisma/build/index.js generate \
  && node node_modules/next/dist/bin/next build

FROM node:24-bookworm-slim AS runner

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PROCESS_ROLE=app
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app

# Copy standalone Next.js runtime bundle
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Copy Prisma schema/migrations + full node_modules for worker/collab/migrate roles
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/server ./server
COPY --from=builder /app/lib ./lib
COPY --from=builder /app/ai ./ai
COPY --from=builder /app/types ./types
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 3000 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const role=(process.env.PROCESS_ROLE||'app');const url=role==='collab'?'http://127.0.0.1:'+(process.env.COLLAB_PORT||3001)+'/health':'http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health';if(role==='worker')process.exit(0);fetch(url).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "scripts/start-production.mjs"]
