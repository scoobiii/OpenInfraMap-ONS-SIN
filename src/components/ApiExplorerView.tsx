import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  Play,
  Search,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { recordApiProbeHistory, recordSearchHistory } from '../lib/userSessionStore';
import {
  ONS_API_CATALOG,
  type ApiAccessMode,
  type OnsApiDescriptor,
  type OnsApiProbeResult,
} from '../shared/onsCatalog';
import { collectAllApiTags, filterOnsApis } from '../utils/onsParsers';

interface ApiExplorerViewProps {
  user: User | null;
  onRequestSignIn?: () => void;
}

interface CkanPackage {
  id: string;
  name: string;
  title: string;
  notes?: string;
  metadata_modified?: string;
  resources?: Array<{ id: string; format?: string; name?: string; url?: string }>;
}

export function ApiExplorerView({ user, onRequestSignIn }: ApiExplorerViewProps) {
  const [apis, setApis] = useState<readonly OnsApiDescriptor[]>(ONS_API_CATALOG);
  const [sintegreConfigured, setSintegreConfigured] = useState(false);
  const [baseUrl, setBaseUrl] = useState('https://integra.ons.org.br');
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [accessFilter, setAccessFilter] = useState<'all' | ApiAccessMode>('all');
  const [probingSlug, setProbingSlug] = useState<string | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, OnsApiProbeResult>>({});

  const [ckanQuery, setCkanQuery] = useState('transmissao');
  const [ckanResults, setCkanResults] = useState<CkanPackage[]>([]);
  const [ckanLoading, setCkanLoading] = useState(false);
  const [ckanError, setCkanError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      try {
        const resp = await fetch('/api/ons/apis');
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          sintegreConfigured: boolean;
          baseUrl: string;
          apis: OnsApiDescriptor[];
        };
        if (!cancelled) {
          setSintegreConfigured(json.sintegreConfigured);
          setBaseUrl(json.baseUrl);
          setApis(json.apis);
        }
      } catch {
        // leave static descriptor metadata visible; live probe handles errors
      }
    }
    void loadCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  const allTags = useMemo(() => collectAllApiTags(apis), [apis]);
  const filteredApis = useMemo(
    () => filterOnsApis(apis, search, selectedTag, accessFilter),
    [apis, search, selectedTag, accessFilter]
  );

  async function probeApi(slug: string) {
    setProbingSlug(slug);
    const descriptor = apis.find((a) => a.slug === slug);
    try {
      const resp = await fetch(`/api/ons/apis/${encodeURIComponent(slug)}/probe`, {
        method: 'POST',
      });
      const json = (await resp.json()) as OnsApiProbeResult;
      setProbeResults((prev) => ({ ...prev, [slug]: json }));
      if (user && descriptor) {
        void recordApiProbeHistory(user.uid, descriptor.accessMode, json).catch(
          (err) => console.error('Failed to persist API probe history:', err)
        );
      }
    } catch (err) {
      const fallbackErr: OnsApiProbeResult = {
        slug,
        ok: false,
        status: 500,
        code: 'UPSTREAM_ERROR',
        sourceUrl: `${baseUrl}`,
        fetchedAt: new Date().toISOString(),
        latencyMs: 0,
        recordCount: null,
        message: err instanceof Error ? err.message : 'Erro de rede',
        sample: null,
      };
      setProbeResults((prev) => ({
        ...prev,
        [slug]: fallbackErr,
      }));
      if (user && descriptor) {
        void recordApiProbeHistory(user.uid, descriptor.accessMode, fallbackErr).catch(
          (e) => console.error('Failed to persist failed API probe history:', e)
        );
      }
    } finally {
      setProbingSlug(null);
    }
  }

  async function searchCkan(persist = false) {
    setCkanLoading(true);
    setCkanError(null);
    try {
      const resp = await fetch(
        `/api/ons/ckan/packages?q=${encodeURIComponent(ckanQuery)}&rows=12`
      );
      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(errJson?.error || `HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as { results: CkanPackage[] };
      const results = json.results ?? [];
      setCkanResults(results);
      if (persist && user && ckanQuery.trim()) {
        void recordSearchHistory(user.uid, 'ckan', ckanQuery.trim(), results.length).catch(
          (err) => console.error('Failed to persist search history:', err)
        );
      }
    } catch (err) {
      setCkanError(err instanceof Error ? err.message : 'Erro ao consultar CKAN ONS');
    } finally {
      setCkanLoading(false);
    }
  }

  useEffect(() => {
    void searchCkan(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="text-xs text-slate-400">
            ONS SINtegre API Explorer · Gateway {baseUrl}
          </div>
          <h2 className="text-xl font-semibold text-white mt-0.5">
            Catálogo de 12 APIs ONS (OpenAPI / production)
          </h2>
        </div>

        <div className="text-xs text-slate-300 text-right space-y-0.5">
          <div>
            Credenciais SINtegre no servidor:{' '}
            <span
              className={
                sintegreConfigured
                  ? 'text-emerald-400 font-medium'
                  : 'text-amber-400 font-medium'
              }
            >
              {sintegreConfigured ? 'Configuradas' : 'Ausentes (somente feeds públicos)'}
            </span>
          </div>
          {!user && (
            <button
              type="button"
              onClick={() => onRequestSignIn?.()}
              className="text-[11px] text-sky-400 hover:text-sky-300"
            >
              Entrar para gravar histórico dos testes na sua sessão
            </button>
          )}
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar APIs por nome, descrição ou tag..."
              aria-label="Filtrar APIs do ONS"
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-md">
            {[
              { id: 'all', label: `Todas (${apis.length})` },
              {
                id: 'public_live',
                label: `Públicas ao vivo (${apis.filter((a) => a.accessMode === 'public_live').length})`,
              },
              {
                id: 'sintegre_auth',
                label: `Auth SINtegre (${apis.filter((a) => a.accessMode === 'sintegre_auth').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAccessFilter(tab.id as 'all' | ApiAccessMode)}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  accessFilter === tab.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tag filter buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTag('')}
            className={`px-2 py-1 text-[11px] rounded border transition-colors ${
              selectedTag === ''
                ? 'bg-slate-200 text-slate-900 border-slate-200 font-medium'
                : 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
            }`}
          >
            Todas as tags
          </button>
          {allTags.slice(0, 18).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag((curr) => (curr === tag ? '' : tag))}
              className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                selectedTag === tag
                  ? 'bg-sky-600 text-white border-sky-500 font-medium'
                  : 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {/* API Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
        {filteredApis.map((api) => {
          const probe = probeResults[api.slug];
          const isProbing = probingSlug === api.slug;
          const isPublic = api.accessMode === 'public_live';

          return (
            <article
              key={api.slug}
              className="border border-slate-800 bg-[#0d1320] rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">
                    {api.environment} · {api.spec} ·{' '}
                    <span className={isPublic ? 'text-emerald-400' : 'text-amber-400'}>
                      {isPublic ? 'Feed Público ONS' : 'JWT SINtegre'}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white mt-0.5 flex items-center gap-1.5">
                    {!isPublic && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    <span>{api.name}</span>
                  </h3>
                </div>
                <a
                  href={api.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Abrir documentação de ${api.name}`}
                  className="text-slate-400 hover:text-sky-300 p-1 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed flex-1">
                {api.description}
              </p>

              <div className="text-[11px] text-slate-500">
                {api.tags.join(' · ')}
              </div>

              <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
                <code className="text-[11px] font-mono text-slate-400 truncate">
                  {api.publicEquivalent ?? api.gatewayPath}
                </code>
                <button
                  type="button"
                  disabled={isProbing}
                  onClick={() => void probeApi(api.slug)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800 hover:border-sky-500/60 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                >
                  {isProbing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3 text-sky-400" />
                  )}
                  <span>Testar ao vivo</span>
                </button>
              </div>

              {probe && (
                <div
                  className={`rounded-md border p-2.5 text-[11px] space-y-1.5 ${
                    probe.ok
                      ? 'border-emerald-800/70 bg-emerald-950/30 text-emerald-200'
                      : 'border-amber-800/70 bg-amber-950/25 text-amber-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      {probe.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      HTTP {probe.status} · {probe.code}
                    </span>
                    <span className="text-slate-400">{probe.latencyMs} ms</span>
                  </div>
                  <p className="text-slate-300 leading-snug">{probe.message}</p>
                  {probe.sample !== null && probe.sample !== undefined && (
                    <pre className="mt-1 p-2 bg-slate-950/90 border border-slate-800 rounded text-[10px] font-mono text-slate-300 overflow-x-auto max-h-32">
                      {JSON.stringify(probe.sample, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Live ONS CKAN Open Data Explorer */}
      <section className="pt-4 border-t border-slate-800 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">
              Dados Abertos ONS (CKAN ao vivo)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Consulta direta em https://dados.ons.org.br/api/3/action/package_search
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void searchCkan(true);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={ckanQuery}
              onChange={(e) => setCkanQuery(e.target.value)}
              placeholder="Buscar dataset (ex: transmissao, carga)..."
              aria-label="Buscar datasets no CKAN do ONS"
              className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 w-64"
            />
            <button
              type="submit"
              disabled={ckanLoading}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
            >
              {ckanLoading ? 'Buscando...' : 'Buscar'}
            </button>
          </form>
        </div>

        {ckanError && (
          <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded px-3 py-2">
            {ckanError}
          </div>
        )}

        <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Dataset</th>
                  <th className="px-4 py-2.5 font-medium">Slug</th>
                  <th className="px-4 py-2.5 font-medium">Formatos</th>
                  <th className="px-4 py-2.5 font-medium text-right">Atualização</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ckanResults.map((pkg) => {
                  const formats = Array.from(
                    new Set((pkg.resources ?? []).map((r) => r.format).filter(Boolean))
                  ).join(', ');
                  return (
                    <tr key={pkg.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-100">
                        <a
                          href={`https://dados.ons.org.br/dataset/${pkg.name}`}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:text-sky-300 inline-flex items-center gap-1"
                        >
                          {pkg.title}
                        </a>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                        {pkg.name}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{formats || '—'}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                        {pkg.metadata_modified?.slice(0, 10) ?? '—'}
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
