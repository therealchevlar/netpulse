"""Module 8: PulseRadar — Windows WLAN nearby access point scan & channel overlap analysis."""

from __future__ import annotations

import re
import time
from collections import Counter
from typing import Any, Dict, List

from ..core.capabilities import is_windows
from ..core.security import run_safe_command


def _band_from_channel(ch: int) -> str:
    if 1 <= ch <= 14:
        return "2.4 GHz"
    if 32 <= ch <= 177:
        return "5 GHz"
    return "6 GHz"


def scan_nearby_wifi() -> Dict[str, Any]:
    """Scan nearby Wi-Fi networks using Windows netsh wlan show networks mode=bssid."""
    if not is_windows():
        return {
            "supported": False,
            "permission_error": False,
            "reason": "Nearby Wi-Fi BSSID scanning uses the Windows WLAN AutoConfig API (Windows only).",
            "networks": [],
            "channel_recommendations": [],
        }

    try:
        code, out, err = run_safe_command(["netsh", "wlan", "show", "networks", "mode=bssid"], timeout_sec=8)
    except Exception as exc:
        return {"supported": False, "permission_error": False, "reason": str(exc), "networks": []}

    combined = (out + "\n" + err).lower()
    if "location permission" in combined or "access is denied" in combined:
        return {
            "supported": True,
            "permission_error": True,
            "reason": "Windows Location Services permission is required for BSSID Wi-Fi scanning. Enable Location Services in Windows Settings -> Privacy & security -> Location.",
            "networks": [],
            "channel_recommendations": [],
        }

    if code != 0:
        return {
            "supported": False,
            "permission_error": False,
            "reason": err.strip() or out.strip() or "WLAN scan failed.",
            "networks": [],
        }

    networks: List[Dict[str, Any]] = []
    current_ssid = ""
    current_auth = ""
    current_ap: Dict[str, Any] = {}

    for line in out.splitlines():
        s = line.strip()
        m_ssid = re.match(r"^SSID\s+\d+\s*:\s*(.*)$", s, re.IGNORECASE)
        if m_ssid:
            if current_ap:
                networks.append(current_ap)
                current_ap = {}
            current_ssid = m_ssid.group(1).strip() or "<Hidden SSID>"
            continue

        if ":" not in s:
            continue
        k, v = [p.strip() for p in s.split(":", 1)]
        kl = k.lower()

        if kl == "authentication":
            current_auth = v
        elif kl.startswith("bssid"):
            if current_ap:
                networks.append(current_ap)
            current_ap = {
                "ssid": current_ssid,
                "bssid": v,
                "authentication": current_auth,
                "signal_pct": None,
                "channel": None,
                "band": None,
                "radio_type": None,
            }
        elif current_ap:
            if kl == "signal":
                try:
                    current_ap["signal_pct"] = int(v.rstrip("%").strip())
                except ValueError:
                    pass
            elif kl == "radio type":
                current_ap["radio_type"] = v
            elif kl == "channel":
                try:
                    ch = int(v)
                    current_ap["channel"] = ch
                    current_ap["band"] = _band_from_channel(ch)
                except ValueError:
                    pass

    if current_ap:
        networks.append(current_ap)

    # Channel overlap analysis (distinct from actual airtime utilization)
    ch_24 = Counter(ap["channel"] for ap in networks if ap.get("band") == "2.4 GHz" and ap.get("channel"))
    ch_5 = Counter(ap["channel"] for ap in networks if ap.get("band") == "5 GHz" and ap.get("channel"))

    # Compute overlap score on 2.4GHz non-overlapping channels (1, 6, 11)
    overlap_24 = {}
    for target in (1, 6, 11):
        overlapping_aps = sum(cnt for ch, cnt in ch_24.items() if abs(ch - target) <= 2)
        overlap_24[target] = overlapping_aps

    best_24 = min(overlap_24, key=lambda c: overlap_24[c]) if overlap_24 else 1

    recommendations = [
        {
            "band": "2.4 GHz",
            "recommended_channel": best_24,
            "overlap_ap_count": overlap_24.get(best_24, 0),
            "note": (
                f"Channel {best_24} has the lowest estimated adjacent-channel overlap ({overlap_24.get(best_24, 0)} overlapping BSSIDs). "
                "Note: BSSID count estimates channel overlap, not real-time airtime utilization."
            ),
        }
    ]
    if ch_5:
        least_5 = min((36, 40, 44, 48, 149, 153, 157, 161), key=lambda c: ch_5.get(c, 0))
        recommendations.append(
            {
                "band": "5 GHz",
                "recommended_channel": least_5,
                "overlap_ap_count": ch_5.get(least_5, 0),
                "note": f"5 GHz channel {least_5} shows minimal nearby BSSID presence and offers lower interference when signal strength permits.",
            }
        )

    return {
        "supported": True,
        "permission_error": False,
        "timestamp": time.time(),
        "networks": networks,
        "channel_counts_24ghz": dict(ch_24),
        "channel_counts_5ghz": dict(ch_5),
        "overlap_24ghz_1_6_11": overlap_24,
        "channel_recommendations": recommendations,
        "disclaimer": "Software cannot physically amplify Wi-Fi TX power beyond regulatory hardware limits; improve signal via router/laptop placement or 5 GHz/Ethernet.",
    }
