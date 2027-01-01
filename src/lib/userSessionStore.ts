import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type { ApiAccessMode, OnsApiProbeResult } from '../shared/onsCatalog';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  buildDeterministicAssetDocId,
  clampStr,
  sanitizeApiHistoryPayload,
  sanitizeArea,
  sanitizeDays,
  sanitizeLayerPrefs,
  sanitizeSavedAssetPayload,
  sanitizeSearchHistoryPayload,
  sanitizeTab,
  sanitizeVoltageFilter,
  type SessionTabId,
  type SubsystemCode,
  type VoltageFilterId,
} from './sessionValidation';

export interface UserSessionRecord {
  ownerId: string;
  displayName: string;
  email: string;
  photoURL?: string;
  lastTab: SessionTabId;
  preferredArea: SubsystemCode;
  preferredDays: 3 | 7 | 14;
  voltageFilter: VoltageFilterId;
  sintegreUsernameHint?: string;
  layerPrefs?: Record<string, boolean>;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ApiHistoryItem {
  id: string;
  ownerId: string;
  apiSlug: string;
  accessMode: ApiAccessMode;
  ok: boolean;
  httpStatus: number;
  code: string;
  latencyMs: number;
  recordCount: number | null;
  sourceUrl: string;
  message: string;
  createdAtMs: number | null;
}

export interface SavedAssetItem {
  id: string;
  ownerId: string;
  sourceLabel: string;
  title: string;
  subtitle: string;
  equipmentCode: string;
  voltageKv: number | null;
  createdAtMs: number | null;
}

export interface SearchHistoryItem {
  id: string;
  ownerId: string;
  scope: 'ckan' | 'sinmaps';
  query: string;
  resultCount: number;
  createdAtMs: number | null;
}

function toMillis(ts: unknown): number | null {
  if (!ts || typeof ts !== 'object') return null;
  if ('toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return null;
}

export async function loadOrCreateUserSession(user: User): Promise<UserSessionRecord> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      return {
        ownerId: user.uid,
        displayName: clampStr(String(data.displayName ?? user.displayName ?? ''), 120),
        email: clampStr(String(data.email ?? user.email ?? ''), 200),
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        lastTab: sanitizeTab(data.lastTab),
        preferredArea: sanitizeArea(data.preferredArea),
        preferredDays: sanitizeDays(data.preferredDays),
        voltageFilter: sanitizeVoltageFilter(data.voltageFilter),
        sintegreUsernameHint:
          typeof data.sintegreUsernameHint === 'string'
            ? data.sintegreUsernameHint
            : '',
        layerPrefs:
          data.layerPrefs && typeof data.layerPrefs === 'object'
            ? sanitizeLayerPrefs(data.layerPrefs as Record<string, boolean>)
            : {},
        createdAt: (data.createdAt as Timestamp) ?? null,
        updatedAt: (data.updatedAt as Timestamp) ?? null,
      };
    }

