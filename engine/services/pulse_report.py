"""Module 12: PulseReport — Evidence-based ISP complaint report generator with identifier redaction."""

from __future__ import annotations

import csv
import io
import statistics
import time
from typing import Any, Dict

from ..core.config import config
from ..core.database import db
from ..core.security import redact_sensitive_text


def generate_isp_report(hours: int = 24, redact: bool = False) -> Dict[str, Any]:
    """Compile time-stamped speed, latency, jitter, packet loss, and outage evidence."""
    cutoff = time.time() - (max(1, min(hours, 720)) * 3600)
    measurements = db.query(
        "SELECT * FROM measurements WHERE timestamp >= ? ORDER BY timestamp ASC",
        (cutoff,),
    )
    speed_tests = db.query(
        "SELECT * FROM speed_tests WHERE timestamp >= ? ORDER BY timestamp ASC",
        (cutoff,),
    )
    outages = db.query(
        "SELECT * FROM outages WHERE started_at >= ? ORDER BY started_at ASC",
        (cutoff,),
    )

    ext_lats = [m["external_latency_ms"] for m in measurements if m["external_latency_ms"] is not None]
    gw_lats = [m["gateway_latency_ms"] for m in measurements if m["gateway_latency_ms"] is not None]
    losses = [m["packet_loss_pct"] for m in measurements if m["packet_loss_pct"] is not None]
    dls = [s["download_mbps"] for s in speed_tests if s["download_mbps"] is not None]
    uls = [s["upload_mbps"] for s in speed_tests if s["upload_mbps"] is not None]

    total_outage_sec = sum(o["duration_sec"] or 0 for o in outages)
    avg_dl = round(statistics.mean(dls), 2) if dls else None
    avg_gw = round(statistics.mean(gw_lats), 2) if gw_lats else None
    avg_ext = round(statistics.mean(ext_lats), 2) if ext_lats else None
    avg_loss = round(statistics.mean(losses), 2) if losses else None

    # Conservative evidence standard: never claim confirmed ISP fault without sufficient multi-hour/speed data
    isp_fault_assessment = "Insufficient evidence — collect at least 3 WAN speed tests and 10+ gateway vs external samples."
    confidence = 35
    if len(dls) >= 2 and len(gw_lats) >= 5:
        if (avg_dl or 99) < config.subscribed_down_mbps * 0.4 and (avg_gw or 99) < 12:
            isp_fault_assessment = (
                "Consistent WAN underperformance while local gateway hop remains fast (<12ms). "
                "Strong evidence of upstream ISP congestion or line degradation."
            )
            confidence = 86
        elif (avg_gw or 0) >= 20:
            isp_fault_assessment = (
                "Elevated gateway latency indicates local Wi-Fi or router congestion may be contributing; "
                "re-test over Ethernet before submitting ISP escalation."
            )
            confidence = 74
        else:
            isp_fault_assessment = "Measured speeds and latency are within acceptable variance for the subscribed tier."
            confidence = 80

    formatted_measurements = []
    for m in measurements[-200:]:
        row = dict(m)
        row.pop("raw_json", None)
        if redact:
            row["ssid"] = "[REDACTED-SSID]" if row.get("ssid") else None
            row["bssid"] = "[REDACTED-BSSID]" if row.get("bssid") else None
        formatted_measurements.append(row)

    summary_text = (
        f"NETPULSE AI Diagnostic Evidence Report ({hours}h window). "
        f"Subscribed Package: {config.subscribed_down_mbps} Mbps Down / {config.subscribed_up_mbps} Mbps Up. "
        f"Measured Avg Download: {avg_dl if avg_dl is not None else 'N/A'} Mbps. "
        f"Gateway Avg Latency: {avg_gw if avg_gw is not None else 'N/A'} ms vs External Avg Latency: {avg_ext if avg_ext is not None else 'N/A'} ms. "
        f"Avg Packet Loss: {avg_loss if avg_loss is not None else 'N/A'}%. "
        f"Recorded Outages: {len(outages)} (Total {round(total_outage_sec, 1)}s)."
    )
    if redact:
        summary_text = redact_sensitive_text(summary_text)

    return {
        "generated_at": time.time(),
        "window_hours": hours,
        "redacted": redact,
        "subscribed_down_mbps": config.subscribed_down_mbps,
        "subscribed_up_mbps": config.subscribed_up_mbps,
        "metrics_summary": {
            "sample_count": len(measurements),
            "speed_test_count": len(speed_tests),
            "avg_download_mbps": avg_dl,
            "min_download_mbps": round(min(dls), 2) if dls else None,
            "avg_upload_mbps": round(statistics.mean(uls), 2) if uls else None,
            "avg_gateway_latency_ms": avg_gw,
            "avg_external_latency_ms": avg_ext,
            "avg_packet_loss_pct": avg_loss,
            "outage_count": len(outages),
            "total_outage_sec": round(total_outage_sec, 1),
        },
        "isp_fault_assessment": isp_fault_assessment,
        "diagnostic_confidence": confidence,
        "summary_text": summary_text,
        "speed_tests": speed_tests,
        "outages": outages,
        "measurements": formatted_measurements,
    }


def export_report_csv(hours: int = 24, redact: bool = False) -> str:
    report = generate_isp_report(hours=hours, redact=redact)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "timestamp_iso",
            "connectivity_status",
            "health_score",
            "gateway_latency_ms",
            "external_latency_ms",
            "jitter_ms",
            "packet_loss_pct",
            "dns_lookup_ms",
            "signal_quality_pct",
            "ssid",
            "channel",
        ]
    )
    for m in report["measurements"]:
        ts_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(m["timestamp"]))
        writer.writerow(
            [
                ts_iso,
                m["connectivity_status"],
                m["health_score"],
                m["gateway_latency_ms"],
                m["external_latency_ms"],
                m["jitter_ms"],
                m["packet_loss_pct"],
                m["dns_lookup_ms"],
                m["signal_quality_pct"],
                m["ssid"] or "",
                m["channel"] or "",
            ]
        )
    return buf.getvalue()
