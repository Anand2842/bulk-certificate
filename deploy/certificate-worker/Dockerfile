FROM node:22-bookworm-slim

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright

COPY package.json package-lock.json ./
RUN npm ci --include=dev --legacy-peer-deps \
    && npx playwright install --with-deps chromium \
    && apt-get update \
    && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*

COPY scripts ./scripts
COPY src ./src
COPY public ./public

USER node
ENTRYPOINT ["/usr/bin/tini", "-g", "--"]
CMD ["npm", "run", "certificate:worker"]
