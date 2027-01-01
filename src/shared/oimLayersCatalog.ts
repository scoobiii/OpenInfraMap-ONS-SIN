export type OimSourceId =
  | 'power'
  | 'solar_heatmap'
  | 'telecoms'
  | 'petroleum'
  | 'water'
  | 'other_pipeline';

export interface OimSourceSpec {
  id: OimSourceId;
  label: string;
  tileUrlTemplate: string;
  probeTilePath: string;
  expectedLayers: string[];
  description: string;
}

export interface OimLegendItem {
  label: string;
  color: string;
  shape: 'line' | 'dashed' | 'circle' | 'square' | 'swatch';
  note?: string;
}

export interface OimLegendGroup {
  id: string;
  title: string;
  sourceId: OimSourceId | 'ons_sin' | 'raster';
  items: OimLegendItem[];
}

export interface OimImplementationGap {
  component: string;
  upstreamRepo: string;
  status: 'live_proxy' | 'implemented_client' | 'external_only';
  detail: string;
}

export const OIM_BLACK_MARBLE_URL =
  'https://openinframap.org/black-marble-2024/{z}/{x}/{y}.webp';

export const OIM_TYPEAHEAD_URL = 'https://openinframap.org/search/typeahead';

export const ONS_CAPACIDADE_GERACAO_URL =
  'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/capacidade-geracao/CAPACIDADE_GERACAO.csv';

export const ANEEL_MMGD_ZIP_URL =
  'https://dadosabertos.aneel.gov.br/dataset/5e0fafd2-21b9-4d5b-b622-40438d40aba2/resource/b1bd71e7-d0ad-4214-9053-cbd58e9564a7/download/empreendimento-geracao-distribuida.zip';

/**
 * Exact official OpenInfraMap hex palette extracted from live openinframap.org style bundle.
 */
export const OIM_COLORS = {
  // Power voltages
  voltageUnknown: '#7A7A85',
  voltage10: '#6E97B8',
  voltage25: '#55B555',
  voltage52: '#B59F10',
  voltage132: '#B55D00',
  voltage220: '#C73030',
  voltage310: '#B54EB2',
  voltage550: '#00C1CF',
  voltageHvdc: '#4E01B5',
  traction: '#A8B596',
  plantFill: '#3b82f6',
  solarHeatmapLow: '#261408',
  solarHeatmapMid: '#d97706',
  solarHeatmapHigh: '#fde047',

  // Petroleum & Gas
  gasTransmission700: '#8A3976',
  gasHigh: '#E65757',
  gasIntermediate: '#EA972D',
  gasLow: '#ECCD25',
  gasOther: '#BFBC6B',
  oil: '#6B6B6B',
  intermediate: '#78CC9E',
  fuel: '#CC9F83',
  hydrogen: '#CC78AB',

  // Telecoms
  telecomLine: '#61637A',
  dataCenter: '#7D59AB',

  // Water & Wastewater
  waterFresh: '#7B7CBA',
  waterHot: '#AD4C4C',
  waterSteam: '#7BBAAC',
  wastewater: '#BAA87B',
  reservoir: '#3A85D9',

  // Other pipelines
  oxygen: '#61F4FF',
  carbonDioxide: '#7885CC',
  nitrogen: '#5F1385',
  beer: '#BA7449',
  otherPipeline: '#FCB512',
} as const;

