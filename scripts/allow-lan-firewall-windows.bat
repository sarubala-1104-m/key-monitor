@echo off
net session >nul 2>&1
if not %errorlevel%==0 (
  echo Right-click this file and choose Run as administrator.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="Activity Monitor LAN TCP 3000" >nul 2>&1
netsh advfirewall firewall add rule name="Activity Monitor LAN TCP 3000" dir=in action=allow protocol=TCP localport=3000 profile=private remoteip=localsubnet
if %errorlevel%==0 (
  echo Added TCP 3000 rule for Private profile and local subnet only.
) else (
  echo Failed to add firewall rule.
)
pause
