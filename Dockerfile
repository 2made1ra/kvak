FROM node:24-slim AS frontend
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json vite.config.ts ./
COPY resources ./resources
ARG REVERB_PUBLIC_KEY
ARG VITE_REVERB_PORT=80
RUN test -n "$REVERB_PUBLIC_KEY" \
    && VITE_REVERB_APP_KEY="$REVERB_PUBLIC_KEY" VITE_ENABLE_DEMO_ACCESS=false npm run build

FROM golang:1.27-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -o /out/kvak .

FROM alpine:3.23
WORKDIR /app
RUN addgroup -S -g 10001 kvak \
    && adduser -S -D -H -u 10001 -G kvak kvak \
    && mkdir storage \
    && chown kvak:kvak storage

COPY --from=backend /out/kvak /app/kvak
COPY --from=frontend /src/public/build /app/public/build
USER kvak
ENTRYPOINT ["/app/kvak"]
CMD ["serve"]
