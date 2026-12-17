"""Unit and integration tests for NETPULSE AI Python Engine."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from engine.core.database import Database
from engine.core.security import (
    ALLOWLISTED_ACTIONS,
    PairingManager,
    is_protected_process,
    redact_sensitive_text,
    run_safe_command,
    validate_host_or_ip,
    validate_interface_name,
    validate_ip_address,
)
from engine.services.pulse_ai import analyze_network_faults
from engine.services.pulse_heal import RecoveryEngine
from engine.services.pulse_watch import calculate_health_score


class SecurityAndValidationTests(unittest.TestCase):
    def test_ip_and_hostname_validation_blocks_injection(self) -> None:
        self.assertEqual(validate_ip_address("1.1.1.1"), "1.1.1.1")
        self.assertEqual(validate_host_or_ip("cloudflare.com"), "cloudflare.com")
        with self.assertRaises(ValueError):
            validate_host_or_ip("1.1.1.1; rm -rf /")
        with self.assertRaises(ValueError):
            validate_host_or_ip("bad host && calc.exe")

    def test_interface_validation(self) -> None:
        self.assertEqual(validate_interface_name("Wi-Fi", ["Wi-Fi", "Ethernet"]), "Wi-Fi")
        with self.assertRaises(ValueError):
            validate_interface_name("Wi-Fi'; calc.exe", ["Wi-Fi"])
        with self.assertRaises(ValueError):
            validate_interface_name("UnknownNIC", ["Wi-Fi"])

    def test_allowlist_blocks_arbitrary_binaries(self) -> None:
        with self.assertRaises(PermissionError):
            run_safe_command(["bash", "-c", "echo hi"])
        with self.assertRaises(PermissionError):
            run_safe_command(["cmd.exe", "/c", "whoami"])

    def test_protected_processes_never_terminated(self) -> None:
        self.assertTrue(is_protected_process("MsMpEng.exe"))
        self.assertTrue(is_protected_process("svchost.exe"))
        self.assertTrue(is_protected_process("lsass.exe"))
        self.assertFalse(is_protected_process("steamwebhelper.exe"))

    def test_pairing_and_csrf(self) -> None:
        pm = PairingManager()
        code = pm.create_pairing_code(ttl_seconds=60)
        self.assertEqual(len(code["pin"]), 6)
        session = pm.exchange_pin(code["pin"], "iPhone 15")
        self.assertIsNotNone(session)
        assert session is not None
        # Replay of used PIN fails
        self.assertIsNone(pm.exchange_pin(code["pin"], "Attacker"))
        # CSRF check
        self.assertIsNone(pm.verify_session(session["session_token"], csrf_token="wrong", require_csrf=True))
        self.assertIsNotNone(
            pm.verify_session(session["session_token"], csrf_token=session["csrf_token"], require_csrf=True)
        )

    def test_mac_redaction(self) -> None:
        text = "Router BSSID 50:C7:BF:12:34:56 failed"
        self.assertNotIn("50:C7:BF:12:34:56", redact_sensitive_text(text))


class DatabaseAndDiagnosticsTests(unittest.TestCase):
    def test_sqlite_migrations_and_queries(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            test_db = Database(Path(tmp) / "test.db")
            rows = test_db.query("SELECT version, name FROM schema_migrations")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["name"], "initial_schema")
            test_db.set_setting("mode", "gaming")
            self.assertEqual(test_db.get_setting("mode"), "gaming")

    def test_health_score_transparent_formula(self) -> None:
        healthy_snap = {
            "gateway_ping": {"reachable": True, "avg_ms": 2.1},
            "external_ping": {"reachable": True, "avg_ms": 18.0, "jitter_ms": 2.0, "packet_loss_pct": 0.0},
            "wlan": {"signal_quality_pct": 92},
        }
        res = calculate_health_score(healthy_snap, latest_download_mbps=24.5)
        self.assertGreaterEqual(res["score"], 90)
        self.assertIn("packet_loss_pts", res["formula_breakdown"])

        offline_snap = {
            "gateway_ping": {"reachable": False, "avg_ms": None},
            "external_ping": {"reachable": False, "avg_ms": None, "jitter_ms": None, "packet_loss_pct": 100.0},
            "wlan": {"signal_quality_pct": 0},
        }
        res_off = calculate_health_score(offline_snap, latest_download_mbps=0.0)
        self.assertEqual(res_off["score"], 0)

    def test_pulse_ai_weak_wifi_classification(self) -> None:
        snap = {
            "connectivity_status": "degraded",
            "gateway_ping": {"reachable": True, "avg_ms": 42.0, "jitter_ms": 18.0, "packet_loss_pct": 5.0},
            "external_ping": {"reachable": True, "avg_ms": 140.0, "jitter_ms": 25.0, "packet_loss_pct": 6.0},
            "protocol_timings": {"dns_lookup_ms": 38.0},
            "wlan": {"signal_quality_pct": 34, "rssi_estimated_dbm": -83, "rx_link_rate_mbps": 24.0, "tx_link_rate_mbps": 18.0},
            "interfaces": {"total_rx_mbps": 0.4},
            "dns_servers": ["192.168.1.1"],
        }
        diag = analyze_network_faults(snap)
        categories = [d["fault_category"] for d in diag["diagnoses"]]
        self.assertIn("Weak Wi-Fi coverage", categories)
        for d in diag["diagnoses"]:
            self.assertIn(d["recommended_action"], ALLOWLISTED_ACTIONS)

    def test_recovery_kill_switch(self) -> None:
        rec = RecoveryEngine()
        rec.set_emergency_disable(True)
        res = rec.execute_staged_recovery(force=True)
        self.assertFalse(res["executed"])
        self.assertIn("kill switch", res["reason"].lower())
        rec.set_emergency_disable(False)


if __name__ == "__main__":
    unittest.main()
