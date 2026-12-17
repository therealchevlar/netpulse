"""Module 9: PulseMap — Low-impact authorized local network discovery (ARP, neighbor tables, SSDP, mDNS)."""

from __future__ import annotations

import re
import socket
import time
from typing import Any, Dict, List, Optional

from ..core.security import run_safe_command
from .pulse_scan import get_default_gateway

OUI_PREFIXES = {
    "00:50:56": "VMware",
    "00:1A:2B": "Ayecom",
    "B8:27:EB": "Raspberry Pi",
    "DC:A6:32": "Raspberry Pi",
    "F4:F2:6D": "TP-Link",
    "50:C7:BF": "TP-Link",
    "C0:25:E9": "TP-Link",
    "98:DA:C4": "TP-Link",
    "18:D6:C7": "TP-Link",
    "AC:84:C6": "TP-Link",
    "04:92:26": "ASUSTek",
    "2C:4D:54": "ASUSTek",
    "38:D5:47": "ASUSTek",
    "A0:36:BC": "ASUSTek",
    "20:CF:30": "ASUSTek",
    "C4:3D:C7": "Netgear",
    "28:C6:8E": "Netgear",
    "E4:F4:C6": "Netgear",
    "00:E0:FC": "Huawei",
    "48:46:FB": "Huawei",
    "70:72:3C": "Huawei",
    "F0:98:9D": "Apple",
    "3C:22:FB": "Apple",
    "A4:83:E7": "Apple",
    "D8:BB:2C": "Apple",
    "FC:EC:DA": "Ubiquiti",
    "74:83:C2": "Ubiquiti",
    "64:D1:54": "MikroTik",
    "D4:CA:6D": "MikroTik",
    "00:1D:AA": "D-Link",
    "C8:BE:19": "D-Link",
    "00:0C:29": "VMware",
    "3C:52:82": "HP",
    "8C:85:90": "Apple",
    "28:6C:07": "Xiaomi",
    "64:09:80": "Xiaomi",
    "B4:2E:99": "Giga-Byte",
}


def lookup_vendor(mac: Optional[str]) -> Optional[str]:
    if not mac:
        return None
    norm = mac.upper().replace("-", ":")
    prefix = norm[:8]
    return OUI_PREFIXES.get(prefix)


def _ssdp_discover(timeout_sec: float = 1.5) -> Dict[str, str]:
    """Send a single passive SSDP M-SEARCH multicast discovery packet and collect server descriptions."""
    discovered: Dict[str, str] = {}
    msg = (
        "M-SEARCH * HTTP/1.1\r\n"
        "HOST: 239.255.255.250:1900\r\n"
        "MAN: \"ssdp:discover\"\r\n"
        "MX: 1\r\n"
        "ST: ssdp:all\r\n\r\n"
    ).encode("ascii")

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.settimeout(timeout_sec)
    try:
        sock.sendto(msg, ("239.255.255.250", 1900))
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            try:
                data, addr = sock.recvfrom(2048)
                text = data.decode("utf-8", errors="replace")
                server_line = ""
                for line in text.splitlines():
                    if line.lower().startswith("server:"):
                        server_line = line.split(":", 1)[1].strip()
                        break
                if addr[0] not in discovered and server_line:
                    discovered[addr[0]] = server_line
            except socket.timeout:
                break
            except Exception:
                break
    except Exception:
        pass
    finally:
        sock.close()
    return discovered


def discover_local_devices(include_ssdp: bool = True) -> Dict[str, Any]:
    """Read local ARP cache + optional SSDP multicast + reverse DNS for low-impact local discovery."""
    gateway = get_default_gateway()
    devices: Dict[str, Dict[str, Any]] = {}

    # 1. ARP cache inspection (zero packet emission)
    try:
        code, out, _ = run_safe_command(["arp", "-a"], timeout_sec=5)
        if code == 0:
            for line in out.splitlines():
                # Windows: 192.168.1.1   aa-bb-cc-dd-ee-ff   dynamic
                m_win = re.search(r"(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F:-]{17})\s+(\w+)", line)
                # Linux: ? (192.168.1.1) at aa:bb:cc:dd:ee:ff [ether] on eth0
                m_lin = re.search(r"\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]{17})", line)
                ip = None
                mac = None
                entry_type = "dynamic"
                if m_win:
                    ip, mac, entry_type = m_win.group(1), m_win.group(2).replace("-", ":").upper(), m_win.group(3)
                elif m_lin:
                    ip, mac = m_lin.group(1), m_lin.group(2).upper()

                if ip and mac and not ip.startswith("224.") and not ip.startswith("239.") and mac != "FF:FF:FF:FF:FF:FF":
                    devices[ip] = {
                        "ip": ip,
                        "mac": mac,
                        "vendor": lookup_vendor(mac),
                        "hostname": None,
                        "is_gateway": ip == gateway,
                        "arp_type": entry_type,
                        "ssdp_service": None,
                        "discovery_methods": ["arp_cache"],
                        "confidence": "medium",
                    }
    except Exception:
        pass

    # 2. Optional SSDP discovery
    if include_ssdp:
        ssdp_map = _ssdp_discover(timeout_sec=1.2)
        for ip, srv in ssdp_map.items():
            if ip in devices:
                devices[ip]["ssdp_service"] = srv
                devices[ip]["discovery_methods"].append("ssdp")
                devices[ip]["confidence"] = "high"
            else:
                devices[ip] = {
                    "ip": ip,
                    "mac": None,
                    "vendor": None,
                    "hostname": None,
                    "is_gateway": ip == gateway,
                    "arp_type": "multicast_reply",
                    "ssdp_service": srv,
                    "discovery_methods": ["ssdp"],
                    "confidence": "medium",
                }

    # 3. Reverse local PTR lookup with fast timeout
    for ip, dev in list(devices.items())[:24]:
        try:
            socket.setdefaulttimeout(0.25)
            host, _, _ = socket.gethostbyaddr(ip)
            dev["hostname"] = host
            if "ptr" not in dev["discovery_methods"]:
                dev["discovery_methods"].append("reverse_dns")
            dev["confidence"] = "high"
        except Exception:
            pass
        finally:
            socket.setdefaulttimeout(None)

    device_list = sorted(devices.values(), key=lambda d: (not d["is_gateway"], d["ip"]))
    return {
        "timestamp": time.time(),
        "gateway": gateway,
        "devices": device_list,
        "note": (
            "Low-impact passive discovery inspects local ARP cache and optional SSDP replies. "
            "Sleeping phones or isolated Wi-Fi client devices may not appear without user-approved active probing."
        ),
    }
