import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  DEMO_CAPABILITIES,
  DEMO_SETTINGS,
  OPERATING_MODES_FALLBACK,
  buildDemoTelemetryTick,
} from '../services/demoData';
import { engineClient } from '../services/engineClient';
import type {
  ConnectionState,
  EngineCapabilities,
  EngineSettings,
  LiveTelemetryPayload,
  OperatingModeId,
  OperatingModePolicy,
  PageId,
} from '../types/telemetry';

export interface TelemetryPoint {
  timeLabel: string;
  timestamp: number;
  gatewayMs: number | null;
  externalMs: number | null;
  jitterMs: number | null;
  lossPct: number | null;
  dnsMs: number | null;
  rxMbps: number | null;
  txMbps: number | null;
  signalPct: number | null;
  healthScore: number;
}

interface NetPulseContextValue {
  activePage: PageId;
  setActivePage: (page: PageId) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  engineUrl: string;
  setEngineUrl: (url: string) => void;
  connectionState: ConnectionState;
  engineVersion: string | null;
  lastError: string | null;
  mixedContentBlocked: boolean;
  isDemoMode: boolean;
  enableDemoPreview: (enabled: boolean) => void;
  reconnectEngine: () => Promise<void>;
  telemetry: LiveTelemetryPayload | null;
  historyBuffer: TelemetryPoint[];
  capabilities: EngineCapabilities;
  modes: OperatingModePolicy[];
  activeMode: OperatingModeId;
  switchMode: (mode: OperatingModeId) => Promise<void>;
  settings: EngineSettings;
  updateSettings: (patch: Partial<EngineSettings>) => Promise<void>;
  pendingPairPin: string | null;
}

const NetPulseContext = createContext<NetPulseContextValue | null>(null);

