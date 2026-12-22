# PK95 Monitoring Zentrale – development and release helpers.
#   make test | vet | fmt | check | build | demo | docker

GO        ?= go
VERSION   ?= $(patsubst v%,%,$(shell git describe --tags --always --dirty 2>/dev/null || echo dev))
LDFLAGS   := -s -w -X main.version=$(VERSION)
IMAGE     ?= ghcr.io/philippkuhlmann/pk95zentrale
PLATFORMS ?= linux/amd64,linux/arm64
DOCKER_FLAGS ?=

.PHONY: all test vet fmt check build demo docker clean

all: check test build

test:
	$(GO) test -race ./...

vet:
	$(GO) vet ./...

fmt:
	gofmt -w .

check: vet
	@files="$$(gofmt -l .)"; if [ -n "$$files" ]; then echo "not gofmt-formatted:"; echo "$$files"; exit 1; fi
	node --check web/app.js
	node --check web/boards.js
	node --check web/checks.js
	node --check web/charts.js
	node --check web/device.js

build:
	CGO_ENABLED=0 $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o pk95zentrale .

# Demo with simulated customer containers: http://127.0.0.1:18097 (setup code in data/demo/setup-code).
demo:
	@mkdir -p data/demo
	PK95ZEN_DEMO=1 PK95ZEN_NO_TLS=1 PK95ZEN_LISTEN=127.0.0.1:18097 PK95ZEN_DATA_DIR=data/demo \
		$(GO) run -ldflags "-X main.version=$(VERSION)" .

docker:
	docker buildx build --platform $(PLATFORMS) --build-arg VERSION=$(VERSION) -t $(IMAGE):$(VERSION) $(DOCKER_FLAGS) .

clean:
	rm -rf dist pk95zentrale