    const initial: Record<string, unknown> = {
      ownerId: user.uid,
      displayName: clampStr(user.displayName || user.email || 'Usuário ONS', 120),
      email: clampStr(user.email || '', 200),
      lastTab: 'map',
      preferredArea: 'SECO',
      preferredDays: 7,
      voltageFilter: 'all',
      sintegreUsernameHint: '',
      layerPrefs: {
        ons0: true,
        ons1: true,
        ons2: true,
        ons3: true,
        reservoirs: true,
        oimPower: true,
        oimTelecom: false,
        oimPetroleum: false,
        oimWater: false,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      initial.photoURL = clampStr(user.photoURL, 500);
    }

    await setDoc(ref, initial);
    return {
      ownerId: user.uid,
      displayName: String(initial.displayName),
      email: String(initial.email),
      photoURL: typeof initial.photoURL === 'string' ? initial.photoURL : undefined,
      lastTab: 'map',
      preferredArea: 'SECO',
      preferredDays: 7,
      voltageFilter: 'all',
      sintegreUsernameHint: '',
      layerPrefs: initial.layerPrefs as Record<string, boolean>,
      createdAt: null,
      updatedAt: null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateUserSessionPreferences(
  uid: string,
  patch: Partial<{
    lastTab: SessionTabId;
    preferredArea: SubsystemCode;
    preferredDays: 3 | 7 | 14;
    voltageFilter: VoltageFilterId;
    sintegreUsernameHint: string;
    layerPrefs: Record<string, boolean>;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.lastTab !== undefined) payload.lastTab = sanitizeTab(patch.lastTab);
  if (patch.preferredArea !== undefined)
    payload.preferredArea = sanitizeArea(patch.preferredArea);
  if (patch.preferredDays !== undefined)
    payload.preferredDays = sanitizeDays(patch.preferredDays);
  if (patch.voltageFilter !== undefined)
    payload.voltageFilter = sanitizeVoltageFilter(patch.voltageFilter);
  if (patch.sintegreUsernameHint !== undefined)
    payload.sintegreUsernameHint = clampStr(patch.sintegreUsernameHint, 120);
  if (patch.layerPrefs !== undefined)
    payload.layerPrefs = sanitizeLayerPrefs(patch.layerPrefs);

  try {
    await updateDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordApiProbeHistory(
  uid: string,
  accessMode: ApiAccessMode,
  probe: OnsApiProbeResult
): Promise<string> {
  const path = `users/${uid}/apiHistory`;
  const clean = sanitizeApiHistoryPayload({
    ownerId: uid,
    apiSlug: probe.slug,
    accessMode,
    ok: probe.ok,
    httpStatus: probe.status,
    code: probe.code,
    latencyMs: probe.latencyMs,
    recordCount: probe.recordCount,
    sourceUrl: probe.sourceUrl,
    message: probe.message,
  });
  try {
    const docRef = await addDoc(collection(db, path), {
      ...clean,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchApiProbeHistory(uid: string): Promise<ApiHistoryItem[]> {
  const path = `users/${uid}/apiHistory`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        apiSlug: String(data.apiSlug ?? ''),
        accessMode: (data.accessMode as ApiAccessMode) ?? 'sintegre_auth',
        ok: Boolean(data.ok),
        httpStatus: Number(data.httpStatus ?? 0),
        code: String(data.code ?? ''),
        latencyMs: Number(data.latencyMs ?? 0),
        recordCount:
          typeof data.recordCount === 'number' ? data.recordCount : null,
        sourceUrl: String(data.sourceUrl ?? ''),
        message: String(data.message ?? ''),
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteApiProbeHistory(uid: string, entryId: string): Promise<void> {
  const path = `users/${uid}/apiHistory/${entryId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/apiHistory`, entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveUserAsset(
  uid: string,
  input: {
    sourceLabel: string;
    title: string;
    subtitle?: string;
    equipmentCode?: string;
    voltageKv?: number | null;
  }
): Promise<string> {
  const clean = sanitizeSavedAssetPayload({
    ownerId: uid,
    ...input,
  });
  const docId = buildDeterministicAssetDocId(clean.title, clean.equipmentCode);
  const path = `users/${uid}/savedAssets/${docId}`;
  try {
    await setDoc(doc(db, `users/${uid}/savedAssets`, docId), {
      ...clean,
      createdAt: serverTimestamp(),
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchSavedAssets(uid: string): Promise<SavedAssetItem[]> {
  const path = `users/${uid}/savedAssets`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        sourceLabel: String(data.sourceLabel ?? ''),
        title: String(data.title ?? ''),
        subtitle: String(data.subtitle ?? ''),
        equipmentCode: String(data.equipmentCode ?? ''),
        voltageKv: typeof data.voltageKv === 'number' ? data.voltageKv : null,
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function removeSavedAsset(uid: string, assetId: string): Promise<void> {
  const path = `users/${uid}/savedAssets/${assetId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/savedAssets`, assetId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function recordSearchHistory(
  uid: string,
  scope: 'ckan' | 'sinmaps',
  queryText: string,
  resultCount: number
): Promise<string> {
  const path = `users/${uid}/searchHistory`;
  const clean = sanitizeSearchHistoryPayload({
    ownerId: uid,
    scope,
    query: queryText,
    resultCount,
  });
  try {
    const docRef = await addDoc(collection(db, path), {
      ...clean,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchSearchHistory(uid: string): Promise<SearchHistoryItem[]> {
  const path = `users/${uid}/searchHistory`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        scope: data.scope === 'sinmaps' ? 'sinmaps' : 'ckan',
        query: String(data.query ?? ''),
        resultCount: Number(data.resultCount ?? 0),
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteSearchHistory(uid: string, entryId: string): Promise<void> {
  const path = `users/${uid}/searchHistory/${entryId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/searchHistory`, entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
