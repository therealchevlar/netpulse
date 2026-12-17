"""Module 2: PulseBoost — Safe, measurable Windows network optimization with snapshots, verification & rollback."""

from __future__ import annotations

import json
import time
from typing import Any, Dict, List, Optional

from ..core.capabilities import is_admin, is_windows
from ..core.database import db
from ..core.security import run_safe_command, validate_interface_name, validate_ip_address
from .pulse_scan import get_active_dns_servers, get_interface_stats, measure_dns_tcp_tls_http, ping_host


def inspect_windows_network_settings() -> Dict[str, Any]:
    """Inspect real adapter power management, TCP global state, MTU, and network profiles."""
    nic_stats = get_interface_stats()
    active_ifaces = [i["name"] for i in nic_stats.get("interfaces", []) if i.get("is_up")]

    if not is_windows():
        return {
            "supported": False,
            "is_admin": is_admin(),
            "active_interfaces": active_ifaces,
            "dns_servers": get_active_dns_servers(),
            "reason": "Windows PowerShell NetTCPIP / NetAdapter inspection is only available on Windows.",
        }

    power_mgmt: List[Dict[str, Any]] = []
    tcp_global: Dict[str, str] = {}
    mtu_list: List[Dict[str, Any]] = []
    profiles: List[Dict[str, Any]] = []
    qos_policies: List[Dict[str, Any]] = []

    try:
        code, out, _ = run_safe_command(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-NetAdapterPowerManagement | Select-Object Name,AllowComputerToTurnOffDevice | ConvertTo-Json -Compress",
            ],
            timeout_sec=6,
        )
        if code == 0 and out.strip():
            parsed = json.loads(out)
            power_mgmt = parsed if isinstance(parsed, list) else [parsed]
    except Exception:
        pass

    try:
        code, out, _ = run_safe_command(["netsh", "int", "tcp", "show", "global"], timeout_sec=5)
        if code == 0:
            for line in out.splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    tcp_global[k.strip()] = v.strip()
    except Exception:
        pass

    try:
        code, out, _ = run_safe_command(["netsh", "interface", "ipv4", "show", "subinterfaces"], timeout_sec=5)
        if code == 0:
            for line in out.splitlines()[3:]:
                parts = line.split(None, 4)
                if len(parts) == 5 and parts[0].isdigit():
                    mtu_list.append({"mtu": int(parts[0]), "interface": parts[4].strip()})
    except Exception:
        pass

    try:
        code, out, _ = run_safe_command(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-NetConnectionProfile | Select-Object InterfaceAlias,Name,NetworkCategory | ConvertTo-Json -Compress",
            ],
            timeout_sec=6,
        )
        if code == 0 and out.strip():
            parsed = json.loads(out)
            profiles = parsed if isinstance(parsed, list) else [parsed]
    except Exception:
        pass

    try:
        code, out, _ = run_safe_command(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-NetQosPolicy | Select-Object Name,DSCPAction,AppPathName | ConvertTo-Json -Compress",
            ],
            timeout_sec=6,
        )
        if code == 0 and out.strip():
            parsed = json.loads(out)
            qos_policies = parsed if isinstance(parsed, list) else [parsed]
    except Exception:
        pass

    return {
        "supported": True,
        "is_admin": is_admin(),
        "active_interfaces": active_ifaces,
        "dns_servers": get_active_dns_servers(),
        "power_management": power_mgmt,
        "tcp_global": tcp_global,
        "mtu_diagnostics": mtu_list,
        "network_profiles": profiles,
        "qos_policies": qos_policies,
    }


def _known_interfaces() -> List[str]:
    return [i["name"] for i in get_interface_stats().get("interfaces", [])]


