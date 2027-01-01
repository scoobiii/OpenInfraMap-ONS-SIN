import { OIM_TYPEAHEAD_URL } from '../shared/oimLayersCatalog.ts';
import {
  computeSmartMatchScore,
  rankAndDeduplicateSearchResults,
  resolveSmartZoom,
  type SmartSearchCategory,
  type SmartSearchResult,
} from '../utils/smartSearch.ts';

export type SafeFetchFn = (
  rawUrl: string,
  init?: RequestInit,
  timeoutMs?: number
) => Promise<globalThis.Response>;

interface OimTypeaheadHit {
  name?: string;
  layer?: string;
  source?: string;
  operator?: string;
  country?: string;
  voltage?: string | number;
  geometry?: { type?: string; coordinates?: [number, number] };
}

interface NominatimHit {
  place_id?: number;
  display_name?: string;
  name?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  lat?: string;
  lon?: string;
  address?: {
    road?: string;
    suburb?: string;
    city?: string;
    town?: string;
    municipality?: string;
    state?: string;
    country?: string;
    country_code?: string;
  };
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    type?: string;
    osm_value?: string;
  };
}

export interface SmartSearchPayload {
  query: string;
  results: SmartSearchResult[];
  providers: {
    oim: { ok: boolean; count: number; error?: string };
    nominatim: { ok: boolean; count: number; error?: string };
    photon: { ok: boolean; count: number; error?: string };
  };
  fetchedAt: string;
}

function classifyNominatimCategory(hit: NominatimHit): {
  category: SmartSearchCategory;
  label: string;
} {
  const addrType = (hit.addresstype ?? hit.type ?? '').toLowerCase();
  const cls = (hit.class ?? '').toLowerCase();
  if (
    cls === 'highway' ||
    addrType === 'road' ||
    addrType === 'street' ||
    addrType === 'residential' ||
    addrType === 'house'
  ) {
    return { category: 'street', label: 'Rua / Endereço' };
  }
  if (cls === 'power') {
    return { category: 'oim_asset', label: 'Ativo Elétrico OSM' };
  }
  if (addrType === 'country') return { category: 'place', label: 'País' };
  if (addrType === 'state' || addrType === 'region') {
    return { category: 'place', label: 'Estado / Região' };
  }
  if (addrType === 'city' || addrType === 'town' || addrType === 'municipality') {
    return { category: 'place', label: 'Cidade' };
  }
  if (addrType === 'suburb' || addrType === 'neighbourhood') {
    return { category: 'place', label: 'Bairro' };
  }
  return { category: 'place', label: 'Lugar' };
}

function classifyPhotonCategory(type?: string, osmValue?: string): {
  category: SmartSearchCategory;
  label: string;
} {
  const t = (type ?? osmValue ?? '').toLowerCase();
  if (t === 'street' || t === 'house' || t === 'road') {
    return { category: 'street', label: 'Rua / Endereço' };
  }
  if (t === 'country') return { category: 'place', label: 'País' };
  if (t === 'state') return { category: 'place', label: 'Estado / Região' };
  if (t === 'city' || t === 'locality') return { category: 'place', label: 'Cidade' };
  if (t === 'district') return { category: 'place', label: 'Bairro' };
  return { category: 'place', label: 'Lugar' };
}

/**
 * Queries OpenInfraMap Typeahead, Nominatim OSM, and Photon (Komoot) in parallel,
 * then scores, expands abbreviations, tolerates typos, and deduplicates globally.
 */
