FROM node:22-alpine

WORKDIR /app

# Copy server and zero-dependency runtime files
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public

# Persistent mount points for media, watch progress, config, and TV APK
RUN mkdir -p /media /app/data /app/config /app/dist

ENV NODE_ENV=production \
    PORT=3000 \
    MEDIA_DIR=/media \
    CONFIG_DIR=/app/config \
    DATA_DIR=/app/data \
    DIST_DIR=/app/dist \
    DISCOVERY_PORT=41234

EXPOSE 3000/tcp
EXPOSE 41234/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/discover').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
