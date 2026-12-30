param([int]$Port = 8765)

$ErrorActionPreference = 'Stop'
$app = Join-Path $PSScriptRoot 'server.py'
$runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue |
    Sort-Object Version -Descending |
    Select-Object -First 1

if ($runtime) {
    $bundledPython = Join-Path $runtime.InstallLocation 'dependencies/python/python.exe'
    if (Test-Path -LiteralPath $bundledPython) {
        & $bundledPython $app --port $Port
        exit $LASTEXITCODE
    }
}

& python $app --port $Port
exit $LASTEXITCODE
