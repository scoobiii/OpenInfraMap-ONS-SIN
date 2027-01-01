export type ApiAccessMode = 'public_live' | 'sintegre_auth';

export interface OnsApiDescriptor {
  slug: string;
  name: string;
  environment: 'production';
  spec: 'OpenAPI';
  description: string;
  tags: readonly string[];
  accessMode: ApiAccessMode;
  gatewayPath: string;
  publicEquivalent?: string;
  publicSourceUrl?: string;
  docsUrl: string;
  sintegreConfigured?: boolean;
}

export interface SinmapsLayerDescriptor {
  id: 0 | 1 | 2 | 3;
  key: 'usinas' | 'subestacoes' | 'linhas_ac' | 'linhas_hvdc';
  label: string;
  geometryType: 'Point' | 'LineString';
  defaultVisible: boolean;
  sourceUrl: string;
}

export interface SindatTableDescriptor {
  id: number;
  label: string;
  category: string;
}

export interface OpenInfraMapRepoDescriptor {
  name: string;
  url: string;
  cloneCmd: string;
  status: 'active' | 'archived' | 'upstream';
  role: string;
  forkRecommended: boolean;
}

export interface OnsCargaPoint {
  cod_areacarga: string;
  dat_referencia: string;
  din_referenciautc: string;
  din_atualizacao?: string;
  val_cargaglobal?: number;
  val_cargaglobalprogramada?: number;
}

export interface OnsBalancePoint {
  id_subsistema: string;
  nom_subsistema: string;
  din_instante: string;
  val_gerhidraulica: number;
  val_gertermica: number;
  val_gereolica: number;
  val_gersolar: number;
  val_carga: number;
  val_intercambio: number;
}

export interface OnsEarPoint {
  id_subsistema: string;
  nom_subsistema: string;
  ear_data: string;
  ear_max_subsistema: number;
  ear_verif_subsistema_mwmes: number;
  ear_verif_subsistema_percentual: number;
}

export interface OnsReservoirProperties {
  res_id: string;
  nom_reservatorio: string;
  tip_reservatorio: string;
  nom_usina: string;
  id_subsistema: string;
  nom_subsistema: string;
  nom_bacia: string;
  nom_rio: string;
  nom_ree: string;
  val_cotamaxima: number | null;
  val_cotaminima: number | null;
  val_volutiltot: number | null;
}

export interface OnsApiProbeResult {
  slug: string;
  ok: boolean;
  status: number;
  code:
    | 'LIVE_PUBLIC_OK'
    | 'SINTEGRE_OK'
    | 'SINTEGRE_CREDENTIALS_REQUIRED'
    | 'UPSTREAM_ERROR'
    | 'UPSTREAM_TIMEOUT';
  sourceUrl: string;
  fetchedAt: string;
  latencyMs: number;
  recordCount: number | null;
  message: string;
  sample: unknown;
}

export const ONS_SUBSYSTEM_AREAS = [
  { code: 'SECO', id: 'SE', label: 'Sudeste / Centro-Oeste' },
  { code: 'S', id: 'S', label: 'Sul' },
  { code: 'NE', id: 'NE', label: 'Nordeste' },
  { code: 'N', id: 'N', label: 'Norte' },
] as const;

export const SINDAT_BASE_URL =
  'https://sig.ons.org.br/server/rest/services/SINDAT';

export const SINMAPS_LAYERS: readonly SinmapsLayerDescriptor[] = [
  {
    id: 2,
    key: 'linhas_ac',
    label: 'Linhas de Transmissão (CA)',
    geometryType: 'LineString',
    defaultVisible: true,
    sourceUrl: `${SINDAT_BASE_URL}/MAP_FT/FeatureServer/2`,
  },
  {
    id: 3,
    key: 'linhas_hvdc',
    label: 'Linhas de Corrente Contínua (HVDC)',
    geometryType: 'LineString',
    defaultVisible: true,
    sourceUrl: `${SINDAT_BASE_URL}/MAP_FT/FeatureServer/3`,
  },
  {
    id: 1,
    key: 'subestacoes',
    label: 'Subestações',
    geometryType: 'Point',
    defaultVisible: true,
    sourceUrl: `${SINDAT_BASE_URL}/MAP_FT/FeatureServer/1`,
  },
  {
    id: 0,
    key: 'usinas',
    label: 'Usinas',
    geometryType: 'Point',
    defaultVisible: true,
    sourceUrl: `${SINDAT_BASE_URL}/MAP_FT/FeatureServer/0`,
  },
];

