import React from 'react';
import { Globe, Laptop, Router, Server, Wifi } from 'lucide-react';
import type { TelemetrySnapshot } from '../types/telemetry';

export const NetworkTopology: React.FC<{ snapshot: TelemetrySnapshot | null }> = ({ snapshot }) => {
  const wlan = snapshot?.wlan;
  const gw = snapshot?.gateway_ping;
  const ext = snapshot?.external_ping;
  const proto = snapshot?.protocol_timings;

  const wifiSignal = wlan?.signal_quality_pct;
  const wifiStateTone =
    wifiSignal == null
      ? 'stroke-slate-400 dark:stroke-slate-600'
      : wifiSignal >= 65
        ? 'stroke-teal-500'
        : wifiSignal >= 45
          ? 'stroke-amber-500'
          : 'stroke-rose-500';

  const gwTone = !gw?.reachable
    ? 'stroke-rose-500'
    : (gw.avg_ms ?? 0) > 15
      ? 'stroke-amber-500'
      : 'stroke-teal-500';

  const extTone = !ext?.reachable
    ? 'stroke-rose-500'
    : (ext.packet_loss_pct ?? 0) > 3 || (ext.avg_ms ?? 0) > 100
      ? 'stroke-amber-500'
      : 'stroke-teal-500';

  const dnsTone =
    proto?.dns_lookup_ms == null
      ? 'stroke-rose-500'
      : proto.dns_lookup_ms > 100
        ? 'stroke-amber-500'
        : 'stroke-teal-500';

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[640px] py-3">
        <div className="grid grid-cols-7 items-center gap-2">
          {/* Node 1: Windows Endpoint */}
          <div className="flex flex-col items-center text-center p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <Laptop className="w-5 h-5 text-teal-500" />
            <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">This PC</div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {wlan?.supported && wlan.rx_link_rate_mbps
                ? `${wlan.rx_link_rate_mbps} Mbps PHY`
                : snapshot?.interfaces?.interfaces?.find((i) => i.is_up)?.ipv4 || 'Local NIC'}
            </div>
          </div>

          {/* Link 1: Wireless Hop */}
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
              <Wifi className="w-3 h-3 text-teal-500" />
              <span>{wifiSignal != null ? `${wifiSignal}%` : 'Wired/N/A'}</span>
            </div>
            <svg viewBox="0 0 100 12" className="w-full h-3 overflow-visible">
              <line x1="0" y1="6" x2="100" y2="6" className={wifiStateTone} strokeWidth="2" strokeDasharray="5 4" />
            </svg>
            <div className="text-[10px] text-slate-400 mt-1 truncate max-w-full">
              {wlan?.band || 'Link'} {wlan?.channel ? `Ch ${wlan.channel}` : ''}
            </div>
          </div>

          {/* Node 2: Gateway Router */}
          <div className="flex flex-col items-center text-center p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <Router className="w-5 h-5 text-cyan-500" />
            <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">Gateway</div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {snapshot?.default_gateway || 'Unreachable'}
            </div>
          </div>

          {/* Link 2: Gateway RTT */}
          <div className="flex flex-col items-center">
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
              {gw?.avg_ms != null ? `${gw.avg_ms} ms` : 'Timeout'}
            </div>
            <svg viewBox="0 0 100 12" className="w-full h-3 overflow-visible">
              <line x1="0" y1="6" x2="100" y2="6" className={gwTone} strokeWidth="2" />
            </svg>
            <div className="text-[10px] text-slate-400 mt-1">
              {gw?.packet_loss_pct != null ? `${gw.packet_loss_pct}% loss` : 'Local hop'}
            </div>
          </div>

          {/* Node 3: ISP / WAN */}
          <div className="flex flex-col items-center text-center p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <Globe className="w-5 h-5 text-teal-500" />
            <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">ISP / WAN</div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {ext?.avg_ms != null ? `${ext.avg_ms} ms` : 'Offline'}
            </div>
          </div>

          {/* Link 3: DNS / TLS */}
          <div className="flex flex-col items-center">
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
              {proto?.dns_lookup_ms != null ? `DNS ${proto.dns_lookup_ms}ms` : 'DNS Fail'}
            </div>
            <svg viewBox="0 0 100 12" className="w-full h-3 overflow-visible">
              <line x1="0" y1="6" x2="100" y2="6" className={extTone} strokeWidth="2" strokeDasharray="4 3" />
            </svg>
            <div className="text-[10px] text-slate-400 mt-1">
              {ext?.packet_loss_pct != null ? `${ext.packet_loss_pct}% WAN loss` : 'WAN hop'}
            </div>
          </div>

          {/* Node 4: DNS / Edge */}
          <div className="flex flex-col items-center text-center p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <Server className="w-5 h-5 text-cyan-500" />
            <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">DNS & Cloud</div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {snapshot?.dns_servers?.[0] || 'No DNS'}
            </div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
          <span>End-to-end path health isolates local Wi-Fi bottlenecks from ISP upstream issues</span>
          <span className="font-mono tabular-nums">
            TLS {proto?.tls_handshake_ms != null ? `${proto.tls_handshake_ms} ms` : 'N/A'} · HTTP{' '}
            {proto?.http_response_ms != null ? `${proto.http_response_ms} ms` : 'N/A'}
          </span>
        </div>
      </div>
    </div>
  );
};
