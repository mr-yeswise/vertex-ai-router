import { OpenAIChatRequest, OpenAIMessage, OpenAIToolDefinition, VertexModelInfo } from '../types';
import { runtimeConfig } from '../resources/router-server/config';

export const VERTEX_MODEL_CATALOG: VertexModelInfo[] = [
  // Next-Gen / Experimental & runtimeConfig Models
  {
    id: runtimeConfig.model || 'google/gemini-4-argon',
    vertexResourceName: 'publishers/google/models/gemini-4-argon',
    displayName: 'Gemini 4 Argon (runtimeConfig Model)',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '1,048,576 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Configured primary model from your saved prompt runtimeConfig (google/gemini-4-argon) with Web & Maps grounding support.',
    status: 'enabled',
  },
  {
    id: 'gemini-3.8-flash',
    vertexResourceName: 'publishers/google/models/gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '1,048,576 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'High-speed next-generation Flash model for low-latency agent routing and tool execution on Vertex AI.',
    status: 'enabled',
  },
  {
    id: 'gemini-3.5-flash',
    vertexResourceName: 'publishers/google/models/gemini-3.5-flash',
    displayName: 'Gemini 3.5 Flash',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '1,048,576 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Fast multimodal Gemini Flash model on Vertex AI for general agent routing and tool use.',
    status: 'enabled',
  },

  // Standard Google First-Party Models
  {
    id: 'gemini-2.5-flash',
    vertexResourceName: 'publishers/google/models/gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '1,048,576 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Low-latency multimodal workhorse for high-frequency agent tool calling and reasoning.',
    status: 'enabled',
  },
  {
    id: 'gemini-2.5-pro',
    vertexResourceName: 'publishers/google/models/gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '2,097,152 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Deep coding, complex multi-step agent planning, and massive context synthesis.',
    status: 'enabled',
  },
  {
    id: 'gemini-2.0-flash',
    vertexResourceName: 'publishers/google/models/gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash',
    publisher: 'Google',
    category: 'google',
    type: 'chat',
    contextWindow: '1,048,576 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Fast, general-purpose multimodal model on Vertex AI.',
    status: 'enabled',
  },
  {
    id: 'gemini-embedding-001',
    vertexResourceName: 'publishers/google/models/gemini-embedding-001',
    displayName: 'Gemini Embedding 001',
    publisher: 'Google',
    category: 'google',
    type: 'embedding',
    contextWindow: '2,048 tokens (768 dims)',
    supportsTools: false,
    supportsVision: false,
    description: 'High-accuracy dense vector embeddings for RAG and semantic agent memory.',
    status: 'enabled',
  },

  // Anthropic Partner Models on Vertex AI
  {
    id: 'anthropic/claude-3-7-sonnet@20250219',
    vertexResourceName: 'publishers/anthropic/models/claude-3-7-sonnet@20250219',
    displayName: 'Claude 3.7 Sonnet (Vertex AI)',
    publisher: 'Anthropic',
    category: 'anthropic',
    type: 'chat',
    contextWindow: '200,000 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Anthropic hybrid reasoning & agentic coding model hosted on Google Cloud Vertex AI.',
    status: 'maaS_partner',
  },
  {
    id: 'anthropic/claude-3-5-sonnet-v2@20241022',
    vertexResourceName: 'publishers/anthropic/models/claude-3-5-sonnet-v2@20241022',
    displayName: 'Claude 3.5 Sonnet v2 (Vertex AI)',
    publisher: 'Anthropic',
    category: 'anthropic',
    type: 'chat',
    contextWindow: '200,000 tokens',
    supportsTools: true,
    supportsVision: true,
    description: 'Industry-leading tool-use and software engineering partner model on Vertex AI.',
    status: 'maaS_partner',
  },
  {
    id: 'anthropic/claude-3-5-haiku@20241022',
    vertexResourceName: 'publishers/anthropic/models/claude-3-5-haiku@20241022',
    displayName: 'Claude 3.5 Haiku (Vertex AI)',
    publisher: 'Anthropic',
    category: 'anthropic',
    type: 'chat',
    contextWindow: '200,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Ultra-fast, cost-efficient Anthropic model served via Vertex AI Model Garden.',
    status: 'maaS_partner',
  },

  // Meta Llama Partner Models on Vertex AI (MaaS)
  {
    id: 'meta/llama-3.3-70b-instruct-maas',
    vertexResourceName: 'publishers/meta/models/llama-3.3-70b-instruct-maas',
    displayName: 'Llama 3.3 70B Instruct (Vertex MaaS)',
    publisher: 'Meta',
    category: 'meta',
    type: 'chat',
    contextWindow: '128,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Meta open-weights 70B instruction-tuned model served serverless on Vertex AI.',
    status: 'maaS_partner',
  },
  {
    id: 'meta/llama-3.1-405b-instruct-maas',
    vertexResourceName: 'publishers/meta/models/llama-3.1-405b-instruct-maas',
    displayName: 'Llama 3.1 405B Instruct (Vertex MaaS)',
    publisher: 'Meta',
    category: 'meta',
    type: 'chat',
    contextWindow: '128,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Flagship 405B parameter Meta model for complex reasoning & agent synthesis.',
    status: 'maaS_partner',
  },

  // Mistral AI Partner Models on Vertex AI
  {
    id: 'mistralai/mistral-large-2411',
    vertexResourceName: 'publishers/mistralai/models/mistral-large-2411',
    displayName: 'Mistral Large 24.11 (Vertex AI)',
    publisher: 'Mistral AI',
    category: 'mistral',
    type: 'chat',
    contextWindow: '128,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Mistral flagship multilingual and function-calling model hosted in Vertex AI.',
    status: 'maaS_partner',
  },
  {
    id: 'mistralai/codestral-2501',
    vertexResourceName: 'publishers/mistralai/models/codestral-2501',
    displayName: 'Codestral 25.01 (Vertex AI)',
    publisher: 'Mistral AI',
    category: 'mistral',
    type: 'chat',
    contextWindow: '256,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Specialized low-latency code generation model across 80+ programming languages.',
    status: 'maaS_partner',
  },

  // Cohere Partner Models on Vertex AI
  {
    id: 'cohere/command-r-plus-08-2024',
    vertexResourceName: 'publishers/cohere/models/command-r-plus-08-2024',
    displayName: 'Cohere Command R+ (Vertex AI)',
    publisher: 'Cohere',
    category: 'cohere',
    type: 'chat',
    contextWindow: '128,000 tokens',
    supportsTools: true,
    supportsVision: false,
    description: 'Optimized for enterprise RAG, citations, and multi-step tool use.',
    status: 'maaS_partner',
  },
];

