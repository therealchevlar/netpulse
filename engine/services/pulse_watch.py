"""Module 11: PulseWatch — Continuous monitoring loop, transparent 0-100 health score, and outage tracker."""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Dict, List, Optional

from ..core.config import OPERATING_MODES, config
from ..core.database import db
from .pulse_ai import analyze_network_faults
from .pulse_heal import recovery_engine
from .pulse_scan import collect_snapshot


def calculate_health_score(snapshot: Dict[str, Any], latest_download_mbps: Optional[float] = None) -> Dict[str, Any]:
    """
    Transparent, explainable 0-100 Network Health Score.
    Weights:
      - Packet Loss: 30 pts
      - Latency (External + Gateway): 25 pts
      - Jitter: 15 pts
      - Wireless / Gateway Stability: 15 pts
      - Throughput vs Subscribed 25 Mbps Plan: 15 pts
    """
    ext = snapshot.get("external_ping") or {}
    gw = snapshot.get("gateway_ping") or {}
    wlan = snapshot.get("wlan") or {}

    loss = float(ext.get("packet_loss_pct") if ext.get("packet_loss_pct") is not None else 100.0)
    ext_ms = ext.get("avg_ms")
    gw_ms = gw.get("avg_ms")
    jitter = ext.get("jitter_ms")
    signal_pct = wlan.get("signal_quality_pct")

    # 1. Packet loss component (30)
    loss_score = max(0.0, 30.0 - (loss * 1.5))

    # 2. Latency component (25)
    if ext_ms is None:
        latency_score = 0.0
    elif ext_ms <= 30:
        latency_score = 25.0
    elif ext_ms <= 80:
        latency_score = 25.0 - ((ext_ms - 30) / 50.0) * 10.0
    elif ext_ms <= 200:
        latency_score = 15.0 - ((ext_ms - 80) / 120.0) * 12.0
    else:
        latency_score = 3.0

    # 3. Jitter component (15)
    if jitter is None:
        jitter_score = 0.0
    elif jitter <= 5:
        jitter_score = 15.0
    elif jitter <= 30:
        jitter_score = 15.0 - ((jitter - 5) / 25.0) * 10.0
    else:
        jitter_score = max(0.0, 5.0 - ((jitter - 30) / 30.0) * 5.0)

    # 4. Stability / Signal component (15)
    if signal_pct is not None:
        stability_score = (min(100, max(0, signal_pct)) / 100.0) * 15.0
    elif gw.get("reachable") and gw_ms is not None:
        stability_score = 15.0 if gw_ms < 10 else 10.0
    else:
        stability_score = 0.0

    # 5. Throughput vs Subscribed Plan component (15)
    if latest_download_mbps is not None:
        ratio = min(1.0, latest_download_mbps / max(1.0, config.subscribed_down_mbps))
        throughput_score = ratio * 15.0
    else:
        # If no WAN speed test run yet, award neutral baseline proportional to reachability
        throughput_score = 11.0 if ext.get("reachable") else 0.0

    total = round(min(100, max(0, loss_score + latency_score + jitter_score + stability_score + throughput_score)))

    return {
        "score": total,
        "formula_breakdown": {
            "packet_loss_pts": round(loss_score, 1),
            "latency_pts": round(latency_score, 1),
            "jitter_pts": round(jitter_score, 1),
            "stability_signal_pts": round(stability_score, 1),
            "throughput_plan_pts": round(throughput_score, 1),
        },
    }


