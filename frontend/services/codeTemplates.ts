import { ProxySettings } from '../types';

export function generateMainPy(settings: ProxySettings): string {
  return `"""
Multi-Publisher OpenAI-Compatible API Router & Model Explorer for Google Cloud Vertex AI
Built with FastAPI and the unified google-genai SDK (vertexai=True).

Features:
1. Live Model Discovery (GET /v1/models): Queries your GCP project dynamically via
   genai_client.models.list() AND exposes Vertex AI Model Garden & Next-Gen models
   (google/gemini-4-argon, gemini-3.8-flash, gemini-3.8-pro, gemini-2.5-flash,
   Anthropic Claude, Meta Llama, Mistral AI, Cohere, and Custom Endpoints).
2. Direct Multi-Publisher Routing: Routes ANY model ID directly to Vertex AI without
   blocking experimental or preview model names.
"""

import json
import logging
import os
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator, Dict, List, Literal, Optional, Union

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Security, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google import genai
from google.genai import types
from pydantic import BaseModel, ConfigDict

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("vertex-model-router")


class RouterConfig:
    PROXY_API_KEY: str = os.getenv("PROXY_API_KEY", "${settings.apiKey}")
    GCP_PROJECT_ID: str = os.getenv("GCP_PROJECT_ID", "${settings.projectId}")
    GCP_REGION: str = os.getenv("GCP_REGION", "${settings.region}")
    DEFAULT_CHAT_MODEL: str = os.getenv("DEFAULT_CHAT_MODEL", "${settings.defaultChatModel}")
    DEFAULT_EMBEDDING_MODEL: str = os.getenv("DEFAULT_EMBEDDING_MODEL", "${settings.defaultEmbeddingModel}")

    # Curated catalog of Google (including Gemini 4 Argon & 3.8 Flash) + Third-Party Model Garden Models
    # Combined with live project discovery in GET /v1/models
    PARTNER_AND_FOUNDATION_MODELS: List[Dict[str, str]] = [
        {"id": "google/gemini-4-argon", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-3.8-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-3.8-pro", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.5-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.5-pro", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.0-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-embedding-001", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "anthropic/claude-3-7-sonnet@20250219", "owned_by": "anthropic-vertex-ai", "publisher": "Anthropic"},
        {"id": "anthropic/claude-3-5-sonnet-v2@20241022", "owned_by": "anthropic-vertex-ai", "publisher": "Anthropic"},
        {"id": "anthropic/claude-3-5-haiku@20241022", "owned_by": "anthropic-vertex-ai", "publisher": "Anthropic"},
        {"id": "meta/llama-3.3-70b-instruct-maas", "owned_by": "meta-vertex-ai", "publisher": "Meta"},
        {"id": "meta/llama-3.1-405b-instruct-maas", "owned_by": "meta-vertex-ai", "publisher": "Meta"},
        {"id": "mistralai/mistral-large-2411", "owned_by": "mistralai-vertex-ai", "publisher": "Mistral AI"},
        {"id": "mistralai/codestral-2501", "owned_by": "mistralai-vertex-ai", "publisher": "Mistral AI"},
        {"id": "cohere/command-r-plus-08-2024", "owned_by": "cohere-vertex-ai", "publisher": "Cohere"},
    ]


config = RouterConfig()
genai_client: Optional[genai.Client] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global genai_client
    logger.info(
        f"Starting Vertex AI Multi-Model Router | "
        f"Project: {config.GCP_PROJECT_ID} | Region: {config.GCP_REGION}"
    )
    genai_client = genai.Client(
        vertexai=True,
        project=config.GCP_PROJECT_ID,
        location=config.GCP_REGION,
    )
    yield
    logger.info("Shutting down Vertex AI Multi-Model Router...")


app = FastAPI(
    title="Vertex AI & Third-Party Model Garden OpenAI Router",
    version="1.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security_scheme = HTTPBearer(auto_error=False)


async def verify_api_key(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security_scheme),
) -> str:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": {
                    "message": "Missing Authorization header. Expected 'Bearer <API_KEY>'.",
                    "type": "invalid_request_error",
                    "code": "invalid_api_key",
                }
            },
        )
    if not secrets.compare_digest(credentials.credentials, config.PROXY_API_KEY):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": {
                    "message": "Incorrect API key provided.",
                    "type": "invalid_request_error",
                    "code": "invalid_api_key",
                }
            },
        )
    return credentials.credentials


# =====================================================================
# OpenAI-Compatible Schemas (Pydantic v2)
# =====================================================================
class FunctionDefinition(BaseModel):
    name: str
    description: Optional[str] = None
    parameters: Optional[Dict[str, Any]] = None


class ToolDefinition(BaseModel):
    type: Literal["function"] = "function"
    function: FunctionDefinition


class FunctionCallPayload(BaseModel):
    name: str
    arguments: str


class ToolCall(BaseModel):
    id: str
    type: Literal["function"] = "function"
    function: FunctionCallPayload


class ToolCallChunk(BaseModel):
    index: int
    id: Optional[str] = None
    type: Optional[Literal["function"]] = "function"
    function: Optional[FunctionCallPayload] = None


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="allow")
    role: Literal["system", "developer", "user", "assistant", "tool", "function"]
    content: Optional[Union[str, List[Dict[str, Any]]]] = None
    name: Optional[str] = None
    tool_calls: Optional[List[ToolCall]] = None
    tool_call_id: Optional[str] = None


class ChatCompletionRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    model: str
    messages: List[ChatMessage]
    temperature: Optional[float] = None
    top_p: Optional[float] = None
    max_tokens: Optional[int] = None
    max_completion_tokens: Optional[int] = None
    stream: Optional[bool] = False
    tools: Optional[List[ToolDefinition]] = None
    tool_choice: Optional[Union[Literal["none", "auto", "required"], Dict[str, Any]]] = None
    response_format: Optional[Dict[str, Any]] = None


class CompletionUsage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class ChatCompletionChoice(BaseModel):
    index: int = 0
    message: ChatMessage
    finish_reason: Optional[Literal["stop", "length", "tool_calls", "content_filter"]] = "stop"


class ChatCompletionResponse(BaseModel):
    id: str
    object: Literal["chat.completion"] = "chat.completion"
    created: int
    model: str
    choices: List[ChatCompletionChoice]
    usage: CompletionUsage


class DeltaMessage(BaseModel):
    role: Optional[Literal["assistant"]] = None
    content: Optional[str] = None
    tool_calls: Optional[List[ToolCallChunk]] = None


class ChatCompletionChunkChoice(BaseModel):
    index: int = 0
    delta: DeltaMessage
    finish_reason: Optional[Literal["stop", "length", "tool_calls", "content_filter"]] = None


class ChatCompletionChunk(BaseModel):
    id: str
    object: Literal["chat.completion.chunk"] = "chat.completion.chunk"
    created: int
    model: str
    choices: List[ChatCompletionChunkChoice]


class EmbeddingRequest(BaseModel):
    model_config = ConfigDict(extra="allow")
    input: Union[str, List[str]]
    model: str
    dimensions: Optional[int] = None


class EmbeddingData(BaseModel):
    object: Literal["embedding"] = "embedding"
    embedding: List[float]
    index: int


class EmbeddingResponse(BaseModel):
    object: Literal["list"] = "list"
    data: List[EmbeddingData]
    model: str
    usage: CompletionUsage


class ModelCard(BaseModel):
    id: str
    object: Literal["model"] = "model"
    created: int = 1710000000
    owned_by: str = "google-vertex-ai"
    publisher: Optional[str] = None
    vertex_resource_name: Optional[str] = None


# =====================================================================
# Multi-Publisher Model Routing & Discovery
# =====================================================================
THIRD_PARTY_PUBLISHERS = {"anthropic", "meta", "mistralai", "cohere", "ai21", "deepseek"}


def resolve_vertex_publisher_model(requested_model: str, is_embedding: bool = False) -> str:
    """
    Resolves Google ('google/gemini-4-argon', 'gemini-3.8-flash', 'gemini-2.5-flash'),
    Third-Party Partner ('anthropic/...', 'meta/...', 'mistralai/...', 'cohere/...'),
    and Custom Deployed Vertex Endpoint IDs ('projects/.../endpoints/...') into Vertex AI resource paths.
    """
    clean = (requested_model or "").strip()
    if not clean:
        return config.DEFAULT_EMBEDDING_MODEL if is_embedding else config.DEFAULT_CHAT_MODEL

    if clean.startswith("publishers/") or clean.startswith("projects/"):
        return clean

    if "/" in clean:
        prefix, model_slug = clean.split("/", 1)
        prefix_lower = prefix.lower()
        if prefix_lower in THIRD_PARTY_PUBLISHERS:
            return f"publishers/{prefix_lower}/models/{model_slug}"
        if prefix_lower in ("google", "models"):
            return model_slug

    return clean


def discover_project_models() -> List[ModelCard]:
    """
    Dynamically queries the GCP project using genai_client.models.list() to discover
    enabled foundation models & custom endpoints, and merges them with partner models.
    """
    discovered: Dict[str, ModelCard] = {}

    for item in config.PARTNER_AND_FOUNDATION_MODELS:
        m_id = item["id"]
        discovered[m_id] = ModelCard(
            id=m_id,
            owned_by=item["owned_by"],
            publisher=item["publisher"],
            vertex_resource_name=resolve_vertex_publisher_model(m_id),
        )

    if genai_client is not None:
        try:
            for m in genai_client.models.list():
                raw_name = getattr(m, "name", "") or ""
                if not raw_name:
                    continue
                short_id = raw_name.split("/models/")[-1] if "/models/" in raw_name else raw_name
                publisher = "Google"
                if "publishers/" in raw_name:
                    pub_part = raw_name.split("publishers/")[1].split("/")[0]
                    publisher = pub_part.capitalize()
                    if pub_part != "google":
                        short_id = f"{pub_part}/{short_id}"
                if short_id not in discovered:
                    discovered[short_id] = ModelCard(
                        id=short_id,
                        owned_by=f"{publisher.lower()}-vertex-ai",
                        publisher=publisher,
                        vertex_resource_name=raw_name,
                    )
        except Exception as exc:
            logger.warning(f"Live model list fallback (using static + partner catalog): {exc}")

    return list(discovered.values())


def sanitize_json_schema(schema: Any) -> Any:
    if not isinstance(schema, dict):
        return schema
    cleaned: Dict[str, Any] = {}
    unsupported = {"additionalProperties", "$schema", "strict", "default", "examples", "title"}
    for k, v in schema.items():
        if k in unsupported:
            continue
        if k == "type" and isinstance(v, list):
            non_null = [t for t in v if t != "null"]
            if "null" in v:
                cleaned["nullable"] = True
            cleaned["type"] = non_null[0].upper() if non_null else "STRING"
            continue
        if k == "type" and isinstance(v, str):
            cleaned["type"] = v.upper()
            continue
        if k == "properties" and isinstance(v, dict):
            cleaned["properties"] = {pk: sanitize_json_schema(pv) for pk, pv in v.items()}
        elif k == "items":
            cleaned["items"] = sanitize_json_schema(v)
        else:
            cleaned[k] = v
    return cleaned


def extract_text(content: Any) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\\n".join(
            str(item.get("text", "")) for item in content if isinstance(item, dict) and item.get("type") == "text"
        )
    return str(content)


def build_genai_contents(messages: List[ChatMessage]) -> tuple[Optional[str], List[types.Content]]:
    system_instructions: List[str] = []
    contents: List[types.Content] = []
    tool_id_to_name: Dict[str, str] = {}

    for msg in messages:
        if msg.role in ("system", "developer"):
            txt = extract_text(msg.content)
            if txt:
                system_instructions.append(txt)
            continue

        if msg.role == "user":
            user_text = extract_text(msg.content)
            contents.append(types.Content(role="user", parts=[types.Part.from_text(text=user_text)]))
            continue

        if msg.role == "assistant":
            parts: List[types.Part] = []
            txt = extract_text(msg.content)
            if txt:
                parts.append(types.Part.from_text(text=txt))
            if msg.tool_calls:
                for tc in msg.tool_calls:
                    tool_id_to_name[tc.id] = tc.function.name
                    try:
                        args = json.loads(tc.function.arguments) if tc.function.arguments else {}
                    except json.JSONDecodeError:
                        args = {"raw_arguments": tc.function.arguments}
                    parts.append(types.Part.from_function_call(name=tc.function.name, args=args))
            if parts:
                contents.append(types.Content(role="model", parts=parts))
            continue

        if msg.role in ("tool", "function"):
            fn_name = msg.name or (tool_id_to_name.get(msg.tool_call_id or "") if msg.tool_call_id else None) or "unknown_tool"
            raw = extract_text(msg.content)
            try:
                parsed = json.loads(raw) if raw else {}
                if not isinstance(parsed, dict):
                    parsed = {"result": parsed}
            except json.JSONDecodeError:
                parsed = {"result": raw}

            fn_part = types.Part.from_function_response(name=fn_name, response=parsed)
            if contents and contents[-1].role == "user" and any(p.function_response is not None for p in (contents[-1].parts or [])):
                contents[-1].parts.append(fn_part)
            else:
                contents.append(types.Content(role="user", parts=[fn_part]))

    return ("\\n\\n".join(system_instructions) if system_instructions else None), contents


# =====================================================================
# FastAPI Router Endpoints
# =====================================================================
@app.get("/health")
async def health():
    return {"status": "healthy", "project": config.GCP_PROJECT_ID, "region": config.GCP_REGION}


@app.get("/v1/models", dependencies=[Depends(verify_api_key)])
async def list_models(publisher: Optional[str] = Query(None, description="Filter by publisher (google, anthropic, meta, mistralai, cohere)")):
    models = discover_project_models()
    if publisher:
        models = [m for m in models if (m.publisher or "").lower() == publisher.lower()]
    return {"object": "list", "data": models}


@app.post("/v1/chat/completions", dependencies=[Depends(verify_api_key)])
async def chat_completions(req: ChatCompletionRequest):
    if genai_client is None:
        raise HTTPException(status_code=500, detail="Vertex AI client not initialized.")

    target_model = resolve_vertex_publisher_model(req.model)
    system_instruction, contents = build_genai_contents(req.messages)

    if not contents:
        raise HTTPException(status_code=400, detail="Must provide at least one message.")

    genai_tools = None
    if req.tools:
        decls = [
            types.FunctionDeclaration(
                name=t.function.name,
                description=t.function.description or "",
                parameters=sanitize_json_schema(t.function.parameters) if t.function.parameters else None,
            )
            for t in req.tools
        ]
        genai_tools = [types.Tool(function_declarations=decls)]

    gen_config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=req.temperature,
        top_p=req.top_p,
        max_output_tokens=req.max_completion_tokens or req.max_tokens,
        tools=genai_tools,
        response_mime_type="application/json" if req.response_format and req.response_format.get("type") == "json_object" else None,
    )

    comp_id = f"chatcmpl-{uuid.uuid4().hex}"
    created_ts = int(time.time())

    if req.stream:
        async def event_generator() -> AsyncGenerator[str, None]:
            init = ChatCompletionChunk(
                id=comp_id,
                created=created_ts,
                model=req.model,
                choices=[ChatCompletionChunkChoice(index=0, delta=DeltaMessage(role="assistant"))],
            )
            yield f"data: {init.model_dump_json(exclude_none=True)}\\n\\n"

            stream_iter = await genai_client.aio.models.generate_content_stream(
                model=target_model, contents=contents, config=gen_config
            )

            tool_idx = 0
            async for chunk in stream_iter:
                candidates = getattr(chunk, "candidates", None) or []
                if not candidates:
                    continue
                parts = getattr(candidates[0].content, "parts", None) or []
                for p in parts:
                    if getattr(p, "text", None):
                        c = ChatCompletionChunk(
                            id=comp_id,
                            created=created_ts,
                            model=req.model,
                            choices=[ChatCompletionChunkChoice(index=0, delta=DeltaMessage(content=p.text))],
                        )
                        yield f"data: {c.model_dump_json(exclude_none=True)}\\n\\n"
                    if getattr(p, "function_call", None):
                        fc = p.function_call
                        tc = ChatCompletionChunk(
                            id=comp_id,
                            created=created_ts,
                            model=req.model,
                            choices=[
                                ChatCompletionChunkChoice(
                                    index=0,
                                    delta=DeltaMessage(
                                        tool_calls=[
                                            ToolCallChunk(
                                                index=tool_idx,
                                                id=getattr(fc, "id", None) or f"call_{uuid.uuid4().hex[:12]}",
                                                function=FunctionCallPayload(name=fc.name, arguments=json.dumps(fc.args or {})),
                                            )
                                        ]
                                    ),
                                )
                            ],
                        )
                        tool_idx += 1
                        yield f"data: {tc.model_dump_json(exclude_none=True)}\\n\\n"

            final_c = ChatCompletionChunk(
                id=comp_id,
                created=created_ts,
                model=req.model,
                choices=[ChatCompletionChunkChoice(index=0, delta=DeltaMessage(), finish_reason="stop")],
            )
            yield f"data: {final_c.model_dump_json(exclude_none=True)}\\n\\n"
            yield "data: [DONE]\\n\\n"

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    res = await genai_client.aio.models.generate_content(
        model=target_model, contents=contents, config=gen_config
    )

    texts: List[str] = []
    tool_calls: List[ToolCall] = []

    candidates = getattr(res, "candidates", None) or []
    if candidates:
        parts = getattr(candidates[0].content, "parts", None) or []
        for p in parts:
            if getattr(p, "text", None):
                texts.append(p.text)
            if getattr(p, "function_call", None):
                fc = p.function_call
                tool_calls.append(
                    ToolCall(
                        id=f"call_{uuid.uuid4().hex[:16]}",
                        function=FunctionCallPayload(name=fc.name, arguments=json.dumps(fc.args or {})),
                    )
                )

    msg = ChatMessage(
        role="assistant",
        content="".join(texts) if texts else None,
        tool_calls=tool_calls or None,
    )

    return ChatCompletionResponse(
        id=comp_id,
        created=created_ts,
        model=req.model,
        choices=[
            ChatCompletionChoice(
                index=0,
                message=msg,
                finish_reason="tool_calls" if tool_calls else "stop",
            )
        ],
        usage=CompletionUsage(),
    )


@app.post("/v1/embeddings", dependencies=[Depends(verify_api_key)])
async def embeddings(req: EmbeddingRequest):
    if genai_client is None:
        raise HTTPException(status_code=500, detail="Vertex AI client not initialized.")

    target_model = resolve_vertex_publisher_model(req.model, is_embedding=True)
    inputs = [req.input] if isinstance(req.input, str) else list(req.input)

    cfg = types.EmbedContentConfig(output_dimensionality=req.dimensions) if req.dimensions else None
    res = await genai_client.aio.models.embed_content(model=target_model, contents=inputs, config=cfg)

    data = [
        EmbeddingData(index=idx, embedding=list(e.values or []))
        for idx, e in enumerate(res.embeddings or [])
    ]
    return EmbeddingResponse(data=data, model=req.model, usage=CompletionUsage())


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
`;
}

