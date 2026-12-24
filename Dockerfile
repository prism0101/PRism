FROM --platform=$BUILDPLATFORM golang:1.25-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY internal/ internal/
COPY web/embed.go web/workspace.html web/
COPY cmd/prism-local/ cmd/prism-local/
COPY cmd/prism-review/ cmd/prism-review/
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -buildvcs=false -trimpath -ldflags="-s -w" -o /out/ ./cmd/prism-local ./cmd/prism-review

FROM scratch
LABEL org.opencontainers.image.source="https://github.com/sredeepak/PRism"
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/ /usr/local/bin/
COPY LICENSE /LICENSE
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=3s --retries=3 CMD ["/usr/local/bin/prism-local","-healthcheck"]
ENTRYPOINT ["/usr/local/bin/prism-local"]
CMD ["-listen",":8080"]
