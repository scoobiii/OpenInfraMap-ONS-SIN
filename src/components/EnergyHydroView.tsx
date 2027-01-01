import type { FeatureCollection, Point } from 'geojson';
import { Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ONS_SUBSYSTEM_AREAS,
  type OnsBalancePoint,
  type OnsCargaPoint,
  type OnsEarPoint,
  type OnsReservoirProperties,
} from '../shared/onsCatalog';
import { formatMw, formatPct } from '../utils/onsParsers';

import type { SubsystemCode } from '../lib/sessionValidation';

interface EnergyHydroViewProps {
  balanceSeries: OnsBalancePoint[];
  earSeries: OnsEarPoint[];
  latestEar: OnsEarPoint[];
  reservoirsGeoJson: FeatureCollection<Point, OnsReservoirProperties> | null;
  loadingGlobal: boolean;
  initialArea?: SubsystemCode;
  initialDays?: 3 | 7 | 14;
  onPreferencesChange?: (
    patch: Partial<{ preferredArea: SubsystemCode; preferredDays: 3 | 7 | 14 }>
  ) => void;
}

interface CargaApiResponse {
  cod_areacarga: string;
  dat_inicio: string;
  dat_fim: string;
  verificada: OnsCargaPoint[];
  programada: OnsCargaPoint[];
  verificadaUrl: string;
  programadaUrl: string;
  fetchedAt: string;
}

