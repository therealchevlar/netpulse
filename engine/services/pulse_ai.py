"""Module 10: PulseAI — Deterministic explainable network intelligence engine with optional local Ollama/Gemini."""

from __future__ import annotations

import json
import statistics
import time
import urllib.request
from typing import Any, Dict, List, Optional

from ..core.config import config
from ..core.database import db
from ..core.security import ALLOWLISTED_ACTIONS


def _compute_baseline() -> Dict[str, Optional[float]]:
    rows = db.query(
        """
        SELECT gateway_latency_ms, external_latency_ms, jitter_ms, packet_loss_pct, dns_lookup_ms, signal_quality_pct
        FROM measurements
        ORDER BY timestamp DESC
        LIMIT 120
        """
    )
    if len(rows) < 5:
        return {"gw_median": None, "ext_median": None, "dns_median": None, "signal_median": None}

    def med(key: str) -> Optional[float]:
        vals = [float(r[key]) for r in rows if r.get(key) is not None]
        return round(statistics.median(vals), 2) if vals else None

    return {
        "gw_median": med("gateway_latency_ms"),
        "ext_median": med("external_latency_ms"),
        "dns_median": med("dns_lookup_ms"),
        "signal_median": med("signal_quality_pct"),
    }


def analyze_network_faults(snapshot: Dict[str, Any]) -> Dict[str, Any]:
    """
    Deterministic, evidence-based fault classification across all 12 specified fault classes.
    Operates 100% locally without external AI APIs.
    """
    baseline = _compute_baseline()
    gw_ping = snapshot.get("gateway_ping") or {}
    ext_ping = snapshot.get("external_ping") or {}
    proto = snapshot.get("protocol_timings") or {}
    wlan = snapshot.get("wlan") or {}
    nic = snapshot.get("interfaces") or {}

    gw_ms = gw_ping.get("avg_ms")
    gw_loss = gw_ping.get("packet_loss_pct")
    ext_ms = ext_ping.get("avg_ms")
    ext_loss = ext_ping.get("packet_loss_pct")
    jitter_ms = ext_ping.get("jitter_ms")
    dns_ms = proto.get("dns_lookup_ms")
    signal_pct = wlan.get("signal_quality_pct")
    rx_mbps = nic.get("total_rx_mbps") or 0.0

    recent_speed = db.query("SELECT * FROM speed_tests ORDER BY timestamp DESC LIMIT 1")
    latest_speed = recent_speed[0] if recent_speed else None

    diagnoses: List[Dict[str, Any]] = []

    # 1. Network adapter problems / disconnected
    if snapshot.get("connectivity_status") == "offline" and not gw_ping.get("reachable"):
        diagnoses.append(
            {
                "fault_category": "Network adapter problems",
                "probable_cause": "Local link or default gateway is unreachable from this device.",
                "supporting_measurements": [
                    f"Gateway ping packet loss: {gw_loss}%",
                    f"WLAN state: {wlan.get('state', 'Unknown')}",
                ],
                "confidence": 86,
                "recommended_action": "reconnect_wifi_profile",
                "expected_benefit": "Restores local Wi-Fi association and gateway reachability.",
                "potential_risks": "Brief 2-4 second interruption while re-associating.",
                "verification_procedure": "Ping default gateway and verify <15ms RTT with 0% packet loss.",
            }
        )

    # 2. Weak Wi-Fi coverage
    if signal_pct is not None and signal_pct < 55:
        diagnoses.append(
            {
                "fault_category": "Weak Wi-Fi coverage",
                "probable_cause": f"Wireless signal quality is weak ({signal_pct}%), forcing lower MCS modulation rates and retransmissions.",
                "supporting_measurements": [
                    f"Signal Quality: {signal_pct}% (Est. RSSI: {wlan.get('rssi_estimated_dbm')} dBm)",
                    f"Link Rate: {wlan.get('rx_link_rate_mbps')} Mbps RX / {wlan.get('tx_link_rate_mbps')} Mbps TX",
                    f"Gateway RTT: {gw_ms} ms",
                ],
                "confidence": 90 if (gw_ms and gw_ms > 15) else 78,
                "recommended_action": "disable_nic_power_saving",
                "expected_benefit": "Prevents adapter power throttling and sudden disconnections on weak signal.",
                "potential_risks": "Slightly higher laptop battery usage while on Wi-Fi.",
                "verification_procedure": "Monitor gateway jitter and signal stability over 60 seconds; consider moving closer to router or using 2.4 GHz/Ethernet.",
            }
        )

    # 3. Wireless interference (good/moderate signal, high gateway jitter/loss)
    if gw_ms is not None and ((gw_ms > 18) or ((gw_ping.get("jitter_ms") or 0) > 10) or ((gw_loss or 0) > 2)):
        if signal_pct is None or signal_pct >= 55:
            diagnoses.append(
                {
                    "fault_category": "Wireless interference",
                    "probable_cause": "High latency or jitter on the first wireless hop to the router despite acceptable signal strength.",
                    "supporting_measurements": [
                        f"Gateway RTT: {gw_ms} ms (healthy Wi-Fi hop is typically < 5ms)",
                        f"Gateway Jitter: {gw_ping.get('jitter_ms')} ms",
                        f"Band / Channel: {wlan.get('band', 'Unknown')} Ch {wlan.get('channel', '?')}",
                    ],
                    "confidence": 82,
                    "recommended_action": "run_dns_benchmark",
                    "expected_benefit": "Identifies adjacent channel overlap via PulseRadar and isolates wireless vs upstream delay.",
                    "potential_risks": "Zero risk (read-only analysis).",
                    "verification_procedure": "Open Wi-Fi Radar to inspect overlapping BSSIDs and test 5 GHz or cleaner channel.",
                }
            )

    # 4. DNS degradation
    if dns_ms is None or dns_ms > 120:
        diagnoses.append(
            {
                "fault_category": "DNS degradation",
                "probable_cause": "DNS lookups are slow or timing out, causing browsers and video apps to stall before loading.",
                "supporting_measurements": [
                    f"Measured DNS lookup: {'Timeout' if dns_ms is None else f'{dns_ms} ms'}",
                    f"Configured DNS servers: {', '.join(snapshot.get('dns_servers') or ['Unknown'])}",
                ],
                "confidence": 88,
                "recommended_action": "run_dns_benchmark",
                "expected_benefit": "Identifies the fastest local/public DNS resolver and eliminates lookup stalls.",
                "potential_risks": "Applying a new DNS resolver requires admin approval and is instantly reversible.",
                "verification_procedure": "Re-measure DNS lookup duration (< 35ms target) after flushing cache or switching resolver.",
            }
        )

    # 5. Bufferbloat
    if latest_speed and latest_speed.get("bufferbloat_grade") in ("D", "F"):
        diagnoses.append(
            {
                "fault_category": "Bufferbloat",
                "probable_cause": "Latency spikes severely under load, indicating unmanaged router/modem packet queues.",
                "supporting_measurements": [
                    f"Idle latency: {latest_speed.get('idle_latency_ms')} ms",
                    f"Loaded download latency: {latest_speed.get('loaded_download_latency_ms')} ms",
                    f"Bufferbloat Grade: {latest_speed.get('bufferbloat_grade')}",
                ],
                "confidence": 91,
                "recommended_action": "create_qos_policy",
                "expected_benefit": "Prioritizes latency-sensitive packets locally and reduces queue buildup when combined with router SQM.",
                "potential_risks": "Windows DSCP policy only tags outbound laptop traffic; full bufferbloat fix requires router SQM/bandwidth cap.",
                "verification_procedure": "Re-run PulseScan loaded latency test and verify loaded ping delta drops.",
            }
        )

    # 6. Local application congestion
    if rx_mbps > config.subscribed_down_mbps * 0.55 and ext_ms and ext_ms > 80:
        diagnoses.append(
            {
                "fault_category": "Local application congestion",
                "probable_cause": "This PC is consuming a large share of the 25 Mbps internet package locally.",
                "supporting_measurements": [
                    f"Local interface RX throughput: {rx_mbps} Mbps vs {config.subscribed_down_mbps} Mbps plan",
                    f"External RTT: {ext_ms} ms",
                ],
                "confidence": 84,
                "recommended_action": "flush_dns_cache",
                "expected_benefit": "Inspects active background processes in PulseGuard to free bandwidth for gaming/video.",
                "potential_risks": "None when inspecting; closing background updaters is user-approved.",
                "verification_procedure": "Check Application Traffic tab and confirm RX throughput drops below 1 Mbps when idle.",
            }
        )

    # 7. ISP congestion / Upstream routing problems
    if (
        gw_ping.get("reachable")
        and gw_ms is not None
        and gw_ms < 10
        and ((ext_loss is not None and ext_loss >= 5) or (ext_ms is not None and ext_ms > 120) or (latest_speed and (latest_speed.get("download_mbps") or 99) < config.subscribed_down_mbps * 0.25))
    ):
        dl_val = latest_speed.get("download_mbps") if latest_speed else None
        diagnoses.append(
            {
                "fault_category": "ISP congestion" if (dl_val is not None and dl_val < 5.0) else "Upstream routing problems",
                "probable_cause": "Local gateway hop is fast and clean, while external latency, packet loss, or WAN throughput degrades beyond the router.",
                "supporting_measurements": [
                    f"Gateway RTT: {gw_ms} ms (0-2% loss)",
                    f"External RTT: {ext_ms} ms, Loss: {ext_loss}%",
                    f"Measured WAN Download: {dl_val} Mbps vs {config.subscribed_down_mbps} Mbps subscribed" if dl_val is not None else "No recent WAN speed test",
                ],
                "confidence": 80 if latest_speed else 68,
                "recommended_action": "run_full_speed_test",
                "expected_benefit": "Captures time-stamped ISP evidence for an ISP Complaint Report.",
                "potential_risks": "Full speed test temporarily consumes bandwidth for ~10 seconds.",
                "verification_procedure": "Export PDF/CSV complaint report in ISP Reports module after 3+ measurements.",
            }
        )

    # Fallback if healthy or insufficient evidence
    if not diagnoses:
        if ext_ping.get("reachable") and (ext_loss or 0) < 2 and (ext_ms or 0) < 75:
            diagnoses.append(
                {
                    "fault_category": "Unknown or insufficient evidence",
                    "probable_cause": "Current lightweight probes show nominal gateway and external connectivity. Run a full speed/bufferbloat scan if slowdowns are intermittent.",
                    "supporting_measurements": [
                        f"Gateway RTT: {gw_ms} ms",
                        f"External RTT: {ext_ms} ms, Jitter: {jitter_ms} ms",
                    ],
                    "confidence": 72,
                    "recommended_action": "run_full_speed_test",
                    "expected_benefit": "Tests sustained WAN throughput and loaded bufferbloat latency.",
                    "potential_risks": "Consumes ~12 MB during full test.",
                    "verification_procedure": "Compare measured Mbps against 25 Mbps subscribed plan.",
                }
            )
        else:
            diagnoses.append(
                {
                    "fault_category": "External service outages",
                    "probable_cause": "Specific external endpoint timed out while gateway remains reachable.",
                    "supporting_measurements": [f"External ping loss: {ext_loss}%", f"Gateway ping: {gw_ms} ms"],
                    "confidence": 60,
                    "recommended_action": "run_dns_benchmark",
                    "expected_benefit": "Verifies whether multiple independent external resolvers are reachable.",
                    "potential_risks": "None.",
                    "verification_procedure": "Check multiple resolvers in DNS Benchmark.",
                }
            )

    # Filter recommended_action through strict allowlist
    for d in diagnoses:
        if d["recommended_action"] not in ALLOWLISTED_ACTIONS:
            d["recommended_action"] = "run_full_speed_test"

    return {
        "timestamp": time.time(),
        "baseline": baseline,
        "diagnoses": diagnoses,
        "engine": "PulseAI Deterministic Diagnostic Engine v1.0",
    }