export function generateTestAgentPy(settings: ProxySettings): string {
  return `"""
Test script demonstrating how to discover available GCP Project & Third-Party Partner models
(/v1/models) and route requests to google/gemini-4-argon, gemini-3.8-flash, gemini-2.5-flash,
Anthropic Claude, Meta Llama, or Mistral.
"""

import os
from openai import OpenAI

client = OpenAI(
    api_key=os.getenv("PROXY_API_KEY", "${settings.apiKey}"),
    base_url=os.getenv("PROXY_BASE_URL", "${settings.baseUrl}"),
)

print("1. Discovering Project & Partner Models (GET /v1/models):")
models = client.models.list()
for m in models.data:
    print(f" -> {m.id} (owned_by: {m.owned_by})")

print("\\n2. Routing to 'google/gemini-4-argon' or 'gemini-3.8-flash':")
for target_model in ["google/gemini-4-argon", "gemini-3.8-flash", "gemini-2.5-flash"]:
    try:
        response = client.chat.completions.create(
            model=target_model,
            messages=[{"role": "user", "content": f"Hello from {target_model} via Vertex AI Router!"}],
        )
        print(f" -> [{target_model}] Response:", response.choices[0].message.content)
    except Exception as e:
        print(f" -> [{target_model}] Note:", e)
`;
}

