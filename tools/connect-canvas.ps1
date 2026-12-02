# 개발용: 로컬 서버(localhost:8080)의 테스트 계정에 Canvas 를 연결한다.
# 토큰은 화면에 보이지 않게 입력받아 서버로만 보낸다 (서버가 암호화해 저장). 이 스크립트는 토큰을 저장하거나 출력하지 않는다.
#   powershell -ExecutionPolicy Bypass -File tools\connect-canvas.ps1 -Email e2e-xxxx@example.com
param(
    [Parameter(Mandatory = $true)][string]$Email,
    [string]$Password = 'password123',          # scripts/e2e.py 가 만드는 테스트 계정 비밀번호
    # 경희대: 화면 주소는 e-campus.khu.ac.kr 이지만 Canvas API 는 khcanvas.khu.ac.kr 에 있다
    [string]$LmsUrl = 'khcanvas.khu.ac.kr',
    [string]$Server = 'http://localhost:8080'
)
$ErrorActionPreference = 'Stop'

$login = Invoke-RestMethod -Method Post -Uri "$Server/api/auth/login" -ContentType 'application/json' `
    -Body (@{ email = $Email; password = $Password } | ConvertTo-Json)
$headers = @{ Authorization = "Bearer $($login.accessToken)" }

$secure = Read-Host 'Canvas 액세스 토큰 (입력 내용은 보이지 않음)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    $body = @{ baseUrl = $LmsUrl; token = $token } | ConvertTo-Json
    $r = Invoke-RestMethod -Method Put -Uri "$Server/api/integrations/canvas" -Headers $headers `
        -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
    Write-Host "연결됨: $($r.baseUrl) ($($r.userName))"
} catch [System.Net.WebException] {
    # 서버가 돌려준 이유(detail)를 보여 준다
    $resp = $_.Exception.Response
    if ($resp) {
        $reader = New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
        Write-Host "실패 ($([int]$resp.StatusCode)): $($reader.ReadToEnd())"
    } else { throw }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    Remove-Variable token, body -ErrorAction SilentlyContinue
}
