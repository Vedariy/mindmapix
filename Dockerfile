# Stage 1: Build platform-independent static Local-First SPA + PWA bundle
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9 --activate

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
ENV VITE_BASE_PATH=/
RUN pnpm build

# Stage 2: Zero-dependency Node runtime serving SPA + built-in /ws-signaling relay
FROM node:22-alpine

LABEL org.opencontainers.image.title="mindmapix" \
      org.opencontainers.image.description="Local-First organic mind map suite with E2EE WebRTC P2P collaboration and built-in zero-knowledge /ws-signaling relay" \
      org.opencontainers.image.source="https://github.com/Vedariy/mindmapix" \
      org.opencontainers.image.licenses="MIT AND Apache-2.0"

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/bin/mindmapix.mjs ./bin/mindmapix.mjs
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1

CMD ["node", "bin/mindmapix.mjs", "--no-open"]
