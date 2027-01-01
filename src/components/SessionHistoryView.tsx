import type { User } from 'firebase/auth';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Info,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  Save,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
} from '../lib/firebase';
import {
  deleteApiProbeHistory,
  deleteSearchHistory,
  fetchApiProbeHistory,
  fetchSavedAssets,
  fetchSearchHistory,
  removeSavedAsset,
  updateUserSessionPreferences,
  type ApiHistoryItem,
  type SavedAssetItem,
  type SearchHistoryItem,
  type UserSessionRecord,
} from '../lib/userSessionStore';
import { formatKv } from '../utils/onsParsers';

interface ServerHealthStatus {
  sintegreConfigured: boolean;
  arcgisTokenConfigured: boolean;
  restrictedArcgisFolders: string[];
}

interface SessionHistoryViewProps {
  user: User | null;
  authReady: boolean;
  session: UserSessionRecord | null;
  serverHealth: ServerHealthStatus | null;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onRegisterEmail: (email: string, password: string, displayName: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onReloadUser: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSessionHintSaved: (hint: string) => void;
  onNavigateApis: () => void;
}

function formatDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(ms));
}

export function SessionHistoryView({
  user,
  authReady,
  session,
  serverHealth,
  onSignInGoogle,
  onSignInEmail,
  onRegisterEmail,
  onResetPassword,
  onResendVerification,
  onReloadUser,
  onSignOut,
  onSessionHintSaved,
  onNavigateApis,
}: SessionHistoryViewProps) {
  const [apiHistory, setApiHistory] = useState<ApiHistoryItem[]>([]);
  const [savedAssets, setSavedAssets] = useState<SavedAssetItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [hintDraft, setHintDraft] = useState(session?.sintegreUsernameHint ?? '');
  const [savingHint, setSavingHint] = useState(false);
  const [hintSavedMsg, setHintSavedMsg] = useState<string | null>(null);

  // Email/Password login state
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    setHintDraft(session?.sintegreUsernameHint ?? '');
  }, [session?.sintegreUsernameHint]);

  const loadAll = useCallback(async () => {
    if (!authReady || !user) {
      setApiHistory([]);
      setSavedAssets([]);
      setSearchHistory([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [apis, assets, searches] = await Promise.all([
        fetchApiProbeHistory(user.uid),
        fetchSavedAssets(user.uid),
        fetchSearchHistory(user.uid),
      ]);
      setApiHistory(apis);
      setSavedAssets(assets);
      setSearchHistory(searches);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Falha ao carregar histórico da sua sessão no Firestore.'
      );
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setAuthBusy(true);
    try {
      if (authMode === 'login') {
        await onSignInEmail(emailInput.trim(), passwordInput);
      } else if (authMode === 'register') {
        await onRegisterEmail(emailInput.trim(), passwordInput, nameInput.trim());
        setInfoMsg(
          'Conta criada! Enviamos um e-mail de verificação. Confirme o link para liberar gravação segura no Firestore.'
        );
      } else {
        await onResetPassword(emailInput.trim());
        setInfoMsg('E-mail de redefinição de senha enviado (verifique caixa de entrada e spam).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação por e-mail.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveHint(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingHint(true);
    setHintSavedMsg(null);
    try {
      await updateUserSessionPreferences(user.uid, {
        sintegreUsernameHint: hintDraft,
      });
      onSessionHintSaved(hintDraft.trim());
      setHintSavedMsg('Identificador não-secreto salvo na sua sessão.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao salvar identificador SINtegre.'
      );
    } finally {
      setSavingHint(false);
    }
  }

  async function handleDeleteApiEntry(id: string) {
    if (!user) return;
    await deleteApiProbeHistory(user.uid, id);
    setApiHistory((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleRemoveAsset(id: string) {
    if (!user) return;
    await removeSavedAsset(user.uid, id);
    setSavedAssets((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleDeleteSearch(id: string) {
    if (!user) return;
    await deleteSearchHistory(user.uid, id);
    setSearchHistory((prev) => prev.filter((item) => item.id !== id));
  }

  const emailUnverified = Boolean(user && !user.emailVerified);

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="text-xs text-slate-400">
            Persistência Cloud Firestore · Isolada por UID
          </div>
          <h2 className="text-xl font-semibold text-white mt-0.5">
            Minha Sessão, Histórico e Integrações ONS
          </h2>
        </div>

        {user && (
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-medium text-white">
                {user.displayName || 'Usuário'}
              </div>
              <div className="text-[11px] text-slate-400">
                {user.email}{' '}
                {user.emailVerified ? (
                  <span className="text-emerald-400">· verificado</span>
                ) : (
                  <span className="text-amber-400">· pendente</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        )}
      </div>

      {/* Email verification notice for classic Email/Password accounts */}
      {emailUnverified && (
        <div className="border border-amber-800/70 bg-amber-950/40 rounded-lg px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <Mail className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Seu e-mail ainda não foi verificado. As regras de segurança do Firestore exigem{' '}
              <code className="font-mono">email_verified == true</code> para salvar alterações.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void onResendVerification()
                  .then(() => setInfoMsg('Link de verificação reenviado para seu e-mail.'))
                  .catch((e) => setError(e instanceof Error ? e.message : 'Erro ao reenviar.'));
              }}
              className="px-2.5 py-1 rounded border border-amber-700 text-amber-200 hover:bg-amber-900/50 whitespace-nowrap"
            >
              Reenviar link
            </button>
            <button
              type="button"
              onClick={() => void onReloadUser()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white hover:bg-amber-500 whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Já verifiquei</span>
            </button>
          </div>
        </div>
      )}

      {/* Server-side credential status + Auth panel */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Status das Fontes e Credenciais no Servidor
          </h3>
          <dl className="divide-y divide-slate-800/70 text-xs">
            <div className="py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-300">Carga, EnergiaAgora e Hidrologia</dt>
              <dd className="text-emerald-400 font-medium">Públicas ao vivo</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-300">
                9 APIs restritas (<code className="font-mono text-slate-200">integra.ons.org.br</code>)
              </dt>
              <dd
                className={
                  serverHealth?.sintegreConfigured
                    ? 'text-emerald-400 font-medium'
                    : 'text-amber-400 font-medium'
                }
              >
                {serverHealth?.sintegreConfigured
                  ? 'Credenciais configuradas'
                  : '401 SINTEGRE_CREDENTIALS_REQUIRED'}
              </dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-300">
                Pastas ArcGIS restritas (
                {serverHealth?.restrictedArcgisFolders?.join(', ') ||
                  'BDIT, Integrador_PRD, PUBLIC, SINMapSGBDIT_PRD'}
                )
              </dt>
              <dd
                className={
                  serverHealth?.arcgisTokenConfigured
                    ? 'text-emerald-400 font-medium'
                    : 'text-amber-400 font-medium'
                }
              >
                {serverHealth?.arcgisTokenConfigured
                  ? 'Token configurado'
                  : '499 Token Required (opcional)'}
              </dd>
            </div>
            <div className="py-2 flex flex-col gap-1">
              <dt className="text-slate-400">Banco Firestore</dt>
              <dd className="font-mono text-[11px] text-slate-300 break-all">
                {FIREBASE_PROJECT_ID} / {FIRESTORE_DATABASE_ID}
              </dd>
            </div>
          </dl>

          <div className="flex items-start gap-2 rounded-md border border-sky-900/60 bg-sky-950/30 p-3 text-[11px] text-sky-200 leading-relaxed">
            <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <span>
              <strong>Conta do app ≠ Conta SINtegre:</strong> entrar com Google ou E-mail/Senha isola
              apenas sua sessão e histórico no Firestore. Sua credencial ONS-SINtegre (
              <code className="font-mono">ONS_SINTEGRE_USERNAME</code> /{' '}
              <code className="font-mono">ONS_SINTEGRE_PASSWORD</code>) pode ser de outra conta e
              fica somente nas variáveis de ambiente do servidor.
            </span>
          </div>
        </div>

        <div className="border border-slate-800 bg-[#0d1320] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">
            {user ? 'Preferências Persistidas da Sessão' : 'Entrar na Sessão (E-mail/Senha ou Google)'}
          </h3>

          {user && session ? (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-800 rounded-md p-3">
                  <dt className="text-slate-400 text-[11px]">Subsistema padrão</dt>
                  <dd className="font-mono text-white mt-0.5">{session.preferredArea}</dd>
                </div>
                <div className="border border-slate-800 rounded-md p-3">
                  <dt className="text-slate-400 text-[11px]">Janela de carga</dt>
                  <dd className="font-mono text-white mt-0.5">{session.preferredDays} dias</dd>
                </div>
                <div className="border border-slate-800 rounded-md p-3">
                  <dt className="text-slate-400 text-[11px]">Filtro de tensão</dt>
                  <dd className="font-mono text-white mt-0.5">{session.voltageFilter}</dd>
                </div>
                <div className="border border-slate-800 rounded-md p-3">
                  <dt className="text-slate-400 text-[11px]">Última aba</dt>
                  <dd className="font-mono text-white mt-0.5">{session.lastTab}</dd>
                </div>
              </dl>

              <form onSubmit={(e) => void handleSaveHint(e)} className="space-y-2">
                <label htmlFor="sintegre-hint" className="block text-[11px] text-slate-300">
                  Lembrete de login SINtegre (pode ser outra conta — apenas usuário/e-mail, sem senha)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="sintegre-hint"
                    type="text"
                    maxLength={120}
                    value={hintDraft}
                    onChange={(e) => setHintDraft(e.target.value)}
                    placeholder="ex: agente@empresa.com.br"
                    className="flex-1 px-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    disabled={savingHint}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingHint ? 'Salvando...' : 'Salvar'}</span>
                  </button>
                </div>
                {hintSavedMsg && <p className="text-[11px] text-emerald-400">{hintSavedMsg}</p>}
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Classic mode switcher */}
              <div className="flex items-center gap-1 border-b border-slate-800 pb-2 text-xs">
                {(
                  [
                    { id: 'login', label: 'Entrar com E-mail' },
                    { id: 'register', label: 'Criar Conta' },
                    { id: 'reset', label: 'Esqueci a Senha' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setAuthMode(tab.id);
                      setError(null);
                      setInfoMsg(null);
                    }}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${
                      authMode === tab.id
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
                {authMode === 'register' && (
                  <div className="space-y-1">
                    <label htmlFor="auth-name" className="block text-[11px] text-slate-300">
                      Nome
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      maxLength={80}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Seu nome"
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="auth-email" className="block text-[11px] text-slate-300">
                    E-mail (pode ser diferente da sua conta Google)
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="voce@empresa.com.br"
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>

                {authMode !== 'reset' && (
                  <div className="space-y-1">
                    <label htmlFor="auth-password" className="block text-[11px] text-slate-300">
                      Senha
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-60 transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {authBusy
                      ? 'Processando...'
                      : authMode === 'login'
                        ? 'Entrar com E-mail e Senha'
                        : authMode === 'register'
                          ? 'Criar Conta por E-mail'
                          : 'Enviar Link de Redefinição'}
                  </span>
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-800" />
                <span className="text-[11px] text-slate-500">ou</span>
                <div className="h-px flex-1 bg-slate-800" />
              </div>

              <button
                type="button"
                onClick={() => void onSignInGoogle()}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-white hover:bg-slate-800 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5 text-sky-400" />
                <span>Entrar com Google clássico</span>
              </button>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Cada método cria/acessa sua sessão isolada por <code className="font-mono">uid</code> no
                Firestore (aba ativa, filtros de tensão, camadas do mapa, ativos favoritos e histórico de APIs).
              </p>
            </div>
          )}
        </div>
      </section>

      {infoMsg && (
        <div className="text-xs text-emerald-300 bg-emerald-950/50 border border-emerald-800/60 rounded-md px-3.5 py-2.5">
          {infoMsg}
        </div>
      )}

      {error && (
        <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md px-3.5 py-2.5">
          {error}
        </div>
      )}

      {user && (
        <>
          {/* Saved SINmaps Assets */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-sky-400" />
                <span>Ativos Salvos ({savedAssets.length})</span>
              </h3>
            </div>

            {savedAssets.length === 0 ? (
              <div className="border border-slate-800 bg-[#0d1320] rounded-lg px-4 py-6 text-xs text-slate-400">
                {loading
                  ? 'Carregando ativos salvos...'
                  : 'Nenhum ativo salvo ainda. Clique em uma linha, subestação ou usina no Mapa SIN e use "Salvar ativo".'}
              </div>
            ) : (
              <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Ativo</th>
                      <th className="px-4 py-2.5 font-medium">Origem</th>
                      <th className="px-4 py-2.5 font-medium">Código</th>
                      <th className="px-4 py-2.5 font-medium text-right">Tensão</th>
                      <th className="px-4 py-2.5 font-medium text-right">Salvo em</th>
                      <th className="px-4 py-2.5 font-medium text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {savedAssets.map((asset) => (
                      <tr key={asset.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-medium text-slate-100">
                          <div>{asset.title}</div>
                          {asset.subtitle && (
                            <div className="text-[11px] text-slate-400 font-normal">
                              {asset.subtitle}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                          {asset.sourceLabel}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {asset.equipmentCode || '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-200 whitespace-nowrap">
                          {asset.voltageKv !== null ? formatKv(asset.voltageKv) : '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                          {formatDateTime(asset.createdAtMs)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleRemoveAsset(asset.id)}
                            aria-label={`Remover ${asset.title}`}
                            className="text-slate-400 hover:text-rose-400 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* API Probe History */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-400" />
                <span>Histórico de Testes de API ({apiHistory.length})</span>
              </h3>
              <button
                type="button"
                onClick={onNavigateApis}
                className="text-xs text-sky-400 hover:text-sky-300"
              >
                Abrir API Explorer
              </button>
            </div>

            {apiHistory.length === 0 ? (
              <div className="border border-slate-800 bg-[#0d1320] rounded-lg px-4 py-6 text-xs text-slate-400">
                {loading
                  ? 'Carregando histórico de APIs...'
                  : 'Nenhum teste registrado ainda. Clique em "Testar ao vivo" em qualquer API no API Explorer.'}
              </div>
            ) : (
              <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">API</th>
                        <th className="px-4 py-2.5 font-medium">Resultado</th>
                        <th className="px-4 py-2.5 font-medium text-right">Latência</th>
                        <th className="px-4 py-2.5 font-medium text-right">Registros</th>
                        <th className="px-4 py-2.5 font-medium text-right">Executado em</th>
                        <th className="px-4 py-2.5 font-medium text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {apiHistory.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                            {item.apiSlug}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${
                                item.ok ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {item.ok ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              HTTP {item.httpStatus} · {item.code}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-300 whitespace-nowrap">
                            {item.latencyMs} ms
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-300 whitespace-nowrap">
                            {item.recordCount !== null
                              ? item.recordCount.toLocaleString('pt-BR')
                              : '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                            {formatDateTime(item.createdAtMs)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteApiEntry(item.id)}
                              aria-label={`Excluir teste ${item.apiSlug}`}
                              className="text-slate-400 hover:text-rose-400 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* Search History */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-sky-400" />
              <span>Histórico de Buscas ({searchHistory.length})</span>
            </h3>
            {searchHistory.length === 0 ? (
              <div className="border border-slate-800 bg-[#0d1320] rounded-lg px-4 py-6 text-xs text-slate-400">
                {loading
                  ? 'Carregando buscas...'
                  : 'Nenhuma busca registrada ainda. Faça uma pesquisa no CKAN Dados Abertos ONS no API Explorer.'}
              </div>
            ) : (
              <div className="border border-slate-800 rounded-lg overflow-hidden bg-[#0d1320]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 border-b border-slate-800 text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Escopo</th>
                      <th className="px-4 py-2.5 font-medium">Consulta</th>
                      <th className="px-4 py-2.5 font-medium text-right">Resultados</th>
                      <th className="px-4 py-2.5 font-medium text-right">Data</th>
                      <th className="px-4 py-2.5 font-medium text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {searchHistory.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2 text-slate-300 uppercase font-mono text-[11px]">
                          {s.scope}
                        </td>
                        <td className="px-4 py-2 text-slate-100">{s.query}</td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-300">
                          {s.resultCount}
                        </td>
                        <td className="px-4 py-2 font-mono tabular-nums text-right text-slate-400 whitespace-nowrap">
                          {formatDateTime(s.createdAtMs)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteSearch(s.id)}
                            aria-label={`Excluir busca ${s.query}`}
                            className="text-slate-400 hover:text-rose-400 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
