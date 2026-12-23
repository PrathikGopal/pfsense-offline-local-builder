# Stage 1: Build the React frontend and Express server bundle
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY src ./src

RUN npm run build && npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.js

# Stage 2: Runtime image with complete Linux ISO/memstick & FreeBSD pkgbase toolchain
# Inspired by https://github.com/laserbirdx/pfsense-ce-offline-iso-builder
FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    bash \
    bsdmainutils \
    ca-certificates \
    coreutils \
    curl \
    dnsutils \
    dosfstools \
    gdisk \
    gzip \
    jq \
    mtools \
    p7zip-full \
    python3 \
    rsync \
    squashfs-tools \
    tar \
    wget \
    xorriso \
    xz-utils \
    zstd \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

RUN mkdir -p /data/input /data/cache /data/output

ENV NODE_ENV=production \
    PORT=3000 \
    INPUT_DIR=/data/input \
    CACHE_DIR=/data/cache \
    OUTPUT_DIR=/data/output

VOLUME ["/data/input", "/data/cache", "/data/output"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "dist-server/server.js"]