class PulseWatcher:
    def __init__(self) -> None:
        self.running: bool = False
        self.latest_telemetry: Optional[Dict[str, Any]] = None
        self.active_outage_id: Optional[int] = None
        self.active_outage_start: Optional[float] = None
        self._listeners: List[asyncio.Queue[Dict[str, Any]]] = []

    def subscribe(self) -> asyncio.Queue[Dict[str, Any]]:
        q: asyncio.Queue[Dict[str, Any]] = asyncio.Queue(maxsize=20)
        self._listeners.append(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[Dict[str, Any]]) -> None:
        if q in self._listeners:
            self._listeners.remove(q)

    def _broadcast(self, payload: Dict[str, Any]) -> None:
        for q in list(self._listeners):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    def run_single_probe(self) -> Dict[str, Any]:
        snap = collect_snapshot(include_public_ip=config.public_ip_lookup_enabled)
        latest_st = db.query("SELECT download_mbps FROM speed_tests WHERE download_mbps IS NOT NULL ORDER BY timestamp DESC LIMIT 1")
        dl_mbps = float(latest_st[0]["download_mbps"]) if latest_st else None

        health = calculate_health_score(snap, dl_mbps)
        ai_diag = analyze_network_faults(snap)

        ext = snap.get("external_ping") or {}
        gw = snap.get("gateway_ping") or {}
        proto = snap.get("protocol_timings") or {}
        wlan = snap.get("wlan") or {}
        nic = snap.get("interfaces") or {}

        # Track outage durations cleanly in SQLite
        is_down = snap.get("connectivity_status") in ("offline", "gateway_only") or (ext.get("packet_loss_pct") or 0) >= 80
        now = snap["timestamp"]
        if is_down and self.active_outage_id is None:
            fault = (ai_diag["diagnoses"][0]["fault_category"] if ai_diag.get("diagnoses") else "Unknown")
            self.active_outage_start = now
            self.active_outage_id = db.execute(
                """
                INSERT INTO outages (started_at, fault_domain, gateway_reachable, external_reachable, notes)
                VALUES (?, ?, ?, ?, ?)
                """,
                (now, fault, 1 if gw.get("reachable") else 0, 1 if ext.get("reachable") else 0, "Detected by PulseWatch"),
            )
        elif not is_down and self.active_outage_id is not None:
            dur = round(now - (self.active_outage_start or now), 1)
            db.execute(
                "UPDATE outages SET ended_at = ?, duration_sec = ? WHERE id = ?",
                (now, dur, self.active_outage_id),
            )
            self.active_outage_id = None
            self.active_outage_start = None

        # Auto-Healing check if enabled in active operating mode
        mode_policy = OPERATING_MODES.get(config.active_mode, OPERATING_MODES["balanced"])
        if is_down and mode_policy.get("auto_heal_enabled") and not config.emergency_heal_disabled:
            recovery_engine.execute_staged_recovery(force=False, allow_adapter_restart=False)

        db.execute(
            """
            INSERT INTO measurements (
                timestamp, gateway_latency_ms, external_latency_ms, jitter_ms, packet_loss_pct,
                dns_lookup_ms, tcp_connect_ms, tls_handshake_ms, http_response_ms,
                signal_quality_pct, rssi_dbm, link_rate_mbps, rx_throughput_mbps, tx_throughput_mbps,
                health_score, connectivity_status, ssid, bssid, band, channel, raw_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                now,
                gw.get("avg_ms"),
                ext.get("avg_ms"),
                ext.get("jitter_ms"),
                ext.get("packet_loss_pct"),
                proto.get("dns_lookup_ms"),
                proto.get("tcp_connect_ms"),
                proto.get("tls_handshake_ms"),
                proto.get("http_response_ms"),
                wlan.get("signal_quality_pct"),
                wlan.get("rssi_dbm") or wlan.get("rssi_estimated_dbm"),
                wlan.get("rx_link_rate_mbps"),
                nic.get("total_rx_mbps"),
                nic.get("total_tx_mbps"),
                health["score"],
                snap["connectivity_status"],
                wlan.get("ssid"),
                wlan.get("bssid"),
                wlan.get("band"),
                wlan.get("channel"),
                json.dumps(snap),
            ),
        )

        payload = {
            "type": "telemetry",
            "mode": config.active_mode,
            "snapshot": snap,
            "health": health,
            "diagnostics": ai_diag,
            "recovery": recovery_engine.status(),
        }
        self.latest_telemetry = payload
        self._broadcast(payload)
        return payload

    async def loop(self) -> None:
        self.running = True
        db.log_event("INFO", "PulseWatch", "Background network monitoring started")
        while self.running:
            try:
                await asyncio.to_thread(self.run_single_probe)
            except Exception as exc:
                db.log_event("ERROR", "PulseWatch", f"Probe cycle error: {exc}")
            interval = max(2, min(60, config.probe_interval_sec))
            await asyncio.sleep(interval)


watcher = PulseWatcher()
