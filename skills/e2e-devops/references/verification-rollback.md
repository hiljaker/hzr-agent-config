# Verifikasi Pasca-Deploy dan Rollback

## Gate Pasca-Deploy

Setelah deploy, jalankan verifikasi berurutan sebelum menganggap rilis berhasil:

1. **Health endpoint** siap (`/health/ready` atau ekuivalen), versi yang berjalan sesuai commit yang diharapkan.
2. **Smoke test** jalur kritis: login/autentikasi, endpoint utama, alur pembayaran/transaksi bila ada.
3. **E2E kritis** (subset cepat dari suite e2e) terhadap environment yang baru di-deploy.
4. **Sinyal observability** selama jendela observasi (mis. 5-15 menit): error rate, latency p95/p99, saturasi CPU/memory, restart/OOM, panjang antrean.
5. **Log** tidak menunjukkan error baru yang tidak dikenal.

- Gate harus otomatis dan punya ambang jelas; jangan hanya "sudah dicek manual".
- Verifikasi memakai artifact/versi yang sama dengan yang di-deploy.
- Jika salah satu gate gagal, hentikan promosi dan jalankan rollback atau mitigasi.

## Migrasi yang Kompatibel Mundur

- Pola expand-contract:
  1. Expand: tambah kolom/tabel/index yang kompatibel dengan versi lama.
  2. Deploy kode yang menulis/membaca bentuk baru sambil tetap kompatibel dengan bentuk lama.
  3. Migrasi data bertahap dan terverifikasi.
  4. Contract: hapus bentuk lama setelah tidak ada versi lama yang berjalan.
- Jangan menggabungkan migrasi yang merusak (rename/drop) dengan deploy kode dalam satu langkah tanpa jendela rollback.
- Backup sebelum migrasi yang berisiko; uji restore, bukan hanya backup.
- Migrasi harus idempoten atau punya penanda versi yang jelas.

## Strategi Rilis

- **Rolling**: default untuk layanan stateless dengan probe dan kapasitas cadangan.
- **Blue/green**: butuh biaya ganda dan routing switch; rollback cepat dengan mengembalikan traffic.
- **Canary**: kirim sebagian traffic ke versi baru, pantau metric, naikkan bertahap atau hentikan.
- **Feature flag**: pisahkan deploy dari rilis fitur; rollback cukup mematikan flag jika desainnya aman (tidak ada perubahan skema yang merusak).
- Pilih strategi berdasarkan risiko perubahan dan kemampuan observability, bukan tren.

## Rollback

- Siapkan sebelum deploy: versi sebelumnya masih tersedia di registry, konfigurasi lama dapat diterapkan, dan langkah rollback tertulis.
- Rollback aplikasi:
  - Kubernetes: `kubectl rollout undo deployment/<name>` atau deploy image sebelumnya.
  - VM/Compose: deploy ulang tag sebelumnya dengan konfigurasi yang sesuai.
- Rollback tidak mengembalikan data yang sudah ditulis versi baru. Pastikan perubahan skema, format pesan antrean, cache, dan file storage kompatibel dengan versi lama, atau siapkan langkah koreksi data.
- Setelah rollback, verifikasi health, smoke test, dan metric sama seperti deploy.
- Catat waktu deteksi, waktu rollback, dan penyebab awal.

## Observability Minimum

- **Log**: terstruktur, membawa request/trace id, tanpa PII/secret; level error terpisah dari info.
- **Metric**: request rate, error rate, latency, saturasi resource, status dependency eksternal, dan metrik bisnis kritis.
- **Trace**: sampling yang cukup untuk menelusuri request lambat/gagal lintas service.
- **Alert**: berbasis gejala yang memengaruhi pengguna (error rate, latency, ketersediaan), dengan runbook; hindari alert berbasis penyebab yang bising.
- Dashboard dan alert harus mengikuti perubahan arsitektur; review berkala.

## Runbook Insiden Singkat

- Gejala dan dampak.
- Dashboard/log query untuk mengonfirmasi.
- Tindakan mitigasi cepat (rollback, matikan flag, scale, failover).
- Komunikasi status.
- Tindak lanjut: root cause, perbaikan permanen, uji regresi.
