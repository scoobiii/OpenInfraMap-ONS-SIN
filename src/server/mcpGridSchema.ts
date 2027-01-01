import { z } from 'zod';

export const JSON_RPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number().int(), z.null()]),
  method: z.enum(['initialize', 'tools/list', 'tools/call']),
  params: z.record(z.string(), z.unknown()).optional(),
});

export type JsonRpcRequest = z.infer<typeof JsonRpcRequestSchema>;

export const ToolCallParamsSchema = z.object({
  name: z.string().min(1).max(80),
  arguments: z.record(z.string(), z.unknown()).optional().default({}),
});

export const SearchToolArgsSchema = z.object({
  query: z.string().trim().min(2).max(120),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  limit: z.number().int().min(1).max(20).optional().default(10),
});

export const BalanceToolArgsSchema = z.object({
  subsystem: z.enum(['SIN', 'SECO', 'S', 'NE', 'N']).optional().default('SIN'),
});

export const QwenChatRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  systemContext: z.string().trim().max(1500).optional(),
  useMcpTools: z.boolean().optional().default(true),
  model: z.string().trim().min(1).max(120).optional(),
});

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MCP_GRID_TOOLS: McpToolDefinition[] = [
  {
    name: 'search_global_infra_and_places',
    description:
      'Busca inteligente global por ruas, cidades, países e ativos elétricos/infraestrutura combinando OpenInfraMap Typeahead, Nominatim OSM e Photon (Komoot).',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Lugar, rua, cidade, país ou ativo (ex.: "Av Paulista", "Itaipu", "Tokyo").',
        },
        lat: { type: 'number', description: 'Latitude opcional para viés geográfico.' },
        lon: { type: 'number', description: 'Longitude opcional para viés geográfico.' },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_ons_realtime_balance',
    description:
      'Consulta o último balanço horário oficial de energia (carga, hidro, térmica, eólica, solar) do ONS AWS Open Data 2026.',
    inputSchema: {
      type: 'object',
      properties: {
        subsystem: {
          type: 'string',
          enum: ['SIN', 'SECO', 'S', 'NE', 'N'],
          description: 'Subsistema desejado (default: SIN).',
        },
      },
    },
  },
  {
    name: 'get_ons_solar_capacity',
    description:
      'Retorna a capacidade solar fotovoltaica centralizada (UFV) ativa supervisionada pelo ONS, detalhada por UF e subsistema.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_sinmaps_counts',
    description:
      'Consulta contagens reais ao vivo das 4 camadas geoespaciais (MAP_FT) e 10 tabelas técnicas (MAP_TB) do ONS SINmaps/SINDAT.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_sintegre_api_status',
    description:
      'Lista o status das 12 APIs ONS-SINtegre (3 públicas ao vivo vs. 9 que exigem JWT via variáveis de ambiente no servidor).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'run_vuc_validation',
    description:
      'Executa a bateria completa de validação VUC verificando todas as 6 fontes vetoriais OpenInfraMap, SINmaps, Open Data, Solar FV e APIs SINtegre com SHA-256 canônico.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export function makeJsonRpcResult(id: string | number | null, result: unknown) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result,
  };
}

export function makeJsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
) {
  return {
    jsonrpc: '2.0' as const,
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}
