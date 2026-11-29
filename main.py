"""
OpenAI-Compatible API Router for Google Cloud Vertex AI (Gemini-only)
Built with FastAPI and the unified google-genai SDK (vertexai=True).

Features:
1. Live Model Discovery (GET /v1/models): Queries your GCP project dynamically via
   genai_client.models.list() for Gemini models and merges them with a curated Gemini
   catalog (google/gemini-4-argon, gemini-3.8-flash, gemini-3.5-flash, gemini-2.5-flash, ...).
2. Gemini-only Routing: Resolves Gemini model IDs to Vertex AI and rejects partner
   Model Garden models and custom endpoints with HTTP 400 model_not_allowed.
"""

import asyncio
import json
import logging
import os
import random
import re
import secrets
import time
import uuid
from collections import OrderedDict
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator, Dict, List, Literal, Optional, Union

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Security, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, ConfigDict

# Config: the Linux app's settings file first (also what systemd's EnvironmentFile reads),
# then a local .env for the Windows/dev layout. Neither overrides variables already set.
_CONFIG_FILE = os.environ.get("VERTEX_ROUTER_CONFIG") or os.path.join(
    os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"),
    "vertex-ai-router", "router.env")
if os.path.isfile(_CONFIG_FILE):
    load_dotenv(_CONFIG_FILE)
load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("vertex-model-router")


# The placeholder shipped in .env.example; the router refuses to start with it.
PUBLIC_PLACEHOLDER_KEY = "CHANGE_ME_to_a_random_key_min_24_chars"


class RouterConfig:
    PROXY_API_KEY: str = os.getenv("PROXY_API_KEY", "")
    GCP_PROJECT_ID: str = os.getenv("GCP_PROJECT_ID", "")
    GCP_REGION: str = os.getenv("GCP_REGION", "global")
    DEFAULT_CHAT_MODEL: str = os.getenv("DEFAULT_CHAT_MODEL", "google/gemini-4-argon")
    DEFAULT_EMBEDDING_MODEL: str = os.getenv("DEFAULT_EMBEDDING_MODEL", "gemini-embedding-001")

    # Upstream retries. Preview models run on Vertex's dynamic shared quota, where a 429 means
    # the shared pool is busy, not that the project quota is used up; a short backoff usually
    # clears it. Total tries per request (1 = no retry) and the backoff window in seconds.
    RETRY_ATTEMPTS: int = max(1, int(os.getenv("VERTEX_RETRY_ATTEMPTS", "4")))
    RETRY_BASE_DELAY: float = float(os.getenv("VERTEX_RETRY_BASE_DELAY", "1.0"))
    RETRY_MAX_DELAY: float = float(os.getenv("VERTEX_RETRY_MAX_DELAY", "8.0"))
    # Retry-After sent to the client when the router gives up on a 429.
    RETRY_AFTER_SECONDS: int = int(os.getenv("VERTEX_RETRY_AFTER", "5"))

    # Curated catalog of Google Gemini models, combined with live project discovery in GET /v1/models.
    PARTNER_AND_FOUNDATION_MODELS: List[Dict[str, str]] = [
        {"id": "google/gemini-4-argon", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-3.8-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-3.5-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.5-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.5-pro", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-2.0-flash", "owned_by": "google-vertex-ai", "publisher": "Google"},
        {"id": "gemini-embedding-001", "owned_by": "google-vertex-ai", "publisher": "Google"},
    ]

    _cors_env = os.getenv("ROUTER_CORS_ORIGINS")
    _cors_value = _cors_env if _cors_env is not None else (
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"
    )
    if _cors_env is not None and not _cors_env.strip():
        logger.info("ROUTER_CORS_ORIGINS is empty; CORS is disabled.")
    CORS_ORIGINS: List[str] = []
    for _origin in _cors_value.split(","):
        _origin = _origin.strip()
        if not _origin:
            continue
        if _origin == "*":
            logger.warning("Ignoring '*' in ROUTER_CORS_ORIGINS; wildcard origins are not allowed.")
            continue
        CORS_ORIGINS.append(_origin)