export const OIM_VECTOR_SOURCES: OimSourceSpec[] = [
  {
    id: 'power',
    label: 'OIM · Energia Elétrica (OSM)',
    tileUrlTemplate: 'https://openinframap.org/map/power/{z}/{x}/{y}.pbf',
    probeTilePath: '4/6/8.pbf',
    expectedLayers: [
      'power_line',
      'power_tower',
      'power_substation',
      'power_substation_point',
      'power_plant',
      'power_plant_point',
      'power_generator',
      'power_generator_area',
      'power_compensator',
      'power_switch',
      'power_portal_way',
      'issues',
    ],
    description:
      'Linhas de transmissão/distribuição, torres, subestações, usinas, geradores, compensadores, chaves e alertas de QA.',
  },
  {
    id: 'solar_heatmap',
    label: 'OIM · Solar Fotovoltaica (Heatmap OSM)',
    tileUrlTemplate: 'https://openinframap.org/map/solar_heatmap/{z}/{x}/{y}.pbf',
    probeTilePath: '4/6/8.pbf',
    expectedLayers: ['power_heatmap_solar'],
    description:
      'Mapa de calor global de densidade solar fotovoltaica mapeada no OpenStreetMap (cobre parques e telhados além do ONS).',
  },
  {
    id: 'telecoms',
    label: 'OIM · Telecomunicações',
    tileUrlTemplate: 'https://openinframap.org/map/telecoms/{z}/{x}/{y}.pbf',
    probeTilePath: '4/6/8.pbf',
    expectedLayers: ['telecoms_communication_line', 'telecoms_data_center'],
    description: 'Backbones de fibra óptica, cabos submarinos e data centers globais.',
  },
  {
    id: 'petroleum',
    label: 'OIM · Petróleo e Gás',
    tileUrlTemplate: 'https://openinframap.org/map/petroleum/{z}/{x}/{y}.pbf',
    // Central Europe populated tile so probe measures real geometry (South Atlantic 4/6/8 is empty)
    probeTilePath: '4/8/5.pbf',
    expectedLayers: ['petroleum_pipeline', 'petroleum_site', 'petroleum_well'],
    description:
      'Gasodutos (por pressão), oleodutos, combustíveis, hidrogênio, poços e instalações petrolíferas.',
  },
  {
    id: 'water',
    label: 'OIM · Água e Esgoto',
    tileUrlTemplate: 'https://openinframap.org/map/water/{z}/{x}/{y}.pbf',
    probeTilePath: '4/6/8.pbf',
    expectedLayers: [
      'water_pipeline',
      'pressurised_waterway',
      'pumping_station_polygon',
      'wastewater_plant_polygon',
      'water_reservoir',
      'water_reservoir_point',
      'water_treatment_plant_polygon',
      'water_well',
    ],
    description:
      'Adutoras, canais pressurizados, reservatórios, ETAs, ETEs, elevatórias e poços de água.',
  },
  {
    id: 'other_pipeline',
    label: 'OIM · Outros Dutos (O₂, CO₂, N₂, Cerveja)',
    tileUrlTemplate: 'https://openinframap.org/map/other_pipeline/{z}/{x}/{y}.pbf',
    // Central Europe populated tile (Benelux/DE O2/CO2/N2/beer pipelines)
    probeTilePath: '4/8/5.pbf',
    expectedLayers: ['other_pipeline'],
    description: 'Dutos industriais de oxigênio, CO₂, nitrogênio, cerveja e outras substâncias.',
  },
];

export const OIM_LEGEND_GROUPS: OimLegendGroup[] = [
  {
    id: 'power',
    title: 'Energia Elétrica (Tensão Nominal)',
    sourceId: 'power',
    items: [
      { label: 'Desconhecido / < 10 kV', color: OIM_COLORS.voltageUnknown, shape: 'line' },
      { label: '10 – 24 kV', color: OIM_COLORS.voltage10, shape: 'line' },
      { label: '25 – 51 kV', color: OIM_COLORS.voltage25, shape: 'line' },
      { label: '52 – 131 kV', color: OIM_COLORS.voltage52, shape: 'line' },
      { label: '132 – 219 kV', color: OIM_COLORS.voltage132, shape: 'line' },
      { label: '220 – 309 kV', color: OIM_COLORS.voltage220, shape: 'line' },
      { label: '310 – 549 kV', color: OIM_COLORS.voltage310, shape: 'line' },
      { label: '≥ 550 kV (EHV/UHV)', color: OIM_COLORS.voltage550, shape: 'line' },
      { label: 'HVDC (Corrente Contínua)', color: OIM_COLORS.voltageHvdc, shape: 'line' },
      { label: 'Tração Ferroviária', color: OIM_COLORS.traction, shape: 'dashed' },
      { label: 'Subestação / Usina / Gerador', color: OIM_COLORS.plantFill, shape: 'circle' },
    ],
  },
  {
    id: 'solar',
    title: 'Solar Fotovoltaica (Além do ONS)',
    sourceId: 'solar_heatmap',
    items: [
      {
        label: 'Densidade baixa (OSM)',
        color: OIM_COLORS.solarHeatmapLow,
        shape: 'swatch',
      },
      {
        label: 'Densidade moderada (OSM)',
        color: OIM_COLORS.solarHeatmapMid,
        shape: 'swatch',
      },
      {
        label: 'Alta densidade de parques/telhados FV',
        color: OIM_COLORS.solarHeatmapHigh,
        shape: 'swatch',
      },
      {
        label: 'Camada do usuário (CSV / GeoJSON)',
        color: '#22d3ee',
        shape: 'circle',
        note: 'Ex.: extratos ANEEL MMGD importados localmente',
      },
    ],
  },
  {
    id: 'telecoms',
    title: 'Telecomunicações',
    sourceId: 'telecoms',
    items: [
      { label: 'Cabo de fibra / comunicação', color: OIM_COLORS.telecomLine, shape: 'line' },
      { label: 'Data center', color: OIM_COLORS.dataCenter, shape: 'square' },
    ],
  },
  {
    id: 'petroleum',
    title: 'Petróleo e Gás',
    sourceId: 'petroleum',
    items: [
      { label: 'Gasoduto transmissão (≥ 700 mm)', color: OIM_COLORS.gasTransmission700, shape: 'line' },
      { label: 'Gás alta pressão', color: OIM_COLORS.gasHigh, shape: 'line' },
      { label: 'Gás média pressão', color: OIM_COLORS.gasIntermediate, shape: 'line' },
      { label: 'Gás baixa pressão', color: OIM_COLORS.gasLow, shape: 'line' },
      { label: 'Gás (outras classes)', color: OIM_COLORS.gasOther, shape: 'line' },
      { label: 'Petróleo bruto (óleo)', color: OIM_COLORS.oil, shape: 'line' },
      { label: 'Produtos intermediários', color: OIM_COLORS.intermediate, shape: 'line' },
      { label: 'Combustível refinado', color: OIM_COLORS.fuel, shape: 'line' },
      { label: 'Hidrogênio (H₂)', color: OIM_COLORS.hydrogen, shape: 'line' },
    ],
  },
  {
    id: 'water',
    title: 'Água e Esgoto',
    sourceId: 'water',
    items: [
      { label: 'Água tratada / doce', color: OIM_COLORS.waterFresh, shape: 'line' },
      { label: 'Água quente / geotérmica', color: OIM_COLORS.waterHot, shape: 'line' },
      { label: 'Vapor', color: OIM_COLORS.waterSteam, shape: 'line' },
      { label: 'Esgoto / águas residuais', color: OIM_COLORS.wastewater, shape: 'line' },
      { label: 'Reservatório / ETA / ETE', color: OIM_COLORS.reservoir, shape: 'square' },
    ],
  },
  {
    id: 'other_pipeline',
    title: 'Outros Dutos Industriais',
    sourceId: 'other_pipeline',
    items: [
      { label: 'Oxigênio (O₂)', color: OIM_COLORS.oxygen, shape: 'line' },
      { label: 'Dióxido de carbono (CO₂)', color: OIM_COLORS.carbonDioxide, shape: 'line' },
      { label: 'Nitrogênio (N₂)', color: OIM_COLORS.nitrogen, shape: 'line' },
      { label: 'Cerveja', color: OIM_COLORS.beer, shape: 'line' },
      { label: 'Outras substâncias', color: OIM_COLORS.otherPipeline, shape: 'line' },
    ],
  },
  {
    id: 'raster',
    title: 'Base Noturna Global',
    sourceId: 'raster',
    items: [
      {
        label: 'NASA Black Marble 2024',
        color: '#facc15',
        shape: 'swatch',
        note: 'Camada raster de luzes noturnas servida pelo OpenInfraMap',
      },
    ],
  },
];

