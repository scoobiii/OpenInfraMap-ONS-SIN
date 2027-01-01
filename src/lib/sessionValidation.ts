import { ONS_API_CATALOG, type ApiAccessMode } from '../shared/onsCatalog';

export type SessionTabId = 'map' | 'tables' | 'energy' | 'apis' | 'vuc' | 'repos' | 'session';
export type SubsystemCode = 'SECO' | 'S' | 'NE' | 'N';
export type VoltageFilterId = 'all' | 'hvdc' | '500' | '230' | 'low';

export const ALLOWED_TABS: readonly SessionTabId[] = [
  'map',
  'tables',
  'energy',
  'apis',
  'vuc',
  'repos',
  'session',
];

export const ALLOWED_AREAS: readonly SubsystemCode[] = ['SECO', 'S', 'NE', 'N'];
export const ALLOWED_DAYS: readonly (3 | 7 | 14)[] = [3, 7, 14];
export const ALLOWED_VOLTAGE_FILTERS: readonly VoltageFilterId[] = [
  'all',
  'hvdc',
  '500',
  '230',
  'low',
];

const ALLOWED_API_SLUGS = new Set(ONS_API_CATALOG.map((a) => a.slug));
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isSafeFirestoreId(value: string): boolean {
  return SAFE_ID_REGEX.test(value);
}

export function clampStr(value: string | undefined | null, maxLength: number): string {
  if (!value) return '';
  return value.trim().slice(0, maxLength);
}

export function sanitizeTab(value: unknown): SessionTabId {
  return ALLOWED_TABS.includes(value as SessionTabId)
    ? (value as SessionTabId)
    : 'map';
}

export function sanitizeArea(value: unknown): SubsystemCode {
  return ALLOWED_AREAS.includes(value as SubsystemCode)
    ? (value as SubsystemCode)
    : 'SECO';
}

export function sanitizeDays(value: unknown): 3 | 7 | 14 {
  const n = Number(value);
  return ALLOWED_DAYS.includes(n as 3 | 7 | 14) ? (n as 3 | 7 | 14) : 7;
}

export function sanitizeVoltageFilter(value: unknown): VoltageFilterId {
  return ALLOWED_VOLTAGE_FILTERS.includes(value as VoltageFilterId)
    ? (value as VoltageFilterId)
    : 'all';
}

export function sanitizeLayerPrefs(
  raw: Record<string, boolean> | undefined
): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const allowedKeys = [
    'ons0',
    'ons1',
    'ons2',
    'ons3',
    'reservoirs',
    'oimPower',
    'oimSolar',
    'oimTelecom',
    'oimPetroleum',
    'oimWater',
    'oimOtherPipeline',
    'oimBlackMarble',
    'globeMode',
  ];
  const out: Record<string, boolean> = {};
  for (const key of allowedKeys) {
    if (typeof raw[key] === 'boolean') {
      out[key] = raw[key];
    }
  }
  return out;
}

export function sanitizeApiHistoryPayload(input: {
  ownerId: string;
  apiSlug: string;
  accessMode: ApiAccessMode;
  ok: boolean;
  httpStatus: number;
  code: string;
  latencyMs: number;
  recordCount: number | null;
  sourceUrl: string;
  message: string;
}) {
  if (!isSafeFirestoreId(input.ownerId)) {
    throw new Error('ownerId inválido para persistência');
  }
  if (!ALLOWED_API_SLUGS.has(input.apiSlug)) {
    throw new Error(`apiSlug não permitido: ${input.apiSlug}`);
  }
  const status = Math.min(599, Math.max(100, Math.round(input.httpStatus || 500)));
  const latency = Math.min(120000, Math.max(0, Math.round(input.latencyMs || 0)));
  const count =
    input.recordCount === null || !Number.isFinite(input.recordCount)
      ? null
      : Math.min(1000000, Math.max(0, Math.round(input.recordCount)));

  return {
    ownerId: input.ownerId,
    apiSlug: input.apiSlug,
    accessMode: input.accessMode,
    ok: Boolean(input.ok),
    httpStatus: status,
    code: clampStr(input.code, 60) || 'UNKNOWN',
    latencyMs: latency,
    recordCount: count,
    sourceUrl: clampStr(input.sourceUrl, 300),
    message: clampStr(input.message, 400),
  };
}

export function sanitizeSavedAssetPayload(input: {
  ownerId: string;
  sourceLabel: string;
  title: string;
  subtitle?: string;
  equipmentCode?: string;
  voltageKv?: number | null;
}) {
  if (!isSafeFirestoreId(input.ownerId)) {
    throw new Error('ownerId inválido para persistência');
  }
  const sourceLabel = clampStr(input.sourceLabel, 80);
  const title = clampStr(input.title, 180);
  if (!sourceLabel || !title) {
    throw new Error('Ativo inválido: origem e título são obrigatórios');
  }
  const voltageKv =
    typeof input.voltageKv === 'number' &&
    Number.isFinite(input.voltageKv) &&
    input.voltageKv >= 0 &&
    input.voltageKv <= 2000
      ? input.voltageKv
      : null;

  return {
    ownerId: input.ownerId,
    sourceLabel,
    title,
    subtitle: clampStr(input.subtitle, 200),
    equipmentCode: clampStr(input.equipmentCode, 80),
    voltageKv,
  };
}

export function sanitizeSearchHistoryPayload(input: {
  ownerId: string;
  scope: 'ckan' | 'sinmaps';
  query: string;
  resultCount: number;
}) {
  if (!isSafeFirestoreId(input.ownerId)) {
    throw new Error('ownerId inválido para persistência');
  }
  const query = clampStr(input.query, 120);
  if (!query) {
    throw new Error('Termo de busca vazio');
  }
  return {
    ownerId: input.ownerId,
    scope: input.scope,
    query,
    resultCount: Math.min(100000, Math.max(0, Math.round(input.resultCount || 0))),
  };
}

export function buildDeterministicAssetDocId(title: string, equipmentCode: string): string {
  const base = `${equipmentCode || title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return base || 'asset_item';
}
