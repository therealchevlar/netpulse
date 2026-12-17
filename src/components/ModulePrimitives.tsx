import React from 'react';
import { AlertTriangle, Lock, ServerOff } from 'lucide-react';
import { useNetPulse } from '../context/NetPulseContext';

export const Panel: React.FC<{
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, children, className = '' }) => (
  <section
    className={`rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111620] p-5 ${className}`}
  >
    {(title || action) && (
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          {title && (
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    )}
    {children}
  </section>
);

export const MetricTile: React.FC<{
  label: string;
  value: string;
  unit?: string;
  detail?: string;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}> = ({ label, value, unit, detail, tone = 'default' }) => {
  const toneClass =
    tone === 'good'
      ? 'text-teal-600 dark:text-teal-400'
      : tone === 'warn'
        ? 'text-amber-600 dark:text-amber-400'
        : tone === 'bad'
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111620] p-4">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1.5 flex items-baseline gap-1 font-mono tabular-nums ${toneClass}`}>
        <span className="text-2xl font-semibold tracking-tight">{value}</span>
        {unit && <span className="text-xs text-slate-500 dark:text-slate-400">{unit}</span>}
      </div>
      {detail && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{detail}</div>}
    </div>
  );
};

export const EngineDisconnectedNotice: React.FC<{ featureLabel: string }> = ({ featureLabel }) => {
  const { connectionState, setActivePage } = useNetPulse();
  if (connectionState === 'connected') return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
      <div className="flex items-center gap-2.5 min-w-0">
        <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <strong>{featureLabel}</strong> requires a live connection to the local Windows Python engine. Controls are disabled in{' '}
          {connectionState === 'demo_preview' ? 'Demo Preview' : 'Disconnected'} state.
        </span>
      </div>
      <button
        type="button"
        onClick={() => setActivePage('engine_connection')}
        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        Connect Local Engine
      </button>
    </div>
  );
};

export const UnavailableFeatureCard: React.FC<{
  title: string;
  reason: string;
  requiresAdmin?: boolean;
}> = ({ title, reason, requiresAdmin }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] p-4 flex items-start gap-3">
    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
    <div className="text-xs space-y-1">
      <div className="font-semibold text-slate-800 dark:text-slate-200">
        {title} — Unavailable {requiresAdmin ? '(Elevation Required)' : '(Platform Restricted)'}
      </div>
      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{reason}</p>
    </div>
  </div>
);

export const EmptyStateCard: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  disabled?: boolean;
}> = ({ title, description, actionLabel, onAction, disabled }) => (
  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center">
    <ServerOff className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-600" />
    <h3 className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        disabled={disabled}
        className="mt-4 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
