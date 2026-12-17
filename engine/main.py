"""NETPULSE AI — FastAPI + WebSocket Local Windows Networking Engine."""

from __future__ import annotations

import asyncio
import os
import signal
import socket
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .core.capabilities import detect_capabilities
from .core.config import BASE_DIR, ENGINE_VERSION, OPERATING_MODES, config
from .core.database import db
from .core.security import PairingManager, SlidingWindowRateLimiter
from .services.pulse_ai import analyze_network_faults, explain_with_optional_llm
from .services.pulse_boost import (
    apply_dns_servers,
    flush_dns_cache,
    inspect_windows_network_settings,
    list_snapshots,
    reset_dns_to_dhcp,
    rollback_snapshot,
    set_nic_power_saving,
)
from .services.pulse_dns import run_dns_benchmark
from .services.pulse_game import (
    apply_gaming_qos_policy,
    list_session_reports,
    probe_game_servers,
    run_gaming_loaded_test,
    save_game_targets,
    save_session_report,
)
from .services.pulse_guard import get_application_network_visibility, terminate_noncritical_process
from .services.pulse_heal import recovery_engine
from .services.pulse_map import discover_local_devices
from .services.pulse_radar import scan_nearby_wifi
from .services.pulse_report import export_report_csv, generate_isp_report
from .services.pulse_scan import collect_snapshot, run_internet_speed_test
from .services.pulse_stream import evaluate_streaming_readiness
from .services.pulse_watch import watcher
from .services.router_intel import inspect_gateway_router

PID_FILE = BASE_DIR / "data" / "netpulse.pid"
pairing_manager = PairingManager()
rate_limiter = SlidingWindowRateLimiter(max_requests=90, window_seconds=60)


def _is_loopback(host: str) -> bool:
    return host in ("127.0.0.1", "::1", "localhost")


def _get_lan_ip() -> Optional[str]:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


def _require_control_auth(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_csrf_token: Optional[str] = Header(default=None),
) -> None:
    """
    Security boundary for PulseRemote & local controls:
    - Localhost requests are trusted for the local desktop user (with Origin check against browser CSRF).
    - LAN requests over unencrypted HTTP are strictly read-only if NETPULSE_LAN_READ_ONLY_HTTP=true.
    - Authenticated LAN requests require a valid paired Bearer session token + matching CSRF header.
    """
    client_host = request.client.host if request.client else "unknown"
    if not rate_limiter.check(client_host):
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again shortly.")

    if _is_loopback(client_host):
        return

    if not config.lan_enabled:
        raise HTTPException(status_code=403, detail="LAN remote access is disabled. Enable it in Mobile Pairing.")

    if request.method in ("POST", "PUT", "PATCH", "DELETE") and config.lan_read_only_http and request.url.scheme != "https":
        raise HTTPException(
            status_code=403,
            detail="Remote control mutations over unencrypted HTTP LAN are blocked for safety. Use read-only monitoring or trusted HTTPS.",
        )

    token = ""
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
    require_csrf = request.method in ("POST", "PUT", "PATCH", "DELETE")
    session = pairing_manager.verify_session(token, csrf_token=x_csrf_token, require_csrf=require_csrf)
    if not session:
        raise HTTPException(status_code=401, detail="Valid paired session token required for LAN access.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    PID_FILE.parent.mkdir(parents=True, exist_ok=True)
    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    task = asyncio.create_task(watcher.loop())
    try:
        yield
    finally:
        watcher.running = False
        task.cancel()
        if PID_FILE.exists():
            try:
                PID_FILE.unlink()
            except Exception:
                pass


app = FastAPI(title="NETPULSE AI Local Engine", version=ENGINE_VERSION, lifespan=lifespan)

# Restrictive CORS: allow local origins & AI Studio preview origins; never allow wildcard on credentialed/LAN control
ALLOWED_ORIGINS = [
    "http://127.0.0.1:8765",
    "http://localhost:8765",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"^https://([a-z0-9-]+\.)?(run\.app|aistudio\.google\.com)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Requested-With"],
)


# --- Pydantic Models ---
class ModeRequest(BaseModel):
    mode: str


class SettingsUpdateRequest(BaseModel):
    probe_interval_sec: Optional[int] = Field(default=None, ge=2, le=60)
    subscribed_down_mbps: Optional[float] = Field(default=None, ge=1.0, le=10000.0)
    subscribed_up_mbps: Optional[float] = Field(default=None, ge=0.5, le=10000.0)
    retention_days: Optional[int] = Field(default=None, ge=1, le=365)
    public_ip_lookup_enabled: Optional[bool] = None
    lan_enabled: Optional[bool] = None