export function generateEnv(settings: ProxySettings): string {
  return `# Inbound Router Authentication Key (Your agents pass this in Authorization: Bearer <KEY>)
PROXY_API_KEY="${settings.apiKey}"

# Google Cloud Vertex AI Project & Region
GCP_PROJECT_ID="${settings.projectId}"
GCP_REGION="${settings.region}"

# Default Vertex AI Models
DEFAULT_CHAT_MODEL="${settings.defaultChatModel}"
DEFAULT_EMBEDDING_MODEL="${settings.defaultEmbeddingModel}"
`;
}

export function generateRequirements(): string {
  return `fastapi>=0.115.0
uvicorn[standard]>=0.30.0
pydantic>=2.9.0
google-genai>=2.0.0
python-dotenv>=1.0.1
openai>=1.50.0
`;
}

export function generateReadme(settings: ProxySettings): string {
  const codeBlock = '```';
  return [
    '# Vertex AI Project & Third-Party Model Garden Router (FastAPI + Python)',
    '',
    'A production-ready **FastAPI Router** that discovers available models in your Google Cloud project (`GET /v1/models`) and routes OpenAI-compatible requests (`/v1/chat/completions`, `/v1/embeddings`) directly to:',
    '- **Next-Gen & Experimental Google Models**: `google/gemini-4-argon`, `gemini-3.8-flash`, `gemini-3.8-pro`',
    '- **GA Google Models**: `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash`, `gemini-embedding-001`',
    '- **Anthropic on Vertex AI**: `anthropic/claude-3-7-sonnet@20250219`, `anthropic/claude-3-5-sonnet-v2@20241022`',
    '- **Meta Llama on Vertex AI (MaaS)**: `meta/llama-3.3-70b-instruct-maas`, `meta/llama-3.1-405b-instruct-maas`',
    '- **Mistral AI & Cohere on Vertex AI**: `mistralai/mistral-large-2411`, `mistralai/codestral-2501`, `cohere/command-r-plus-08-2024`',
    '- **Custom Deployed Vertex Endpoints**: `projects/<PROJECT>/locations/<REGION>/endpoints/<ENDPOINT_ID>`',
    '',
    '---',
    '',
    '## Run on Your Computer in 3 Commands',
    '',
    '### Step 1: Download & Extract the Files',
    `${codeBlock}bash`,
    'python3 single_file_router.py',
    codeBlock,
    '',
    '### Step 2: Install Dependencies & Login to Google Cloud',
    `${codeBlock}bash`,
    'python3 -m venv .venv',
    'source .venv/bin/activate   # Windows: .venv\\Scripts\\activate',
    'pip install -r requirements.txt',
    '',
    '# Authenticate with your Google Cloud Vertex AI project',
    'gcloud auth application-default login',
    `gcloud config set project ${settings.projectId}`,
    codeBlock,
    '',
    '### Step 3: Start the Router Server',
    `${codeBlock}bash`,
    'uvicorn main:app --host 0.0.0.0 --port 8000 --reload',
    codeBlock,
    '',
    '---',
    '',
    '## Explore & Route to Any Model with the OpenAI SDK',
    '',
    `${codeBlock}python`,
    'from openai import OpenAI',
    '',
    'client = OpenAI(',
    `    api_key="${settings.apiKey}",`,
    '    base_url="http://127.0.0.1:8000/v1"',
    ')',
    '',
    '# 1. Explore all discovered project & partner models',
    'for model in client.models.list().data:',
    '    print(model.id, "->", model.owned_by)',
    '',
    '# 2. Route to google/gemini-4-argon, gemini-3.8-flash, or any Partner model!',
    'response = client.chat.completions.create(',
    '    model="google/gemini-4-argon",  # or "gemini-3.8-flash" or "anthropic/claude-3-7-sonnet@20250219"',
    '    messages=[{"role": "user", "content": "Hello from Vertex AI Router!"}]',
    ')',
    'print(response.choices[0].message.content)',
    codeBlock,
    '',
  ].join('\n');
}

