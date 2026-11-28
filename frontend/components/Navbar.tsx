import React from 'react';
import { 
  Network, 
  Terminal, 
  FileCode, 
  Sparkles,
  BookOpen,
  Download,
  Cloud,
  Laptop,
  Compass
} from 'lucide-react';
import { ExecutionMode } from '../types';

interface NavbarProps {
  activeTab: 'explorer' | 'playground' | 'exporter' | 'readme';
  setActiveTab: (tab: 'explorer' | 'playground' | 'exporter' | 'readme') => void;
  executionMode: ExecutionMode;
  setExecutionMode: (mode: ExecutionMode) => void;
  isCopilotOpen: boolean;
  setIsCopilotOpen: (open: boolean) => void;
  liveStatus: 'online' | 'offline' | 'checking';
  onOpenPersonalSetup: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  executionMode,
  setExecutionMode,
  isCopilotOpen,
  setIsCopilotOpen,
  onOpenPersonalSetup,
}) => {
  return (
    <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-600/20">
            <Network className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-base sm:text-lg tracking-tight text-white">
                Vertex AI & Partner Model Garden Router
              </h1>
              <span className="hidden sm:inline-block text-[11px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 font-mono">
                FastAPI + Multi-Publisher
              </span>
            </div>
            <p className="text-xs text-slate-400 hidden sm:block">
              Explore & route OpenAI SDK requests to Google Gemini, Anthropic Claude, Meta Llama, Mistral & Custom Endpoints
            </p>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-850 p-1 rounded-lg border border-slate-800 text-xs">
            <button
              onClick={() => setExecutionMode('cloud_gemini')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                executionMode === 'cloud_gemini'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Cloud Preview Test</span>
            </button>
            <button
              onClick={() => setExecutionMode('live_fastapi')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                executionMode === 'live_fastapi'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              <span>My Computer (:8000)</span>
            </button>
          </div>

          <button
            onClick={onOpenPersonalSetup}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download 1-Click Router</span>
          </button>

          <button
            onClick={() => setIsCopilotOpen(!isCopilotOpen)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
              isCopilotOpen
                ? 'bg-purple-600/20 border-purple-500 text-purple-300'
                : 'bg-slate-850 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-4 flex gap-1 border-t border-slate-800/80 pt-1.5 overflow-x-auto">
        <button
          onClick={() => setActiveTab('explorer')}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-t-lg border-b-2 flex items-center gap-2 transition ${
            activeTab === 'explorer'
              ? 'border-blue-500 text-blue-400 bg-slate-850/70 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>1. Explore Project & Partner Models</span>
        </button>

        <button
          onClick={() => setActiveTab('playground')}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-t-lg border-b-2 flex items-center gap-2 transition ${
            activeTab === 'playground'
              ? 'border-blue-500 text-blue-400 bg-slate-850/70 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Terminal className="w-4 h-4" />
          <span>2. Route & Test Sandbox</span>
        </button>

        <button
          onClick={() => setActiveTab('exporter')}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-t-lg border-b-2 flex items-center gap-2 transition ${
            activeTab === 'exporter'
              ? 'border-blue-500 text-blue-400 bg-slate-850/70 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileCode className="w-4 h-4" />
          <span>3. Get Python Router Code & README</span>
        </button>

        <button
          onClick={() => setActiveTab('readme')}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-t-lg border-b-2 flex items-center gap-2 transition ${
            activeTab === 'readme'
              ? 'border-blue-500 text-blue-400 bg-slate-850/70 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>4. Cloud vs Local Guide</span>
        </button>
      </div>
    </header>
  );
};