export function EnergyHydroView({
  balanceSeries,
  earSeries,
  latestEar,
  reservoirsGeoJson,
  loadingGlobal,
  initialArea,
  initialDays,
  onPreferencesChange,
}: EnergyHydroViewProps) {
  const [selectedArea, setSelectedArea] = useState<SubsystemCode>(
    initialArea ?? 'SECO'
  );
  const [days, setDays] = useState<3 | 7 | 14>(initialDays ?? 7);
  const [carga, setCarga] = useState<CargaApiResponse | null>(null);
  const [loadingCarga, setLoadingCarga] = useState(false);
  const [cargaError, setCargaError] = useState<string | null>(null);
  const [reservoirSearch, setReservoirSearch] = useState('');

  useEffect(() => {
    if (initialArea) setSelectedArea(initialArea);
  }, [initialArea]);

  useEffect(() => {
    if (initialDays) setDays(initialDays);
  }, [initialDays]);

  useEffect(() => {
    let cancelled = false;
    async function loadCarga() {
      setLoadingCarga(true);
      setCargaError(null);
      try {
        const resp = await fetch(
          `/api/ons/carga?cod_areacarga=${selectedArea}&days=${days}`
        );
        if (!resp.ok) {
          const errJson = (await resp.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(errJson?.error || `HTTP ${resp.status}`);
        }
        const json = (await resp.json()) as CargaApiResponse;
        if (!cancelled) setCarga(json);
      } catch (err) {
        if (!cancelled) {
          setCargaError(err instanceof Error ? err.message : 'Erro ao consultar Carga ONS');
        }
      } finally {
        if (!cancelled) setLoadingCarga(false);
      }
    }
    void loadCarga();
    return () => {
      cancelled = true;
    };
  }, [selectedArea, days]);

  const cargaChartData = useMemo(() => {
    if (!carga) return [];
    const merged = new Map<
      string,
      { ts: string; label: string; verificada: number | null; programada: number | null }
    >();

    for (const p of carga.programada) {
      const ts = p.din_referenciautc;
      if (!ts) continue;
      merged.set(ts, {
        ts,
        label: ts.slice(5, 16).replace('T', ' '),
        verificada: null,
        programada:
          typeof p.val_cargaglobalprogramada === 'number'
            ? Number(p.val_cargaglobalprogramada.toFixed(1))
            : null,
      });
    }
    for (const v of carga.verificada) {
      const ts = v.din_referenciautc;
      if (!ts) continue;
      const existing = merged.get(ts) ?? {
        ts,
        label: ts.slice(5, 16).replace('T', ' '),
        verificada: null,
        programada: null,
      };
      existing.verificada =
        typeof v.val_cargaglobal === 'number' && v.val_cargaglobal > 0
          ? Number(v.val_cargaglobal.toFixed(1))
          : null;
      merged.set(ts, existing);
    }

    return Array.from(merged.values())
      .sort((a, b) => a.ts.localeCompare(b.ts))
      .filter((_, idx, arr) => {
        const step = Math.max(1, Math.floor(arr.length / 96));
        return idx % step === 0 || idx === arr.length - 1;
      });
  }, [carga]);

  const balanceChartData = useMemo(() => {
    const subId =
      ONS_SUBSYSTEM_AREAS.find((a) => a.code === selectedArea)?.id ?? 'SE';
    return balanceSeries
      .filter((p) => p.id_subsistema.trim() === subId)
      .sort((a, b) => a.din_instante.localeCompare(b.din_instante))
      .map((p) => ({
        label: p.din_instante.slice(5, 16),
        hidraulica: Math.round(p.val_gerhidraulica),
        termica: Math.round(p.val_gertermica),
        eolica: Math.round(p.val_gereolica),
        solar: Math.round(p.val_gersolar),
      }));
  }, [balanceSeries, selectedArea]);

  const earChartData = useMemo(() => {
    const byDate = new Map<string, Record<string, string | number>>();
    for (const row of earSeries) {
      const existing = byDate.get(row.ear_data) ?? { date: row.ear_data.slice(5) };
      existing[row.id_subsistema.trim()] = Number(
        row.ear_verif_subsistema_percentual.toFixed(2)
      );
      byDate.set(row.ear_data, existing);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [earSeries]);

  const filteredReservoirs = useMemo(() => {
    const features = reservoirsGeoJson?.features ?? [];
    const q = reservoirSearch.trim().toLowerCase();
    const list = q
      ? features.filter((f) => {
          const p = f.properties;
          return [p.nom_reservatorio, p.nom_bacia, p.nom_rio, p.nom_subsistema]
            .join(' ')
            .toLowerCase()
            .includes(q);
        })
      : features;
    return list.slice(0, 60);
  }, [reservoirsGeoJson, reservoirSearch]);

  const lastCargaVerif = useMemo(() => {
    const valid = (carga?.verificada ?? []).filter(
      (p) => typeof p.val_cargaglobal === 'number' && p.val_cargaglobal > 0
    );
    return valid.length > 0 ? valid[valid.length - 1] : null;
  }, [carga]);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-8">
      {/* Header controls */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="text-xs text-slate-400">
            apicarga.ons.org.br · ONS Open Data S3 (2026)
          </div>
          <h2 className="text-xl font-semibold text-white mt-0.5">
            Carga Global, Balanço Energético e Hidrologia
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-md">
            {ONS_SUBSYSTEM_AREAS.map((area) => (
              <button
                key={area.code}
                type="button"
                onClick={() => {
                  setSelectedArea(area.code);
                  onPreferencesChange?.({ preferredArea: area.code });
                }}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  selectedArea === area.code
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {area.code}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-md">
            {([3, 7, 14] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDays(d);
                  onPreferencesChange?.({ preferredDays: d });
                }}
                className={`px-2.5 py-1 text-xs font-mono rounded whitespace-nowrap transition-colors ${
                  days === d
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Latest EAR strip by subsystem */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {ONS_SUBSYSTEM_AREAS.map((area) => {
          const ear = latestEar.find((e) => e.id_subsistema.trim() === area.id);
          return (
            <div
              key={area.code}
              className="border border-slate-800 bg-[#0d1320] rounded-lg px-4 py-3.5"
            >
              <div className="text-[11px] text-slate-400">{area.label}</div>
              <div className="text-xl font-semibold text-white font-mono tabular-nums mt-1">
                {ear ? formatPct(ear.ear_verif_subsistema_percentual) : '—'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                {ear
                  ? `${Math.round(ear.ear_verif_subsistema_mwmes).toLocaleString('pt-BR')} / ${Math.round(ear.ear_max_subsistema).toLocaleString('pt-BR')} MWmês`
                  : 'Sem dados EAR'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Carga Verificada vs Programada */}
        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Carga Verificada vs Programada ({selectedArea})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {carga
                  ? `Janela ${carga.dat_inicio} a ${carga.dat_fim} · Última leitura: ${
                      lastCargaVerif?.val_cargaglobal !== undefined
                        ? formatMw(lastCargaVerif.val_cargaglobal)
                        : '—'
                    }`
                  : 'Consultando apicarga.ons.org.br...'}
              </p>
            </div>
            {loadingCarga && <Loader2 className="w-4 h-4 animate-spin text-sky-400" />}
          </div>

          {cargaError && (
            <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded px-3 py-2">
              {cargaError}
            </div>
          )}

          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={cargaChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  minTickGap={36}
                />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  width={56}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    fontSize: '12px',
                    color: '#e2e8f0',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="verificada"
                  name="Verificada (MW)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="programada"
                  name="Programada (MW)"
                  stroke="#f59e0b"
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Balanço de Energia por Fonte */}
        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Balanço de Geração por Fonte ({selectedArea})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Últimas 96h horárias de BALANCO_ENERGIA_SUBSISTEMA_2026.csv
              </p>
            </div>
            {loadingGlobal && <Loader2 className="w-4 h-4 animate-spin text-sky-400" />}
          </div>

          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={balanceChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  minTickGap={36}
                />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  width={56}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    fontSize: '12px',
                    color: '#e2e8f0',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Area
                  type="monotone"
                  dataKey="hidraulica"
                  stackId="1"
                  name="Hidráulica (MW)"
                  stroke="#0ea5e9"
                  fill="#0ea5e9"
                  fillOpacity={0.35}
                />
                <Area
                  type="monotone"
                  dataKey="termica"
                  stackId="1"
                  name="Térmica (MW)"
                  stroke="#f97316"
                  fill="#f97316"
                  fillOpacity={0.35}
                />
                <Area
                  type="monotone"
                  dataKey="eolica"
                  stackId="1"
                  name="Eólica (MW)"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.4}
                />
                <Area
                  type="monotone"
                  dataKey="solar"
                  stackId="1"
                  name="Solar (MW)"
                  stroke="#facc15"
                  fill="#facc15"
                  fillOpacity={0.45}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* EAR trend chart */}
      <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Energia Armazenada Diária — EAR (%) por Subsistema
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Série oficial EAR_DIARIO_SUBSISTEMA_2026.csv (últimos 120 dias disponíveis)
          </p>
        </div>

        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={earChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="date"
                tick={{ fill: '#94a3b8', fontSize: 10 }}
                minTickGap={24}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fill: '#94a3b8', fontSize: 10 }}
                width={42}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  fontSize: '12px',
                  color: '#e2e8f0',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Line type="monotone" dataKey="SE" name="SE/CO" stroke="#38bdf8" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="S" name="Sul" stroke="#10b981" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="NE" name="Nordeste" stroke="#f59e0b" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="N" name="Norte" stroke="#a78bfa" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Reservoirs table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Cadastro de Reservatórios (ONS Open Data)
            </h3>
            <p className="text-xs text-slate-400">
              {reservoirsGeoJson?.features.length ?? 0} reservatórios georreferenciados em RESERVATORIOS.csv
            </p>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={reservoirSearch}
              onChange={(e) => setReservoirSearch(e.target.value)}
              placeholder="Buscar reservatório, bacia ou rio..."
              aria-label="Buscar reservatório"
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 w-64"
            />
          </div>
        </div>

        <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">Reservatório</th>
                  <th className="px-3.5 py-2.5 font-medium">Subsistema</th>
                  <th className="px-3.5 py-2.5 font-medium">Bacia</th>
                  <th className="px-3.5 py-2.5 font-medium">Rio</th>
                  <th className="px-3.5 py-2.5 font-medium">Tipo</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Cota Mín (m)</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Cota Máx (m)</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Vol. Útil (hm³)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredReservoirs.map((f, idx) => {
                  const p = f.properties;
                  return (
                    <tr
                      key={`${p.res_id}-${p.nom_usina}-${idx}`}
                      className="hover:bg-slate-800/40"
                    >
                      <td className="px-3.5 py-2 font-medium text-slate-100 whitespace-nowrap">
                        {p.nom_reservatorio}
                      </td>
                      <td className="px-3.5 py-2 text-slate-300 whitespace-nowrap">
                        {p.nom_subsistema}
                      </td>
                      <td className="px-3.5 py-2 text-slate-300 whitespace-nowrap">
                        {p.nom_bacia}
                      </td>
                      <td className="px-3.5 py-2 text-slate-400 whitespace-nowrap">
                        {p.nom_rio}
                      </td>
                      <td className="px-3.5 py-2 text-slate-400 whitespace-nowrap">
                        {p.tip_reservatorio}
                      </td>
                      <td className="px-3.5 py-2 font-mono tabular-nums text-right text-slate-200">
                        {p.val_cotaminima !== null ? p.val_cotaminima.toFixed(2) : '—'}
                      </td>
                      <td className="px-3.5 py-2 font-mono tabular-nums text-right text-slate-200">
                        {p.val_cotamaxima !== null ? p.val_cotamaxima.toFixed(2) : '—'}
                      </td>
                      <td className="px-3.5 py-2 font-mono tabular-nums text-right text-sky-300">
                        {p.val_volutiltot !== null
                          ? p.val_volutiltot.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
