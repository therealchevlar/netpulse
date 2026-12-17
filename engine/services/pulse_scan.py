"""Module 1: PulseScan — Real network diagnostics, active probes, WLAN inspection, and speed/bufferbloat tests."""

from __future__ import annotations

import os
import re
import socket
import ssl
import statistics
import time
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

try:
    import psutil
except ImportError:
    psutil = None  # type: ignore

from ..core.capabilities import is_windows
from ..core.security import run_safe_command, validate_host_or_ip

# Track previous NIC counters to compute real local interface throughput (bytes/sec -> Mbps)
_prev_io: Dict[str, Tuple[float, int, int]] = {}


def _channel_to_band(channel: Optional[int]) -> Optional[str]:
    if channel is None:
        return None
    if 1 <= channel <= 14:
        return "2.4 GHz"
    if 32 <= channel <= 177:
        return "5 GHz"
    if channel > 177:
        return "6 GHz"
    return "Unknown"


def get_default_gateway() -> Optional[str]:
    """Detect the active default IPv4 gateway without external tools."""
    if is_windows():
        try:
            code, out, _ = run_safe_command(["route", "print", "0.0.0.0"], timeout_sec=5)
            if code == 0:
                for line in out.splitlines():
                    parts = line.split()
                    if len(parts) >= 4 and parts[0] == "0.0.0.0" and parts[1] == "0.0.0.0":
                        gw = parts[2]
                        if re.match(r"^\d+\.\d+\.\d+\.\d+$", gw):
                            return gw
        except Exception:
            pass
    else:
        try:
            with open("/proc/net/route", "r", encoding="utf-8") as fh:
                for line in fh.readlines()[1:]:
                    fields = line.strip().split()
                    if len(fields) >= 3 and fields[1] == "00000000":
                        gw_hex = fields[2]
                        ip_bytes = bytes.fromhex(gw_hex)
                        return ".".join(str(b) for b in reversed(ip_bytes))
        except Exception:
            pass
    return None


def get_active_dns_servers() -> List[str]:
    """Inspect currently configured DNS resolvers on the host."""
    servers: List[str] = []
    if is_windows():
        try:
            code, out, _ = run_safe_command(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "Get-DnsClientServerAddress -AddressFamily IPv4 | Select-Object -ExpandProperty ServerAddresses",
                ],
                timeout_sec=6,
            )
            if code == 0:
                for line in out.splitlines():
                    ip = line.strip()
                    if re.match(r"^\d+\.\d+\.\d+\.\d+$", ip) and ip not in servers:
                        servers.append(ip)
        except Exception:
            pass
    else:
        try:
            with open("/etc/resolv.conf", "r", encoding="utf-8") as fh:
                for line in fh:
                    if line.strip().startswith("nameserver"):
                        parts = line.strip().split()
                        if len(parts) >= 2 and parts[1] not in servers:
                            servers.append(parts[1])
        except Exception:
            pass
    return servers


