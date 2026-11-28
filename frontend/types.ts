export interface FunctionParameterSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, any>;
  required?: string[];
  enum?: string[];
  items?: any;
  [key: string]: any;
}

export interface OpenAIToolDefinition {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: FunctionParameterSchema;
    strict?: boolean;
  };
}

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAIMessage {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool' | 'function';
  content?: string | null | any[];
  name?: string;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

export interface OpenAIChatRequest {
  model: string;
  messages: OpenAIMessage[];
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  stream?: boolean;
  tools?: OpenAIToolDefinition[];
  tool_choice?: 'auto' | 'none' | 'required' | Record<string, any>;
  response_format?: { type: string };
  [key: string]: any;
}

export interface ProxySettings {
  baseUrl: string;
  apiKey: string;
  projectId: string;
  region: string;
  defaultChatModel: string;
  defaultEmbeddingModel: string;
}

export type ExecutionMode = 'cloud_gemini' | 'live_fastapi';
export type EndpointPreset = 'agent_tools' | 'streaming' | 'embeddings' | 'models' | 'json_mode';

export interface TraceStep {
  id: number;
  name: string;
  status: 'idle' | 'running' | 'success' | 'error';
  detail?: string;
  durationMs?: number;
}

export type ModelCategory = 'all' | 'google' | 'anthropic' | 'meta' | 'mistral' | 'cohere' | 'custom';

export interface VertexModelInfo {
  id: string;
  vertexResourceName: string;
  displayName: string;
  publisher: string;
  category: ModelCategory;
  type: 'chat' | 'embedding';
  contextWindow: string;
  supportsTools: boolean;
  supportsVision: boolean;
  description: string;
  status: 'enabled' | 'maaS_partner' | 'custom_endpoint';
}
