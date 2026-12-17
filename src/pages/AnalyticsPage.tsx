import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

interface HistoryPoint {
  timestamp: number;
  gateway_latency_ms: number | null;
  external_latency_ms: number | null;
  jitter_ms: number | null;
  packet_loss_pct: number | null;
  health_score: number;
  connectivity_status: string;
}

interface OutageRow {
  id: number;
  started_at: number;
  ended_at: number | null;
  duration_sec: number | null;
  fault_domain: string;
}

export const AnalyticsPage: React.FC = () => {
  const { connectionState, historyBuffer } = useNetPulse();
  const [hours, setHours] = useState(24);
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [outages, setOutages] = useState<OutageRow[]>([]);

  useEffect(() => {
    if (connectionState === 'connected') {
      engineClient
        .request<{ points: HistoryPoint[]; outages: OutageRow[] }>(`/api/analytics/history?hours=${hours}`)
        .then((res) => {
          setPoints(res.points);
          setOutages(res.outages);
        })
        .catch(() => {});
    } else {
      setPoints(
        historyBuffer.map((h) => ({
          timestamp: h.timestamp,
          gateway_latency_ms: h.gatewayMs,
          external_latency_ms: h.externalMs,
          jitter_ms: h.jitterMs,
          packet_loss_pct: h.lossPct,
          health_score: h.healthScore,
          connectivity_status: 'preview',
        }))
      );
      setOutages([]);
    }
  }, [connectionState, hours, historyBuffer]);

  const formatted = points.map((p) => ({
    ...p,
    label: new Date(p.timestamp * 1000).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }),
  }));

  return (
    <div className="space-y-6">
      <Panel
        title="PulseWatch — Historical Telemetry & Health Score Trends"
        subtitle="SQLite persisted time-series measurements"
        action={
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
            {[6, 24, 168].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHours(h)}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  hours === h
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {h === 168 ? '7d' : `${h}h`}
              </button>
            ))}
          </div>
        }
      >
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={formatted} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={24} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
              />
              <Line type="monotone" dataKey="health_score" name="Health Score" stroke="#14b8a6" dot={false} strokeWidth={2} isAnimationActive={false} />
              <Line type="monotone" dataKey="external_latency_ms" name="External RTT (ms)" stroke="#38bdf8" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              <Line type="monotone" dataKey="packet_loss_pct" name="Loss (%)" stroke="#f43f5e" dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Recorded Outage Timeline" subtitle="Detected WAN or gateway disconnections with duration">
        {outages.length === 0 ? (
          <p className="text-xs text-slate-500">No outages recorded in the selected window.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Started</th>
                  <th className="py-2 pr-4 font-medium">Duration</th>
                  <th className="py-2 font-medium">Fault Domain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {outages.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2 pr-4">{new Date(o.started_at * 1000).toLocaleString()}</td>
                    <td className="py-2 pr-4">{o.duration_sec != null ? `${o.duration_sec}s` : 'Ongoing'}</td>
                    <td className="py-2">{o.fault_domain}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};
