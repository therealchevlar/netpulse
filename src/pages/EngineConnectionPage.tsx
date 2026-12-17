import React, { useState } from 'react';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, ShieldCheck, Terminal, XCircle } from 'lucide-react';
import { Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { downloadWindowsEngineBundle, getBundledEngineFileList } from '../services/bundleExporter';

export const EngineConnectionPage: React.FC = () => {
  const {
    engineUrl,
    setEngineUrl,
    connectionState,
    engineVersion,
    lastError,
    mixedContentBlocked,
    reconnectEngine,
    capabilities,
  } = useNetPulse();

  const [urlInput, setUrlInput] = useState(engineUrl);
  const [downloading, setDownloading] = useState(false);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setEngineUrl(urlInput);
    await reconnectEngine();
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadWindowsEngineBundle();
    } finally {
      setDownloading(false);
    }
  };

  const bundledFiles = getBundledEngineFileList();

  return (
    <div className="space-y-6">
      {/* Connection Diagnostics */}
      <Panel
        title="Local Windows Networking Engine Status"
        subtitle="NETPULSE AI communicates with a local Python FastAPI + WebSocket engine running on your Windows laptop"
        action={
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-500 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {downloading ? 'Packaging Bundle...' : 'Download Windows Engine (.zip)'}
          </button>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs mb-5">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <div className="text-slate-500 dark:text-slate-400">Connection State</div>
            <div className="mt-1 font-semibold text-sm flex items-center gap-2">
              {connectionState === 'connected' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-teal-500" />
                  <span className="text-teal-600 dark:text-teal-400">Connected (Live Telemetry)</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-amber-500" />
                  <span className="text-amber-600 dark:text-amber-400">
                    {connectionState === 'demo_preview' ? 'Disconnected (Demo Preview)' : 'Disconnected'}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <div className="text-slate-500 dark:text-slate-400">Backend Version & OS</div>
            <div className="mt-1 font-mono font-semibold text-sm">
              {engineVersion ? `v${engineVersion}` : 'Not Connected'} · {capabilities.os}
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118]">
            <div className="text-slate-500 dark:text-slate-400">Privilege Level</div>
            <div className="mt-1 font-semibold text-sm flex items-center gap-2">
              {capabilities.is_admin ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-teal-500" />
                  <span>Administrator (All Windows Ops Ready)</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                  <span>Standard User (Core Monitoring Safe)</span>
                </>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleConnect} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="http://127.0.0.1:8765"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Test & Reconnect
          </button>
        </form>

        {lastError && (
          <div className="mt-3 text-xs text-rose-500 font-mono">
            Last connection error: {lastError}
          </div>
        )}

        {mixedContentBlocked && (
          <div className="mt-4 rounded-lg border border-amber-400/40 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="font-semibold">Browser Security Notice (HTTPS Cloud Preview → Localhost HTTP)</div>
            <p className="leading-relaxed">
              You are viewing this dashboard over an HTTPS cloud URL. Modern browsers block HTTPS pages from making
              unencrypted requests to <code className="font-mono">http://127.0.0.1:8765</code>. To connect to your
              real Windows laptop engine, click <strong>Download Windows Engine (.zip)</strong> above, run{' '}
              <code className="font-mono">engine\setup.bat</code> and <code className="font-mono">engine\start.bat</code>,
              and open <code className="font-mono">http://127.0.0.1:8765</code> directly on your laptop.
            </p>
          </div>
        )}
      </Panel>

      {/* Setup Instructions */}
      <Panel
        title="Local Windows Installation & Launch"
        subtitle="Run completely locally on Windows 10/11 with zero recurring cloud cost"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <div className="space-y-2.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-teal-500" />
              One-Click Windows Launchers
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300">
              <li>
                Download and extract <code className="font-mono">netpulse-ai-windows-engine.zip</code> (or export this entire project).
              </li>
              <li>
                Install Python 3.10+ for Windows with <strong>Add Python to PATH</strong> checked.
              </li>
              <li>
                Double-click <code className="font-mono">engine\setup.bat</code> to install pinned packages and initialize SQLite.
              </li>
              <li>
                Double-click <code className="font-mono">engine\start.bat</code> to launch FastAPI, the system tray icon, and the local dashboard at <code className="font-mono">http://127.0.0.1:8765</code>.
              </li>
              <li>
                Use <code className="font-mono">engine\stop.bat</code> to shut down gracefully.
              </li>
            </ol>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Included Engine Files ({bundledFiles.length} modules)
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] p-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
              {bundledFiles.map((f) => (
                <div key={f}>{f}</div>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      {/* Capability Matrix */}
      <Panel
        title="System Capability Matrix"
        subtitle="Explicit detection of available, privileged, and unsupported OS networking interfaces"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {Object.entries(capabilities.capabilities).map(([key, cap]) => (
            <div
              key={key}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] flex items-start justify-between gap-3"
            >
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 capitalize">
                  {key.replace(/_/g, ' ')}
                </div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">{cap.reason}</div>
              </div>
              <span
                className={`font-mono text-[11px] font-semibold shrink-0 ${
                  cap.supported ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {cap.supported ? 'Supported' : cap.requires_admin ? 'Admin / Unavailable' : 'Unavailable'}
              </span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};
