import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Play,
  RefreshCw,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { MCP_GRID_TOOLS } from '../server/mcpGridSchema';

interface AssistantStatus {
  configured: boolean;
  model: string;
  mcpEndpoint: string;
  protocol: string;
  toolCount: number;
  errorCode: string | null;
  hint: string;
}

export function QwenHarnessView() {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [selectedTool, setSelectedTool] = useState<string>(MCP_GRID_TOOLS[0].name);
  const [toolArgsJson, setToolArgsJson] = useState<string>('{\n  "query": "Av. Paulista, SP"\n}');
  const [mcpRunning, setMcpRunning] = useState(false);
  const [mcpResult, setMcpResult] = useState<string | null>(null);
  const [mcpError, setMcpError] = useState<string | null>(null);

  const [prompt, setPrompt] = useState<string>(
    'Resumo da capacidade solar UFV ativa no ONS e status das 9 APIs SINtegre.'
  );
  const [qwenRunning, setQwenRunning] = useState(false);
  const [qwenResponse, setQwenResponse] = useState<{
    ok: boolean;
    code?: string;
    model?: string;
    reply?: string;
    error?: string;
    toolCalls?: unknown[];
  } | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/assistant/status');
      if (resp.ok) {
        setStatus((await resp.json()) as AssistantStatus);
      }
    } catch {
      // leave null
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  function handleSelectTool(name: string) {
    setSelectedTool(name);
    if (name === 'search_global_infra_and_places') {
      setToolArgsJson('{\n  "query": "Av. Paulista, SP"\n}');
    } else if (name === 'get_ons_realtime_balance') {
      setToolArgsJson('{\n  "subsystem": "SIN"\n}');
    } else {
      setToolArgsJson('{}');
    }
    setMcpResult(null);
    setMcpError(null);
  }

  async function runMcpMethod(method: 'initialize' | 'tools/list' | 'tools/call') {
    setMcpRunning(true);
    setMcpError(null);
    setMcpResult(null);
    try {
      let params: Record<string, unknown> = {};
      if (method === 'initialize') {
        params = { protocolVersion: '2024-11-05' };
      } else if (method === 'tools/call') {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(toolArgsJson) as Record<string, unknown>;
        } catch {
          throw new Error('JSON de argumentos inválido.');
        }
        params = { name: selectedTool, arguments: parsedArgs };
      }

      const payload = {
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params,
      };

      const resp = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json()) as unknown;
      setMcpResult(JSON.stringify(json, null, 2));
      if (!resp.ok) {
        setMcpError(`HTTP ${resp.status} retornado pelo endpoint JSON-RPC 2.0.`);
      }
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Erro ao executar chamada MCP.');
    } finally {
      setMcpRunning(false);
    }
  }

  async function sendToQwen(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setQwenRunning(true);
    setQwenResponse(null);
    try {
      const resp = await fetch('/api/assistant/qwen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), useMcpTools: true }),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        code?: string;
        model?: string;
        reply?: string;
        error?: string;
        toolCalls?: unknown[];
      };
      setQwenResponse(json);
    } catch (err) {
      setQwenResponse({
        ok: false,
        code: 'NETWORK_ERROR',
        error: err instanceof Error ? err.message : 'Falha ao chamar /api/assistant/qwen.',
      });
    } finally {
      setQwenRunning(false);
    }
  }

  return (
    <div className="max-w-[1440px] w-full mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="text-xs text-slate-400">
            Protocolo JSON-RPC 2.0 · Zod v4 · Python 3.11+ Harness (Pydantic v2)
          </div>
          <h2 className="text-xl font-semibold text-white mt-0.5">
            MCP Harness & Qwen2.5-Coder Assistant
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Atualizar status</span>
        </button>
      </div>

      {/* Status Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Servidor MCP</div>
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            <span>POST /api/mcp (Ativo)</span>
          </div>
          <div className="text-[11px] text-slate-400">
            {status?.toolCount ?? MCP_GRID_TOOLS.length} ferramentas reais registradas · JSON-RPC 2.0
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Upstream Qwen Assistant</div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {status?.configured ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span className="text-emerald-400">Conectado ({status.model})</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span className="text-amber-400">503 QWEN_UPSTREAM_UNAVAILABLE</span>
              </>
            )}
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            {status?.hint ?? 'Verificando configuração de QWEN_API_URL no servidor...'}
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Python Harness Bridge</div>
          <div className="flex items-center gap-2 text-sm font-semibold text-sky-300 font-mono">
            <Terminal className="w-4 h-4" />
            <span className="truncate">harness/openinframap_mcp_bridge.py</span>
          </div>
          <div className="text-[11px] text-slate-400">
            Pydantic v2 estrito · Sem inferência simulada
          </div>
        </div>
      </div>

      {/* Main Split: MCP Runner & Qwen Assistant */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left: Real MCP JSON-RPC 2.0 Tool Runner */}
        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-sky-400" />
              <span>Executor MCP (JSON-RPC 2.0 ao vivo)</span>
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void runMcpMethod('initialize')}
                disabled={mcpRunning}
                className="px-2 py-1 text-[11px] font-mono rounded border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                initialize
              </button>
              <button
                type="button"
                onClick={() => void runMcpMethod('tools/list')}
                disabled={mcpRunning}
                className="px-2 py-1 text-[11px] font-mono rounded border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                tools/list
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="mcp-tool" className="block text-[11px] text-slate-400">
              Ferramenta MCP (<code className="font-mono text-slate-300">tools/call</code>)
            </label>
            <select
              id="mcp-tool"
              value={selectedTool}
              onChange={(e) => handleSelectTool(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {MCP_GRID_TOOLS.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {MCP_GRID_TOOLS.find((t) => t.name === selectedTool)?.description}
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mcp-args" className="block text-[11px] text-slate-400">
              Argumentos (JSON)
            </label>
            <textarea
              id="mcp-args"
              rows={3}
              value={toolArgsJson}
              onChange={(e) => setToolArgsJson(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <button
            type="button"
            onClick={() => void runMcpMethod('tools/call')}
            disabled={mcpRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{mcpRunning ? 'Executando MCP...' : 'Executar tools/call'}</span>
          </button>

          {mcpError && (
            <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded px-3 py-2">
              {mcpError}
            </div>
          )}

          {mcpResult && (
            <pre className="max-h-[380px] overflow-auto bg-slate-950 border border-slate-800 rounded-md p-3 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-words">
              {mcpResult}
            </pre>
          )}
        </section>

        {/* Right: Qwen Assistant Console (explicitly fails when QWEN_API_URL missing) */}
        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-400" />
            <span>Qwen2.5-Coder Assistant (Endpoint Real)</span>
          </h3>

          <form onSubmit={(e) => void sendToQwen(e)} className="space-y-3">
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Pergunte sobre ativos ONS, OpenInfraMap, busca global ou VUC..."
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={qwenRunning || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-100 text-slate-950 hover:bg-white disabled:opacity-60"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{qwenRunning ? 'Consultando Qwen...' : 'Enviar para Qwen + MCP'}</span>
            </button>
          </form>

          {qwenResponse && (
            <div
              className={`border rounded-md p-3.5 text-xs space-y-2 ${
                qwenResponse.ok
                  ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-100'
                  : 'border-amber-800/60 bg-amber-950/30 text-amber-200'
              }`}
            >
              <div className="font-mono text-[11px] font-semibold">
                {qwenResponse.ok
                  ? `OK · ${qwenResponse.model ?? 'Qwen'}`
                  : `ERRO · ${qwenResponse.code ?? 'UPSTREAM_ERROR'}`}
              </div>
              <p className="leading-relaxed whitespace-pre-wrap">
                {qwenResponse.ok ? qwenResponse.reply || '(Resposta vazia)' : qwenResponse.error}
              </p>
              {qwenResponse.toolCalls && qwenResponse.toolCalls.length > 0 && (
                <pre className="bg-slate-950/80 border border-slate-800 rounded p-2 text-[10px] font-mono overflow-auto">
                  {JSON.stringify(qwenResponse.toolCalls, null, 2)}
                </pre>
              )}
            </div>
          )}

          <div className="border-t border-slate-800 pt-4 space-y-2">
            <div className="text-[11px] font-semibold text-slate-300">
              Executar localmente com llama-server / Ollama + Harness Python:
            </div>
            <pre className="bg-slate-950 border border-slate-800 rounded-md p-3 text-[11px] font-mono text-slate-300 overflow-x-auto">
{`export MCP_ENDPOINT_URL="http://localhost:3000/api/mcp"
export QWEN_API_URL="http://localhost:8080/v1"
export QWEN_MODEL="Qwen/Qwen2.5-Coder-0.5B-Instruct"
python3 harness/openinframap_mcp_bridge.py \\
  "Qual a capacidade solar UFV ativa no ONS?"`}
            </pre>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Por Regra Zero, o servidor nunca simula inferência: se <code className="font-mono text-slate-300">QWEN_API_URL</code> estiver ausente ou offline, retorna explicitamente{' '}
              <code className="font-mono text-amber-300">503 QWEN_UPSTREAM_UNAVAILABLE</code>.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