export async function executeGlobalSmartSearch(
  query: string,
  safeFetch: SafeFetchFn,
  options?: { lat?: number; lon?: number; limit?: number }
): Promise<SmartSearchPayload> {
  const q = query.trim();
  const limit = Math.min(24, Math.max(4, options?.limit ?? 16));
  const fetchedAt = new Date().toISOString();

  const oimUrl = `${OIM_TYPEAHEAD_URL}?q=${encodeURIComponent(q)}`;
  const nomUrl =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=pt-BR,pt,en&q=${encodeURIComponent(q)}`;
  let photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8`;
  if (
    typeof options?.lat === 'number' &&
    typeof options?.lon === 'number' &&
    Number.isFinite(options.lat) &&
    Number.isFinite(options.lon)
  ) {
    photonUrl += `&lat=${options.lat.toFixed(4)}&lon=${options.lon.toFixed(4)}`;
  }

  const [oimRes, nomRes, photonRes] = await Promise.allSettled([
    safeFetch(oimUrl, { headers: { Accept: 'application/json' } }, 8_000),
    safeFetch(
      nomUrl,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'OpenInfraMap-ONS-SIN/1.0 (https://openinframap.org)',
        },
      },
      8_000
    ),
    safeFetch(photonUrl, { headers: { Accept: 'application/json' } }, 8_000),
  ]);

  const collected: SmartSearchResult[] = [];
  const providers: SmartSearchPayload['providers'] = {
    oim: { ok: false, count: 0 },
    nominatim: { ok: false, count: 0 },
    photon: { ok: false, count: 0 },
  };

  // 1. OpenInfraMap global infrastructure hits
  if (oimRes.status === 'fulfilled' && oimRes.value.ok) {
    try {
      const json = (await oimRes.value.json()) as OimTypeaheadHit[] | { results?: OimTypeaheadHit[] };
      const hits = Array.isArray(json) ? json : (json.results ?? []);
      let count = 0;
      for (const hit of hits) {
        const coords = hit.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const [lon, lat] = coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const title = (hit.name ?? 'Ativo OpenInfraMap').trim();
        const subParts = [hit.layer, hit.operator, hit.source, hit.country].filter(Boolean);
        const subtitle = subParts.join(' · ');
        const score = computeSmartMatchScore(q, title, subtitle, 8);
        collected.push({
          id: `oim-${lat.toFixed(4)}-${lon.toFixed(4)}-${count}`,
          provider: 'oim',
          category: 'oim_asset',
          categoryLabel: hit.layer?.includes('substation')
            ? 'Subestação OIM'
            : hit.layer?.includes('plant')
              ? 'Usina OIM'
              : 'Ativo OIM',
          title,
          subtitle,
          countryCode: hit.country,
          lat,
          lon,
          zoom: resolveSmartZoom('oim_asset', hit.layer),
          score,
          voltageKv: hit.voltage ? Number(hit.voltage) || null : null,
          sourceRef: 'openinframap.org',
        });
        count += 1;
      }
      providers.oim = { ok: true, count };
    } catch (err) {
      providers.oim = { ok: false, count: 0, error: err instanceof Error ? err.message : 'Parse error' };
    }
  } else {
    providers.oim = {
      ok: false,
      count: 0,
      error: oimRes.status === 'rejected' ? String(oimRes.reason) : `HTTP ${oimRes.value.status}`,
    };
  }

  // 2. Nominatim global addresses, streets, cities, states, countries
  if (nomRes.status === 'fulfilled' && nomRes.value.ok) {
    try {
      const hits = (await nomRes.value.json()) as NominatimHit[];
      let count = 0;
      for (const hit of Array.isArray(hits) ? hits : []) {
        const lat = Number(hit.lat);
        const lon = Number(hit.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const { category, label } = classifyNominatimCategory(hit);
        const title = (
          hit.name ||
          hit.address?.road ||
          hit.address?.city ||
          hit.address?.state ||
          hit.address?.country ||
          hit.display_name?.split(',')[0] ||
          'Local'
        ).trim();
        const subtitle = (hit.display_name ?? '').trim();
        const score = computeSmartMatchScore(q, title, subtitle, category === 'street' ? 6 : 4);
        collected.push({
          id: `nom-${hit.place_id ?? count}`,
          provider: 'nominatim',
          category,
          categoryLabel: label,
          title,
          subtitle,
          countryCode: hit.address?.country_code?.toUpperCase(),
          lat,
          lon,
          zoom: resolveSmartZoom(category, hit.addresstype ?? hit.type),
          score,
          sourceRef: 'nominatim.openstreetmap.org',
        });
        count += 1;
      }
      providers.nominatim = { ok: true, count };
    } catch (err) {
      providers.nominatim = {
        ok: false,
        count: 0,
        error: err instanceof Error ? err.message : 'Parse error',
      };
    }
  } else {
    providers.nominatim = {
      ok: false,
      count: 0,
      error: nomRes.status === 'rejected' ? String(nomRes.reason) : `HTTP ${nomRes.value.status}`,
    };
  }

  // 3. Photon (Komoot) fast typo-tolerant global prefix search
  if (photonRes.status === 'fulfilled' && photonRes.value.ok) {
    try {
      const json = (await photonRes.value.json()) as { features?: PhotonFeature[] };
      let count = 0;
      for (const f of json.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const [lon, lat] = coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const p = f.properties ?? {};
        const { category, label } = classifyPhotonCategory(p.type, p.osm_value);
        const title = (
          p.name ||
          [p.street, p.housenumber].filter(Boolean).join(', ') ||
          p.city ||
          p.country ||
          'Local'
        ).trim();
        const subtitle = [p.district, p.city, p.state, p.country].filter(Boolean).join(', ');
        const score = computeSmartMatchScore(q, title, subtitle, 3);
        collected.push({
          id: `pho-${p.osm_id ?? count}-${lat.toFixed(3)}`,
          provider: 'photon',
          category,
          categoryLabel: label,
          title,
          subtitle,
          countryCode: p.countrycode?.toUpperCase(),
          lat,
          lon,
          zoom: resolveSmartZoom(category, p.type ?? p.osm_value),
          score,
          sourceRef: 'photon.komoot.io',
        });
        count += 1;
      }
      providers.photon = { ok: true, count };
    } catch (err) {
      providers.photon = {
        ok: false,
        count: 0,
        error: err instanceof Error ? err.message : 'Parse error',
      };
    }
  } else {
    providers.photon = {
      ok: false,
      count: 0,
      error:
        photonRes.status === 'rejected'
          ? String(photonRes.reason)
          : `HTTP ${photonRes.value.status}`,
    };
  }

  return {
    query: q,
    results: rankAndDeduplicateSearchResults(collected, limit),
    providers,
    fetchedAt,
  };
}
