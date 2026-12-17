import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { MetricTile, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

interface IspReportData {
  generated_at: number;
  window_hours: number;
  redacted: boolean;
  subscribed_down_mbps: number;
  subscribed_up_mbps: number;
  metrics_summary: {
    sample_count: number;
    speed_test_count: number;
    avg_download_mbps: number | null;
    min_download_mbps: number | null;
    avg_upload_mbps: number | null;
    avg_gateway_latency_ms: number | null;
    avg_external_latency_ms: number | null;
    avg_packet_loss_pct: number | null;
    outage_count: number;
    total_outage_sec: number;
  };
  isp_fault_assessment: string;
  diagnostic_confidence: number;
  summary_text: string;
}

export const ReportsPage: React.FC = () => {
  const { connectionState, settings, telemetry } = useNetPulse();
  const [hours, setHours] = useState(24);
  const [redact, setRedact] = useState(true);
  const [report, setReport] = useState<IspReportData | null>(null);

  useEffect(() => {
    if (connectionState === 'connected') {
      engineClient
        .request<IspReportData>(`/api/reports/isp?hours=${hours}&redact=${redact}`)
        .then(setReport)
        .catch(() => {});
    } else {
      setReport({
        generated_at: Date.now() / 1000,
        window_hours: hours,
        redacted: redact,
        subscribed_down_mbps: settings.subscribed_down_mbps,
        subscribed_up_mbps: settings.subscribed_up_mbps,
        metrics_summary: {
          sample_count: 12,
          speed_test_count: 1,
          avg_download_mbps: 1.42,
          min_download_mbps: 1.42,
          avg_upload_mbps: 0.68,
          avg_gateway_latency_ms: telemetry?.snapshot.gateway_ping.avg_ms ?? 16.5,
          avg_external_latency_ms: telemetry?.snapshot.external_ping.avg_ms ?? 118.0,
          avg_packet_loss_pct: telemetry?.snapshot.external_ping.packet_loss_pct ?? 4.0,
          outage_count: 0,
          total_outage_sec: 0,
        },
        isp_fault_assessment:
          'Demo Preview sample: Connect the local Windows engine to generate verifiable time-stamped ISP complaint reports.',
        diagnostic_confidence: 65,
        summary_text: `Subscribed: ${settings.subscribed_down_mbps} Mbps Down. Connect local engine for real evidence export.`,
      });
    }
  }, [connectionState, hours, redact, settings.subscribed_down_mbps, settings.subscribed_up_mbps]);

  const handleExportPdf = () => {
    if (!report) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('NETPULSE AI — ISP Diagnostic Complaint Report', 14, 20);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date(report.generated_at * 1000).toISOString()}`, 14, 28);
    doc.text(`Window: Last ${report.window_hours} Hours | Redacted: ${report.redacted ? 'Yes' : 'No'}`, 14, 34);

    doc.setFontSize(12);
    doc.text('1. Package vs Measured Performance', 14, 46);
    doc.setFontSize(10);
    const lines = [
      `Subscribed Package: ${report.subscribed_down_mbps} Mbps Download / ${report.subscribed_up_mbps} Mbps Upload`,
      `Measured Avg Download: ${report.metrics_summary.avg_download_mbps ?? 'N/A'} Mbps (Min: ${report.metrics_summary.min_download_mbps ?? 'N/A'} Mbps)`,
      `Measured Avg Upload: ${report.metrics_summary.avg_upload_mbps ?? 'N/A'} Mbps`,
      `Local Gateway Avg Latency: ${report.metrics_summary.avg_gateway_latency_ms ?? 'N/A'} ms`,
      `External WAN Avg Latency: ${report.metrics_summary.avg_external_latency_ms ?? 'N/A'} ms`,
      `Average Packet Loss: ${report.metrics_summary.avg_packet_loss_pct ?? 'N/A'}%`,
      `Outages: ${report.metrics_summary.outage_count} (${report.metrics_summary.total_outage_sec}s total)`,
    ];
    lines.forEach((l, i) => doc.text(l, 14, 54 + i * 6));

    doc.setFontSize(12);
    doc.text(`2. Assessment (${report.diagnostic_confidence}% Diagnostic Confidence)`, 14, 104);
    doc.setFontSize(10);
    const wrapped = doc.splitTextToSize(report.isp_fault_assessment, 180);
    doc.text(wrapped, 14, 112);

    doc.save('netpulse_isp_complaint_report.pdf');
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'netpulse_isp_report.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = async () => {
    if (connectionState === 'connected') {
      const csvText = await engineClient.request<string>(`/api/reports/isp.csv?hours=${hours}&redact=${redact}`);
      const blob = new Blob([csvText], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'netpulse_isp_report.csv';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="space-y-6">
      <Panel
        title="PulseReport — ISP Complaint Evidence Generator"
        subtitle="Compares your 25 Mbps subscribed package against time-stamped WAN speeds, gateway hops, and outage durations"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer mr-2">
              <input
                type="checkbox"
                checked={redact}
                onChange={(e) => setRedact(e.target.checked)}
                className="rounded border-slate-400"
              />
              Redact SSID/BSSID
            </label>
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              aria-label="Report time window"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-2.5 py-1.5 text-xs"
            >
              <option value={24}>Last 24 Hours</option>
              <option value={72}>Last 3 Days</option>
              <option value={168}>Last 7 Days</option>
            </select>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export PDF
            </button>
            <button
              type="button"
              disabled={connectionState !== 'connected'}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
          </div>
        }
      >
        {report && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <MetricTile
                label="Subscribed Plan"
                value={`${report.subscribed_down_mbps}`}
                unit="Mbps"
                detail={`Upload plan: ${report.subscribed_up_mbps} Mbps`}
              />
              <MetricTile
                label="Measured Avg Download"
                value={report.metrics_summary.avg_download_mbps != null ? `${report.metrics_summary.avg_download_mbps}` : 'N/A'}
                unit="Mbps"
                tone={(report.metrics_summary.avg_download_mbps ?? 0) < report.subscribed_down_mbps * 0.4 ? 'bad' : 'good'}
              />
              <MetricTile
                label="Gateway vs WAN RTT"
                value={`${report.metrics_summary.avg_gateway_latency_ms ?? 'N/A'} / ${report.metrics_summary.avg_external_latency_ms ?? 'N/A'}`}
                unit="ms"
              />
              <MetricTile
                label="Diagnostic Confidence"
                value={`${report.diagnostic_confidence}`}
                unit="%"
              />
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] p-4 text-xs space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">Evidence Assessment</div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{report.isp_fault_assessment}</p>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};
