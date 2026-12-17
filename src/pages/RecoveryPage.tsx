import React, { useState } from 'react';
import { AlertOctagon, HeartPulse, ShieldCheck } from 'lucide-react';
import { EngineDisconnectedNotice, MetricTile, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

export const RecoveryPage: React.FC = () => {
  const { telemetry, connectionState } = useNetPulse();
  const [diagResult, setDiagResult] = useState<{
    fault_domain: string;
    recommended_action: string;
    recommended_stage: number;
  } | null>(null);
  const [execResult, setExecResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const recovery = telemetry?.recovery;

  const handleDiagnose = async () => {
    if (connectionState !== 'connected') return;
    setBusy(true);
    try {
      const res = await engineClient.request<{
        fault_domain: string;
        recommended_action: string;
        recommended_stage: number;
      }>('/api/heal/diagnose', { method: 'POST' });
      setDiagResult(res);
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRecovery = async () => {
    if (connectionState !== 'connected') return;
    setBusy(true);
    try {
      const res = await engineClient.request<{ executed: boolean; reason?: string; action_name?: string; succeeded?: boolean }>(
        '/api/heal/execute',
        { method: 'POST' }
      );
      setExecResult(
        res.executed
          ? `Executed ${res.action_name}: ${res.succeeded ? 'Connectivity Verified Restored' : 'Still degraded'}`
          : res.reason || 'Skipped'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEmergency = async () => {
    if (connectionState !== 'connected' || !recovery) return;
    await engineClient.request(`/api/heal/emergency-disable?disabled=${!recovery.emergency_disabled}`, {
      method: 'POST',
    });
  };

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Automated Recovery Execution" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile
          label="Cooldown Timer"
          value={`${recovery?.cooldown_remaining_sec ?? 0}`}
          unit="sec"
          detail={`Standard cooldown: ${recovery?.cooldown_seconds ?? 120}s`}
        />
        <MetricTile
          label="Retry Budget (30m Window)"
          value={`${recovery?.attempts_in_window ?? 0} / ${recovery?.max_retries_per_window ?? 3}`}
          detail={
            recovery?.lockout_remaining_sec
              ? `Locked out for ${recovery.lockout_remaining_sec}s`
              : 'Healthy adapters are never reset'
          }
        />
        <MetricTile
          label="Emergency Kill Switch"
          value={recovery?.emergency_disabled ? 'Disabled' : 'Armed'}
          tone={recovery?.emergency_disabled ? 'warn' : 'good'}
        />
      </div>

      {execResult && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-3 text-xs text-teal-800 dark:text-teal-200">
          {execResult}
        </div>
      )}

      <Panel
        title="PulseHeal — Staged Recovery Pipeline"
        subtitle="Verifies failure via independent gateway, external IP, DNS, and captive portal checks before acting"
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={handleToggleEmergency}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 ${
                recovery?.emergency_disabled
                  ? 'border-teal-500 text-teal-500'
                  : 'border-rose-500/50 text-rose-500 hover:bg-rose-500/10'
              }`}
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              {recovery?.emergency_disabled ? 'Re-Arm Recovery' : 'Emergency Disable'}
            </button>
            <button
              type="button"
              disabled={connectionState !== 'connected' || busy}
              onClick={handleDiagnose}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Verify Fault Domain
            </button>
            <button
              type="button"
              disabled={connectionState !== 'connected' || busy || recovery?.emergency_disabled}
              onClick={handleExecuteRecovery}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              <HeartPulse className="w-3.5 h-3.5" />
              Run Staged Recovery
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          {[
            { stage: 'Stage 1', title: 'Flush DNS Cache', desc: 'Non-disruptive ipconfig /flushdns when gateway & IP work but DNS fails.' },
            { stage: 'Stage 2', title: 'Reconnect Wi-Fi Profile', desc: 'Re-associates authorized Windows WLAN profile on drops or severe loss.' },
            { stage: 'Stage 3', title: 'Renew DHCP Lease', desc: 'Runs ipconfig /renew when gateway or IP assignment stalls.' },
            { stage: 'Stage 4', title: 'Guarded Adapter Restart', desc: 'Admin-only Restart-NetAdapter; never resets full Windows network stack automatically.' },
          ].map((item) => (
            <div
              key={item.stage}
              className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]"
            >
              <div className="font-mono text-[11px] text-teal-600 dark:text-teal-400">{item.stage}</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{item.title}</div>
              <p className="mt-1 text-slate-500 dark:text-slate-400">{item.desc}</p>
            </div>
          ))}
        </div>

        {diagResult && (
          <div className="mt-4 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-500" />
            <span>
              Fault Domain: <strong className="font-mono">{diagResult.fault_domain}</strong> · Recommended:{' '}
              <strong className="font-mono">{diagResult.recommended_action}</strong> (Stage {diagResult.recommended_stage})
            </span>
          </div>
        )}
      </Panel>

      <Panel title="Recovery Audit History" subtitle="Every automated or manual recovery action and post-verification result">
        {(recovery?.history || []).length === 0 ? (
          <p className="text-xs text-slate-500">No recovery actions executed yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Fault Domain</th>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 font-medium">Post-Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {recovery?.history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 pr-4 font-mono text-[11px]">{new Date(h.timestamp * 1000).toLocaleString()}</td>
                    <td className="py-2 pr-4 font-mono">{h.fault_domain}</td>
                    <td className="py-2 pr-4 font-mono">{h.action_name}</td>
                    <td className="py-2">{h.verification_summary}</td>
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
