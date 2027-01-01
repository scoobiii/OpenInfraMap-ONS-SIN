import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicAssetDocId,
  sanitizeApiHistoryPayload,
  sanitizeArea,
  sanitizeDays,
  sanitizeLayerPrefs,
  sanitizeSavedAssetPayload,
  sanitizeSearchHistoryPayload,
  sanitizeTab,
  sanitizeVoltageFilter,
} from './sessionValidation';

test('session enum sanitizers clamp unknown values safely', () => {
  assert.equal(sanitizeTab('apis'), 'apis');
  assert.equal(sanitizeTab('invalid_tab'), 'map');
  assert.equal(sanitizeArea('NE'), 'NE');
  assert.equal(sanitizeArea('XX'), 'SECO');
  assert.equal(sanitizeDays(14), 14);
  assert.equal(sanitizeDays(99), 7);
  assert.equal(sanitizeVoltageFilter('hvdc'), 'hvdc');
  assert.equal(sanitizeVoltageFilter('999'), 'all');
});

test('sanitizeLayerPrefs keeps only allowlisted boolean keys', () => {
  const prefs = sanitizeLayerPrefs({
    ons0: true,
    oimPower: false,
    // @ts-expect-error testing runtime key rejection
    secretPassword: 'oops',
  });
  assert.deepEqual(prefs, { ons0: true, oimPower: false });
});

test('sanitizeApiHistoryPayload rejects unknown API slug and truncates long messages', () => {
  assert.throws(() =>
    sanitizeApiHistoryPayload({
      ownerId: 'uid_123',
      apiSlug: 'UnknownApi',
      accessMode: 'public_live',
      ok: true,
      httpStatus: 200,
      code: 'LIVE_PUBLIC_OK',
      latencyMs: 120,
      recordCount: 10,
      sourceUrl: 'https://apicarga.ons.org.br',
      message: 'ok',
    })
  );

  const safe = sanitizeApiHistoryPayload({
    ownerId: 'uid_123',
    apiSlug: 'DESSEM',
    accessMode: 'sintegre_auth',
    ok: false,
    httpStatus: 401,
    code: 'SINTEGRE_CREDENTIALS_REQUIRED',
    latencyMs: 5,
    recordCount: null,
    sourceUrl: 'https://integra.ons.org.br/dessem',
    message: 'x'.repeat(800),
  });
  assert.equal(safe.message.length, 400);
  assert.equal(safe.recordCount, null);
});

test('sanitizeSavedAssetPayload and buildDeterministicAssetDocId validate and normalize IDs', () => {
  const saved = sanitizeSavedAssetPayload({
    ownerId: 'uid_abc',
    sourceLabel: 'ONS SINmaps · HVDC',
    title: 'CC 600 kV Porto Velho / Araraquara 2',
    equipmentCode: 'ROCPV-6ARA21SP',
    voltageKv: 600,
  });
  assert.equal(saved.voltageKv, 600);
  assert.equal(
    buildDeterministicAssetDocId(saved.title, saved.equipmentCode),
    'rocpv_6ara21sp'
  );

  const search = sanitizeSearchHistoryPayload({
    ownerId: 'uid_abc',
    scope: 'ckan',
    query: 'transmissao',
    resultCount: 6,
  });
  assert.equal(search.resultCount, 6);
});
