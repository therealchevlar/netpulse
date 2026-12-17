import React, { useEffect, useState } from 'react';
import { RefreshCw, Shield } from 'lucide-react';
import {
  EngineDisconnectedNotice,
  Panel,
  UnavailableFeatureCard,
} from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_PROCESSES } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { ProcessNetworkItem } from '../types/telemetry';

export const AppTrafficPage: React.FC = () => {
  const { connectionState, isDemoMode } = useNetPulse();
  const [processes, setProcesses] = useState<ProcessNetworkItem[]>([]);
  const [note, setNote] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadProcesses = async () => {
    if (connectionState !== 'connected') return;
    setLoading(true);
    try {
      const res = await engineClient.request<{
        processes: ProcessNetworkItem[];
        per_process_bandwidth_note: string;
      }>('/api/guard/processes');
      setProcesses(res.processes);
      setNote(res.per_process_bandwidth_note);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      loadProcesses();
    } else if (isDemoMode) {
      setProcesses(DEMO_PROCESSES);
      setNote(
        'Accurate per-process byte throughput on Windows requires an elevated ETW kernel trace collector. NetPulse AI never fabricates per-process Mbps by dividing interface totals.'
      );
    } else {
      setProcesses([]);
    }
  }, [connectionState, isDemoMode]);

  const handleTerminate = async (proc: ProcessNetworkItem) => {
    if (connectionState !== 'connected' || proc.is_protected) return;
    const res = await engineClient.request<{ success: boolean; reason?: string }>(
      `/api/guard/terminate/${proc.pid}`,
      { method: 'POST' }
    );
    setActionMsg(res.success ? `Terminated ${proc.name} (PID ${proc.pid}).` : res.reason || 'Failed');
    loadProcesses();
  };

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Live Process Socket Inspection" />

      <UnavailableFeatureCard
        title="Per-Process Byte Bandwidth Counter"
        requiresAdmin
        reason={
          note ||
          'Per-process byte throughput requires elevated Windows ETW instrumentation. Socket counts and remote endpoints below are real psutil measurements.'
        }
      />

      {actionMsg && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-3 text-xs text-teal-800 dark:text-teal-200">
          {actionMsg}
        </div>
      )}

      <Panel
        title="PulseGuard — Active Application Network Connections"
        subtitle="Protected OS and security processes cannot be terminated"
        action={
          <button
            type="button"
            disabled={connectionState !== 'connected' || loading}
            onClick={loadProcesses}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Processes
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Process</th>
                <th className="py-2 pr-4 font-medium text-right">PID</th>
                <th className="py-2 pr-4 font-medium text-right">Established</th>
                <th className="py-2 pr-4 font-medium">Remote Endpoints</th>
                <th className="py-2 pr-4 font-medium text-right">Bandwidth</th>
                <th className="py-2 font-medium text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {processes.map((p) => (
                <tr key={p.pid}>
                  <td className="py-2.5 pr-4 font-sans font-medium flex items-center gap-1.5">
                    {p.is_protected && <Shield className="w-3.5 h-3.5 text-teal-500 shrink-0" />}
                    <span>{p.name}</span>
                  </td>
                  <td className="py-2.5 pr-4 text-right">{p.pid}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {p.established_count} / {p.connection_count}
                  </td>
                  <td className="py-2.5 pr-4 text-[11px] text-slate-500 dark:text-slate-400 max-w-xs truncate">
                    {p.remote_endpoints.join(', ') || 'Listening / Local'}
                  </td>
                  <td className="py-2.5 pr-4 text-right text-slate-400">ETW Unavailable</td>
                  <td className="py-2.5 text-right font-sans">
                    {p.is_protected ? (
                      <span className="text-[11px] text-slate-400">Protected</span>
                    ) : (
                      <button
                        type="button"
                        disabled={connectionState !== 'connected'}
                        onClick={() => handleTerminate(p)}
                        className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 text-[11px] font-medium disabled:opacity-40 cursor-pointer"
                      >
                        End Process
                      </button>
                    )}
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
