FROM node:18-alpine

WORKDIR /app

# Install production dependencies only
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source
COPY src ./src

# Expose HTTP API port (configurable via SIMULATOR_PORT env)
EXPOSE 7070

# Health check
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:${SIMULATOR_PORT:-7070}/health || exit 1

CMD ["node", "src/server.js"]
