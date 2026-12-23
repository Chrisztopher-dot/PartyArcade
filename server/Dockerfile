# ==============================================================================
# Stage 1: Compile TypeScript backend
# ==============================================================================
FROM node:26-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --workspace=server --include-workspace-root=false || npm install --workspace=server

COPY server/ ./server/
RUN npm run build --workspace=server

# ==============================================================================
# Stage 2: Minimal production runtime (non-root)
# ==============================================================================
FROM node:26-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
COPY server/package.json ./server/

RUN npm ci --workspace=server --omit=dev --include-workspace-root=false || npm install --workspace=server --omit=dev

COPY --from=builder /app/server/dist ./server/dist

USER node
EXPOSE 3001

HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1

CMD ["node", "server/dist/index.js"]
