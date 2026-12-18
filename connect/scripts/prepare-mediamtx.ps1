$ErrorActionPreference = 'Stop'

$version = 'v1.22.1'
$archiveName = "mediamtx_${version}_windows_amd64.zip"
$expectedHash = '6E089BAB90E6BC95AC1493665935C27C6F0C317DF085785F14ED704C366B80A2'
$expectedBinaryHash = 'EA4990B3082AC4FEF9C1ACA21F4DA1933DE9EF1816412C71F9C79812EBED2C7E'
$destination = Join-Path $PSScriptRoot '..\src-tauri\binaries'
$binary = Join-Path $destination 'mediamtx.exe'
$license = Join-Path $destination 'LICENSE'

function Get-Sha256([string] $path) {
    $stream = [System.IO.File]::OpenRead($path)
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
        return [System.BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '')
    } finally {
        $sha256.Dispose()
        $stream.Dispose()
    }
}

if ((Test-Path -LiteralPath $binary) -and (Test-Path -LiteralPath $license) -and
    (Get-Sha256 $binary) -eq $expectedBinaryHash) {
    exit 0
}
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) ("batchlogg-mediamtx-" + [guid]::NewGuid().ToString())
$created = $false

try {
    New-Item -ItemType Directory -Path $temporary | Out-Null
    $created = $true
    $archive = Join-Path $temporary $archiveName
    Invoke-WebRequest -Uri "https://github.com/bluenviron/mediamtx/releases/download/$version/$archiveName" -OutFile $archive
    if ((Get-Sha256 $archive) -ne $expectedHash) {
        throw 'MediaMTX archive failed its integrity check.'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $temporary)
    if ((Get-Sha256 (Join-Path $temporary 'mediamtx.exe')) -ne $expectedBinaryHash) {
        throw 'MediaMTX executable failed its integrity check.'
    }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $temporary 'mediamtx.exe') -Destination (Join-Path $destination 'mediamtx.exe') -Force
    Copy-Item -LiteralPath (Join-Path $temporary 'LICENSE') -Destination (Join-Path $destination 'LICENSE') -Force
} finally {
    if ($created -and (Test-Path -LiteralPath $temporary)) {
        Remove-Item -LiteralPath $temporary -Recurse -Force
    }
}
