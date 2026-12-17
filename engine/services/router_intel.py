"""Module 14: Router Intelligence — Passive gateway identification, OUI vendor matching, and modular adapter architecture."""

from __future__ import annotations

import urllib.request
from typing import Any, Dict, Optional

from .pulse_map import discover_local_devices, lookup_vendor
from .pulse_scan import get_default_gateway, ping_host


def inspect_gateway_router() -> Dict[str, Any]:
    """
    Identify default gateway IP, MAC/OUI vendor, and passive HTTP Server header if exposed on LAN.
    Never guesses passwords, exploits vulnerabilities, or forces logins.
    """
    gw_ip = get_default_gateway()
    if not gw_ip:
        return {
            "gateway_found": False,
            "mode": "recommendation_only",
            "reason": "No IPv4 default gateway detected.",
        }

    gw_ping = ping_host(gw_ip, count=2, timeout_ms=800)
    discovery = discover_local_devices(include_ssdp=True)
    gw_device = next((d for d in discovery.get("devices", []) if d["ip"] == gw_ip), None)

    mac = gw_device.get("mac") if gw_device else None
    vendor = lookup_vendor(mac) if mac else None
    ssdp_srv = gw_device.get("ssdp_service") if gw_device else None

    http_title_hint: Optional[str] = None
    http_server_header: Optional[str] = None
    admin_url = f"http://{gw_ip}"
    try:
        req = urllib.request.Request(admin_url, method="HEAD", headers={"User-Agent": "NetPulseAI/1.0"})
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            http_server_header = resp.headers.get("Server")
            http_title_hint = f"HTTP {resp.status} reachable"
    except Exception:
        pass

    return {
        "gateway_found": True,
        "gateway_ip": gw_ip,
        "admin_url": admin_url,
        "mac": mac,
        "vendor": vendor or "Unknown (check router underside label)",
        "ssdp_service": ssdp_srv,
        "http_server_header": http_server_header,
        "http_probe": http_title_hint,
        "gateway_latency_ms": gw_ping.get("avg_ms"),
        "mode": "recommendation_only",
        "capabilities": {
            "qos_sqm_supported_via_api": False,
            "channel_config_via_api": False,
            "reason": (
                "Router model & authenticated API credentials are not configured. "
                "Operating in safe Diagnostic & Recommendation mode without credential guessing."
            ),
        },
        "recommended_manual_router_steps": [
            f"Open {admin_url} in a browser using the admin label on your router.",
            "Enable SQM / QoS (Smart Queue Management) and cap bandwidth to ~90% of your 25 Mbps plan (22 Mbps down / 8 Mbps up) to eliminate bufferbloat.",
            "Set 2.4 GHz channel explicitly to 1, 6, or 11 (20 MHz width) based on Wi-Fi Radar overlap results.",
            "Enable 5 GHz band with a separate SSID for your gaming/streaming laptop when within 1-2 rooms of the router.",
        ],
    }
