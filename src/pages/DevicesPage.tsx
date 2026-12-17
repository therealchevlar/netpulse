import React, { useEffect, useState } from 'react';
import { RefreshCw, Router } from 'lucide-react';
import { EngineDisconnectedNotice, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { DEMO_DEVICES } from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type { DiscoveredDevice } from '../types/telemetry';

interface RouterInspect {
  gateway_found: boolean;
  gateway_ip?: string;
  admin_url?: string;
  mac?: string;
  vendor?: string;
  gateway_latency_ms?: number | null;
  mode?: string;
  capabilities?: { reason?: string };
  recommended_manual_router_steps?: string[];
}

export const DevicesPage: React.FC = () => {
  const { connectionState, isDemoMode } = useNetPulse();
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [routerInfo, setRouterInfo] = useState<RouterInspect | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDiscovery = async () => {
    if (connectionState !== 'connected') return;
    setLoading(true);
    try {
      const [devRes, rtrRes] = await Promise.all([
        engineClient.request<{ devices: DiscoveredDevice[] }>('/api/map/devices'),
        engineClient.request<RouterInspect>('/api/router/inspect'),
      ]);
      setDevices(devRes.devices);
      setRouterInfo(rtrRes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (connectionState === 'connected') {
      loadDiscovery();
    } else if (isDemoMode) {
      setDevices(DEMO_DEVICES);
      setRouterInfo({
        gateway_found: true,
        gateway_ip: '192.168.1.1',
        admin_url: 'http://192.168.1.1',
        vendor: 'Unknown (Demo Preview)',
        gateway_latency_ms: 16.5,
        mode: 'recommendation_only',
        capabilities: {
          reason: 'Router model & authenticated API credentials are not configured. Operating in safe Recommendation mode.',
        },
        recommended_manual_router_steps: [
          'Open http://192.168.1.1 in a browser using the admin label printed on your router.',
          'Enable SQM / QoS and cap bandwidth to 22 Mbps down / 8 Mbps up to prevent bufferbloat.',
          'Lock 2.4 GHz channel to 1, 6, or 11 based on Wi-Fi Radar overlap.',
        ],
      });
    } else {
      setDevices([]);
      setRouterInfo(null);
    }
  }, [connectionState, isDemoMode]);

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Local ARP / SSDP Device Discovery" />

      {routerInfo && (
        <Panel
          title="Router Intelligence (Module 14)"
          subtitle={routerInfo.capabilities?.reason || 'Passive gateway discovery without credential guessing'}
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs mb-4">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Gateway IP</div>
              <div className="mt-1 font-mono font-semibold flex items-center gap-1.5">
                <Router className="w-3.5 h-3.5 text-teal-500" />
                {routerInfo.gateway_ip || 'Unavailable'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Detected Vendor</div>
              <div className="mt-1 font-medium">{routerInfo.vendor || 'Unknown'}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Gateway Latency</div>
              <div className="mt-1 font-mono font-semibold tabular-nums">
                {routerInfo.gateway_latency_ms != null ? `${routerInfo.gateway_latency_ms} ms` : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Integration Mode</div>
              <div className="mt-1 font-medium capitalize">{routerInfo.mode?.replace('_', ' ') || 'Passive'}</div>
            </div>
          </div>

          {routerInfo.recommended_manual_router_steps && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Recommended Manual Router Steps:</div>
              <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300">
                {routerInfo.recommended_manual_router_steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}
        </Panel>
      )}

      <Panel
        title="PulseMap — Authorized Local Network Devices"
        subtitle="Low-impact ARP cache, SSDP, and reverse PTR discovery. Sleeping devices may not respond."
        action={
          <button
            type="button"
            disabled={connectionState !== 'connected' || loading}
            onClick={loadDiscovery}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Devices
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">IP Address</th>
                <th className="py-2 pr-4 font-medium">Hostname / Service</th>
                <th className="py-2 pr-4 font-medium">MAC Address</th>
                <th className="py-2 pr-4 font-medium">Vendor</th>
                <th className="py-2 font-medium">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {devices.map((d) => (
                <tr key={d.ip}>
                  <td className="py-2.5 pr-4 font-semibold">
                    {d.ip} {d.is_gateway ? '(Gateway)' : ''}
                  </td>
                  <td className="py-2.5 pr-4 font-sans">{d.hostname || d.ssdp_service || '—'}</td>
                  <td className="py-2.5 pr-4">{d.mac || '—'}</td>
                  <td className="py-2.5 pr-4 font-sans">{d.vendor || 'Unknown'}</td>
                  <td className="py-2.5 font-sans capitalize">{d.confidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};
