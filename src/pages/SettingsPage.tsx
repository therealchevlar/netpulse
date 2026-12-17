import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { EngineDisconnectedNotice, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';

export const SettingsPage: React.FC = () => {
  const { settings, updateSettings, connectionState, theme, toggleTheme } = useNetPulse();

  const [probeInterval, setProbeInterval] = useState(settings.probe_interval_sec);
  const [subDown, setSubDown] = useState(settings.subscribed_down_mbps);
  const [subUp, setSubUp] = useState(settings.subscribed_up_mbps);
  const [retentionDays, setRetentionDays] = useState(settings.retention_days);
  const [publicIpLookup, setPublicIpLookup] = useState(settings.public_ip_lookup_enabled);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectionState !== 'connected') return;
    await updateSettings({
      probe_interval_sec: probeInterval,
      subscribed_down_mbps: subDown,
      subscribed_up_mbps: subUp,
      retention_days: retentionDays,
      public_ip_lookup_enabled: publicIpLookup,
    });
    setSavedMsg('Settings saved to local engine.');
  };

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Engine Settings Persistence" />

      <Panel title="Appearance & Accessibility" subtitle="Switch between Obsidian Dark and Crisp Light themes">
        <div className="flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">Interface Theme</div>
            <div className="text-slate-500 dark:text-slate-400">Currently active: {theme === 'dark' ? 'Dark (Graphite)' : 'Light'}</div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Switch to {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>
      </Panel>

      <Panel title="Monitoring, ISP Plan & Privacy Settings" subtitle="All telemetry stays in local SQLite unless you explicitly export reports">
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Probe Interval (seconds)</span>
              <input
                type="number"
                min={2}
                max={60}
                value={probeInterval}
                onChange={(e) => setProbeInterval(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">SQLite Retention (days)</span>
              <input
                type="number"
                min={1}
                max={365}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Subscribed ISP Download (Mbps)</span>
              <input
                type="number"
                step="0.5"
                min={1}
                value={subDown}
                onChange={(e) => setSubDown(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Subscribed ISP Upload (Mbps)</span>
              <input
                type="number"
                step="0.5"
                min={0.5}
                value={subUp}
                onChange={(e) => setSubUp(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2 font-mono"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={publicIpLookup}
              onChange={(e) => setPublicIpLookup(e.target.checked)}
            />
            <span>Enable optional external Public IP lookup (api.ipify.org)</span>
          </label>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={connectionState !== 'connected'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Settings
            </button>
            {savedMsg && <span className="text-teal-500 font-medium">{savedMsg}</span>}
          </div>
        </form>
      </Panel>
    </div>
  );
};
