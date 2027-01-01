import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import {
  Map as MapLibreMap,
  Marker,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { User } from 'firebase/auth';
import {
  Bookmark,
  Check,
  Compass,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { VoltageFilterId } from '../lib/sessionValidation';
import { saveUserAsset } from '../lib/userSessionStore';
import {
  OIM_BLACK_MARBLE_URL,
  OIM_COLORS,
  OIM_LEGEND_GROUPS,
  OIM_VECTOR_SOURCES,
} from '../shared/oimLayersCatalog';
import {
  SINMAPS_LAYERS,
  type OnsBalancePoint,
  type OnsEarPoint,
  type OnsReservoirProperties,
} from '../shared/onsCatalog';
import {
  aggregateSinLatestBalance,
  formatKm,
  formatKv,
  formatMw,
  formatPct,
} from '../utils/onsParsers';
import {
  computeSmartMatchScore,
  rankAndDeduplicateSearchResults,
  resolveSmartZoom,
  type SmartSearchResult,
} from '../utils/smartSearch';
import { parseUserAssetCsvToGeoJson } from '../utils/vucValidator';

interface LayerSummary {
  id: number;
  key: string;
  label: string;
  count: number;
}

interface CustomLayerState {
  name: string;
  count: number;
  skipped: number;
  truncated: boolean;
  data: FeatureCollection<Point, Record<string, string | number | null>>;
}

interface SinMapViewProps {
  layerCounts: LayerSummary[];
  balanceSeries: OnsBalancePoint[];
  latestEar: OnsEarPoint[];
  reservoirsGeoJson: FeatureCollection<Point, OnsReservoirProperties> | null;
  onRefreshSummary: () => void;
  user: User | null;
  sessionLoaded?: boolean;
  initialVoltageFilter?: VoltageFilterId;
  initialLayerPrefs?: Record<string, boolean>;
  onPreferencesChange?: (
    patch: Partial<{ voltageFilter: VoltageFilterId; layerPrefs: Record<string, boolean> }>
  ) => void;
  onCustomLayerChange?: (summary: { name: string; count: number } | null) => void;
  onRequestSignIn?: () => void;
}

interface SelectedFeature {
  sourceLabel: string;
  title: string;
  subtitle: string;
  osmUrl?: string;
  properties: Record<string, unknown>;
}

const BRAZIL_CENTER: [number, number] = [-50.5, -14.5];
const BRAZIL_ZOOM = 3.8;
const BASEMAP_STYLE =
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const VOLTAGE_FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'hvdc', label: 'HVDC' },
  { id: '500', label: '500+' },
  { id: '230', label: '230+' },
  { id: 'low', label: '<230' },
] as const;

const PLANT_TYPE_COLORS: Record<string, string> = {
  UHE: '#38bdf8',
  PCH: '#7dd3fc',
  UTE: '#fb923c',
  EOL: '#34d399',
  UFV: '#facc15',
  UTN: '#f43f5e',
};

const OIM_POWER_COLOR_EXPR: ExpressionSpecification = [
  'case',
  ['any', ['==', ['get', 'frequency'], 0], ['==', ['get', 'frequency'], '0']],
  OIM_COLORS.voltageHvdc,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 550],
  OIM_COLORS.voltage550,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 310],
  OIM_COLORS.voltage310,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 220],
  OIM_COLORS.voltage220,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 132],
  OIM_COLORS.voltage132,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 52],
  OIM_COLORS.voltage52,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 25],
  OIM_COLORS.voltage25,
  ['>=', ['coalesce', ['to-number', ['get', 'voltage']], 0], 10],
  OIM_COLORS.voltage10,
  OIM_COLORS.voltageUnknown,
];

const OIM_PETROLEUM_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'substance'],
  'gas',
  OIM_COLORS.gasHigh,
  'oil',
  OIM_COLORS.oil,
  'fuel',
  OIM_COLORS.fuel,
  'hydrogen',
  OIM_COLORS.hydrogen,
  'condensate',
  OIM_COLORS.intermediate,
  'lpg',
  OIM_COLORS.intermediate,
  OIM_COLORS.gasOther,
];

const OIM_WATER_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'substance'],
  'water',
  OIM_COLORS.waterFresh,
  'hot_water',
  OIM_COLORS.waterHot,
  'steam',
  OIM_COLORS.waterSteam,
  'wastewater',
  OIM_COLORS.wastewater,
  'sewage',
  OIM_COLORS.wastewater,
  OIM_COLORS.waterFresh,
];

const OIM_OTHER_PIPELINE_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'substance'],
  'oxygen',
  OIM_COLORS.oxygen,
  'carbon_dioxide',
  OIM_COLORS.carbonDioxide,
  'nitrogen',
  OIM_COLORS.nitrogen,
  'beer',
  OIM_COLORS.beer,
  OIM_COLORS.otherPipeline,
];

function buildAcFilter(
  voltageFilter: VoltageFilterId,
  visible: boolean
): FilterSpecification {
  if (!visible) return ['==', ['get', 'OBJECTID'], -1];
  switch (voltageFilter) {
    case 'hvdc':
      return ['==', ['get', 'OBJECTID'], -1];
    case '500':
      return ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 500];
    case '230':
      return [
        'all',
        ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 230],
        ['<', ['coalesce', ['to-number', ['get', 'VN']], 0], 500],
      ];
    case 'low':
      return ['<', ['coalesce', ['to-number', ['get', 'VN']], 0], 230];
    default:
      return ['all'];
  }
}

function getOimSourceUrl(id: string): string {
  const src = OIM_VECTOR_SOURCES.find((s) => s.id === id);
  return src?.tileUrlTemplate ?? '';
}

function firstCoordOfFeature(f: Feature): [number, number] | null {
  const g = f.geometry;
  if (!g) return null;
  if (g.type === 'Point') return [g.coordinates[0], g.coordinates[1]];
  if (g.type === 'LineString' && g.coordinates.length > 0) {
    const mid = g.coordinates[Math.floor(g.coordinates.length / 2)];
    return [mid[0], mid[1]];
  }
  if (g.type === 'MultiLineString' && g.coordinates[0]?.length > 0) {
    const mid = g.coordinates[0][Math.floor(g.coordinates[0].length / 2)];
    return [mid[0], mid[1]];
  }
  return null;
}