config = RouterConfig()
genai_client: Optional[genai.Client] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global genai_client
    logger.info(
        f"Starting Vertex AI Multi-Model Router | "
        f"Project: {config.GCP_PROJECT_ID} | Region: {config.GCP_REGION}"
    )
    if not config.GCP_PROJECT_ID:
        raise RuntimeError("GCP_PROJECT_ID must be set (no Express / API-key mode).")
    # Refuse the public placeholder and anything short: the key guards your Google billing.
    if config.PROXY_API_KEY in ("", PUBLIC_PLACEHOLDER_KEY) or len(config.PROXY_API_KEY) < 24:
        raise RuntimeError("PROXY_API_KEY must be set to a random key of at least 24 characters "
                           "(the settings app's Generate button makes one).")
    if not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
        os.environ.pop("GOOGLE_APPLICATION_CREDENTIALS", None)  # empty = use gcloud ADC
    # ADC only: drop any API key the SDK could pick up and switch to Express mode.
    for k in ("GOOGLE_API_KEY", "GEMINI_API_KEY"):
        os.environ.pop(k, None)
    genai_client = genai.Client(
        vertexai=True,
        project=config.GCP_PROJECT_ID,
        location=config.GCP_REGION,
    )
    yield
    logger.info("Shutting down Vertex AI Multi-Model Router...")


