"""Module 5: PulseGame — Game server latency/jitter tracking, anti-cheat safe DSCP QoS, and session reports."""

from __future__ import annotations

import json
import time
from typing import Any, Dict, List

from ..core.capabilities import is_admin, is_windows
from ..core.database import db
from ..core.security import run_safe_command, validate_host_or_ip, validate_port
from .pulse_guard import get_application_network_visibility
from .pulse_scan import ping_host, run_internet_speed_test


DEFAULT_GAME_PROBES = [
    {"name": "Cloudflare Anycast Relay", "host": "1.1.1.1", "port": 443},
    {"name": "Riot / League EUW Edge (Ping Test)", "host": "104.160.141.3", "port": 443},
    {"name": "Valve Steam Relay (US/Global)", "host": "162.254.192.1", "port": 27015},
]


def probe_game_servers(targets: List[Dict[str, Any]] | None = None) -> Dict[str, Any]:
    """Measure latency, jitter, and packet loss to user-defined game servers without game injection."""
    probe_list = targets or db.get_setting("game_servers", DEFAULT_GAME_PROBES)
    results = []
    for item in probe_list[:8]:
        safe_host = validate_host_or_ip(item["host"])
        safe_port = validate_port(int(item.get("port", 443)))
        ping_res = ping_host(safe_host, count=4, timeout_ms=1200)
        results.append(
            {
                "name": item.get("name", safe_host),
                "host": safe_host,
                "port": safe_port,
                "reachable": ping_res.get("reachable"),
                "avg_ms": ping_res.get("avg_ms"),
                "min_ms": ping_res.get("min_ms"),
                "max_ms": ping_res.get("max_ms"),
                "jitter_ms": ping_res.get("jitter_ms"),
                "packet_loss_pct": ping_res.get("packet_loss_pct"),
            }
        )

    bg_apps = get_application_network_visibility(limit=12)
    recommendations = []
    for r in results:
        if r["jitter_ms"] is not None and r["jitter_ms"] > 15:
            recommendations.append("High jitter (>15ms) detected. Avoid 2.4 GHz Wi-Fi congestion or pause cloud sync/downloads during matches.")
            break
    if (bg_apps.get("total_rx_mbps") or 0) > 2.0:
        recommendations.append("Active background download traffic detected on this PC. Pause updaters (Steam, Windows Update, OneDrive) before queuing.")

    return {
        "timestamp": time.time(),
        "servers": results,
        "total_rx_mbps": bg_apps.get("total_rx_mbps"),
        "total_tx_mbps": bg_apps.get("total_tx_mbps"),
        "active_processes": bg_apps.get("processes", [])[:6],
        "recommendations": recommendations,
        "anti_cheat_safety_note": (
            "PulseGame never injects DLLs, hooks game memory, or modifies game executables. "
            "Windows QoS policies only mark outbound packet DSCP headers at the OS networking stack."
        ),
    }


def save_game_targets(targets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    cleaned = []
    for t in targets[:8]:
        cleaned.append(
            {
                "name": str(t.get("name", t["host"]))[:48],
                "host": validate_host_or_ip(str(t["host"])),
                "port": validate_port(int(t.get("port", 443))),
            }
        )
    db.set_setting("game_servers", cleaned)
    return cleaned


def apply_gaming_qos_policy(app_exe_name: str, dscp_value: int = 46) -> Dict[str, Any]:
    """Create a safe Windows NetQosPolicy (DSCP marking) for a specified executable."""
    if not is_windows():
        return {"success": False, "reason": "Windows NetQosPolicy requires Windows."}
    if not is_admin():
        return {"success": False, "requires_elevation": True, "reason": "Creating Windows QoS policies requires Administrator privileges."}

    exe = "".join(ch for ch in app_exe_name if ch.isalnum() or ch in "._-")
    if not exe.lower().endswith(".exe"):
        return {"success": False, "reason": "Executable name must end with .exe"}
    dscp = max(0, min(63, int(dscp_value)))
    policy_name = f"NetPulse_Game_{exe[:-4]}"
    code, out, err = run_safe_command(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            f"New-NetQosPolicy -Name '{policy_name}' -AppPathNameMatchCondition '{exe}' -DSCPAction {dscp} -NetworkProfile All -ErrorAction Stop",
        ],
        timeout_sec=10,
    )
    return {"success": code == 0, "policy_name": policy_name, "output": out.strip(), "error": err.strip() or None}


def run_gaming_loaded_test() -> Dict[str, Any]:
    return run_internet_speed_test(mode="lightweight")


def save_session_report(session_type: str, target: str, duration_sec: float, summary: Dict[str, Any]) -> int:
    return db.execute(
        "INSERT INTO session_reports (created_at, session_type, target, duration_sec, summary_json) VALUES (?, ?, ?, ?, ?)",
        (time.time(), session_type, target, duration_sec, json.dumps(summary)),
    )


def list_session_reports(session_type: str | None = None) -> List[Dict[str, Any]]:
    if session_type:
        return db.query(
            "SELECT * FROM session_reports WHERE session_type = ? ORDER BY created_at DESC LIMIT 25",
            (session_type,),
        )
    return db.query("SELECT * FROM session_reports ORDER BY created_at DESC LIMIT 25")
