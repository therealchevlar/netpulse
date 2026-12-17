import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Smartphone, Trash2 } from 'lucide-react';
import { EngineDisconnectedNotice, Panel } from '../components/ModulePrimitives';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

interface PairedSession {
  id: string;
  device_name: string;
  created_at: number;
  expires_at: number;
}

export const MobilePairingPage: React.FC = () => {
  const { connectionState, settings, updateSettings, pendingPairPin, reconnectEngine } = useNetPulse();
  const [pairCode, setPairCode] = useState<{ pin: string; lan_url: string; security_note: string } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [sessions, setSessions] = useState<PairedSession[]>([]);

  const [manualPin, setManualPin] = useState(pendingPairPin || '');
  const [deviceName, setDeviceName] = useState('iPhone Safari');
  const [pairMsg, setPairMsg] = useState<string | null>(null);

  const loadSessions = async () => {
    if (connectionState !== 'connected') return;
    try {
      const list = await engineClient.request<PairedSession[]>('/api/remote/sessions');
      setSessions(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSessions();
  }, [connectionState]);

  const handleGeneratePin = async () => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ pin: string; lan_url: string; security_note: string }>(
      '/api/remote/pair/code',
      { method: 'POST' }
    );
    setPairCode(res);
    const dataUrl = await QRCode.toDataURL(res.lan_url, { width: 220, margin: 2 });
    setQrDataUrl(dataUrl);
  };

  const handleExchangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await engineClient.request<{
        session_token: string;
        csrf_token: string;
        device_name: string;
        expires_at: number;
      }>('/api/remote/pair/exchange', {
        method: 'POST',
        body: JSON.stringify({ pin: manualPin, device_name: deviceName }),
      });
      engineClient.setAuthSession({
        sessionToken: res.session_token,
        csrfToken: res.csrf_token,
        deviceName: res.device_name,
        expiresAt: res.expires_at,
      });
      setPairMsg(`Paired successfully as ${res.device_name}. Token held securely in memory.`);
      await reconnectEngine();
    } catch (err) {
      setPairMsg(err instanceof Error ? err.message : 'Pairing failed');
    }
  };

  const handleRevoke = async (id: string) => {
    await engineClient.request(`/api/remote/sessions/${id}`, { method: 'DELETE' });
    loadSessions();
  };

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Mobile QR Pairing & LAN Access" />

      <Panel
        title="PulseRemote — iPhone & Android Local Dashboard Pairing"
        subtitle="Defaults to localhost only. Enable LAN access explicitly; unencrypted HTTP LAN access stays read-only for safety."
        action={<PWAInstallButton />}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">Allow Local LAN Access</div>
                <div className="text-slate-500 dark:text-slate-400">
                  Allows devices on your Wi-Fi to reach port 8765 (never opens internet port forwarding).
                </div>
              </div>
              <button
                type="button"
                disabled={connectionState !== 'connected'}
                onClick={() => updateSettings({ lan_enabled: !settings.lan_enabled })}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-40 ${
                  settings.lan_enabled
                    ? 'bg-teal-600 text-white'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {settings.lan_enabled ? 'LAN Enabled' : 'Enable LAN'}
              </button>
            </div>

            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={handleGeneratePin}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              Generate 5-Minute QR & Pairing PIN
            </button>

            {pairCode && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] flex flex-col sm:flex-row items-center gap-4">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="QR Code for iPhone Safari Pairing"
                    className="w-36 h-36 rounded-lg bg-white p-1"
                  />
                )}
                <div className="space-y-1.5 min-w-0">
                  <div className="text-slate-500 dark:text-slate-400">One-Time Pairing PIN</div>
                  <div className="text-2xl font-mono font-bold tracking-widest text-teal-500">{pairCode.pin}</div>
                  <div className="font-mono text-[11px] text-slate-500 break-all">{pairCode.lan_url}</div>
                  <p className="text-[11px] text-amber-500">{pairCode.security_note}</p>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-teal-500" />
              Pair This Browser / iPhone
            </div>
            <form onSubmit={handleExchangePin} className="space-y-3">
              <input
                type="text"
                value={manualPin}
                onChange={(e) => setManualPin(e.target.value)}
                placeholder="6-digit Pairing PIN"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2 font-mono"
              />
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Device Name (e.g. iPhone 15 Safari)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3 py-2"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Verify PIN & Pair Session
              </button>
            </form>
            {pairMsg && <p className="text-teal-500 font-medium">{pairMsg}</p>}
          </div>
        </div>
      </Panel>

      <Panel title="Active Paired Mobile Sessions" subtitle="12-hour expiring tokens; revoke immediately if a device is lost">
        {sessions.length === 0 ? (
          <p className="text-xs text-slate-500">No paired remote sessions active.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {sessions.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-semibold">{s.device_name}</span>
                  <span className="ml-2 font-mono text-slate-400">
                    Expires {new Date(s.expires_at * 1000).toLocaleTimeString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(s.id)}
                  className="inline-flex items-center gap-1 text-rose-500 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
};
