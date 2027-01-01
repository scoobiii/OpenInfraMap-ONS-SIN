import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCanonicalSha256Hex,
  computeOnsSolarCapacity,
  computeVucSummary,
  parseUserAssetCsvToGeoJson,
  validateOimCatalogCompleteness,
} from './vucValidator.ts';

test('validateOimCatalogCompleteness covers all 6 sources and required OIM infrastructure layers', () => {
  const result = validateOimCatalogCompleteness();
  assert.equal(result.ok, true);
  assert.equal(result.sourceCount, 6);
  assert.ok(result.declaredLayerCount >= 25);
  assert.equal(result.missingSources.length, 0);
});

test('computeOnsSolarCapacity separates active UFV units from deactivated and non-solar units', () => {
  const sampleCsv = [
    'id_subsistema;id_estado;nom_usina;nom_tipousina;nom_combustivel;val_potenciaefetiva;dat_desativacao;nom_municipio',
    'NE;BA;UFV BOM JESUS;FOTOVOLTAICA;SOL;120,5;;Bom Jesus da Lapa',
    'SE;MG;UFV PIRAPORA;UFV;SOL;85,3;;Pirapora',
    'NE;CE;UFV ANTIGA;FOTOVOLTAICA;SOL;40,0;2023-05-01;Fortaleza',
    'SE;SP;UHE ILHA SOLTEIRA;HIDROELETRICA;HIDRAULICA;3444,0;;Ilha Solteira',
  ].join('\n');

  const report = computeOnsSolarCapacity(sampleCsv);
  assert.equal(report.totalUnits, 3);
  assert.equal(report.ufvUnits, 2);
  assert.equal(report.ufvMw, 205.8);
  assert.equal(report.byState[0]?.uf, 'BA');
  assert.equal(report.bySubsystem.length, 2);
});

test('parseUserAssetCsvToGeoJson parses semicolon PT-BR CSV and rejects invalid coordinates', () => {
  const csv = [
    'Nome;Potencia_kW;Latitude;Longitude',
    'Usina Telhado A;15,5;-23,5505;-46,6333',
    'Coordenada Zero;5,0;0;0',
    'Fora da Faixa;10,0;190,0;-45,0',
    'Usina Telhado B;25,0;-19,9167;-43,9345',
  ].join('\n');

  const parsed = parseUserAssetCsvToGeoJson(csv);
  assert.equal(parsed.importedCount, 2);
  assert.equal(parsed.skippedCount, 2);
  assert.equal(parsed.truncated, false);
  assert.deepEqual(parsed.featureCollection.features[0]?.geometry.coordinates, [-46.6333, -23.5505]);
});

test('parseUserAssetCsvToGeoJson throws explicitly if lat/lon columns are missing', () => {
  assert.throws(
    () => parseUserAssetCsvToGeoJson('Nome;Potencia\nSolar A;100'),
    /latitude\/longitude/i
  );
});

test('computeVucSummary returns VUC_PASS only when every single check passes', () => {
  const passAll = computeVucSummary([
    {
      id: 'a',
      group: 'openinframap',
      label: 'Power',
      endpoint: 'https://openinframap.org',
      status: 'PASS',
      httpStatus: 200,
      measuredValue: 'OK',
      latencyMs: 10,
      detail: 'ok',
    },
  ]);
  assert.equal(passAll.verdict, 'VUC_PASS');
  assert.equal(passAll.coveragePct, 100);

  const blocked = computeVucSummary([
    {
      id: 'a',
      group: 'openinframap',
      label: 'Power',
      endpoint: 'https://openinframap.org',
      status: 'PASS',
      httpStatus: 200,
      measuredValue: 'OK',
      latencyMs: 10,
      detail: 'ok',
    },
    {
      id: 'b',
      group: 'ons_apis',
      label: 'SINtegre',
      endpoint: 'https://integra.ons.org.br',
      status: 'BLOCKED_CREDENTIAL',
      httpStatus: 401,
      measuredValue: '0/9',
      latencyMs: null,
      detail: 'cred',
    },
  ]);
  assert.equal(blocked.verdict, 'VUC_REJECT');
  assert.equal(blocked.blockedCredentialChecks, 1);
  assert.equal(blocked.coveragePct, 50);
});

test('computeCanonicalSha256Hex produces identical hash regardless of key order', async () => {
  const h1 = await computeCanonicalSha256Hex({ b: 2, a: 1, nested: { z: true, x: 'ok' } });
  const h2 = await computeCanonicalSha256Hex({ nested: { x: 'ok', z: true }, a: 1, b: 2 });
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});
