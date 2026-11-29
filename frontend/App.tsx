import React, { useState } from 'react';
import { Navbar } from './components/Navbar';
import { ConfigBar } from './components/ConfigBar';
import { ModelExplorerTab } from './components/ModelExplorerTab';
import { PlaygroundTab } from './components/PlaygroundTab';
import { CodeExporterTab } from './components/CodeExporterTab';
import { ReadmeTab } from './components/ReadmeTab';
import { AiCopilotDrawer } from './components/AiCopilotDrawer';
import { PersonalSetupModal } from './components/PersonalSetupModal';
import { ExecutionMode, ProxySettings, VertexModelInfo } from './types';
import { runtimeConfig } from './resources/router-server/config';
import { Cloud, Laptop, HelpCircle, Download } from 'lucide-react';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'explorer' | 'playground' | 'exporter' | 'readme'>('explorer');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('cloud_gemini');
  const [selectedModel, setSelectedModel] = useState<string>(runtimeConfig.model || 'google/gemini-4-argon');
  const [customModels, setCustomModels] = useState<VertexModelInfo[]>([]);
  const [isCopilotOpen, setIsCopilotOpen] = useState<boolean>(false);
  const [isPersonalSetupOpen, setIsPersonalSetupOpen] = useState<boolean>(false);
  const [liveStatus, setLiveStatus] = useState<'online' | 'offline' | 'checking'>('offline');

  const [settings, setSettings] = useState<ProxySettings>({
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiKey: (import.meta as any).env?.VITE_PROXY_API_KEY || '',
    projectId: '',
    region: 'global',
    defaultChatModel: runtimeConfig.model || 'google/gemini-4-argon',
    defaultEmbeddingModel: 'gemini-embedding-001',
  });

  const checkLiveServerHealth = async () => {
    setLiveStatus('checking');
    const healthUrl = settings.baseUrl.replace(/\/v1\/?$/, '') + '/health';
    try {
      const res = await fetch(healthUrl, { method: 'GET' });
      if (res.ok) {
        setLiveStatus('online');
      } else {
        setLiveStatus('offline');
      }
    } catch {
      setLiveStatus('offline');
    }
  };

  const handleSelectModelForRouting = (modelId: string) => {
    setSelectedModel(modelId);
    setActiveTab('playground');
  };

  const handleAddCustomModel = (newModel: VertexModelInfo) => {
    setCustomModels(prev => [newModel, ...prev]);
    setSelectedModel(newModel.id);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        executionMode={executionMode}
        setExecutionMode={(mode) => {
          setExecutionMode(mode);
          if (mode === 'live_fastapi') {
            checkLiveServerHealth();
          }
        }}
        isCopilotOpen={isCopilotOpen}
        setIsCopilotOpen={setIsCopilotOpen}
        liveStatus={liveStatus}
        onOpenPersonalSetup={() => setIsPersonalSetupOpen(true)}
      />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 flex-1 flex flex-col gap-5">
        {/* Top Status & Active Routed Model Banner */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            {executionMode === 'cloud_gemini' ? (
              <div className="flex items-center gap-2 text-blue-300">
                <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
                <span>
                  <strong>Active Routed Model: <code className="text-emerald-400 font-mono">{selectedModel}</code></strong> — Supports <code className="text-slate-200">google/gemini-4-argon</code>, <code className="text-slate-200">gemini-3.8-flash</code>, Gemini 2.5, and Third-Party Partner models.
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-emerald-300">
                <Laptop className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>Connected to Your Computer (<code className="text-white">{settings.baseUrl}</code>)</strong> — Routing to <code className="text-white font-mono">{selectedModel}</code> on your local FastAPI server.
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('readme')}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1.5 transition"
            >
              <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
              <span>Cloud vs Local Explained</span>
            </button>
            <button
              onClick={() => setIsPersonalSetupOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Run on My Computer</span>
            </button>
          </div>
        </div>

        <ConfigBar
          settings={settings}
          setSettings={setSettings}
          onCheckHealth={checkLiveServerHealth}
        />

        {activeTab === 'explorer' && (
          <ModelExplorerTab
            settings={settings}
            executionMode={executionMode}
            selectedModel={selectedModel}
            onSelectModelForRouting={handleSelectModelForRouting}
            customModels={customModels}
            onAddCustomModel={handleAddCustomModel}
          />
        )}

        {activeTab === 'playground' && (
          <PlaygroundTab
            settings={settings}
            executionMode={executionMode}
            selectedModel={selectedModel}
            setSelectedModel={setSelectedModel}
            customModels={customModels}
            onOpenExplorer={() => setActiveTab('explorer')}
          />
        )}

        {activeTab === 'exporter' && (
          <CodeExporterTab
            settings={settings}
            onOpenPersonalSetup={() => setIsPersonalSetupOpen(true)}
          />
        )}

        {activeTab === 'readme' && (
          <ReadmeTab
            settings={settings}
            executionMode={executionMode}
            setExecutionMode={(mode) => {
              setExecutionMode(mode);
              if (mode === 'live_fastapi') checkLiveServerHealth();
            }}
            onGoToSandbox={() => setActiveTab('playground')}
          />
        )}
      </main>

      <AiCopilotDrawer
        isOpen={isCopilotOpen}
        onClose={() => setIsCopilotOpen(false)}
      />

      <PersonalSetupModal
        isOpen={isPersonalSetupOpen}
        onClose={() => setIsPersonalSetupOpen(false)}
        settings={settings}
      />
    </div>
  );
};

export default App;
