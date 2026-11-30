FROM node:26-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM golang:1.26-alpine AS server
WORKDIR /src
COPY backend/go.mod ./
COPY backend/*.go ./
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server .

FROM scratch
COPY --from=server /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=server /server /server
COPY --from=server /usr/local/go/LICENSE /licenses/Go-LICENSE
COPY --from=web /app/dist /app/static
USER 65532:65532
ENV LISTEN_ADDR=:8081 STATIC_DIR=/app/static
EXPOSE 8081
ENTRYPOINT ["/server"]