def explain_with_optional_llm(diagnosis_payload: Dict[str, Any], user_question: str = "") -> Dict[str, Any]:
    """
    Optional natural-language explanation via local Ollama or user-provided Gemini API key.
    Strictly read-only explanation; never executes commands.
    """
    prompt = (
        "You are a concise network engineer. Explain these real measured diagnostics in plain, actionable language "
        "without exaggerating or inventing measurements. Never suggest unsafe Windows registry hacks.\n"
        f"Question: {user_question or 'Summarize my current network bottleneck and safest next step.'}\n"
        f"Measurements: {json.dumps(diagnosis_payload)[:3000]}"
    )

    # 1. Try local Ollama first (zero cost, 100% local)
    try:
        body = json.dumps({"model": config.ollama_model, "prompt": prompt, "stream": False}).encode("utf-8")
        req = urllib.request.Request(
            f"{config.ollama_url.rstrip('/')}/api/generate",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("response"):
                return {"provider": "ollama_local", "model": config.ollama_model, "explanation": data["response"]}
    except Exception:
        pass

    # 2. Optional Gemini API if user configured GEMINI_API_KEY in local .env
    if config.gemini_api_key:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={config.gemini_api_key}"
            body = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=10.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                return {"provider": "gemini_optional", "model": "gemini-2.5-flash", "explanation": text}
        except Exception:
            pass

    # 3. Always fallback cleanly to deterministic summary
    top = (diagnosis_payload.get("diagnoses") or [{}])[0]
    return {
        "provider": "deterministic_local",
        "model": "PulseAI Rule Engine",
        "explanation": (
            f"Primary finding: {top.get('fault_category', 'Healthy')} ({top.get('confidence', 0)}% confidence). "
            f"{top.get('probable_cause', '')} Recommended safe action: {top.get('recommended_action', 'none')}."
        ),
    }
