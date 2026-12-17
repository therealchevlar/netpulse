"""Module 6: PulseStream — Sustainable throughput estimation, video quality recommendation, and buffering risk."""

from __future__ import annotations

import time
from typing import Any, Dict, List

from ..core.database import db
from .pulse_guard import get_application_network_visibility
from .pulse_scan import ping_host


VIDEO_TIERS = [
    {"label": "4K Ultra HD (2160p)", "min_mbps": 20.0, "max_jitter_ms": 25.0},
    {"label": "1080p 60fps", "min_mbps": 8.0, "max_jitter_ms": 30.0},
    {"label": "1080p Full HD", "min_mbps": 5.0, "max_jitter_ms": 35.0},
    {"label": "720p HD", "min_mbps": 2.8, "max_jitter_ms": 50.0},
    {"label": "480p SD", "min_mbps": 1.2, "max_jitter_ms": 80.0},
    {"label": "360p Low Bandwidth", "min_mbps": 0.6, "max_jitter_ms": 150.0},
]


def evaluate_streaming_readiness() -> Dict[str, Any]:
    """Estimate sustainable throughput and buffering risk from real recent speed tests + live jitter/competing traffic."""
    recent_tests = db.query(
        "SELECT download_mbps, upload_mbps, bufferbloat_grade, timestamp FROM speed_tests WHERE download_mbps IS NOT NULL ORDER BY timestamp DESC LIMIT 5"
    )
    ext_ping = ping_host("1.1.1.1", count=3, timeout_ms=1200)
    bg = get_application_network_visibility(limit=10)

    measured_speeds = [float(r["download_mbps"]) for r in recent_tests if r.get("download_mbps") is not None]
    if measured_speeds:
        # Conservative sustainable estimate: 25th percentile / min-weighted average so bursts don't mislead
        sustainable_mbps = round(min(measured_speeds) * 0.4 + (sum(measured_speeds) / len(measured_speeds)) * 0.6, 2)
        speed_source = "measured_wan_speed_tests"
    else:
        sustainable_mbps = None
        speed_source = "no_speed_test_recorded"

    jitter = ext_ping.get("jitter_ms") or 0.0
    loss = ext_ping.get("packet_loss_pct") or 0.0
    competing_rx = bg.get("total_rx_mbps") or 0.0

    recommended_tier = "Unavailable (run a PulseScan speed test first)"
    buffering_risk = "unknown"
    risk_score = None

    if sustainable_mbps is not None:
        effective_mbps = max(0.0, sustainable_mbps - competing_rx)
        recommended_tier = VIDEO_TIERS[-1]["label"]
        for tier in VIDEO_TIERS:
            if effective_mbps >= tier["min_mbps"] and jitter <= tier["max_jitter_ms"]:
                recommended_tier = tier["label"]
                break

        risk = 10
        if effective_mbps < 2.0:
            risk += 45
        elif effective_mbps < 5.0:
            risk += 25
        if jitter > 25:
            risk += 20
        if loss > 2.0:
            risk += 25
        if competing_rx > 1.5:
            risk += 15
        risk_score = min(100, risk)
        buffering_risk = "high" if risk_score >= 60 else "moderate" if risk_score >= 30 else "low"

    return {
        "timestamp": time.time(),
        "sustainable_download_mbps": sustainable_mbps,
        "speed_source": speed_source,
        "competing_interface_rx_mbps": competing_rx,
        "live_jitter_ms": jitter,
        "live_packet_loss_pct": loss,
        "recommended_video_quality": recommended_tier,
        "buffering_risk": buffering_risk,
        "buffering_risk_score": risk_score,
        "competing_processes": bg.get("processes", [])[:6],
        "privacy_note": "PulseStream estimates video readiness from aggregate throughput and stability without inspecting encrypted HTTPS payloads.",
    }
