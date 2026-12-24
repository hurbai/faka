.PHONY: dev-backend build-frontend build build-linux test vet tidy clean

BINARY ?= faka
LDFLAGS := -s -w

dev-backend:
	FAKA_ENABLE_MOCK_PAY=true go run ./cmd/faka

build-frontend:
	cd web && npm ci && npm run build

build: build-frontend
	CGO_ENABLED=0 go build -tags embed -ldflags "$(LDFLAGS)" -o bin/$(BINARY) ./cmd/faka

build-linux: build-frontend
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -tags embed -ldflags "$(LDFLAGS)" -o bin/$(BINARY)-linux-amd64 ./cmd/faka

test:
	go test -v ./...

vet:
	go vet ./...

tidy:
	go mod tidy

clean:
	rm -rf bin/ web/dist/
