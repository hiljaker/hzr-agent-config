---
name: e2e-devops
description: Panduan siklus DevOps end-to-end dari commit sampai production. Gunakan saat merancang atau meninjau CI/CD pipeline, build dan container image, deployment (VM, Docker, Kubernetes), infrastructure as code (Terraform), verifikasi pasca-deploy, observability, atau rollback. Mencakup contoh GitHub Actions, Docker, Kubernetes, dan Terraform secara tool-agnostic.
---

# E2E DevOps

Skill ini adalah indeks dan alur kerja. Muat file `references/` hanya untuk bagian yang relevan dengan task.

## Kapan Memuat

- Menulis atau meninjau workflow CI/CD (GitHub Actions atau lainnya).
- Membuat Dockerfile, Compose, atau strategi build/publish image.
- Mengelola environment dengan Terraform atau IaC lain.
- Merancang deployment, release, smoke test, dan rollback.
- Menyusun observability dan runbook insiden untuk aplikasi yang baru di-deploy.
- Bukan untuk: arsitektur aplikasi murni, review kode fitur, atau tuning database. Pakai skill stack/baseline untuk itu.

## Referensi

| File | Isi |
| --- | --- |
| `references/github-actions.md` | Struktur workflow, caching, matrix, OIDC, environment, concurrency, supply chain |
| `references/containers.md` | Multi-stage build, keamanan image, tagging, registry, Compose |
| `references/kubernetes.md` | Deployment, probes, resource, migrasi, rollout, HPA/PDB |
| `references/terraform.md` | State, module, plan/apply, drift, secrets, review perubahan infra |
| `references/verification-rollback.md` | Smoke/e2e gate, migrasi kompatibel, feature flag, rollback, observability |

## Alur Kerja

### 1. Inventaris sebelum mengubah

Kumpulkan fakta minimum:

- Bahasa, runtime, package manager, perintah build/test/lint yang sudah ada.
- Target deploy: VM, Docker/Compose, Kubernetes, serverless, atau platform lain.
- Environment: local, preview/staging, production; siapa yang boleh deploy.
- Data: database, migrasi, bucket, layanan eksternal, dan apakah rollback aman.
- Batasan: biaya, waktu build, kepatuhan, secrets yang sudah dikelola di mana.
- Status saat ini: pipeline apa yang sudah ada, di mana gagal, dan metric keberhasilan.

Jangan mengarang konfigurasi cloud atau nama resource. Jika informasinya tidak ada, tanyakan atau tandai sebagai asumsi.

### 2. Rancang pipeline sebagai tahapan dengan gate

Urutan umum:

1. **Validasi cepat** (lint, typecheck, unit test) tanpa kredensial cloud.
2. **Build** artifact/image sekali per commit; publish dengan tag immutable (commit SHA).
3. **Test terintegrasi** terhadap artifact yang sama yang akan di-deploy.
4. **Provision/refresh infrastructure** (jika ada) lewat plan yang direview, lalu apply terkontrol.
5. **Deploy** ke environment dengan strategi yang sesuai risiko.
6. **Verifikasi pasca-deploy**: health check, smoke test, e2e kritis, cek metric/error rate.
7. **Promote atau rollback**: lanjutkan hanya jika gate lulus; rollback otomatis bila sinyal kesehatan memburuk.

Aturan desain:

- Satu commit menghasilkan satu artifact yang dipromosikan antar environment; jangan build ulang per environment.
- Gate harus deterministik dan cepat gagal. Jangan menunggu test mahal sebelum validasi murah.
- Secret tidak pernah ditulis di workflow, Dockerfile, state Terraform, atau log. Gunakan secret manager/OIDC.
- Workflow production memakai environment protection/approval dan concurrency lock agar deploy tidak balapan.
- Perubahan pipeline dan perubahan infrastruktur diperlakukan sebagai perubahan kode: review, kecil, dapat di-revert.

### 3. Terapkan bertahap

- Mulai dari pipeline terpendek yang memberi umpan balik: lint + test + build.
- Tambahkan gate deploy dan verifikasi sebelum menambah otomatisasi lanjutan.
- Untuk perubahan yang menyentuh production, siapkan rollback sebelum deploy.
- Jangan mengubah lebih dari satu dimensi sekaligus (mis. pindah CI dan ganti orkestrator dalam satu langkah).

### 4. Verifikasi hasil

Bukti minimum yang harus dilaporkan:

- Perintah lokal yang dijalankan dan hasilnya.
- Pipeline/run yang berhasil (atau alasan tidak bisa dijalankan).
- Untuk deploy: health check/smoke test lulus, versi yang aktif terverifikasi, dan tidak ada lonjakan error.
- Untuk IaC: `plan` yang direview, hasil `apply`, dan output yang relevan.
- Untuk rollback: langkah yang diuji dan waktu pemulihan yang terukur bila memungkinkan.

Jika verifikasi tidak bisa dilakukan, katakan secara eksplisit apa yang belum terverifikasi dan risikonya.

### 5. Rollback dan operasi

- Ketahui cara kembali ke versi sebelumnya untuk aplikasi, konfigurasi, dan skema database.
- Migrasi database harus kompatibel mundur (expand-contract) atau punya rencana pemulihan yang teruji.
- Rollback bukan hanya deploy versi lama: pertimbangkan feature flag, antrean, cache, dan data yang sudah ditulis versi baru.
- Catat runbook singkat: gejala, query log/metric, langkah mitigasi, kontak/escalation.

## Checklist Cepat

- [ ] Build menghasilkan artifact immutable yang sama untuk semua environment.
- [ ] Test/gate gagal menahan deploy; tidak ada bypass diam-diam.
- [ ] Secret tidak muncul di kode, image, state, atau log.
- [ ] Deploy production butuh approval/proteksi environment.
- [ ] Health check, smoke test, dan rollback sudah ada sebelum deploy pertama.
- [ ] Migrasi database kompatibel dengan versi yang sedang berjalan.
- [ ] Log, metric, dan trace cukup untuk mendeteksi kegagalan pasca-deploy.
- [ ] Izin pipeline mengikuti least privilege; kredensial jangka panjang dihindari.

## Anti-pola

- Build ulang image berbeda untuk staging dan production.
- Menggunakan tag `latest` sebagai satu-satunya versi yang di-deploy.
- Menjalankan migrasi otomatis tanpa backup/rencana rollback di production.
- Menyimpan secret di repository, Dockerfile, atau state Terraform plaintext.
- Deploy tanpa health check atau tanpa cara kembali.
- Pipeline monolitik yang menjalankan semua hal di setiap push tanpa gate yang jelas.
- Menambah retry/timeout tanpa memahami penyebab kegagalan.

## Batas dengan Skill Lain

- Keamanan kode/aplikasi: `security-audit`.
- Docker dan container: skill `docker-*` bila terpasang, atau `references/containers.md`.
- NestJS/Go/React: skill stack masing-masing untuk kode aplikasi; skill ini untuk pipeline dan operasinya.
