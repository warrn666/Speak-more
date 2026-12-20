$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/../.."
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$setup = "$PWD/dist/SpeakMore-$version-x64-setup.exe"
$app = Join-Path $env:LOCALAPPDATA 'Programs/SpeakMore'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'SpeakMore.lnk'

function Invoke-Setup($file) {
    $process = Start-Process -FilePath $file -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$file exited with $($process.ExitCode)" }
}

if ((Test-Path $app) -or (Test-Path $shortcut)) { throw 'Smoke requires a clean user profile' }
Invoke-Setup $setup
try {
    if (!(Test-Path $shortcut)) { throw "Missing $shortcut" }
    node scripts/dev/installer-smoke.mjs $app
    if ($LASTEXITCODE -ne 0) { throw 'Installed CLI smoke failed' }
} finally {
    Invoke-Setup "$app/unins000.exe"
}
if ((Test-Path "$app/node.exe") -or (Test-Path $shortcut)) { throw 'Uninstall failed' }
