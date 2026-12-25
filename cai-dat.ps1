# Cài Tèo OS trên Windows: Python, hai thư viện, biểu tượng desktop. Chạy lại bao nhiêu lần cũng được, dữ liệu trong data\ không bị đụng tới.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Find-Python {
    # Không gọi "python" trần: Windows có lệnh giả tên đó, chỉ mở Microsoft Store.
    foreach ($v in '3.12', '3.13', '3.14') {
        $exe = @("$env:LOCALAPPDATA\Programs\Python\Python$($v.Replace('.',''))\python.exe", "$env:ProgramFiles\Python$($v.Replace('.',''))\python.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($exe) { return $exe }
    }
}

try {
    $python = Find-Python
    if (-not $python) {
        if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw 'Máy chưa có Python. Vào https://www.python.org/downloads/ tải Python 3.12, cài xong thì chạy lại file này.' }
        if ((Read-Host 'Máy chưa có Python. Tải và cài Python 3.12 từ python.org? (c/k)') -notmatch '^[cCyY]') { throw 'Đã dừng, chưa cài gì.' }
        winget install --id Python.Python.3.12 -e --scope user --accept-source-agreements --accept-package-agreements
        $python = Find-Python
        if (-not $python) { throw 'Cài Python chưa xong. Khởi động lại máy rồi chạy lại file này.' }
    }
    Write-Host "Python: $python"
    & $python -m pip install --user --disable-pip-version-check -r "$PSScriptRoot\requirements.txt"
    if ($LASTEXITCODE) { throw 'Không tải được thư viện. Kiểm tra mạng rồi chạy lại.' }

    $pythonw = Join-Path (Split-Path $python) 'pythonw.exe'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Tèo OS.lnk'))
    $link.TargetPath = $pythonw
    $link.Arguments = "`"$PSScriptRoot\app.py`" --open"
    $link.WorkingDirectory = $PSScriptRoot
    $link.IconLocation = "$PSScriptRoot\static\teo.ico,0"
    $link.Save()

    Start-Process $pythonw "`"$PSScriptRoot\app.py`" --open"
    Write-Host 'Xong. Tèo OS đang mở, lần sau bấm đúp biểu tượng Tèo OS ngoài desktop.' -ForegroundColor Green
} catch {
    Write-Host "Lỗi: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