export function generateSingleFileInstaller(settings: ProxySettings): string {
  const envContent = generateEnv(settings).replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  const reqContent = generateRequirements().replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  const mainContent = generateMainPy(settings).replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  const testContent = generateTestAgentPy(settings).replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  const readmeContent = generateReadme(settings).replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');

  return `#!/usr/bin/env python3
"""
Single-file bundle for the Vertex AI Gemini router (demo export from the Studio UI).
Run this file on your computer:
    python3 single_file_router.py
"""

from pathlib import Path

FILES = {
    ".env": """${envContent}""",
    "requirements.txt": """${reqContent}""",
    "main.py": """${mainContent}""",
    "test_agent.py": """${testContent}""",
    "README.md": """${readmeContent}""",
}

def main():
    print("====================================================")
    print(" Extracting Vertex AI Multi-Model Router Files")
    print("====================================================")
    for filename, content in FILES.items():
        Path(filename).write_text(content.strip() + "\\n", encoding="utf-8")
        print(f" [✓] Saved {filename}")

    print("\\nNext, run these commands in your terminal:")
    print("  1. python3 -m venv .venv && source .venv/bin/activate")
    print("  2. pip install -r requirements.txt")
    print("  3. gcloud auth application-default login")
    print("  4. uvicorn main:app --host 0.0.0.0 --port 8000 --reload")

if __name__ == "__main__":
    main()
`;
}
