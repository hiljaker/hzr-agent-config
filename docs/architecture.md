# Architecture

## Prinsip

1. Repo adalah sumber kebenaran untuk config dan katalog. Skill pihak ketiga tidak pernah di-vendor.
2. `install.sh` / `install.ps1` hanyalah bootstrap tipis: unduh arsip repo bila dipanggil remote, lalu jalankan core Node di `scripts/`.
3. Semua logika lintas platform ada di Node ESM tanpa dependency npm eksternal. Node 22.20+ sudah menjadi prasyarat `skills` CLI.
4. Default menguntungkan pengguna: semua grup skill tercentang, agent yang terdeteksi tercentang, MCP aktif bila OpenCode dipilih.
5. Setiap perubahan file pengguna yang tertimpa dicatat dan dapat dipulihkan.

## Komponen

| Path | Tanggung jawab |
| --- | --- |
| `scripts/install.mjs` | CLI install: argumen, checklist, preflight, orkestrasi, ringkasan |
| `scripts/uninstall.mjs` | Menghapus yang tercatat di state, memulihkan backup |
| `scripts/doctor.mjs` | Validasi repo dan runtime |
| `scripts/lib/args.mjs` | Parser argumen |
| `scripts/lib/agents.mjs` | Deteksi agent dan direktori skill |
| `scripts/lib/catalog.mjs` | Katalog sumber, selector glob, parser output `skills --list` |
| `scripts/lib/skills.mjs` | Resolusi nama skill, install/remove via `npx skills`, skill lokal |
| `scripts/lib/opencode.mjs` | Copy config OpenCode terkelola dan seed |
| `scripts/lib/mcp.mjs` | Install binary CBM, registrasi MCP, pembersihan |
| `scripts/lib/jsonc.mjs` | Parser JSONC berbasis offset untuk menghapus satu member tanpa menulis ulang komentar |
| `scripts/lib/state.mjs` | State JSON, backup/collision store, restore |
| `scripts/lib/ui.mjs` | Checklist TTY lintas platform, konfirmasi, logging |
| `scripts/lib/runtime.mjs` | Cek versi Node |

## Alur install

1. Parse argumen, cek Node >= 22.20.
2. Pilih agent: `--agents`, atau checklist (default terdeteksi), atau semua yang terdeteksi dengan `--yes`.
3. Pilih grup skill: checklist semua tercentang; `--exclude` meng-uncheck; `--yes` memakai default.
4. Pilih MCP bila OpenCode dipilih (default aktif).
5. `--dry-run` berhenti setelah ringkasan.
6. Preflight (sebelum menulis apa pun):
   - `npx` dan `git` tersedia bila ada grup `skills-cli`.
   - Untuk tiap sumber: `npx -y skills@<version> add <repo> --list` untuk mendapatkan nama skill, lalu filter berdasarkan selector (`*`, `nestjs-*`, nama persis). Jumlah yang berbeda dari `expected` hanya menjadi peringatan.
   - Kegagalan di sini membatalkan seluruh install tanpa menulis file.
7. Install:
   - OpenCode: backup file terkelola yang bukan milik kita, salin file repo, seed `opencode.jsonc` hanya bila belum ada. File yang sebelumnya sudah dikelola ditimpa tanpa backup baru.
   - Skill eksternal: backup target yang akan tertimpa (kanonik dan agent non-universal terpilih), lalu satu panggilan `skills add <repo> --skill <selector> -g -a ... -y --no-telemetry`. Setelah sukses, verifikasi `SKILL.md` ada untuk tiap nama dan pastikan link agent non-universal ada.
   - Skill lokal `e2e-devops`: backup target, salin ke `~/.agents/skills/e2e-devops`, lalu symlink/junction (fallback copy) ke agent non-universal.
   - MCP: bila belum ada binary yang ditemukan (PATH, lalu `~/.local/share/hzr-agent-config/bin` atau `$XDG_DATA_HOME/hzr-agent-config/bin`, lalu lokasi legacy), unduh installer resmi, siapkan direktori khusus tersebut (mode 0755), jalankan dengan `--skip-config --dir=<direktori>`, cari binary, lalu `opencode mcp add <name> --global -- <binary>` (path absolut) bila belum terdaftar. Direktori khusus menghindari penolakan installer upstream saat `~/.local/bin` group-writable (0775).
8. Simpan state dan cetak ringkasan. Kegagalan sebagian tidak membatalkan bagian yang sudah sukses; exit code 1.

## State