app = FastAPI(
    title="Vertex AI Gemini OpenAI Router",
    version="1.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

security_scheme = HTTPBearer(auto_error=False)


# =====================================================================
# Upstream (Vertex AI) errors: retry what is transient, pass the real status through
# =====================================================================
# 429 = shared capacity busy; 500/502/503/504 = transient Vertex-side failures.
RETRYABLE_UPSTREAM_CODES = {429, 500, 502, 503, 504}

_OPENAI_ERROR_TYPES = {
    400: "invalid_request_error",
    404: "not_found_error",
    429: "rate_limit_error",
}


def upstream_status(exc: genai_errors.APIError) -> int:
    """HTTP status to return for a Vertex error.

    Upstream 401/403 mean the router's Google credentials failed, not the caller's key, so
    they become 502: an OpenAI client would otherwise read them as 'your API key is wrong'.
    """
    code = exc.code if isinstance(exc.code, int) else 0
    if code in (401, 403):
        return 502
    return code if 400 <= code <= 599 else 502


def openai_error_body(exc: genai_errors.APIError) -> Dict[str, Any]:
    code = upstream_status(exc)
    detail = " ".join(str(x) for x in (exc.status, exc.message) if x) or str(exc)
    return {
        "error": {
            "message": f"Vertex AI upstream error {exc.code}: {detail}",
            "type": _OPENAI_ERROR_TYPES.get(code, "upstream_error"),
            "code": exc.status or code,
        }
    }


async def call_vertex(make_call, what: str):
    """Await make_call(), retrying transient upstream errors with jittered exponential backoff.

    make_call must start a fresh request on every call.
    """
    for attempt in range(1, config.RETRY_ATTEMPTS + 1):
        try:
            return await make_call()
        except genai_errors.APIError as exc:
            if exc.code not in RETRYABLE_UPSTREAM_CODES or attempt == config.RETRY_ATTEMPTS:
                raise
            ceiling = min(config.RETRY_MAX_DELAY, config.RETRY_BASE_DELAY * 2 ** (attempt - 1))
            delay = random.uniform(ceiling / 2, ceiling)
            logger.warning(
                f"{what}: upstream {exc.code} {exc.status or ''} "
                f"(try {attempt}/{config.RETRY_ATTEMPTS}), retrying in {delay:.1f}s"
            )
            await asyncio.sleep(delay)


@app.exception_handler(genai_errors.APIError)
async def vertex_error_handler(request: Request, exc: genai_errors.APIError):
    code = upstream_status(exc)
    logger.error(f"{request.url.path}: upstream {exc.code} {exc.status or ''} -> {code}")
    headers = {"Retry-After": str(config.RETRY_AFTER_SECONDS)} if code == 429 else None
    return JSONResponse(status_code=code, content=openai_error_body(exc), headers=headers)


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
    tool_choice: Any = None
    response_format: Optional[Dict[str, Any]] = None


class CompletionTokensDetails(BaseModel):
    reasoning_tokens: int = 0


class CompletionUsage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    completion_tokens_details: Optional[CompletionTokensDetails] = None


def usage_from_metadata(meta: Any) -> CompletionUsage:
    """Map Vertex usage_metadata to OpenAI usage. Thinking tokens are billed as
    output, so they count toward completion_tokens (as OpenAI reasoning_tokens)."""
    if meta is None:
        return CompletionUsage()
    prompt = getattr(meta, "prompt_token_count", None) or 0
    output = getattr(meta, "candidates_token_count", None) or 0
    thoughts = getattr(meta, "thoughts_token_count", None) or 0
    tool_prompt = getattr(meta, "tool_use_prompt_token_count", None) or 0
    prompt += tool_prompt
    completion = output + thoughts
    total = getattr(meta, "total_token_count", None) or (prompt + completion)
    return CompletionUsage(
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=total,
        completion_tokens_details=CompletionTokensDetails(reasoning_tokens=thoughts),
    )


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
    usage: Optional[CompletionUsage] = None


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
_GEMINI_SLUG_RE = re.compile(r"^gemini-[a-z0-9._-]+$", re.IGNORECASE)


def _is_gemini(slug: str) -> bool:
    return bool(_GEMINI_SLUG_RE.fullmatch(slug)) and ".." not in slug


def resolve_vertex_publisher_model(requested_model: str, is_embedding: bool = False) -> str:
    """
    Gemini-only: accepts 'gemini-*', 'google/gemini-*', 'models/gemini-*' and
    'publishers/google/models/gemini-*'. Everything else (partner models, custom
    endpoints) is rejected with HTTP 400.
    """
    clean = (requested_model or "").strip()
    if not clean:
        clean = config.DEFAULT_EMBEDDING_MODEL if is_embedding else config.DEFAULT_CHAT_MODEL

    slug = clean
    if slug.startswith("publishers/google/models/"):
        slug = slug[len("publishers/google/models/"):]
    elif "/" in slug:
        prefix, rest = slug.split("/", 1)
        slug = rest if prefix.lower() in ("google", "models") else ""

    if not _is_gemini(slug):
        raise HTTPException(
            status_code=400,
            detail={
                "error": {
                    "message": f"Model '{requested_model}' rejected: this router only serves google/gemini-* models.",
                    "type": "invalid_request_error",
                    "code": "model_not_allowed",
                }
            },
        )
    return slug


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
                if "publishers/" in raw_name and "publishers/google/" not in raw_name:
                    continue
                if not _is_gemini(short_id):
                    continue
                if short_id not in discovered:
                    discovered[short_id] = ModelCard(
                        id=short_id,
                        owned_by="google-vertex-ai",
                        publisher="Google",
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
        elif k in ("anyOf", "any_of") and isinstance(v, list):
            cleaned["anyOf"] = [sanitize_json_schema(s) for s in v]
        elif k in _SCHEMA_KEYS:
            cleaned[k] = v
        # anything else (exclusiveMinimum, $ref, const, ...) is dropped: Vertex Schema forbids extras
    return cleaned


SKIP_THOUGHT_SIGNATURE = b"skip_thought_signature_validator"
_THOUGHT_SIGS: "OrderedDict[str, bytes]" = OrderedDict()


def remember_thought_signature(call_id: str, part: Any) -> None:
    sig = getattr(part, "thought_signature", None)
    if not sig:
        return
    _THOUGHT_SIGS[call_id] = sig
    _THOUGHT_SIGS.move_to_end(call_id)
    while len(_THOUGHT_SIGS) > 5000:
        _THOUGHT_SIGS.popitem(last=False)


_SCHEMA_KEYS = {
    name
    for fname, f in types.Schema.model_fields.items()
    for name in (fname, f.alias)
    if name
}


def extract_text(content: Any) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(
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
                for i, tc in enumerate(msg.tool_calls):
                    tool_id_to_name[tc.id] = tc.function.name
                    try:
                        args = json.loads(tc.function.arguments) if tc.function.arguments else {}
                    except json.JSONDecodeError:
                        args = {"raw_arguments": tc.function.arguments}
                    # Gemini 3+/4 rejects a replayed function call without its thought_signature.
                    # Use the cached one; else (router restart, foreign history) Google's documented skip value
                    # on the first call of the turn.
                    sig = _THOUGHT_SIGS.get(tc.id) or (SKIP_THOUGHT_SIGNATURE if i == 0 else None)
                    parts.append(types.Part(
                        function_call=types.FunctionCall(name=tc.function.name, args=args),
                        thought_signature=sig,
                    ))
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

    return ("\n\n".join(system_instructions) if system_instructions else None), contents


# =====================================================================
# FastAPI Router Endpoints
# =====================================================================
def _invalid_tool_choice(message: str) -> HTTPException:
    return HTTPException(
        status_code=400,
        detail={"error": {"message": message, "type": "invalid_request_error",
                          "param": "tool_choice", "code": "invalid_tool_choice"}},
    )


def build_tool_config(tool_choice: Any, tool_names: Optional[List[str]] = None) -> Optional[types.ToolConfig]:
    if tool_choice is None:
        return None
    if isinstance(tool_choice, str):
        choice = tool_choice.lower()
        if choice == "none":
            mode = types.FunctionCallingConfigMode.NONE
        elif choice == "auto":
            mode = types.FunctionCallingConfigMode.AUTO
        elif choice == "required":
            mode = types.FunctionCallingConfigMode.ANY
        else:
            raise _invalid_tool_choice("Invalid tool_choice; expected none, auto, required, or a named function.")
        return types.ToolConfig(function_calling_config=types.FunctionCallingConfig(mode=mode))
    if isinstance(tool_choice, dict):
        function = tool_choice.get("function")
        fn_name = function.get("name") if tool_choice.get("type") == "function" and isinstance(function, dict) else None
        if not isinstance(fn_name, str) or not fn_name.strip():
            raise _invalid_tool_choice("tool_choice.function.name must be a non-empty string.")
        if fn_name not in (tool_names or []):
            raise _invalid_tool_choice(f"Function '{fn_name}' in tool_choice is not present in tools.")
        return types.ToolConfig(
            function_calling_config=types.FunctionCallingConfig(
                mode=types.FunctionCallingConfigMode.ANY,
                allowed_function_names=[fn_name],
            )
        )
    raise _invalid_tool_choice("Invalid tool_choice; expected none, auto, required, or a named function.")


def map_finish_reason(
    candidate: Any, has_tool_calls: bool
) -> Literal["stop", "length", "tool_calls", "content_filter"]:
    if has_tool_calls:
        return "tool_calls"
    reason = getattr(candidate, "finish_reason", "")
    raw = getattr(reason, "name", None) or str(reason or "")
    raw = raw.rsplit(".", 1)[-1].upper()
    if raw == "MAX_TOKENS":
        return "length"
    if any(tag in raw for tag in (
        "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII",
        "IMAGE_SAFETY", "MODEL_ARMOR", "CONTENT_FILTER", "JAILBREAK", "IMAGE_PROHIBITED_CONTENT",
    )):
        return "content_filter"
    return "stop"


@app.get("/health")
async def health():
    return {"status": "healthy", "project": config.GCP_PROJECT_ID, "region": config.GCP_REGION}


@app.get("/v1/models", dependencies=[Depends(verify_api_key)])
async def list_models(publisher: Optional[str] = Query(None, description="Filter by publisher (google)")):
    models = await asyncio.to_thread(discover_project_models)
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

    tool_names = [t.function.name for t in req.tools or []]
    tool_config = build_tool_config(req.tool_choice, tool_names)  # validates; 400 on malformed input
    if not req.tools and req.tool_choice != "none":
        tool_config = None  # Vertex gets no ToolConfig without tools, as before

    gen_config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=req.temperature,
        top_p=req.top_p,
        max_output_tokens=req.max_completion_tokens or req.max_tokens,
        tools=genai_tools,
        tool_config=tool_config,
        response_mime_type="application/json" if req.response_format and req.response_format.get("type") == "json_object" else None,
    )

    comp_id = f"chatcmpl-{uuid.uuid4().hex}"
    created_ts = int(time.time())

    if req.stream:
        # The SDK sends the request on the first iteration. Pull the first chunk here, before
        # the 200 goes out, so upstream errors (429 above all) are retried and then returned
        # with their real status instead of breaking an already-started stream.
        async def open_stream():
            it = await genai_client.aio.models.generate_content_stream(
                model=target_model, contents=contents, config=gen_config
            )
            try:
                first = await it.__anext__()
            except StopAsyncIteration:
                return it, []
            return it, [first]

        stream_iter, first_chunks = await call_vertex(open_stream, f"stream {req.model}")

        async def all_chunks():
            for c in first_chunks:
                yield c
            async for c in stream_iter:
                yield c

        async def event_generator() -> AsyncGenerator[str, None]:
            init = ChatCompletionChunk(
                id=comp_id,
                created=created_ts,
                model=req.model,
                choices=[ChatCompletionChunkChoice(index=0, delta=DeltaMessage(role="assistant"))],
            )
            yield f"data: {init.model_dump_json(exclude_none=True)}\n\n"

            tool_idx = 0
            last_meta = None
            last_candidate = None
            chunks = all_chunks()
            while True:
                try:
                    chunk = await chunks.__anext__()
                except StopAsyncIteration:
                    break
                except genai_errors.APIError as exc:
                    # Headers are already sent: report the failure in-band, as OpenAI does.
                    logger.error(f"stream {req.model}: upstream {exc.code} {exc.status or ''} mid-stream")
                    yield f"data: {json.dumps(openai_error_body(exc))}\n\n"
                    yield "data: [DONE]\n\n"
                    return
                if getattr(chunk, "usage_metadata", None) is not None:
                    last_meta = chunk.usage_metadata
                candidates = getattr(chunk, "candidates", None) or []
                if not candidates:
                    continue
                last_candidate = candidates[0]
                parts = getattr(candidates[0].content, "parts", None) or []
                for p in parts:
                    if getattr(p, "text", None):
                        c = ChatCompletionChunk(
                            id=comp_id,
                            created=created_ts,
                            model=req.model,
                            choices=[ChatCompletionChunkChoice(index=0, delta=DeltaMessage(content=p.text))],
                        )
                        yield f"data: {c.model_dump_json(exclude_none=True)}\n\n"
                    if getattr(p, "function_call", None):
                        fc = p.function_call
                        call_id = getattr(fc, "id", None) or f"call_{uuid.uuid4().hex[:12]}"
                        remember_thought_signature(call_id, p)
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
                                                id=call_id,
                                                function=FunctionCallPayload(name=fc.name, arguments=json.dumps(fc.args or {})),
                                            )
                                        ]
                                    ),
                                )
                            ],
                        )
                        tool_idx += 1
                        yield f"data: {tc.model_dump_json(exclude_none=True)}\n\n"

            final_c = ChatCompletionChunk(
                id=comp_id,
                created=created_ts,
                model=req.model,
                choices=[ChatCompletionChunkChoice(
                    index=0,
                    delta=DeltaMessage(),
                    finish_reason=map_finish_reason(last_candidate, bool(tool_idx)),
                )],
            )
            yield f"data: {final_c.model_dump_json(exclude_none=True)}\n\n"
            # OpenAI semantics: usage chunk (empty choices) only when stream_options.include_usage is set.
            stream_opts = getattr(req, "stream_options", None) or {}
            if isinstance(stream_opts, dict) and stream_opts.get("include_usage"):
                usage_c = ChatCompletionChunk(
                    id=comp_id,
                    created=created_ts,
                    model=req.model,
                    choices=[],
                    usage=usage_from_metadata(last_meta),
                )
                yield f"data: {usage_c.model_dump_json(exclude_none=True)}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    res = await call_vertex(
        lambda: genai_client.aio.models.generate_content(
            model=target_model, contents=contents, config=gen_config
        ),
        f"chat {req.model}",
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
                call_id = f"call_{uuid.uuid4().hex[:16]}"
                remember_thought_signature(call_id, p)
                tool_calls.append(
                    ToolCall(
                        id=call_id,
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
                finish_reason=map_finish_reason(candidates[0] if candidates else None, bool(tool_calls)),
            )
        ],
        usage=usage_from_metadata(getattr(res, "usage_metadata", None)),
    )


