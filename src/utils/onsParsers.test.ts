import assert from 'node:assert/strict';
import test from 'node:test';
import { ONS_API_CATALOG } from '../shared/onsCatalog';
import {
  aggregateSinLatestBalance,
  collectAllApiTags,
  filterOnsApis,
  getVoltageColor,
  getVoltageWidth,
  parseBalanceCsv,
  parseEarCsv,
  parseReservoirsCsv,
  parseSemicolonCsv,
} from './onsParsers';

test('parseSemicolonCsv handles BOM, CRLF, and quoted semicolons', () => {
  const raw =
    '\uFEFFa;b;c\r\n1;"hello;world";3\r\n4;"escaped ""quote""";6\r\n';
  const rows = parseSemicolonCsv(raw);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].b, 'hello;world');
  assert.equal(rows[1].b, 'escaped "quote"');
});

test('parseBalanceCsv parses numeric columns and limits tail hours', () => {
  const raw = [
    'id_subsistema;nom_subsistema;din_instante;val_gerhidraulica;val_gertermica;val_gereolica;val_gersolar;val_carga;val_intercambio',
    'SE;SUDESTE;2026-12-30 00:00:00;1000;200;50;0;1200;50',
    'S;SUL;2026-12-30 00:00:00;500;100;100;0;650;50',
    'SE;SUDESTE;2026-12-30 01:00:00;1100;250;60;10;1350;70',
    'S;SUL;2026-12-30 01:00:00;520;90;110;5;680;45',
  ].join('\n');

  const points = parseBalanceCsv(raw, 1);
  assert.equal(points.length, 2);
  assert.equal(points[0].din_instante, '2026-12-30 01:00:00');

  const agg = aggregateSinLatestBalance(points);
  assert.equal(agg.gerHidraulica, 1620);
  assert.equal(agg.gerTermica, 340);
  assert.equal(agg.gerEolica, 170);
  assert.equal(agg.gerSolar, 15);
  assert.equal(agg.cargaTotal, 2030);
  assert.equal(agg.gerTotal, 2145);
});

test('aggregateSinLatestBalance prefers official SIN row without double counting', () => {
  const raw = [
    'id_subsistema;nom_subsistema;din_instante;val_gerhidraulica;val_gertermica;val_gereolica;val_gersolar;val_carga;val_intercambio',
    'SE;SUDESTE;2026-12-29 23:00:00;38000;5000;200;0;58000;-14800',
    'S;SUL;2026-12-29 23:00:00;16000;1000;700;0;16000;1700',
    'NE;NORDESTE;2026-12-29 23:00:00;3400;500;22000;0;18500;7400',
    'N;NORTE;2026-12-29 23:00:00;11300;2500;300;0;10300;3800',
    'SIN;SISTEMA INTERLIGADO NACIONAL;2026-12-29 23:00:00;68700;9000;23200;0;102800;0',
  ].join('\n');

  const agg = aggregateSinLatestBalance(parseBalanceCsv(raw, 1));
  assert.equal(agg.cargaTotal, 102800);
  assert.equal(agg.gerTotal, 100900);
});

test('parseEarCsv parses subsystem EAR percentage series', () => {
  const raw = [
    'id_subsistema;nom_subsistema;ear_data;ear_max_subsistema;ear_verif_subsistema_mwmes;ear_verif_subsistema_percentual',
    'NE;NORDESTE;2026-12-29;51616.0;25808.0;50.0',
    'NE;NORDESTE;2026-12-30;51616.0;26000.0;50.37',
  ].join('\n');

  const rows = parseEarCsv(raw, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ear_verif_subsistema_percentual, 50.37);
});

test('parseReservoirsCsv keeps only valid Brazil WGS84 coordinates', () => {
  const raw = [
    'nom_reservatorio;tip_reservatorio;cod_resplanejamento;cod_posto;nom_usina;ceg;id_subsistema;nom_subsistema;nom_bacia;nom_rio;nom_ree;dat_entrada;val_cotamaxima;val_cotaminima;val_volmax;val_volmin;val_volutiltot;val_produtibilidadeespecifica;val_produtividade65volutil;val_tipoperda;val_perda;val_latitude;val_longitude;res_id',
    '14 DE JULHO;FIO DAGUA;99;284;14 DE JULHO;UHE;S;SUL;ANTAS;TAQUARI;SUL;2008-12-25;104;103;74;69;5.57;0.0089;0.29;m;0.74;-29.0694;-51.6752;JIUHQJ',
    'INVALID;FIO;1;1;X;UHE;N;NORTE;B;R;REE;;0;0;0;0;0;0;0;m;0;999;999;BAD1',
  ].join('\n');

  const fc = parseReservoirsCsv(raw);
  assert.equal(fc.features.length, 1);
  assert.deepEqual(fc.features[0].geometry.coordinates, [-51.6752, -29.0694]);
  assert.equal(fc.features[0].properties.res_id, 'JIUHQJ');
});

test('voltage color and width match OpenInfraMap conventions', () => {
  assert.equal(getVoltageColor(600, true), '#38bdf8');
  assert.equal(getVoltageColor(765, false), '#e11d48');
  assert.equal(getVoltageColor(500, false), '#f97316');
  assert.equal(getVoltageColor(345, false), '#facc15');
  assert.equal(getVoltageColor(230, false), '#4ade80');
  assert.equal(getVoltageColor(138, false), '#60a5fa');
  assert.equal(getVoltageWidth(500, false) > getVoltageWidth(230, false), true);
});

test('filterOnsApis handles search, tag, and accessMode filters across all 12 APIs', () => {
  assert.equal(ONS_API_CATALOG.length, 12);
  const live = filterOnsApis(ONS_API_CATALOG, '', '', 'public_live');
  assert.equal(live.length, 3);
  const restricted = filterOnsApis(ONS_API_CATALOG, '', '', 'sintegre_auth');
  assert.equal(restricted.length, 9);
  const byTag = filterOnsApis(ONS_API_CATALOG, '', 'dessem', 'all');
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0].slug, 'DESSEM');
  const tags = collectAllApiTags(ONS_API_CATALOG);
  assert.equal(tags.includes('api'), true);
});
