import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EngineDisconnectedNotice, Panel, UnavailableFeatureCard } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_NEARBY_WIFI } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { NearbyWifiAp } from '../types/telemetry';

interface RadarResponse {
  supported: boolean;
  permission_error?: boolean;
  reason?: string;
  networks: NearbyWifiAp[];
  overlap_24ghz_1_6_11?: Record<string, number>;
  channel_recommendations?: Array<{ band: string; recommended_channel: number; overlap_ap_count: number; note: string }>;
  disclaimer?: string;
}

export const WifiRadarPage: React.FC = () => {
  const { connectionState, isDemoMode } = useNetPulse();
  const [radar, setRadar] = useState<RadarResponse | null>(null);
  const [scanning, setScanning] = useState(false);

  const runScan = async () => {
    if (connectionState !== 'connected') return;
    setScanning(true);
    try {
      const res = await engineClient.request<RadarResponse>('/api/radar/scan');
      setRadar(res);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      runScan();
    } else if (isDemoMode) {
      setRadar({
        supported: true,
        networks: DEMO_NEARBY_WIFI,
        overlap_24ghz_1_6_11: { '1': 0, '6': 3, '11': 1 },
        channel_recommendations: [
          {
            band: '2.4 GHz',
            recommended_channel: 1,
            overlap_ap_count: 0,
            note: 'Channel 1 shows lowest adjacent-channel BSSID overlap (note: BSSID overlap estimates interference, not measured airtime utilization).',
          },
        ],
        disclaimer: 'Software cannot physically amplify Wi-Fi TX power beyond regulatory hardware limits.',
      });
    } else {
      setRadar(null);
    }
  }, [connectionState, isDemoMode]);

  const chartData = Object.entries(radar?.overlap_24ghz_1_6_11 || {}).map(([ch, cnt]) => ({
    channel: `Ch ${ch}`,
    overlappingAps: cnt,
  }));

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Windows WLAN BSSID Scanning" />

      {radar && (!radar.supported || radar.permission_error) && (
        <UnavailableFeatureCard
          title="Windows Wireless BSSID Scanner"
          reason={radar.reason || 'Unavailable on this OS or requires Windows Location permission.'}
        />
      )}

      {chartData.length > 0 && (
        <Panel
          title="2.4 GHz Channel Overlap Analysis (Channels 1, 6, 11)"
          subtitle="Counts adjacent overlapping BSSIDs (distinct from real-time RF airtime utilization)"
          action={
            <button
              type="button"
              disabled={connectionState !== 'connected' || scanning}
              onClick={runScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              Scan Wi-Fi
            </button>
          }
        >
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="channel" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <Bar dataKey="overlappingAps" name="Overlapping BSSIDs" fill="#14b8a6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {radar?.channel_recommendations?.map((rec) => (
            <p key={rec.band} className="mt-3 text-xs text-slate-600 dark:text-slate-300">
              <strong>{rec.band} Recommendation (Channel {rec.recommended_channel}):</strong> {rec.note}
            </p>
          ))}
        </Panel>
      )}

      <Panel
        title="Nearby Access Points"
        subtitle={radar?.disclaimer || 'Detected BSSIDs, channels, and signal strength'}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">SSID</th>
                <th className="py-2 pr-4 font-medium">BSSID</th>
                <th className="py-2 pr-4 font-medium">Band</th>
                <th className="py-2 pr-4 font-medium text-right">Channel</th>
                <th className="py-2 pr-4 font-medium text-right">Signal</th>
                <th className="py-2 font-medium">Radio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {(radar?.networks || []).map((ap, idx) => (
                <tr key={`${ap.bssid}-${idx}`}>
                  <td className="py-2.5 pr-4 font-sans font-medium">{ap.ssid}</td>
                  <td className="py-2.5 pr-4">{ap.bssid}</td>
                  <td className="py-2.5 pr-4 font-sans">{ap.band || '—'}</td>
                  <td className="py-2.5 pr-4 text-right">{ap.channel ?? '—'}</td>
                  <td className="py-2.5 pr-4 text-right">{ap.signal_pct != null ? `${ap.signal_pct}%` : '—'}</td>
                  <td className="py-2.5 font-sans">{ap.radio_type || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};
