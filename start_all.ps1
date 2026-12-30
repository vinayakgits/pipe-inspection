# Pipe Inspection - start everything. Run from this folder:
#     powershell -ExecutionPolicy Bypass -File .\start_all.ps1           # this PC only
#     powershell -ExecutionPolicy Bypass -File .\start_all.ps1 -Phone    # also starts the phone app: scan its QR code with Expo Go
# Each part opens in its own window; close the window to stop it. Docker Desktop must be running.
param([switch]$Phone)
$root = $PSScriptRoot
docker start redis vision-postgres | Out-Null

function Start-Window($title, $dir, $cmd) {
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$host.UI.RawUI.WindowTitle='$title'; Set-Location '$dir'; $cmd"
}
Start-Window "Pipe Inspection: sign-in :19151" "$root\app\api" "npm run start-auth"
Start-Window "Pipe Inspection: api :19152" "$root\app\api" "npm run start-api"
if ($Phone) {
    Start-Window "Pipe Inspection: website :19150" "$root\app\ui" "npm run dev -- --host 0.0.0.0"
    $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
    if (-not (Test-Path "$root\app\mobile\node_modules")) { Write-Host "First time only: installing the phone app's packages"; Push-Location "$root\app\mobile"; npm install; Pop-Location }
    # The PC can have more than one network address (Docker, WSL): give the phone the Wi-Fi one.
    Start-Window "Pipe Inspection: phone app :8081" "$root\app\mobile" "`$env:REACT_NATIVE_PACKAGER_HOSTNAME='$ip'; npm start"
    Write-Host "On the phone (same Wi-Fi): open Expo Go and scan the QR code in the 'phone app' window."
    Write-Host "Server address on its sign-in page: http://${ip}:19150"
} else {
    Start-Window "Pipe Inspection: website :19150" "$root\app\ui" "npm run dev"
}
Write-Host "On this PC open: http://localhost:19150  (the first start takes about 20 seconds)"
