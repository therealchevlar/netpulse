"""Module 4: PulseDNS — Real multi-resolver DNS benchmarking with randomized ordering and caching separation."""

from __future__ import annotations

import random
import socket
import statistics
import time
import uuid
from typing import Any, Dict, List, Optional

try:
    import dns.resolver
    import dns.exception
    HAS_DNSPYTHON = True
except ImportError:
    HAS_DNSPYTHON = False

from ..core.database import db
from ..core.security import validate_ip_address
from .pulse_scan import get_active_dns_servers

DEFAULT_RESOLVERS: List[Dict[str, str]] = [
    {"name": "Cloudflare", "ip": "1.1.1.1", "secondary": "1.0.0.1"},
    {"name": "Google Public DNS", "ip": "8.8.8.8", "secondary": "8.8.4.4"},
    {"name": "Quad9", "ip": "9.9.9.9", "secondary": "149.112.112.112"},
]

TEST_DOMAINS = [
    "cloudflare.com",
    "google.com",
    "microsoft.com",
    "github.com",
    "wikipedia.org",
]


def _query_resolver(resolver_ip: str, domain: str, timeout_sec: float = 2.0) -> Optional[float]:
    """Query a specific DNS server IP directly for an A record and return RTT in ms, or None on timeout/failure."""
    if HAS_DNSPYTHON:
        res = dns.resolver.Resolver(configure=False)
        res.nameservers = [resolver_ip]
        res.timeout = timeout_sec
        res.lifetime = timeout_sec
        t0 = time.perf_counter()
        try:
            res.resolve(domain, "A")
            return round((time.perf_counter() - t0) * 1000, 2)
        except Exception:
            return None

    # Stdlib UDP DNS A-record query fallback (works without dnspython)
    tx_id = random.randint(0, 65535).to_bytes(2, "big")
    flags = b"\x01\x00"  # standard recursive query
    counts = b"\x00\x01\x00\x00\x00\x00\x00\x00"
    qname = b"".join(bytes([len(p)]) + p.encode("ascii") for p in domain.split(".")) + b"\x00"
    qtype_qclass = b"\x00\x01\x00\x01"
    packet = tx_id + flags + counts + qname + qtype_qclass

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(timeout_sec)
    t0 = time.perf_counter()
    try:
        sock.sendto(packet, (resolver_ip, 53))
        data, _ = sock.recvfrom(512)
        if len(data) >= 12 and data[:2] == tx_id:
            return round((time.perf_counter() - t0) * 1000, 2)
        return None
    except Exception:
        return None
    finally:
        sock.close()


def run_dns_benchmark(custom_resolvers: Optional[List[Dict[str, str]]] = None, rounds: int = 3) -> Dict[str, Any]:
    """Benchmark ISP DNS + public resolvers + custom resolvers in randomized order."""
    candidates: List[Dict[str, str]] = []
    isp_servers = get_active_dns_servers()
    if isp_servers:
        candidates.append({"name": f"Current ISP/DHCP ({isp_servers[0]})", "ip": isp_servers[0], "is_current": "true"})

    seen_ips = {c["ip"] for c in candidates}
    for r in DEFAULT_RESOLVERS:
        if r["ip"] not in seen_ips:
            candidates.append(r)
            seen_ips.add(r["ip"])

    for cr in custom_resolvers or []:
        ip = validate_ip_address(cr["ip"])
        if ip not in seen_ips:
            candidates.append({"name": cr.get("name", f"Custom ({ip})"), "ip": ip})
            seen_ips.add(ip)

    cached_samples: Dict[str, List[float]] = {c["ip"]: [] for c in candidates}
    uncached_samples: Dict[str, List[float]] = {c["ip"]: [] for c in candidates}
    attempts: Dict[str, int] = {c["ip"]: 0 for c in candidates}
    failures: Dict[str, int] = {c["ip"]: 0 for c in candidates}

    # Randomized order per round to avoid temporal bias
    for _ in range(max(1, min(rounds, 6))):
        order = list(candidates)
        random.shuffle(order)
        for c in order:
            ip = c["ip"]
            domain = random.choice(TEST_DOMAINS)
            # Cached lookup test
            attempts[ip] += 1
            c_ms = _query_resolver(ip, domain)
            if c_ms is not None:
                cached_samples[ip].append(c_ms)
            else:
                failures[ip] += 1

            # Uncached lookup test (unique nonce subdomain to bypass resolver cache)
            nonce_domain = f"np-{uuid.uuid4().hex[:8]}.{domain}"
            attempts[ip] += 1
            u_ms = _query_resolver(ip, nonce_domain)
            if u_ms is not None:
                uncached_samples[ip].append(u_ms)
            else:
                failures[ip] += 1

    results: List[Dict[str, Any]] = []
    ts = time.time()
    for c in candidates:
        ip = c["ip"]
        all_samples = cached_samples[ip] + uncached_samples[ip]
        total = max(1, attempts[ip])
        fail_count = failures[ip]
        timeout_rate = round((fail_count / total) * 100, 1)
        success_rate = round(100.0 - timeout_rate, 1)

        median_ms = round(statistics.median(all_samples), 2) if all_samples else None
        p95_ms = round(sorted(all_samples)[int(len(all_samples) * 0.95) - 1], 2) if len(all_samples) >= 2 else median_ms
        jitter_ms = round(statistics.stdev(all_samples), 2) if len(all_samples) >= 2 else 0.0
        cached_avg = round(statistics.mean(cached_samples[ip]), 2) if cached_samples[ip] else None
        uncached_avg = round(statistics.mean(uncached_samples[ip]), 2) if uncached_samples[ip] else None

        entry = {
            "name": c["name"],
            "ip": ip,
            "is_current": ip in isp_servers,
            "median_ms": median_ms,
            "p95_ms": p95_ms,
            "jitter_ms": jitter_ms,
            "cached_avg_ms": cached_avg,
            "uncached_avg_ms": uncached_avg,
            "timeout_rate_pct": timeout_rate,
            "success_rate_pct": success_rate,
            "samples": len(all_samples),
        }
        results.append(entry)

        db.execute(
            """
            INSERT INTO dns_benchmarks
            (timestamp, resolver_name, resolver_ip, median_ms, p95_ms, jitter_ms, timeout_rate_pct, success_rate_pct, cached_vs_uncached_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ts,
                entry["name"],
                entry["ip"],
                entry["median_ms"],
                entry["p95_ms"],
                entry["jitter_ms"],
                entry["timeout_rate_pct"],
                entry["success_rate_pct"],
                f'{{"cached_avg_ms": {cached_avg or "null"}, "uncached_avg_ms": {uncached_avg or "null"}}}',
            ),
        )

    # Rank viable resolvers (require >= 70% success rate, lowest median + penalty for jitter/timeouts)
    viable = [r for r in results if r["median_ms"] is not None and r["success_rate_pct"] >= 70.0]
    viable.sort(key=lambda r: (r["median_ms"] or 9999) + (r["jitter_ms"] or 0) * 0.5 + r["timeout_rate_pct"] * 2.0)
    recommended = viable[0] if viable else None

    return {
        "timestamp": ts,
        "results": results,
        "recommended": recommended,
        "explanation": (
            "DNS optimization accelerates initial hostname lookups (reducing page start delay and timeout stalls) "
            "but does not increase raw ISP physical download/upload bandwidth."
        ),
    }
