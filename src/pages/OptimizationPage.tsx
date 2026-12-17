import React, { useEffect, useState } from 'react';
import { RotateCcw, ShieldCheck, Zap } from 'lucide-react';
import {
  EngineDisconnectedNotice,
  Panel,
  UnavailableFeatureCard,
} from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_DNS_RESULTS } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { DnsBenchmarkResult, OptimizationSnapshotRecord } from '../types/telemetry';

export const OptimizationPage: React.FC = () => {
  const { connectionState, isDemoMode } = useNetPulse();
  const [dnsResults, setDnsResults] = useState<DnsBenchmarkResult[]>([]);
  const [recommendedDns, setRecommendedDns] = useState<DnsBenchmarkResult | null>(null);
  const [customIp, setCustomIp] = useState('');
  const [dnsRunning, setDnsRunning] = useState(false);

  const [winInspect, setWinInspect] = useState<Record<string, unknown> | null>(null);
  const [snapshots, setSnapshots] = useState<OptimizationSnapshotRecord[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [selectedIface, setSelectedIface] = useState('Wi-Fi');

  const refreshOptimizationState = async () => {
    if (connectionState !== 'connected') return;
    try {
      const [insp, snaps] = await Promise.all([
        engineClient.request<Record<string, unknown>>('/api/boost/inspect'),
        engineClient.request<OptimizationSnapshotRecord[]>('/api/boost/snapshots'),
      ]);
      setWinInspect(insp);
      setSnapshots(snaps);
      const activeIfaces = (insp.active_interfaces as string[]) || [];
      if (activeIfaces.length > 0 && !activeIfaces.includes(selectedIface)) {
        setSelectedIface(activeIfaces[0]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      refreshOptimizationState();
    } else if (isDemoMode) {
      setDnsResults(DEMO_DNS_RESULTS);
      setRecommendedDns(DEMO_DNS_RESULTS[0]);
    } else {
      setDnsResults([]);
      setRecommendedDns(null);
    }
  }, [connectionState, isDemoMode]);

  const handleBenchmarkDns = async () => {
    if (connectionState !== 'connected') return;
    setDnsRunning(true);
    setActionMsg(null);
    try {
      const custom = customIp.trim() ? [{ name: `Custom (${customIp.trim()})`, ip: customIp.trim() }] : undefined;
      const res = await engineClient.request<{
        results: DnsBenchmarkResult[];
        recommended: DnsBenchmarkResult | null;
      }>('/api/dns/benchmark', {
        method: 'POST',
        body: JSON.stringify({ custom_resolvers: custom, rounds: 3 }),
      });
      setDnsResults(res.results);
      setRecommendedDns(res.recommended);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'DNS benchmark failed');
    } finally {
      setDnsRunning(false);
    }
  };

  const handleFlushDns = async () => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string; output?: string }>('/api/boost/flush-dns', {
      method: 'POST',
    });
    setActionMsg(res.success ? `DNS cache flushed: ${res.output || 'Verified'}` : res.reason || 'Failed');
    refreshOptimizationState();
  };

  const handleApplyDns = async (ip: string) => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string; requires_elevation?: boolean }>(
      '/api/boost/dns',
      {
        method: 'POST',
        body: JSON.stringify({ interface_name: selectedIface, primary_ip: ip }),
      }
    );
    setActionMsg(
      res.success
        ? `Applied DNS ${ip} on ${selectedIface} with snapshot verification.`
        : res.reason || 'Failed to apply DNS'
    );
    refreshOptimizationState();
  };

  const handleResetDhcpDns = async () => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string }>('/api/boost/dns/reset', {
      method: 'POST',
      body: JSON.stringify({ interface_name: selectedIface }),
    });
    setActionMsg(res.success ? `Restored automatic DHCP DNS on ${selectedIface}.` : res.reason || 'Reset failed');
    refreshOptimizationState();
  };

  const handlePowerSaving = async (allowPowerOff: boolean) => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string }>('/api/boost/power-saving', {
      method: 'POST',
      body: JSON.stringify({ interface_name: selectedIface, allow_power_off: allowPowerOff }),
    });
    setActionMsg(
      res.success
        ? `Updated NIC power saving (${allowPowerOff ? 'Allowed' : 'Disabled'}) on ${selectedIface}.`
        : res.reason || 'Power management change failed'
    );
    refreshOptimizationState();
  };

  const handleRollback = async (snapshotId: number) => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string }>(
      `/api/boost/rollback/${snapshotId}`,
      { method: 'POST' }
    );
    setActionMsg(res.success ? `Snapshot #${snapshotId} rolled back successfully.` : res.reason || 'Rollback failed');
    refreshOptimizationState();
  };

  const activeIfaces = (winInspect?.active_interfaces as string[]) || ['Wi-Fi'];

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Windows Optimization & DNS Configuration" />

      {actionMsg && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-3 text-xs text-teal-800 dark:text-teal-200">
          {actionMsg}
        </div>
      )}

      {/* Module 4: PulseDNS Benchmarking */}
      <Panel
        title="PulseDNS — Multi-Resolver Benchmark"
        subtitle="Randomized test order distinguishing cached vs uncached resolution. DNS improves lookup responsiveness, not physical ISP bandwidth."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customIp}
              onChange={(e) => setCustomIp(e.target.value)}
              placeholder="Custom resolver IP (optional)"
              className="w-44 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs font-mono"
            />
            <button
              type="button"
              disabled={connectionState !== 'connected' || dnsRunning}
              onClick={handleBenchmarkDns}
              className="px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              {dnsRunning ? 'Benchmarking...' : 'Run DNS Benchmark'}
            </button>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Resolver</th>
                <th className="py-2 pr-4 font-medium">IP</th>
                <th className="py-2 pr-4 font-medium text-right">Median</th>
                <th className="py-2 pr-4 font-medium text-right">Uncached Avg</th>
                <th className="py-2 pr-4 font-medium text-right">Jitter</th>
                <th className="py-2 pr-4 font-medium text-right">Success</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {dnsResults.map((r) => (
                <tr key={r.ip} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 pr-4 font-sans font-medium text-slate-900 dark:text-slate-100">
                    {r.name}
                    {recommendedDns?.ip === r.ip && (
                      <span className="ml-2 text-[11px] font-semibold text-teal-600 dark:text-teal-400">
                        · Recommended
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4">{r.ip}</td>
                  <td className="py-2.5 pr-4 text-right">{r.median_ms != null ? `${r.median_ms} ms` : 'Timeout'}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {r.uncached_avg_ms != null ? `${r.uncached_avg_ms} ms` : '—'}
                  </td>
                  <td className="py-2.5 pr-4 text-right">{r.jitter_ms != null ? `${r.jitter_ms} ms` : '—'}</td>
                  <td className="py-2.5 pr-4 text-right">{r.success_rate_pct}%</td>
                  <td className="py-2.5 text-right font-sans">
                    <button
                      type="button"
                      disabled={connectionState !== 'connected'}
                      onClick={() => handleApplyDns(r.ip)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium disabled:opacity-40 cursor-pointer"
                    >
                      Apply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Safe Windows Actions */}
      <Panel
        title="PulseBoost — Safe Windows Network Actions"
        subtitle="Every change captures a pre-change snapshot, checks elevation, verifies connectivity, and supports rollback"
        action={
          <select
            value={selectedIface}
            onChange={(e) => setSelectedIface(e.target.value)}
            aria-label="Target network interface"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs"
          >
            {activeIfaces.map((iface) => (
              <option key={iface} value={iface}>
                {iface}
              </option>
            ))}
          </select>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] flex flex-col justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-teal-500" />
                Flush Windows DNS Cache
              </div>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Clears stale resolver records (<code className="font-mono">ipconfig /flushdns</code>) without resetting adapters.
              </p>
            </div>
            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={handleFlushDns}
              className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-medium hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Flush DNS Cache
            </button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] flex flex-col justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
                Disable Adapter Sleep Drops
              </div>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Prevents Windows from powering off the Wi-Fi adapter during brief idle periods (requires Administrator).
              </p>
            </div>
            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={() => handlePowerSaving(false)}
              className="w-full py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              Disable NIC Power Saving
            </button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] flex flex-col justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 text-teal-500" />
                Restore Automatic DHCP DNS
              </div>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Reverts custom interface DNS resolvers back to router-assigned DHCP DNS settings.
              </p>
            </div>
            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={handleResetDhcpDns}
              className="w-full py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Reset DNS to DHCP
            </button>
          </div>
        </div>

        {winInspect && winInspect.supported === false && (
          <div className="mt-4">
            <UnavailableFeatureCard
              title="Windows TCP / Power Management Inspection"
              reason={String(winInspect.reason || 'Requires Windows host.')}
            />
          </div>
        )}
      </Panel>

      {/* Pre-Change Snapshots & Rollback History */}
      <Panel
        title="Optimization Snapshots & Rollback Log"
        subtitle="Audit trail of every configuration change with verification status"
      >
        {snapshots.length === 0 ? (
          <p className="text-xs text-slate-500">No configuration snapshots recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Target</th>
                  <th className="py-2 pr-4 font-medium">Verified</th>
                  <th className="py-2 font-medium text-right">Rollback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {snapshots.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4 font-mono text-[11px]">
                      {new Date(s.created_at * 1000).toLocaleString()}
                    </td>
                    <td className="py-2 pr-4 font-medium">{s.description}</td>
                    <td className="py-2 pr-4 font-mono">{s.target}</td>
                    <td className="py-2 pr-4">{s.verification_passed ? 'Passed' : 'Failed'}</td>
                    <td className="py-2 text-right">
                      {s.rolled_back ? (
                        <span className="text-slate-400">Rolled back</span>
                      ) : (
                        <button
                          type="button"
                          disabled={connectionState !== 'connected'}
                          onClick={() => handleRollback(s.id)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] cursor-pointer"
                        >
                          Rollback
                        </button>
                      )}
                    </td>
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
