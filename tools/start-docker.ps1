# Docker Desktop 실행 래퍼.
# 이 PC(Windows Insider 26300)에서는 Docker 가 만든 유닉스 소켓 파일이 한 번 만들어지면
# 지울 수도 열 수도 없게 된다("The file cannot be accessed by the system").
# Docker 는 시작할 때 이전 소켓을 지우려다 실패해 멈추므로, 시작 전에 소켓 폴더를 통째로 옆으로 옮긴다.
# 폴더 이름 바꾸기는 된다. 옮긴 폴더(*.stale-*)는 재부팅 뒤 지워도 된다.

$ErrorActionPreference = 'Stop'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

Get-Process 'Docker Desktop', 'com.docker.backend', 'com.docker.build' -ErrorAction SilentlyContinue |
    Stop-Process -Force -Confirm:$false
# Docker 를 강제로 끄면 docker-desktop WSL VM 은 계속 떠 있고, 새 Docker 는 그 VM 과 통신하지 못해
# "still waiting for init control API" 상태로 10분을 기다리다 멈춘다. VM 도 함께 내린다.
wsl --terminate docker-desktop 2>$null | Out-Null
Start-Sleep -Seconds 3

foreach ($dir in "$env:LOCALAPPDATA\Docker\run", "$env:LOCALAPPDATA\docker-secrets-engine") {
    if (Test-Path $dir) {
        try {
            Remove-Item $dir -Recurse -Force -ErrorAction Stop
            Write-Host "삭제: $dir"
        } catch {
            Rename-Item $dir ((Split-Path $dir -Leaf) + ".stale-$stamp")
            Write-Host "옮김: $dir -> .stale-$stamp"
        }
    }
}

# 지난번에 옮겨 둔 폴더 중 지울 수 있는 것은 정리한다 (재부팅 뒤에는 지워지는 경우가 있다)
Get-ChildItem $env:LOCALAPPDATA, "$env:LOCALAPPDATA\Docker" -Force -Directory -Filter '*.stale*' -ErrorAction SilentlyContinue |
    ForEach-Object { try { Remove-Item $_.FullName -Recurse -Force -ErrorAction Stop } catch {} }

Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
# 엔진이 뜨기 전에는 docker 가 stderr 로 오류를 내는데, PowerShell 5.1 에서는 이게 종료 오류가 되므로 끈다
$ErrorActionPreference = 'Continue'
Write-Host 'Docker 엔진을 기다리는 중...'
for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Seconds 5
    $v = docker version --format '{{.Server.Version}}' 2>$null
    if ($v) { Write-Host "Docker 엔진 준비됨: $v"; exit 0 }
}
Write-Host 'Docker 엔진이 4분 안에 뜨지 않았다. %LOCALAPPDATA%\Docker\backend.error.json 을 확인할 것.'
exit 1
