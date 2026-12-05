param(
    [string[]] $Candidates = @('clip', 'pe', 'haar', 'yunet-new', 'yunet-old'),
    [string] $Suffix = '-serial',
    [switch] $StagedEnvironment
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$labVenv = Join-Path $PSScriptRoot '.venv'
$projectPython = Join-Path $repo 'codebase/.venv/Scripts/python.exe'
$labPython = Join-Path $labVenv 'Scripts/python.exe'
$localOrt = Join-Path $PSScriptRoot '../.venv/Lib/site-packages'
$worker = Join-Path $PSScriptRoot 'benchmark.py'
$liteResult = Join-Path $repo 'codebase/output/local-ai-review/tags-faces/lite.json'
if (-not $PSBoundParameters.ContainsKey('Candidates') -and (Test-Path -LiteralPath $liteResult)) {
    $Candidates += 'lite'
}
$savedPath = $env:PYTHONPATH
$savedEngine = $env:OPENCV_FORCE_DNN_ENGINE
$savedMpl = $env:MPLCONFIGDIR
try {
    foreach ($candidate in $Candidates) {
        $groups = @()
        $python = $labPython
        if ($candidate -like 'yunet-*') {
            $python = $projectPython
            $env:OPENCV_FORCE_DNN_ENGINE = '4'
        } elseif ($StagedEnvironment) {
            $python = $projectPython
            switch ($candidate) {
                'clip' { $groups = @((Join-Path $labVenv 'token-only'), $localOrt) }
                'pe' { $groups = @('torch-runtime','pe-deps','glue','token-only','Lib/site-packages') | ForEach-Object { Join-Path $labVenv $_ } }
                'haar' { $groups = @(Join-Path $labVenv 'lean') }
                'lite' { $groups = @('mediapipe-deps','plot-glue','glue','pe-deps') | ForEach-Object { Join-Path $labVenv $_ } }
                default { throw "Unknown candidate: $candidate" }
            }
        }
        $env:PYTHONPATH = ($groups | ForEach-Object { (Resolve-Path $_).Path }) -join [IO.Path]::PathSeparator
        $env:MPLCONFIGDIR = Join-Path $labVenv 'mpl-cache'
        & $python -B $worker $candidate "--result-suffix=$Suffix" --serial-timing
        if ($LASTEXITCODE -ne 0) { throw "$candidate exited with code $LASTEXITCODE" }
    }
} finally {
    $env:PYTHONPATH = $savedPath
    $env:OPENCV_FORCE_DNN_ENGINE = $savedEngine
    $env:MPLCONFIGDIR = $savedMpl
}
