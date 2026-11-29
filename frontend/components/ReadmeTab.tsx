import React, { useState } from 'react';
import { 
  Cloud, 
  Laptop, 
  BookOpen, 
  Download, 
  Copy, 
  Check, 
  ArrowRight, 
  CheckCircle2,
  HelpCircle,
  FileCode,
  Server
} from 'lucide-react';
import { ExecutionMode, ProxySettings } from '../types';
import { generateReadme, generateSingleFileInstaller } from '../services/codeTemplates';

interface ReadmeTabProps {
  settings: ProxySettings;
  executionMode: ExecutionMode;
  setExecutionMode: (mode: ExecutionMode) => void;
  onGoToSandbox: () => void;
}

export const ReadmeTab: React.FC<ReadmeTabProps> = ({
  settings,
  executionMode,
  setExecutionMode,
  onGoToSandbox,
}) => {
  const [copiedReadme, setCopiedReadme] = useState(false);

  const readmeText = generateReadme(settings);

  const copyReadme = () => {
    navigator.clipboard.writeText(readmeText);
    setCopiedReadme(true);
    setTimeout(() => setCopiedReadme(false), 1800);
  };

  const downloadReadme = () => {
    const blob = new Blob([readmeText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'README.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadSingleInstaller = () => {
    const script = generateSingleFileInstaller(settings);
    const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'single_file_router.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Direct Answer Card: Cloud vs Browser vs Local Computer */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
        <div className="border-b border-slate-800 pb-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-blue-400" />
            <span>Where is this running right now? (Cloud Preview vs. Your Computer)</span>
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Here is the exact breakdown of what is running in the cloud right now versus what runs on your computer:
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Box 1: Right here in the chat preview */}
          <div className="p-4 rounded-xl bg-blue-950/20 border border-blue-500/40 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-9 h-9 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">1. This Visual App (Hosted in Cloud Preview)</h3>
                  <span className="text-[11px] text-blue-300 font-mono">Runs right here next to the chat</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mt-2">
                The visual interface you are clicking on right now is hosted inside <strong>Google Cloud's web preview</strong> in your browser.
              </p>

              <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>When set to <strong>Cloud Preview Mode</strong>, clicking "Send Request" calls Vertex AI directly from this preview window so you can test your router immediately.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                  <span>It also generates your custom Python FastAPI files (`main.py`, `.env`, `README.md`).</span>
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
                <span>Test in Cloud Preview Now</span>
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
                  <h3 className="text-sm font-bold text-white">2. Your FastAPI Server (Runs on Your Computer)</h3>
                  <span className="text-[11px] text-emerald-300 font-mono">http://127.0.0.1:8000/v1</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mt-2">
                To connect your own Python agents or external apps, you download <code className="text-emerald-300">main.py</code> and run it in your computer's terminal.
              </p>

              <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Opens <code className="text-white">http://127.0.0.1:8000/v1</code> on your machine.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Direct Model Routing</strong>: Whatever Vertex AI model your agent requests (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-embedding-001`) is routed directly to Vertex AI without changing models.</span>
                </li>
              </ul>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
              <button
                onClick={downloadSingleInstaller}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition shadow"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>Download 1-File Router Bundle (single_file_router.py)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Full README.md File Viewer */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-blue-400" />
            <div>
              <h2 className="text-base font-bold text-white">README.md (Included in Your Download)</h2>
              <p className="text-xs text-slate-400">
                Step-by-step instructions for running your Vertex AI Agent Platform Router locally.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={copyReadme}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition"
            >
              {copiedReadme ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedReadme ? 'Copied README.md!' : 'Copy README.md'}</span>
            </button>

            <button
              onClick={downloadReadme}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition shadow"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download README.md</span>
            </button>
          </div>
        </div>

        <pre className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs text-slate-200 font-mono overflow-auto max-h-[500px] whitespace-pre-wrap leading-relaxed">
          {readmeText}
        </pre>
      </div>
    </div>
  );
};
