import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSmartMatchScore,
  expandSearchAbbreviations,
  levenshteinDistance,
  normalizeSearchText,
  rankAndDeduplicateSearchResults,
  resolveSmartZoom,
  type SmartSearchResult,
} from './smartSearch.ts';

test('normalizeSearchText and expandSearchAbbreviations handle PT-BR accents and street/grid abbreviations', () => {
  assert.equal(normalizeSearchText('São Paulo — Av. Paulista!'), 'sao paulo av paulista');
  assert.equal(expandSearchAbbreviations('Av. Paulista, SP'), 'avenida paulista sao paulo');
  assert.equal(expandSearchAbbreviations('SE Itatiba 500kV'), 'subestacao itatiba 500kv');
});

test('levenshteinDistance and computeSmartMatchScore tolerate typos beyond plain substring search', () => {
  assert.equal(levenshteinDistance('paulista', 'paulsta'), 1);
  const scoreTypo = computeSmartMatchScore('av paulsta sp', 'Avenida Paulista', 'São Paulo, Brasil');
  const scoreUnrelated = computeSmartMatchScore('av paulsta sp', 'Tóquio', 'Japão');
  assert.ok(scoreTypo >= 65, `Expected typo match >= 65, got ${scoreTypo}`);
  assert.ok(scoreTypo > scoreUnrelated + 40);
});

test('resolveSmartZoom selects sensible zooms per street, substation, city, and country', () => {
  assert.equal(resolveSmartZoom('street', 'road'), 16);
  assert.equal(resolveSmartZoom('ons_substation'), 13);
  assert.equal(resolveSmartZoom('place', 'city'), 11);
  assert.equal(resolveSmartZoom('place', 'country'), 4.5);
});

test('rankAndDeduplicateSearchResults merges nearby duplicates and preserves highest score', () => {
  const items: SmartSearchResult[] = [
    {
      id: '1',
      provider: 'photon',
      category: 'place',
      categoryLabel: 'Cidade',
      title: 'São Paulo',
      subtitle: 'Brasil',
      lat: -23.5505,
      lon: -46.6333,
      zoom: 11,
      score: 80,
    },
    {
      id: '2',
      provider: 'nominatim',
      category: 'place',
      categoryLabel: 'Cidade',
      title: 'Sao Paulo',
      subtitle: 'SP, Brasil',
      lat: -23.551,
      lon: -46.634,
      zoom: 11,
      score: 95,
    },
    {
      id: '3',
      provider: 'oim',
      category: 'oim_asset',
      categoryLabel: 'Usina OIM',
      title: 'Itaipú',
      subtitle: 'Paraguai / Brasil',
      lat: -25.408,
      lon: -54.588,
      zoom: 13,
      score: 90,
    },
  ];
  const deduped = rankAndDeduplicateSearchResults(items, 10);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0]?.id, '2');
  assert.equal(deduped[1]?.id, '3');
});
