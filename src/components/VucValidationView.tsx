import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OIM_IMPLEMENTATION_GAPS } from '../shared/oimLayersCatalog';
import type {
  OnsSolarCapacityReport,
  VucCheckGroup,
  VucCheckResult,
  VucCheckStatus,
} from '../utils/vucValidator';

interface VucValidationReport {
  verdict: 'VUC_PASS' | 'VUC_REJECT';
  totalChecks: number;
  passedChecks: number;
  rejectedChecks: number;
  blockedCredentialChecks: number;
  blockedUpstreamChecks: number;
  coveragePct: number;
  oimSourceCount: number;
  oimDeclaredLayerCount: number;
  onsTotalAssets: number;
  onsUfvUnits: number;
  onsUfvMw: number;
  onsTotalGenUnits: number;
  checkedAt: string;
  checks: VucCheckResult[];
  verdictSha256: string;
}

interface CustomLayerSummary {
  name: string;
  count: number;
}

interface VucValidationViewProps {
  customLayerSummary: CustomLayerSummary | null;
}

const GROUP_LABELS: Record<VucCheckGroup, string> = {
  openinframap: 'OpenInfraMap (6 Fontes Vetoriais + Raster + Busca)',
  ons_sinmaps: 'ONS SINmaps / SINDAT (Camadas & Tabelas)',
  ons_opendata: 'ONS Open Data S3 (Balanço & Hidrologia)',
  solar_pv: 'Solar Fotovoltaica (Centralizada ONS vs. Milhões MMGD ANEEL)',
  ons_apis: 'ONS APIs (3 Públicas vs. 9 SINtegre JWT)',
};

function StatusBadge({ status }: { status: VucCheckStatus }) {
  if (status === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-950/70 text-emerald-300 border border-emerald-800/60 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        PASS
      </span>
    );
  }
  if (status === 'BLOCKED_CREDENTIAL') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-amber-950/70 text-amber-300 border border-amber-800/60 whitespace-nowrap">
        <AlertTriangle className="w-3 h-3" />
        BLOCKED_CRED
      </span>
    );
  }
  if (status === 'BLOCKED_UPSTREAM') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-orange-950/70 text-orange-300 border border-orange-800/60 whitespace-nowrap">
        <ShieldAlert className="w-3 h-3" />
        BLOCKED_UPSTREAM
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-rose-950/70 text-rose-300 border border-rose-800/60 whitespace-nowrap">
      <XCircle className="w-3 h-3" />
      FAIL
    </span>
  );
}

