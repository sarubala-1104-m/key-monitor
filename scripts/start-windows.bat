@echo off
cd /d "%~dp0.."
if not exist .env copy .env.example .env
echo Edit .env first: HOST=0.0.0.0, ALLOWED_ORIGIN=http://YOUR_SERVER_LAN_IP:3000, and strong secrets.
if not exist node_modules call npm install
call npm start
pause
