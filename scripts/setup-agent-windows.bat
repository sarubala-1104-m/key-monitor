@echo off
cd /d "%~dp0..\agent"
py -3 -m venv .venv
call .venv\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements.txt
if not exist config.json copy config.example.json config.json
echo Edit config.json with device ID, token and server URL. Confirm owner consent before setting consent_confirmed to true.
pause