export const SINDAT_TABLES: readonly SindatTableDescriptor[] = [
  { id: 1, label: 'Banco de Capacitores', category: 'Reativos' },
  { id: 2, label: 'Capacitor Série', category: 'Compensação Série' },
  { id: 3, label: 'Compensador Reativo Estático Controlável', category: 'Reativos' },
  { id: 4, label: 'Compensador Síncrono', category: 'Reativos' },
  { id: 5, label: 'Ramal Linha', category: 'Transmissão' },
  { id: 6, label: 'Reator', category: 'Reativos' },
  { id: 7, label: 'Reator em Série', category: 'Compensação Série' },
  { id: 8, label: 'Transformador de 2 Enrolamentos', category: 'Transformação' },
  { id: 9, label: 'Transformador de 3 Enrolamentos', category: 'Transformação' },
  { id: 10, label: 'Unidade Geradora', category: 'Geração' },
];

export const RESTRICTED_ARCGIS_FOLDERS = [
  'BDIT',
  'Integrador_PRD',
  'PUBLIC',
  'SINMapSGBDIT_PRD',
] as const;

export const ONS_API_CATALOG: readonly OnsApiDescriptor[] = [
  {
    slug: 'ApurTransmissao',
    name: 'ApurTransmissao',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Dados da apuração da transmissão.',
    tags: ['apuracao', 'tranmissao', 'credito', 'debito', 'avc', 'avd'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/apuracao-transmissao',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'Carga',
    name: 'Carga',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Programação diária - Carga Global.',
    tags: ['carga', 'global', 'programacao', 'diaria', 'api'],
    accessMode: 'public_live',
    gatewayPath: '/carga',
    publicEquivalent: '/api/ons/carga',
    publicSourceUrl: 'https://apicarga.ons.org.br/prd/cargaverificada',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'DESSEM',
    name: 'DESSEM',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'API para Integração com o DESSEM',
    tags: ['dessem', 'api'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/dessem',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'EnergiaAgora',
    name: 'EnergiaAgora',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Dados de energia em tempo real e balanço por subsistema.',
    tags: ['carga', 'global', 'programacao', 'diaria', 'api'],
    accessMode: 'public_live',
    gatewayPath: '/energia-agora',
    publicEquivalent: '/api/ons/energia-agora',
    publicSourceUrl:
      'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/balanco_energia_subsistema_ho/BALANCO_ENERGIA_SUBSISTEMA_2026.csv',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'Hidrologia',
    name: 'Hidrologia',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'API que fornece dados hidrológicos.',
    tags: [
      'hidrologia',
      'hidrologicas',
      'precipitacao',
      'reservatorio',
      'defluencia',
      'vazao',
      'jusante',
    ],
    accessMode: 'public_live',
    gatewayPath: '/hidrologia',
    publicEquivalent: '/api/ons/hidrologia',
    publicSourceUrl:
      'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_2026.csv',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'Nexus',
    name: 'Nexus',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Dados da apuração da transmissão.',
    tags: ['apuracao', 'tranmissao', 'credito', 'debito', 'avc', 'avd'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/nexus',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'Operacao',
    name: 'Operacao',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'APIs do Sinapse.',
    tags: ['operacao', 'sinapse', 'solicitacoes', 'acessos'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/operacao',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'PDP',
    name: 'PDP',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'API para Programação Diária da Produção.',
    tags: [
      'programacao',
      'diaria',
      'api',
      'balanco',
      'empresa',
      'usina',
      'usinas',
      'geracao',
      'proposta',
    ],
    accessMode: 'sintegre_auth',
    gatewayPath: '/pdp',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'ProcOpMPO',
    name: 'ProcOpMPO',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Procedimentos Operativos do MPO.',
    tags: ['rede', 'procedimento', 'operativo', 'site', 'mpo', 'api'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/procop-mpo',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'SGI-OP',
    name: 'SGI-OP',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'Sistema de Gestão de Intervenções.',
    tags: ['intervencao', 'sgi', 'api', 'sgi-op'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/sgi-op',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'SGPMR',
    name: 'SGPMR',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'API para integração com o SGPMR.',
    tags: ['sgpmr', 'obras', 'melhorias', 'reforcos', 'api', 'indicador'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/sgpmr',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
  {
    slug: 'Teleassistencia',
    name: 'Teleassistencia',
    environment: 'production',
    spec: 'OpenAPI',
    description: 'API para integração com o Sistema de Teleassistência.',
    tags: ['teleassistencia', 'assistencia', 'api', 'indicador'],
    accessMode: 'sintegre_auth',
    gatewayPath: '/teleassistencia',
    docsUrl: 'https://portal-integra.ons.org.br/api-docs',
  },
];

export const OPENINFRAMAP_REPOS: readonly OpenInfraMapRepoDescriptor[] = [
  {
    name: 'openinframap/openinframap',
    url: 'https://github.com/openinframap/openinframap',
    cloneCmd: 'git clone https://github.com/openinframap/openinframap.git',
    status: 'active',
    role: 'Monorepo principal: frontend MapLibre GL JS, backend Starlette, schema Imposm e config Tegola.',
    forkRecommended: true,
  },
  {
    name: 'openinframap/imposm3-docker',
    url: 'https://github.com/openinframap/imposm3-docker',
    cloneCmd: 'git clone https://github.com/openinframap/imposm3-docker.git',
    status: 'active',
    role: 'Container Docker do Imposm 3 para ingestão e replicação contínua OSM → PostGIS.',
    forkRecommended: true,
  },
  {
    name: 'openinframap/black-marble',
    url: 'https://github.com/openinframap/black-marble',
    cloneCmd: 'git clone https://github.com/openinframap/black-marble.git',
    status: 'active',
    role: 'Scripts Python para gerar a camada raster de luzes noturnas.',
    forkRecommended: false,
  },
  {
    name: 'openinframap/josm-power-network-tools',
    url: 'https://github.com/openinframap/josm-power-network-tools',
    cloneCmd:
      'git clone https://github.com/openinframap/josm-power-network-tools.git',
    status: 'active',
    role: 'Plugin Java do JOSM para edição e validação de redes elétricas no OSM.',
    forkRecommended: false,
  },
  {
    name: 'omniscale/imposm3',
    url: 'https://github.com/omniscale/imposm3',
    cloneCmd: 'git clone https://github.com/omniscale/imposm3.git',
    status: 'upstream',
    role: 'Dependência upstream (Go): importador de arquivos .pbf/diffs do OpenStreetMap.',
    forkRecommended: false,
  },
  {
    name: 'go-spatial/tegola',
    url: 'https://github.com/go-spatial/tegola',
    cloneCmd: 'git clone https://github.com/go-spatial/tegola.git',
    status: 'upstream',
    role: 'Dependência upstream (Go): servidor de vector tiles MVT conectado ao PostGIS.',
    forkRecommended: false,
  },
  {
    name: 'maplibre/maplibre-gl-js',
    url: 'https://github.com/maplibre/maplibre-gl-js',
    cloneCmd: 'git clone https://github.com/maplibre/maplibre-gl-js.git',
    status: 'upstream',
    role: 'Dependência upstream (TypeScript): renderizador WebGL de mapas usado nesta aplicação.',
    forkRecommended: false,
  },
  {
    name: 'openinframap/web',
    url: 'https://github.com/openinframap/web',
    cloneCmd: 'git clone https://github.com/openinframap/web.git',
    status: 'archived',
    role: 'Frontend legado (arquivado em set/2021; consolidado em openinframap/openinframap).',
    forkRecommended: false,
  },
  {
    name: 'openinframap/web-backend',
    url: 'https://github.com/openinframap/web-backend',
    cloneCmd: 'git clone https://github.com/openinframap/web-backend.git',
    status: 'archived',
    role: 'Backend legado (arquivado em set/2021; consolidado em openinframap/openinframap).',
    forkRecommended: false,
  },
];
