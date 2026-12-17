import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyStateCard, MetricTile, Panel } from '../components/ModulePrimitives';
import { NetworkTopology } from '../components/NetworkTopology';
import { useNetPulse } from '../context/NetPulseContext';
import type { OperatingModeId } from '../types/telemetry';

export const OverviewPage: React.FC = () => {
  const {
    telemetry,
    historyBuffer,
    modes,
    activeMode,
    switchMode,
    connectionState,
    settings,
    setActivePage,
  } = useNetPulse();

  const [modeBusy, setModeBusy] = useState(false);

  if (!telemetry) {
    return (
      <EmptyStateCard
        title="No Live Telemetry Available"
        description="Connect your local Windows Python engine on port 8765 or enable Demo Preview mode to inspect the command center layout."
        actionLabel="Open Engine Connection"
        onAction={() => setActivePage('engine_connection')}
      />
    );
  }

  const snap = telemetry.snapshot;
  const health = telemetry.health;
  const topDiagnosis = telemetry.diagnostics.diagnoses[0];

  const handleModeClick = async (modeId: OperatingModeId) => {
    if (connectionState !== 'connected') return;
    setModeBusy(true);
    try {
      await switchMode(modeId);
    } finally {
      setModeBusy(false);
    }
  };

  const scoreTone =
    health.score >= 75 ? 'text-teal-500' : health.score >= 50 ? 'text-amber-500' : 'text-rose-500';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className="space-y-6"
    >
      {/* Top 4 KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricTile
          label="External Latency (1.1.1.1)"
          value={snap.external_ping?.avg_ms != null ? `${snap.external_ping.avg_ms}` : 'Offline'}
          unit={snap.external_ping?.avg_ms != null ? 'ms' : undefined}
          detail={`Gateway: ${snap.gateway_ping?.avg_ms != null ? `${snap.gateway_ping.avg_ms} ms` : 'Timeout'} · Jitter ${snap.external_ping?.jitter_ms ?? 'N/A'} ms`}
          tone={
            snap.external_ping?.avg_ms == null
              ? 'bad'
              : snap.external_ping.avg_ms > 100
                ? 'warn'
                : 'good'
          }
        />
        <MetricTile
          label="Packet Loss"
          value={snap.external_ping?.packet_loss_pct != null ? `${snap.external_ping.packet_loss_pct}` : '100'}
          unit="%"
          detail={`Status: ${snap.connectivity_status.replace('_', ' ')}`}
          tone={
            (snap.external_ping?.packet_loss_pct ?? 100) >= 5
              ? 'bad'
              : (snap.external_ping?.packet_loss_pct ?? 0) > 0
                ? 'warn'
                : 'good'
          }
        />
        <MetricTile
          label="Wi-Fi Link & Signal"
          value={
            snap.wlan?.supported && snap.wlan.signal_quality_pct != null
              ? `${snap.wlan.signal_quality_pct}`
              : 'N/A'
          }
          unit={snap.wlan?.signal_quality_pct != null ? '%' : undefined}
          detail={
            snap.wlan?.supported
              ? `${snap.wlan.band || 'WLAN'} Ch ${snap.wlan.channel ?? '?'} · ${snap.wlan.rx_link_rate_mbps ?? '?'} Mbps PHY`
              : snap.wlan?.reason || 'Ethernet / Non-Windows'
          }
          tone={
            snap.wlan?.signal_quality_pct == null
              ? 'default'
              : snap.wlan.signal_quality_pct < 55
                ? 'bad'
                : 'good'
          }
        />
        <MetricTile
          label="Local Interface Throughput"
          value={
            snap.interfaces?.total_rx_mbps != null
              ? `${snap.interfaces.total_rx_mbps.toFixed(2)}`
              : '0.00'
          }
          unit="Mbps RX"
          detail={`TX ${snap.interfaces?.total_tx_mbps?.toFixed(2) ?? '0.00'} Mbps · Plan ${settings.subscribed_down_mbps} Mbps`}
        />
      </div>

      {/* Health Score + Transparent Formula & Mode Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Panel
          title="Network Health Score"
          subtitle="Transparent weighted calculation from live packet loss, latency, jitter, stability, and plan ratio"
          className="lg:col-span-5 flex flex-col justify-between"
        >
          <div className="flex items-baseline gap-3">
            <span className={`text-5xl font-bold font-mono tabular-nums tracking-tight ${scoreTone}`}>
              {health.score}
            </span>
            <span className="text-sm text-slate-500 dark:text-slate-400 font-mono">/ 100</span>
          </div>

          <div className="mt-5 space-y-2.5 text-xs">
            {[
              { label: 'Packet Loss (max 30)', val: health.formula_breakdown.packet_loss_pts, max: 30 },
              { label: 'External Latency (max 25)', val: health.formula_breakdown.latency_pts, max: 25 },
              { label: 'Jitter Stability (max 15)', val: health.formula_breakdown.jitter_pts, max: 15 },
              { label: 'Wi-Fi / Gateway Signal (max 15)', val: health.formula_breakdown.stability_signal_pts, max: 15 },
              { label: 'Throughput vs Plan (max 15)', val: health.formula_breakdown.throughput_plan_pts, max: 15 },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>{item.label}</span>
                  <span className="font-mono tabular-nums font-medium">
                    {item.val} / {item.max}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-teal-500 rounded-full transition-all"
                    style={{ width: `${Math.min(100, (item.val / item.max) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Operating Mode Policy"
          subtitle="Documented probe intervals, recovery rules, and QoS policies"
          className="lg:col-span-7"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {modes.map((m) => {
              const selected = activeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={connectionState !== 'connected' || modeBusy}
                  onClick={() => handleModeClick(m.id)}
                  className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    selected
                      ? 'border-teal-500 bg-teal-500/10 text-teal-700 dark:text-teal-300'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold truncate">{m.name}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {m.probe_interval_sec}s probe
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {modes.find((m) => m.id === activeMode)?.name}:
            </span>{' '}
            {modes.find((m) => m.id === activeMode)?.description}
          </div>
        </Panel>
      </div>

      {/* Live Network Path Topology */}
      <Panel
        title="Live Network Path Topology"
        subtitle="Separates local wireless hop delay from router gateway, ISP upstream, and DNS resolution"
      >
        <NetworkTopology snapshot={snap} />
      </Panel>

      {/* Latency Trend + Primary PulseAI Finding */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Panel
          title="Real-Time Latency & Gateway Comparison"
          subtitle="Gateway RTT vs External WAN RTT (ms)"
          className="lg:col-span-7"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historyBuffer} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="timeLabel" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} unit="ms" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="externalMs"
                  name="External RTT"
                  stroke="#14b8a6"
                  fill="#14b8a6"
                  fillOpacity={0.14}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="gatewayMs"
                  name="Gateway RTT"
                  stroke="#38bdf8"
                  fill="#38bdf8"
                  fillOpacity={0.1}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          title="Primary PulseAI Diagnostic Finding"
          subtitle="Deterministic evidence-based fault classification"
          action={
            <button
              type="button"
              onClick={() => setActivePage('ai_diagnostics')}
              className="text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Inspect All
            </button>
          }
          className="lg:col-span-5 flex flex-col justify-between"
        >
          {topDiagnosis ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {topDiagnosis.fault_category}
                </span>
                <span className="font-mono tabular-nums text-teal-600 dark:text-teal-400 font-semibold">
                  {topDiagnosis.confidence}% confidence
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {topDiagnosis.probable_cause}
              </p>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                <div className="font-medium text-slate-700 dark:text-slate-200">Supporting measurements:</div>
                <ul className="list-disc list-inside text-slate-500 dark:text-slate-400 space-y-0.5 font-mono text-[11px]">
                  {topDiagnosis.supporting_measurements.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-slate-600 dark:text-slate-300">
                <span className="font-semibold">Expected benefit:</span> {topDiagnosis.expected_benefit}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Collecting initial samples...</p>
          )}
        </Panel>
      </div>
    </motion.div>
  );
};