@app.post("/v1/embeddings", dependencies=[Depends(verify_api_key)])
async def embeddings(req: EmbeddingRequest):
    if genai_client is None:
        raise HTTPException(status_code=500, detail="Vertex AI client not initialized.")

    target_model = resolve_vertex_publisher_model(req.model, is_embedding=True)
    inputs = [req.input] if isinstance(req.input, str) else list(req.input)

    cfg = types.EmbedContentConfig(output_dimensionality=req.dimensions) if req.dimensions else None
    res = await call_vertex(
        lambda: genai_client.aio.models.embed_content(model=target_model, contents=inputs, config=cfg),
        f"embed {req.model}",
    )

    data = [
        EmbeddingData(index=idx, embedding=list(e.values or []))
        for idx, e in enumerate(res.embeddings or [])
    ]
    # Vertex reports per-input token counts in embedding statistics.
    emb_tokens = sum(
        int(getattr(getattr(e, "statistics", None), "token_count", 0) or 0)
        for e in (res.embeddings or [])
    )
    return EmbeddingResponse(
        data=data,
        model=req.model,
        usage=CompletionUsage(prompt_tokens=emb_tokens, total_tokens=emb_tokens),
    )


if __name__ == "__main__":
    import uvicorn
    # Loopback by default: the router holds Google credentials, so exposing it on the LAN
    # must be an explicit ROUTER_HOST choice.
    uvicorn.run("main:app", host=os.getenv("ROUTER_HOST", "127.0.0.1"),
                port=int(os.getenv("ROUTER_PORT", "8000")))