class SpeedTestRequest(BaseModel):
    mode: str = Field(default="lightweight", pattern="^(lightweight|full)$")


class DnsBenchmarkRequest(BaseModel):
    custom_resolvers: Optional[List[Dict[str, str]]] = None
    rounds: int = Field(default=3, ge=1, le=6)


class ApplyDnsRequest(BaseModel):
    interface_name: str
    primary_ip: str
    secondary_ip: Optional[str] = None


class ResetDnsRequest(BaseModel):
    interface_name: str


class NicPowerRequest(BaseModel):
    interface_name: str
    allow_power_off: bool


class GameTargetsRequest(BaseModel):
    targets: List[Dict[str, Any]]


class QosPolicyRequest(BaseModel):
    app_exe_name: str
    dscp_value: int = Field(default=46, ge=0, le=63)


class SessionReportRequest(BaseModel):
    session_type: str
    target: str
    duration_sec: float
    summary: Dict[str, Any]


class AiExplainRequest(BaseModel):
    question: str = ""


class PairExchangeRequest(BaseModel):
    pin: str
    device_name: str = "iPhone Safari"


# --- Engine & Capabilities ---
@app.get("/api/health")
def api_health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "engine": "NETPULSE AI",
        "version": ENGINE_VERSION,
        "timestamp": time.time(),
        "mode": config.active_mode,
        "lan_enabled": config.lan_enabled,
        "lan_ip": _get_lan_ip(),
        "port": config.port,
    }