const DEFAULT_LAYER_PREFS = {
  ons0: true,
  ons1: true,
  ons2: true,
  ons3: true,
  reservoirs: true,
  oimPower: true,
  oimSolar: true,
  oimTelecom: false,
  oimPetroleum: false,
  oimWater: false,
  oimOtherPipeline: false,
  oimBlackMarble: false,
  globeMode: true,
};

function safeSetVisibility(
  map: MapLibreMap,
  layerIds: string[],
  visible: boolean
) {
  const val = visible ? 'visible' : 'none';
  for (const id of layerIds) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', val);
    }
  }
}

export function SinMapView({
  layerCounts,
  balanceSeries,
  latestEar,
  reservoirsGeoJson,
  onRefreshSummary,
  user,
  sessionLoaded,
  initialVoltageFilter,
  initialLayerPrefs,
  onPreferencesChange,
  onCustomLayerChange,
  onRequestSignIn,
}: SinMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const searchMarkerRef = useRef<Marker | null>(null);
  const styleReadyRef = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [loadingLayers, setLoadingLayers] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [panelOpen, setPanelOpen] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [voltageFilter, setVoltageFilter] = useState<VoltageFilterId>(
    initialVoltageFilter ?? 'all'
  );
  const [layerPrefs, setLayerPrefs] = useState<typeof DEFAULT_LAYER_PREFS>(() => ({
    ...DEFAULT_LAYER_PREFS,
    ...(initialLayerPrefs ?? {}),
  }));

  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [savingAsset, setSavingAsset] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Loaded local SINmaps GeoJSON features for smart client search
  const [onsCollections, setOnsCollections] = useState<
    Partial<Record<0 | 1 | 2 | 3, FeatureCollection>>
  >({});

  // Custom user layer state (CSV / GeoJSON)
  const [customLayer, setCustomLayer] = useState<CustomLayerState | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Global Smart Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [remoteHits, setRemoteHits] = useState<SmartSearchResult[]>([]);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [providerStats, setProviderStats] = useState<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  // Firestore hydration guard so initial mount doesn't overwrite saved prefs
  const justHydratedRef = useRef(false);
  const lastSyncedPrefsRef = useRef('');

  useEffect(() => {
    if (!sessionLoaded) return;
    justHydratedRef.current = true;
    if (initialVoltageFilter) setVoltageFilter(initialVoltageFilter);
    if (initialLayerPrefs) {
      setLayerPrefs((prev) => ({ ...prev, ...initialLayerPrefs }));
    }
    lastSyncedPrefsRef.current = JSON.stringify({
      voltageFilter: initialVoltageFilter ?? voltageFilter,
      layerPrefs: { ...DEFAULT_LAYER_PREFS, ...(initialLayerPrefs ?? {}) },
    });
  }, [sessionLoaded, initialVoltageFilter, initialLayerPrefs]);

  useEffect(() => {
    if (!user || !onPreferencesChange || !sessionLoaded) return;
    if (justHydratedRef.current) {
      justHydratedRef.current = false;
      return;
    }
    const serialized = JSON.stringify({ voltageFilter, layerPrefs });
    if (serialized === lastSyncedPrefsRef.current) return;
    lastSyncedPrefsRef.current = serialized;
    onPreferencesChange({ voltageFilter, layerPrefs });
  }, [user, sessionLoaded, voltageFilter, layerPrefs, onPreferencesChange]);

  const latestSin = useMemo(
    () => aggregateSinLatestBalance(balanceSeries),
    [balanceSeries]
  );

  const weightedEarPct = useMemo(() => {
    if (!latestEar.length) return null;
    const totalMax = latestEar.reduce((s, r) => s + (r.ear_max_subsistema || 0), 0);
    if (totalMax <= 0) {
      return latestEar.reduce((s, r) => s + r.ear_verif_subsistema_percentual, 0) / latestEar.length;
    }
    return (
      latestEar.reduce(
        (s, r) => s + r.ear_verif_subsistema_percentual * (r.ear_max_subsistema || 0),
        0
      ) / totalMax
    );
  }, [latestEar]);

  const totalSinAssets = useMemo(
    () => layerCounts.reduce((sum, l) => sum + l.count, 0),
    [layerCounts]
  );

  const countByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of layerCounts) map.set(l.key, l.count);
    return map;
  }, [layerCounts]);

  // Helper to apply visibility & projection to MapLibre map
  const applyLayerState = useCallback(
    (map: MapLibreMap) => {
      if (!styleReadyRef.current) return;
      try {
        map.setProjection({ type: layerPrefs.globeMode ? 'globe' : 'mercator' });
        if (layerPrefs.globeMode && typeof map.setSky === 'function') {
          map.setSky({
            'sky-color': '#060a14',
            'horizon-color': '#0f2544',
            'fog-color': '#081121',
            'sky-horizon-blend': 0.55,
            'horizon-fog-blend': 0.45,
          });
        }
      } catch {
        // older WebGL fallback ignores sky options
      }

      if (map.getLayer('ons-ac-lines')) {
        map.setFilter('ons-ac-lines', buildAcFilter(voltageFilter, layerPrefs.ons2));
      }
      if (map.getLayer('ons-hvdc-lines')) {
        const showHvdc =
          layerPrefs.ons3 && (voltageFilter === 'all' || voltageFilter === 'hvdc');
        safeSetVisibility(map, ['ons-hvdc-lines'], showHvdc);
      }
      safeSetVisibility(map, ['ons-substations-layer'], layerPrefs.ons1);
      safeSetVisibility(map, ['ons-plants-layer'], layerPrefs.ons0);
      safeSetVisibility(map, ['ons-reservoirs-layer'], layerPrefs.reservoirs);

      safeSetVisibility(
        map,
        ['oim-power-line', 'oim-power-substation', 'oim-power-plant'],
        layerPrefs.oimPower
      );
      safeSetVisibility(map, ['oim-solar-heatmap'], layerPrefs.oimSolar);
      safeSetVisibility(
        map,
        ['oim-telecom-line', 'oim-telecom-dc'],
        layerPrefs.oimTelecom
      );
      safeSetVisibility(
        map,
        ['oim-petroleum-line', 'oim-petroleum-site'],
        layerPrefs.oimPetroleum
      );
      safeSetVisibility(
        map,
        ['oim-water-line', 'oim-water-reservoir'],
        layerPrefs.oimWater
      );
      safeSetVisibility(map, ['oim-other-pipeline-line'], layerPrefs.oimOtherPipeline);
      safeSetVisibility(map, ['oim-black-marble-layer'], layerPrefs.oimBlackMarble);
    },
    [layerPrefs, voltageFilter]
  );

  // Initialize MapLibre Globe + all 6 live OpenInfraMap vector tile sources
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    setWorkerUrl(maplibreWorkerUrl);

    const map = new MapLibreMap({
      container: containerRef.current,
      style: BASEMAP_STYLE,
      center: BRAZIL_CENTER,
      zoom: BRAZIL_ZOOM,
      pitch: 0,
      attributionControl: { compact: true },
      maxZoom: 18,
      minZoom: 1.3,
    });

    map.addControl(new ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
    mapRef.current = map;

    map.on('load', () => {
      styleReadyRef.current = true;

      // NASA Black Marble 2024 raster
      map.addSource('oim-black-marble', {
        type: 'raster',
        tiles: [OIM_BLACK_MARBLE_URL],
        tileSize: 256,
        maxzoom: 8,
        attribution: 'NASA Black Marble / OpenInfraMap',
      });
      map.addLayer({
        id: 'oim-black-marble-layer',
        type: 'raster',
        source: 'oim-black-marble',
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.72 },
      });

      // 1. OpenInfraMap Solar Heatmap (global OSM PV beyond ONS)
      map.addSource('oim-solar-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('solar_heatmap')],
        minzoom: 0,
        maxzoom: 12,
      });
      map.addLayer({
        id: 'oim-solar-heatmap',
        type: 'heatmap',
        source: 'oim-solar-src',
        'source-layer': 'power_heatmap_solar',
        paint: {
          'heatmap-weight': 1,
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 10, 2.2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 6, 8, 18, 12, 26],
          'heatmap-opacity': 0.7,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(0,0,0,0)',
            0.2,
            OIM_COLORS.solarHeatmapLow,
            0.55,
            OIM_COLORS.solarHeatmapMid,
            1,
            OIM_COLORS.solarHeatmapHigh,
          ],
        },
      });

      // 2. OpenInfraMap Power
      map.addSource('oim-power-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('power')],
        minzoom: 2,
        maxzoom: 14,
      });
      map.addLayer({
        id: 'oim-power-line',
        type: 'line',
        source: 'oim-power-src',
        'source-layer': 'power_line',
        paint: {
          'line-color': OIM_POWER_COLOR_EXPR,
          'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.55, 8, 1.4, 14, 2.6],
          'line-opacity': 0.72,
        },
      });
      map.addLayer({
        id: 'oim-power-substation',
        type: 'circle',
        source: 'oim-power-src',
        'source-layer': 'power_substation_point',
        minzoom: 6,
        paint: {
          'circle-color': OIM_COLORS.plantFill,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2, 13, 5],
          'circle-stroke-width': 0.8,
          'circle-stroke-color': '#0b0f17',
          'circle-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'oim-power-plant',
        type: 'circle',
        source: 'oim-power-src',
        'source-layer': 'power_plant_point',
        minzoom: 5,
        paint: {
          'circle-color': '#38bdf8',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.2, 12, 6],
          'circle-stroke-width': 1,
          'circle-stroke-color': '#0f172a',
          'circle-opacity': 0.88,
        },
      });

      // 3. OpenInfraMap Telecoms
      map.addSource('oim-telecom-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('telecoms')],
        minzoom: 2,
        maxzoom: 14,
      });
      map.addLayer({
        id: 'oim-telecom-line',
        type: 'line',
        source: 'oim-telecom-src',
        'source-layer': 'telecoms_communication_line',
        layout: { visibility: 'none' },
        paint: {
          'line-color': OIM_COLORS.telecomLine,
          'line-width': 1.5,
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'oim-telecom-dc',
        type: 'circle',
        source: 'oim-telecom-src',
        'source-layer': 'telecoms_data_center',
        layout: { visibility: 'none' },
        paint: {
          'circle-color': OIM_COLORS.dataCenter,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.5, 12, 6],
          'circle-stroke-width': 0.8,
          'circle-stroke-color': '#0b0f17',
        },
      });

      // 4. OpenInfraMap Petroleum & Gas
      map.addSource('oim-petroleum-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('petroleum')],
        minzoom: 2,
        maxzoom: 14,
      });
      map.addLayer({
        id: 'oim-petroleum-line',
        type: 'line',
        source: 'oim-petroleum-src',
        'source-layer': 'petroleum_pipeline',
        layout: { visibility: 'none' },
        paint: {
          'line-color': OIM_PETROLEUM_COLOR_EXPR,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.1, 10, 2.4],
          'line-opacity': 0.88,
        },
      });
      map.addLayer({
        id: 'oim-petroleum-site',
        type: 'circle',
        source: 'oim-petroleum-src',
        'source-layer': 'petroleum_site',
        layout: { visibility: 'none' },
        paint: {
          'circle-color': OIM_COLORS.oil,
          'circle-radius': 4,
          'circle-stroke-width': 0.8,
          'circle-stroke-color': '#fde68a',
        },
      });

      // 5. OpenInfraMap Water & Wastewater
      map.addSource('oim-water-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('water')],
        minzoom: 3,
        maxzoom: 14,
      });
      map.addLayer({
        id: 'oim-water-line',
        type: 'line',
        source: 'oim-water-src',
        'source-layer': 'water_pipeline',
        layout: { visibility: 'none' },
        paint: {
          'line-color': OIM_WATER_COLOR_EXPR,
          'line-width': 1.4,
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'oim-water-reservoir',
        type: 'circle',
        source: 'oim-water-src',
        'source-layer': 'water_reservoir_point',
        layout: { visibility: 'none' },
        paint: {
          'circle-color': OIM_COLORS.reservoir,
          'circle-radius': 3.5,
          'circle-stroke-width': 0.7,
          'circle-stroke-color': '#0b0f17',
        },
      });

      // 6. OpenInfraMap Other Pipelines
      map.addSource('oim-other-pipeline-src', {
        type: 'vector',
        tiles: [getOimSourceUrl('other_pipeline')],
        minzoom: 3,
        maxzoom: 14,
      });
      map.addLayer({
        id: 'oim-other-pipeline-line',
        type: 'line',
        source: 'oim-other-pipeline-src',
        'source-layer': 'other_pipeline',
        layout: { visibility: 'none' },
        paint: {
          'line-color': OIM_OTHER_PIPELINE_COLOR_EXPR,
          'line-width': 1.8,
          'line-opacity': 0.9,
        },
      });

      // ONS SINmaps GeoJSON sources
      map.addSource('ons-ac', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'ons-ac-lines',
        type: 'line',
        source: 'ons-ac',
        paint: {
          'line-color': [
            'case',
            ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 550],
            OIM_COLORS.voltage550,
            ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 310],
            OIM_COLORS.voltage310,
            ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 220],
            OIM_COLORS.voltage220,
            ['>=', ['coalesce', ['to-number', ['get', 'VN']], 0], 132],
            OIM_COLORS.voltage132,
            OIM_COLORS.voltage52,
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.0, 7, 2.2, 12, 3.2],
          'line-opacity': 0.92,
        },
      });

      map.addSource('ons-hvdc', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'ons-hvdc-lines',
        type: 'line',
        source: 'ons-hvdc',
        paint: {
          'line-color': OIM_COLORS.voltageHvdc,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 2.2, 8, 3.8],
          'line-dasharray': [2, 1],
          'line-opacity': 0.98,
        },
      });

      map.addSource('ons-substations', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'ons-substations-layer',
        type: 'circle',
        source: 'ons-substations',
        paint: {
          'circle-color': '#e2e8f0',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.8, 8, 4.2, 12, 6.5],
          'circle-stroke-width': 1,
          'circle-stroke-color': '#0b0f17',
          'circle-opacity': 0.92,
        },
      });

      map.addSource('ons-plants', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'ons-plants-layer',
        type: 'circle',
        source: 'ons-plants',
        paint: {
          'circle-color': [
            'match',
            ['get', 'TP_USINA'],
            'UHE',
            PLANT_TYPE_COLORS.UHE,
            'PCH',
            PLANT_TYPE_COLORS.PCH,
            'UTE',
            PLANT_TYPE_COLORS.UTE,
            'EOL',
            PLANT_TYPE_COLORS.EOL,
            'UFV',
            PLANT_TYPE_COLORS.UFV,
            'UTN',
            PLANT_TYPE_COLORS.UTN,
            '#38bdf8',
          ],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.6, 8, 5.2, 12, 8],
          'circle-stroke-width': 1.2,
          'circle-stroke-color': '#0b0f17',
        },
      });

      map.addSource('ons-reservoirs', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'ons-reservoirs-layer',
        type: 'circle',
        source: 'ons-reservoirs',
        paint: {
          'circle-color': OIM_COLORS.reservoir,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.2, 8, 4.6],
          'circle-stroke-width': 0.8,
          'circle-stroke-color': '#bae6fd',
          'circle-opacity': 0.8,
        },
      });

      // Custom imported user layer (CSV / GeoJSON)
      map.addSource('user-custom', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'user-custom-layer',
        type: 'circle',
        source: 'user-custom',
        paint: {
          'circle-color': '#22d3ee',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.5, 10, 5.5],
          'circle-stroke-width': 1,
          'circle-stroke-color': '#083344',
          'circle-opacity': 0.9,
        },
      });

      const inspectableLayers = [
        'ons-hvdc-lines',
        'ons-ac-lines',
        'ons-plants-layer',
        'ons-substations-layer',
        'ons-reservoirs-layer',
        'user-custom-layer',
        'oim-power-line',
        'oim-power-substation',
        'oim-power-plant',
        'oim-telecom-line',
        'oim-telecom-dc',
        'oim-petroleum-line',
        'oim-petroleum-site',
        'oim-water-line',
        'oim-water-reservoir',
        'oim-other-pipeline-line',
      ];

      map.on('click', (e: MapLayerMouseEvent) => {
        const hitLayers = inspectableLayers.filter((id) => Boolean(map.getLayer(id)));
        const features = map.queryRenderedFeatures(e.point, { layers: hitLayers });
        const top = features[0];
        if (!top) return;

        const props = (top.properties ?? {}) as Record<string, unknown>;
        const lid = top.layer.id;
        setSavedNotice(null);

        if (lid === 'ons-ac-lines' || lid === 'ons-hvdc-lines') {
          setSelected({
            sourceLabel: lid === 'ons-hvdc-lines' ? 'ONS SINmaps · HVDC' : 'ONS SINmaps · LT CA',
            title: String(props.NOM_LINHA || props.NOM_LONG || props.NOME || 'Linha de Transmissão'),
            subtitle: `${formatKv(Number(props.VN ?? 0))} · ${formatKm(Number(props.EXTENSAO ?? 0))}`,
            properties: props,
          });
          return;
        }
        if (lid === 'ons-substations-layer') {
          setSelected({
            sourceLabel: 'ONS SINmaps · Subestação',
            title: String(props.NOM_SUB || props.NOME || 'Subestação'),
            subtitle: String(props.AGE_PRINC || props.NOM_OPER || props.SIGLA_SE || ''),
            properties: props,
          });
          return;
        }
        if (lid === 'ons-plants-layer') {
          setSelected({
            sourceLabel: 'ONS SINmaps · Usina',
            title: String(props.NOM_USINA || props.NOME || 'Usina'),
            subtitle: `${String(props.TP_USINA || '')} · ${String(props.POT_TOTAL ?? '')}`,
            properties: props,
          });
          return;
        }
        if (lid === 'ons-reservoirs-layer') {
          setSelected({
            sourceLabel: 'ONS Open Data · Reservatório',
            title: String(props.nom_reservatorio || 'Reservatório'),
            subtitle: `${String(props.nom_bacia || '')} · ${String(props.id_subsistema || '')}`,
            properties: props,
          });
          return;
        }
        if (lid === 'user-custom-layer') {
          const firstVal = Object.values(props).find((v) => v !== null && v !== '');
          setSelected({
            sourceLabel: `Camada Importada · ${customLayer?.name || 'Usuário'}`,
            title: String(props.Nome || props.nome || props.name || firstVal || 'Ponto importado'),
            subtitle: `${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
            properties: props,
          });
          return;
        }

        // OpenInfraMap vector feature live OSM tag inspection
        const osmIdRaw = props.osm_id ?? props.id;
        const osmType = top.geometry.type === 'Point' ? 'node' : 'way';
        const osmUrl =
          osmIdRaw && Number.isFinite(Number(osmIdRaw))
            ? `https://www.openstreetmap.org/${osmType}/${Math.abs(Number(osmIdRaw))}`
            : undefined;
        setSelected({
          sourceLabel: `OpenInfraMap · ${lid.replace(/^oim-/, '').replace(/-/g, ' ')}`,
          title: String(props.name || props.operator || props.substance || 'Feição OpenInfraMap'),
          subtitle: [
            props.voltage ? `${props.voltage} kV` : '',
            props.source ? String(props.source) : '',
            props.substance ? String(props.substance) : '',
            props.operator ? String(props.operator) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          osmUrl,
          properties: props,
        });
      });

      for (const lid of inspectableLayers) {
        map.on('mouseenter', lid, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', lid, () => {
          map.getCanvas().style.cursor = '';
        });
      }

      setMapReady(true);
    });

    return () => {
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply projection / layer visibility changes reactively
  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady) {
      applyLayerState(map);
    }
  }, [mapReady, applyLayerState]);

  // Load ONS SINmaps GeoJSON layers once map is ready
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    let cancelled = false;

    async function loadSinmaps() {
      setLoadingLayers(true);
      setLoadError(null);
      try {
        const ids: Array<0 | 1 | 2 | 3> = [2, 3, 1, 0];
        const responses = await Promise.all(
          ids.map(async (id) => {
            const r = await fetch(`/api/sinmaps/geojson/${id}`);
            if (!r.ok) throw new Error(`Falha SINmaps camada ${id} (HTTP ${r.status})`);
            const data = (await r.json()) as FeatureCollection;
            return { id, data };
          })
        );
        if (cancelled) return;

        const nextCollections: Partial<Record<0 | 1 | 2 | 3, FeatureCollection>> = {};
        for (const item of responses) {
          nextCollections[item.id] = item.data;
          const srcId =
            item.id === 2
              ? 'ons-ac'
              : item.id === 3
                ? 'ons-hvdc'
                : item.id === 1
                  ? 'ons-substations'
                  : 'ons-plants';
          const activeMap = mapRef.current;
          const source = activeMap?.getSource(srcId) as GeoJSONSource | undefined;
          if (source) source.setData(item.data);
        }
        setOnsCollections(nextCollections);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Erro ao carregar GeoJSON do SINmaps.'
          );
        }
      } finally {
        if (!cancelled) setLoadingLayers(false);
      }
    }

    void loadSinmaps();
    return () => {
      cancelled = true;
    };
  }, [mapReady]);

  // Sync reservoirs GeoJSON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !reservoirsGeoJson) return;
    const src = map.getSource('ons-reservoirs') as GeoJSONSource | undefined;
    if (src) src.setData(reservoirsGeoJson);
  }, [mapReady, reservoirsGeoJson]);

  // Sync custom layer GeoJSON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('user-custom') as GeoJSONSource | undefined;
    if (src) {
      src.setData(customLayer?.data ?? { type: 'FeatureCollection', features: [] });
    }
  }, [mapReady, customLayer]);

  // Local intelligent SINmaps matches (normalized, abbreviation-expanded, typo-tolerant)
  const localSinMatches = useMemo<SmartSearchResult[]>(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    const results: SmartSearchResult[] = [];

    const pushFrom = (
      id: 0 | 1 | 2 | 3,
      category: SmartSearchResult['category'],
      categoryLabel: string
    ) => {
      const fc = onsCollections[id];
      if (!fc) return;
      for (const f of fc.features) {
        const p = (f.properties ?? {}) as Record<string, unknown>;
        const title = String(
          p.NOM_USINA || p.NOM_SUB || p.NOM_LINHA || p.NOM_LONG || p.NOME || ''
        ).trim();
        if (!title) continue;
        const subtitle = [
          p.TP_USINA ? String(p.TP_USINA) : '',
          p.VN ? `${p.VN} kV` : '',
          p.AGE_PRINC ? String(p.AGE_PRINC) : '',
          p.SIGLA_SE ? String(p.SIGLA_SE) : '',
        ]
          .filter(Boolean)
          .join(' · ');
        const score = computeSmartMatchScore(q, title, subtitle, 12);
        if (score < 62) continue;
        const coords = firstCoordOfFeature(f);
        if (!coords) continue;
        results.push({
          id: `sin-${id}-${String(p.OBJECTID ?? title)}`,
          provider: 'sinmaps',
          category,
          categoryLabel,
          title,
          subtitle,
          countryCode: 'BR',
          lon: coords[0],
          lat: coords[1],
          zoom: resolveSmartZoom(category),
          score,
          voltageKv: p.VN ? Number(p.VN) || null : null,
          sourceRef: 'ONS SINmaps',
        });
      }
    };

    pushFrom(0, 'ons_plant', 'Usina SIN');
    pushFrom(1, 'ons_substation', 'Subestação SIN');
    pushFrom(2, 'ons_line', 'LT SIN');
    pushFrom(3, 'ons_line', 'HVDC SIN');
    return results.sort((a, b) => b.score - a.score).slice(0, 8);
  }, [searchQuery, onsCollections]);

  // Debounced remote global smart search (OIM Typeahead + Nominatim + Photon)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteHits([]);
      setProviderStats(null);
      setSearchBusy(false);
      return;
    }

    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setSearchBusy(true);

      const center = mapRef.current?.getCenter();
      const qs = new URLSearchParams({ q, limit: '16' });
      if (center) {
        qs.set('lat', center.lat.toFixed(4));
        qs.set('lon', center.lng.toFixed(4));
      }

      void fetch(`/api/search/smart?${qs.toString()}`, { signal: ctrl.signal })
        .then(async (resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return (await resp.json()) as {
            results: SmartSearchResult[];
            providers: {
              oim: { ok: boolean; count: number };
              nominatim: { ok: boolean; count: number };
              photon: { ok: boolean; count: number };
            };
          };
        })
        .then((data) => {
          setRemoteHits(data.results ?? []);
          const p = data.providers;
          setProviderStats(
            `OIM ${p.oim.count} · Nominatim ${p.nominatim.count} · Photon ${p.photon.count}`
          );
        })
        .catch((err) => {
          if ((err as Error).name !== 'AbortError') {
            setRemoteHits([]);
            setProviderStats('Busca externa indisponível no momento');
          }
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setSearchBusy(false);
        });
    }, 320);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const combinedSearchResults = useMemo(
    () => rankAndDeduplicateSearchResults([...localSinMatches, ...remoteHits], 14),
    [localSinMatches, remoteHits]
  );

  function focusSearchResult(item: SmartSearchResult) {
    const map = mapRef.current;
    if (!map) return;
    searchMarkerRef.current?.remove();
    const el = document.createElement('div');
    el.className = 'w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-slate-950 shadow-lg';
    searchMarkerRef.current = new Marker({ element: el })
      .setLngLat([item.lon, item.lat])
      .addTo(map);
    map.flyTo({ center: [item.lon, item.lat], zoom: item.zoom, essential: true });
    setSearchDropdownOpen(false);
    setSelected({
      sourceLabel: `${item.categoryLabel} · ${item.sourceRef || item.provider}`,
      title: item.title,
      subtitle: `${item.subtitle || ''} (${item.lat.toFixed(4)}, ${item.lon.toFixed(4)})`,
      properties: {
        Provedor: item.provider,
        Categoria: item.categoryLabel,
        Pais: item.countryCode || '—',
        Latitude: item.lat.toFixed(5),
        Longitude: item.lon.toFixed(5),
        Relevancia: `${item.score}/100`,
      },
    });
  }

  async function handleFileImport(file: File | undefined) {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json') || file.name.toLowerCase().endsWith('.geojson')) {
        const parsed = JSON.parse(text) as FeatureCollection<Point, Record<string, string | number | null>>;
        if (parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) {
          throw new Error('GeoJSON inválido: esperado FeatureCollection.');
        }
        const limited = parsed.features.slice(0, 10_000);
        const state: CustomLayerState = {
          name: file.name,
          count: limited.length,
          skipped: 0,
          truncated: parsed.features.length > 10_000,
          data: { type: 'FeatureCollection', features: limited },
        };
        setCustomLayer(state);
        onCustomLayerChange?.({ name: state.name, count: state.count });
      } else {
        const parsed = parseUserAssetCsvToGeoJson(text);
        const state: CustomLayerState = {
          name: file.name,
          count: parsed.importedCount,
          skipped: parsed.skippedCount,
          truncated: parsed.truncated,
          data: parsed.featureCollection,
        };
        setCustomLayer(state);
        onCustomLayerChange?.({ name: state.name, count: state.count });
      }
      setImportOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao importar arquivo.');
    }
  }

  async function handleSaveSelectedAsset() {
    if (!selected) return;
    if (!user) {
      onRequestSignIn?.();
      return;
    }
    setSavingAsset(true);
    setSavedNotice(null);
    try {
      const rawV = Number(selected.properties.VN ?? selected.properties.voltage ?? NaN);
      await saveUserAsset(user.uid, {
        sourceLabel: selected.sourceLabel,
        title: selected.title,
        subtitle: selected.subtitle,
        equipmentCode: String(
          selected.properties.COD_EQP || selected.properties.SIGLA_SE || selected.properties.osm_id || ''
        ),
        voltageKv: Number.isFinite(rawV) && rawV >= 0 ? rawV : null,
      });
      setSavedNotice('Salvo na sua sessão!');
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Erro ao salvar.');
    } finally {
      setSavingAsset(false);
    }
  }

  function togglePref(key: keyof typeof DEFAULT_LAYER_PREFS) {
    setLayerPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Top KPI Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-800 bg-[#0d1320] shrink-0">
        <div className="px-4 py-2.5 border-r border-slate-800">
          <div className="text-[11px] text-slate-400">Carga Instantânea SIN</div>
          <div className="text-base font-bold font-mono tabular-nums text-white">
            {latestSin ? formatMw(latestSin.cargaTotal) : '—'}
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {latestSin ? latestSin.din_instante : 'Aguardando ONS'}
          </div>
        </div>
        <div className="px-4 py-2.5 lg:border-r border-slate-800">
          <div className="text-[11px] text-slate-400">Geração Total SIN</div>
          <div className="text-base font-bold font-mono tabular-nums text-white">
            {latestSin ? formatMw(latestSin.gerTotal) : '—'}
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {latestSin
              ? `Hidro ${formatMw(latestSin.gerHidraulica)} · Eól ${formatMw(latestSin.gerEolica)}`
              : 'Hidro 0 MW · Eól 0 MW'}
          </div>
        </div>
        <div className="px-4 py-2.5 border-r border-slate-800 border-t lg:border-t-0">
          <div className="text-[11px] text-slate-400">EAR Ponderado SIN</div>
          <div className="text-base font-bold font-mono tabular-nums text-sky-400">
            {weightedEarPct !== null ? formatPct(weightedEarPct) : '—'}
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {latestEar[0]?.ear_data ? `Data: ${latestEar[0].ear_data}` : 'Aguardando S3 ONS'}
          </div>
        </div>
        <div className="px-4 py-2.5 border-t lg:border-t-0 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">Ativos SINmaps (SINDAT)</div>
            <div className="text-base font-bold font-mono tabular-nums text-white">
              {totalSinAssets.toLocaleString('pt-BR')}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {countByKey.get('linhas_ca') ?? '—'} LTs · {countByKey.get('subestacoes') ?? '—'} SEs ·{' '}
              {countByKey.get('usinas') ?? '—'} Usinas
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshSummary}
            aria-label="Atualizar resumo do ONS"
            className="p-1.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Map Area */}
      <div className="relative flex-1 min-h-[540px] bg-[#060a14]">
        <div ref={containerRef} className="absolute inset-0" />

        {/* Floating Left Panel: Global Smart Search + Layer Switcher */}
        {panelOpen && (
          <aside className="absolute top-3 left-3 z-20 w-[320px] max-h-[calc(100%-24px)] flex flex-col rounded-lg border border-slate-700/80 bg-[#0d1320]/95 backdrop-blur-md shadow-2xl overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                OpenInfraMap Full + ONS SIN
              </span>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                aria-label="Recolher painel de camadas"
                className="text-slate-400 hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-3 space-y-3 overflow-y-auto text-xs">
              {/* Smart Global Search */}
              <div className="relative">
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-slate-700 bg-slate-950 focus-within:border-sky-500">
                  {searchBusy ? (
                    <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
                  ) : (
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <input
                    type="text"
                    value={searchQuery}
                    aria-label="Buscar rua, cidade, país ou ativo no SIN e OpenInfraMap"
                    onFocus={() => setSearchDropdownOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchDropdownOpen(true);
                    }}
                    placeholder="Rua, cidade, país ou ativo (ex: Av Paulista, Tokyo)..."
                    className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setRemoteHits([]);
                        searchMarkerRef.current?.remove();
                      }}
                      aria-label="Limpar busca"
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {searchDropdownOpen && searchQuery.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-[260px] overflow-y-auto rounded-md border border-slate-700 bg-[#0b0f17] shadow-2xl z-30 divide-y divide-slate-800/70">
                    {combinedSearchResults.length === 0 ? (
                      <div className="px-3 py-2.5 text-[11px] text-slate-400">
                        {searchBusy
                          ? 'Buscando em OIM + Nominatim + Photon + SINmaps...'
                          : 'Nenhum resultado encontrado.'}
                      </div>
                    ) : (
                      combinedSearchResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => focusSearchResult(item)}
                          className="w-full text-left px-3 py-2 hover:bg-slate-800/70 transition-colors flex items-start gap-2"
                        >
                          <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-100 truncate">
                                {item.title}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 shrink-0">
                                {item.categoryLabel}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate mt-0.5">
                              {item.subtitle || `${item.lat.toFixed(3)}, ${item.lon.toFixed(3)}`}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                    {providerStats && (
                      <div className="px-3 py-1.5 text-[10px] font-mono text-slate-500 bg-slate-950/90">
                        Fontes: {providerStats}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {loadingLayers && (
                <div className="text-[11px] text-sky-300 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Carregando GeoJSON real do SINmaps...</span>
                </div>
              )}
              {loadError && (
                <div className="text-[11px] text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded px-2.5 py-1.5">
                  {loadError}
                </div>
              )}

              {/* Voltage Filter */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400">Filtro por Classe de Tensão (ONS)</div>
                <div className="grid grid-cols-5 gap-1">
                  {VOLTAGE_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVoltageFilter(f.id)}
                      className={`px-1.5 py-1 text-[11px] rounded border transition-colors ${
                        voltageFilter === f.id
                          ? 'border-sky-500 bg-sky-600/25 text-white font-medium'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* ONS SINmaps layers */}
              <div className="space-y-1.5 pt-1 border-t border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300">
                  ONS SINmaps (SINDAT ao vivo)
                </div>
                {SINMAPS_LAYERS.map((layer) => {
                  const prefKey = `ons${layer.id}` as 'ons0' | 'ons1' | 'ons2' | 'ons3';
                  const count = countByKey.get(layer.key);
                  return (
                    <label
                      key={layer.id}
                      className="flex items-center justify-between gap-2 cursor-pointer text-[11px] text-slate-200 hover:text-white"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={layerPrefs[prefKey]}
                          onChange={() => togglePref(prefKey)}
                          className="accent-sky-500"
                        />
                        <span className="truncate">{layer.label}</span>
                      </span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {count !== undefined ? count.toLocaleString('pt-BR') : '—'}
                      </span>
                    </label>
                  );
                })}
                <label className="flex items-center justify-between gap-2 cursor-pointer text-[11px] text-slate-200 hover:text-white">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={layerPrefs.reservoirs}
                      onChange={() => togglePref('reservoirs')}
                      className="accent-sky-500"
                    />
                    <span className="truncate">Reservatórios (Open Data)</span>
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {reservoirsGeoJson ? reservoirsGeoJson.features.length : '—'}
                  </span>
                </label>
              </div>

              {/* OpenInfraMap 6 vector sources + Black Marble */}
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300">
                  OpenInfraMap Ao Vivo (6 fontes + satélite)
                </div>
                {(
                  [
                    ['oimPower', 'Energia Elétrica (linhas, SEs, usinas)'],
                    ['oimSolar', 'Solar Fotovoltaica (Heatmap OSM)'],
                    ['oimTelecom', 'Telecomunicações & Data Centers'],
                    ['oimPetroleum', 'Petróleo, Gás, Combustível & H₂'],
                    ['oimWater', 'Água, Esgoto & Reservatórios'],
                    ['oimOtherPipeline', 'Outros dutos (O₂, CO₂, N₂, Cerveja)'],
                    ['oimBlackMarble', 'NASA Black Marble 2024'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-200 hover:text-white"
                  >
                    <input
                      type="checkbox"
                      checked={layerPrefs[key]}
                      onChange={() => togglePref(key)}
                      className="accent-sky-500"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>

              {/* Custom layer importer trigger */}
              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    Ativos FV / Camada Própria
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="text-[11px] text-cyan-300 hover:text-cyan-200 font-medium"
                  >
                    Adicionar
                  </button>
                </div>
                {customLayer ? (
                  <div className="flex items-center justify-between gap-2 bg-cyan-950/40 border border-cyan-800/60 rounded px-2 py-1 text-[11px] text-cyan-200">
                    <span className="truncate">
                      {customLayer.name} ({customLayer.count.toLocaleString('pt-BR')})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomLayer(null);
                        onCustomLayerChange?.(null);
                      }}
                      aria-label="Remover camada importada"
                      className="text-cyan-300 hover:text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Importe extratos CSV/GeoJSON (ex.: ANEEL MMGD) além das UFVs centralizadas do ONS.
                  </p>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* OpenInfraMap-style Right-Side Vertical Icon Rail */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <div className="flex flex-col rounded-md border border-slate-700/80 bg-[#0d1320]/95 backdrop-blur-md overflow-hidden shadow-lg">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="Aproximar zoom"
              className="p-2 text-slate-200 hover:bg-slate-800 border-b border-slate-800"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="Afastar zoom"
              className="p-2 text-slate-200 hover:bg-slate-800 border-b border-slate-800"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.resetNorthPitch()}
              aria-label="Resetar norte"
              className="p-2 text-slate-200 hover:bg-slate-800"
            >
              <Compass className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => togglePref('globeMode')}
            aria-label={layerPrefs.globeMode ? 'Alternar para mapa 2D' : 'Alternar para globo 3D'}
            title={layerPrefs.globeMode ? 'Modo Globo 3D (clique para 2D)' : 'Modo 2D (clique para Globo 3D)'}
            className="p-2 rounded-md border border-slate-700/80 bg-[#0d1320]/95 text-sky-300 hover:bg-slate-800 shadow-lg"
          >
            {layerPrefs.globeMode ? <Globe className="w-4 h-4" /> : <MapIcon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setLegendOpen((v) => !v)}
            aria-label="Abrir legenda OpenInfraMap"
            title="Legenda completa OpenInfraMap"
            className={`p-2 rounded-md border shadow-lg transition-colors ${
              legendOpen
                ? 'border-sky-500 bg-sky-600/30 text-white'
                : 'border-slate-700/80 bg-[#0d1320]/95 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <KeyRound className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            aria-label={panelOpen ? 'Ocultar camadas' : 'Mostrar camadas'}
            title="Camadas e busca"
            className={`p-2 rounded-md border shadow-lg transition-colors ${
              panelOpen
                ? 'border-sky-500 bg-sky-600/30 text-white'
                : 'border-slate-700/80 bg-[#0d1320]/95 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            aria-label="Adicionar camada personalizada"
            title="Importar CSV / GeoJSON"
            className="p-2 rounded-md border border-slate-700/80 bg-[#0d1320]/95 text-cyan-300 hover:bg-slate-800 shadow-lg"
          >
            <Upload className="w-4 h-4" />
          </button>
        </div>

        {/* Full OpenInfraMap Legend Drawer */}
        {legendOpen && (
          <aside className="absolute top-3 right-14 z-20 w-[300px] max-h-[calc(100%-24px)] rounded-lg border border-slate-700/80 bg-[#0d1320]/95 backdrop-blur-md shadow-2xl flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Legenda OpenInfraMap</span>
              <button
                type="button"
                onClick={() => setLegendOpen(false)}
                aria-label="Fechar legenda"
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto space-y-4 text-[11px]">
              {OIM_LEGEND_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1.5">
                  <div className="font-semibold text-slate-200 border-b border-slate-800/80 pb-1">
                    {group.title}
                  </div>
                  <div className="space-y-1">
                    {group.items.map((item) => (
                      <div key={item.label} className="flex items-center gap-2 text-slate-300">
                        {item.shape === 'line' && (
                          <span
                            className="w-5 h-[3px] rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                        )}
                        {item.shape === 'dashed' && (
                          <span
                            className="w-5 h-0 border-t-2 border-dashed shrink-0"
                            style={{ borderColor: item.color }}
                          />
                        )}
                        {item.shape === 'circle' && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 ml-1 mr-1.5"
                            style={{ backgroundColor: item.color }}
                          />
                        )}
                        {item.shape === 'square' && (
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0 ml-1 mr-1.5"
                            style={{ backgroundColor: item.color }}
                          />
                        )}
                        {item.shape === 'swatch' && (
                          <span
                            className="w-4 h-3 rounded-sm shrink-0 border border-white/10"
                            style={{ backgroundColor: item.color }}
                          />
                        )}
                        <span className="truncate">{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* Feature Inspector Card */}
        {selected && (
          <div className="absolute bottom-4 right-14 z-20 w-[340px] max-w-[calc(100%-70px)] rounded-lg border border-slate-700 bg-[#0d1320]/95 backdrop-blur-md shadow-2xl overflow-hidden text-xs">
            <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono text-sky-400 uppercase tracking-wide truncate">
                  {selected.sourceLabel}
                </div>
                <div className="text-sm font-semibold text-white truncate">{selected.title}</div>
                {selected.subtitle && (
                  <div className="text-[11px] text-slate-400 truncate">{selected.subtitle}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Fechar inspetor"
                className="text-slate-400 hover:text-white p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="max-h-[180px] overflow-y-auto px-3.5 py-2 divide-y divide-slate-800/60">
              {Object.entries(selected.properties)
                .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
                .slice(0, 14)
                .map(([k, v]) => (
                  <div key={k} className="py-1 flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-slate-400 font-mono truncate">{k}</span>
                    <span className="text-slate-100 text-right truncate max-w-[180px]">
                      {String(v)}
                    </span>
                  </div>
                ))}
            </div>
            <div className="px-3.5 py-2 border-t border-slate-800 flex items-center justify-between gap-2 bg-slate-950/60">
              <button
                type="button"
                disabled={savingAsset}
                onClick={() => void handleSaveSelectedAsset()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-sky-600 text-white hover:bg-sky-500 text-[11px] font-medium disabled:opacity-50"
              >
                {savedNotice ? <Check className="w-3 h-3" /> : <Bookmark className="w-3 h-3" />}
                <span>{savingAsset ? 'Salvando...' : savedNotice || 'Salvar ativo'}</span>
              </button>
              {selected.osmUrl && (
                <a
                  href={selected.osmUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-sky-400 hover:text-sky-300"
                >
                  Ver no OSM →
                </a>
              )}
            </div>
          </div>
        )}

        {/* Custom Layer Import Modal */}
        {importOpen && (
          <div className="absolute inset-0 z-30 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-lg border border-slate-700 bg-[#0d1320] p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Adicionar Camada (CSV / GeoJSON)
                </h3>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  aria-label="Fechar modal"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Carregue extratos locais de usinas solares distribuídas (ex.: ANEEL MMGD em CSV com
                colunas <code className="font-mono text-sky-300">latitude/longitude</code>) ou
                arquivos <code className="font-mono text-sky-300">.geojson</code>. Limite de 10.000
                pontos por camada no cliente.
              </p>
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-700 hover:border-cyan-500 rounded-lg p-6 cursor-pointer transition-colors">
                <Upload className="w-6 h-6 text-cyan-400" />
                <span className="text-xs text-slate-200">Selecionar arquivo .csv, .geojson ou .json</span>
                <input
                  type="file"
                  accept=".csv,.geojson,.json"
                  className="hidden"
                  onChange={(e) => void handleFileImport(e.target.files?.[0])}
                />
              </label>
              {importError && (
                <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded px-3 py-2">
                  {importError}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
