import json
import os
import platform
import threading
import time
from pathlib import Path

import psutil
import requests
from pynput import keyboard

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "config.json"

lock = threading.Lock()
send_event = threading.Event()
stop_event = threading.Event()

event_count = 0
last_activity = None
key_label = None


def on_press(_key):
    global event_count, last_activity, key_label

    with lock:
        event_count += 1
        last_activity = time.time()
        key_label = getattr(_key, "char", None) or str(_key)

    # Wake the background sender thread immediately.
    send_event.set()


def load_config():
    if not CONFIG.exists():
        raise SystemExit("Copy config.example.json to config.json first.")

    c = json.loads(CONFIG.read_text(encoding="utf-8"))

    if not c.get("device_id") or not c.get("device_token"):
        raise SystemExit("Configure device_id and device_token.")

    if c.get("consent_confirmed") is not True:
        raise SystemExit(
            "Owner consent not confirmed. "
            "Set consent_confirmed=true after approval."
        )

    return c


def build_metrics():
    disk = psutil.disk_usage(os.path.abspath(os.sep))

    with lock:
        count = event_count
        last = last_activity
        key_value = key_label

    now = time.time()
    status = "active" if last is not None and (now - last) < 60 else "idle"

    return {
        "hostname": platform.node(),
        "platform": platform.system(),
        # Non-blocking so key-press reporting stays responsive.
        "cpuPercent": psutil.cpu_percent(interval=None),
        "memoryPercent": psutil.virtual_memory().percent,
        "diskPercent": disk.percent,
        "processCount": len(psutil.pids()),
        "keyboardEventCount": count,
        "key": key_value,
        "lastKeyboardActivity": (
            time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(last))
            if last is not None
            else None
        ),
        "activityStatus": status,
    }


def sender_loop(cfg, headers, min_interval):
    url = cfg["server_url"].rstrip("/") + "/api/agent/heartbeat"
    last_sent = 0.0

    # Prime CPU measurement once so subsequent interval=None calls are meaningful.
    psutil.cpu_percent(interval=None)

    while not stop_event.is_set():
        triggered = send_event.wait(timeout=1.0)
        if stop_event.is_set():
            break
        if not triggered:
            continue

        # Coalesce rapid keystrokes so bursts don't spam HTTP requests.
        elapsed = time.monotonic() - last_sent
        if elapsed < min_interval:
            time.sleep(min_interval - elapsed)

        send_event.clear()
        payload = build_metrics()

        try:
            response = requests.post(url, headers=headers, json=payload, timeout=15)
            if response.status_code == 401:
                print("Device authentication failed.")
                stop_event.set()
                break

            response.raise_for_status()
            last_sent = time.monotonic()

            print(
                f"{time.strftime('%H:%M:%S')} | "
                f"activity={payload['activityStatus']} | "
                f"events={payload['keyboardEventCount']} | "
                f"label={payload['key']}"
            )
        except requests.RequestException as error:
            print("Network issue:", error)


def main():
    c = load_config()
    # Minimum seconds between POSTs on burst typing (0 = send on every single press).
    min_interval = max(0.0, float(c.get("min_send_interval_seconds", 0.5)))

    headers = {
        "X-Device-ID": c["device_id"],
        "X-Device-Token": c["device_token"],
    }

    print("\nACTIVITY MONITOR")
    print("Consent confirmed.")
    print("Event-driven keyboard reporting enabled.")
    print("Press Ctrl+C to stop.")

    sender = threading.Thread(
        target=sender_loop,
        args=(c, headers, min_interval),
        daemon=True,
    )
    sender.start()

    listener = keyboard.Listener(on_press=on_press)
    listener.start()

    try:
        while not stop_event.is_set():
            time.sleep(0.5)
    finally:
        stop_event.set()
        send_event.set()
        listener.stop()
        sender.join(timeout=3)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nMonitoring stopped by user.")