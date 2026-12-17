import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { EngineDisconnectedNotice, MetricTile, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

interface StreamStatus {
  sustainable_download_mbps: number | null;
  speed_source: string;
  competing_interface_rx_mbps: number;
  live_jitter_ms: number;
  live_packet_loss_pct: number;
  recommended_video_quality: string;
  buffering_risk: string;
  buffering_risk_score: number | null;
  privacy_note: string;
}

export const StreamingPage: React.FC = () => {
  const { connectionState, isDemoMode, telemetry } = useNetPulse();
  const [status, setStatus] = useState<StreamStatus | null>(null);
  const [loading, setLoading] = useState(false);

  const loadStatus = async () => {
    if (connectionState !== 'connected') return;
    setLoading(true);
    try {
      const res = await engineClient.request<StreamStatus>('/api/stream/status');
      setStatus(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      loadStatus();
    } else if (isDemoMode) {
      setStatus({
        sustainable_download_mbps: 1.42,
        speed_source: 'demo_preview',
        competing_interface_rx_mbps: telemetry?.snapshot.interfaces.total_rx_mbps ?? 1.35,
        live_jitter_ms: telemetry?.snapshot.external_ping.jitter_ms ?? 19.4,
        live_packet_loss_pct: telemetry?.snapshot.external_ping.packet_loss_pct ?? 4.0,
        recommended_video_quality: '360p Low Bandwidth',
        buffering_risk: 'high',
        buffering_risk_score: 75,
        privacy_note: 'PulseStream estimates video readiness from aggregate throughput without inspecting encrypted HTTPS payloads.',
      });
    } else {
      setStatus(null);
    }
  }, [connectionState, isDemoMode]);

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Live Streaming Readiness Probe" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile
          label="Sustainable Download"
          value={status?.sustainable_download_mbps != null ? `${status.sustainable_download_mbps}` : 'Run Speed Test'}
          unit={status?.sustainable_download_mbps != null ? 'Mbps' : undefined}
          detail={`Source: ${status?.speed_source ?? 'N/A'}`}
        />
        <MetricTile
          label="Recommended Video Quality"
          value={status?.recommended_video_quality || 'Unavailable'}
          tone={
            status?.buffering_risk === 'low'
              ? 'good'
              : status?.buffering_risk === 'moderate'
                ? 'warn'
                : 'bad'
          }
        />
        <MetricTile
          label="Buffering Risk"
          value={status?.buffering_risk_score != null ? `${status.buffering_risk_score}` : 'N/A'}
          unit={status?.buffering_risk_score != null ? '/ 100' : undefined}
          detail={`Risk Tier: ${status?.buffering_risk ?? 'unknown'}`}
          tone={status?.buffering_risk === 'low' ? 'good' : status?.buffering_risk === 'moderate' ? 'warn' : 'bad'}
        />
      </div>

      <Panel
        title="Streaming Capacity & Competing Traffic Analysis"
        subtitle={status?.privacy_note || 'Evaluates sustained WAN throughput and jitter stability'}
        action={
          <button
            type="button"
            disabled={connectionState !== 'connected' || loading}
            onClick={loadStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Assessment
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Quality Tier</th>
                <th className="py-2 pr-4 font-medium text-right">Required Sustained Mbps</th>
                <th className="py-2 font-medium text-right">Max Jitter</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {[
                { tier: '4K Ultra HD (2160p)', mbps: '20.0 Mbps', jitter: '25 ms' },
                { tier: '1080p 60fps', mbps: '8.0 Mbps', jitter: '30 ms' },
                { tier: '1080p Full HD', mbps: '5.0 Mbps', jitter: '35 ms' },
                { tier: '720p HD', mbps: '2.8 Mbps', jitter: '50 ms' },
                { tier: '480p SD', mbps: '1.2 Mbps', jitter: '80 ms' },
                { tier: '360p Low Bandwidth', mbps: '0.6 Mbps', jitter: '150 ms' },
              ].map((row) => (
                <tr
                  key={row.tier}
                  className={
                    status?.recommended_video_quality === row.tier
                      ? 'bg-teal-500/10 text-teal-700 dark:text-teal-300 font-semibold'
                      : ''
                  }
                >
                  <td className="py-2 pr-4 font-sans">{row.tier}</td>
                  <td className="py-2 pr-4 text-right">{row.mbps}</td>
                  <td className="py-2 text-right">{row.jitter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};
