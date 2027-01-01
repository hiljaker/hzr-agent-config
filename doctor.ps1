$ErrorActionPreference = 'Stop'
$Repository = if ($env:HZR_REPO) { $env:HZR_REPO } else { 'hiljaker/hzr-agent-config' }
$Ref = if ($env:HZR_REF) { $env:HZR_REF } else { 'main' }

function Assert-Node {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Node.js 22.20+ dibutuhkan.' }
    & node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=20)?0:1)'
    if ($LASTEXITCODE -ne 0) { throw 'Node.js terlalu lama; butuh 22.20+.' }
}

Assert-Node

if ($PSScriptRoot) {
    $localScript = Join-Path (Join-Path $PSScriptRoot 'scripts') 'doctor.mjs'
    if (Test-Path -LiteralPath $localScript -PathType Leaf) {
        & node $localScript
        if ($LASTEXITCODE -ne 0) { throw "Doctor gagal dengan exit code $LASTEXITCODE." }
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
        $candidate = Join-Path (Join-Path $directory.FullName 'scripts') 'doctor.mjs'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $repoRoot = $directory.FullName
            break
        }
    }
    if (-not $repoRoot) { throw 'Arsip repo tidak berisi scripts/doctor.mjs.' }

    $script = Join-Path (Join-Path $repoRoot 'scripts') 'doctor.mjs'
    & node $script
    if ($LASTEXITCODE -ne 0) { throw "Doctor gagal dengan exit code $LASTEXITCODE." }
}
finally {
    Remove-Item -LiteralPath $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
}