/**
 * Resolves any Google (including gemini-4-argon, gemini-3.8-flash),
 * Third-Party Partner (anthropic/, meta/, mistralai/, cohere/),
 * or Custom Endpoint ID into the exact Vertex AI resource identifier.
 */
export function resolveModelName(requestedModel: string, isEmbedding = false): string {
  const clean = (requestedModel || '').trim();
  if (!clean) {
    return isEmbedding ? 'gemini-embedding-001' : (runtimeConfig.model || 'gemini-2.5-flash');
  }
  // Keep full Vertex publisher or custom endpoint paths intact
  if (clean.startsWith('publishers/') || clean.startsWith('projects/')) {
    return clean;
  }
  // Map shorthand third-party partner prefixes to Vertex AI publisher paths
  const thirdPartyPublishers = ['anthropic', 'meta', 'mistralai', 'cohere', 'ai21', 'deepseek'];
  for (const pub of thirdPartyPublishers) {
    if (clean.startsWith(`${pub}/`)) {
      const modelSlug = clean.slice(pub.length + 1);
      return `publishers/${pub}/models/${modelSlug}`;
    }
  }
  if (clean.startsWith('models/')) {
    return clean.replace(/^models\//, '');
  }
  if (clean.startsWith('google/')) {
    return clean.replace(/^google\//, '');
  }
  return clean;
}

export function sanitizeJsonSchema(schema: any): any {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return schema;
  }
  const unsupportedKeys = new Set([
    'additionalProperties',
    '$schema',
    'strict',
    'default',
    'examples',
    'title',
  ]);

  const cleaned: Record<string, any> = {};

  for (const [key, value] of Object.entries(schema)) {
    if (unsupportedKeys.has(key)) continue;

    if (key === 'type' && Array.isArray(value)) {
      const nonNull = value.filter(t => t !== 'null');
      if (value.includes('null')) {
        cleaned.nullable = true;
      }
      cleaned.type = (nonNull[0] || 'string').toUpperCase();
      continue;
    }

    if (key === 'type' && typeof value === 'string') {
      cleaned.type = value.toUpperCase();
      continue;
    }

    if (key === 'properties' && typeof value === 'object' && value !== null) {
      cleaned.properties = {};
      for (const [propName, propVal] of Object.entries(value)) {
        cleaned.properties[propName] = sanitizeJsonSchema(propVal);
      }
    } else if (key === 'items') {
      cleaned.items = sanitizeJsonSchema(value);
    } else if (['anyOf', 'oneOf', 'allOf'].includes(key) && Array.isArray(value)) {
      cleaned[key] = value.map(sanitizeJsonSchema);
    } else {
      cleaned[key] = value;
    }
  }

  return cleaned;
}

export function extractTextFromContent(content: any): string {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map(part => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          if (part.type === 'text' && part.text) return part.text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return String(content);
}

export function convertOpenAIMessagesToGenAI(messages: OpenAIMessage[]): {
  systemInstruction?: string;
  contents: any[];
} {
  const systemInstructions: string[] = [];
  const contents: any[] = [];
  const toolIdToNameMap: Record<string, string> = {};

  for (const msg of messages || []) {
    if (msg.role === 'system' || msg.role === 'developer') {
      const text = extractTextFromContent(msg.content);
      if (text) systemInstructions.push(text);
      continue;
    }

    if (msg.role === 'user') {
      const text = extractTextFromContent(msg.content);
      contents.push({
        role: 'user',
        parts: [{ text: text || '' }],
      });
      continue;
    }

    if (msg.role === 'assistant') {
      const parts: any[] = [];
      const text = extractTextFromContent(msg.content);
      if (text) {
        parts.push({ text });
      }

      if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          toolIdToNameMap[tc.id] = tc.function.name;
          let parsedArgs = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments || '{}');
          } catch {
            parsedArgs = { raw: tc.function.arguments };
          }
          parts.push({
            functionCall: {
              name: tc.function.name,
              args: parsedArgs,
            },
          });
        }
      }

      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
      continue;
    }

    if (msg.role === 'tool' || msg.role === 'function') {
      const fnName = msg.name || (msg.tool_call_id ? toolIdToNameMap[msg.tool_call_id] : undefined) || 'unknown_tool';
      const rawText = extractTextFromContent(msg.content);
      let parsedResponse: any = {};
      try {
        parsedResponse = JSON.parse(rawText || '{}');
        if (typeof parsedResponse !== 'object' || parsedResponse === null) {
          parsedResponse = { result: parsedResponse };
        }
      } catch {
        parsedResponse = { result: rawText };
      }

      const fnPart = {
        functionResponse: {
          name: fnName,
          response: parsedResponse,
        },
      };

      if (
        contents.length > 0 &&
        contents[contents.length - 1].role === 'user' &&
        contents[contents.length - 1].parts.some((p: any) => p.functionResponse)
      ) {
        contents[contents.length - 1].parts.push(fnPart);
      } else {
        contents.push({
          role: 'user',
          parts: [fnPart],
        });
      }
    }
  }

  return {
    systemInstruction: systemInstructions.length > 0 ? systemInstructions.join('\n\n') : undefined,
    contents,
  };
}

