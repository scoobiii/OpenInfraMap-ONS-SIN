import type { Feature, FeatureCollection, Point } from 'geojson';
import { OIM_LEGEND_GROUPS, OIM_VECTOR_SOURCES } from '../shared/oimLayersCatalog.ts';
import { parseSemicolonCsv } from './onsParsers.ts';

export type VucCheckStatus =
  | 'PASS'
  | 'FAIL'
  | 'BLOCKED_CREDENTIAL'
  | 'BLOCKED_UPSTREAM';

export type VucCheckGroup =
  | 'openinframap'
  | 'ons_sinmaps'
  | 'ons_opendata'
  | 'solar_pv'
  | 'ons_apis';

export interface VucCheckResult {
  id: string;
  group: VucCheckGroup;
  label: string;
  endpoint: string;
  status: VucCheckStatus;
  httpStatus: number | null;
  measuredValue: string;
  latencyMs: number | null;
  detail: string;
}

export interface VucSummary {
  verdict: 'VUC_PASS' | 'VUC_REJECT';
  totalChecks: number;
  passedChecks: number;
  rejectedChecks: number;
  blockedCredentialChecks: number;
  blockedUpstreamChecks: number;
  coveragePct: number;
}

export interface OnsSolarStateStat {
  uf: string;
  units: number;
  mw: number;
}

export interface OnsSolarSubsystemStat {
  subsystem: string;
  units: number;
  mw: number;
}

export interface OnsSolarSamplePlant {
  nome: string;
  uf: string;
  subsistema: string;
  potenciaMw: number;
  municipio: string;
}

export interface OnsSolarCapacityReport {
  totalUnits: number;
  totalMw: number;
  ufvUnits: number;
  ufvMw: number;
  byState: OnsSolarStateStat[];
  bySubsystem: OnsSolarSubsystemStat[];
  samplePlants: OnsSolarSamplePlant[];
}

export interface UserAssetLayerResult {
  featureCollection: FeatureCollection<Point, Record<string, string | number | null>>;
  importedCount: number;
  skippedCount: number;
  truncated: boolean;
}

const MAX_IMPORTED_FEATURES = 10_000;

function parsePtNumber(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return Number.NaN;
  // Handle PT-BR thousands+decimal format (e.g. 1.234,56) vs plain decimal comma (-23,5505)
  if (cleaned.includes(',') && cleaned.includes('.')) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      return Number(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return Number(cleaned.replace(/,/g, ''));
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.'));
  }
  return Number(cleaned);
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Parses ONS CAPACIDADE_GERACAO.csv and extracts active UFV (centralized solar) units.
 * Pure function: no mocks, no defaults.
 */
export function computeOnsSolarCapacity(csvText: string): OnsSolarCapacityReport {
  const rows = parseSemicolonCsv(csvText);
  let totalUnits = 0;
  let totalMw = 0;
  let ufvUnits = 0;
  let ufvMw = 0;

  const stateMap = new Map<string, { units: number; mw: number }>();
  const subsystemMap = new Map<string, { units: number; mw: number }>();
  const samplePlants: OnsSolarSamplePlant[] = [];

  for (const row of rows) {
    const rawDesativacao = (
      row.dat_desativacao ??
      row.dat_desativacao_ug ??
      ''
    ).trim();
    if (rawDesativacao.length > 0) continue;

    const potRaw =
      row.val_potenciaefetiva ??
      row.val_potencia_efetiva ??
      row.val_potenciaefetiva_mw ??
      '';
    const mw = parsePtNumber(potRaw);
    const safeMw = Number.isFinite(mw) && mw > 0 ? mw : 0;

    totalUnits += 1;
    totalMw += safeMw;

    const tipoUsina = (row.nom_tipousina ?? row.id_tipousina ?? '').toUpperCase();
    const combustivel = (row.nom_combustivel ?? '').toUpperCase();
    const isUfv =
      tipoUsina.includes('FOTOVOLT') ||
      tipoUsina === 'UFV' ||
      combustivel.includes('SOL');

    if (!isUfv) continue;

    ufvUnits += 1;
    ufvMw += safeMw;

    const uf = (row.id_estado ?? row.nom_estado ?? 'N/D').trim().toUpperCase().slice(0, 2) || 'ND';
    const st = stateMap.get(uf) ?? { units: 0, mw: 0 };
    st.units += 1;
    st.mw += safeMw;
    stateMap.set(uf, st);

    const sub = (row.id_subsistema ?? 'N/D').trim().toUpperCase() || 'N/D';
    const sb = subsystemMap.get(sub) ?? { units: 0, mw: 0 };
    sb.units += 1;
    sb.mw += safeMw;
    subsystemMap.set(sub, sb);

    if (samplePlants.length < 12) {
      samplePlants.push({
        nome: (row.nom_usina ?? row.nom_unidadegeradora ?? 'UFV').trim(),
        uf,
        subsistema: sub,
        potenciaMw: round1(safeMw),
        municipio: (row.nom_municipio ?? '').trim(),
      });
    }
  }

  return {
    totalUnits,
    totalMw: round1(totalMw),
    ufvUnits,
    ufvMw: round1(ufvMw),
    byState: Array.from(stateMap.entries())
      .map(([uf, v]) => ({ uf, units: v.units, mw: round1(v.mw) }))
      .sort((a, b) => b.mw - a.mw),
    bySubsystem: Array.from(subsystemMap.entries())
      .map(([subsystem, v]) => ({ subsystem, units: v.units, mw: round1(v.mw) }))
      .sort((a, b) => b.mw - a.mw),
    samplePlants,
  };
}

function detectDelimiter(headerLine: string): ';' | ',' {
  const semi = (headerLine.match(/;/g) ?? []).length;
  const comma = (headerLine.match(/,/g) ?? []).length;
  return semi >= comma ? ';' : ',';
}

function splitDelimitedLine(line: string, delimiter: ';' | ','): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const LAT_CANDIDATES = [
  'lat',
  'latitude',
  'numcoordnorteempreendimento',
  'val_latitude',
  'y',
];
const LON_CANDIDATES = [
  'lon',
  'lng',
  'long',
  'longitude',
  'numcoordlesteempreendimento',
  'val_longitude',
  'x',
];

/**
 * Parses user-uploaded CSV (comma or semicolon, PT-BR decimal commas) into GeoJSON Points.
 * Throws explicitly if latitude or longitude columns are missing.
 */
export function parseUserAssetCsvToGeoJson(
  csvText: string,
  maxFeatures = MAX_IMPORTED_FEATURES
): UserAssetLayerResult {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV vazio ou sem linhas de dados.');
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitDelimitedLine(lines[0], delimiter).map((h) => h.trim());
  const normalized = headers.map((h) =>
    h
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_]/g, '')
  );

  const latIdx = normalized.findIndex((h) => LAT_CANDIDATES.includes(h));
  const lonIdx = normalized.findIndex((h) => LON_CANDIDATES.includes(h));
  if (latIdx === -1 || lonIdx === -1) {
    throw new Error(
      'Colunas de latitude/longitude não encontradas (aceitas: lat/latitude/y e lon/lng/longitude/x).'
    );
  }

  const features: Feature<Point, Record<string, string | number | null>>[] = [];
  let skippedCount = 0;
  let truncated = false;

  for (let i = 1; i < lines.length; i += 1) {
    if (features.length >= maxFeatures) {
      truncated = true;
      break;
    }
    const cols = splitDelimitedLine(lines[i], delimiter);
    const lat = parsePtNumber(cols[latIdx]);
    const lon = parsePtNumber(cols[lonIdx]);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180 ||
      (lat === 0 && lon === 0)
    ) {
      skippedCount += 1;
      continue;
    }

    const props: Record<string, string | number | null> = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (c === latIdx || c === lonIdx) continue;
      props[headers[c]] = cols[c] ?? '';
    }

    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: props,
    });
  }

  return {
    featureCollection: {
      type: 'FeatureCollection',
      features,
    },
    importedCount: features.length,
    skippedCount,
    truncated,
  };
}

