# syntax=docker/dockerfile:1
# PK95 Monitoring Zentrale – one container for all PK95 Monitoring instances.
#
#   docker buildx build --platform linux/amd64,linux/arm64 --build-arg VERSION=1.0.0 -t pk95zentrale .
#
# Needs BuildKit (cache mounts, COPY heredoc). The Go stage runs on the build platform and
# cross-compiles (CGO_ENABLED=0), so only the final stage runs under emulation.

ARG GO_VERSION=1.26
ARG ALPINE_VERSION=3.22

FROM --platform=$BUILDPLATFORM golang:${GO_VERSION}-alpine AS build
WORKDIR /src
ENV CGO_ENABLED=0 GOFLAGS=-trimpath
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
	GOOS="$TARGETOS" GOARCH="$TARGETARCH" go build -ldflags "-s -w -X main.version=${VERSION}" -o /out/pk95zentrale .

FROM alpine:${ALPINE_VERSION}
ARG VERSION=dev
LABEL org.opencontainers.image.title="PK95 Monitoring Zentrale" \
	org.opencontainers.image.description="Zentrale für alle PK95-Monitoring-Instanzen (Kunden-Container)" \
	org.opencontainers.image.version="${VERSION}"

RUN apk add --no-cache ca-certificates tzdata \
	&& addgroup -S -g 10001 pk95zen \
	&& adduser -S -D -H -u 10001 -G pk95zen -h /data -s /sbin/nologin pk95zen \
	&& mkdir -p /data \
	&& chown 10001:10001 /data \
	&& chmod 0750 /data

COPY --from=build /out/pk95zentrale /usr/local/bin/pk95zentrale

# Health check: GET /api/session on the local listener (HTTPS with the usually self-signed
# certificate, or HTTP with PK95ZEN_NO_TLS).
COPY --chmod=0755 <<'EOF' /usr/local/bin/pk95zentrale-healthcheck
#!/bin/sh
listen="${PK95ZEN_LISTEN:-:8443}"
port="${listen##*:}"
host="${listen%:*}"
case "$host" in
"" | 0.0.0.0 | "[::]") host=127.0.0.1 ;;
esac
scheme=https
case "$(printf '%s' "$PK95ZEN_NO_TLS" | tr -d ' ' | tr 'A-Z' 'a-z')" in
1 | true | yes | on) scheme=http ;;
esac
exec wget -q -T 5 --no-check-certificate -O /dev/null "${scheme}://${host}:${port}/api/session"
EOF

ENV PK95ZEN_LISTEN=":8443" \
	PK95ZEN_DATA_DIR="/data" \
	PK95ZEN_PUBLIC_URL="" \
	PK95ZEN_NAME="" \
	PK95ZEN_DEMO="" \
	PK95ZEN_NO_TLS=""

USER 10001:10001
VOLUME ["/data"]
EXPOSE 8443
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
	CMD ["/usr/local/bin/pk95zentrale-healthcheck"]
ENTRYPOINT ["/usr/local/bin/pk95zentrale"]
