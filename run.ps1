# Daddy Account Book - 로컬 실행
# ES 모듈은 file:// 로 열면 동작하지 않으므로 반드시 웹서버로 띄운다.

$Host.UI.RawUI.WindowTitle = "Daddy Account Book Dev Runner"
Clear-Host

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   Daddy Account Book - PowerShell Runner  " -ForegroundColor White -BackgroundColor DarkBlue
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

# 버전 폴더가 있으면 고를 수 있게 한다. 없으면 루트(개발 중인 최신본)를 띄운다.
$versions = @(Get-ChildItem -Path $PSScriptRoot -Directory -Filter "v*" | Select-Object -ExpandProperty Name)

if ($versions.Count -gt 0) {
    Write-Host "실행할 버전을 선택하세요 (엔터=개발 중인 최신본):"
    Write-Host "[ ] (루트) 개발 중"
    foreach ($i in 0..($versions.Count - 1)) { Write-Host "[$i] $($versions[$i])" }
    $choice = Read-Host "번호 입력"
    if ([string]::IsNullOrWhiteSpace($choice)) { $target = $PSScriptRoot }
    else { $target = Join-Path $PSScriptRoot $versions[[int]$choice] }
} else {
    $target = $PSScriptRoot
}

Set-Location $target
Write-Host ""
Write-Host ">>> http://localhost:8090 에서 실행합니다." -ForegroundColor Green
Write-Host ">>> 종료하려면 Ctrl+C" -ForegroundColor DarkGray

Start-Process "http://localhost:8090"
python -m http.server 8090