export const OIM_IMPLEMENTATION_GAPS: OimImplementationGap[] = [
  {
    component: '6 fontes vetoriais PBF + NASA Black Marble 2024',
    upstreamRepo: 'open-infrastructure-map/openinframap',
    status: 'live_proxy',
    detail:
      'Transmitidas ao vivo dos endpoints oficiais openinframap.org/map/{fonte}/{z}/{x}/{y}.pbf (não hospedamos cópia local PostGIS planet).',
  },
  {
    component: 'Globo 3D nativo, Legenda PT-BR completa e Inspetor OSM',
    upstreamRepo: 'open-infrastructure-map/openinframap',
    status: 'implemented_client',
    detail:
      'MapLibre GL com projeção globe, sky/atmosfera, rail lateral de controles, paleta oficial exata e inspeção de tags ao clicar em qualquer feição.',
  },
  {
    component: 'Busca Inteligente Global (lugares, ruas, ativos)',
    upstreamRepo: 'open-infrastructure-map/openinframap + Nominatim + Photon',
    status: 'live_proxy',
    detail:
      'Proxy combinado /api/search/smart unindo OpenInfraMap Typeahead, Nominatim OSM e Photon (Komoot) com normalização, tolerância a erros de digitação e deduplicação.',
  },
  {
    component: 'Pipeline planetário PostGIS + imposm3 + Tegola self-hosted',
    upstreamRepo: 'open-infrastructure-map/openinframap-imposm3',
    status: 'external_only',
    detail:
      'Exige ~100 GB+ de disco (planet.osm.pbf + PostgreSQL/PostGIS + Tegola Go + sprites/Osmose QA). Mantido como deploy externo opcional.',
  },
  {
    component: 'Estações de geração distribuída (milhões de UCs ANEEL MMGD)',
    upstreamRepo: 'dadosabertos.aneel.gov.br',
    status: 'live_proxy',
    detail:
      'O ZIP oficial ANEEL excede o timeout em sandboxes cloud. O app suporta importação local CSV/GeoJSON (até 10.000 pontos por camada) sem simular contagens.',
  },
];
