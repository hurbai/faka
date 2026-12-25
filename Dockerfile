# syntax=docker/dockerfile:1.7
# Stage 1: Build React Frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app/web
COPY web/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY web/ ./
RUN npm run build

# Stage 2: Build Single Go Binary with Embedded Frontend (Zero CGO)
FROM golang:1.26-alpine AS backend-builder
WORKDIR /app
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY web/embed_*.go ./web/
COPY --from=frontend-builder /app/web/dist ./web/dist
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -tags embed -trimpath -ldflags="-s -w" -o /out/faka ./cmd/faka

# Stage 3: Minimal Runtime Image (~25MB)
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata wget \
    && adduser -D -u 10001 faka \
    && mkdir -p /data \
    && chown -R faka:faka /data

ENV TZ=Asia/Shanghai \
    FAKA_ENV=production \
    FAKA_ADDR=:8080 \
    FAKA_DB_PATH=/data/faka.db

WORKDIR /app
COPY --from=backend-builder /out/faka /app/faka
USER faka

EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/api/v1/health || exit 1

ENTRYPOINT ["/app/faka"]