def get_windows_wlan_info() -> Dict[str, Any]:
    """Parse real Windows WLAN interface properties via netsh wlan show interfaces."""
    if not is_windows():
        return {
            "supported": False,
            "reason": "Windows WLAN API (netsh wlan) is only available on Windows hosts.",
        }
    try:
        code, out, err = run_safe_command(["netsh", "wlan", "show", "interfaces"], timeout_sec=5)
    except Exception as exc:
        return {"supported": False, "reason": str(exc)}

    if code != 0 or not out.strip():
        return {
            "supported": False,
            "reason": err.strip() or "No wireless interface found or WLAN AutoConfig service stopped.",
        }

    info: Dict[str, Any] = {"supported": True}
    for raw_line in out.splitlines():
        if ":" not in raw_line:
            continue
        key, val = raw_line.split(":", 1)
        k = key.strip().lower()
        v = val.strip()
        if k == "name":
            info["interface_name"] = v
        elif k == "description":
            info["adapter_description"] = v
        elif k == "state":
            info["state"] = v
        elif k == "ssid":
            info["ssid"] = v
        elif k in ("ap bssid", "bssid"):
            info["bssid"] = v
        elif k == "radio type":
            info["radio_type"] = v
        elif k == "authentication":
            info["authentication"] = v
        elif k == "cipher":
            info["cipher"] = v
        elif k == "channel":
            try:
                ch = int(v)
                info["channel"] = ch
                info["band"] = _channel_to_band(ch)
            except ValueError:
                pass
        elif k.startswith("receive rate"):
            try:
                info["rx_link_rate_mbps"] = float(v)
            except ValueError:
                pass
        elif k.startswith("transmit rate"):
            try:
                info["tx_link_rate_mbps"] = float(v)
            except ValueError:
                pass
        elif k == "signal":
            try:
                pct = int(v.rstrip("%").strip())
                info["signal_quality_pct"] = pct
                # Windows netsh signal % approximates RSSI linearly from -100 dBm (0%) to -50 dBm (100%)
                info["rssi_estimated_dbm"] = round((pct / 2.0) - 100)
                info["rssi_note"] = "Estimated from Windows Signal % (100% ≈ -50 dBm, 0% ≈ -100 dBm)"
            except ValueError:
                pass
        elif k == "rssi":
            try:
                info["rssi_dbm"] = int(v)
            except ValueError:
                pass

    return info


def get_interface_stats() -> Dict[str, Any]:
    """Collect real local NIC link states and instantaneous interface throughput via psutil."""
    if psutil is None:
        return {"supported": False, "interfaces": [], "total_rx_mbps": None, "total_tx_mbps": None}

    now = time.monotonic()
    stats = psutil.net_if_stats()
    io_counters = psutil.net_io_counters(pernic=True)
    addrs = psutil.net_if_addrs()

    interfaces: List[Dict[str, Any]] = []
    total_rx_mbps = 0.0
    total_tx_mbps = 0.0
    measured_delta = False

    for name, st in stats.items():
        io = io_counters.get(name)
        ipv4 = None
        ipv6 = None
        mac = None
        for addr in addrs.get(name, []):
            if addr.family == socket.AF_INET:
                ipv4 = addr.address
            elif addr.family == socket.AF_INET6 and not addr.address.startswith("fe80"):
                ipv6 = addr.address
            elif hasattr(psutil, "AF_LINK") and addr.family == psutil.AF_LINK:
                mac = addr.address

        rx_mbps = 0.0
        tx_mbps = 0.0
        if io is not None:
            prev = _prev_io.get(name)
            if prev is not None:
                prev_t, prev_rx, prev_tx = prev
                dt = max(0.1, now - prev_t)
                rx_mbps = max(0.0, ((io.bytes_recv - prev_rx) * 8.0) / (dt * 1_000_000))
                tx_mbps = max(0.0, ((io.bytes_sent - prev_tx) * 8.0) / (dt * 1_000_000))
                measured_delta = True
            _prev_io[name] = (now, io.bytes_recv, io.bytes_sent)

        if st.isup and name.lower() not in ("lo", "loopback pseudo-interface 1"):
            total_rx_mbps += rx_mbps
            total_tx_mbps += tx_mbps

        interfaces.append(
            {
                "name": name,
                "is_up": st.isup,
                "speed_mbps": st.speed if st.speed > 0 else None,
                "mtu": st.mtu,
                "ipv4": ipv4,
                "ipv6": ipv6,
                "mac": mac,
                "rx_throughput_mbps": round(rx_mbps, 3) if measured_delta else None,
                "tx_throughput_mbps": round(tx_mbps, 3) if measured_delta else None,
                "bytes_recv": io.bytes_recv if io else None,
                "bytes_sent": io.bytes_sent if io else None,
                "errin": io.errin if io else 0,
                "errout": io.errout if io else 0,
                "dropin": io.dropin if io else 0,
                "dropout": io.dropout if io else 0,
            }
        )

    return {
        "supported": True,
        "interfaces": interfaces,
        "total_rx_mbps": round(total_rx_mbps, 3) if measured_delta else None,
        "total_tx_mbps": round(total_tx_mbps, 3) if measured_delta else None,
        "measurement_scope": "local_interface_counters",
    }


