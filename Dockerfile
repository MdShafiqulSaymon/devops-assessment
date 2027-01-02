# syntax=docker/dockerfile:1

# The packages are plain JavaScript, so they are installed once and work on amd64 and arm64.
FROM --platform=$BUILDPLATFORM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /build
# Only dependency files here: code changes then reuse the cached install layer.
COPY package.json package-lock.json ./
# Exactly the versions in the lock file, without development tools. Install scripts
# of packages are not needed, and a harmful package could use them to run code.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /srv
ENV NODE_ENV=production
COPY --from=build /build/node_modules ./node_modules
# Node reads "type": "module" from here.
COPY package.json ./
COPY src ./src

# Numeric, so Kubernetes can verify runAsNonRoot.
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD ["/nodejs/bin/node", "src/healthcheck.js"]
ENTRYPOINT ["/nodejs/bin/node", "src/index.js"]

# Last, because these change on every build and would invalidate later layers.
ARG VERSION=0.0.0-dev
ARG REVISION=unknown
ARG CREATED=unknown
ENV APP_VERSION=${VERSION}
LABEL org.opencontainers.image.title="devops-assessment" \
      org.opencontainers.image.description="Small Express service with health and metrics endpoints" \
      org.opencontainers.image.source="https://github.com/MdShafiqulSaymon/devops-assessment" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.created="${CREATED}"
