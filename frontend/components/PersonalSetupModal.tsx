import React, { useState } from 'react';
import { 
  X, 
  Check, 
  Copy, 
  Download, 
  Laptop, 
  FolderDown,
  FileCode
} from 'lucide-react';
import { ProxySettings } from '../types';
import { 
  generateMainPy, 
  generateTestAgentPy, 
  generateEnv, 
  generateRequirements, 
  generateReadme,
  generateSingleFileInstaller
} from '../services/codeTemplates';

interface PersonalSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ProxySettings;
}

export const PersonalSetupModal: React.FC<PersonalSetupModalProps> = ({ isOpen, onClose, settings }) => {
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (!isOpen) return null;

  const terminalCommands = `python3 single_file_router.py
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
gcloud auth application-default login
uvicorn main:app --host 0.0.0.0 --port 8000 --reload`;

  const copyCommands = () => {
    navigator.clipboard.writeText(terminalCommands);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const downloadSingleInstaller = () => {
    const content = generateSingleFileInstaller(settings);
    const blob = new Blob([content], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'single_file_router.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadAllSeparateFiles = () => {
    const files: Record<string, string> = {
      'README.md': generateReadme(settings),
      'main.py': generateMainPy(settings),
      'test_agent.py': generateTestAgentPy(settings),
      '.env': generateEnv(settings),
      'requirements.txt': generateRequirements(),
    };

    Object.entries(files).forEach(([name, content], idx) => {
      setTimeout(() => {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
      }, idx * 150);
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Laptop className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Simple 2-Step Local Download & Run</h2>
              <p className="text-xs text-slate-400">
                Save the proxy to your computer and run it in under 60 seconds.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 text-xs">
          {/* Step 1 */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="font-bold text-sm text-white flex items-center justify-between">
              <span>Step 1: Download the Project</span>
              <span className="text-[11px] text-emerald-400 font-mono">Includes README.md & main.py</span>
            </div>
            <p className="text-slate-400">
              Choose <strong>Option A</strong> to download a single Python script that unpacks all files (`README.md`, `main.py`, `.env`, `requirements.txt`, `test_agent.py`) into your folder, or <strong>Option B</strong> to download each file directly.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                onClick={downloadSingleInstaller}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-2 shadow transition"
              >
                <FileCode className="w-4 h-4" />
                <span>Option A: Download 1-File Bundle (single_file_router.py)</span>
              </button>

              <button
                onClick={downloadAllSeparateFiles}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium border border-slate-700 flex items-center gap-2 transition"
              >
                <FolderDown className="w-4 h-4 text-blue-400" />
                <span>Option B: Download All 5 Files + README.md</span>
              </button>
            </div>
          </div>

          {/* Step 2 */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-white">Step 2: Run in Your Terminal</span>
              <button
                onClick={copyCommands}
                className="text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCmd ? 'Copied!' : 'Copy Commands'}</span>
              </button>
            </div>
            <pre className="p-3 bg-slate-900 border border-slate-800 rounded-lg font-mono text-[11px] text-emerald-400 overflow-x-auto">
              {terminalCommands}
            </pre>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between text-xs text-slate-400">
          <span>Want to test without installing Python? Use <strong>In-App Vertex AI</strong> mode!</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
