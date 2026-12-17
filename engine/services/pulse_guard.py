"""Module 7: PulseGuard — Process and socket visibility without fabricated per-process bandwidth."""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List

try:
    import psutil
except ImportError:
    psutil = None  # type: ignore

from ..core.capabilities import is_admin
from ..core.security import is_protected_process
from .pulse_scan import get_interface_stats


def get_application_network_visibility(limit: int = 80) -> Dict[str, Any]:
    """
    Collect real active network connections grouped by PID/process name via psutil.
    Explicitly marks per-process byte bandwidth as unavailable unless Windows ETW collector is active,
    rather than fabricating numbers by splitting total NIC bytes.
    """
    nic_stats = get_interface_stats()

    if psutil is None:
        return {
            "supported": False,
            "per_process_bandwidth_supported": False,
            "per_process_bandwidth_note": "psutil not installed.",
            "total_rx_mbps": nic_stats.get("total_rx_mbps"),
            "total_tx_mbps": nic_stats.get("total_tx_mbps"),
            "processes": [],
        }

    grouped: Dict[int, Dict[str, Any]] = {}
    state_counts: Dict[str, int] = defaultdict(int)

    try:
        connections = psutil.net_connections(kind="inet")
    except psutil.AccessDenied:
        connections = []
    except Exception:
        connections = []

    for conn in connections:
        pid = conn.pid or 0
        state_counts[conn.status] += 1
        if pid not in grouped:
            proc_name = "System" if pid == 0 else "Unknown"
            exe_path = None
            if pid > 0:
                try:
                    p = psutil.Process(pid)
                    proc_name = p.name()
                    exe_path = p.exe()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
            grouped[pid] = {
                "pid": pid,
                "name": proc_name,
                "exe": exe_path,
                "is_protected": is_protected_process(proc_name) or pid <= 4,
                "connection_count": 0,
                "established_count": 0,
                "remote_endpoints": [],
                "states": defaultdict(int),
                "bandwidth_mbps": None,  # Never fabricated!
            }

        entry = grouped[pid]
        entry["connection_count"] += 1
        entry["states"][conn.status] += 1
        if conn.status == "ESTABLISHED":
            entry["established_count"] += 1
        if conn.raddr:
            ep = f"{conn.raddr.ip}:{conn.raddr.port}"
            if ep not in entry["remote_endpoints"] and len(entry["remote_endpoints"]) < 8:
                entry["remote_endpoints"].append(ep)

    processes: List[Dict[str, Any]] = []
    for entry in grouped.values():
        entry["states"] = dict(entry["states"])
        processes.append(entry)

    processes.sort(key=lambda x: (x["established_count"], x["connection_count"]), reverse=True)

    return {
        "supported": True,
        "is_admin": is_admin(),
        "per_process_bandwidth_supported": False,
        "per_process_bandwidth_note": (
            "Accurate per-process byte throughput on Windows requires an elevated ETW kernel trace session. "
            "NetPulse AI displays true socket counts, states, and remote endpoints without fabricating per-process Mbps."
        ),
        "total_rx_mbps": nic_stats.get("total_rx_mbps"),
        "total_tx_mbps": nic_stats.get("total_tx_mbps"),
        "state_summary": dict(state_counts),
        "processes": processes[:limit],
    }


def terminate_noncritical_process(pid: int) -> Dict[str, Any]:
    """Terminate a user-approved non-critical application. Protected system & security software is blocked."""
    if psutil is None:
        return {"success": False, "reason": "psutil unavailable."}
    if pid <= 4:
        return {"success": False, "reason": "Protected kernel/system process cannot be terminated."}

    try:
        proc = psutil.Process(pid)
        name = proc.name()
        if is_protected_process(name):
            return {"success": False, "reason": f"Process '{name}' is protected system/security software."}
        proc.terminate()
        return {"success": True, "pid": pid, "name": name}
    except psutil.NoSuchProcess:
        return {"success": False, "reason": "Process no longer exists."}
    except psutil.AccessDenied:
        return {"success": False, "reason": "Insufficient permissions to terminate this process."}
