# Terraform dan Infrastructure as Code

## Struktur

- Satu state per batas blast radius (mis. network, data, aplikasi, per environment); jangan satu state raksasa untuk semua.
- Remote backend dengan state locking (object storage + lock table atau backend yang mendukung locking). Jangan commit state atau file `.tfstate`/`.tfplan`.
- Pisahkan module yang benar-benar dipakai ulang; jangan abstraksi semua hal sebelum ada kebutuhan nyata.
- Pin versi Terraform dan provider di `required_version`/`required_providers`; commit lock file `.terraform.lock.hcl`.
- Variabel untuk hal yang berubah antar environment; hindari nilai environment hardcoded di module.

## Alur Kerja

1. `terraform fmt -check` dan validasi.
2. `terraform plan -out plan.tfplan` di CI pada PR; simpan/simpan ringkasan plan sebagai artifact.
3. Review plan: resource baru, diubah, diganti, dihapus. Resource yang di-replace atau dihapus harus disetujui eksplisit.
4. `terraform apply plan.tfplan` hanya pada branch utama/environment yang diizinkan, dengan approval.
5. Verifikasi output dan kesehatan resource; jangan menganggap `apply` sukses berarti aplikasi sehat.

- Jangan menjalankan `apply` otomatis tanpa review untuk production.
- Gunakan `-target` hanya untuk keadaan darurat yang dijelaskan; hindari sebagai kebiasaan.
- `terraform plan` di CI harus memakai kredensial read-only untuk plan, dan write hanya pada job apply yang terlindungi.

## Drift dan Perubahan

- Jadwalkan `terraform plan` berkala untuk mendeteksi drift.
- Perubahan manual di console harus direkonsiliasi ke kode; jangan dibiarkan tanpa catatan.
- Import resource yang sudah ada ke state dengan hati-hati, bukan menghapus dan membuat ulang.
- Untuk rename/refactor, gunakan `moved` block agar state tidak merusak resource.

## Secrets dan State

- State dapat memuat nilai sensitif; enkripsi backend dan batasi akses.
- Tandai variable/output sensitif; jangan tampilkan di log.
- Simpan secret di secret manager dan referensikan lewat data source/secret injection; jangan di `tfvars` yang di-commit.
- `terraform output -json` dapat memuat nilai sensitif; perlakukan sebagai rahasia.

## Kriteria Selesai

- `fmt`/`validate` lulus; plan direview dan tersimpan.
- Tidak ada perubahan di luar scope PR.
- Tidak ada penghapusan/ganti resource production tanpa approval eksplisit.
- State remote terkunci dan terenkripsi; lock file di-commit.

## Anti-pola

- Menjalankan `apply` langsung dari laptop ke production tanpa plan yang direview.
- State di repository Git atau tanpa locking.
- Provider/version tidak dipin.
- Module berlebihan untuk satu pemakaian.
- Mengabaikan drift atau perubahan manual.