export const NetPulseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activePage, setActivePage] = useState<PageId>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('netpulse_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [engineUrl, setEngineUrlState] = useState<string>(() => engineClient.getBaseUrl());
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [engineVersion, setEngineVersion] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [demoEnabled, setDemoEnabled] = useState<boolean>(true);
  const [telemetry, setTelemetry] = useState<LiveTelemetryPayload | null>(null);
  const [historyBuffer, setHistoryBuffer] = useState<TelemetryPoint[]>([]);
  const [capabilities, setCapabilities] = useState<EngineCapabilities>(DEMO_CAPABILITIES);
  const [modes, setModes] = useState<OperatingModePolicy[]>(OPERATING_MODES_FALLBACK);
  const [activeMode, setActiveMode] = useState<OperatingModeId>('balanced');
  const [settings, setSettings] = useState<EngineSettings>(DEMO_SETTINGS);
  const [pendingPairPin, setPendingPairPin] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const demoTickRef = useRef<number>(0);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('netpulse_theme', theme);
  }, [theme]);

  // Detect ?pair=PIN query param for iPhone QR scanning
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pin = params.get('pair');
    if (pin && /^\d{6}$/.test(pin)) {
      setPendingPairPin(pin);
      setActivePage('mobile_pairing');
    }
  }, []);

  const pushTelemetryPoint = useCallback((payload: LiveTelemetryPayload) => {
    const snap = payload.snapshot;
    const d = new Date(snap.timestamp * 1000);
    const timeLabel = d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const pt: TelemetryPoint = {
      timeLabel,
      timestamp: snap.timestamp,
      gatewayMs: snap.gateway_ping?.avg_ms ?? null,
      externalMs: snap.external_ping?.avg_ms ?? null,
      jitterMs: snap.external_ping?.jitter_ms ?? null,
      lossPct: snap.external_ping?.packet_loss_pct ?? null,
      dnsMs: snap.protocol_timings?.dns_lookup_ms ?? null,
      rxMbps: snap.interfaces?.total_rx_mbps ?? null,
      txMbps: snap.interfaces?.total_tx_mbps ?? null,
      signalPct: snap.wlan?.signal_quality_pct ?? null,
      healthScore: payload.health.score,
    };
    setTelemetry(payload);
    setActiveMode(payload.mode);
    setHistoryBuffer((prev) => [...prev.slice(-59), pt]);
  }, []);

  const connectToEngine = useCallback(async () => {
    setConnectionState('connecting');
    setLastError(null);

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    try {
      const health = await engineClient.request<{ status: string; version: string; mode: OperatingModeId }>('/api/health');
      setEngineVersion(health.version);
      setConnectionState('connected');

      const [caps, modesRes, settingsRes, latest] = await Promise.all([
        engineClient.request<EngineCapabilities>('/api/capabilities'),
        engineClient.request<{ active_mode: OperatingModeId; modes: OperatingModePolicy[] }>('/api/modes'),
        engineClient.request<EngineSettings>('/api/settings'),
        engineClient.request<LiveTelemetryPayload>('/api/telemetry/latest'),
      ]);

      setCapabilities(caps);
      setModes(modesRes.modes);
      setActiveMode(modesRes.active_mode);
      setSettings(settingsRes);
      setHistoryBuffer([]);
      pushTelemetryPoint(latest);

      wsRef.current = engineClient.createWebSocket(
        (msg) => {
          const payload = msg as LiveTelemetryPayload;
          if (payload && payload.type === 'telemetry') {
            pushTelemetryPoint(payload);
          }
        },
        (isOpen) => {
          if (!isOpen) {
            setConnectionState((prev) => (prev === 'connected' ? 'disconnected' : prev));
          }
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach local engine';
      setLastError(msg);
      setEngineVersion(null);
      setConnectionState(demoEnabled ? 'demo_preview' : 'disconnected');
    }
  }, [demoEnabled, pushTelemetryPoint]);

  useEffect(() => {
    connectToEngine();
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connectToEngine]);

  // Demonstration Preview feed ONLY when engine is disconnected and demo preview is explicitly enabled
  useEffect(() => {
    if (connectionState !== 'demo_preview') return;

    setCapabilities(DEMO_CAPABILITIES);
    setModes(OPERATING_MODES_FALLBACK);
    setSettings(DEMO_SETTINGS);

    const initialPoints: TelemetryPoint[] = [];
    for (let i = 12; i >= 1; i--) {
      const sample = buildDemoTelemetryTick(demoTickRef.current++);
      const d = new Date((Date.now() / 1000 - i * 4) * 1000);
      initialPoints.push({
        timeLabel: d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        timestamp: sample.snapshot.timestamp - i * 4,
        gatewayMs: sample.snapshot.gateway_ping.avg_ms,
        externalMs: sample.snapshot.external_ping.avg_ms,
        jitterMs: sample.snapshot.external_ping.jitter_ms,
        lossPct: sample.snapshot.external_ping.packet_loss_pct,
        dnsMs: sample.snapshot.protocol_timings.dns_lookup_ms,
        rxMbps: sample.snapshot.interfaces.total_rx_mbps,
        txMbps: sample.snapshot.interfaces.total_tx_mbps,
        signalPct: sample.snapshot.wlan.signal_quality_pct ?? null,
        healthScore: sample.health.score,
      });
    }
    setHistoryBuffer(initialPoints);
    setTelemetry(buildDemoTelemetryTick(demoTickRef.current++));

    const timer = window.setInterval(() => {
      pushTelemetryPoint(buildDemoTelemetryTick(demoTickRef.current++));
    }, 4000);

    return () => window.clearInterval(timer);
  }, [connectionState, pushTelemetryPoint]);

  const setEngineUrl = (url: string) => {
    engineClient.setBaseUrl(url);
    setEngineUrlState(engineClient.getBaseUrl());
  };

  const enableDemoPreview = (enabled: boolean) => {
    setDemoEnabled(enabled);
    if (connectionState !== 'connected') {
      setConnectionState(enabled ? 'demo_preview' : 'disconnected');
      if (!enabled) {
        setTelemetry(null);
      }
    }
  };

  const switchMode = async (mode: OperatingModeId) => {
    if (connectionState !== 'connected') return;
    const res = await engineClient.request<{ active_mode: OperatingModeId }>('/api/modes', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
    setActiveMode(res.active_mode);
  };

  const updateSettings = async (patch: Partial<EngineSettings>) => {
    if (connectionState !== 'connected') return;
    const updated = await engineClient.request<EngineSettings>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    setSettings(updated);
  };

  return (
    <NetPulseContext.Provider
      value={{
        activePage,
        setActivePage,
        theme,
        toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
        engineUrl,
        setEngineUrl,
        connectionState,
        engineVersion,
        lastError,
        mixedContentBlocked: engineClient.isHttpsMixedContentBlocked(),
        isDemoMode: connectionState === 'demo_preview',
        enableDemoPreview,
        reconnectEngine: connectToEngine,
        telemetry,
        historyBuffer,
        capabilities,
        modes,
        activeMode,
        switchMode,
        settings,
        updateSettings,
        pendingPairPin,
      }}
    >
      {children}
    </NetPulseContext.Provider>
  );
};

export function useNetPulse() {
  const ctx = useContext(NetPulseContext);
  if (!ctx) throw new Error('useNetPulse must be used inside NetPulseProvider');
  return ctx;
}