export function convertOpenAIToolsToGenAI(
  tools?: OpenAIToolDefinition[],
  toolChoice?: any
): { tools?: any[]; toolConfig?: any } {
  if (!tools || tools.length === 0) {
    return {};
  }

  const declarations = tools
    .filter(t => t.type === 'function' && t.function)
    .map(t => ({
      name: t.function.name,
      description: t.function.description || '',
      parameters: sanitizeJsonSchema(t.function.parameters || { type: 'object', properties: {} }),
    }));

  if (declarations.length === 0) return {};

  const genaiTools = [{ functionDeclarations: declarations }];
  let toolConfig: any = undefined;

  if (toolChoice) {
    if (typeof toolChoice === 'string') {
      const choice = toolChoice.toLowerCase();
      if (choice === 'none') {
        toolConfig = { functionCallingConfig: { mode: 'NONE' } };
      } else if (choice === 'auto') {
        toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
      } else if (choice === 'required') {
        toolConfig = { functionCallingConfig: { mode: 'ANY' } };
      }
    } else if (typeof toolChoice === 'object' && toolChoice.function?.name) {
      toolConfig = {
        functionCallingConfig: {
          mode: 'ANY',
          allowedFunctionNames: [toolChoice.function.name],
        },
      };
    }
  }

  return { tools: genaiTools, toolConfig };
}

export function translateFullRequest(
  req: OpenAIChatRequest,
  projectId = 'your-gcp-project',
  region = 'global'
) {
  const targetModel = resolveModelName(req.model);
  const { systemInstruction, contents } = convertOpenAIMessagesToGenAI(req.messages);
  const { tools, toolConfig } = convertOpenAIToolsToGenAI(req.tools, req.tool_choice);

  const config: Record<string, any> = {};
  if (systemInstruction) config.systemInstruction = systemInstruction;
  if (req.temperature !== undefined) config.temperature = req.temperature;
  if (req.top_p !== undefined) config.topP = req.top_p;
  if (req.max_tokens || req.max_completion_tokens) {
    config.maxOutputTokens = req.max_completion_tokens || req.max_tokens;
  }
  if (tools) config.tools = tools;
  if (toolConfig) config.toolConfig = toolConfig;

  if (req.response_format?.type === 'json_object') {
    config.responseMimeType = 'application/json';
  }

  return {
    vertexai_client_init: {
      vertexai: true,
      project: projectId,
      location: region,
    },
    routed_vertex_model: targetModel,
    contents,
    config,
  };
}
