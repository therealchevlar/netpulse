import React, { useEffect, useState } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import {
  EngineDisconnectedNotice,
  MetricTile,
  Panel,
  UnavailableFeatureCard,
} from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_SPEED_TESTS } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { SpeedTestResult } from '../types/telemetry';

export const LiveNetworkPage: React.FC = () => {
  const { telemetry, connectionState, isDemoMode } = useNetPulse();
  const [speedTests, setSpeedTests] = useState<SpeedTestResult[]>([]);
  const [testingMode, setTestingMode] = useState<'lightweight' | 'full' | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    if (connectionState === 'connected') {
      engineClient
        .request<SpeedTestResult[]>('/api/scan/speedtests')
        .then(setSpeedTests)
        .catch(() => {});
    } else if (isDemoMode) {
      setSpeedTests(DEMO_SPEED_TESTS);
    } else {
      setSpeedTests([]);
    }
  }, [connectionState, isDemoMode]);

  const handleRunSpeedTest = async (mode: 'lightweight' | 'full') => {
    if (connectionState !== 'connected') return;
    setTestingMode(mode);
    setTestError(null);
    try {
      const res = await engineClient.request<SpeedTestResult>('/api/scan/speedtest', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setSpeedTests((prev) => [res, ...prev]);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Speed test failed');
    } finally {
      setTestingMode(null);
    }
  };

  const snap = telemetry?.snapshot;
  const proto = snap?.protocol_timings;
  const wlan = snap?.wlan;
  const latestSpeed = speedTests[0];

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Live WAN Speed & Bufferbloat Testing" />

      {/* Protocol Timing Waterfall */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="DNS Lookup Duration"
          value={proto?.dns_lookup_ms != null ? `${proto.dns_lookup_ms}` : 'Timeout'}
          unit={proto?.dns_lookup_ms != null ? 'ms' : undefined}
          tone={proto?.dns_lookup_ms == null ? 'bad' : proto.dns_lookup_ms > 100 ? 'warn' : 'good'}
        />
        <MetricTile
          label="TCP Connect"
          value={proto?.tcp_connect_ms != null ? `${proto.tcp_connect_ms}` : 'N/A'}
          unit={proto?.tcp_connect_ms != null ? 'ms' : undefined}
        />
        <MetricTile
          label="TLS Handshake"
          value={proto?.tls_handshake_ms != null ? `${proto.tls_handshake_ms}` : 'N/A'}
          unit={proto?.tls_handshake_ms != null ? 'ms' : undefined}
        />
        <MetricTile
          label="HTTP Response"
          value={proto?.http_response_ms != null ? `${proto.http_response_ms}` : 'N/A'}
          unit={proto?.http_response_ms != null ? 'ms' : undefined}
          detail={`IPv4: ${proto?.ipv4_supported ? 'Yes' : 'No'} · IPv6: ${proto?.ipv6_supported ? 'Yes' : 'No'}`}
        />
      </div>

      {/* WAN Speed Test & Bufferbloat vs Local Interface Throughput */}
      <Panel
        title="WAN Internet Speed & Bufferbloat Test"
        subtitle="Measures real Cloudflare WAN throughput and loaded-latency spikes separately from local NIC interface counters"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={connectionState !== 'connected' || testingMode !== null}
              onClick={() => handleRunSpeedTest('lightweight')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingMode === 'lightweight' ? 'animate-spin' : ''}`} />
              {testingMode === 'lightweight' ? 'Testing (~2MB)...' : 'Lightweight Test'}
            </button>
            <button
              type="button"
              disabled={connectionState !== 'connected' || testingMode !== null}
              onClick={() => handleRunSpeedTest('full')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              <Gauge className="w-3.5 h-3.5" />
              {testingMode === 'full' ? 'Running Full Test...' : 'Full Speed + Bufferbloat'}
            </button>
          </div>
        }
      >
        {testError && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {testError}
          </div>
        )}

        {latestSpeed ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">WAN Download</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                {latestSpeed.download_mbps ?? 'N/A'} <span className="text-xs font-normal text-slate-400">Mbps</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">WAN Upload</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                {latestSpeed.upload_mbps ?? 'N/A'} <span className="text-xs font-normal text-slate-400">Mbps</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Idle Latency</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                {latestSpeed.idle_latency_ms ?? 'N/A'} <span className="text-xs font-normal text-slate-400">ms</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Loaded Download RTT</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums">
                {latestSpeed.loaded_download_latency_ms ?? 'N/A'}{' '}
                <span className="text-xs font-normal text-slate-400">ms</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Bufferbloat Grade</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-amber-500">
                {latestSpeed.bufferbloat_grade}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">No WAN speed test recorded yet. Run a lightweight or full test above.</p>
        )}
      </Panel>

      {/* Windows WLAN Details */}
      <Panel
        title="Wireless Link Diagnostics (Windows WLAN API)"
        subtitle="Hardware radio metrics reported directly by the host wireless driver"
      >
        {wlan?.supported ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400">SSID / BSSID</span>
              <div className="mt-1 font-mono font-medium">{wlan.ssid || 'Disconnected'}</div>
              <div className="font-mono text-[11px] text-slate-400">{wlan.bssid || 'N/A'}</div>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Band & Channel</span>
              <div className="mt-1 font-mono font-medium">
                {wlan.band || 'N/A'} · Ch {wlan.channel ?? '?'}
              </div>
              <div className="text-[11px] text-slate-400">{wlan.radio_type || 'Unknown PHY'}</div>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Signal & RSSI</span>
              <div className="mt-1 font-mono font-medium">
                {wlan.signal_quality_pct ?? 'N/A'}% ({wlan.rssi_dbm ?? wlan.rssi_estimated_dbm ?? '?'} dBm)
              </div>
              <div className="text-[11px] text-slate-400">{wlan.authentication || 'N/A'}</div>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">PHY Link Rate</span>
              <div className="mt-1 font-mono font-medium">
                {wlan.rx_link_rate_mbps ?? '?'} / {wlan.tx_link_rate_mbps ?? '?'} Mbps
              </div>
              <div className="text-[11px] text-slate-400 truncate">{wlan.adapter_description || wlan.interface_name}</div>
            </div>
          </div>
        ) : (
          <UnavailableFeatureCard
            title="Windows WLAN Interface Telemetry"
            reason={wlan?.reason || 'Wireless interface metrics unavailable on this host.'}
          />
        )}
      </Panel>

      {/* Local Network Interfaces Table */}
      <Panel
        title="Local Network Interfaces (psutil Counters)"
        subtitle="Instantaneous local NIC throughput and hardware error/drop counters"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Interface</th>
                <th className="py-2 pr-4 font-medium">State</th>
                <th className="py-2 pr-4 font-medium">IPv4 Address</th>
                <th className="py-2 pr-4 font-medium text-right">MTU</th>
                <th className="py-2 pr-4 font-medium text-right">Local RX</th>
                <th className="py-2 pr-4 font-medium text-right">Local TX</th>
                <th className="py-2 font-medium text-right">Drops / Errors</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {(snap?.interfaces?.interfaces || []).map((nic) => (
                <tr key={nic.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 pr-4 font-sans font-medium text-slate-900 dark:text-slate-100">
                    {nic.name}
                  </td>
                  <td className="py-2.5 pr-4 font-sans">{nic.is_up ? 'Up' : 'Down'}</td>
                  <td className="py-2.5 pr-4">{nic.ipv4 || '—'}</td>
                  <td className="py-2.5 pr-4 text-right">{nic.mtu}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {nic.rx_throughput_mbps != null ? `${nic.rx_throughput_mbps.toFixed(2)} Mbps` : '—'}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    {nic.tx_throughput_mbps != null ? `${nic.tx_throughput_mbps.toFixed(2)} Mbps` : '—'}
                  </td>
                  <td className="py-2.5 text-right">
                    {nic.dropin + nic.dropout} / {nic.errin + nic.errout}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};