def ping_host(host: str, count: int = 3, timeout_ms: int = 1200) -> Dict[str, Any]:
    """Perform a real ICMP ping using OS ping binary (safe allowlisted invocation)."""
    safe_host = validate_host_or_ip(host)
    if is_windows():
        args = ["ping", "-n", str(count), "-w", str(timeout_ms), safe_host]
    else:
        timeout_s = max(1, round(timeout_ms / 1000))
        args = ["ping", "-c", str(count), "-W", str(timeout_s), safe_host]

    try:
        code, out, _ = run_safe_command(args, timeout_sec=max(4, count * 2 + 2))
    except Exception as exc:
        return {
            "host": safe_host,
            "reachable": False,
            "avg_ms": None,
            "min_ms": None,
            "max_ms": None,
            "jitter_ms": None,
            "packet_loss_pct": 100.0,
            "error": str(exc),
        }

    # Parse individual RTT samples from Windows ("time=12ms" or "time<1ms") and Linux ("time=12.3 ms")
    samples: List[float] = []
    for match in re.finditer(r"time[=<]\s*([\d.]+)\s*ms", out, re.IGNORECASE):
        try:
            samples.append(float(match.group(1)))
        except ValueError:
            pass

    loss_match = re.search(r"(\d+(?:\.\d+)?)%\s*(?:packet\s*)?loss", out, re.IGNORECASE)
    if loss_match:
        loss_pct = float(loss_match.group(1))
    else:
        loss_pct = 0.0 if samples else 100.0

    if not samples:
        return {
            "host": safe_host,
            "reachable": code == 0 and loss_pct < 100.0,
            "avg_ms": None,
            "min_ms": None,
            "max_ms": None,
            "jitter_ms": None,
            "packet_loss_pct": loss_pct,
        }

    jitter = 0.0
    if len(samples) >= 2:
        diffs = [abs(samples[i] - samples[i - 1]) for i in range(1, len(samples))]
        jitter = statistics.mean(diffs)

    return {
        "host": safe_host,
        "reachable": True,
        "avg_ms": round(statistics.mean(samples), 2),
        "min_ms": round(min(samples), 2),
        "max_ms": round(max(samples), 2),
        "jitter_ms": round(jitter, 2),
        "packet_loss_pct": round(loss_pct, 1),
        "samples_ms": samples,
    }


def measure_dns_tcp_tls_http(domain: str = "www.cloudflare.com") -> Dict[str, Any]:
    """Measure real DNS resolution, TCP handshake, TLS handshake, and HTTP response durations."""
    safe_domain = validate_host_or_ip(domain)
    result: Dict[str, Any] = {
        "target": safe_domain,
        "dns_lookup_ms": None,
        "tcp_connect_ms": None,
        "tls_handshake_ms": None,
        "http_response_ms": None,
        "ipv4_supported": False,
        "ipv6_supported": False,
        "error": None,
    }

    t0 = time.perf_counter()
    try:
        addr_info = socket.getaddrinfo(safe_domain, 443, type=socket.SOCK_STREAM)
        dns_ms = (time.perf_counter() - t0) * 1000
        result["dns_lookup_ms"] = round(dns_ms, 2)
        result["ipv4_supported"] = any(a[0] == socket.AF_INET for a in addr_info)
        result["ipv6_supported"] = any(a[0] == socket.AF_INET6 for a in addr_info)
    except Exception as exc:
        result["error"] = f"DNS resolution failed: {exc}"
        return result

    # TCP connect timing
    t_tcp = time.perf_counter()
    sock = None
    try:
        sock = socket.create_connection((safe_domain, 443), timeout=4.0)
        result["tcp_connect_ms"] = round((time.perf_counter() - t_tcp) * 1000, 2)

        # TLS handshake timing
        ctx = ssl.create_default_context()
        t_tls = time.perf_counter()
        with ctx.wrap_socket(sock, server_hostname=safe_domain) as ssock:
            result["tls_handshake_ms"] = round((time.perf_counter() - t_tls) * 1000, 2)

            # HTTP HEAD timing over established TLS socket
            t_http = time.perf_counter()
            req = f"HEAD / HTTP/1.1\r\nHost: {safe_domain}\r\nConnection: close\r\nUser-Agent: NetPulseAI/1.0\r\n\r\n"
            ssock.sendall(req.encode("ascii"))
            _ = ssock.recv(256)
            result["http_response_ms"] = round((time.perf_counter() - t_http) * 1000, 2)
    except Exception as exc:
        result["error"] = f"Connection probe failed: {exc}"
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass

    return result


