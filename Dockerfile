# Node 26 runs TypeScript natively; pass --platform on the CLI (see docker:build)
FROM node:26-alpine

WORKDIR /app

# Production dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Application files (explicit: nothing else is needed at runtime)
COPY src ./src
COPY views ./views
COPY public ./public

# data/ is bind-mounted in production; make sure the non-root user owns it
RUN mkdir -p data && chown -R node:node /app

USER node

EXPOSE 3000

ENV NODE_ENV=production

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://localhost:${PORT:-3000}/health" || exit 1

CMD ["node", "src/server.ts"]
