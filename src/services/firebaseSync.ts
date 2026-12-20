import type { User } from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  applyRemoteCacheToStandalone,
  getStandaloneSyncSnapshot,
  isRunningStandalone,
  setStandaloneMode,
} from './standaloneApi';

export type CustomFieldType = 'text' | 'number' | 'date' | 'phone' | 'select' | 'boolean';

export interface RepairRecipientConfig {
  to: string[];
  cc: string[];
  bcc: string[];
}

export interface SyncVehiclePayload {
  syncUid: string;
  matricule: string;
  marqueModele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  derniereVisite: string;
  prochaineVisite: string;
  updatedDatesAt: string;
  lastRelanceDate: string;
  notes: string;
  customFieldValues: Record<string, string>;
  customFieldMeta: Record<
    string,
    {
      fieldName: string;
      fieldType: CustomFieldType;
      options: string[];
      sortOrder: number;
    }
  >;
  isDeleted: boolean;
  localCreatedAt: string;
  localUpdatedAt: string;
}

export interface SyncCustomFieldPayload {
  fieldKey: string;
  fieldName: string;
  fieldType: CustomFieldType;
  options: string[];
  sortOrder: number;
  isDeleted: boolean;
  localUpdatedAt: string;
}

export interface SyncRepairRequestPayload {
  syncUid: string;
  requestNumber: string;
  vehicleSyncUid: string;
  matricule: string;
  marqueModele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  natureIntervention: string;
  tireReference: string;
  kilometrage: number;
  prestataire: string;
  notes: string;
  status: string;
  outlookOpenedAt: string;
  outlookSentConfirmed: number;
  outlookSentAt: string;
  reminderCount: number;
  lastReminderSentAt: string;
  bcReceived: number;
  bcReceivedAt: string;
  avisEstablishedAt: string;
  avisSentAt: string;
  otReceived: number;
  otReceivedAt: string;
  whatsappPreparedAt: string;
  whatsappSentConfirmed: number;
  whatsappSentAt: string;
  closedAt: string;
  interventions: Array<{
    prestation: string;
    quantite: string;
    sortOrder: number;
  }>;
  quotes: Array<{
    quoteNumber: number;
    prestataire: string;
    adresse: string;
    numeroSntl: string;
    amounts: Array<number | null>;
  }>;
  isDeleted: boolean;
  localCreatedAt: string;
  localUpdatedAt: string;
}

export interface SyncSettingsPayload {
  timezone: string;
  defaultCountryCode: string;
  soundEnabled: string;
  autoBackupEnabled: string;
  companyName: string;
  updatedBadgeDays: string;
  repairReminderTime: string;
  repairStorageSubfolder: string;
  appPublicUrl: string;
  chaabiRecipients: RepairRecipientConfig;
  wafaRecipients: RepairRecipientConfig;
  mrougeRecipients: RepairRecipientConfig;
  localUpdatedAt: string;
}

export interface SyncSnapshot {
  vehicles: SyncVehiclePayload[];
  customFields: SyncCustomFieldPayload[];
  repairRequests: SyncRepairRequestPayload[];
  settings: SyncSettingsPayload;
  deletions: {
    vehicles: Array<{ syncUid: string; deletedAt: string }>;
    customFields: Array<{ syncUid: string; deletedAt: string }>;
    repairRequests: Array<{ syncUid: string; deletedAt: string }>;
  };
}

export interface RemoteCache {
  vehicles: Map<
    string,
    SyncVehiclePayload & {
      createdAt?: Timestamp | null;
      ownerIdMatchesUid?: boolean;
      missingLocalCreatedAt?: boolean;
      needsSyncUidHeal?: boolean;
      extraKeys?: string[];
      needsSchemaHeal?: boolean;
    }
  >;
  customFields: Map<string, SyncCustomFieldPayload & { createdAt?: Timestamp | null }>;
  repairRequests: Map<
    string,
    SyncRepairRequestPayload & {
      createdAt?: Timestamp | null;
      ownerIdMatchesUid?: boolean;
      missingLocalCreatedAt?: boolean;
      needsSyncUidHeal?: boolean;
      extraKeys?: string[];
      needsSchemaHeal?: boolean;
    }
  >;
  settings: (SyncSettingsPayload & { createdAt?: Timestamp | null }) | null;
}

export function createEmptyRemoteCache(): RemoteCache {
  return {
    vehicles: new Map(),
    customFields: new Map(),
    repairRequests: new Map(),
    settings: null,
  };
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VEHICLE_FIRESTORE_KEYS = new Set([
  'ownerId', 'syncUid', 'matricule', 'marqueModele', 'proprietaire',
  'affectation', 'conducteur', 'telephone', 'derniereVisite', 'prochaineVisite',
  'updatedDatesAt', 'lastRelanceDate', 'notes', 'customFieldValues',
  'customFieldMeta', 'isDeleted', 'localCreatedAt', 'localUpdatedAt',
  'createdAt', 'updatedAt',
]);
const REPAIR_FIRESTORE_KEYS = new Set([
  'ownerId', 'syncUid', 'requestNumber', 'vehicleSyncUid', 'matricule',
  'marqueModele', 'proprietaire', 'affectation', 'conducteur', 'telephone',
  'natureIntervention', 'tireReference', 'kilometrage', 'prestataire', 'notes',
  'status', 'outlookOpenedAt', 'outlookSentConfirmed', 'outlookSentAt',
  'reminderCount', 'lastReminderSentAt', 'bcReceived', 'bcReceivedAt',
  'avisEstablishedAt', 'avisSentAt', 'otReceived', 'otReceivedAt',
  'whatsappPreparedAt', 'whatsappSentConfirmed', 'whatsappSentAt',
  'closedAt', 'interventions', 'quotes', 'isDeleted',
  'localCreatedAt', 'localUpdatedAt', 'createdAt', 'updatedAt',
]);
const VALID_FIELD_TYPES: CustomFieldType[] = [
  'text',
  'number',
  'date',
  'phone',
  'select',
  'boolean',
];

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = value === null || value === undefined ? fallback : String(value);
  return s.slice(0, maxLen);
}

