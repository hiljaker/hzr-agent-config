# Containers dan Docker

## Dockerfile

- Multi-stage build: stage build untuk kompilasi, stage runtime minimal (distroless/alpine/slim sesuai kebutuhan).
- Pin base image ke versi spesifik atau digest; hindari `latest` untuk produksi.
- Jalankan sebagai user non-root; tetapkan `USER` setelah membuat user.
- Salin hanya artifact yang dibutuhkan ke stage runtime; jangan bawa source, test, cache package manager, atau `.git`.
- Gunakan `.dockerignore` untuk mengecilkan context dan mencegah `.env`/secret masuk image.
- Gabungkan perintah yang membangun layer stabil; urutkan dari yang paling jarang berubah.
- Tambahkan `HEALTHCHECK` bila platform tidak menyediakannya; pastikan sinyal berhenti (`SIGTERM`) ditangani dengan graceful shutdown.

```dockerfile
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

## Image dan Registry

- Satu image per commit; tag dengan commit SHA dan opsional tag yang dapat dibaca manusia. Jangan mengandalkan `latest`.
- Tandai provenance: label source revision, build time, dan versi aplikasi.
- Scan image (Trivy/Grype/Docker Scout) di CI; tentukan kebijakan fail untuk severity tinggi yang dapat dieksploitasi.
- Jangan menyimpan secret di layer build (`ARG`, `ENV`, `COPY .env`). Gunakan secret mount saat build hanya bila benar-benar perlu.
- Push hanya dari branch/ref yang diizinkan; gunakan registry dengan akses terbatas.

## Docker Compose

- Cocok untuk local development dan deployment kecil; jangan menganggapnya pengganti orkestrator production tanpa kebutuhan jelas.
- Definisikan `healthcheck`, `restart` policy, dan dependency dengan kondisi sehat (`depends_on: condition: service_healthy`).
- Gunakan named volume untuk data persisten; bind mount hanya untuk development.
- Pisahkan konfigurasi per environment lewat file override; jangan commit `.env` berisi secret.
- Batasi port yang diekspos ke host; gunakan network internal untuk komunikasi antar-service.

## Verifikasi

- `docker build` berhasil dari clean context (tanpa cache).
- Image berjalan sebagai non-root dan health check lulus.
- Ukuran image wajar; tidak ada secret di `docker history`.
- Aplikasi menangani `SIGTERM` dan selesai dalam grace period.

## Anti-pola

- `FROM ubuntu` besar tanpa kebutuhan, atau `latest` di production.
- Menjalankan sebagai root, atau mount Docker socket ke container aplikasi.
- `COPY . .` sebelum install dependency sehingga cache selalu invalid.
- Menyimpan secret di image atau argumen build.
- Compose production tanpa health check, volume, atau batas resource.
