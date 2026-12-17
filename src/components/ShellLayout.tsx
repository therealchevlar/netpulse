import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  FileText,
  Gamepad2,
  HeartPulse,
  LayoutDashboard,
  Menu,
  Moon,
  Network,
  Play,
  Plug,
  Radar,
  ScrollText,
  Settings,
  Shield,
  Sliders,
  Smartphone,
  Sun,
  Tv,
  X,
} from 'lucide-react';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';
import type { PageId } from '../types/telemetry';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Monitor' | 'Optimize' | 'Infrastructure' | 'System';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Monitor' },
  { id: 'live_network', label: 'Live Network', icon: Activity, group: 'Monitor' },
  { id: 'ai_diagnostics', label: 'AI Diagnostics', icon: Cpu, group: 'Monitor' },
  { id: 'analytics', label: 'Historical Analytics', icon: BarChart3, group: 'Monitor' },
  { id: 'optimization', label: 'Optimization Center', icon: Sliders, group: 'Optimize' },
  { id: 'gaming', label: 'Gaming', icon: Gamepad2, group: 'Optimize' },
  { id: 'streaming', label: 'Streaming', icon: Tv, group: 'Optimize' },
  { id: 'recovery', label: 'Recovery Center', icon: HeartPulse, group: 'Optimize' },
  { id: 'wifi_radar', label: 'Wi-Fi Radar', icon: Radar, group: 'Infrastructure' },
  { id: 'devices', label: 'Network Devices', icon: Network, group: 'Infrastructure' },
  { id: 'app_traffic', label: 'Application Traffic', icon: Shield, group: 'Infrastructure' },
  { id: 'reports', label: 'ISP Reports', icon: FileText, group: 'Infrastructure' },
  { id: 'engine_connection', label: 'Engine Connection', icon: Plug, group: 'System' },
  { id: 'mobile_pairing', label: 'Mobile Pairing', icon: Smartphone, group: 'System' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
  { id: 'logs', label: 'System Logs', icon: ScrollText, group: 'System' },
];

const GROUPS: Array<NavItem['group']> = ['Monitor', 'Optimize', 'Infrastructure', 'System'];

export const ShellLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activePage,
    setActivePage,
    theme,
    toggleTheme,
    connectionState,
    engineVersion,
    reconnectEngine,
    enableDemoPreview,
  } = useNetPulse();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [probing, setProbing] = useState(false);

  const currentItem = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  const handleRunProbe = async () => {
    if (connectionState !== 'connected') {
      setActivePage('engine_connection');
      return;
    }
    setProbing(true);
    try {
      await engineClient.request('/api/scan/probe', { method: 'POST' });
    } catch {
      // handled by context
    } finally {
      setProbing(false);
    }
  };

  const renderNavLinks = (onPick?: () => void) => (
    <div className="space-y-5">
      {GROUPS.map((group) => (
        <div key={group}>
          <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            {group}
          </div>
          <div className="space-y-0.5">
            {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActivePage(item.id);
                    onPick?.();
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-teal-500/12 text-teal-700 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-600 dark:text-teal-400' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0b0e14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0e131c]">
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800/90">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            NETPULSE AI
          </span>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4">{renderNavLinks()}</nav>
        <div className="p-3 border-t border-slate-200 dark:border-slate-800/90 text-xs">
          <button
            type="button"
            onClick={() => setActivePage('engine_connection')}
            className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {connectionState === 'connected'
                  ? 'Engine Connected'
                  : connectionState === 'demo_preview'
                    ? 'Demo Preview'
                    : 'Engine Offline'}
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {engineVersion ? `v${engineVersion}` : 'Local'}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {connectionState === 'connected' ? 'Live telemetry active' : 'Click to connect Windows engine'}
            </div>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-Zone Contract) */}
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-[#0e131c]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                {currentItem.group}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleRunProbe}
              disabled={probing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {connectionState === 'connected' ? (probing ? 'Scanning...' : 'Run Probe') : 'Engine Setup'}
            </button>
          </div>
        </header>

        {/* Explicit Real vs Demo Preview Banner */}
        {connectionState !== 'connected' && (
          <div className="px-4 lg:px-6 py-2.5 border-b border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/35 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200">
            <div className="min-w-0">
              <span className="font-semibold">
                {connectionState === 'demo_preview'
                  ? 'Demonstration Preview Mode — Sample Data Only'
                  : 'Local Windows Engine Disconnected'}
              </span>
              <span className="ml-2 text-amber-800 dark:text-amber-300/90">
                Real measurements and system optimization controls are disabled until connected to your local Python engine.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => enableDemoPreview(connectionState !== 'demo_preview')}
                className="px-2.5 py-1 rounded border border-amber-400 dark:border-amber-600 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {connectionState === 'demo_preview' ? 'Hide Demo Data' : 'Show Demo Preview'}
              </button>
              <button
                type="button"
                onClick={() => reconnectEngine()}
                className="px-2.5 py-1 rounded bg-amber-700 text-white hover:bg-amber-600 transition-colors whitespace-nowrap cursor-pointer"
              >
                Retry Connection
              </button>
              <button
                type="button"
                onClick={() => setActivePage('engine_connection')}
                className="px-2.5 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
              >
                Download Engine
              </button>
            </div>
          </div>
        )}

        {/* Main Scroll Viewport */}
        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[82vw] bg-white dark:bg-[#0e131c] border-r border-slate-200 dark:border-slate-800 flex flex-col h-full">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold text-sm">NETPULSE AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3">
              {renderNavLinks(() => setMobileMenuOpen(false))}
            </nav>
          </div>
        </div>
      )}

      {/* Mobile Bottom Thumb Bar (4 destinations, compact height <= 15% cap) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0e131c]/95 backdrop-blur-md"
      >
        {[
          { id: 'overview' as PageId, label: 'Overview', icon: LayoutDashboard },
          { id: 'live_network' as PageId, label: 'Live', icon: Activity },
          { id: 'ai_diagnostics' as PageId, label: 'PulseAI', icon: Cpu },
          { id: 'engine_connection' as PageId, label: 'Engine', icon: Plug },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activePage === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActivePage(tab.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] text-[10px] font-medium cursor-pointer ${
                active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />
    </div>
  );
};
