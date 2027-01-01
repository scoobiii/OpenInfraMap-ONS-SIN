#!/usr/bin/env python3
"""
OpenInfraMap ONS SIN — Python 3.11+ MCP Harness Bridge (Pydantic v2)

Conecta um servidor local OpenAI-compatible (llama-server, Ollama ou vLLM
rodando Qwen2.5-Coder-0.5B-Instruct ou superior) ao endpoint JSON-RPC 2.0
`POST /api/mcp` do backend OpenInfraMap ONS SIN.

Regra Zero: nunca simula inferência. Se o endpoint Qwen ou o backend MCP
estiverem indisponíveis, falha explicitamente com código de saída != 0.

Uso:
  export MCP_ENDPOINT_URL="http://localhost:3000/api/mcp"
  export QWEN_API_URL="http://localhost:8080/v1"
  export QWEN_MODEL="Qwen/Qwen2.5-Coder-0.5B-Instruct"
  python3 harness/openinframap_mcp_bridge.py "Qual a capacidade solar UFV ativa no ONS?"
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError


class JsonRpcRequest(BaseModel):
    jsonrpc: Literal["2.0"] = "2.0"
    id: int | str
    method: Literal["initialize", "tools/list", "tools/call"]
    params: dict[str, Any] = Field(default_factory=dict)


class JsonRpcErrorObject(BaseModel):
    code: int
    message: str
    data: Any | None = None


class JsonRpcResponse(BaseModel):
    jsonrpc: Literal["2.0"]
    id: int | str | None
    result: dict[str, Any] | None = None
    error: JsonRpcErrorObject | None = None


class QwenMessage(BaseModel):
    role: Literal["system", "user", "assistant", "tool"]
    content: str | None = None
    tool_calls: list[dict[str, Any]] | None = None


class HarnessError(RuntimeError):
    """Explicit typed upstream or protocol error (never silent fallback)."""


def post_json(url: str, payload: dict[str, Any], headers: dict[str, str] | None = None, timeout: float = 30.0) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req_headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:500]
        raise HarnessError(f"HTTP {exc.code} ao chamar {url}: {body}") from exc
    except urllib.error.URLError as exc:
        raise HarnessError(f"Endpoint indisponível ({url}): {exc.reason}") from exc


def call_mcp(endpoint: str, req_id: int, method: Literal["initialize", "tools/list", "tools/call"], params: dict[str, Any] | None = None) -> JsonRpcResponse:
    rpc_req = JsonRpcRequest(id=req_id, method=method, params=params or {})
    raw = post_json(endpoint, rpc_req.model_dump())
    try:
        parsed = JsonRpcResponse.model_validate(raw)
    except ValidationError as exc:
        raise HarnessError(f"Resposta MCP fora do esquema JSON-RPC 2.0: {exc}") from exc
    if parsed.error is not None:
        raise HarnessError(f"MCP error {parsed.error.code}: {parsed.error.message}")
    return parsed


def call_qwen(base_url: str, model: str, api_key: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> QwenMessage:
    endpoint = base_url.rstrip("/") + "/chat/completions"
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.1,
    }
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"

    headers: dict[str, str] = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    raw = post_json(endpoint, payload, headers=headers, timeout=60.0)
    choices = raw.get("choices")
    if not isinstance(choices, list) or not choices:
        raise HarnessError(f"Resposta inválida do servidor Qwen ({endpoint}): campo choices ausente.")
    return QwenMessage.model_validate(choices[0]["message"])


def main() -> int:
    mcp_url = os.environ.get("MCP_ENDPOINT_URL", "http://localhost:3000/api/mcp").strip()
    qwen_url = os.environ.get("QWEN_API_URL", "").strip()
    qwen_model = os.environ.get("QWEN_MODEL", "Qwen/Qwen2.5-Coder-0.5B-Instruct").strip()
    qwen_key = os.environ.get("QWEN_API_KEY", "").strip()

    if not qwen_url:
        print(
            "ERRO [QWEN_UPSTREAM_UNAVAILABLE]: defina QWEN_API_URL (ex.: http://localhost:8080/v1) antes de executar o Harness.",
            file=sys.stderr,
        )
        return 2

    prompt = " ".join(sys.argv[1:]).strip()
    if not prompt:
        print("Uso: python3 harness/openinframap_mcp_bridge.py \"<pergunta sobre o SIN ou OpenInfraMap>\"", file=sys.stderr)
        return 2

    init_resp = call_mcp(mcp_url, 1, "initialize", {"protocolVersion": "2024-11-05"})
    tools_resp = call_mcp(mcp_url, 2, "tools/list")
    raw_tools = (tools_resp.result or {}).get("tools", [])

    openai_tools = [
        {
            "type": "function",
            "function": {
                "name": t["name"],
                "description": t["description"],
                "parameters": t["inputSchema"],
            },
        }
        for t in raw_tools
    ]

    messages: list[dict[str, Any]] = [
        {
            "role": "system",
            "content": (
                "Você é o assistente técnico do OpenInfraMap ONS SIN. "
                "Nunca invente números: use sempre as ferramentas MCP fornecidas e responda em português do Brasil."
            ),
        },
        {"role": "user", "content": prompt},
    ]

    print(f"[MCP] initialize OK: {(init_resp.result or {}).get('serverInfo', {})}", file=sys.stderr)
    first_reply = call_qwen(qwen_url, qwen_model, qwen_key, messages, openai_tools)

    if first_reply.tool_calls:
        messages.append(first_reply.model_dump(exclude_none=True))
        for idx, tc in enumerate(first_reply.tool_calls, start=3):
            fn = tc["function"]
            fn_name = fn["name"]
            fn_args = json.loads(fn.get("arguments") or "{}")
            print(f"[MCP] tools/call {fn_name}({fn_args})", file=sys.stderr)
            tool_resp = call_mcp(mcp_url, idx, "tools/call", {"name": fn_name, "arguments": fn_args})
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.get("id", f"call_{idx}"),
                    "content": json.dumps(tool_resp.result, ensure_ascii=False),
                }
            )
        final_reply = call_qwen(qwen_url, qwen_model, qwen_key, messages)
        print(final_reply.content or "")
    else:
        print(first_reply.content or "")

    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except HarnessError as err:
        print(f"ERRO [HARNESS]: {err}", file=sys.stderr)
        raise SystemExit(1)
