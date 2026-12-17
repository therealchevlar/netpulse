export type ConnectionState = 'connected' | 'connecting' | 'disconnected' | 'demo_preview';

export type OperatingModeId =
  | 'balanced'
  | 'maximum_speed'
  | 'gaming'
  | 'streaming'
  | 'stability'
  | 'auto_healing'
  | 'ai_autopilot'
  | 'custom';

export interface OperatingModePolicy {
  id: OperatingModeId;
  name: string;
  description: string;
  probe_interval_sec: number;
  auto_heal_enabled: boolean;
  auto_apply_low_risk: boolean;
  qos_dscp_profile: string;
  speed_test_interval_min: number;
}

export interface PingResult {
  host: string | null;
  reachable: boolean;
  avg_ms: number | null;
  min_ms?: number | null;
  max_ms?: number | null;
  jitter_ms: number | null;
  packet_loss_pct: number | null;
  samples_ms?: number[];
  error?: string | null;
}

export interface ProtocolTimings {
  target: string;
  dns_lookup_ms: number | null;
  tcp_connect_ms: number | null;
  tls_handshake_ms: number | null;
  http_response_ms: number | null;
  ipv4_supported: boolean;
  ipv6_supported: boolean;
  error?: string | null;
}

export interface WlanInfo {
  supported: boolean;
  reason?: string;
  interface_name?: string;
  adapter_description?: string;
  state?: string;
  ssid?: string;
  bssid?: string;
  radio_type?: string;
  authentication?: string;
  cipher?: string;
  channel?: number;
  band?: string;
  rx_link_rate_mbps?: number;
  tx_link_rate_mbps?: number;
  signal_quality_pct?: number;
  rssi_dbm?: number;
  rssi_estimated_dbm?: number;
  rssi_note?: string;
}

export interface NetworkInterfaceInfo {
  name: string;
  is_up: boolean;
  speed_mbps: number | null;
  mtu: number;
  ipv4: string | null;
  ipv6: string | null;
  mac: string | null;
  rx_throughput_mbps: number | null;
  tx_throughput_mbps: number | null;
  bytes_recv: number | null;
  bytes_sent: number | null;
  errin: number;
  errout: number;
  dropin: number;
  dropout: number;
}

export interface TelemetrySnapshot {
  timestamp: number;
  connectivity_status: 'online' | 'degraded' | 'gateway_only' | 'offline';
  default_gateway: string | null;
  gateway_ping: PingResult;
  external_ping: PingResult;
  protocol_timings: ProtocolTimings;
  wlan: WlanInfo;
  interfaces: {
    supported: boolean;
    interfaces: NetworkInterfaceInfo[];
    total_rx_mbps: number | null;
    total_tx_mbps: number | null;
    measurement_scope?: string;
  };
  dns_servers: string[];
  public_ip?: { supported: boolean; public_ip: string | null; error?: string } | null;
}

export interface HealthScoreInfo {
  score: number;
  formula_breakdown: {
    packet_loss_pts: number;
    latency_pts: number;
    jitter_pts: number;
    stability_signal_pts: number;
    throughput_plan_pts: number;
  };
}

export interface DiagnosisItem {
  fault_category: string;
  probable_cause: string;
  supporting_measurements: string[];
  confidence: number;
  recommended_action: string;
  expected_benefit: string;
  potential_risks: string;
  verification_procedure: string;
}

export interface DiagnosticsPayload {
  timestamp: number;
  baseline: {
    gw_median: number | null;
    ext_median: number | null;
    dns_median: number | null;
    signal_median: number | null;
  };
  diagnoses: DiagnosisItem[];
  engine: string;
}

export interface RecoveryStatus {
  emergency_disabled: boolean;
  cooldown_seconds: number;
  cooldown_remaining_sec: number;
  attempts_in_window: number;
  max_retries_per_window: number;
  lockout_remaining_sec: number;
  history: Array<{
    id: number;
    timestamp: number;
    fault_domain: string;
    stage: number;
    action_name: string;
    succeeded: number;
    verification_summary: string;
  }>;
}

export interface LiveTelemetryPayload {
  type: 'telemetry';
  mode: OperatingModeId;
  snapshot: TelemetrySnapshot;
  health: HealthScoreInfo;
  diagnostics: DiagnosticsPayload;
  recovery: RecoveryStatus;
}

export interface SpeedTestResult {
  id?: number;
  timestamp: number;
  test_type: string;
  measurement_scope?: string;
  server_label: string;
  download_mbps: number | null;
  upload_mbps: number | null;
  idle_latency_ms: number | null;
  loaded_download_latency_ms: number | null;
  loaded_upload_latency_ms: number | null;
  bufferbloat_delta_ms?: number | null;
  bufferbloat_grade: string;
  errors?: string[];
}

export interface CapabilityEntry {
  supported: boolean;
  requires_admin?: boolean;
  requires_admin_for_adapter_restart?: boolean;
  reason: string;
}

export interface EngineCapabilities {
  os: string;
  os_release: string;
  python_version: string;
  is_windows: boolean;
  is_admin: boolean;
  capabilities: Record<string, CapabilityEntry>;
  tools: Record<string, boolean>;
  libraries: Record<string, boolean>;
}

export interface DnsBenchmarkResult {
  name: string;
  ip: string;
  is_current: boolean;
  median_ms: number | null;
  p95_ms: number | null;
  jitter_ms: number | null;
  cached_avg_ms: number | null;
  uncached_avg_ms: number | null;
  timeout_rate_pct: number;
  success_rate_pct: number;
  samples: number;
}

export interface OptimizationSnapshotRecord {
  id: number;
  created_at: number;
  action_id: string;
  target: string;
  description: string;
  pre_state_json: string;
  post_state_json: string | null;
  verification_passed: number;
  rolled_back: number;
}

export interface ProcessNetworkItem {
  pid: number;
  name: string;
  exe: string | null;
  is_protected: boolean;
  connection_count: number;
  established_count: number;
  remote_endpoints: string[];
  states: Record<string, number>;
  bandwidth_mbps: number | null;
}

export interface NearbyWifiAp {
  ssid: string;
  bssid: string;
  authentication: string;
  signal_pct: number | null;
  channel: number | null;
  band: string | null;
  radio_type: string | null;
}

export interface DiscoveredDevice {
  ip: string;
  mac: string | null;
  vendor: string | null;
  hostname: string | null;
  is_gateway: boolean;
  arp_type: string;
  ssdp_service: string | null;
  discovery_methods: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface EngineSettings {
  probe_interval_sec: number;
  subscribed_down_mbps: number;
  subscribed_up_mbps: number;
  retention_days: number;
  public_ip_lookup_enabled: boolean;
  lan_enabled: boolean;
  lan_read_only_http: boolean;
  active_mode: OperatingModeId;
  ollama_url: string;
  ollama_model: string;
}

export interface SystemLogEntry {
  id: number;
  timestamp: number;
  level: string;
  module: string;
  message: string;
  details_json: string | null;
}

export type PageId =
  | 'overview'
  | 'live_network'
  | 'ai_diagnostics'
  | 'optimization'
  | 'gaming'
  | 'streaming'
  | 'wifi_radar'
  | 'devices'
  | 'app_traffic'
  | 'recovery'
  | 'analytics'
  | 'reports'
  | 'mobile_pairing'
  | 'engine_connection'
  | 'settings'
  | 'logs';
