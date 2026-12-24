# PRism's review workspace and command line tool in one small image. See "Run PRism with Docker" in README.md.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /prism-review ./cmd/prism-review

# Nothing but the program and the certificates it needs for HTTPS: no shell, no package manager, no root.
FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /prism-review /prism-review
COPY LICENSE /
USER 65532:65532
# Inside the container it must listen on every address. Publish the port to 127.0.0.1 only, because there is no sign-in.
ENV PRISM_LISTEN=0.0.0.0:8080
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=3s CMD ["/prism-review", "serve", "--check"]
ENTRYPOINT ["/prism-review"]
CMD ["serve"]
