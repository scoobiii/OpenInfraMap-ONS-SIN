import type { FeatureCollection, Point } from 'geojson';
import type {
  ApiAccessMode,
  OnsApiDescriptor,
  OnsBalancePoint,
  OnsEarPoint,
  OnsReservoirProperties,
} from '../shared/onsCatalog';

/**
 * Parses semicolon-delimited ONS Open Data CSV files into typed row objects.
 * Strips UTF-8 BOM and handles quoted fields cleanly.
 */
export function parseSemicolonCsv(raw: string): Record<string, string>[] {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    return [];
  }

  const headers = splitSemicolonLine(lines[0]).map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitSemicolonLine(lines[i]);
    if (cells.length === 0) continue;
    const record: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = (cells[j] ?? '').trim();
    }
    rows.push(record);
  }

  return rows;
}

function splitSemicolonLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

export function parseNullableNumber(value: string | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBalanceCsv(raw: string, tailHours = 72): OnsBalancePoint[] {
  const rows = parseSemicolonCsv(raw);
  if (rows.length === 0) return [];

  const points: OnsBalancePoint[] = [];
  for (const row of rows) {
    const sub = row.id_subsistema?.trim();
    const instante = row.din_instante?.trim();
    if (!sub || !instante) continue;
    points.push({
      id_subsistema: sub,
      nom_subsistema: row.nom_subsistema?.trim() || sub,
      din_instante: instante,
      val_gerhidraulica: parseNullableNumber(row.val_gerhidraulica) ?? 0,
      val_gertermica: parseNullableNumber(row.val_gertermica) ?? 0,
      val_gereolica: parseNullableNumber(row.val_gereolica) ?? 0,
      val_gersolar: parseNullableNumber(row.val_gersolar) ?? 0,
      val_carga: parseNullableNumber(row.val_carga) ?? 0,
      val_intercambio: parseNullableNumber(row.val_intercambio) ?? 0,
    });
  }

  const uniqueTimestamps = Array.from(new Set(points.map((p) => p.din_instante))).sort();
  const kept = new Set(uniqueTimestamps.slice(-tailHours));
  return points.filter((p) => kept.has(p.din_instante));
}

export function parseEarCsv(raw: string, tailDays = 90): OnsEarPoint[] {
  const rows = parseSemicolonCsv(raw);
  if (rows.length === 0) return [];

  const points: OnsEarPoint[] = [];
  for (const row of rows) {
    const sub = row.id_subsistema?.trim();
    const data = row.ear_data?.trim();
    if (!sub || !data) continue;
    points.push({
      id_subsistema: sub,
      nom_subsistema: row.nom_subsistema?.trim() || sub,
      ear_data: data,
      ear_max_subsistema: parseNullableNumber(row.ear_max_subsistema) ?? 0,
      ear_verif_subsistema_mwmes:
        parseNullableNumber(row.ear_verif_subsistema_mwmes) ?? 0,
      ear_verif_subsistema_percentual:
        parseNullableNumber(row.ear_verif_subsistema_percentual) ?? 0,
    });
  }

  const uniqueDates = Array.from(new Set(points.map((p) => p.ear_data))).sort();
  const kept = new Set(uniqueDates.slice(-tailDays));
  return points.filter((p) => kept.has(p.ear_data));
}

export function parseReservoirsCsv(
  raw: string
): FeatureCollection<Point, OnsReservoirProperties> {
  const rows = parseSemicolonCsv(raw);
  const features: FeatureCollection<Point, OnsReservoirProperties>['features'] = [];

  for (const row of rows) {
    const lat = parseNullableNumber(row.val_latitude);
    const lon = parseNullableNumber(row.val_longitude);
    if (lat === null || lon === null) continue;
    if (lat < -35 || lat > 6 || lon < -75 || lon > -32) continue;

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [lon, lat],
      },
      properties: {
        res_id: row.res_id || row.cod_resplanejamento || row.nom_reservatorio,
        nom_reservatorio: row.nom_reservatorio || 'Sem nome',
        tip_reservatorio: row.tip_reservatorio || '',
        nom_usina: row.nom_usina || '',
        id_subsistema: row.id_subsistema || '',
        nom_subsistema: row.nom_subsistema || '',
        nom_bacia: row.nom_bacia || '',
        nom_rio: row.nom_rio || '',
        nom_ree: row.nom_ree || '',
        val_cotamaxima: parseNullableNumber(row.val_cotamaxima),
        val_cotaminima: parseNullableNumber(row.val_cotaminima),
        val_volutiltot: parseNullableNumber(row.val_volutiltot),
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Matches OpenInfraMap voltage color conventions for transmission lines.
 */
export function getVoltageColor(voltageKv: number | null, isHvdc = false): string {
  if (isHvdc) return '#38bdf8';
  if (voltageKv === null || !Number.isFinite(voltageKv)) return '#64748b';
  if (voltageKv >= 700) return '#e11d48';
  if (voltageKv >= 500) return '#f97316';
  if (voltageKv >= 300) return '#facc15';
  if (voltageKv >= 200) return '#4ade80';
  if (voltageKv >= 100) return '#60a5fa';
  return '#94a3b8';
}

export function getVoltageWidth(voltageKv: number | null, isHvdc = false): number {
  if (isHvdc) return 2.8;
  if (voltageKv === null || !Number.isFinite(voltageKv)) return 1.1;
  if (voltageKv >= 700) return 2.8;
  if (voltageKv >= 500) return 2.2;
  if (voltageKv >= 300) return 1.7;
  if (voltageKv >= 200) return 1.4;
  return 1.0;
}

export function filterOnsApis(
  apis: readonly OnsApiDescriptor[],
  search: string,
  selectedTag: string,
  accessFilter: 'all' | ApiAccessMode
): OnsApiDescriptor[] {
  const q = search.trim().toLowerCase();
  const tag = selectedTag.trim().toLowerCase();

  return apis.filter((api) => {
    if (accessFilter !== 'all' && api.accessMode !== accessFilter) {
      return false;
    }
    if (tag && !api.tags.some((t) => t.toLowerCase() === tag)) {
      return false;
    }
    if (!q) return true;
    const haystack = [api.name, api.description, api.gatewayPath, ...api.tags]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function collectAllApiTags(apis: readonly OnsApiDescriptor[]): string[] {
  const counts = new Map<string, number>();
  for (const api of apis) {
    for (const tag of api.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}

export function formatMw(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)} MW`;
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)}%`;
}

export function formatKm(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)} km`;
}

export function formatKv(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(value)} kV`;
}

export function aggregateSinLatestBalance(points: readonly OnsBalancePoint[]): {
  din_instante: string | null;
  gerHidraulica: number;
  gerTermica: number;
  gerEolica: number;
  gerSolar: number;
  cargaTotal: number;
  gerTotal: number;
} {
  if (points.length === 0) {
    return {
      din_instante: null,
      gerHidraulica: 0,
      gerTermica: 0,
      gerEolica: 0,
      gerSolar: 0,
      cargaTotal: 0,
      gerTotal: 0,
    };
  }

  const latest = points.reduce(
    (max, p) => (p.din_instante > max ? p.din_instante : max),
    points[0].din_instante
  );
  const slice = points.filter((p) => p.din_instante === latest);
  const sinRow = slice.find(
    (p) => p.id_subsistema.trim().toUpperCase() === 'SIN'
  );
  const targetRows = sinRow
    ? [sinRow]
    : slice.filter((p) => p.id_subsistema.trim().toUpperCase() !== 'SIN');

  const gerHidraulica = targetRows.reduce((acc, p) => acc + p.val_gerhidraulica, 0);
  const gerTermica = targetRows.reduce((acc, p) => acc + p.val_gertermica, 0);
  const gerEolica = targetRows.reduce((acc, p) => acc + p.val_gereolica, 0);
  const gerSolar = targetRows.reduce((acc, p) => acc + p.val_gersolar, 0);
  const cargaTotal = targetRows.reduce((acc, p) => acc + p.val_carga, 0);
  return {
    din_instante: latest,
    gerHidraulica,
    gerTermica,
    gerEolica,
    gerSolar,
    cargaTotal,
    gerTotal: gerHidraulica + gerTermica + gerEolica + gerSolar,
  };
}
