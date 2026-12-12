# Downloads yt-dlp.exe and ffmpeg.exe into .\bin (no system-wide install).
# Run:  powershell -ExecutionPolicy Bypass -File setup.ps1
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$bin = Join-Path $PSScriptRoot 'bin'
New-Item -ItemType Directory -Force $bin | Out-Null

$ytdlp = Join-Path $bin 'yt-dlp.exe'
if (Test-Path $ytdlp) {
    Write-Host 'yt-dlp present - updating...'
    & $ytdlp -U
} else {
    Write-Host 'Downloading yt-dlp...'
    Invoke-WebRequest 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile $ytdlp
}

$ffmpeg = Join-Path $bin 'ffmpeg.exe'
if (-not (Test-Path $ffmpeg)) {
    Write-Host 'Downloading ffmpeg (~90 MB)...'
    $tmp = Join-Path $env:TEMP ("ffmpeg-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $zip = Join-Path $tmp 'ffmpeg.zip'
    Invoke-WebRequest 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip' -OutFile $zip
    Expand-Archive $zip -DestinationPath $tmp -Force
    Get-ChildItem $tmp -Recurse -Include 'ffmpeg.exe','ffprobe.exe' | Copy-Item -Destination $bin -Force
    Remove-Item $tmp -Recurse -Force
}

Write-Host ''
& $ytdlp --version
& $ffmpeg -hide_banner -version | Select-Object -First 1
Write-Host 'Done. Now run start-server.bat'
