import React, { useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { EngineDisconnectedNotice, Panel } from '../components/ModulePrimitives';
import { useNetPulse } from '../context/NetPulseContext';
import { engineClient } from '../services/engineClient';

export const AiDiagnosticsPage: React.FC = () => {
  const { telemetry, connectionState } = useNetPulse();
  const [question, setQuestion] = useState('');
  const [aiReply, setAiReply] = useState<{ provider: string; model: string; explanation: string } | null>(null);
  const [asking, setAsking] = useState(false);

  const diagnostics = telemetry?.diagnostics;

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectionState !== 'connected') return;
    setAsking(true);
    try {
      const res = await engineClient.request<{ provider: string; model: string; explanation: string }>(
        '/api/ai/explain',
        {
          method: 'POST',
          body: JSON.stringify({ question }),
        }
      );
      setAiReply(res);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      <EngineDisconnectedNotice featureLabel="Live AI Explanation & Action Dispatch" />

      {/* Rolling Baseline Summary */}
      <Panel
        title="Statistical Baseline (Rolling 120-Sample Window)"
        subtitle={diagnostics?.engine || 'PulseAI Deterministic Diagnostic Engine'}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Gateway Median RTT</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
              {diagnostics?.baseline.gw_median != null ? `${diagnostics.baseline.gw_median} ms` : 'Collecting...'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">External Median RTT</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
              {diagnostics?.baseline.ext_median != null ? `${diagnostics.baseline.ext_median} ms` : 'Collecting...'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">DNS Median Lookup</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
              {diagnostics?.baseline.dns_median != null ? `${diagnostics.baseline.dns_median} ms` : 'Collecting...'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Wi-Fi Median Signal</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
              {diagnostics?.baseline.signal_median != null ? `${diagnostics.baseline.signal_median}%` : 'N/A'}
            </div>
          </div>
        </div>
      </Panel>

      {/* Deterministic Fault Diagnoses */}
      <div className="space-y-4">
        {(diagnostics?.diagnoses || []).map((diag, idx) => (
          <Panel
            key={`${diag.fault_category}-${idx}`}
            title={diag.fault_category}
            subtitle={`Allowlisted Action: ${diag.recommended_action}`}
            action={
              <span className="font-mono text-xs font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
                {diag.confidence}% Confidence
              </span>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2.5">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Probable Cause: </span>
                  <span className="text-slate-600 dark:text-slate-300">{diag.probable_cause}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Supporting Measurements:</span>
                  <ul className="mt-1 list-disc list-inside font-mono text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                    {diag.supporting_measurements.map((m, mIdx) => (
                      <li key={mIdx}>{m}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Expected Benefit: </span>
                  <span className="text-slate-600 dark:text-slate-300">{diag.expected_benefit}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Potential Risks: </span>
                  <span className="text-slate-600 dark:text-slate-300">{diag.potential_risks}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Verification Procedure: </span>
                  <span className="text-slate-600 dark:text-slate-300">{diag.verification_procedure}</span>
                </div>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      {/* Optional Local Ollama / Gemini Conversational Explanation */}
      <Panel
        title="Natural-Language Diagnostic Assistant (Optional Ollama / Local Engine)"
        subtitle="Uses local Ollama when running, optional user GEMINI_API_KEY, or falls back to deterministic local rules. Never executes arbitrary commands."
      >
        <form onSubmit={handleAsk} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask why your speed dropped to 1 Mbps or how to fix gaming lag..."
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1118] px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="submit"
            disabled={connectionState !== 'connected' || asking}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-500 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {asking ? 'Analyzing...' : 'Explain Diagnosis'}
          </button>
        </form>

        {aiReply && (
          <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1118] p-4 text-xs space-y-1.5">
            <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
              <MessageSquare className="w-3.5 h-3.5 text-teal-500" />
              <span>
                Provider: {aiReply.provider} · Model: {aiReply.model}
              </span>
            </div>
            <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
              {aiReply.explanation}
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
};
