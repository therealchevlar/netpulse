"""Windows System Tray integration for NETPULSE AI using pystray."""

from __future__ import annotations

import os
import threading
import urllib.request
import webbrowser

try:
    import pystray
    from PIL import Image, ImageDraw
    HAS_TRAY = True
except ImportError:
    HAS_TRAY = False

PORT = int(os.getenv("NETPULSE_PORT", "8765"))
DASHBOARD_URL = f"http://127.0.0.1:{PORT}/"


def _create_tray_image() -> "Image.Image":
    img = Image.new("RGBA", (64, 64), (15, 23, 42, 255))
    draw = ImageDraw.Draw(img)
    draw.ellipse((8, 8, 56, 56), outline=(20, 184, 166, 255), width=5)
    draw.line((16, 34, 26, 34, 31, 18, 37, 46, 42, 34, 48, 34), fill=(45, 212, 191, 255), width=4)
    return img


def _open_dashboard(_icon=None, _item=None) -> None:
    webbrowser.open(DASHBOARD_URL)


def _toggle_emergency_heal(_icon=None, _item=None) -> None:
    try:
        req = urllib.request.Request(f"{DASHBOARD_URL}api/heal/emergency-disable?disabled=true", method="POST")
        urllib.request.urlopen(req, timeout=3)
    except Exception:
        pass


def _quit_engine(icon, _item=None) -> None:
    try:
        req = urllib.request.Request(f"{DASHBOARD_URL}api/system/shutdown", method="POST")
        urllib.request.urlopen(req, timeout=3)
    except Exception:
        pass
    icon.stop()


def run_tray() -> None:
    if not HAS_TRAY:
        print("System tray requires pystray and pillow on Windows.")
        return
    menu = pystray.Menu(
        pystray.MenuItem("Open NETPULSE AI Dashboard", _open_dashboard, default=True),
        pystray.MenuItem("Emergency Disable Auto-Healing", _toggle_emergency_heal),
        pystray.MenuItem("Stop Engine & Quit", _quit_engine),
    )
    icon = pystray.Icon("NETPULSE AI", _create_tray_image(), "NETPULSE AI Engine", menu)
    icon.run()


if __name__ == "__main__":
    threading.Thread(target=run_tray, daemon=False).start()