function nonEmptyStr(value: unknown, maxLen: number, fallback: string): string {
  const s = clampStr(value, maxLen).trim();
  return s.length > 0 ? s : fallback;
}

function sanitizeRecipientBucket(bucket?: Partial<RepairRecipientConfig> | null): RepairRecipientConfig {
  const cleanList = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr
          .map((item) => clampStr(item, 160).trim())
          .filter(Boolean)
          .slice(0, 25)
      : [];
  return {
    to: cleanList(bucket?.to),
    cc: cleanList(bucket?.cc),
    bcc: cleanList(bucket?.bcc),
  };
}

function normalizeVehicleForFirestore(
  v: SyncVehiclePayload,
  uid: string,
  preservedCreatedAt?: Timestamp | null,
  preservedLocalCreatedAt?: string
) {
  const customFieldValues: Record<string, string> = {};
  const customFieldMeta: SyncVehiclePayload['customFieldMeta'] = {};

  const entries = Object.entries(v.customFieldValues ?? {}).slice(0, 50);
  for (const [key, val] of entries) {
    if (!key) continue;
    customFieldValues[key] = clampStr(val, 2000);
    const meta = v.customFieldMeta?.[key];
    customFieldMeta[key] = {
      fieldName: nonEmptyStr(meta?.fieldName, 120, key),
      fieldType: VALID_FIELD_TYPES.includes(meta?.fieldType as CustomFieldType)
        ? (meta!.fieldType as CustomFieldType)
        : 'text',
      options: Array.isArray(meta?.options)
        ? meta.options.map((o) => clampStr(o, 120)).filter(Boolean).slice(0, 30)
        : [],
      sortOrder: Math.max(0, Math.min(10000, Number(meta?.sortOrder ?? 0) || 0)),
    };
  }

  return {
    ownerId: uid,
    syncUid: v.syncUid,
    matricule: nonEmptyStr(v.matricule, 64, 'SANS-MATRICULE'),
    marqueModele: clampStr(v.marqueModele, 200),
    proprietaire: clampStr(v.proprietaire, 100),
    affectation: clampStr(v.affectation, 200),
    conducteur: clampStr(v.conducteur, 160),
    telephone: clampStr(v.telephone, 60),
    derniereVisite: clampStr(v.derniereVisite, 32),
    prochaineVisite: clampStr(v.prochaineVisite, 32),
    updatedDatesAt: clampStr(v.updatedDatesAt, 40),
    lastRelanceDate: clampStr(v.lastRelanceDate, 32),
    notes: clampStr(v.notes, 4000),
    customFieldValues,
    customFieldMeta,
    isDeleted: Boolean(v.isDeleted),
    localCreatedAt: clampStr(preservedLocalCreatedAt ?? v.localCreatedAt, 64),
    localUpdatedAt: clampStr(v.localUpdatedAt, 64),
    createdAt: preservedCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function normalizeCustomFieldForFirestore(
  cf: SyncCustomFieldPayload,
  uid: string,
  preservedCreatedAt?: Timestamp | null
) {
  return {
    ownerId: uid,
    fieldKey: cf.fieldKey,
    fieldName: nonEmptyStr(cf.fieldName, 120, cf.fieldKey),
    fieldType: VALID_FIELD_TYPES.includes(cf.fieldType) ? cf.fieldType : 'text',
    options: Array.isArray(cf.options)
      ? cf.options.map((o) => clampStr(o, 120)).filter(Boolean).slice(0, 30)
      : [],
    sortOrder: Math.max(0, Math.min(10000, Number(cf.sortOrder ?? 0) || 0)),
    isDeleted: Boolean(cf.isDeleted),
    localUpdatedAt: clampStr(cf.localUpdatedAt, 64),
    createdAt: preservedCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function normalizeRepairForFirestore(
  rr: SyncRepairRequestPayload,
  uid: string,
  preservedCreatedAt?: Timestamp | null,
  preservedLocalCreatedAt?: string
) {
  return {
    ownerId: uid,
    syncUid: rr.syncUid,
    requestNumber: nonEmptyStr(rr.requestNumber, 64, rr.syncUid),
    vehicleSyncUid: clampStr(rr.vehicleSyncUid, 128),
    matricule: nonEmptyStr(rr.matricule, 64, 'INCONNU'),
    marqueModele: clampStr(rr.marqueModele, 200),
    proprietaire: clampStr(rr.proprietaire, 100),
    affectation: clampStr(rr.affectation, 200),
    conducteur: clampStr(rr.conducteur, 160),
    telephone: clampStr(rr.telephone, 60),
    natureIntervention: clampStr(rr.natureIntervention, 300),
    tireReference: clampStr(rr.tireReference, 200),
    kilometrage: Math.max(0, Number(rr.kilometrage ?? 0) || 0),
    prestataire: clampStr(rr.prestataire, 200),
    notes: clampStr(rr.notes, 4000),
    status: nonEmptyStr(rr.status, 50, 'CREEE'),
    outlookOpenedAt: clampStr(rr.outlookOpenedAt, 40),
    outlookSentConfirmed: rr.outlookSentConfirmed ? 1 : 0,
    outlookSentAt: clampStr(rr.outlookSentAt, 40),
    reminderCount: Math.max(0, Number(rr.reminderCount ?? 0) || 0),
    lastReminderSentAt: clampStr(rr.lastReminderSentAt, 40),
    bcReceived: rr.bcReceived ? 1 : 0,
    bcReceivedAt: clampStr(rr.bcReceivedAt, 40),
    avisEstablishedAt: clampStr(rr.avisEstablishedAt, 40),
    avisSentAt: clampStr(rr.avisSentAt, 40),
    otReceived: rr.otReceived ? 1 : 0,
    otReceivedAt: clampStr(rr.otReceivedAt, 40),
    whatsappPreparedAt: clampStr(rr.whatsappPreparedAt, 40),
    whatsappSentConfirmed: rr.whatsappSentConfirmed ? 1 : 0,
    whatsappSentAt: clampStr(rr.whatsappSentAt, 40),
    closedAt: clampStr(rr.closedAt, 40),
    interventions: Array.isArray(rr.interventions)
      ? rr.interventions.slice(0, 30).map((it, idx) => ({
          prestation: clampStr(it.prestation, 250),
          quantite: clampStr(it.quantite || '1', 40),
          sortOrder: Math.max(0, Number(it.sortOrder ?? idx) || 0),
        }))
      : [],
    quotes: Array.isArray(rr.quotes)
      ? rr.quotes.slice(0, 3).map((q, idx) => ({
          quoteNumber: Number(q.quoteNumber ?? idx + 1) || idx + 1,
          prestataire: clampStr(q.prestataire, 200),
          adresse: clampStr(q.adresse, 250),
          numeroSntl: clampStr(q.numeroSntl, 100),
          amounts: Array.isArray(q.amounts)
            ? q.amounts.slice(0, 30).map((a) =>
                a !== null && a !== undefined && Number.isFinite(Number(a)) ? Number(a) : null
              )
            : [],
        }))
      : [],
    isDeleted: Boolean(rr.isDeleted),
    localCreatedAt: clampStr(preservedLocalCreatedAt ?? rr.localCreatedAt, 64),
    localUpdatedAt: clampStr(rr.localUpdatedAt, 64),
    createdAt: preservedCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function normalizeSettingsForFirestore(
  s: SyncSettingsPayload,
  uid: string,
  preservedCreatedAt?: Timestamp | null,
  localUpdatedOverride?: string
) {
  return {
    ownerId: uid,
    timezone: nonEmptyStr(s.timezone, 80, 'Africa/Casablanca'),
    defaultCountryCode: nonEmptyStr(s.defaultCountryCode, 10, '212'),
    soundEnabled: nonEmptyStr(s.soundEnabled, 10, 'true'),
    autoBackupEnabled: nonEmptyStr(s.autoBackupEnabled, 10, 'true'),
    companyName: clampStr(s.companyName, 150),
    updatedBadgeDays: nonEmptyStr(s.updatedBadgeDays, 10, '7'),
    repairReminderTime: clampStr(s.repairReminderTime || '10:30', 10),
    repairStorageSubfolder: clampStr(s.repairStorageSubfolder || 'bons-commande', 100),
    appPublicUrl: clampStr(s.appPublicUrl, 300),
    chaabiRecipients: sanitizeRecipientBucket(s.chaabiRecipients),
    wafaRecipients: sanitizeRecipientBucket(s.wafaRecipients),
    mrougeRecipients: sanitizeRecipientBucket(s.mrougeRecipients),
    localUpdatedAt: clampStr(localUpdatedOverride ?? s.localUpdatedAt, 64),
    createdAt: preservedCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

function buildChangedPatch(
  nextObj: Record<string, unknown>,
  prevObj: Record<string, unknown>,
  ignoredKeys: Set<string>
): { patch: Record<string, unknown>; changedKeys: string[] } {
  const patch: Record<string, unknown> = {};
  const changedKeys: string[] = [];
  for (const [key, nextVal] of Object.entries(nextObj)) {
    if (ignoredKeys.has(key)) continue;
    if (stableStringify(nextVal) !== stableStringify(prevObj[key])) {
      patch[key] = nextVal;
      changedKeys.push(key);
    }
  }
  return { patch, changedKeys };
}

function validateRepairConstraintsForDiag(
  data: Record<string, unknown>,
  uid: string,
  requestId: string
): string[] {
  const issues: string[] = [];
  const checkStr = (k: string, min: number, max: number) => {
    const v = data[k];
    if (typeof v !== 'string') issues.push(`${k}:type=${typeof v}`);
    else if (v.length < min || v.length > max) issues.push(`${k}:len=${v.length}(${min}-${max})`);
  };
  const checkNum = (k: string, min: number, max?: number) => {
    const v = data[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) issues.push(`${k}:num=${String(v)}`);
    else if (v < min || (max !== undefined && v > max)) issues.push(`${k}:range=${v}`);
  };
  if (!VALID_ID_RE.test(uid)) issues.push('uid:regex');
  if (!VALID_ID_RE.test(requestId)) issues.push('requestId:regex');
  if (data.ownerId !== uid) issues.push('ownerId:mismatch');
  if (data.syncUid !== requestId) issues.push('syncUid:mismatch');
  checkStr('requestNumber', 1, 64);
  checkStr('vehicleSyncUid', 0, 128);
  checkStr('matricule', 1, 64);
  checkStr('marqueModele', 0, 200);
  checkStr('proprietaire', 0, 100);
  checkStr('affectation', 0, 200);
  checkStr('conducteur', 0, 160);
  checkStr('telephone', 0, 60);
  checkStr('natureIntervention', 0, 300);
  checkStr('tireReference', 0, 200);
  checkNum('kilometrage', 0);
  checkStr('prestataire', 0, 200);
  checkStr('notes', 0, 4000);
  checkStr('status', 1, 50);
  checkStr('outlookOpenedAt', 0, 40);
  checkNum('outlookSentConfirmed', 0, 1);
  checkStr('outlookSentAt', 0, 40);
  checkNum('reminderCount', 0);
  checkStr('lastReminderSentAt', 0, 40);
  checkNum('bcReceived', 0, 1);
  checkStr('bcReceivedAt', 0, 40);
  checkStr('avisEstablishedAt', 0, 40);
  checkStr('avisSentAt', 0, 40);
  checkNum('otReceived', 0, 1);
  checkStr('otReceivedAt', 0, 40);
  checkStr('whatsappPreparedAt', 0, 40);
  checkNum('whatsappSentConfirmed', 0, 1);
  checkStr('whatsappSentAt', 0, 40);
  checkStr('closedAt', 0, 40);
  checkStr('localCreatedAt', 0, 64);
  checkStr('localUpdatedAt', 0, 64);
  if (typeof data.isDeleted !== 'boolean') issues.push(`isDeleted:type=${typeof data.isDeleted}`);
  if (!Array.isArray(data.interventions) || data.interventions.length > 30) {
    issues.push('interventions:invalid');
  }
  if (!Array.isArray(data.quotes) || data.quotes.length > 3) {
    issues.push('quotes:invalid');
  }
  return issues;
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!VALID_ID_RE.test(user.uid)) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const email = nonEmptyStr(user.email, 200, `${user.uid}@firebase.local`);
  const displayName = clampStr(user.displayName, 160);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    const existing = snap.data();
    if (existing.email !== email || existing.displayName !== displayName) {
      try {
        await updateDoc(ref, {
          email,
          displayName,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  }
}

export function subscribeToRemoteCollections(
  uid: string,
  cache: RemoteCache,
  onRemoteUpdate: (initialSettled: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const vehiclesPath = `users/${uid}/vehicles`;
  const customFieldsPath = `users/${uid}/customFields`;
  const repairsPath = `users/${uid}/repairRequests`;
  const settingsPath = `users/${uid}/settings/app`;

  const settledStreams = new Set<string>();
  let initialNotified = false;

  const notifyIfReady = (streamName: string) => {
    settledStreams.add(streamName);
    if (settledStreams.size < 4) return;
    const isInitial = !initialNotified;
    initialNotified = true;
    onRemoteUpdate(isInitial);
  };

  const unsubVehicles = onSnapshot(
    query(collection(db, 'users', uid, 'vehicles'), where('ownerId', '==', uid), limit(500)),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const nextMap = new Map<
        string,
        SyncVehiclePayload & {
          createdAt?: Timestamp | null;
          ownerIdMatchesUid?: boolean;
          missingLocalCreatedAt?: boolean;
          needsSyncUidHeal?: boolean;
          extraKeys?: string[];
          needsSchemaHeal?: boolean;
        }
      >();
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        const extraKeys = Object.keys(d).filter((k) => !VEHICLE_FIRESTORE_KEYS.has(k));
        const hasInvalidCreatedAt =
          'createdAt' in d && d.createdAt !== null && !(d.createdAt instanceof Timestamp);
        const needsSyncUidHeal = typeof d.syncUid !== 'string' || d.syncUid !== docSnap.id;
        const missingLocalCreatedAt =
          typeof d.localCreatedAt !== 'string' || d.localCreatedAt.length > 64;
        const needsSchemaHeal =
          extraKeys.length > 0 || hasInvalidCreatedAt || needsSyncUidHeal || missingLocalCreatedAt;
        nextMap.set(docSnap.id, {
          syncUid: String(d.syncUid || docSnap.id),
          matricule: String(d.matricule || ''),
          marqueModele: String(d.marqueModele || ''),
          proprietaire: String(d.proprietaire || ''),
          affectation: String(d.affectation || ''),
          conducteur: String(d.conducteur || ''),
          telephone: String(d.telephone || ''),
          derniereVisite: String(d.derniereVisite || ''),
          prochaineVisite: String(d.prochaineVisite || ''),
          updatedDatesAt: String(d.updatedDatesAt || ''),
          lastRelanceDate: String(d.lastRelanceDate || ''),
          notes: String(d.notes || ''),
          customFieldValues: (d.customFieldValues || {}) as Record<string, string>,
          customFieldMeta: (d.customFieldMeta || {}) as SyncVehiclePayload['customFieldMeta'],
          isDeleted: Boolean(d.isDeleted),
          localCreatedAt: String(d.localCreatedAt || ''),
          localUpdatedAt: String(d.localUpdatedAt || ''),
          createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
          ownerIdMatchesUid: d.ownerId === uid,
          missingLocalCreatedAt,
          needsSyncUidHeal,
          extraKeys,
          needsSchemaHeal,
        });
      }
      cache.vehicles = nextMap;
      notifyIfReady('vehicles');
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, vehiclesPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const unsubCustomFields = onSnapshot(
    query(collection(db, 'users', uid, 'customFields'), where('ownerId', '==', uid), limit(100)),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const nextMap = new Map<string, SyncCustomFieldPayload & { createdAt?: Timestamp | null }>();
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        nextMap.set(docSnap.id, {
          fieldKey: String(d.fieldKey || docSnap.id),
          fieldName: String(d.fieldName || ''),
          fieldType: (d.fieldType as CustomFieldType) || 'text',
          options: Array.isArray(d.options) ? d.options.map(String) : [],
          sortOrder: Number(d.sortOrder ?? 0),
          isDeleted: Boolean(d.isDeleted),
          localUpdatedAt: String(d.localUpdatedAt || ''),
          createdAt: (d.createdAt as Timestamp | null) ?? null,
        });
      }
      cache.customFields = nextMap;
      notifyIfReady('customFields');
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, customFieldsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const unsubRepairs = onSnapshot(
    query(
      collection(db, 'users', uid, 'repairRequests'),
      where('ownerId', '==', uid),
      limit(500)
    ),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const nextMap = new Map<
        string,
        SyncRepairRequestPayload & {
          createdAt?: Timestamp | null;
          ownerIdMatchesUid?: boolean;
          missingLocalCreatedAt?: boolean;
          needsSyncUidHeal?: boolean;
          extraKeys?: string[];
          needsSchemaHeal?: boolean;
        }
      >();
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        const extraKeys = Object.keys(d).filter((k) => !REPAIR_FIRESTORE_KEYS.has(k));
        const hasInvalidCreatedAt =
          'createdAt' in d && d.createdAt !== null && !(d.createdAt instanceof Timestamp);
        const needsSyncUidHeal = typeof d.syncUid !== 'string' || d.syncUid !== docSnap.id;
        const missingLocalCreatedAt =
          typeof d.localCreatedAt !== 'string' || d.localCreatedAt.length > 64;
        const needsSchemaHeal =
          extraKeys.length > 0 || hasInvalidCreatedAt || needsSyncUidHeal || missingLocalCreatedAt;
        nextMap.set(docSnap.id, {
          syncUid: String(d.syncUid || docSnap.id),
          requestNumber: String(d.requestNumber || ''),
          vehicleSyncUid: String(d.vehicleSyncUid || ''),
          matricule: String(d.matricule || ''),
          marqueModele: String(d.marqueModele || ''),
          proprietaire: String(d.proprietaire || ''),
          affectation: String(d.affectation || ''),
          conducteur: String(d.conducteur || ''),
          telephone: String(d.telephone || ''),
          natureIntervention: String(d.natureIntervention || ''),
          tireReference: String(d.tireReference || ''),
          kilometrage: Number(d.kilometrage ?? 0),
          prestataire: String(d.prestataire || ''),
          notes: String(d.notes || ''),
          status: String(d.status || 'CREEE'),
          outlookOpenedAt: String(d.outlookOpenedAt || ''),
          outlookSentConfirmed: Number(d.outlookSentConfirmed ?? 0),
          outlookSentAt: String(d.outlookSentAt || ''),
          reminderCount: Number(d.reminderCount ?? 0),
          lastReminderSentAt: String(d.lastReminderSentAt || ''),
          bcReceived: Number(d.bcReceived ?? 0),
          bcReceivedAt: String(d.bcReceivedAt || ''),
          avisEstablishedAt: String(d.avisEstablishedAt || ''),
          avisSentAt: String(d.avisSentAt || ''),
          otReceived: Number(d.otReceived ?? 0),
          otReceivedAt: String(d.otReceivedAt || ''),
          whatsappPreparedAt: String(d.whatsappPreparedAt || ''),
          whatsappSentConfirmed: Number(d.whatsappSentConfirmed ?? 0),
          whatsappSentAt: String(d.whatsappSentAt || ''),
          closedAt: String(d.closedAt || ''),
          interventions: Array.isArray(d.interventions) ? d.interventions : [],
          quotes: Array.isArray(d.quotes) ? d.quotes : [],
          isDeleted: Boolean(d.isDeleted),
          localCreatedAt: String(d.localCreatedAt || ''),
          localUpdatedAt: String(d.localUpdatedAt || ''),
          createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
          ownerIdMatchesUid: d.ownerId === uid,
          missingLocalCreatedAt,
          needsSyncUidHeal,
          extraKeys,
          needsSchemaHeal,
        });
      }
      cache.repairRequests = nextMap;
      notifyIfReady('repairRequests');
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, repairsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const unsubSettings = onSnapshot(
    doc(db, 'users', uid, 'settings', 'app'),
    (docSnap) => {
      if (docSnap.metadata.hasPendingWrites) return;
      if (!docSnap.exists()) {
        cache.settings = null;
      } else {
        const d = docSnap.data();
        cache.settings = {
          timezone: String(d.timezone || 'Africa/Casablanca'),
          defaultCountryCode: String(d.defaultCountryCode || '212'),
          soundEnabled: String(d.soundEnabled || 'true'),
          autoBackupEnabled: String(d.autoBackupEnabled || 'true'),
          companyName: String(d.companyName || 'Parc Automobile'),
          updatedBadgeDays: String(d.updatedBadgeDays || '7'),
          repairReminderTime: String(d.repairReminderTime || '10:30'),
          repairStorageSubfolder: String(d.repairStorageSubfolder || 'bons-commande'),
          appPublicUrl: String(d.appPublicUrl || ''),
          chaabiRecipients: sanitizeRecipientBucket(d.chaabiRecipients),
          wafaRecipients: sanitizeRecipientBucket(d.wafaRecipients),
          mrougeRecipients: sanitizeRecipientBucket(d.mrougeRecipients),
          localUpdatedAt: String(d.localUpdatedAt || ''),
          createdAt: (d.createdAt as Timestamp | null) ?? null,
        };
      }
      notifyIfReady('settings');
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, settingsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubVehicles();
    unsubCustomFields();
    unsubRepairs();
    unsubSettings();
  };
}

export async function applyRemoteCacheToLocal(cache: RemoteCache): Promise<{
  changedVehicles: boolean;
  changedCustomFields: boolean;
  changedRepairs: boolean;
  changedSettings: boolean;
}> {
  if (isRunningStandalone()) {
    return applyRemoteCacheToStandalone(cache);
  }

  const stripCreatedAt = <
    T extends {
      createdAt?: Timestamp | null;
      ownerIdMatchesUid?: boolean;
      missingLocalCreatedAt?: boolean;
      needsSyncUidHeal?: boolean;
      extraKeys?: string[];
      needsSchemaHeal?: boolean;
    },
  >(
    item: T
  ) => {
    const {
      createdAt: _ignored,
      ownerIdMatchesUid: _ignoredOwner,
      missingLocalCreatedAt: _ignoredMissing,
      needsSyncUidHeal: _ignoredSyncUid,
      extraKeys: _ignoredExtra,
      needsSchemaHeal: _ignoredHeal,
      ...rest
    } = item;
    return rest;
  };

  const payload = {
    vehicles: Array.from(cache.vehicles.values()).map(stripCreatedAt),
    customFields: Array.from(cache.customFields.values()).map(stripCreatedAt),
    repairRequests: Array.from(cache.repairRequests.values()).map(stripCreatedAt),
    settings: cache.settings ? stripCreatedAt(cache.settings) : null,
  };

  const body = JSON.stringify(payload);
  let lastStatus = 0;
  let lastDetail = '';

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch('/api/sync/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (res.ok) {
      return res.json();
    }
    const contentType = res.headers.get('content-type') || '';
    if ((res.status === 404 || res.status === 405) && !contentType.includes('application/json')) {
      setStandaloneMode(true);
      return applyRemoteCacheToStandalone(cache);
    }

    lastStatus = res.status;
    try {
      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as { error?: string; detail?: string };
        lastDetail = [parsed.error, parsed.detail].filter(Boolean).join(' — ');
      } catch {
        lastDetail = text.slice(0, 180);
      }
    } catch {
      lastDetail = '';
    }
    if (res.status >= 502 && res.status <= 504 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    break;
  }

  throw new Error(
    `Échec de l’application de la synchronisation distante (HTTP ${lastStatus}${
      lastDetail ? ` : ${lastDetail}` : ''
    }).`
  );
}

export async function pushLocalSnapshotToFirestore(
  uid: string,
  cache: RemoteCache,
  isAdminUser = false
): Promise<number> {
  if (!VALID_ID_RE.test(uid)) return 0;

  let snapshot: SyncSnapshot;
  if (isRunningStandalone()) {
    snapshot = getStandaloneSyncSnapshot();
  } else {
    const snapRes = await fetch('/api/sync/snapshot');
    const contentType = snapRes.headers.get('content-type') || '';
    if ((snapRes.status === 404 || snapRes.status === 405) && !contentType.includes('application/json')) {
      setStandaloneMode(true);
      snapshot = getStandaloneSyncSnapshot();
    } else if (!snapRes.ok) {
      throw new Error(`Impossible de lire les données locales à synchroniser (HTTP ${snapRes.status}).`);
    } else {
      snapshot = (await snapRes.json()) as SyncSnapshot;
    }
  }
  let writeCount = 0;

  // 1. Custom Fields (create/update)
  for (const cf of snapshot.customFields) {
    if (!VALID_ID_RE.test(cf.fieldKey)) continue;
    const remote = cache.customFields.get(cf.fieldKey);
    if (remote && !remote.createdAt) continue;
    if (remote && remote.localUpdatedAt > cf.localUpdatedAt) continue;

    const payload = normalizeCustomFieldForFirestore(cf, uid, remote?.createdAt ?? null);
    let patch: Record<string, unknown> | null = null;
    if (remote) {
      const remoteNorm = normalizeCustomFieldForFirestore(remote, uid, remote.createdAt);
      const diff = buildChangedPatch(payload, remoteNorm, new Set(['ownerId', 'fieldKey', 'createdAt', 'updatedAt']));
      if (diff.changedKeys.length === 0) continue;
      patch = { ...diff.patch, updatedAt: serverTimestamp() };
    }

    const path = `users/${uid}/customFields/${cf.fieldKey}`;
    const docRef = doc(db, 'users', uid, 'customFields', cf.fieldKey);
    try {
      if (remote && patch) {
        await updateDoc(docRef, patch);
      } else {
        await setDoc(docRef, payload);
      }
      writeCount++;
    } catch (err) {
      handleFirestoreError(err, remote ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  // 1b. Custom Field Deletions
  for (const del of snapshot.deletions.customFields) {
    if (!VALID_ID_RE.test(del.syncUid)) continue;
    const remote = cache.customFields.get(del.syncUid);
    if (!remote || remote.isDeleted || !remote.createdAt) continue;
    if (remote.localUpdatedAt > del.deletedAt) continue;

    const path = `users/${uid}/customFields/${del.syncUid}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'customFields', del.syncUid), {
        isDeleted: true,
        localUpdatedAt: clampStr(del.deletedAt, 64),
        updatedAt: serverTimestamp(),
      });
      writeCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  // 2. Vehicles (create/update)
  for (const v of snapshot.vehicles) {
    if (!VALID_ID_RE.test(v.syncUid)) continue;
    const remote = cache.vehicles.get(v.syncUid);
    if (remote && !remote.createdAt && !remote.needsSchemaHeal) continue;
    if (remote && remote.localUpdatedAt > v.localUpdatedAt) continue;

    const preservedLocalCreated =
      remote && remote.localCreatedAt && !remote.missingLocalCreatedAt
        ? remote.localCreatedAt
        : v.localCreatedAt;
    const payload = normalizeVehicleForFirestore(
      v,
      uid,
      remote?.createdAt ?? null,
      preservedLocalCreated
    );
    let updatePatch: Record<string, unknown> | null = null;
    if (remote) {
      const remoteNorm = normalizeVehicleForFirestore(remote, uid, remote.createdAt);
      const ignored = new Set(['ownerId', 'createdAt', 'updatedAt']);
      if (!remote.needsSyncUidHeal) ignored.add('syncUid');
      if (remote.localCreatedAt && !remote.missingLocalCreatedAt) ignored.add('localCreatedAt');
      const diff = buildChangedPatch(payload, remoteNorm, ignored);
      const hasExtraToClean = Boolean(remote.extraKeys && remote.extraKeys.length > 0 && isAdminUser);
      if (
        diff.changedKeys.length === 0 &&
        !hasExtraToClean &&
        !remote.needsSyncUidHeal &&
        !remote.missingLocalCreatedAt
      ) {
        continue;
      }
      updatePatch = { ...diff.patch, updatedAt: serverTimestamp() };
      if (remote.needsSyncUidHeal) updatePatch.syncUid = v.syncUid;
      if (remote.missingLocalCreatedAt) updatePatch.localCreatedAt = payload.localCreatedAt;
      if (hasExtraToClean && remote.extraKeys) {
        for (const extraKey of remote.extraKeys) {
          updatePatch[extraKey] = deleteField();
        }
      }
    }

    const path = `users/${uid}/vehicles/${v.syncUid}`;
    const docRef = doc(db, 'users', uid, 'vehicles', v.syncUid);
    try {
      if (remote && updatePatch) {
        await updateDoc(docRef, updatePatch);
      } else {
        await setDoc(docRef, payload);
      }
      writeCount++;
    } catch (err) {
      handleFirestoreError(err, remote ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  // 2b. Vehicle Deletions
  for (const del of snapshot.deletions.vehicles) {
    if (!VALID_ID_RE.test(del.syncUid)) continue;
    const remote = cache.vehicles.get(del.syncUid);
    if (!remote || remote.isDeleted || !remote.createdAt) continue;
    if (remote.localUpdatedAt > del.deletedAt) continue;

    const path = `users/${uid}/vehicles/${del.syncUid}`;
    try {
      const patch: Record<string, unknown> = {
        isDeleted: true,
        localUpdatedAt: clampStr(del.deletedAt, 64),
        updatedAt: serverTimestamp(),
      };
      if (remote.missingLocalCreatedAt) {
        patch.localCreatedAt = clampStr(remote.localCreatedAt, 64);
      }
      await updateDoc(doc(db, 'users', uid, 'vehicles', del.syncUid), patch);
      writeCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  // 3. Repair Requests (create/update)
  for (const rr of snapshot.repairRequests) {
    if (!VALID_ID_RE.test(rr.syncUid)) continue;
    const remote = cache.repairRequests.get(rr.syncUid);
    if (remote && !remote.createdAt && !remote.needsSchemaHeal) continue;
    if (remote && remote.localUpdatedAt > rr.localUpdatedAt) continue;
    if (remote && remote.status === 'CLOTUREE' && rr.status !== 'CLOTUREE' && !isAdminUser) continue;

    const preservedLocalCreated =
      remote && remote.localCreatedAt && !remote.missingLocalCreatedAt
        ? remote.localCreatedAt
        : rr.localCreatedAt;
    const payload = normalizeRepairForFirestore(
      rr,
      uid,
      remote?.createdAt ?? null,
      preservedLocalCreated
    );
    let updatePatch: Record<string, unknown> | null = null;
    let changedKeysForDiag: string[] = [];
    if (remote) {
      const remoteNorm = normalizeRepairForFirestore(remote, uid, remote.createdAt);
      const ignored = new Set(['ownerId', 'createdAt', 'updatedAt']);
      if (!remote.needsSyncUidHeal) ignored.add('syncUid');
      if (remote.localCreatedAt && !remote.missingLocalCreatedAt) ignored.add('localCreatedAt');
      const diff = buildChangedPatch(payload, remoteNorm, ignored);
      const hasExtraToClean = Boolean(remote.extraKeys && remote.extraKeys.length > 0 && isAdminUser);
      if (
        diff.changedKeys.length === 0 &&
        !hasExtraToClean &&
        !remote.needsSyncUidHeal &&
        !remote.missingLocalCreatedAt
      ) {
        continue;
      }
      updatePatch = { ...diff.patch, updatedAt: serverTimestamp() };
      if (remote.needsSyncUidHeal) updatePatch.syncUid = rr.syncUid;
      if (remote.missingLocalCreatedAt) updatePatch.localCreatedAt = payload.localCreatedAt;
      if (hasExtraToClean && remote.extraKeys) {
        for (const extraKey of remote.extraKeys) {
          updatePatch[extraKey] = deleteField();
        }
      }
      changedKeysForDiag = Object.keys(updatePatch);
    }

    const path = `users/${uid}/repairRequests/${rr.syncUid}`;
    const docRef = doc(db, 'users', uid, 'repairRequests', rr.syncUid);
    try {
      if (remote && updatePatch) {
        await updateDoc(docRef, updatePatch);
      } else {
        await setDoc(docRef, payload);
      }
      writeCount++;
    } catch (err) {
      const diag = {
        mode: remote ? 'updateDoc' : 'setDoc',
        hasCreatedAt: remote ? Boolean(remote.createdAt) : true,
        ownerIdMatchesUid: remote ? Boolean(remote.ownerIdMatchesUid) : true,
        missingLocalCreatedAt: remote ? Boolean(remote.missingLocalCreatedAt) : false,
        localCreatedAtLen: remote ? remote.localCreatedAt.length : payload.localCreatedAt.length,
        needsSyncUidHeal: remote ? Boolean(remote.needsSyncUidHeal) : false,
        extraKeys: remote ? remote.extraKeys || [] : [],
        remoteStatus: remote?.status ?? null,
        localStatus: rr.status,
        isAdminUser,
        changedKeys: remote ? changedKeysForDiag : Object.keys(payload),
        schemaIssues: validateRepairConstraintsForDiag(
          payload as Record<string, unknown>,
          uid,
          rr.syncUid
        ),
      };
      const baseMsg = err instanceof Error ? err.message : String(err);
      handleFirestoreError(
        new Error(`${baseMsg} [diag=${JSON.stringify(diag)}]`),
        remote ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
    }
  }

  // 3b. Repair Request Deletions
  for (const del of snapshot.deletions.repairRequests) {
    if (!VALID_ID_RE.test(del.syncUid)) continue;
    const remote = cache.repairRequests.get(del.syncUid);
    if (!remote || remote.isDeleted || !remote.createdAt) continue;
    if (remote.localUpdatedAt > del.deletedAt) continue;
    if (remote.status === 'CLOTUREE' && !isAdminUser) continue;

    const path = `users/${uid}/repairRequests/${del.syncUid}`;
    try {
      const patch: Record<string, unknown> = {
        isDeleted: true,
        localUpdatedAt: clampStr(del.deletedAt, 64),
        updatedAt: serverTimestamp(),
      };
      if (remote.missingLocalCreatedAt) {
        patch.localCreatedAt = clampStr(remote.localCreatedAt, 64);
      }
      await updateDoc(doc(db, 'users', uid, 'repairRequests', del.syncUid), patch);
      writeCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  // 4. Settings
  const localSettings = snapshot.settings;
  const remoteSettings = cache.settings;
  if (
    !remoteSettings ||
    (!remoteSettings.localUpdatedAt && localSettings.localUpdatedAt) ||
    (localSettings.localUpdatedAt && localSettings.localUpdatedAt > remoteSettings.localUpdatedAt)
  ) {
    if (!remoteSettings || remoteSettings.createdAt) {
      const effectiveLocalUpdated =
        localSettings.localUpdatedAt || new Date().toISOString().slice(0, 19);
      const payload = normalizeSettingsForFirestore(
        localSettings,
        uid,
        remoteSettings?.createdAt ?? null,
        effectiveLocalUpdated
      );
      let patch: Record<string, unknown> | null = null;
      if (remoteSettings) {
        const remoteNorm = normalizeSettingsForFirestore(
          remoteSettings,
          uid,
          remoteSettings.createdAt
        );
        const diff = buildChangedPatch(
          payload,
          remoteNorm,
          new Set(['ownerId', 'createdAt', 'updatedAt'])
        );
        if (diff.changedKeys.length > 0) {
          patch = { ...diff.patch, updatedAt: serverTimestamp() };
        }
      }
      if (!remoteSettings || patch) {
        const path = `users/${uid}/settings/app`;
        const docRef = doc(db, 'users', uid, 'settings', 'app');
        try {
          if (remoteSettings && patch) {
            await updateDoc(docRef, patch);
          } else {
            await setDoc(docRef, payload);
          }
          writeCount++;
        } catch (err) {
          handleFirestoreError(
            err,
            remoteSettings ? OperationType.UPDATE : OperationType.CREATE,
            path
          );
        }
      }
    }
  }

  return writeCount;
}
