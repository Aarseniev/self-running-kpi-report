FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production SPENT_FILE=/data/spent.json
COPY demo/package.json demo/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir /data && chown node /data
COPY demo/server.mjs demo/load.mjs sheets/Logic.gs ./
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8000/healthz || exit 1
CMD ["node", "server.mjs"]
