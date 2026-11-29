import React, { useState } from 'react';
import {
  Cloud,
  Laptop,
  BookOpen,
  Copy,
  Check,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Terminal,
} from 'lucide-react';
import { ExecutionMode } from '../types';

interface ReadmeTabProps {
  executionMode: ExecutionMode;
  setExecutionMode: (mode: ExecutionMode) => void;
  onGoToSandbox: () => void;
}

const LOCAL_INSTALL_GUIDE = `# Local Setup (Loopback Only)

1. Bootstrap with install_and_run.py (Linux / macOS / Windows):
   curl -fsSLO https://raw.githubusercontent.com/mr-yeswise/vertex-ai-router/main/install_and_run.py
   python3 install_and_run.py

2. Authenticate with Google Cloud ADC and set GCP_PROJECT_ID in .env:
   gcloud auth application-default login
   # Edit vertex-ai-router/.env -> set GCP_PROJECT_ID=your-project-id

3. Start the FastAPI router bound to loopback (127.0.0.1:8000):
   cd vertex-ai-router
   python3 install_and_run.py --run
   # Or manually:
   .venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000

Desktop apps:
- Windows: download VertexAIRouter.exe from GitHub Releases (verify SHA256SUMS.txt)
- Linux:   run linux/install.sh (systemd user service + GTK4 settings UI)`;

export const ReadmeTab: React.FC<ReadmeTabProps> = ({
  setExecutionMode,
  onGoToSandbox,
}) => {
  const [copiedGuide, setCopiedGuide] = useState(false);

  const copyGuide = () => {
    navigator.clipboard.writeText(LOCAL_INSTALL_GUIDE);
    setCopiedGuide(true);
    setTimeout(() => setCopiedGuide(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Direct Answer Card: Cloud vs Browser vs Local Computer */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-blue-400" />
            <span>Where is this running right now? (Studio Proxy vs. Local Router)</span>
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Here is the exact breakdown of the Studio preview mode versus running the FastAPI router directly on your computer:
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Box 1: Studio preview */}
          <div className="p-4 rounded-xl bg-blue-950/20 border border-blue-500/40 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-9 h-9 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">1. Studio Backend Mode (Experimental)</h3>
                  <span className="text-[11px] text-blue-300 font-mono">http://127.0.0.1:5000 (/api-proxy, /ws-proxy)</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mt-2">
                In <strong>Cloud Preview Test</strong> mode, the Vite dev server forwards requests to the local Node/Express proxy in <code className="text-blue-300">backend/</code>, which authenticates with your ADC credentials and calls <code className="text-blue-300">aiplatform.googleapis.com</code>.
              </p>

              <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>Requires <code className="text-slate-200">PROXY_HEADER</code> (32+ chars) and matching <code className="text-slate-200">VITE_APP_PROXY_HEADER</code>.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>Bound to <code className="text-slate-200">127.0.0.1:5000</code> by default.</span>
                </li>
              </ul>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/80 flex justify-end">
              <button
                onClick={() => {
                  setExecutionMode('cloud_gemini');
                  onGoToSandbox();
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <span>Test in Studio Sandbox</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Box 2: On your computer */}
          <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/40 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-9 h-9 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                  <Laptop className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">2. FastAPI Router (main.py)</h3>
                  <span className="text-[11px] text-emerald-300 font-mono">http://127.0.0.1:8000/v1</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mt-2">
                To connect OpenAI SDK clients or agents, run <code className="text-emerald-300">main.py</code> locally using <code className="text-emerald-300">install_and_run.py</code> or the Windows/Linux desktop apps.
              </p>

              <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Binds to <code className="text-white">127.0.0.1:8000</code> by default with Bearer key validation (<code className="text-white">PROXY_API_KEY</code>).</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Gemini-only routing</strong>: accepts <code className="text-white">gemini-*</code> models and refuses partner/custom endpoints with HTTP 400.</span>
                </li>
              </ul>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/80 flex justify-end">
              <button
                onClick={() => {
                  setExecutionMode('live_fastapi');
                  onGoToSandbox();
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Use Local FastAPI Mode</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Loopback Install Commands */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-blue-400" />
            <div>
              <h2 className="text-base font-bold text-white">Local Install & Run Commands</h2>
              <p className="text-xs text-slate-400">
                Uses the repository bootstrapper (<code className="text-slate-300">install_and_run.py</code>) and binds to loopback (<code className="text-slate-300">127.0.0.1</code>).
              </p>
            </div>
          </div>

          <button
            onClick={copyGuide}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition"
          >
            {copiedGuide ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedGuide ? 'Copied!' : 'Copy Commands'}</span>
          </button>
        </div>

        <pre className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs text-slate-200 font-mono overflow-auto whitespace-pre-wrap leading-relaxed">
          {LOCAL_INSTALL_GUIDE}
        </pre>
      </div>
    </div>
  );
};
