PREFIX ?= $(HOME)/.local
BINDIR ?= $(PREFIX)/bin
GO ?= go

.PHONY: build install vsix
build:
	$(GO) build -trimpath -o bin/prism-review ./cmd/prism-review

install: build
	mkdir -p "$(DESTDIR)$(BINDIR)"
	install -m 755 bin/prism-review "$(DESTDIR)$(BINDIR)/prism-review"

vsix:
	sh scripts/package-vsix.sh