def detect_captive_portal() -> Dict[str, Any]:
    """Check standard OS connectivity endpoint to detect captive portal interception."""
    test_url = "http://connectivitycheck.gstatic.com/generate_204"
    try:
        req = urllib.request.Request(test_url, headers={"User-Agent": "NetPulseAI/1.0"})
        with urllib.request.urlopen(req, timeout=3.5) as resp:
            if resp.status == 204:
                return {"captive_portal_detected": False, "status_code": 204}
            return {
                "captive_portal_detected": True,
                "status_code": resp.status,
                "redirect_url": resp.geturl(),
            }
    except Exception as exc:
        return {"captive_portal_detected": False, "error": str(exc)}


def lookup_public_ip() -> Dict[str, Any]:
    """Optional external lookup to identify current public IP address."""
    try:
        req = urllib.request.Request("https://api.ipify.org?format=json", headers={"User-Agent": "NetPulseAI/1.0"})
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            import json
            data = json.loads(resp.read().decode("utf-8"))
            return {"supported": True, "public_ip": data.get("ip")}
    except Exception as exc:
        return {"supported": False, "public_ip": None, "error": str(exc)}


def run_internet_speed_test(mode: str = "lightweight") -> Dict[str, Any]:
    """
    Execute a real internet throughput + bufferbloat test against Cloudflare's public speed endpoints.
    Separates actual WAN internet speed from local interface psutil counters.
    mode='lightweight' (~2MB download, ~512KB upload) avoids saturating slow 1-2 Mbps connections.
    mode='full' (~12MB download, ~2MB upload).
    """
    dl_bytes = 2_000_000 if mode == "lightweight" else 12_000_000
    ul_bytes = 500_000 if mode == "lightweight" else 2_000_000

    idle_ping = ping_host("1.1.1.1", count=4, timeout_ms=1500)
    idle_ms = idle_ping.get("avg_ms")

    # Download stream + loaded latency check
    dl_url = f"https://speed.cloudflare.com/__down?bytes={dl_bytes}"
    downloaded = 0
    dl_mbps: Optional[float] = None
    loaded_dl_ms: Optional[float] = None
    dl_error: Optional[str] = None

    t_start = time.perf_counter()
    try:
        req = urllib.request.Request(dl_url, headers={"User-Agent": "NetPulseAI/1.0"})
        with urllib.request.urlopen(req, timeout=18.0) as resp:
            mid_checked = False
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                downloaded += len(chunk)
                if not mid_checked and downloaded >= dl_bytes * 0.35:
                    mid_checked = True
                    loaded_probe = ping_host("1.1.1.1", count=2, timeout_ms=1800)
                    loaded_dl_ms = loaded_probe.get("avg_ms")
        elapsed = max(0.05, time.perf_counter() - t_start)
        dl_mbps = round((downloaded * 8.0) / (elapsed * 1_000_000), 2)
    except Exception as exc:
        dl_error = str(exc)

    # Upload stream + loaded latency check
    ul_mbps: Optional[float] = None
    loaded_ul_ms: Optional[float] = None
    ul_error: Optional[str] = None
    payload = os.urandom(ul_bytes)
    t_ul = time.perf_counter()
    try:
        req = urllib.request.Request(
            "https://speed.cloudflare.com/__up",
            data=payload,
            method="POST",
            headers={"User-Agent": "NetPulseAI/1.0", "Content-Type": "application/octet-stream"},
        )
        with urllib.request.urlopen(req, timeout=18.0) as resp:
            _ = resp.read(128)
        elapsed_ul = max(0.05, time.perf_counter() - t_ul)
        ul_mbps = round((ul_bytes * 8.0) / (elapsed_ul * 1_000_000), 2)
        loaded_ul_probe = ping_host("1.1.1.1", count=2, timeout_ms=1800)
        loaded_ul_ms = loaded_ul_probe.get("avg_ms")
    except Exception as exc:
        ul_error = str(exc)

    # Compute bufferbloat grade based on loaded latency delta
    bufferbloat_grade = "Unavailable"
    bloat_delta_ms: Optional[float] = None
    if idle_ms is not None and (loaded_dl_ms is not None or loaded_ul_ms is not None):
        peak_loaded = max(v for v in (loaded_dl_ms, loaded_ul_ms) if v is not None)
        bloat_delta_ms = round(max(0.0, peak_loaded - idle_ms), 1)
        if bloat_delta_ms < 5:
            bufferbloat_grade = "A+"
        elif bloat_delta_ms < 30:
            bufferbloat_grade = "A"
        elif bloat_delta_ms < 60:
            bufferbloat_grade = "B"
        elif bloat_delta_ms < 200:
            bufferbloat_grade = "C"
        elif bloat_delta_ms < 400:
            bufferbloat_grade = "D"
        else:
            bufferbloat_grade = "F"

    return {
        "timestamp": time.time(),
        "test_type": mode,
        "measurement_scope": "wan_internet_speed_test",
        "server_label": "Cloudflare Edge (speed.cloudflare.com)",
        "download_mbps": dl_mbps,
        "upload_mbps": ul_mbps,
        "idle_latency_ms": idle_ms,
        "loaded_download_latency_ms": loaded_dl_ms,
        "loaded_upload_latency_ms": loaded_ul_ms,
        "bufferbloat_delta_ms": bloat_delta_ms,
        "bufferbloat_grade": bufferbloat_grade,
        "errors": [e for e in (dl_error, ul_error) if e],
    }


