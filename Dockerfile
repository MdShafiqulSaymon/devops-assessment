# syntax=docker/dockerfile:1

FROM ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv

# Same Python minor version and Debian release as the final image, so compiled
# packages and bytecode work there.
FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS build
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /build
# Only dependency files here: code changes then reuse the cached install layer.
COPY pyproject.toml uv.lock ./
RUN uv export --locked --no-dev --output-file requirements.txt --quiet \
    && uv pip install --no-cache --require-hashes --compile-bytecode \
        --python /usr/local/bin/python3 --target /deps --requirement requirements.txt

FROM gcr.io/distroless/python3-debian13:nonroot@sha256:ea9e345788506e3b546f48ac256f461ab4c98bd08360878ae27fb1ec500304f0
WORKDIR /srv
ENV PYTHONPATH=/deps \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
COPY --from=build /deps /deps
COPY app ./app

# Numeric, so Kubernetes can verify runAsNonRoot.
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD ["/usr/bin/python3", "-m", "app.healthcheck"]
ENTRYPOINT ["/usr/bin/python3", "-m", "app"]

# Last, because these change on every build and would invalidate later layers.
ARG VERSION=0.0.0-dev
ARG REVISION=unknown
ARG CREATED=unknown
ENV APP_VERSION=${VERSION}
LABEL org.opencontainers.image.title="devops-assessment" \
      org.opencontainers.image.description="Small FastAPI service with health and metrics endpoints" \
      org.opencontainers.image.source="https://github.com/MdShafiqulSaymon/devops-assessment" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.created="${CREATED}"