/**
 * Validates that the local OpenInfraMap catalog covers all 6 vector tile sources and >=25 layers.
 */
export function validateOimCatalogCompleteness(): {
  ok: boolean;
  sourceCount: number;
  declaredLayerCount: number;
  legendGroupCount: number;
  missingSources: string[];
} {
  const required = [
    'power',
    'solar_heatmap',
    'telecoms',
    'petroleum',
    'water',
    'other_pipeline',
  ];
  const present = new Set<string>(OIM_VECTOR_SOURCES.map((s) => s.id));
  const missingSources = required.filter((id) => !present.has(id));
  const declaredLayerCount = OIM_VECTOR_SOURCES.reduce(
    (sum, s) => sum + s.expectedLayers.length,
    0
  );
  return {
    ok: missingSources.length === 0 && declaredLayerCount >= 25 && OIM_LEGEND_GROUPS.length >= 6,
    sourceCount: OIM_VECTOR_SOURCES.length,
    declaredLayerCount,
    legendGroupCount: OIM_LEGEND_GROUPS.length,
    missingSources,
  };
}

/**
 * Strict VUC verdict rule: VUC_PASS is ONLY returned when EVERY single check is PASS.
 */
export function computeVucSummary(checks: VucCheckResult[]): VucSummary {
  const totalChecks = checks.length;
  let passedChecks = 0;
  let rejectedChecks = 0;
  let blockedCredentialChecks = 0;
  let blockedUpstreamChecks = 0;

  for (const c of checks) {
    if (c.status === 'PASS') passedChecks += 1;
    else if (c.status === 'FAIL') rejectedChecks += 1;
    else if (c.status === 'BLOCKED_CREDENTIAL') blockedCredentialChecks += 1;
    else if (c.status === 'BLOCKED_UPSTREAM') blockedUpstreamChecks += 1;
  }

  const coveragePct =
    totalChecks === 0 ? 0 : Math.round((passedChecks / totalChecks) * 1000) / 10;

  return {
    verdict: totalChecks > 0 && passedChecks === totalChecks ? 'VUC_PASS' : 'VUC_REJECT',
    totalChecks,
    passedChecks,
    rejectedChecks,
    blockedCredentialChecks,
    blockedUpstreamChecks,
    coveragePct,
  };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Canonical SHA-256 hex digest using Web Crypto API (works identically in Node 20+ and browsers).
 */
export async function computeCanonicalSha256Hex(payload: unknown): Promise<string> {
  const canonical = stableStringify(payload);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
