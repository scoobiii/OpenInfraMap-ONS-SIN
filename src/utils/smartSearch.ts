export type SmartSearchCategory =
  | 'street'
  | 'place'
  | 'oim_asset'
  | 'ons_substation'
  | 'ons_plant'
  | 'ons_line'
  | 'ons_reservoir';

export type SmartSearchProvider = 'oim' | 'nominatim' | 'photon' | 'sinmaps';

export interface SmartSearchResult {
  id: string;
  provider: SmartSearchProvider;
  category: SmartSearchCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  countryCode?: string;
  lat: number;
  lon: number;
  zoom: number;
  score: number;
  voltageKv?: number | null;
  sourceRef?: string;
}

const ABBREVIATION_MAP: Readonly<Record<string, string>> = {
  av: 'avenida',
  r: 'rua',
  dr: 'doutor',
  dra: 'doutora',
  eng: 'engenheiro',
  prof: 'professor',
  sta: 'santa',
  sto: 'santo',
  sp: 'sao paulo',
  rj: 'rio de janeiro',
  mg: 'minas gerais',
  ba: 'bahia',
  pr: 'parana',
  rs: 'rio grande do sul',
  sc: 'santa catarina',
  ce: 'ceara',
  pe: 'pernambuco',
  go: 'goias',
  df: 'brasilia',
  se: 'subestacao',
  lt: 'linha de transmissao',
  uhe: 'usina hidreletrica',
  ute: 'usina termeletrica',
  ufv: 'usina fotovoltaica',
  eol: 'usina eolica',
  st: 'street',
  ave: 'avenue',
  rd: 'road',
  blvd: 'boulevard',
};

/**
 * Lowercase, remove accents/diacritics, strip punctuation, collapse whitespace.
 */
export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Expands common Portuguese/English street & power-grid abbreviations for smarter matching.
 */
export function expandSearchAbbreviations(input: string): string {
  const norm = normalizeSearchText(input);
  if (!norm) return '';
  return norm
    .split(' ')
    .map((tok) => ABBREVIATION_MAP[tok] ?? tok)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classic Levenshtein edit distance (bounded for short query tokens).
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokenSimilarity(queryToken: string, targetToken: string): number {
  if (queryToken === targetToken) return 1;
  if (targetToken.startsWith(queryToken)) return 0.92;
  if (targetToken.includes(queryToken) && queryToken.length >= 3) return 0.78;
  const maxLen = Math.max(queryToken.length, targetToken.length);
  if (maxLen <= 2) return 0;
  const dist = levenshteinDistance(queryToken, targetToken);
  const ratio = 1 - dist / maxLen;
  return ratio >= 0.65 ? ratio * 0.85 : 0;
}

/**
 * Hybrid semantic-lexical score combining exact/prefix boost, abbreviation expansion,
 * token coverage, and typo-tolerant Levenshtein matching (0..100).
 */
export function computeSmartMatchScore(
  query: string,
  title: string,
  subtitle = '',
  providerBonus = 0
): number {
  const qNorm = expandSearchAbbreviations(query);
  const tNorm = expandSearchAbbreviations(title);
  const fullNorm = expandSearchAbbreviations(`${title} ${subtitle}`);
  if (!qNorm || !tNorm) return 0;

  let score = 0;
  if (tNorm === qNorm) {
    score = 100;
  } else if (tNorm.startsWith(qNorm)) {
    score = 92;
  } else if (tNorm.includes(qNorm)) {
    score = 82;
  } else if (fullNorm.includes(qNorm)) {
    score = 72;
  } else {
    const qTokens = qNorm.split(' ').filter(Boolean);
    const targetTokens = fullNorm.split(' ').filter(Boolean);
    let tokenSum = 0;
    for (const qt of qTokens) {
      let best = 0;
      for (const tt of targetTokens) {
        const s = tokenSimilarity(qt, tt);
        if (s > best) best = s;
        if (best === 1) break;
      }
      tokenSum += best;
    }
    const coverage = qTokens.length > 0 ? tokenSum / qTokens.length : 0;
    score = Math.round(coverage * 82);
  }

  return Math.min(100, Math.max(0, Math.round(score + providerBonus)));
}

export function resolveSmartZoom(category: SmartSearchCategory, placeType = ''): number {
  const pt = placeType.toLowerCase();
  if (category === 'street') return 16;
  if (
    category === 'ons_substation' ||
    category === 'ons_plant' ||
    category === 'oim_asset'
  ) {
    return 13;
  }
  if (category === 'ons_line' || category === 'ons_reservoir') return 10;
  if (pt === 'country') return 4.5;
  if (pt === 'state' || pt === 'region' || pt === 'administrative') return 6.5;
  if (pt === 'city' || pt === 'town' || pt === 'municipality') return 11;
  if (pt === 'suburb' || pt === 'neighbourhood' || pt === 'district') return 13.5;
  if (pt === 'road' || pt === 'street' || pt === 'house' || pt === 'residential') {
    return 16;
  }
  return 12;
}

function approxDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = (lat2 - lat1) * 111_000;
  const avgLatRad = (((lat1 + lat2) / 2) * Math.PI) / 180;
  const dLon = (lon2 - lon1) * 111_000 * Math.cos(avgLatRad);
  return Math.hypot(dLat, dLon);
}

/**
 * Deduplicates results from multiple providers (e.g. Nominatim + Photon) by normalized name
 * and geographic proximity (< 500 m for streets/assets, < 5 km for cities), keeping highest score.
 */
export function rankAndDeduplicateSearchResults(
  items: SmartSearchResult[],
  limit = 16
): SmartSearchResult[] {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const kept: SmartSearchResult[] = [];

  for (const item of sorted) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
    const itemName = normalizeSearchText(item.title);
    const radius = item.category === 'place' ? 5_000 : 600;

    const duplicate = kept.some((existing) => {
      if (existing.category !== item.category && existing.provider !== item.provider) {
        // Still collapse exact same name right on top of each other
        const dist = approxDistanceMeters(existing.lat, existing.lon, item.lat, item.lon);
        return (
          dist < 150 &&
          normalizeSearchText(existing.title) === itemName &&
          item.provider !== 'sinmaps'
        );
      }
      const dist = approxDistanceMeters(existing.lat, existing.lon, item.lat, item.lon);
      return dist < radius && normalizeSearchText(existing.title) === itemName;
    });

    if (!duplicate) {
      kept.push(item);
      if (kept.length >= limit) break;
    }
  }

  return kept;
}
