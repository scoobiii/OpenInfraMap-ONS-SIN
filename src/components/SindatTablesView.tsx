import { Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SINDAT_TABLES } from '../shared/onsCatalog';

interface TableSummary {
  id: number;
  label: string;
  category: string;
  count: number;
}

interface TableResponse {
  tableId: number;
  name: string;
  totalCount: number;
  limit: number;
  offset: number;
  fields: Array<{ name: string; alias: string; type: string }>;
  rows: Array<Record<string, unknown>>;
  sourceUrl: string;
  fetchedAt: string;
}

interface SindatTablesViewProps {
  tableCounts: TableSummary[];
}

export function SindatTablesView({ tableCounts }: SindatTablesViewProps) {
  const [activeTableId, setActiveTableId] = useState<number>(8);
  const [data, setData] = useState<TableResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [filterText, setFilterText] = useState('');
  const limit = 40;

  useEffect(() => {
    let cancelled = false;
    async function loadTable() {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch(
          `/api/sinmaps/table/${activeTableId}?limit=${limit}&offset=${offset}`
        );
        if (!resp.ok) {
          const errJson = (await resp.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(errJson?.error || `HTTP ${resp.status}`);
        }
        const json = (await resp.json()) as TableResponse;
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao carregar tabela');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadTable();
    return () => {
      cancelled = true;
    };
  }, [activeTableId, offset]);

  const visibleFields = useMemo(() => {
    if (!data) return [];
    return data.fields
      .filter((f) => f.name !== 'OBJECTID' && f.type !== 'esriFieldTypeOID')
      .slice(0, 8);
  }, [data]);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return data.rows;
    return data.rows.filter((row) =>
      Object.values(row).some((val) =>
        val !== null && val !== undefined && String(val).toLowerCase().includes(q)
      )
    );
  }, [data, filterText]);

  const currentMeta = SINDAT_TABLES.find((t) => t.id === activeTableId);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
      {/* Sidebar selector */}
      <aside className="space-y-1">
        <div className="text-xs font-semibold text-slate-300 px-3 pb-2">
          Tabelas SINDAT / MAP_TB
        </div>
        {SINDAT_TABLES.map((tbl) => {
          const count = tableCounts.find((c) => c.id === tbl.id)?.count;
          const active = tbl.id === activeTableId;
          return (
            <button
              key={tbl.id}
              type="button"
              onClick={() => {
                setActiveTableId(tbl.id);
                setOffset(0);
                setFilterText('');
              }}
              className={`w-full text-left px-3 py-2 rounded-md transition-colors flex items-center justify-between gap-2 text-xs ${
                active
                  ? 'bg-sky-600/20 text-sky-200 border border-sky-500/40'
                  : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <span className="truncate">{tbl.label}</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                {count !== undefined ? count.toLocaleString('pt-BR') : '—'}
              </span>
            </button>
          );
        })}
      </aside>

      {/* Main data table */}
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs text-slate-400">
              {currentMeta?.category ?? 'Equipamentos'} · ArcGIS FeatureServer Table {activeTableId}
            </div>
            <h2 className="text-xl font-semibold text-white mt-0.5">
              {currentMeta?.label ?? data?.name ?? 'Equipamentos SINDAT'}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar página atual..."
                aria-label="Filtrar registros da tabela"
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 w-56"
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
              {data ? `${data.totalCount.toLocaleString('pt-BR')} registros` : '—'}
            </span>
          </div>
        </div>

        {error && (
          <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md px-3.5 py-2.5">
            {error}
          </div>
        )}

        <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-300">
                <tr>
                  {visibleFields.map((field) => (
                    <th
                      key={field.name}
                      className="px-3.5 py-2.5 font-medium whitespace-nowrap"
                    >
                      {field.alias}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading && (
                  <tr>
                    <td
                      colSpan={Math.max(visibleFields.length, 1)}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                        Consultando SINDAT ao vivo...
                      </span>
                    </td>
                  </tr>
                )}
                {!loading && filteredRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={Math.max(visibleFields.length, 1)}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      Nenhum registro encontrado nesta página.
                    </td>
                  </tr>
                )}
                {!loading &&
                  filteredRows.map((row, idx) => (
                    <tr
                      key={`${activeTableId}-${offset}-${idx}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      {visibleFields.map((field) => {
                        const raw = row[field.name];
                        const text =
                          raw === null || raw === undefined
                            ? '—'
                            : String(raw).trim() || '—';
                        const isNum = typeof raw === 'number';
                        return (
                          <td
                            key={field.name}
                            className={`px-3.5 py-2 text-slate-200 whitespace-nowrap max-w-[260px] truncate ${
                              isNum ? 'font-mono tabular-nums text-right' : ''
                            }`}
                            title={text}
                          >
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              {data
                ? `Mostrando ${offset + 1}–${Math.min(offset + limit, data.totalCount)} de ${data.totalCount.toLocaleString('pt-BR')}`
                : '—'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={offset === 0 || loading}
                onClick={() => setOffset((o) => Math.max(0, o - limit))}
                className="px-3 py-1 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={!data || offset + limit >= data.totalCount || loading}
                onClick={() => setOffset((o) => o + limit)}
                className="px-3 py-1 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                Próxima
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