def collect_snapshot(include_public_ip: bool = False) -> Dict[str, Any]:
    """Collect a full lightweight diagnostic snapshot without saturating bandwidth."""
    gateway = get_default_gateway()
    gw_ping = ping_host(gateway, count=2, timeout_ms=800) if gateway else {
        "host": None,
        "reachable": False,
        "avg_ms": None,
        "jitter_ms": None,
        "packet_loss_pct": 100.0,
    }
    ext_ping = ping_host("1.1.1.1", count=3, timeout_ms=1200)
    proto_probe = measure_dns_tcp_tls_http("www.cloudflare.com")
    wlan = get_windows_wlan_info()
    nic_stats = get_interface_stats()
    dns_servers = get_active_dns_servers()

    if ext_ping.get("reachable"):
        status = "online" if (ext_ping.get("packet_loss_pct", 0) or 0) < 15 else "degraded"
    elif gw_ping.get("reachable"):
        status = "gateway_only"
    else:
        status = "offline"

    public_ip_info = lookup_public_ip() if include_public_ip else None

    return {
        "timestamp": time.time(),
        "connectivity_status": status,
        "default_gateway": gateway,
        "gateway_ping": gw_ping,
        "external_ping": ext_ping,
        "protocol_timings": proto_probe,
        "wlan": wlan,
        "interfaces": nic_stats,
        "dns_servers": dns_servers,
        "public_ip": public_ip_info,
    }
