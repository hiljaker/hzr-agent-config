# hzr-agent-config

Personal agent config yang bisa di-install dari GitHub di macOS, Linux, dan Windows.

Repo ini hanya menyimpan config, katalog metadata, dan satu skill milik sendiri. Skill pihak ketiga tidak pernah disalin ke repo; installer mengambilnya langsung dari repo sumber lewat `skills` CLI resmi.

## Isi yang dipasang

- **OpenCode (config penuh, hanya bila OpenCode dipilih):** `AGENTS.md`, `cli.json`, seed `opencode.jsonc`, 7 agent (`build`, `plan`, `ask`, `review`, `audit`, `research`, `debugger`), dan 4 command (`plan`, `review`, `explain`, `debug`).
- **Agent lain (skills saja):** 18 agent yang terdeteksi lewat folder config-nya.
- **160 skill default** (dapat dilepas per grup saat install):

| Grup | Sumber | Jumlah | Catatan |
| --- | --- | ---: | --- |
| `security` | cloudflare/security-audit-skill | 1 | `security-audit` |
| `react` | vercel-labs/agent-skills | 1 | `vercel-react-best-practices` |
| `tanstack` | DeckardGer/tanstack-agent-skills | 1 | `tanstack-query-best-practices` |
| `nestjs` | amirtaherkhani/nestjs-skills | 8 | `nestjs-*`; `update-docs` tidak diikutkan |
| `golang` | samber/cc-skills-golang | 46 | semua `golang-*` |
| `docker` | docker/skills | 11 | semua skill Docker |
| `bughunter` | elementalsouls/Claude-BugHunter | 88 | skill saja, bukan installer CLI-nya |
| `impeccable` | pbakaus/impeccable | 1 | `impeccable` |
| `docs` | anthropics/skills | 1 | `doc-coauthoring` |
| `copywriting` | coreyhaines31/marketingskills | 1 | `copywriting` |
| `e2e-devops` | milik repo ini | 1 | siklus DevOps end-to-end |

- **`codebase-memory-mcp` (opsional, default aktif bila OpenCode dipilih):** bila belum ada binary di PATH, binary resmi dipasang dengan `--skip-config` ke direktori khusus `~/.local/share/hzr-agent-config/bin` (atau `$XDG_DATA_HOME/hzr-agent-config/bin`), lalu didaftarkan lewat `opencode mcp add` dengan path absolut. Direktori khusus ini menghindari `~/.local/bin` yang group-writable (0775) ditolak oleh installer upstream.

Agent target yang dikenali: `opencode`, `claude-code`, `codex`, `cursor`, `gemini-cli`, `github-copilot`, `windsurf`, `cline`, `roo`, `amp`, `antigravity`, `antigravity-cli`, `droid`, `kiro-cli`, `openhands`, `qwen-code`, `kilo`, `augment`.

## Prasyarat

- Node.js **22.20+** (termasuk `npm`/`npx`)
- `git` (dipakai `skills` CLI untuk mengambil repo sumber)
- Koneksi internet ke GitHub, npm registry, dan skills.sh
- OpenCode v2 terpasang terpisah bila ingin memakai config penuhnya:
  `curl -fsSL https://opencode.ai/v2/install | bash`

## Install

macOS / Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.ps1 | iex
```

Keduanya interaktif bila ada terminal: checklist agent target (yang terdeteksi otomatis tercentang), checklist grup skill (semua tercentang), checkbox MCP (hanya jika OpenCode dipilih), lalu konfirmasi.

### Non-interaktif

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.sh | bash -s -- --agents opencode,claude-code --yes

# melepas grup tertentu
curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.sh | bash -s -- --agents opencode --yes --exclude bughunter,golang

# hanya lihat rencana, tanpa menulis atau mengunduh installer skill
curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.sh | bash -s -- --agents opencode --yes --dry-run
```

```powershell
# PowerShell dengan argumen: bungkus sebagai scriptblock
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.ps1))) `
  -Agents opencode,claude-code -Yes

# lepas grup
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.ps1))) `
  -Agents opencode -Yes -Exclude bughunter,golang
```

Dari clone lokal:

```bash
./install.sh --agents opencode --yes
./install.ps1 -Agents opencode -Yes
node scripts/install.mjs --list
```

Flag `install.mjs` / `install.sh`:

| Flag | Fungsi |
| --- | --- |
| `--agents LIST` | Agent target, dipisah koma |
| `--exclude LIST` | Grup skill yang tidak dipasang |
| `--yes`, `-y` | Non-interaktif; default semua agent terdeteksi + semua grup |
| `--dry-run` | Cetak rencana saja |
| `--list` | Tampilkan agent terdeteksi, katalog, dan status lingkungan |
| `--no-mcp`, `--with-mcp` | Matikan/paksa `codebase-memory-mcp` (hanya relevan bila OpenCode dipilih) |
| `--refresh-config` | Backup lalu ganti `opencode.jsonc` dengan seed repo |
| `--skip-audit` | Teruskan `--bypass-audit` ke `skills` CLI |
| `--help`, `-h` | Bantuan |

## Perilaku update dan file lokal

- Menjalankan ulang install akan memperbarui config OpenCode dan skill yang dikelola. File yang sudah ada di-backup sebelum ditimpa; backup ada di `~/.config/hzr-agent-config/backups/<timestamp>/`.
- `opencode.jsonc` adalah **seed**: dibuat hanya bila belum ada. Update tidak menimpanya kecuali dengan `--refresh-config`.
- State instalasi ada di `~/.config/hzr-agent-config/state.json`. Override lokasi dengan `HZR_STATE_DIR`.
- Skill eksternal dipasang ke penyimpanan kanonik `~/.agents/skills`; agent non-universal (mis. Claude Code) mendapat symlink/junction dari `skills` CLI. `e2e-devops` mengikuti pola yang sama.
- Menghapus centang grup saat install ulang **tidak** meng-uninstall skill yang sudah terpasang sebelumnya. Gunakan uninstall atau hapus manual.
- Sumber skill selalu mengikuti branch `main` masing-masing repo. Versi `skills` CLI dipin di `manifest.json` (`1.13.1`) agar perilakunya stabil.

## Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/uninstall.sh | bash -s -- --yes
```

```powershell
irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/uninstall.ps1 | iex
```

Yang dihapus: file OpenCode yang dikelola, skill eksternal yang tercatat di state (lewat `skills remove`), `e2e-devops`, registrasi `mcp.servers.codebase-memory-mcp` di `opencode.jsonc`, dan binary `codebase-memory-mcp` hanya jika sebelumnya tidak ada. Skill yang sudah ada sebelum install dan tertimpa akan dipulihkan dari backup. `opencode.jsonc` dan direktori backup tidak dihapus. Skill/file lain di luar state tidak disentuh.

## Doctor dan test

```bash
./doctor.sh          # atau: node scripts/doctor.mjs
./doctor.ps1         # PowerShell
node --test tests/unit.test.mjs
```

`doctor` memeriksa struktur repo, frontmatter agent/skill, konsistensi katalog, tidak adanya artefak skill pihak ketiga di repo, sintaks script, dan lingkungan runtime.

## Keamanan dan batas kepercayaan

- Repo ini tidak menyimpan kredensial. Autentikasi provider dilakukan lokal di OpenCode (mis. `/connect`).
- Installer menjalankan kode dari pihak ketiga: `npx skills@1.13.1`, repo skill sumber, dan installer resmi `codebase-memory-mcp`. Audit `skills` CLI dijalankan secara default; `--skip-audit` melewatinya.
- Sebagian skill berisi script yang dijalankan agent saat skill dipakai. Tinjau skill sebelum menggunakannya di lingkungan sensitif.
- Untuk `codebase-memory-mcp`, installer upstream hanya dipakai untuk memasang binary (`--skip-config --dir=<dir khusus>`); config, skill, hook, dan `AGENTS.md` milik CBM tidak ditulis.

## Struktur repo

```text
install.sh / install.ps1        bootstrap lokal/remote -> scripts/install.mjs
uninstall.sh / uninstall.ps1    bootstrap uninstall
doctor.sh / doctor.ps1          bootstrap doctor
scripts/                        core Node (install, uninstall, doctor, lib/)
catalog/                        agents.json, sources.json, mcp.json
agents/ commands/               config OpenCode
AGENTS.md cli.json opencode.jsonc
skills/e2e-devops/              skill milik sendiri
tests/                          unit test (node --test)
docs/architecture.md
```

Lihat [docs/architecture.md](docs/architecture.md) untuk keputusan desain, alur state/backup, dan batasannya.
