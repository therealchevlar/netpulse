"""Configuration, operating mode policies, and environment settings for NETPULSE AI."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Any

ENGINE_VERSION = "1.0.0"
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
LOG_DIR = BASE_DIR / "logs"

OPERATING_MODES: Dict[str, Dict[str, Any]] = {
    "balanced": {
        "id": "balanced",
        "name": "Balanced",
        "description": "Low-overhead monitoring every 5s, passive recommendations, and safe defaults.",
        "probe_interval_sec": 5,
        "auto_heal_enabled": False,
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "standard",
        "speed_test_interval_min": 0,
    },
    "maximum_speed": {
        "id": "maximum_speed",
        "name": "Maximum Speed",
        "description": "Prioritizes throughput stability, flags competing background downloads, and recommends fastest DNS.",
        "probe_interval_sec": 3,
        "auto_heal_enabled": True,
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "throughput",
        "speed_test_interval_min": 60,
    },
    "gaming": {
        "id": "gaming",
        "name": "Gaming",
        "description": "High-frequency 2s latency/jitter probes, game server tracking, and optional DSCP EF/CS4 QoS.",
        "probe_interval_sec": 2,
        "auto_heal_enabled": False,  # Never interrupt an active match with adapter bounce unless dead
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "gaming_low_latency",
        "speed_test_interval_min": 0,
    },
    "streaming": {
        "id": "streaming",
        "name": "Streaming",
        "description": "Tracks sustained throughput stability, bufferbloat guardrails, and recommends optimal resolution.",
        "probe_interval_sec": 3,
        "auto_heal_enabled": False,
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "streaming_video",
        "speed_test_interval_min": 0,
    },
    "stability": {
        "id": "stability",
        "name": "Stability",
        "description": "Conservative probes, power-saving wireless checkups, and strict outage logging for ISP evidence.",
        "probe_interval_sec": 5,
        "auto_heal_enabled": True,
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "standard",
        "speed_test_interval_min": 120,
    },
    "auto_healing": {
        "id": "auto_healing",
        "name": "Auto-Healing",
        "description": "Automated staged recovery with strict cooldowns and multi-check verification on drops.",
        "probe_interval_sec": 3,
        "auto_heal_enabled": True,
        "auto_apply_low_risk": True,
        "qos_dscp_profile": "standard",
        "speed_test_interval_min": 0,
    },
    "ai_autopilot": {
        "id": "ai_autopilot",
        "name": "AI Autopilot",
        "description": "Continuous anomaly correlation; defaults to recommendations and approved low-risk actions (e.g., DNS flush).",
        "probe_interval_sec": 4,
        "auto_heal_enabled": True,
        "auto_apply_low_risk": True,
        "qos_dscp_profile": "adaptive",
        "speed_test_interval_min": 180,
    },
    "custom": {
        "id": "custom",
        "name": "Custom",
        "description": "User-customized intervals, thresholds, and recovery guardrails.",
        "probe_interval_sec": 5,
        "auto_heal_enabled": False,
        "auto_apply_low_risk": False,
        "qos_dscp_profile": "standard",
        "speed_test_interval_min": 0,
    },
}


@dataclass
class EngineConfig:
    host: str = field(default_factory=lambda: os.getenv("NETPULSE_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.getenv("NETPULSE_PORT", "8765")))
    db_path: Path = field(
        default_factory=lambda: Path(os.getenv("NETPULSE_DB_PATH", str(DATA_DIR / "netpulse.db")))
    )
    lan_enabled: bool = field(
        default_factory=lambda: os.getenv("NETPULSE_LAN_ENABLED", "false").lower() == "true"
    )
    lan_read_only_http: bool = field(
        default_factory=lambda: os.getenv("NETPULSE_LAN_READ_ONLY_HTTP", "true").lower() == "true"
    )
    subscribed_down_mbps: float = field(
        default_factory=lambda: float(os.getenv("NETPULSE_SUBSCRIBED_DOWN_MBPS", "25.0"))
    )
    subscribed_up_mbps: float = field(
        default_factory=lambda: float(os.getenv("NETPULSE_SUBSCRIBED_UP_MBPS", "10.0"))
    )
    ollama_url: str = field(
        default_factory=lambda: os.getenv("NETPULSE_OLLAMA_URL", "http://127.0.0.1:11434")
    )
    ollama_model: str = field(default_factory=lambda: os.getenv("NETPULSE_OLLAMA_MODEL", "llama3.2"))
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    active_mode: str = "balanced"
    probe_interval_sec: int = 5
    retention_days: int = 30
    public_ip_lookup_enabled: bool = False
    emergency_heal_disabled: bool = False


config = EngineConfig()
