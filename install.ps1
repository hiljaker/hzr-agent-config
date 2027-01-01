param(
    [string[]]$Agents,
    [string[]]$Exclude,
    [switch]$Yes,
    [switch]$DryRun,
    [switch]$List,
    [switch]$NoMcp,
    [switch]$WithMcp,
    [switch]$RefreshConfig,
    [switch]$SkipAudit,
    [switch]$Help
)

$ErrorActionPreference = 'Stop'
$Repository = if ($env:HZR_REPO) { $env:HZR_REPO } else { 'hiljaker/hzr-agent-config' }
$Ref = if ($env:HZR_REF) { $env:HZR_REF } else { 'main' }

function Show-Usage {
    @'
Usage (PowerShell, from file or scriptblock):
  .\install.ps1 [options]
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.ps1))) [options]

Options:
  -Agents opencode,claude-code   Agent target (comma separated)
  -Exclude golang,docker         Skill groups to skip
  -Yes                           Non-interactive defaults
  -DryRun                        Show plan without writing
  -List                          Show detected agents and catalog
  -NoMcp / -WithMcp              Toggle codebase-memory-mcp for OpenCode
  -RefreshConfig                 Backup and replace opencode.jsonc with repo seed
  -SkipAudit                     Pass --bypass-audit to skills CLI
  -Help                          Show this help

Simple interactive install:
  irm https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.ps1 | iex
'@ | Write-Host
}

function Assert-Node {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) {
        throw 'Node.js 22.20+ dibutuhkan. Pasang Node.js lalu jalankan ulang.'
    }
    & node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=20)?0:1)'
    if ($LASTEXITCODE -ne 0) {
        throw "Node.js $(& node --version) terlalu lama; butuh 22.20+."
    }
}

function Build-NodeArgs {
    $result = New-Object System.Collections.Generic.List[string]
    if ($Agents) { $result.Add('--agents'); $result.Add(($Agents -join ',')) }
    if ($Exclude) { $result.Add('--exclude'); $result.Add(($Exclude -join ',')) }
    if ($Yes) { $result.Add('--yes') }
    if ($DryRun) { $result.Add('--dry-run') }
    if ($List) { $result.Add('--list') }
    if ($NoMcp) { $result.Add('--no-mcp') }
    if ($WithMcp) { $result.Add('--with-mcp') }
    if ($RefreshConfig) { $result.Add('--refresh-config') }
    if ($SkipAudit) { $result.Add('--skip-audit') }
    return $result.ToArray()
}

if ($Help) {
    Show-Usage
    return
}

Assert-Node
$nodeArgs = Build-NodeArgs

if ($PSScriptRoot) {
    $localInstaller = Join-Path (Join-Path $PSScriptRoot 'scripts') 'install.mjs'
    if (Test-Path -LiteralPath $localInstaller -PathType Leaf) {
        & node $localInstaller @nodeArgs
        if ($LASTEXITCODE -ne 0) { throw "Installer gagal dengan exit code $LASTEXITCODE." }
        return
    }
}

if ($PSVersionTable.PSVersion.Major -lt 6) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$tmpRoot = Join-Path ([IO.Path]::GetTempPath()) ('hzr-agent-config-' + [Guid]::NewGuid().ToString('N'))
$zipPath = Join-Path $tmpRoot 'repository.zip'
try {
    New-Item -ItemType Directory -Force -Path $tmpRoot | Out-Null
    $url = "https://github.com/$Repository/archive/$Ref.zip"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zipPath
    Expand-Archive -LiteralPath $zipPath -DestinationPath $tmpRoot -Force

    $repoRoot = $null
    foreach ($directory in Get-ChildItem -Path $tmpRoot -Directory) {
        $candidate = Join-Path (Join-Path $directory.FullName 'scripts') 'install.mjs'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $repoRoot = $directory.FullName
            break
        }
    }
    if (-not $repoRoot) {
        throw 'Arsip repo tidak berisi scripts/install.mjs.'
    }

    $installer = Join-Path (Join-Path $repoRoot 'scripts') 'install.mjs'
    & node $installer @nodeArgs
    if ($LASTEXITCODE -ne 0) { throw "Installer gagal dengan exit code $LASTEXITCODE." }
}
finally {
    Remove-Item -LiteralPath $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
}
