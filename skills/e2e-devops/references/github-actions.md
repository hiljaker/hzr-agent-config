# GitHub Actions

## Struktur yang Sehat

- Satu workflow per tujuan (CI, deploy staging, deploy production, infra plan) atau satu workflow dengan job terpisah dan `needs` yang jelas.
- Trigger eksplisit: `pull_request`, `push` ke branch utama, `workflow_dispatch` untuk deploy manual. Hindari trigger yang tidak disengaja.
- `permissions` minimal di level workflow, lalu longgarkan per job hanya bila perlu.
- Pisahkan job validasi (tanpa kredensial) dari job deploy (butuh environment dan approval).
- Gunakan `concurrency` agar push beruntun tidak menjalankan deploy bersamaan; batalkan run lama untuk PR, jangan batalkan deploy production yang sedang berjalan tanpa alasan.

## Pola Job Umum

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
```

- Pin action pihak ketiga ke tag versi mayor atau commit SHA untuk supply chain yang lebih ketat. Jangan memakai `@master`.
- Gunakan `npm ci`/lockfile, bukan install tanpa lock.
- Matrix hanya untuk kombinasi yang benar-benar perlu diuji; jangan melipatgandakan biaya tanpa tujuan.
- Cache dependency berdasarkan file lock; jangan cache `node_modules` mentah atau `.env`.
- `fail-fast: false` jika semua kombinasi perlu hasilnya; default `true` untuk umpan balik cepat.

## Deploy

- Gunakan environment (`environment: production`) dengan required reviewers dan proteksi branch.
- Gunakan OIDC ke cloud provider daripada menyimpan kredensial statis jangka panjang.
- Deploy artifact/image yang sudah dibangun dan diuji di job sebelumnya; teruskan versi lewat output job atau metadata artifact.
- Contoh ringkas:

```yaml
  deploy:
    needs: [test, build]
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: production
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
      - run: ./scripts/deploy.sh "${{ github.sha }}"
```

- Hindari interpolasi langsung input pengguna ke `run:` (`${{ github.event... }}`); gunakan variabel environment dan quoting.
- Approval dan proteksi environment adalah kontrol utama; jangan mengandalkan `if` saja.

## Supply Chain dan Keamanan

- Batasi `GITHUB_TOKEN` dengan `permissions` minimal.
- Jangan mencetak secrets; ingat `set -x`/logging dapat membocorkan nilai.
- Untuk PR dari fork, jangan berikan secrets; gunakan `pull_request` bukan `pull_request_target` kecuali benar-benar paham risikonya.
- Audit dependency action (Dependabot/Renovate) dan pin versi.

## Kriteria Selesai

- Workflow lolos di PR dan branch utama.
- Deploy production hanya berjalan dari branch yang diizinkan, dengan approval.
- Versi yang di-deploy dapat dilacak ke commit SHA.
- Tidak ada secret hardcoded; permission minimal.
