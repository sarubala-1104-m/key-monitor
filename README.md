# Activity Monitor – Windows LAN Edition (v1.2)

A visible, consent-based activity metadata monitor for **up to five authorized Windows PCs on the same private LAN**. One PC runs the dashboard/server; up to five PCs run the agent.

## What it records
- Keyboard key-down **event count only** (cumulative since the agent started).
- Timestamp of the most recent keyboard activity.
- Active/idle status based on recent keyboard activity.
- Basic device health: hostname, Windows platform, CPU, RAM and disk usage.
- Last heartbeat / online status.

## What it never records
No letters, numbers, key names, typed text, passwords, clipboard, screenshots, audio, video, window titles, or application contents. The keyboard callback deliberately ignores the key value. This is activity metadata, not a record of what someone typed.

## Requirements
- Windows 10/11 on the server PC and all client PCs.
- Node.js 20 LTS or newer on the server PC.
- Python 3.10+ on each client PC.
- All computers connected to the same trusted private Wi-Fi/Ethernet LAN.

## Part A – Set up the dashboard/server PC
1. Extract this ZIP on the PC you will use as the administrator dashboard.
2. Install Node.js 20 LTS or newer.
3. Open PowerShell in the extracted project folder.
4. Copy the environment template:
   ```powershell
   Copy-Item .env.example .env
   ```
5. Find the server PC's LAN IPv4 address:
   ```powershell
   ipconfig
   ```
   Find the **IPv4 Address** under the active Wi-Fi or Ethernet adapter (example: `192.168.1.100`).
6. Edit `.env` and set:
   - `HOST=0.0.0.0` (allows other devices on the LAN to reach the server).
   - `ALLOWED_ORIGIN=http://YOUR_SERVER_LAN_IP:3000` (replace with the actual IP).
   - A long random `JWT_SECRET`.
   - A strong, unique `ADMIN_PASSWORD`.
7. In PowerShell run:
   ```powershell
   npm install
   npm start
   ```
8. In Windows Defender Firewall, allow Node.js / TCP port 3000 **only on Private networks**. You can run `scripts\allow-lan-firewall-windows.bat` as Administrator; it creates a rule restricted to the local subnet. Do not enable it for Public networks.
9. On the server PC, open `http://localhost:3000`. Sign in using the username and password from `.env`.

## Part B – Enroll each of the five client PCs
Repeat these steps separately on each authorized Windows PC:
1. In the dashboard click **Add device**. Give it a clear name (for example `Office-PC-1`) and enter the owner's name if appropriate.
2. Copy the Device ID and Device Token. The token is displayed only once; store it securely.
3. Copy the `agent` folder to that client PC. Install Python 3.10+ if needed.
4. Open PowerShell in the copied `agent` folder and run:
   ```powershell
   py -3 -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item config.example.json config.json
   ```
   If script activation is blocked, run `.venv\Scripts\python.exe -m pip install -r requirements.txt` and later use `.venv\Scripts\python.exe main.py`.
5. Edit `config.json`:
   - `server_url`: `http://YOUR_SERVER_LAN_IP:3000` (do not use `localhost` on client PCs).
   - `device_id`: the ID created for this computer.
   - `device_token`: its matching token.
   - `consent_confirmed`: set to `true` only after this computer's owner explicitly agrees.
6. Start the visible agent window:
   ```powershell
   python main.py
   ```
   Leave this window visible while monitoring. Press `Ctrl+C` to stop.
7. Repeat for the remaining computers. The dashboard accepts a maximum of five active enrolled devices. Revoke an old device before enrolling a replacement.

## Part C – View the five computers
- On the administrator PC: `http://localhost:3000`.
- From another PC on the same LAN: `http://YOUR_SERVER_LAN_IP:3000`.
- Sign in with the administrator credentials. The dashboard refreshes as agents send their 30-second heartbeats.
- A device is marked online when its last heartbeat was received within 90 seconds.

## LAN security notes – read before use
- This starter uses HTTP on the LAN, so device tokens and dashboard sign-in are **not encrypted in transit**. Use only on a trusted, private network you control; do not use public Wi-Fi or expose port 3000 to the internet. For untrusted networks, configure HTTPS/TLS and stronger deployment controls before use.
- Keep Windows Firewall scoped to the Private profile/local subnet. Do not create a router port-forward.
- Use a unique admin password and JWT secret. Do not share device tokens. Revoke lost or retired devices.
- Get explicit informed consent from each computer owner and follow applicable laws and workplace policies.
- Agents are visible and do not install hidden startup persistence.

## Troubleshooting
- **Client cannot connect:** confirm both PCs are on the same LAN, use the server PC's IPv4 address in `server_url`, ensure the server is running, and check the Private-profile firewall rule.
- **Dashboard origin error:** make `ALLOWED_ORIGIN` exactly `http://YOUR_SERVER_LAN_IP:3000`, then restart the server.
- **Device shows offline:** keep `python main.py` running and verify its console has no network errors.
- **No keyboard events:** verify the visible agent is running in the signed-in user's session. Some security tools or Windows policies may block global input hooks.

## Technical notes
- Backend: Node.js, Express, Socket.IO, JWT, bcrypt.
- Agent: Python, `pynput`, `psutil`, `requests`.
- Local JSON data store: `data/store.json`. Protect this file and back it up securely.
- The dashboard is a development starter, not a production-hardened enterprise monitoring platform.
