import React, { useState } from 'react';
import { Download, Copy, Check, Code, FolderDown, FileCode } from 'lucide-react';
import { ProxySettings } from '../types';
import { 
  generateMainPy, 
  generateTestAgentPy, 
  generateEnv, 
  generateRequirements, 
  generateReadme,
  generateSingleFileInstaller
} from '../services/codeTemplates';

interface CodeExporterTabProps {
  settings: ProxySettings;
  onOpenPersonalSetup?: () => void;
}

export const CodeExporterTab: React.FC<CodeExporterTabProps> = ({ settings }) => {
  const [activeFile, setActiveFile] = useState<string>('README.md');
  const [copied, setCopied] = useState<boolean>(false);

  const fileMap: Record<string, string> = {
    'README.md': generateReadme(settings),
    'main.py': generateMainPy(settings),
    'test_agent.py': generateTestAgentPy(settings),
    '.env': generateEnv(settings),
    'requirements.txt': generateRequirements(),
    'single_file_router.py': generateSingleFileInstaller(settings),
  };

  const currentContent = fileMap[activeFile] || '';

  const handleCopy = () => {
    navigator.clipboard.writeText(currentContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const blob = new Blob([currentContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAll = () => {
    ['README.md', 'main.py', 'test_agent.py', '.env', 'requirements.txt'].forEach((filename, index) => {
      setTimeout(() => {
        const blob = new Blob([fileMap[filename]], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      }, index * 140);
    });
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Code className="w-5 h-5 text-indigo-400" />
            <span>Export Python Project & README.md</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Pre-configured with <code className="text-slate-300">PROXY_API_KEY</code> ({settings.apiKey.slice(0, 12)}...) and <code className="text-slate-300">GCP_PROJECT_ID</code> ({settings.projectId}).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleCopy}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied!' : `Copy ${activeFile}`}</span>
          </button>

          <button
            onClick={handleDownload}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download {activeFile}</span>
          </button>

          <button
            onClick={handleDownloadAll}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition shadow"
          >
            <FolderDown className="w-3.5 h-3.5" />
            <span>Download All Project Files</span>
          </button>
        </div>
      </div>

      {/* File Selector Pills */}
      <div className="flex flex-wrap gap-2">
        {Object.keys(fileMap).map((fileName) => (
          <button
            key={fileName}
            onClick={() => setActiveFile(fileName)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition flex items-center gap-1.5 ${
              activeFile === fileName
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            {fileName === 'single_file_router.py' && <FileCode className="w-3.5 h-3.5 text-emerald-300" />}
            <span>{fileName}</span>
          </button>
        ))}
      </div>

      {/* Code Viewer */}
      <pre className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs text-slate-200 font-mono overflow-auto max-h-[520px] whitespace-pre-wrap">
        {currentContent}
      </pre>
    </div>
  );
};