def flush_dns_cache() -> Dict[str, Any]:
    """Safe, non-elevated DNS resolver cache flush with pre/post DNS timing verification."""
    pre = measure_dns_tcp_tls_http("www.cloudflare.com")
    snapshot_id = db.execute(
        """
        INSERT INTO optimization_snapshots
        (created_at, action_id, target, description, pre_state_json, post_state_json, verification_passed)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (time.time(), "flush_dns_cache", "Windows DNS Client", "Flush local DNS resolver cache", json.dumps(pre), None, 0),
    )

    if not is_windows():
        return {
            "success": False,
            "snapshot_id": snapshot_id,
            "reason": "ipconfig /flushdns is a Windows operation.",
        }

    code, out, err = run_safe_command(["ipconfig", "/flushdns"], timeout_sec=6)
    post = measure_dns_tcp_tls_http("www.cloudflare.com")
    passed = code == 0 and post.get("dns_lookup_ms") is not None

    db.execute(
        "UPDATE optimization_snapshots SET post_state_json = ?, verification_passed = ? WHERE id = ?",
        (json.dumps(post), 1 if passed else 0, snapshot_id),
    )
    db.log_event("INFO", "PulseBoost", "Flushed Windows DNS cache", {"passed": passed, "stdout": out.strip()})

    return {
        "success": passed,
        "snapshot_id": snapshot_id,
        "pre_verification": pre,
        "post_verification": post,
        "output": out.strip() or err.strip(),
        "rollback_available": False,
    }


def apply_dns_servers(interface_name: str, primary_ip: str, secondary_ip: Optional[str] = None) -> Dict[str, Any]:
    """Set DNS servers on a validated Windows interface with pre-change snapshot and post-change verification."""
    safe_iface = validate_interface_name(interface_name, _known_interfaces())
    safe_primary = validate_ip_address(primary_ip)
    safe_secondary = validate_ip_address(secondary_ip) if secondary_ip else None

    if not is_windows():
        return {"success": False, "requires_elevation": False, "reason": "Only supported on Windows hosts."}

    if not is_admin():
        return {
            "success": False,
            "requires_elevation": True,
            "reason": "Changing interface DNS servers requires Administrator privileges.",
            "suggested_command": f"Set-DnsClientServerAddress -InterfaceAlias '{safe_iface}' -ServerAddresses @('{safe_primary}')",
        }

    pre_dns = get_active_dns_servers()
    pre_probe = measure_dns_tcp_tls_http("www.cloudflare.com")
    snapshot_id = db.execute(
        """
        INSERT INTO optimization_snapshots
        (created_at, action_id, target, description, pre_state_json, verification_passed)
        VALUES (?, ?, ?, ?, ?, 0)
        """,
        (
            time.time(),
            "set_dns_servers",
            safe_iface,
            f"Set DNS to {safe_primary}" + (f", {safe_secondary}" if safe_secondary else ""),
            json.dumps({"interface": safe_iface, "dns_servers": pre_dns, "probe": pre_probe}),
        ),
    )

    addr_expr = f"@('{safe_primary}','{safe_secondary}')" if safe_secondary else f"@('{safe_primary}')"
    code, out, err = run_safe_command(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            f"Set-DnsClientServerAddress -InterfaceAlias '{safe_iface}' -ServerAddresses {addr_expr}",
        ],
        timeout_sec=10,
    )
    post_probe = measure_dns_tcp_tls_http("www.cloudflare.com")
    passed = code == 0 and post_probe.get("dns_lookup_ms") is not None

    db.execute(
        "UPDATE optimization_snapshots SET post_state_json = ?, verification_passed = ? WHERE id = ?",
        (json.dumps({"dns_servers": get_active_dns_servers(), "probe": post_probe}), 1 if passed else 0, snapshot_id),
    )
    db.log_event("INFO", "PulseBoost", f"Applied DNS {safe_primary} on {safe_iface}", {"passed": passed})

    return {
        "success": passed,
        "snapshot_id": snapshot_id,
        "pre_dns": pre_dns,
        "post_dns": get_active_dns_servers(),
        "post_verification": post_probe,
        "error": err.strip() if code != 0 else None,
        "rollback_available": True,
    }


def reset_dns_to_dhcp(interface_name: str) -> Dict[str, Any]:
    """Restore automatic DHCP-provided DNS servers on the specified Windows interface."""
    safe_iface = validate_interface_name(interface_name, _known_interfaces())
    if not is_windows():
        return {"success": False, "reason": "Only supported on Windows hosts."}
    if not is_admin():
        return {
            "success": False,
            "requires_elevation": True,
            "reason": "Resetting DNS to DHCP requires Administrator privileges.",
        }

    pre_dns = get_active_dns_servers()
    snapshot_id = db.execute(
        """
        INSERT INTO optimization_snapshots
        (created_at, action_id, target, description, pre_state_json, verification_passed)
        VALUES (?, ?, ?, ?, ?, 0)
        """,
        (time.time(), "reset_dns_dhcp", safe_iface, "Restore DHCP DNS", json.dumps({"interface": safe_iface, "dns_servers": pre_dns})),
    )
    code, _, err = run_safe_command(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            f"Set-DnsClientServerAddress -InterfaceAlias '{safe_iface}' -ResetServerAddresses",
        ],
        timeout_sec=10,
    )
    post_probe = measure_dns_tcp_tls_http("www.cloudflare.com")
    passed = code == 0 and post_probe.get("dns_lookup_ms") is not None
    db.execute(
        "UPDATE optimization_snapshots SET post_state_json = ?, verification_passed = ? WHERE id = ?",
        (json.dumps({"dns_servers": get_active_dns_servers(), "probe": post_probe}), 1 if passed else 0, snapshot_id),
    )
    return {"success": passed, "snapshot_id": snapshot_id, "post_dns": get_active_dns_servers(), "error": err.strip() or None}


def set_nic_power_saving(interface_name: str, allow_power_off: bool) -> Dict[str, Any]:
    """Disable or re-enable Windows turning off the Wi-Fi adapter to save power (common cause of drops)."""
    safe_iface = validate_interface_name(interface_name, _known_interfaces())
    if not is_windows():
        return {"success": False, "reason": "Only supported on Windows hosts."}
    if not is_admin():
        return {
            "success": False,
            "requires_elevation": True,
            "reason": "Modifying adapter power management requires Administrator privileges.",
        }

    pre_ping = ping_host("1.1.1.1", count=2)
    snapshot_id = db.execute(
        """
        INSERT INTO optimization_snapshots
        (created_at, action_id, target, description, pre_state_json, verification_passed)
        VALUES (?, ?, ?, ?, ?, 0)
        """,
        (
            time.time(),
            "enable_nic_power_saving" if allow_power_off else "disable_nic_power_saving",
            safe_iface,
            f"Set AllowComputerToTurnOffDevice={allow_power_off}",
            json.dumps({"interface": safe_iface, "allow_power_off": not allow_power_off}),
        ),
    )
    flag = "$true" if allow_power_off else "$false"
    code, _, err = run_safe_command(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            f"Set-NetAdapterPowerManagement -Name '{safe_iface}' -AllowComputerToTurnOffDevice {flag} -NoRestart",
        ],
        timeout_sec=10,
    )
    post_ping = ping_host("1.1.1.1", count=2)
    passed = code == 0 and post_ping.get("reachable", False)
    db.execute(
        "UPDATE optimization_snapshots SET post_state_json = ?, verification_passed = ? WHERE id = ?",
        (json.dumps({"pre_ping": pre_ping, "post_ping": post_ping}), 1 if passed else 0, snapshot_id),
    )
    return {"success": passed, "snapshot_id": snapshot_id, "error": err.strip() if code != 0 else None}


def rollback_snapshot(snapshot_id: int) -> Dict[str, Any]:
    """Roll back an optimization snapshot to its recorded pre-change configuration."""
    rows = db.query("SELECT * FROM optimization_snapshots WHERE id = ?", (snapshot_id,))
    if not rows:
        return {"success": False, "reason": "Snapshot not found."}
    snap = rows[0]
    if snap["rolled_back"]:
        return {"success": False, "reason": "Snapshot was already rolled back."}

    pre = json.loads(snap["pre_state_json"])
    action_id = snap["action_id"]
    target = snap["target"]

    if action_id == "set_dns_servers":
        prev_dns = pre.get("dns_servers") or []
        if not prev_dns:
            res = reset_dns_to_dhcp(target)
        else:
            res = apply_dns_servers(target, prev_dns[0], prev_dns[1] if len(prev_dns) > 1 else None)
    elif action_id in ("disable_nic_power_saving", "enable_nic_power_saving"):
        res = set_nic_power_saving(target, bool(pre.get("allow_power_off", True)))
    else:
        return {"success": False, "reason": f"Action {action_id} does not support automated rollback."}

    if res.get("success"):
        db.execute(
            "UPDATE optimization_snapshots SET rolled_back = 1, rolled_back_at = ? WHERE id = ?",
            (time.time(), snapshot_id),
        )
    return {"success": bool(res.get("success")), "details": res}


def list_snapshots(limit: int = 25) -> List[Dict[str, Any]]:
    return db.query(
        "SELECT * FROM optimization_snapshots ORDER BY created_at DESC LIMIT ?",
        (limit,),
    )
