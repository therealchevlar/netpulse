"""OS capability detection, permission status, and optional library discovery."""

from __future__ import annotations

import ctypes
import importlib.util
import platform
import shutil
from typing import Any, Dict


def is_windows() -> bool:
    return platform.system().lower() == "windows"


def is_admin() -> bool:
    if is_windows():
        try:
            return bool(ctypes.windll.shell32.IsUserAnAdmin())  # type: ignore[attr-defined]
        except Exception:
            return False
    try:
        import os
        return os.geteuid() == 0
    except AttributeError:
        return False


def has_module(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def detect_capabilities() -> Dict[str, Any]:
    win = is_windows()
    admin = is_admin()

    netsh_ok = shutil.which("netsh") is not None
    powershell_ok = shutil.which("powershell") is not None or shutil.which("powershell.exe") is not None
    ipconfig_ok = shutil.which("ipconfig") is not None
    arp_ok = shutil.which("arp") is not None
    ping_ok = shutil.which("ping") is not None

    psutil_ok = has_module("psutil")
    dnspython_ok = has_module("dns")
    zeroconf_ok = has_module("zeroconf")
    pystray_ok = has_module("pystray")

    return {
        "os": platform.system(),
        "os_release": platform.release(),
        "python_version": platform.python_version(),
        "is_windows": win,
        "is_admin": admin,
        "capabilities": {
            "interface_telemetry": {
                "supported": psutil_ok,
                "reason": "Available via psutil" if psutil_ok else "Install psutil",
            },
            "wlan_interface_metrics": {
                "supported": win and netsh_ok,
                "reason": "Available via Windows netsh wlan"
                if (win and netsh_ok)
                else "Requires Windows WLAN AutoConfig / netsh",
            },
            "wlan_nearby_radar": {
                "supported": win and netsh_ok,
                "reason": "Available via Windows WLAN API (requires Windows Location permission for BSSID scans)"
                if (win and netsh_ok)
                else "Requires Windows WLAN interface",
            },
            "dns_benchmarking": {
                "supported": True,
                "reason": "Available via dnspython" if dnspython_ok else "Available via socket/UDP probe fallback",
            },
            "dns_configuration_changes": {
                "supported": win and powershell_ok,
                "requires_admin": True,
                "reason": "Supported via Set-DnsClientServerAddress (requires Administrator)"
                if (win and powershell_ok)
                else "Requires Windows PowerShell NetTCPIP module",
            },
            "adapter_power_and_qos": {
                "supported": win and powershell_ok,
                "requires_admin": True,
                "reason": "Supported via NetAdapterPowerManagement & NetQoS (requires Administrator)"
                if (win and powershell_ok)
                else "Requires Windows PowerShell",
            },
            "per_process_connections": {
                "supported": psutil_ok,
                "reason": "Active sockets/PIDs available via psutil",
            },
            "per_process_bandwidth": {
                "supported": False,
                "requires_admin": True,
                "reason": "Accurate per-process byte throughput on Windows requires ETW kernel trace collector (unavailable in unprivileged mode; interface totals are never split synthetically).",
            },
            "local_network_discovery": {
                "supported": arp_ok or zeroconf_ok,
                "reason": "ARP cache + mDNS/SSDP low-impact discovery",
            },
            "system_tray": {
                "supported": win and pystray_ok,
                "reason": "Available via pystray" if (win and pystray_ok) else "Windows desktop tray optional",
            },
            "automated_recovery": {
                "supported": win and (netsh_ok or ipconfig_ok),
                "requires_admin_for_adapter_restart": True,
                "reason": "DNS flush & Wi-Fi reconnect available; DHCP renew/adapter restart may require admin",
            },
        },
        "tools": {
            "netsh": netsh_ok,
            "powershell": powershell_ok,
            "ipconfig": ipconfig_ok,
            "arp": arp_ok,
            "ping": ping_ok,
        },
        "libraries": {
            "psutil": psutil_ok,
            "dnspython": dnspython_ok,
            "zeroconf": zeroconf_ok,
            "pystray": pystray_ok,
        },
    }
