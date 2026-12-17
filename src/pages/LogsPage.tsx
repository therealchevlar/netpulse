import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_LOGS } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { SystemLogEntry } from '../types/telemetry';

export const LogsPage: React.FC = () => {
  const { connectionState, isDemoMode } = useNetPulse();
  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const loadLogs = async () => {
    if (connectionState !== 'connected') return;
    const rows = await engineClient.request<SystemLogEntry[]>('/api/logs?limit=150');
    setLogs(rows);
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      loadLogs();
    } else if (isDemoMode) {
      setLogs(DEMO_LOGS);
    } else {
      setLogs([]);
    }
  }, [connectionState, isDemoMode]);

  const filtered = logs.filter((l) => {
    if (levelFilter !== 'ALL' && l.level !== levelFilter) return false;
    if (search.trim() && !`${l.module} ${l.message}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <Panel
      title="System & Audit Logs"
      subtitle="Structured diagnostic, optimization, and recovery event stream"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter logs..."
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-1.5 text-xs"
          />
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            aria-label="Log severity filter"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Levels</option>
            <option value="INFO">INFO</option>
            <option value="WARN">WARN</option>
            <option value="ERROR">ERROR</option>
          </select>
          <button
            type="button"
            disabled={connectionState !== 'connected'}
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2 pr-4 font-medium">Timestamp</th>
              <th className="py-2 pr-4 font-medium">Level</th>
              <th className="py-2 pr-4 font-medium">Module</th>
              <th className="py-2 font-medium">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono text-[11px]">
            {filtered.map((l) => (
              <tr key={l.id}>
                <td className="py-2 pr-4 whitespace-nowrap">{new Date(l.timestamp * 1000).toLocaleString()}</td>
                <td className="py-2 pr-4 font-semibold">{l.level}</td>
                <td className="py-2 pr-4 font-sans font-medium">{l.module}</td>
                <td className="py-2 font-sans">{l.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
};
