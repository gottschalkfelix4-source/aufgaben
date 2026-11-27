# Aufgaben – Sync-Server mit Web-Oberfläche
FROM node:24-alpine

RUN apk add --no-cache su-exec tzdata

WORKDIR /opt/aufgaben
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server/server.js ./server/
COPY app/ ./public/
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && mkdir -p /data

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    APP_DIR=/opt/aufgaben/public \
    ALLOW_REGISTRATION=true \
    PUID=1000 \
    PGID=1000 \
    TZ=Europe/Berlin

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