@app.get("/api/capabilities")
def api_capabilities(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return detect_capabilities()


@app.get("/api/telemetry/latest")
def api_latest_telemetry(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    if watcher.latest_telemetry is None:
        return watcher.run_single_probe()
    return watcher.latest_telemetry


@app.post("/api/scan/probe")
def api_run_probe(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return watcher.run_single_probe()


@app.post("/api/scan/speedtest")
def api_speed_test(req: SpeedTestRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    res = run_internet_speed_test(mode=req.mode)
    db.execute(
        """
        INSERT INTO speed_tests (
            timestamp, test_type, download_mbps, upload_mbps, idle_latency_ms,
            loaded_download_latency_ms, loaded_upload_latency_ms, bufferbloat_grade, server_label, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            res["timestamp"],
            res["test_type"],
            res["download_mbps"],
            res["upload_mbps"],
            res["idle_latency_ms"],
            res["loaded_download_latency_ms"],
            res["loaded_upload_latency_ms"],
            res["bufferbloat_grade"],
            res["server_label"],
            "; ".join(res["errors"]) if res["errors"] else None,
        ),
    )
    return res


@app.get("/api/scan/speedtests")
def api_list_speed_tests(limit: int = 20, _: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return db.query("SELECT * FROM speed_tests ORDER BY timestamp DESC LIMIT ?", (min(limit, 100),))


# --- Modes & Settings ---
@app.get("/api/modes")
def api_modes(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return {"active_mode": config.active_mode, "modes": list(OPERATING_MODES.values())}


@app.post("/api/modes")
def api_set_mode(req: ModeRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    if req.mode not in OPERATING_MODES:
        raise HTTPException(status_code=400, detail="Unsupported operating mode.")
    config.active_mode = req.mode
    config.probe_interval_sec = OPERATING_MODES[req.mode]["probe_interval_sec"]
    db.set_setting("active_mode", req.mode)
    db.log_event("INFO", "Modes", f"Switched operating mode to {OPERATING_MODES[req.mode]['name']}")
    return {"active_mode": config.active_mode, "policy": OPERATING_MODES[req.mode]}


@app.get("/api/settings")
def api_get_settings(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return {
        "probe_interval_sec": config.probe_interval_sec,
        "subscribed_down_mbps": config.subscribed_down_mbps,
        "subscribed_up_mbps": config.subscribed_up_mbps,
        "retention_days": config.retention_days,
        "public_ip_lookup_enabled": config.public_ip_lookup_enabled,
        "lan_enabled": config.lan_enabled,
        "lan_read_only_http": config.lan_read_only_http,
        "active_mode": config.active_mode,
        "ollama_url": config.ollama_url,
        "ollama_model": config.ollama_model,
    }


@app.post("/api/settings")
def api_update_settings(req: SettingsUpdateRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    if req.probe_interval_sec is not None:
        config.probe_interval_sec = req.probe_interval_sec
    if req.subscribed_down_mbps is not None:
        config.subscribed_down_mbps = req.subscribed_down_mbps
    if req.subscribed_up_mbps is not None:
        config.subscribed_up_mbps = req.subscribed_up_mbps
    if req.retention_days is not None:
        config.retention_days = req.retention_days
        db.prune_old_records(req.retention_days)
    if req.public_ip_lookup_enabled is not None:
        config.public_ip_lookup_enabled = req.public_ip_lookup_enabled
    if req.lan_enabled is not None:
        config.lan_enabled = req.lan_enabled
    return api_get_settings()


# --- PulseBoost (Optimization Center) ---
@app.get("/api/boost/inspect")
def api_boost_inspect(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return inspect_windows_network_settings()


@app.post("/api/boost/flush-dns")
def api_flush_dns(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return flush_dns_cache()


@app.post("/api/boost/dns")
def api_apply_dns(req: ApplyDnsRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return apply_dns_servers(req.interface_name, req.primary_ip, req.secondary_ip)


@app.post("/api/boost/dns/reset")
def api_reset_dns(req: ResetDnsRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return reset_dns_to_dhcp(req.interface_name)


@app.post("/api/boost/power-saving")
def api_power_saving(req: NicPowerRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return set_nic_power_saving(req.interface_name, req.allow_power_off)


@app.post("/api/boost/rollback/{snapshot_id}")
def api_rollback(snapshot_id: int, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return rollback_snapshot(snapshot_id)


@app.get("/api/boost/snapshots")
def api_snapshots(_: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return list_snapshots()


# --- PulseDNS ---
@app.post("/api/dns/benchmark")
def api_dns_benchmark(req: DnsBenchmarkRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return run_dns_benchmark(custom_resolvers=req.custom_resolvers, rounds=req.rounds)


@app.get("/api/dns/history")
def api_dns_history(_: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return db.query("SELECT * FROM dns_benchmarks ORDER BY timestamp DESC LIMIT 30")


# --- PulseHeal (Recovery Center) ---
@app.get("/api/heal/status")
def api_heal_status(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return recovery_engine.status()


@app.post("/api/heal/diagnose")
def api_heal_diagnose(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return recovery_engine.diagnose_fault_domain()


@app.post("/api/heal/execute")
def api_heal_execute(force: bool = False, allow_adapter_restart: bool = False, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return recovery_engine.execute_staged_recovery(force=force, allow_adapter_restart=allow_adapter_restart)


@app.post("/api/heal/emergency-disable")
def api_heal_emergency(disabled: bool, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return recovery_engine.set_emergency_disable(disabled)


# --- PulseGame & PulseStream ---
@app.get("/api/game/probe")
def api_game_probe(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return probe_game_servers()


@app.post("/api/game/targets")
def api_game_targets(req: GameTargetsRequest, _: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return save_game_targets(req.targets)


@app.post("/api/game/qos")
def api_game_qos(req: QosPolicyRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return apply_gaming_qos_policy(req.app_exe_name, req.dscp_value)


@app.post("/api/game/loaded-test")
def api_game_loaded_test(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return run_gaming_loaded_test()


@app.get("/api/stream/status")
def api_stream_status(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return evaluate_streaming_readiness()


@app.post("/api/sessions")
def api_save_session(req: SessionReportRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    rid = save_session_report(req.session_type, req.target, req.duration_sec, req.summary)
    return {"id": rid}


@app.get("/api/sessions")
def api_list_sessions(session_type: Optional[str] = None, _: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return list_session_reports(session_type)


# --- PulseGuard, PulseRadar, PulseMap, Router Intelligence ---
@app.get("/api/guard/processes")
def api_guard_processes(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return get_application_network_visibility()


@app.post("/api/guard/terminate/{pid}")
def api_guard_terminate(pid: int, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return terminate_noncritical_process(pid)


@app.get("/api/radar/scan")
def api_radar_scan(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return scan_nearby_wifi()


@app.get("/api/map/devices")
def api_map_devices(include_ssdp: bool = True, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return discover_local_devices(include_ssdp=include_ssdp)


@app.get("/api/router/inspect")
def api_router_inspect(_: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return inspect_gateway_router()


# --- PulseAI, Historical Analytics, Reports, Logs ---
@app.post("/api/ai/explain")
def api_ai_explain(req: AiExplainRequest, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    snap = watcher.latest_telemetry["snapshot"] if watcher.latest_telemetry else collect_snapshot(False)
    diag = analyze_network_faults(snap)
    return explain_with_optional_llm(diag, req.question)


@app.get("/api/analytics/history")
def api_analytics_history(hours: int = 24, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    cutoff = time.time() - (max(1, min(hours, 720)) * 3600)
    points = db.query(
        """
        SELECT timestamp, gateway_latency_ms, external_latency_ms, jitter_ms, packet_loss_pct,
               dns_lookup_ms, signal_quality_pct, rx_throughput_mbps, tx_throughput_mbps, health_score, connectivity_status
        FROM measurements WHERE timestamp >= ? ORDER BY timestamp ASC LIMIT 600
        """,
        (cutoff,),
    )
    outages = db.query("SELECT * FROM outages WHERE started_at >= ? ORDER BY started_at DESC LIMIT 50", (cutoff,))
    return {"points": points, "outages": outages}


@app.get("/api/reports/isp")
def api_isp_report(hours: int = 24, redact: bool = False, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return generate_isp_report(hours=hours, redact=redact)


@app.get("/api/reports/isp.csv")
def api_isp_report_csv(hours: int = 24, redact: bool = False, _: None = Depends(_require_control_auth)) -> PlainTextResponse:
    csv_text = export_report_csv(hours=hours, redact=redact)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=netpulse_isp_report.csv"},
    )


@app.get("/api/logs")
def api_logs(limit: int = 100, _: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return db.query("SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT ?", (min(limit, 500),))


# --- Mobile Pairing (PulseRemote) ---
@app.post("/api/remote/pair/code")
def api_create_pair_code(request: Request) -> Dict[str, Any]:
    client_host = request.client.host if request.client else "unknown"
    if not _is_loopback(client_host):
        raise HTTPException(status_code=403, detail="Pairing codes can only be generated from the local host desktop.")
    code_info = pairing_manager.create_pairing_code(ttl_seconds=300)
    lan_ip = _get_lan_ip() or "127.0.0.1"
    return {
        **code_info,
        "lan_url": f"http://{lan_ip}:{config.port}/?pair={code_info['pin']}",
        "lan_enabled": config.lan_enabled,
        "security_note": (
            "Over plain HTTP on LAN, mutating controls are blocked by default; only live read-only monitoring "
            "is allowed unless served over trusted HTTPS."
        ),
    }


@app.post("/api/remote/pair/exchange")
def api_exchange_pair_code(req: PairExchangeRequest, request: Request) -> Dict[str, Any]:
    client_host = request.client.host if request.client else "unknown"
    if not rate_limiter.check(f"pair:{client_host}"):
        raise HTTPException(status_code=429, detail="Too many pairing attempts.")
    if not _is_loopback(client_host) and not config.lan_enabled:
        raise HTTPException(status_code=403, detail="LAN remote access is currently disabled on the host.")
    session = pairing_manager.exchange_pin(req.pin, req.device_name)
    if not session:
        raise HTTPException(status_code=401, detail="Invalid or expired pairing PIN.")
    db.log_event("INFO", "PulseRemote", f"Paired mobile device: {session['device_name']}")
    return session


@app.get("/api/remote/sessions")
def api_list_paired_sessions(_: None = Depends(_require_control_auth)) -> List[Dict[str, Any]]:
    return pairing_manager.list_sessions()


@app.delete("/api/remote/sessions/{session_id}")
def api_revoke_session(session_id: str, _: None = Depends(_require_control_auth)) -> Dict[str, Any]:
    return {"revoked": pairing_manager.revoke_session(session_id)}


# --- Graceful Shutdown ---
@app.post("/api/system/shutdown")
def api_shutdown(request: Request) -> Dict[str, str]:
    client_host = request.client.host if request.client else "unknown"
    if not _is_loopback(client_host):
        raise HTTPException(status_code=403, detail="Shutdown can only be triggered from localhost.")
    db.log_event("INFO", "System", "Graceful shutdown requested via API")
    asyncio.get_event_loop().call_later(0.3, lambda: os.kill(os.getpid(), signal.SIGTERM))
    return {"status": "shutting_down"}


# --- WebSocket Telemetry ---
@app.websocket("/ws/telemetry")
async def ws_telemetry(websocket: WebSocket) -> None:
    client_host = websocket.client.host if websocket.client else "unknown"
    if not _is_loopback(client_host):
        if not config.lan_enabled:
            await websocket.close(code=1008)
            return
        token = websocket.query_params.get("token", "")
        if not pairing_manager.verify_session(token):
            await websocket.close(code=1008)
            return

    await websocket.accept()
    q = watcher.subscribe()
    try:
        if watcher.latest_telemetry:
            await websocket.send_json(watcher.latest_telemetry)
        while True:
            payload = await q.get()
            await websocket.send_json(payload)
    except WebSocketDisconnect:
        pass
    finally:
        watcher.unsubscribe(q)


# --- Serve Built Frontend (dist/) when running locally ---
DIST_DIR = BASE_DIR.parent / "dist"
if DIST_DIR.exists() and (DIST_DIR / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        target = DIST_DIR / full_path
        if full_path and target.exists() and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(DIST_DIR / "index.html"))


if __name__ == "__main__":
    import uvicorn

    bind_host = "0.0.0.0" if config.lan_enabled else config.host
    uvicorn.run("engine.main:app", host=bind_host, port=config.port, log_level="info")
