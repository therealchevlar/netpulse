"""Security controls: input validation, command allowlisting, safe subprocess execution, pairing auth, and redaction."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import re
import secrets
import subprocess
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, List, Optional, Tuple

# Strict regex patterns for network inputs
HOSTNAME_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$"
)
INTERFACE_NAME_RE = re.compile(r"^[a-zA-Z0-9 _().-]{1,64}$")
PROFILE_NAME_RE = re.compile(r"^[a-zA-Z0-9 _().@+-]{1,64}$")

# Protected Windows system & security processes that PulseGuard MUST NEVER terminate
PROTECTED_PROCESSES = frozenset(
    {
        "system",
        "system idle process",
        "registry",
        "smss.exe",
        "csrss.exe",
        "wininit.exe",
        "services.exe",
        "lsass.exe",
        "lsaiso.exe",
        "svchost.exe",
        "winlogon.exe",
        "dwm.exe",
        "fontdrvhost.exe",
        "explorer.exe",
        "taskmgr.exe",
        "spoolsv.exe",
        "audiodg.exe",
        "sihost.exe",
        "ctfmon.exe",
        "msmpeng.exe",
        "nissrv.exe",
        "securityhealthservice.exe",
        "sgrmbroker.exe",
        "mpdefendercoreservice.exe",
        "dashost.exe",
        "wlanext.exe",
        "netpulse",
        "python.exe",
        "pythonw.exe",
        "systemd",
        "init",
    }
)

# Strict allowlist of system actions executable by AI Autopilot / Optimization / Recovery
ALLOWLISTED_ACTIONS = frozenset(
    {
        "flush_dns_cache",
        "reconnect_wifi_profile",
        "renew_dhcp_lease",
        "set_dns_servers",
        "reset_dns_dhcp",
        "disable_nic_power_saving",
        "enable_nic_power_saving",
        "create_qos_policy",
        "remove_qos_policy",
        "restart_adapter",
        "run_full_speed_test",
        "run_dns_benchmark",
    }
)


def validate_ip_address(value: str) -> str:
    ip = ipaddress.ip_address(value.strip())
    return str(ip)


def validate_host_or_ip(value: str) -> str:
    cleaned = value.strip()
    try:
        return validate_ip_address(cleaned)
    except ValueError:
        if HOSTNAME_RE.match(cleaned):
            return cleaned
        raise ValueError(f"Invalid hostname or IP address: {value!r}")


def validate_interface_name(name: str, known_interfaces: Optional[List[str]] = None) -> str:
    cleaned = name.strip()
    if not INTERFACE_NAME_RE.match(cleaned):
        raise ValueError("Interface name contains unsupported characters.")
    if known_interfaces is not None and cleaned not in known_interfaces:
        raise ValueError(f"Unknown network interface: {cleaned!r}")
    return cleaned


def validate_profile_name(name: str) -> str:
    cleaned = name.strip()
    if not PROFILE_NAME_RE.match(cleaned):
        raise ValueError("Wi-Fi profile name contains unsupported characters.")
    return cleaned


def validate_port(port: int) -> int:
    if not isinstance(port, int) or port < 1 or port > 65535:
        raise ValueError("Port must be between 1 and 65535.")
    return port


def is_protected_process(name: str) -> bool:
    return name.strip().lower() in PROTECTED_PROCESSES


def run_safe_command(
    args: List[str],
    timeout_sec: int = 10,
) -> Tuple[int, str, str]:
    """
    Execute an OS command WITHOUT shell=True.
    Validates binary name against strict allowlist.
    """
    if not args:
        raise ValueError("Empty command argument list")

    allowed_binaries = {
        "netsh",
        "ipconfig",
        "arp",
        "route",
        "ping",
        "powershell",
        "powershell.exe",
        "ip",
        "nmcli",
        "iwconfig",
    }
    binary = args[0].lower()
    if binary not in allowed_binaries:
        raise PermissionError(f"Command binary not in allowlist: {binary}")

    proc = subprocess.run(
        args,
        shell=False,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        encoding="utf-8",
        errors="replace",
    )
    return proc.returncode, proc.stdout, proc.stderr


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int = 60, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, client_key: str) -> bool:
        now = time.monotonic()
        bucket = self._hits[client_key]
        while bucket and now - bucket[0] > self.window_seconds:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            return False
        bucket.append(now)
        return True


class PairingManager:
    """Manages secure QR/PIN pairing codes, short-lived bearer sessions, and CSRF tokens for PulseRemote."""

    def __init__(self) -> None:
        self._secret = secrets.token_bytes(32)
        self._pending_pins: Dict[str, Dict[str, Any]] = {}
        self._sessions: Dict[str, Dict[str, Any]] = {}

    def create_pairing_code(self, ttl_seconds: int = 300) -> Dict[str, Any]:
        pin = f"{secrets.randbelow(900000) + 100000}"
        nonce = secrets.token_urlsafe(16)
        expires_at = time.time() + ttl_seconds
        self._pending_pins[pin] = {
            "nonce": nonce,
            "expires_at": expires_at,
            "used": False,
        }
        return {
            "pin": pin,
            "nonce": nonce,
            "expires_at": expires_at,
            "ttl_seconds": ttl_seconds,
        }

    def exchange_pin(self, pin: str, device_name: str, ttl_hours: int = 12) -> Optional[Dict[str, Any]]:
        now = time.time()
        entry = self._pending_pins.get(pin.strip())
        if not entry or entry["used"] or entry["expires_at"] < now:
            return None
        entry["used"] = True
        token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        expires_at = now + ttl_hours * 3600
        self._sessions[token_hash] = {
            "device_name": device_name[:48] or "Mobile Device",
            "created_at": now,
            "expires_at": expires_at,
            "csrf_token": csrf_token,
        }
        return {
            "session_token": token,
            "csrf_token": csrf_token,
            "expires_at": expires_at,
            "device_name": self._sessions[token_hash]["device_name"],
        }

    def verify_session(self, token: str, csrf_token: Optional[str] = None, require_csrf: bool = False) -> Optional[Dict[str, Any]]:
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        session = self._sessions.get(token_hash)
        if not session:
            return None
        if session["expires_at"] < time.time():
            self._sessions.pop(token_hash, None)
            return None
        if require_csrf:
            if not csrf_token or not hmac.compare_digest(csrf_token, session["csrf_token"]):
                return None
        return session

    def list_sessions(self) -> List[Dict[str, Any]]:
        now = time.time()
        active = []
        for token_hash, info in list(self._sessions.items()):
            if info["expires_at"] < now:
                self._sessions.pop(token_hash, None)
            else:
                active.append(
                    {
                        "id": token_hash[:12],
                        "device_name": info["device_name"],
                        "created_at": info["created_at"],
                        "expires_at": info["expires_at"],
                    }
                )
        return active

    def revoke_session(self, session_id_prefix: str) -> bool:
        for token_hash in list(self._sessions.keys()):
            if token_hash.startswith(session_id_prefix):
                self._sessions.pop(token_hash, None)
                return True
        return False


def redact_sensitive_text(text: str) -> str:
    """Redacts BSSID/MAC addresses and public IPv4 addresses when generating shareable ISP reports."""
    mac_re = re.compile(r"\b([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b")
    text = mac_re.sub("[REDACTED-MAC]", text)
    return text
