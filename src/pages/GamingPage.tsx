import React, { useEffect, useState } from 'react';
import { Gamepad2, Plus, ShieldCheck } from 'lucide-react';
import { EngineDisconnectedNotice, MetricTile, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

interface GameServerItem {
  name: string;
  host: string;
  port: number;
  reachable?: boolean;
  avg_ms?: number | null;
  jitter_ms?: number | null;
  packet_loss_pct?: number | null;
}

export const GamingPage: React.FC = () => {
  const { connectionState, telemetry } = useNetPulse();
  const [servers, setServers] = useState<GameServerItem[]>([
    { name: 'Cloudflare Anycast Relay', host: '1.1.1.1', port: 443 },
    { name: 'Riot EUW Edge', host: '104.160.141.3', port: 443 },
  ]);
  const [recommendations, setRecommendations] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [newHost, setNewHost] = useState('');
  const [exeName, setExeName] = useState('valorant.exe');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  const probeServers = async () => {
    if (connectionState !== 'connected') return;
    setProbing(true);
    try {
      const res = await engineClient.request<{ servers: GameServerItem[]; recommendations: string[] }>('/api/game/probe');
      setServers(res.servers);
      setRecommendations(res.recommendations);
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      probeServers();
    }
  }, [connectionState]);

  const handleAddTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectionState !== 'connected' || !newHost.trim()) return;
    const updated = [...servers, { name: newName.trim() || newHost.trim(), host: newHost.trim(), port: 443 }];
    await engineClient.request('/api/game/targets', {
      method: 'POST',
      body: JSON.stringify({ targets: updated }),
    });
    setNewName('');
    setNewHost('');
    probeServers();
  };

  const handleApplyQos = async () => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ success: boolean; reason?: string; policy_name?: string }>(
      '/api/game/qos',
      { method: 'POST', body: JSON.stringify({ app_exe_name: exeName, dscp_value: 46 }) }
    );
    setStatusMsg(res.success ? `Created OS DSCP policy ${res.policy_name}` : res.reason || 'Failed');
  };

  const ext = telemetry?.snapshot.external_ping;

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Game Server Probes & Windows DSCP QoS" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile
          label="Live External Ping"
          value={ext?.avg_ms != null ? `${ext.avg_ms}` : 'N/A'}
          unit="ms"
          tone={ext?.avg_ms != null && ext.avg_ms < 60 ? 'good' : 'warn'}
        />
        <MetricTile
          label="Live Jitter"
          value={ext?.jitter_ms != null ? `${ext.jitter_ms}` : 'N/A'}
          unit="ms"
          tone={ext?.jitter_ms != null && ext.jitter_ms < 10 ? 'good' : 'warn'}
        />
        <MetricTile
          label="Packet Loss"
          value={ext?.packet_loss_pct != null ? `${ext.packet_loss_pct}` : 'N/A'}
          unit="%"
          tone={(ext?.packet_loss_pct ?? 0) === 0 ? 'good' : 'bad'}
        />
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-3 text-xs text-teal-800 dark:text-teal-200">
          {statusMsg}
        </div>
      )}

      <Panel
        title="Game Server Telemetry Targets"
        subtitle="Non-invasive ICMP probes to user-configured game endpoints. Never injects into games or triggers anti-cheat."
        action={
          <button
            type="button"
            disabled={connectionState !== 'connected' || probing}
            onClick={probeServers}
            className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            {probing ? 'Probing...' : 'Probe Targets'}
          </button>
        }
      >
        <div className="overflow-x-auto mb-4">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Server Name</th>
                <th className="py-2 pr-4 font-medium">Endpoint</th>
                <th className="py-2 pr-4 font-medium text-right">Avg RTT</th>
                <th className="py-2 pr-4 font-medium text-right">Jitter</th>
                <th className="py-2 font-medium text-right">Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {servers.map((s) => (
                <tr key={s.host}>
                  <td className="py-2.5 pr-4 font-sans font-medium">{s.name}</td>
                  <td className="py-2.5 pr-4">{s.host}</td>
                  <td className="py-2.5 pr-4 text-right">{s.avg_ms != null ? `${s.avg_ms} ms` : '—'}</td>
                  <td className="py-2.5 pr-4 text-right">{s.jitter_ms != null ? `${s.jitter_ms} ms` : '—'}</td>
                  <td className="py-2.5 text-right">{s.packet_loss_pct != null ? `${s.packet_loss_pct}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddTarget} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Label (e.g. CS2 Frankfurt)"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            value={newHost}
            onChange={(e) => setNewHost(e.target.value)}
            placeholder="IP or Hostname"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs font-mono"
          />
          <button
            type="submit"
            disabled={connectionState !== 'connected'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Server
          </button>
        </form>
      </Panel>

      <Panel
        title="Windows DSCP Packet Marking (Anti-Cheat Safe)"
        subtitle="Uses native Windows New-NetQosPolicy without modifying game files. Does not alter ISP backbone routing."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Gamepad2 className="w-4 h-4 text-teal-500" />
          <input
            type="text"
            value={exeName}
            onChange={(e) => setExeName(e.target.value)}
            placeholder="game.exe"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs font-mono"
          />
          <button
            type="button"
            disabled={connectionState !== 'connected'}
            onClick={handleApplyQos}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Apply DSCP 46 Policy (Admin)
          </button>
        </div>

        {recommendations.length > 0 && (
          <ul className="mt-4 space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc list-inside">
            {recommendations.map((r, idx) => (
              <li key={idx}>{r}</li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
};