Lokasi default: `~/.config/hzr-agent-config/state.json` (atau `$XDG_CONFIG_HOME/hzr-agent-config`, atau `$HZR_STATE_DIR`).

```jsonc
{
  "schemaVersion": 1,
  "repository": "hiljaker/hzr-agent-config",
  "opencode": {
    "configDir": "...",
    "files": ["AGENTS.md", "cli.json", "agents/build.md", "..."],
    "seed": { "path": "...", "createdByUs": true, "lastRefreshedAt": null }
  },
  "mcp": {
    "name": "codebase-memory-mcp",
    "binaryPath": "...",
    "preExistingBinary": false,
    "installedByUs": true,
    "registeredByUs": true,
    "configFile": "..."
  },
  "skills": {
    "security-audit": {
      "sourceId": "security",
      "origin": "skills-cli",
      "agents": ["opencode", "claude-code"],
      "targets": ["/home/u/.agents/skills/security-audit", "/home/u/.claude/skills/security-audit"]
    },
    "e2e-devops": { "origin": "local", "agents": ["opencode"], "targets": ["..."] }
  },
  "collisions": [
    { "path": "/home/u/.config/opencode/AGENTS.md", "backup": "backups/<ts>/files/<hash>/AGENTS.md", "kind": "opencode", "name": "AGENTS.md" }
  ],
  "backups": [ { "id": "<ts>", "path": "backups/<ts>", "createdAt": "..." } ]
}
```

- `targets` dan `agents` di-union saat install ulang, sehingga agent yang pernah dipasang tetap tercatat untuk uninstall.
- Backup hanya dibuat untuk path yang belum dimiliki installer. Update rutin tidak menumpuk backup.
- State ditulis atomik (file sementara lalu rename) dan dimuat ulang dengan aman; state korup dipindahkan ke `state.json.corrupt-<timestamp>`.

## Collision dan restore

- Sebelum menimpa file/skill yang bukan milik installer, path dipindahkan ke `backups/<timestamp>/files/<hash>/<basename>` dan dicatat di `collisions`.
- Saat uninstall, setelah file/skill milik installer dihapus:
  - jika path kosong, backup dipulihkan;
  - jika path masih terisi (mis. kanonik masih dipakai agent lain), backup dibiarkan dan pengguna diberi tahu.
- `opencode.jsonc` tidak pernah dipulihkan/dihapus oleh uninstall karena merupakan config machine-local. Backup hasil `--refresh-config` disimpan di `backups/<ts>/seed/opencode.jsonc`.

## Uninstall skill eksternal

- `skills remove <batch> -g -y -a <agent...>` dijalankan per kelompok agent yang sama, maksimal 40 nama per panggilan (batas command line Windows).
- `skills` CLI yang membersihkan symlink/junction dan lock; kanonik hanya dihapus bila tidak dipakai agent lain.
- `e2e-devops` tidak ada di lock `skills`, jadi dihapus manual berdasarkan `targets`.

## Batasan yang diketahui

- Menghapus centang grup saat install ulang tidak menghapus skill yang sudah terpasang; uninstall menghapus semuanya.
- Jika pengguna kemudian memasang skill yang sama untuk agent lain lewat `skills` CLI, uninstall dapat mempertahankan kanonik; backup collision untuk path itu tidak dipulihkan otomatis.
- Lock global `skills` (`~/.agents/.skill-lock.json`) tidak dipulihkan untuk skill yang sebelumnya sudah ada dan tertimpa.
- `opencode mcp remove` tidak ada di OpenCode v2; uninstall menghapus member `mcp.servers.<name>` dari `opencode.jsonc` memakai parser JSONC kecil yang mempertahankan komentar.
- Binary CBM yang sebelumnya sudah ada tidak dihapus/di-update.
- Installer upstream `codebase-memory-mcp` menolak direktori install yang group/world-writable; karena itu CBM yang dipasang installer ini diletakkan di `~/.local/share/hzr-agent-config/bin` (atau `$XDG_DATA_HOME/hzr-agent-config/bin`) dengan mode 0755, bukan di `~/.local/bin`. Binary di lokasi lama tetap dideteksi bila sudah ada.
- Bootstrap remote mengandalkan `curl`/`tar` (Unix) atau `Invoke-WebRequest`/`Expand-Archive` (Windows). `install.sh` membutuhkan bash 3.2+ (macOS default) dan tidak memakai fitur bash 4.
- `scripts/install.ps1` dan skrip PowerShell lain ditulis untuk PowerShell 5.1+ dan PowerShell 7+, tetapi verifikasi otomatis di CI bergantung pada runner Windows.
