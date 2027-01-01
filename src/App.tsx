import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { FeatureCollection, Point } from 'geojson';
import { LogIn, RefreshCw, User as UserIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiExplorerView } from './components/ApiExplorerView';
import { EnergyHydroView } from './components/EnergyHydroView';
import { QwenHarnessView } from './components/QwenHarnessView';
import { ReposView } from './components/ReposView';
import { SessionHistoryView } from './components/SessionHistoryView';
import { SinMapView } from './components/SinMapView';
import { SindatTablesView } from './components/SindatTablesView';
import { VucValidationView } from './components/VucValidationView';
import { auth, googleProvider, testConnection } from './lib/firebase';
import type {
  SessionTabId,
  SubsystemCode,
  VoltageFilterId,
} from './lib/sessionValidation';
import {
  loadOrCreateUserSession,
  updateUserSessionPreferences,
  type UserSessionRecord,
} from './lib/userSessionStore';
import type {
  OnsBalancePoint,
  OnsEarPoint,
  OnsReservoirProperties,
} from './shared/onsCatalog';

interface SummaryResponse {
  layers: Array<{ id: number; key: string; label: string; count: number }>;
  tables: Array<{ id: number; label: string; category: string; count: number }>;
}

interface BalanceResponse {
  series: OnsBalancePoint[];
}

interface HydrologyResponse {
  earSeries: OnsEarPoint[];
  latestEarBySubsystem: OnsEarPoint[];
  reservoirsGeoJson: FeatureCollection<Point, OnsReservoirProperties>;
}

interface ServerHealthStatus {
  sintegreConfigured: boolean;
  arcgisTokenConfigured: boolean;
  restrictedArcgisFolders: string[];
}

