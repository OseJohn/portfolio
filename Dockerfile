# =============================================================================
#  Multi-stage build: compile in a Rust image, run in a tiny Debian image.
#  Build context is the project root (see docker-compose.yml); the
#  frontend/ folder is copied in and served by the API.
# =============================================================================

# ---- Build stage -------------------------------------------------------------
FROM rust:1-slim-bookworm AS builder
WORKDIR /app
# Cache dependencies: build once with a dummy main, then with the real source
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && cargo build --release && rm -rf src
COPY src ./src
COPY migrations ./migrations
RUN touch src/main.rs && cargo build --release

# ---- Runtime stage -----------------------------------------------------------
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 app
WORKDIR /app
COPY --from=builder /app/target/release/portfolio-api /usr/local/bin/portfolio-api
COPY frontend ./frontend
# MALLOC_ARENA_MAX=2 stops glibc from reserving a memory arena per thread (lower RAM)
ENV HOST=0.0.0.0 PORT=8080 FRONTEND_DIR=/app/frontend WORKER_THREADS=2 MALLOC_ARENA_MAX=2
USER app
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fsS http://localhost:8080/api/health || exit 1
CMD ["portfolio-api"]
