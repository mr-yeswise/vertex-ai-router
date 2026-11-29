import React, { useState, useEffect } from 'react';
import { 
  Play, 
  Wrench, 
  Zap, 
  Layers, 
  ListOrdered, 
  Trash2, 
  Copy, 
  Check, 
  Clock,
  Compass
} from 'lucide-react';
import { 
  EndpointPreset, 
  ExecutionMode, 
  OpenAIChatRequest, 
  ProxySettings, 
  TraceStep,
  VertexModelInfo
} from '../types';
import { translateFullRequest, VERTEX_MODEL_CATALOG, resolveModelName } from '../services/translator';
import { executeInBrowserVertexAI, MOCK_TOOLS_REGISTRY } from '../services/geminiService';

interface PlaygroundTabProps {
  settings: ProxySettings;
  executionMode: ExecutionMode;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  customModels: VertexModelInfo[];
  onOpenExplorer: () => void;
}

export const PlaygroundTab: React.FC<PlaygroundTabProps> = ({
  settings,
  executionMode,
  selectedModel,
  setSelectedModel,
  customModels,
  onOpenExplorer,
}) => {
  const [preset, setPreset] = useState<EndpointPreset>('agent_tools');
  const [authTestMode, setAuthTestMode] = useState<'valid' | 'invalid'>('valid');
  const [userPrompt, setUserPrompt] = useState<string>(
    'What is the current weather in Munich in celsius? Also calculate compound interest on $10,000 at 6% (0.06) for 10 years.'
  );

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [streamedText, setStreamedText] = useState<string>('');
  const [consoleLogs, setConsoleLogs] = useState<Array<{ type: string; title: string; content?: any; time: string }>>([]);
  const [copied, setCopied] = useState<boolean>(false);

  const allModels = [...customModels, ...VERTEX_MODEL_CATALOG];

  useEffect(() => {
    if (selectedModel === 'gemini-embedding-001') {
      setPreset('embeddings');
    }
  }, [selectedModel]);

  const [steps, setSteps] = useState<TraceStep[]>([
    { id: 1, name: '1. Verify Bearer PROXY_API_KEY', status: 'idle' },
    { id: 2, name: '2. Resolve Publisher & Model Resource Path', status: 'idle' },
    { id: 3, name: '3. Route & Execute on Google Cloud Vertex AI', status: 'idle' },
    { id: 4, name: '4. Return OpenAI-Compatible Response', status: 'idle' },
  ]);

  const getCurrentOpenAIPayload = (): OpenAIChatRequest | any => {
    if (preset === 'agent_tools') {
      return {
        model: selectedModel,
        messages: [
          { role: 'system', content: 'You are an Agent Platform assistant with access to tools.' },
          { role: 'user', content: userPrompt },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_current_weather',
              description: 'Get real-time weather information for a specified city.',
              parameters: {
                type: 'object',
                properties: {
                  location: { type: 'string', description: 'City and country, e.g. Munich, Germany' },
                  unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                },
                required: ['location'],
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'calculate_compound_interest',
              description: 'Calculates the future value of an investment using compound interest.',
              parameters: {
                type: 'object',
                properties: {
                  principal: { type: 'number', description: 'Initial investment sum' },
                  rate: { type: 'number', description: 'Annual interest rate as decimal (e.g. 0.06 for 6%)' },
                  years: { type: 'integer', description: 'Number of years invested' },
                },
                required: ['principal', 'rate', 'years'],
              },
            },
          },
        ],
        tool_choice: 'auto',
        temperature: 0.1,
      };
    }

    if (preset === 'streaming') {
      return {
        model: selectedModel,
        messages: [
          { role: 'system', content: 'You are a Google Cloud Vertex AI assistant.' },
          { role: 'user', content: userPrompt },
        ],
        stream: true,
        temperature: 0.3,
      };
    }

    if (preset === 'embeddings') {
      return {
        model: 'gemini-embedding-001',
        input: [userPrompt],
        dimensions: 256,
      };
    }

    return {
      method: 'GET',
      endpoint: '/v1/models',
    };
  };

  const currentPayload = getCurrentOpenAIPayload();
  const currentVertexPayload = preset === 'models'
    ? {
        route: 'GET /v1/models',
        discovers: 'genai_client.models.list() + Model Garden Partner Models',
        models: allModels.map(m => ({ id: m.id, publisher: m.publisher, vertex_path: m.vertexResourceName })),
      }
    : translateFullRequest(currentPayload, settings.projectId, settings.region);

  const handlePresetChange = (newPreset: EndpointPreset) => {
    setPreset(newPreset);
    if (newPreset === 'agent_tools') {
      if (selectedModel === 'gemini-embedding-001') setSelectedModel('google/gemini-4-argon');
      setUserPrompt('What is the current weather in Munich in celsius? Also calculate compound interest on $10,000 at 6% (0.06) for 10 years.');
    } else if (newPreset === 'streaming') {
      if (selectedModel === 'gemini-embedding-001') setSelectedModel('gemini-3.8-flash');
      setUserPrompt('Explain in 3 short bullet points how this FastAPI router discovers and routes to Google and third-party Vertex AI models.');
    } else if (newPreset === 'embeddings') {
      setSelectedModel('gemini-embedding-001');
      setUserPrompt('Google Cloud Vertex AI provides enterprise vector embeddings for agents.');
    }
  };

  const updateStep = (id: number, status: TraceStep['status'], detail?: string, durationMs?: number) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, status, detail, durationMs } : s));
  };

  const logMessage = (type: string, title: string, content?: any) => {
    const time = new Date().toLocaleTimeString();
    setConsoleLogs(prev => [...prev, { type, title, content, time }]);
  };

  const clearSandbox = () => {
    setConsoleLogs([]);
    setStreamedText('');
    setSteps(prev => prev.map(s => ({ ...s, status: 'idle', detail: undefined, durationMs: undefined })));
  };

  const executeRequest = async () => {
    setIsRunning(true);
    setStreamedText('');
    setConsoleLogs([]);

    const startTime = performance.now();
    const token = authTestMode === 'valid' ? settings.apiKey : 'sk-invalid-key';
    const resolvedVertexPath = resolveModelName(selectedModel);

    updateStep(1, 'running');
    logMessage('info', `Routing model="${selectedModel}" -> Vertex resource="${resolvedVertexPath}"`);
    await new Promise(r => setTimeout(r, 180));

    if (authTestMode === 'invalid') {
      updateStep(1, 'error', '401 Unauthorized', 190);
      logMessage('error', 'HTTP 401 Unauthorized: Invalid Bearer Token', {
        error: {
          message: 'Incorrect API key provided.',
          type: 'invalid_request_error',
          code: 'invalid_api_key',
        },
      });
      setIsRunning(false);
      return;
    }

    updateStep(1, 'success', '200 OK', 180);

    if (executionMode === 'live_fastapi') {
      await executeLiveFastAPI(token, startTime);
      setIsRunning(false);
      return;
    }

    updateStep(2, 'running');
    await new Promise(r => setTimeout(r, 150));
    updateStep(2, 'success', resolvedVertexPath, 150);

    updateStep(3, 'running');

    try {
      if (preset === 'models') {
        await new Promise(r => setTimeout(r, 120));
        updateStep(3, 'success', `${allModels.length} Models Found`, 120);
        updateStep(4, 'running');
        const modelsResult = {
          object: 'list',
          data: allModels.map(m => ({
            id: m.id,
            object: 'model',
            created: 1710000000,
            owned_by: `${m.publisher.toLowerCase().replace(/\s+/g, '-')}-vertex-ai`,
            publisher: m.publisher,
            vertex_resource_name: m.vertexResourceName,
          })),
        };
        logMessage('success', 'GET /v1/models Output (Google + Third-Party Model Garden)', modelsResult);
        updateStep(4, 'success', '200 OK', 30);
        setIsRunning(false);
        return;
      }

      if (preset === 'embeddings') {
        await new Promise(r => setTimeout(r, 240));
        updateStep(3, 'success', 'gemini-embedding-001', 240);
        updateStep(4, 'running');
        const dummyVec = Array.from({ length: 6 }, () => +(Math.random() * 0.1 - 0.05).toFixed(5));
        const embResult = {
          object: 'list',
          data: [
            {
              object: 'embedding',
              index: 0,
              embedding: [...dummyVec, '... (250 more float dimensions)'],
            },
          ],
          model: 'gemini-embedding-001',
          usage: { prompt_tokens: 14, total_tokens: 14 },
        };
        logMessage('success', 'POST /v1/embeddings Response', embResult);
        updateStep(4, 'success', '200 OK', 30);
        setIsRunning(false);
        return;
      }

      if (preset === 'streaming') {
        logMessage('info', `Streaming from Vertex AI resource "${resolvedVertexPath}"...`);
        await executeInBrowserVertexAI(currentPayload, (chunk) => {
          setStreamedText(prev => prev + chunk);
        });
        logMessage('stream', 'data: [DONE]');
        updateStep(3, 'success', 'Stream Complete', 400);
        updateStep(4, 'success', 'SSE Flushed', 30);
        setIsRunning(false);
        return;
      }

      if (preset === 'agent_tools') {
        logMessage('info', `[Turn 1] Calling "${resolvedVertexPath}" on Vertex AI with agent tools...`);
        const turn1 = await executeInBrowserVertexAI(currentPayload);

        if (turn1.toolCalls && turn1.toolCalls.length > 0) {
          updateStep(3, 'success', 'Tool Call Requested', 350);
          updateStep(4, 'running');

          logMessage('tool_call', `Model "${selectedModel}" requested ${turn1.toolCalls.length} tool call(s)`, turn1.toolCalls);

          await new Promise(r => setTimeout(r, 300));
          logMessage('info', '[Turn 2] Executing agent tools & sending results back to Vertex AI...');

          const toolMessages: any[] = [];
          for (const tc of turn1.toolCalls) {
            const fn = MOCK_TOOLS_REGISTRY[tc.function.name];
            let toolArgs = {};
            try {
              toolArgs = JSON.parse(tc.function.arguments);
            } catch {
              toolArgs = {};
            }
            const output = fn ? fn(toolArgs) : { status: 'ok' };
            logMessage('tool_result', `Output from ${tc.function.name}`, output);

            toolMessages.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: tc.function.name,
              content: JSON.stringify(output),
            });
          }

          const followUpRequest: OpenAIChatRequest = {
            ...currentPayload,
            messages: [
              ...currentPayload.messages,
              {
                role: 'assistant',
                content: null,
                tool_calls: turn1.toolCalls,
              },
              ...toolMessages,
            ],
          };

          const turn2 = await executeInBrowserVertexAI(followUpRequest);

          logMessage('success', '[Final Agent Response]', {
            routed_model: selectedModel,
            vertex_resource: resolvedVertexPath,
            role: 'assistant',
            content: turn2.text,
          });

          updateStep(4, 'success', 'Complete', 200);
        } else {
          updateStep(3, 'success', 'Response Ready', 300);
          logMessage('success', 'Response', {
            routed_model: selectedModel,
            vertex_resource: resolvedVertexPath,
            role: 'assistant',
            content: turn1.text,
          });
          updateStep(4, 'success', 'Complete', 30);
        }
      }
    } catch (err: any) {
      updateStep(3, 'error', err.message || 'Error');
      logMessage('error', 'Execution Error', err.message || err);
    } finally {
      setIsRunning(false);
    }
  };

  const executeLiveFastAPI = async (token: string, _startTime: number) => {
    updateStep(2, 'running');
    const baseUrl = settings.baseUrl.replace(/\/$/, '');
    let endpoint = `${baseUrl}/chat/completions`;
    let method = 'POST';
    let body: any = JSON.stringify(currentPayload);

    if (preset === 'models') {
      endpoint = `${baseUrl}/models`;
      method = 'GET';
      body = undefined;
    } else if (preset === 'embeddings') {
      endpoint = `${baseUrl}/embeddings`;
    }

    try {
      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body,
      });

      updateStep(2, 'success', 'Connected to :8000', 70);
      updateStep(3, 'running');

      if (!res.ok) {
        const errorText = await res.text();
        updateStep(3, 'error', `HTTP ${res.status}`);
        logMessage('error', `Local FastAPI Error (${res.status})`, errorText);
        return;
      }

      updateStep(3, 'success', 'Vertex 200 OK', 250);
      updateStep(4, 'running');

      if (preset === 'streaming') {
        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const textChunk = decoder.decode(value);
            setStreamedText(prev => prev + textChunk);
          }
        }
      } else {
        const json = await res.json();
        logMessage('success', 'Local FastAPI Server Response', json);
      }
      updateStep(4, 'success', 'Done', 35);
    } catch {
      updateStep(2, 'error', 'Server Not Running');
      logMessage(
        'error',
        `Could not connect to ${baseUrl} on your computer`,
        'Either start uvicorn on your computer (uvicorn main:app --port 8000) OR switch the top toggle back to "Cloud Preview Test".'
      );
    }
  };

  const copyPayload = (data: any) => {
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Column: Request Builder */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <Zap className="w-4 h-4 text-blue-400" />
              <span>Multi-Publisher Router Sandbox</span>
            </h2>
            <button
              onClick={onOpenExplorer}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center gap-1 transition"
            >
              <Compass className="w-3 h-3" />
              <span>Explore All Models</span>
            </button>
          </div>

          {/* Preset Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-2">
              1. Choose Router Endpoint to Test
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handlePresetChange('agent_tools')}
                className={`p-2.5 rounded-lg text-left border transition ${
                  preset === 'agent_tools'
                    ? 'border-blue-500 bg-blue-500/10 text-blue-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Agent Tool Calling</span>
                  <Wrench className="w-3.5 h-3.5 text-blue-400" />
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">POST /v1/chat/completions</div>
              </button>

              <button
                onClick={() => handlePresetChange('streaming')}
                className={`p-2.5 rounded-lg text-left border transition ${
                  preset === 'streaming'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Streaming Chat</span>
                  <Zap className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">SSE stream: true</div>
              </button>

              <button
                onClick={() => handlePresetChange('embeddings')}
                className={`p-2.5 rounded-lg text-left border transition ${
                  preset === 'embeddings'
                    ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Embeddings</span>
                  <Layers className="w-3.5 h-3.5 text-purple-400" />
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">POST /v1/embeddings</div>
              </button>

              <button
                onClick={() => handlePresetChange('models')}
                className={`p-2.5 rounded-lg text-left border transition ${
                  preset === 'models'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Discover Models</span>
                  <ListOrdered className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">GET /v1/models</div>
              </button>
            </div>
          </div>

          {/* Direct Model Input + Quick Select Pills */}
          {preset !== 'models' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    2. Target Model ID (Type Any or Select)
                  </label>
                  <input
                    type="text"
                    list="vertex-models-datalist"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    placeholder="e.g. google/gemini-4-argon or gemini-3.8-flash"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-emerald-400 font-mono focus:outline-none focus:border-blue-500"
                  />
                  <datalist id="vertex-models-datalist">
                    {allModels.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.publisher})
                      </option>
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    API Key Security Check
                  </label>
                  <select
                    value={authTestMode}
                    onChange={(e: any) => setAuthTestMode(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  >
                    <option value="valid">Valid Key (200 OK)</option>
                    <option value="invalid">Wrong Key (Test 401)</option>
                  </select>
                </div>
              </div>

              {/* Quick Model Switcher Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-slate-500">Quick Pick:</span>
                {[
                  'google/gemini-4-argon',
                  'gemini-3.8-flash',
                  'gemini-2.5-flash',
                  'anthropic/claude-3-7-sonnet@20250219',
                  'meta/llama-3.3-70b-instruct-maas',
                ].map(quickId => (
                  <button
                    key={quickId}
                    type="button"
                    onClick={() => setSelectedModel(quickId)}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border transition ${
                      selectedModel === quickId
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {quickId}
                  </button>
                ))}
              </div>
            </div>
          )}

          {preset !== 'models' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                3. Agent Prompt
              </label>
              <textarea
                rows={3}
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 font-sans"
              />
            </div>
          )}

          <button
            onClick={executeRequest}
            disabled={isRunning}
            className={`w-full py-2.5 px-4 rounded-lg font-semibold text-xs flex items-center justify-center gap-2 transition shadow-md ${
              isRunning
                ? 'bg-slate-850 text-slate-500 cursor-not-allowed border border-slate-800'
                : 'bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 hover:from-blue-500 hover:to-indigo-500 text-white shadow-blue-600/20'
            }`}
          >
            {isRunning ? (
              <>
                <Clock className="w-4 h-4 animate-spin text-blue-400" />
                <span>Routing Request to {selectedModel}...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>Route Request to {preset === 'models' ? 'GET /v1/models' : selectedModel}</span>
              </>
            )}
          </button>
        </div>

        {/* Pipeline Trace */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Router Step-by-Step Status
          </h3>
          <div className="space-y-2 text-xs">
            {steps.map((step) => {
              let badgeClass = 'bg-slate-800 text-slate-400';
              if (step.status === 'running') badgeClass = 'bg-blue-500/20 text-blue-400 animate-pulse';
              if (step.status === 'success') badgeClass = 'bg-emerald-500/20 text-emerald-300';
              if (step.status === 'error') badgeClass = 'bg-rose-500/20 text-rose-300';

              return (
                <div
                  key={step.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-950 border border-slate-800/80 gap-2"
                >
                  <span className="truncate text-slate-300 text-[11px]">{step.name}</span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded truncate max-w-[180px] ${badgeClass}`}>
                    {step.detail || step.status.toUpperCase()}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Column: Output & Payloads */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col flex-1">
          <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-slate-300">
              Router Execution Output ({selectedModel})
            </span>
            <button
              onClick={clearSandbox}
              className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>

          <div className="p-4 space-y-2.5 overflow-y-auto max-h-[320px] font-mono text-xs bg-slate-950/70 flex-1">
            {consoleLogs.length === 0 && !streamedText && (
              <div className="text-slate-500 text-center py-10">
                Click <span className="text-blue-400">"Route Request"</span> to test routing to <code className="text-slate-300">{selectedModel}</code>.
              </div>
            )}

            {streamedText && (
              <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-500/30 text-slate-100">
                <span className="text-blue-400 font-bold block mb-1">Streaming Output ({selectedModel}):</span>
                <span className="whitespace-pre-wrap">{streamedText}</span>
              </div>
            )}

            {consoleLogs.map((log, idx) => {
              let border = 'border-slate-800 bg-slate-900/60';
              let textTitle = 'text-slate-300';
              if (log.type === 'error') {
                border = 'border-rose-500/40 bg-rose-950/30';
                textTitle = 'text-rose-400';
              } else if (log.type === 'tool_call') {
                border = 'border-amber-500/40 bg-amber-950/20';
                textTitle = 'text-amber-400';
              } else if (log.type === 'tool_result') {
                border = 'border-purple-500/40 bg-purple-950/20';
                textTitle = 'text-purple-400';
              } else if (log.type === 'success') {
                border = 'border-emerald-500/40 bg-emerald-950/20';
                textTitle = 'text-emerald-400';
              } else if (log.type === 'stream') {
                return (
                  <div key={idx} className="text-[11px] text-emerald-400 font-mono">
                    {log.title}
                  </div>
                );
              }

              return (
                <div key={idx} className={`p-2.5 rounded-lg border ${border} text-xs`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className={`font-semibold ${textTitle}`}>{log.title}</span>
                    <span className="text-[10px] text-slate-500">{log.time}</span>
                  </div>
                  {log.content && (
                    <pre className="text-[11px] text-slate-300 overflow-x-auto whitespace-pre-wrap">
                      {typeof log.content === 'object'
                        ? JSON.stringify(log.content, null, 2)
                        : String(log.content)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Request vs Vertex AI Call */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="px-3 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold text-blue-400">
                Incoming OpenAI SDK Request
              </span>
              <button
                onClick={() => copyPayload(currentPayload)}
                className="text-[10px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>Copy</span>
              </button>
            </div>
            <pre className="p-3 text-[11px] text-slate-300 font-mono overflow-auto max-h-48 bg-slate-950/40">
              {JSON.stringify(currentPayload, null, 2)}
            </pre>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="px-3 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold text-emerald-400">
                Resolved Vertex AI Publisher Call
              </span>
              <button
                onClick={() => copyPayload(currentVertexPayload)}
                className="text-[10px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>Copy</span>
              </button>
            </div>
            <pre className="p-3 text-[11px] text-emerald-300 font-mono overflow-auto max-h-48 bg-slate-950/40">
              {JSON.stringify(currentVertexPayload, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
