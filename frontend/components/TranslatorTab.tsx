import React, { useState, useEffect } from 'react';
import { ArrowRightLeft, Sparkles, Check, Copy, AlertTriangle } from 'lucide-react';
import { translateFullRequest } from '../services/translator';
import { ProxySettings } from '../types';

interface TranslatorTabProps {
  settings: ProxySettings;
}

const DEFAULT_SAMPLE_REQUEST = {
  model: "gpt-4o",
  messages: [
    { role: "system", content: "You are an autonomous SRE agent for Kubernetes clusters." },
    { role: "user", content: "Inspect cluster health in europe-west3 and restart unhealthy pods." },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_k8s_status_88",
          type: "function",
          function: {
            name: "get_cluster_nodes",
            arguments: "{\"region\": \"europe-west3\", \"status\": \"unhealthy\"}"
          }
        }
      ]
    },
    {
      role: "tool",
      tool_call_id: "call_k8s_status_88",
      name: "get_cluster_nodes",
      content: "{\"nodes\": [{\"name\": \"node-pool-1-a\", \"status\": \"Ready\"}], \"warnings\": 0}"
    }
  ],
  tools: [
    {
      type: "function",
      function: {
        name: "get_cluster_nodes",
        description: "Retrieves GKE cluster worker node statuses",
        parameters: {
          type: "object",
          properties: {
            region: { type: ["string", "null"], description: "GCP region ID" },
            status: { type: "string", enum: ["all", "healthy", "unhealthy"] }
          },
          required: ["region"],
          additionalProperties: false,
          strict: true
        }
      }
    }
  ],
  tool_choice: "auto",
  temperature: 0.1
};

export const TranslatorTab: React.FC<TranslatorTabProps> = ({ settings }) => {
  const [inputJson, setInputJson] = useState<string>(JSON.stringify(DEFAULT_SAMPLE_REQUEST, null, 2));
  const [outputJson, setOutputJson] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const performTranslation = () => {
    try {
      setError(null);
      const parsed = JSON.parse(inputJson);
      const translated = translateFullRequest(parsed, settings.projectId, settings.region);
      setOutputJson(JSON.stringify(translated, null, 2));
    } catch (err: any) {
      setError(`Invalid JSON syntax: ${err.message}`);
    }
  };

  useEffect(() => {
    performTranslation();
  }, [inputJson, settings.projectId, settings.region]);

  const copyOutput = () => {
    navigator.clipboard.writeText(outputJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5 text-blue-400" />
            <span>Bi-Directional Schema & Protocol Translation Engine</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Inspect how the proxy sanitizes strict OpenAI JSON Schema properties (such as removing unsupported <code className="text-slate-300">additionalProperties</code>, <code className="text-slate-300">$schema</code>, and <code className="text-slate-300">strict</code>), combines multi-turn <code className="text-slate-300">role="tool"</code> messages into consecutive GenAI FunctionResponses, and extracts <code className="text-slate-300">system_instruction</code>.
          </p>
        </div>

        <button
          onClick={performTranslation}
          className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Re-translate Now</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Input Pane */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-mono font-semibold text-blue-400">
            Inbound OpenAI ChatCompletionRequest Payload:
          </label>
          <textarea
            rows={18}
            value={inputJson}
            onChange={(e) => setInputJson(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Output Pane */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-mono font-semibold text-emerald-400">
              Outbound google.genai.types.GenerateContentConfig & Contents:
            </label>
            <button
              onClick={copyOutput}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Copy</span>
            </button>
          </div>
          <pre className="w-full h-[380px] bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-emerald-300 font-mono overflow-auto">
            {outputJson}
          </pre>
        </div>
      </div>
    </div>
  );
};
