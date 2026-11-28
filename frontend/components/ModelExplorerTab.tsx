import React, { useState } from 'react';
import { 
  Compass, 
  Search, 
  Sparkles, 
  ArrowRight, 
  Plus, 
  RefreshCw, 
  CheckCircle2, 
  Layers, 
  Wrench, 
  Eye, 
  Server,
  Copy,
  Check
} from 'lucide-react';
import { ExecutionMode, ModelCategory, ProxySettings, VertexModelInfo } from '../types';
import { VERTEX_MODEL_CATALOG, resolveModelName } from '../services/translator';

interface ModelExplorerTabProps {
  settings: ProxySettings;
  executionMode: ExecutionMode;
  selectedModel: string;
  onSelectModelForRouting: (modelId: string) => void;
  customModels: VertexModelInfo[];
  onAddCustomModel: (model: VertexModelInfo) => void;
}

export const ModelExplorerTab: React.FC<ModelExplorerTabProps> = ({
  settings,
  executionMode,
  selectedModel,
  onSelectModelForRouting,
  customModels,
  onAddCustomModel,
}) => {
  const [category, setCategory] = useState<ModelCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customIdInput, setCustomIdInput] = useState<string>('');
  const [customPublisherInput, setCustomPublisherInput] = useState<string>('Custom Endpoint');
  const [isScanningLive, setIsScanningLive] = useState<boolean>(false);
  const [liveDiscoveredIds, setLiveDiscoveredIds] = useState<string[]>([]);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const allModels: VertexModelInfo[] = [...customModels, ...VERTEX_MODEL_CATALOG];

  const filteredModels = allModels.filter(m => {
    const matchesCategory = category === 'all' || m.category === category;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      m.id.toLowerCase().includes(q) ||
      m.displayName.toLowerCase().includes(q) ||
      m.publisher.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const handleAddCustomModel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customIdInput.trim();
    if (!trimmed) return;

    const newModel: VertexModelInfo = {
      id: trimmed,
      vertexResourceName: resolveModelName(trimmed),
      displayName: trimmed.split('/').pop() || trimmed,
      publisher: customPublisherInput || 'Custom',
      category: 'custom',
      type: 'chat',
      contextWindow: 'Project Endpoint',
      supportsTools: true,
      supportsVision: false,
      description: `Custom Vertex AI model or endpoint registered for project ${settings.projectId}.`,
      status: 'custom_endpoint',
    };

    onAddCustomModel(newModel);
    setCustomIdInput('');
    setScanMessage(`Added "${trimmed}" to your router catalog.`);
  };

  const scanProjectModels = async () => {
    setIsScanningLive(true);
    setScanMessage(null);

    if (executionMode === 'live_fastapi') {
      try {
        const baseUrl = settings.baseUrl.replace(/\/$/, '');
        const res = await fetch(`${baseUrl}/models`, {
          headers: { Authorization: `Bearer ${settings.apiKey}` },
        });
        if (res.ok) {
          const data = await res.json();
          const ids = (data.data || []).map((item: any) => item.id);
          setLiveDiscoveredIds(ids);
          setScanMessage(`Discovered ${ids.length} models from your local FastAPI server (/v1/models) in project "${settings.projectId}".`);
        } else {
          setScanMessage(`FastAPI returned HTTP ${res.status}. Showing built-in Vertex AI & Model Garden catalog.`);
        }
      } catch {
        setScanMessage(`Local FastAPI (:8000) not reachable. Showing Vertex AI & Partner Model Garden catalog for project "${settings.projectId}".`);
      }
    } else {
      await new Promise(r => setTimeout(r, 400));
      setLiveDiscoveredIds(allModels.map(m => m.id));
      setScanMessage(
        `Scanned Vertex AI Model Garden & Foundation catalog for project "${settings.projectId}" (${settings.region}): ${allModels.length} Google & Third-Party models available for routing.`
      );
    }

    setIsScanningLive(false);
  };

  const copyModelId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const getPublisherBadgeColor = (cat: ModelCategory) => {
    switch (cat) {
      case 'google':
        return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
      case 'anthropic':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'meta':
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
      case 'mistral':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'cohere':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      default:
        return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Live Discovery Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Compass className="w-5 h-5 text-blue-400" />
              <span>Vertex AI Project & Third-Party Model Garden Explorer</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Explore Google Gemini models, third-party partner models (Anthropic Claude, Meta Llama, Mistral, Cohere), and custom endpoints in project <code className="text-slate-200">{settings.projectId}</code>, and route requests directly to them.
            </p>
          </div>

          <button
            onClick={scanProjectModels}
            disabled={isScanningLive}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 shadow transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanningLive ? 'animate-spin' : ''}`} />
            <span>{isScanningLive ? 'Querying GET /v1/models...' : 'Discover Project Models (/v1/models)'}</span>
          </button>
        </div>

        {scanMessage && (
          <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-500/30 text-blue-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{scanMessage}</span>
          </div>
        )}

        {/* Filter Pills & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All Models (12+)' },
              { id: 'google', label: 'Google Gemini' },
              { id: 'anthropic', label: 'Anthropic Claude' },
              { id: 'meta', label: 'Meta Llama (MaaS)' },
              { id: 'mistral', label: 'Mistral AI' },
              { id: 'cohere', label: 'Cohere' },
              { id: 'custom', label: 'Custom Endpoints' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setCategory(tab.id as ModelCategory)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  category === tab.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Claude, Llama, Gemini, Mistral..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Add Custom Model / Endpoint Form */}
      <form
        onSubmit={handleAddCustomModel}
        className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
      >
        <div className="flex items-center gap-2 text-slate-300 font-medium">
          <Server className="w-4 h-4 text-purple-400 shrink-0" />
          <span>Register Custom Model Garden ID or Fine-Tuned Endpoint:</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 max-w-2xl">
          <input
            type="text"
            value={customIdInput}
            onChange={(e) => setCustomIdInput(e.target.value)}
            placeholder="e.g. deepseek/deepseek-r1 or projects/my-proj/locations/us-central1/endpoints/12345"
            className="flex-1 min-w-[240px] bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-purple-500"
          />
          <input
            type="text"
            value={customPublisherInput}
            onChange={(e) => setCustomPublisherInput(e.target.value)}
            placeholder="Publisher name"
            className="w-36 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add & Route</span>
          </button>
        </div>
      </form>

      {/* Model Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredModels.map((m) => {
          const isSelected = selectedModel === m.id;
          const isLiveConfirmed = liveDiscoveredIds.includes(m.id);

          return (
            <div
              key={m.id}
              className={`rounded-xl border p-4 flex flex-col justify-between transition ${
                isSelected
                  ? 'bg-blue-950/25 border-blue-500 shadow-lg shadow-blue-600/10'
                  : 'bg-slate-900 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div>
                {/* Publisher & Status Row */}
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border ${getPublisherBadgeColor(
                      m.category
                    )}`}
                  >
                    {m.publisher}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {isLiveConfirmed && (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                        Discovered
                      </span>
                    )}
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                      {m.contextWindow}
                    </span>
                  </div>
                </div>

                {/* Title & Model ID */}
                <h3 className="text-sm font-bold text-white">{m.displayName}</h3>

                <div className="mt-1.5 flex items-center justify-between gap-1 bg-slate-950 border border-slate-800/90 rounded-lg px-2.5 py-1">
                  <code className="text-[11px] text-emerald-400 font-mono truncate" title={m.id}>
                    model="{m.id}"
                  </code>
                  <button
                    onClick={() => copyModelId(m.id)}
                    className="text-slate-400 hover:text-white shrink-0"
                    title="Copy Model ID"
                  >
                    {copiedId === m.id ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <div className="mt-1 text-[10px] text-slate-500 font-mono truncate" title={m.vertexResourceName}>
                  Vertex Path: {m.vertexResourceName}
                </div>

                <p className="text-xs text-slate-300 mt-2.5 leading-relaxed">{m.description}</p>
              </div>

              {/* Capabilities & Route Button */}
              <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  {m.supportsTools && (
                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-850 border border-slate-800">
                      <Wrench className="w-3 h-3 text-blue-400" />
                      Tools
                    </span>
                  )}
                  {m.supportsVision && (
                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-850 border border-slate-800">
                      <Eye className="w-3 h-3 text-purple-400" />
                      Vision
                    </span>
                  )}
                  {m.type === 'embedding' && (
                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-850 border border-slate-800">
                      <Layers className="w-3 h-3 text-emerald-400" />
                      Vectors
                    </span>
                  )}
                </div>

                <button
                  onClick={() => onSelectModelForRouting(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    isSelected
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  <span>{isSelected ? 'Routing Active' : 'Route to Model'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
