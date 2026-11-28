$ErrorActionPreference = "Stop"

function Require-Command([string]$Name, [string]$InstallHint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name não foi encontrado. $InstallHint"
    }
}

Require-Command "node" "Instale Node.js 22 ou superior."
Require-Command "npm" "Instale Node.js 22 ou superior."
Require-Command "rustc" "Instale Rust stable MSVC pelo rustup."
Require-Command "cargo" "Instale Rust stable MSVC pelo rustup."

$nodeMajor = [int]((node --version).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 22) {
    throw "Node.js 22 ou superior é obrigatório. Versão encontrada: $(node --version)"
}

Write-Host "[1/5] Instalando dependências do frontend..." -ForegroundColor Cyan
npm install

Write-Host "[2/5] Verificando TypeScript..." -ForegroundColor Cyan
npm run check

Write-Host "[3/5] Executando testes..." -ForegroundColor Cyan
npm test

Write-Host "[4/5] Executando testes Rust..." -ForegroundColor Cyan
cargo test --manifest-path src-tauri/Cargo.toml

Write-Host "[5/5] Compilando instalador NSIS..." -ForegroundColor Cyan
npm run build:windows

$bundleDirectory = Join-Path $PSScriptRoot "../src-tauri/target/release/bundle/nsis"
$installer = Get-ChildItem -Path $bundleDirectory -Filter "*.exe" | Select-Object -First 1
if (-not $installer) {
    throw "Build terminou sem encontrar o instalador em $bundleDirectory"
}

$hash = (Get-FileHash -Path $installer.FullName -Algorithm SHA256).Hash.ToLower()
Write-Host "Build concluído." -ForegroundColor Green
Write-Host "Instalador: $($installer.FullName)"
Write-Host "SHA-256: $hash"
