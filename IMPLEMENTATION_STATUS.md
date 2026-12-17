# NETPULSE AI — Implementation Status & Capability Matrix

This document accurately distinguishes **Working**, **Partially Implemented / Platform-Dependent**, and **Unsupported** features across environments.

## 1. Working (Real OS & Network Execution)

- **PulseScan Core Probes (`engine/services/pulse_scan.py`)**: Real ICMP gateway/external ping, jitter calculation, packet loss %, DNS lookup timing, TCP handshake timing, TLS handshake timing, HTTP response timing, IPv4/IPv6 dual-stack check, captive portal HTTP 204 check, optional public IP lookup, and real Cloudflare WAN speed + bufferbloat loaded-latency testing.
- **Interface Telemetry (`psutil`)**: Real local NIC link status, MTU, IPv4/IPv6/MAC addresses, and instantaneous RX/TX interface throughput (explicitly separated from WAN speed tests).
- **PulseDNS (`engine/services/pulse_dns.py`)**: Randomized multi-round DNS benchmarking across DHCP/ISP DNS, Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), Quad9 (`9.9.9.9`), and custom resolvers, separating cached vs uncached queries.
- **PulseAI (`engine/services/pulse_ai.py`)**: 100% local deterministic fault classification across 12 fault domains, rolling statistical baselines, transparent confidence scoring, and strict action allowlisting. Optional local Ollama and user-provided Gemini API natural-language explanation.
- **PulseWatch (`engine/services/pulse_watch.py`)**: Background monitoring loop, SQLite persistence with versioned migrations, outage timeline tracking, and transparent 0–100 Health Score breakdown.
- **PulseReport (`engine/services/pulse_report.py`)**: Time-stamped ISP complaint evidence reports comparing subscribed vs measured speed, gateway vs external latency, outage durations, identifier redaction, and PDF/CSV/JSON export.
- **PulseRemote & Security (`engine/main.py`, `engine/core/security.py`)**: QR/PIN pairing, bearer session tokens, CSRF verification, sliding-window rate limiting, restrictive CORS, localhost-by-default binding, and read-only HTTP LAN safety.

## 2. Windows-Specific Modules (Working on Windows 10/11; Explicitly Marked Unsupported on Linux/macOS)

- **Windows WLAN API (`netsh wlan show interfaces`)**: SSID, BSSID, radio type, band, channel, link rates, signal %, estimated RSSI.
- **PulseRadar (`netsh wlan show networks mode=bssid`)**: Nearby AP BSSID scanning, 2.4/5 GHz channel overlap matrix, Windows Location permission detection.
- **PulseBoost (`Set-DnsClientServerAddress`, `Set-NetAdapterPowerManagement`, `ipconfig /flushdns`)**: Safe configuration changes with pre-change snapshots in SQLite, elevation check, post-change verification, and rollback.
- **PulseHeal (`ipconfig /flushdns`, `netsh wlan connect`, `ipconfig /renew`, `Restart-NetAdapter`)**: Staged recovery with cooldowns, lockouts, and emergency kill switch.
- **PulseGame QoS (`New-NetQosPolicy`)**: Anti-cheat safe OS DSCP packet marking (requires Administrator privileges).
- **Windows Tray & Launchers (`setup.bat`, `start.bat`, `stop.bat`, `uninstall.bat`, `tray.py`)**: Local desktop lifecycle and Tauri v2 bundle config (`src-tauri/tauri.conf.json`).

## 3. Explicitly Unsupported / Hardware-Restricted

- **Per-Process Byte Bandwidth (`PulseGuard`)**: Windows unprivileged APIs do not expose per-process byte counters. Requires an elevated ETW kernel trace collector; NETPULSE AI never fabricates per-process Mbps by dividing total interface bytes.
- **Direct Router QoS/SQM/Channel Mutation (`Router Intelligence`)**: Unknown router models without documented authenticated APIs operate in safe **Diagnostic & Recommendation-Only** mode. NETPULSE AI never guesses credentials or exploits router endpoints.
- **Browser Preview Access to `127.0.0.1` inside HTTPS Cloud Iframes**: Mixed-content/PNA browser policies block HTTPS web previews from calling `http://127.0.0.1:8765` directly. Users download/run the local engine and open `http://127.0.0.1:8765` locally (or use the Engine Connection preview mode clearly labeled as Demonstration Data).
