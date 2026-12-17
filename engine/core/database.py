"""SQLite persistence layer with versioned schema migrations for NETPULSE AI."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import config

MIGRATIONS: List[tuple[int, str, str]] = [
    (
        1,
        "initial_schema",
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS measurements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp REAL NOT NULL,
            gateway_latency_ms REAL,
            external_latency_ms REAL,
            jitter_ms REAL,
            packet_loss_pct REAL,
            dns_lookup_ms REAL,
            tcp_connect_ms REAL,
            tls_handshake_ms REAL,
            http_response_ms REAL,
            signal_quality_pct INTEGER,
            rssi_dbm INTEGER,
            link_rate_mbps REAL,
            rx_throughput_mbps REAL,
            tx_throughput_mbps REAL,
            health_score INTEGER NOT NULL,
            connectivity_status TEXT NOT NULL,
            ssid TEXT,
            bssid TEXT,
            band TEXT,
            channel INTEGER,
            raw_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_measurements_ts ON measurements(timestamp);

        CREATE TABLE IF NOT EXISTS speed_tests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp REAL NOT NULL,
            test_type TEXT NOT NULL,
            download_mbps REAL,
            upload_mbps REAL,
            idle_latency_ms REAL,
            loaded_download_latency_ms REAL,
            loaded_upload_latency_ms REAL,
            bufferbloat_grade TEXT,
            server_label TEXT,
            notes TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_speed_tests_ts ON speed_tests(timestamp);

        CREATE TABLE IF NOT EXISTS outages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at REAL NOT NULL,
            ended_at REAL,
            duration_sec REAL,
            fault_domain TEXT NOT NULL,
            gateway_reachable INTEGER NOT NULL,
            external_reachable INTEGER NOT NULL,
            notes TEXT
        );

        CREATE TABLE IF NOT EXISTS dns_benchmarks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp REAL NOT NULL,
            resolver_name TEXT NOT NULL,
            resolver_ip TEXT NOT NULL,
            median_ms REAL,
            p95_ms REAL,
            jitter_ms REAL,
            timeout_rate_pct REAL,
            success_rate_pct REAL,
            cached_vs_uncached_json TEXT
        );

        CREATE TABLE IF NOT EXISTS optimization_snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at REAL NOT NULL,
            action_id TEXT NOT NULL,
            target TEXT NOT NULL,
            description TEXT NOT NULL,
            pre_state_json TEXT NOT NULL,
            post_state_json TEXT,
            verification_passed INTEGER NOT NULL DEFAULT 0,
            rolled_back INTEGER NOT NULL DEFAULT 0,
            rolled_back_at REAL
        );

        CREATE TABLE IF NOT EXISTS recovery_actions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp REAL NOT NULL,
            fault_domain TEXT NOT NULL,
            stage INTEGER NOT NULL,
            action_name TEXT NOT NULL,
            succeeded INTEGER NOT NULL,
            verification_summary TEXT NOT NULL,
            details_json TEXT
        );

        CREATE TABLE IF NOT EXISTS session_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at REAL NOT NULL,
            session_type TEXT NOT NULL,
            target TEXT,
            duration_sec REAL NOT NULL,
            summary_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS system_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp REAL NOT NULL,
            level TEXT NOT NULL,
            module TEXT NOT NULL,
            message TEXT NOT NULL,
            details_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_logs_ts ON system_logs(timestamp);

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at REAL NOT NULL
        );
        """,
    ),
]


class Database:
    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = db_path or config.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_and_migrate()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_and_migrate(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS schema_migrations (
                        version INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        applied_at REAL NOT NULL
                    );
                    """
                )
                applied = {
                    row["version"]
                    for row in conn.execute("SELECT version FROM schema_migrations").fetchall()
                }
                for version, name, sql in MIGRATIONS:
                    if version not in applied:
                        conn.executescript(sql)
                        conn.execute(
                            "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
                            (version, name, time.time()),
                        )
                conn.commit()
            finally:
                conn.close()

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        with self._lock:
            conn = self._connect()
            try:
                cur = conn.execute(sql, params)
                conn.commit()
                return cur.lastrowid or 0
            finally:
                conn.close()

    def query(self, sql: str, params: tuple[Any, ...] = ()) -> List[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(sql, params).fetchall()
                return [dict(row) for row in rows]
            finally:
                conn.close()

    def log_event(self, level: str, module: str, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        self.execute(
            "INSERT INTO system_logs (timestamp, level, module, message, details_json) VALUES (?, ?, ?, ?, ?)",
            (time.time(), level.upper(), module, message, json.dumps(details) if details else None),
        )

    def get_setting(self, key: str, default: Any = None) -> Any:
        rows = self.query("SELECT value_json FROM app_settings WHERE key = ?", (key,))
        if not rows:
            return default
        try:
            return json.loads(rows[0]["value_json"])
        except json.JSONDecodeError:
            return default

    def set_setting(self, key: str, value: Any) -> None:
        self.execute(
            """
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            """,
            (key, json.dumps(value), time.time()),
        )

    def prune_old_records(self, retention_days: int) -> int:
        cutoff = time.time() - (max(1, retention_days) * 86400)
        with self._lock:
            conn = self._connect()
            try:
                c1 = conn.execute("DELETE FROM measurements WHERE timestamp < ?", (cutoff,)).rowcount
                c2 = conn.execute("DELETE FROM system_logs WHERE timestamp < ?", (cutoff,)).rowcount
                conn.commit()
                return c1 + c2
            finally:
                conn.close()


db = Database()
