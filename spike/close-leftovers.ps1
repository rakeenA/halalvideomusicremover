# Close only test browsers: the ones running from this test's own temporary profiles.
Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | Where-Object { $_.CommandLine -match 'user-data-dir="?[^"]*\\music-live-' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