const NAV_ITEMS: ReadonlyArray<{ id: Exclude<SessionTabId, 'session'>; label: string }> = [
  { id: 'map', label: 'Mapa SIN' },
  { id: 'tables', label: 'Equipamentos' },
  { id: 'energy', label: 'Carga & Hidro' },
  { id: 'apis', label: 'API Explorer' },
  { id: 'vuc', label: 'Validação VUC' },
  { id: 'harness', label: 'Harness & Qwen' },
  { id: 'repos', label: 'Repositórios' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<SessionTabId>('map');
  const [summary, setSummary] = useState<SummaryResponse>({ layers: [], tables: [] });
  const [balanceSeries, setBalanceSeries] = useState<OnsBalancePoint[]>([]);
  const [earSeries, setEarSeries] = useState<OnsEarPoint[]>([]);
  const [latestEar, setLatestEar] = useState<OnsEarPoint[]>([]);
  const [reservoirsGeoJson, setReservoirsGeoJson] = useState<FeatureCollection<
    Point,
    OnsReservoirProperties
  > | null>(null);
  const [serverHealth, setServerHealth] = useState<ServerHealthStatus | null>(null);
  const [loadingGlobal, setLoadingGlobal] = useState(false);
  const [customLayerSummary, setCustomLayerSummary] = useState<{
    name: string;
    count: number;
  } | null>(null);

  // Firebase Auth & per-user Firestore session state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<UserSessionRecord | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const prefTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<
    Partial<{
      lastTab: SessionTabId;
      preferredArea: SubsystemCode;
      preferredDays: 3 | 7 | 14;
      voltageFilter: VoltageFilterId;
      layerPrefs: Record<string, boolean>;
    }>
  >({});

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setSession(null);
        return;
      }
      if (!currentUser.emailVerified) {
        setSession(null);
        return;
      }
      void (async () => {
        try {
          const rec = await loadOrCreateUserSession(currentUser);
          setSession(rec);
          setActiveTab(rec.lastTab);
          setAuthError(null);
        } catch (err) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Erro ao carregar sessão do Firestore.'
          );
        }
      })();
    });
    return unsubscribe;
  }, []);

  const schedulePreferenceSave = useCallback(
    (
      patch: Partial<{
        lastTab: SessionTabId;
        preferredArea: SubsystemCode;
        preferredDays: 3 | 7 | 14;
        voltageFilter: VoltageFilterId;
        layerPrefs: Record<string, boolean>;
      }>
    ) => {
      if (!user || !user.emailVerified) return;
      setSession((prev) => (prev ? { ...prev, ...patch } : prev));
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
      if (prefTimerRef.current !== null) {
        window.clearTimeout(prefTimerRef.current);
      }
      const targetUid = user.uid;
      prefTimerRef.current = window.setTimeout(() => {
        const merged = pendingPatchRef.current;
        pendingPatchRef.current = {};
        prefTimerRef.current = null;
        void updateUserSessionPreferences(targetUid, merged).catch((err) => {
          console.error('Failed to persist session preferences:', err);
        });
      }, 1200);
    },
    [user]
  );

  useEffect(() => {
    return () => {
      if (prefTimerRef.current !== null) {
        window.clearTimeout(prefTimerRef.current);
      }
    };
  }, []);

  const handleSelectTab = useCallback(
    (tab: SessionTabId) => {
      setActiveTab(tab);
      if (user && user.emailVerified) {
        schedulePreferenceSave({ lastTab: tab });
      }
    },
    [user, schedulePreferenceSave]
  );

  const handleSignInGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Não foi possível concluir o login Google.'
      );
    }
  }, []);

  const handleSignInEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const handleRegisterEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      setAuthError(null);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName) {
        await updateProfile(cred.user, { displayName });
      }
      await sendEmailVerification(cred.user);
    },
    []
  );

  const handleResetPassword = useCallback(async (email: string) => {
    setAuthError(null);
    await sendPasswordResetEmail(auth, email);
  }, []);

  const handleResendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const handleReloadUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    const refreshed = auth.currentUser;
    setUser(refreshed);
    if (refreshed.emailVerified) {
      const rec = await loadOrCreateUserSession(refreshed);
      setSession(rec);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setSession(null);
  }, []);

  const loadGlobalData = useCallback(async () => {
    setLoadingGlobal(true);
    try {
      const [healthResp, sumResp, balResp, hydroResp] = await Promise.allSettled([
        fetch('/api/health'),
        fetch('/api/sinmaps/summary'),
        fetch('/api/ons/energia-agora'),
        fetch('/api/ons/hidrologia'),
      ]);

      if (healthResp.status === 'fulfilled' && healthResp.value.ok) {
        const h = (await healthResp.value.json()) as ServerHealthStatus;
        setServerHealth(h);
      }
      if (sumResp.status === 'fulfilled' && sumResp.value.ok) {
        const s = (await sumResp.value.json()) as SummaryResponse;
        setSummary({ layers: s.layers ?? [], tables: s.tables ?? [] });
      }
      if (balResp.status === 'fulfilled' && balResp.value.ok) {
        const b = (await balResp.value.json()) as BalanceResponse;
        setBalanceSeries(b.series ?? []);
      }
      if (hydroResp.status === 'fulfilled' && hydroResp.value.ok) {
        const h = (await hydroResp.value.json()) as HydrologyResponse;
        setEarSeries(h.earSeries ?? []);
        setLatestEar(h.latestEarBySubsystem ?? []);
        setReservoirsGeoJson(h.reservoirsGeoJson ?? null);
      }
    } finally {
      setLoadingGlobal(false);
    }
  }, []);

  useEffect(() => {
    void loadGlobalData();
  }, [loadGlobalData]);

  const userFirstName = user?.displayName?.split(' ')[0] || user?.email?.split('@')[0] || 'Sessão';

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0f17] text-slate-100">
      <header className="sticky top-0 z-30 h-[57px] px-4 lg:px-6 border-b border-slate-800 bg-[#0b0f17]/95 backdrop-blur-md flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => handleSelectTab('map')}
          className="text-sm lg:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          OpenInfraMap ONS SIN
        </button>

        <nav
          aria-label="Navegação principal"
          className="flex items-center gap-1 lg:gap-4 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  active
                    ? 'text-white border-sky-400'
                    : 'text-slate-400 border-transparent hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleSelectTab('session')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'session'
                  ? 'border-sky-500 bg-sky-600/20 text-white'
                  : 'border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="max-w-[110px] truncate">{userFirstName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleSelectTab('session')}
              disabled={!authReady}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-sky-600 rounded-md hover:bg-sky-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {loadingGlobal && !authReady ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogIn className="w-3.5 h-3.5" />
              )}
              <span>Entrar</span>
            </button>
          )}
        </div>
      </header>

      {authError && (
        <div className="px-6 py-2 bg-rose-950/60 border-b border-rose-800/70 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span className="truncate">{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="text-rose-300 hover:text-white whitespace-nowrap"
          >
            Fechar
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col min-h-0">
        {activeTab === 'map' && (
          <SinMapView
            layerCounts={summary.layers}
            balanceSeries={balanceSeries}
            latestEar={latestEar}
            reservoirsGeoJson={reservoirsGeoJson}
            onRefreshSummary={() => void loadGlobalData()}
            user={user}
            sessionLoaded={Boolean(session)}
            initialVoltageFilter={session?.voltageFilter}
            initialLayerPrefs={session?.layerPrefs}
            onPreferencesChange={schedulePreferenceSave}
            onCustomLayerChange={setCustomLayerSummary}
            onRequestSignIn={() => handleSelectTab('session')}
          />
        )}
        {activeTab === 'tables' && (
          <SindatTablesView tableCounts={summary.tables} />
        )}
        {activeTab === 'energy' && (
          <EnergyHydroView
            balanceSeries={balanceSeries}
            earSeries={earSeries}
            latestEar={latestEar}
            reservoirsGeoJson={reservoirsGeoJson}
            loadingGlobal={loadingGlobal}
            initialArea={session?.preferredArea}
            initialDays={session?.preferredDays}
            onPreferencesChange={schedulePreferenceSave}
          />
        )}
        {activeTab === 'apis' && (
          <ApiExplorerView
            user={user}
            onRequestSignIn={() => handleSelectTab('session')}
          />
        )}
        {activeTab === 'vuc' && (
          <VucValidationView customLayerSummary={customLayerSummary} />
        )}
        {activeTab === 'harness' && <QwenHarnessView />}
        {activeTab === 'repos' && <ReposView />}
        {activeTab === 'session' && (
          <SessionHistoryView
            user={user}
            authReady={authReady}
            session={session}
            serverHealth={serverHealth}
            onSignInGoogle={handleSignInGoogle}
            onSignInEmail={handleSignInEmail}
            onRegisterEmail={handleRegisterEmail}
            onResetPassword={handleResetPassword}
            onResendVerification={handleResendVerification}
            onReloadUser={handleReloadUser}
            onSignOut={handleSignOut}
            onSessionHintSaved={(hint) =>
              setSession((prev) =>
                prev ? { ...prev, sintegreUsernameHint: hint } : prev
              )
            }
            onNavigateApis={() => handleSelectTab('apis')}
          />
        )}
      </main>
    </div>
  );
}
