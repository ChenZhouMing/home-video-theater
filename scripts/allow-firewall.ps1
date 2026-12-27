$ErrorActionPreference = "Stop"
Write-Host "正在为映室家庭影院放行 Windows 防火墙局域网规则..." -ForegroundColor Cyan
Remove-NetFirewallRule -DisplayName "Home Video Theater HTTP 3000" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "Home Video Theater UDP Discovery 41234" -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName "Home Video Theater HTTP 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private,Public -Action Allow | Out-Null
New-NetFirewallRule -DisplayName "Home Video Theater UDP Discovery 41234" -Direction Inbound -Protocol UDP -LocalPort 41234 -Profile Private,Public -Action Allow | Out-Null
Get-NetFirewallRule -DisplayName "Docker Desktop Backend" -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq "Inbound" } | Set-NetFirewallRule -Profile Private,Public -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "放行成功！现在手机 / Mac / 平板 / 电视都可以正常访问 http://<你的本机局域网IP>:3000" -ForegroundColor Green
Write-Host ""
Get-NetFirewallRule -DisplayName "Home Video Theater*" | Select-Object DisplayName, Enabled, Action, Profile | Format-Table -AutoSize
Start-Sleep -Seconds 3