export function VucValidationView({ customLayerSummary }: VucValidationViewProps) {
  const [report, setReport] = useState<VucValidationReport | null>(null);
  const [solarCap, setSolarCap] = useState<OnsSolarCapacityReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSolar = useCallback(async () => {
    try {
      const resp = await fetch('/api/ons/capacidade-solar');
      if (resp.ok) {
        setSolarCap((await resp.json()) as OnsSolarCapacityReport);
      }
    } catch {
      // handled transparently by VUC runner
    }
  }, []);

  const runVuc = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const resp = await fetch('/api/vuc/validate', { method: 'POST' });
      const data = (await resp.json()) as VucValidationReport & { error?: string };
      if (!data || !Array.isArray(data.checks)) {
        throw new Error(data?.error || `HTTP ${resp.status}`);
      }
      setReport(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao executar bateria de validação VUC.'
      );
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    void loadSolar();
  }, [loadSolar]);

  function exportJsonReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vuc-report-${report.verdict.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const grouped = report
    ? (Object.keys(GROUP_LABELS) as VucCheckGroup[])
        .map((group) => ({
          group,
          label: GROUP_LABELS[group],
          items: report.checks.filter((c) => c.group === group),
        }))
        .filter((g) => g.items.length > 0)
    : [];

  return (
    <div className="max-w-[1440px] w-full mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="text-xs text-slate-400">
            Validação Determinística VUC · Sem mocks ou falsos positivos
          </div>
          <h2 className="text-xl font-semibold text-white mt-0.5">
            Cobertura OpenInfraMap, Ativos ONS e Solar Fotovoltaica
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {report && (
            <button
              type="button"
              onClick={exportJsonReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar JSON</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void runVuc()}
            disabled={running}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
            <span>{running ? 'Validando fontes ao vivo...' : 'Executar Validação VUC'}</span>
          </button>
        </div>
      </div>

      {/* Verdict Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Veredito VUC</div>
          <div className="mt-1.5 flex items-center gap-2">
            {report ? (
              report.verdict === 'VUC_PASS' ? (
                <>
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  <span className="text-lg font-bold font-mono text-emerald-400">VUC_PASS</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-5 h-5 text-amber-400" />
                  <span className="text-lg font-bold font-mono text-amber-400">VUC_REJECT</span>
                </>
              )
            ) : (
              <span className="text-sm text-slate-400">Aguardando execução</span>
            )}
          </div>
          {report && (
            <div className="text-[11px] font-mono text-slate-400 mt-1 truncate" title={report.verdictSha256}>
              SHA-256: {report.verdictSha256.slice(0, 16)}…
            </div>
          )}
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Cobertura Verificada</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {report ? `${report.coveragePct.toFixed(1)}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            {report
              ? `${report.passedChecks}/${report.totalChecks} PASS · ${report.blockedCredentialChecks} cred · ${report.blockedUpstreamChecks} upstream`
              : 'Testa 6 fontes OIM + SINDAT + Open Data + Solar + 12 APIs'}
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">OpenInfraMap Cobertura</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-400 mt-1">
            {report ? `${report.oimSourceCount}/6 fontes` : '6 fontes'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            {report
              ? `${report.oimDeclaredLayerCount} subcamadas vetoriais + Black Marble`
              : 'Energia, Solar, Telecom, Petróleo/Gás, Água, Outros dutos'}
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-4">
          <div className="text-[11px] text-slate-400 uppercase tracking-wide">Solar FV Centralizada (ONS)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-300 mt-1">
            {solarCap ? `${solarCap.ufvUnits.toLocaleString('pt-BR')} UGs` : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            {solarCap
              ? `${solarCap.ufvMw.toLocaleString('pt-BR')} MW ativos (de ${solarCap.totalUnits.toLocaleString('pt-BR')} UGs totais ONS)`
              : 'Carregando CAPACIDADE_GERACAO.csv ao vivo...'}
          </div>
        </div>
      </div>

      {error && (
        <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md px-4 py-3">
          {error}
        </div>
      )}

      {/* Honest Explanation: Why ONS has thousands vs. Millions of PV systems */}
      <section className="border border-amber-900/50 bg-[#121622] rounded-lg p-5 space-y-4">
        <div className="flex items-start gap-3">
          <Sun className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">
              Por que o ONS enxerga milhares de ativos FV enquanto o Brasil tem milhões?
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              O ONS supervisiona apenas a <strong className="text-white">geração centralizada e despachável</strong> conectada à Rede Básica
              {solarCap
                ? ` (${solarCap.ufvUnits.toLocaleString('pt-BR')} unidades geradoras UFV ativas / ${solarCap.ufvMw.toLocaleString('pt-BR')} MW medidos ao vivo em CAPACIDADE_GERACAO.csv).`
                : ' (carregando contagem real do ONS Open Data...).'}{' '}
              Os <strong className="text-white">milhões de sistemas solares distribuídos (MMGD)</strong> em telhados, fazendas e comércios estão registrados na{' '}
              <strong className="text-white">ANEEL</strong> (<code className="font-mono text-amber-300">dadosabertos.aneel.gov.br</code>) e também parcialmente no heatmap global do OpenInfraMap (<code className="font-mono text-sky-300">solar_heatmap</code>).
              Enquanto o ZIP oficial da ANEEL estiver inacessível neste sandbox cloud ou nenhuma camada local CSV/GeoJSON for importada no mapa, o VUC mantém honestamente o status{' '}
              <code className="font-mono text-amber-300">VUC_REJECT</code>.
            </p>
            {customLayerSummary ? (
              <p className="text-xs text-cyan-300 font-medium">
                Camada personalizada carregada no Mapa SIN: {customLayerSummary.name} (
                {customLayerSummary.count.toLocaleString('pt-BR')} pontos).
              </p>
            ) : (
              <p className="text-[11px] text-slate-400">
                Dica: use o botão <strong className="text-slate-200">Adicionar</strong> (ícone de upload na barra direita do Mapa SIN) para importar qualquer extrato CSV/GeoJSON da ANEEL MMGD (até 10.000 pontos por camada).
              </p>
            )}
          </div>
        </div>

        {solarCap && solarCap.byState.length > 0 && (
          <div className="pt-3 border-t border-slate-800/80">
            <div className="text-[11px] text-slate-400 mb-2">
              Distribuição real das UFVs ativas no ONS por UF (MW efetivos):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2">
              {solarCap.byState.slice(0, 12).map((st) => (
                <div
                  key={st.uf}
                  className="bg-slate-900/90 border border-slate-800 rounded px-2.5 py-2 flex items-center justify-between text-xs"
                >
                  <span className="font-mono font-semibold text-white">{st.uf}</span>
                  <div className="text-right tabular-nums">
                    <div className="font-mono text-amber-300">{st.mw.toLocaleString('pt-BR')} MW</div>
                    <div className="text-[10px] text-slate-400">{st.units} UGs</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Detailed Check Matrix */}
      {grouped.length > 0 ? (
        <div className="space-y-5">
          {grouped.map((g) => (
            <section
              key={g.group}
              className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]"
            >
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">{g.label}</h3>
                <span className="text-[11px] font-mono text-slate-400">
                  {g.items.filter((i) => i.status === 'PASS').length}/{g.items.length} PASS
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 text-slate-400 text-[11px]">
                    <tr>
                      <th className="px-4 py-2 font-medium">Verificação</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">Medição Real</th>
                      <th className="px-4 py-2 font-medium text-right">Latência</th>
                      <th className="px-4 py-2 font-medium">Diagnóstico</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {g.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                          {item.label}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                          {item.measuredValue}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                          {item.latencyMs !== null ? `${item.latencyMs} ms` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 text-[11px] leading-snug max-w-[460px]">
                          {item.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="border border-slate-800 bg-[#0d1320] rounded-lg px-5 py-8 text-center text-xs text-slate-400">
          Clique em <strong className="text-white">Executar Validação VUC</strong> para testar ao vivo todas as 6 fontes vetoriais do OpenInfraMap, SINmaps/SINDAT, Open Data, Solar FV (ONS + ANEEL MMGD) e as 12 APIs do ONS.
        </div>
      )}

      {/* Honest Inventory: Cloned / Live vs. Missing External Infra */}
      <section className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
        <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800">
          <h3 className="text-xs font-semibold text-white">
            Inventário Honesto: O que está implementado vs. infraestrutura externa opcional
          </h3>
        </div>
        <div className="divide-y divide-slate-800/70">
          {OIM_IMPLEMENTATION_GAPS.map((gap) => (
            <div key={gap.component} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs">
              <div className="space-y-0.5 max-w-3xl">
                <div className="font-medium text-slate-100">{gap.component}</div>
                <div className="text-[11px] text-slate-400 leading-relaxed">{gap.detail}</div>
              </div>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] border whitespace-nowrap ${
                  gap.status === 'external_only'
                    ? 'bg-slate-800/80 text-slate-300 border-slate-700'
                    : 'bg-sky-950/60 text-sky-300 border-sky-800/60'
                }`}
              >
                {gap.status === 'implemented_client'
                  ? 'IMPLEMENTADO'
                  : gap.status === 'live_proxy'
                    ? 'AO VIVO (PROXY)'
                    : 'EXTERNO OPCIONAL'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
