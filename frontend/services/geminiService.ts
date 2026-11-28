import { GoogleGenAI } from '@google/genai';
import { runtimeConfig } from '../resources/router-server/config';
import { convertOpenAIMessagesToGenAI, convertOpenAIToolsToGenAI, resolveModelName } from './translator';
import { OpenAIChatRequest } from '../types';

export const ai = new GoogleGenAI({
  apiKey: process.env.API_KEY,
  vertexai: true,
});

async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 500
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err: any) {
      attempt++;
      const status = err?.status || err?.code || 0;
      const isRetryable =
        status === 429 ||
        status >= 500 ||
        /rate limit|quota|overloaded|unavailable|timeout/i.test(String(err?.message || ''));

      if (!isRetryable || attempt > maxRetries) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 150;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

export const MOCK_TOOLS_REGISTRY: Record<string, (args: any) => any> = {
  get_current_weather: (args: { location: string; unit?: string }) => {
    const loc = (args.location || 'Unknown').toLowerCase();
    const isMunich = loc.includes('munich');
    const isTokyo = loc.includes('tokyo');
    const temp = isMunich ? 14 : isTokyo ? 22 : 19;
    const cond = isMunich ? 'Partly Cloudy' : isTokyo ? 'Clear Sky' : 'Sunny';
    return {
      location: args.location,
      temperature: temp,
      unit: args.unit || 'celsius',
      condition: cond,
      wind_speed: '12 km/h',
      humidity: '64%',
    };
  },
  calculate_compound_interest: (args: { principal: number; rate: number; years: number }) => {
    const p = Number(args.principal) || 1000;
    const r = Number(args.rate) || 0.05;
    const y = Number(args.years) || 5;
    const finalAmount = +(p * Math.pow(1 + r, y)).toFixed(2);
    const totalInterest = +(finalAmount - p).toFixed(2);
    return {
      principal: p,
      annual_rate: r,
      years: y,
      final_amount: finalAmount,
      total_interest_earned: totalInterest,
    };
  },
};

export async function askCopilotArchitect(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  userMessage: string
): Promise<string> {
  const params: any = (runtimeConfig as any).parameters || {};
  const response = await withExponentialBackoff(() =>
    ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        ...history.map(m => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.text }],
        })),
        { role: 'user', parts: [{ text: userMessage }] },
      ],
      config: {
        systemInstruction:
          'You are an expert cloud architect specializing in OpenAI API proxies, FastAPI, and Google Cloud Vertex AI (google-genai SDK). Provide concise, easy-to-follow answers.',
        tools: params.tools,
        toolConfig: params.toolConfig,
      },
    })
  );

  return response.text || 'No response generated.';
}

export async function executeInBrowserVertexAI(
  req: OpenAIChatRequest,
  onStreamChunk?: (chunkText: string) => void
) {
  const { systemInstruction, contents } = convertOpenAIMessagesToGenAI(req.messages);
  const { tools, toolConfig } = convertOpenAIToolsToGenAI(req.tools, req.tool_choice);

  // Resolve requested model (e.g., 'google/gemini-4-argon', 'gemini-3.8-flash', 'gemini-2.5-flash')
  const requestedModel = resolveModelName(req.model || runtimeConfig.model || 'gemini-2.5-flash');
  const params: any = (runtimeConfig as any).parameters || {};

  const config: any = {};
  if (systemInstruction) config.systemInstruction = systemInstruction;
  if (req.temperature !== undefined) config.temperature = req.temperature;
  if (req.top_p !== undefined) config.topP = req.top_p;
  if (req.max_tokens || req.max_completion_tokens) {
    config.maxOutputTokens = req.max_completion_tokens || req.max_tokens;
  }

  if (tools && tools.length > 0) {
    config.tools = tools;
    if (toolConfig) config.toolConfig = toolConfig;
  } else if (req.response_format?.type !== 'json_object' && params.tools) {
    config.tools = params.tools;
    if (params.toolConfig) config.toolConfig = params.toolConfig;
  }

  if (req.response_format?.type === 'json_object') {
    config.responseMimeType = 'application/json';
  }

  if (req.stream && onStreamChunk) {
    let stream;
    let actualBackendModel = requestedModel;
    try {
      stream = await withExponentialBackoff(() =>
        ai.models.generateContentStream({
          model: requestedModel,
          contents,
          config,
        })
      );
    } catch {
      // If the Cloud Preview sandbox key does not have access to an experimental/partner model,
      // gracefully execute with gemini-2.5-flash in the preview while preserving the routed model metadata.
      actualBackendModel = 'gemini-2.5-flash (Cloud Preview Fallback)';
      stream = await withExponentialBackoff(() =>
        ai.models.generateContentStream({
          model: 'gemini-2.5-flash',
          contents,
          config,
        })
      );
    }

    let fullText = '';
    for await (const chunk of stream) {
      const text = chunk.text || '';
      if (text) {
        fullText += text;
        onStreamChunk(text);
      }
    }

    return {
      text: fullText,
      toolCalls: [],
      finishReason: 'stop',
      modelUsed: actualBackendModel,
    };
  }

  let response;
  let actualBackendModel = requestedModel;
  try {
    response = await withExponentialBackoff(() =>
      ai.models.generateContent({
        model: requestedModel,
        contents,
        config,
      })
    );
  } catch {
    actualBackendModel = 'gemini-2.5-flash (Cloud Preview Fallback)';
    response = await withExponentialBackoff(() =>
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents,
        config,
      })
    );
  }

  const text = response.text || '';
  const candidate = response.candidates?.[0];
  const parts = candidate?.content?.parts || [];

  const toolCalls: any[] = [];
  parts.forEach((p: any, idx: number) => {
    if (p.functionCall) {
      toolCalls.push({
        id: `call_${Math.random().toString(36).slice(2, 10)}_${idx}`,
        type: 'function',
        function: {
          name: p.functionCall.name,
          arguments: JSON.stringify(p.functionCall.args || {}),
        },
      });
    }
  });

  return {
    text,
    toolCalls,
    finishReason: toolCalls.length > 0 ? 'tool_calls' : (candidate?.finishReason || 'stop').toLowerCase(),
    modelUsed: actualBackendModel,
    usage: response.usageMetadata,
  };
}
