"""Module 3: PulseHeal — Staged automated network recovery with verification, cooldowns, lockouts & kill switch."""

from __future__ import annotations

import json
import time
from collections import deque
from typing import Any, Deque, Dict, Optional

from ..core.capabilities import is_admin, is_windows
from ..core.config import config
from ..core.database import db
from ..core.security import run_safe_command, validate_profile_name
from .pulse_scan import (
    detect_captive_portal,
    get_default_gateway,
    get_windows_wlan_info,
    measure_dns_tcp_tls_http,
    ping_host,
)


class RecoveryEngine:
    def __init__(self) -> None:
        self.cooldown_seconds: int = 120
        self.max_retries_per_window: int = 3
        self.window_seconds: int = 1800  # 30 minutes
        self.last_recovery_ts: float = 0.0
        self.recent_attempts: Deque[float] = deque()
        self.lockout_until: float = 0.0

    def status(self) -> Dict[str, Any]:
        now = time.time()
        while self.recent_attempts and now - self.recent_attempts[0] > self.window_seconds:
            self.recent_attempts.popleft()
        cooldown_remaining = max(0, int(self.cooldown_seconds - (now - self.last_recovery_ts)))
        lockout_remaining = max(0, int(self.lockout_until - now))
        return {
            "emergency_disabled": config.emergency_heal_disabled,
            "cooldown_seconds": self.cooldown_seconds,
            "cooldown_remaining_sec": cooldown_remaining,
            "attempts_in_window": len(self.recent_attempts),
            "max_retries_per_window": self.max_retries_per_window,
            "lockout_remaining_sec": lockout_remaining,
            "history": db.query("SELECT * FROM recovery_actions ORDER BY timestamp DESC LIMIT 20"),
        }

    def set_emergency_disable(self, disabled: bool) -> Dict[str, Any]:
        config.emergency_heal_disabled = disabled
        db.log_event("WARN" if disabled else "INFO", "PulseHeal", f"Emergency recovery kill switch set to {disabled}")
        return self.status()

    def diagnose_fault_domain(self) -> Dict[str, Any]:
        """Step 1 & 2: Verify failure using multiple independent checks and classify probable fault domain."""
        wlan = get_windows_wlan_info()
        gateway = get_default_gateway()
        gw_ping = ping_host(gateway, count=3, timeout_ms=1000) if gateway else {"reachable": False, "packet_loss_pct": 100.0}
        ext_ping_cf = ping_host("1.1.1.1", count=3, timeout_ms=1200)
        ext_ping_gg = ping_host("8.8.8.8", count=3, timeout_ms=1200)
        dns_probe = measure_dns_tcp_tls_http("www.cloudflare.com")
        captive = detect_captive_portal()

        ext_ok = bool(ext_ping_cf.get("reachable") or ext_ping_gg.get("reachable"))
        gw_ok = bool(gw_ping.get("reachable"))
        dns_ok = dns_probe.get("dns_lookup_ms") is not None

        fault_domain = "healthy"
        recommended_stage = 0
        recommended_action = "none"

        if is_windows() and wlan.get("supported") and str(wlan.get("state", "")).lower() != "connected":
            fault_domain = "wifi_disconnected"
            recommended_stage = 2
            recommended_action = "reconnect_wifi_profile"
        elif captive.get("captive_portal_detected"):
            fault_domain = "captive_portal"
            recommended_stage = 0
            recommended_action = "user_captive_portal_login"
        elif not gw_ok:
            fault_domain = "gateway_unreachable"
            recommended_stage = 3
            recommended_action = "renew_dhcp_lease"
        elif gw_ok and ext_ok and not dns_ok:
            fault_domain = "dns_failure"
            recommended_stage = 1
            recommended_action = "flush_dns_cache"
        elif gw_ok and not ext_ok:
            fault_domain = "internet_upstream_failure"
            recommended_stage = 0
            recommended_action = "verify_isp_or_router"
        elif (ext_ping_cf.get("packet_loss_pct") or 0) >= 25.0:
            fault_domain = "severe_packet_loss"
            recommended_stage = 2
            recommended_action = "reconnect_wifi_profile"

        return {
            "fault_domain": fault_domain,
            "recommended_stage": recommended_stage,
            "recommended_action": recommended_action,
            "checks": {
                "wlan_state": wlan.get("state"),
                "gateway": gateway,
                "gateway_ping": gw_ping,
                "external_1_1_1_1": ext_ping_cf,
                "external_8_8_8_8": ext_ping_gg,
                "dns_ok": dns_ok,
                "captive_portal": captive,
            },
        }

    def execute_staged_recovery(self, force: bool = False, allow_adapter_restart: bool = False) -> Dict[str, Any]:
        """Execute least-disruptive staged recovery with strict guardrails."""
        if config.emergency_heal_disabled:
            return {"executed": False, "reason": "Emergency recovery kill switch is enabled."}

        now = time.time()
        if not force:
            if now < self.lockout_until:
                return {"executed": False, "reason": "Recovery lockout active after repeated failed attempts."}
            if now - self.last_recovery_ts < self.cooldown_seconds:
                return {"executed": False, "reason": "Recovery cooldown active to prevent adapter flapping."}

        while self.recent_attempts and now - self.recent_attempts[0] > self.window_seconds:
            self.recent_attempts.popleft()
        if len(self.recent_attempts) >= self.max_retries_per_window:
            self.lockout_until = now + 900
            return {"executed": False, "reason": "Max recovery attempts reached; 15-minute safety lockout engaged."}

        diagnosis = self.diagnose_fault_domain()
        domain = diagnosis["fault_domain"]
        if domain == "healthy":
            return {"executed": False, "reason": "Network checks are healthy. Healthy adapters are never reset.", "diagnosis": diagnosis}

        if not is_windows():
            return {"executed": False, "reason": "Windows recovery commands require a Windows host.", "diagnosis": diagnosis}

        self.last_recovery_ts = now
        self.recent_attempts.append(now)

        action_name = diagnosis["recommended_action"]
        stage = diagnosis["recommended_stage"]
        output = ""
        ran = False

        if action_name == "flush_dns_cache":
            code, out, err = run_safe_command(["ipconfig", "/flushdns"], timeout_sec=6)
            output = out or err
            ran = code == 0
        elif action_name == "reconnect_wifi_profile":
            wlan = get_windows_wlan_info()
            ssid = wlan.get("ssid")
            if ssid:
                safe_ssid = validate_profile_name(ssid)
                code, out, err = run_safe_command(["netsh", "wlan", "connect", f"name={safe_ssid}"], timeout_sec=8)
                output = out or err
                ran = code == 0
            else:
                output = "No saved SSID profile detected on active interface."
        elif action_name == "renew_dhcp_lease":
            code, out, err = run_safe_command(["ipconfig", "/renew"], timeout_sec=15)
            output = out or err
            ran = code == 0
            if not ran and allow_adapter_restart and is_admin():
                iface = get_windows_wlan_info().get("interface_name")
                if iface:
                    stage = 4
                    action_name = "restart_adapter"
                    code2, out2, err2 = run_safe_command(
                        [
                            "powershell.exe",
                            "-NoProfile",
                            "-NonInteractive",
                            "-Command",
                            f"Restart-NetAdapter -Name '{iface}' -Confirm:$false",
                        ],
                        timeout_sec=15,
                    )
                    output = out2 or err2
                    ran = code2 == 0
        else:
            output = "Fault domain is upstream ISP/captive portal; automated local reset skipped to avoid unnecessary disruption."

        time.sleep(1.5)
        post = self.diagnose_fault_domain()
        succeeded = post["fault_domain"] == "healthy"

        db.execute(
            """
            INSERT INTO recovery_actions
            (timestamp, fault_domain, stage, action_name, succeeded, verification_summary, details_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                time.time(),
                domain,
                stage,
                action_name,
                1 if succeeded else 0,
                f"Post-check status: {post['fault_domain']}",
                json.dumps({"ran": ran, "output": output.strip()}),
            ),
        )
        db.log_event("INFO", "PulseHeal", f"Executed stage {stage} ({action_name}) for {domain}", {"succeeded": succeeded})

        return {
            "executed": ran,
            "fault_domain": domain,
            "stage": stage,
            "action_name": action_name,
            "succeeded": succeeded,
            "output": output.strip(),
            "post_diagnosis": post,
        }


recovery_engine = RecoveryEngine()
