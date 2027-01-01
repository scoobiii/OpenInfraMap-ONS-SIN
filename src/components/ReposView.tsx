import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import {
  OPENINFRAMAP_REPOS,
  RESTRICTED_ARCGIS_FOLDERS,
} from '../shared/onsCatalog';

export function ReposView() {
  const [copiedRepo, setCopiedRepo] = useState<string | null>(null);

  async function copyCommand(name: string, cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedRepo(name);
      window.setTimeout(() => setCopiedRepo(null), 1800);
    } catch {
      setCopiedRepo(null);
    }
  }

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-8">
      <div className="border-b border-slate-800 pb-4">
        <div className="text-xs text-slate-400">
          Ecossistema OpenInfraMap & Integração ONS SINmaps
        </div>
        <h2 className="text-xl font-semibold text-white mt-0.5">
          Repositórios Oficiais, Dependências e Arquitetura
        </h2>
      </div>

      {/* Repo matrix */}
      <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-medium">Repositório</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Papel no Ecossistema</th>
                <th className="px-4 py-2.5 font-medium text-right">Clone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {OPENINFRAMAP_REPOS.map((repo) => {
                const statusLabel =
                  repo.status === 'active'
                    ? repo.forkRecommended
                      ? 'Ativo · Forkar'
                      : 'Ativo · Opcional'
                    : repo.status === 'upstream'
                      ? 'Upstream'
                      : 'Arquivado';
                const statusColor =
                  repo.status === 'active'
                    ? repo.forkRecommended
                      ? 'text-emerald-400'
                      : 'text-sky-400'
                    : repo.status === 'upstream'
                      ? 'text-slate-300'
                      : 'text-slate-500';
                const copied = copiedRepo === repo.name;

                return (
                  <tr key={repo.name} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-slate-100 whitespace-nowrap">
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 hover:text-sky-300"
                      >
                        <span>{repo.name}</span>
                        <ExternalLink className="w-3 h-3 text-slate-500" />
                      </a>
                    </td>
                    <td className={`px-4 py-3 whitespace-nowrap font-medium ${statusColor}`}>
                      {statusLabel}
                    </td>
                    <td className="px-4 py-3 text-slate-300 max-w-xl">
                      {repo.role}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void copyCommand(repo.name, repo.cloneCmd)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 transition-colors"
                      >
                        {copied ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                        <span>{copied ? 'Copiado' : 'Copiar clone'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Integration boundaries */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">
            Fontes Públicas Conectadas ao Vivo
          </h3>
          <ul className="text-xs text-slate-300 space-y-1.5 leading-relaxed">
            <li>
              <code className="font-mono text-sky-300">openinframap.org/tiles/{'{z}/{x}/{y}'}.pbf</code>{' '}
              — vector tiles OSM (rede elétrica, telecom, petróleo e água).
            </li>
            <li>
              <code className="font-mono text-sky-300">sig.ons.org.br/.../SINDAT/MAP_FT</code>{' '}
              — GeoJSON ao vivo de Usinas, Subestações, LTs CA e HVDC.
            </li>
            <li>
              <code className="font-mono text-sky-300">sig.ons.org.br/.../SINDAT/MAP_TB</code>{' '}
              — 10 tabelas técnicas de equipamentos da Rede de Operação.
            </li>
            <li>
              <code className="font-mono text-sky-300">apicarga.ons.org.br/prd/*</code>{' '}
              — Carga Global Verificada e Programada por subsistema.
            </li>
            <li>
              <code className="font-mono text-sky-300">ons-aws-prod-opendata.s3.amazonaws.com</code>{' '}
              — Balanço horário 2026, EAR diário 2026 e cadastro de reservatórios.
            </li>
          </ul>
        </section>

        <section className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">
            Camadas que Exigem Credenciais Corporativas ONS
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            As 9 APIs restritas do gateway <code className="font-mono text-amber-300">integra.ons.org.br</code>{' '}
            (ApurTransmissao, DESSEM, Nexus, Operacao, PDP, ProcOpMPO, SGI-OP, SGPMR e Teleassistencia)
            exigem variáveis <code className="font-mono text-slate-100">ONS_SINTEGRE_USERNAME</code> e{' '}
            <code className="font-mono text-slate-100">ONS_SINTEGRE_PASSWORD</code> no servidor.
          </p>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pastas ArcGIS protegidas por token (<code className="font-mono">499 Token Required</code>):{' '}
            {RESTRICTED_ARCGIS_FOLDERS.join(', ')}. Configure <code className="font-mono">ONS_ARCGIS_TOKEN</code>{' '}
            no ambiente do servidor caso possua acesso institucional.
          </p>
        </section>
      </div>
    </div>
  );
}
