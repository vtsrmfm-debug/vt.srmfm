import type {
  AppSettings,
  CasablancaTime,
  CustomFieldDefinition,
  CustomFieldType,
  FleetNotification,
  HiddenSystemField,
  HistoryLog,
  RepairInterventionItem,
  RepairNotification,
  RepairQuote,
  RepairRecipientConfig,
  RepairRequest,
  RepairStats,
  RepairStatusCode,
  SystemVehicleFieldName,
  TriggerType,
  Vehicle,
  VehicleCustomField,
  VehicleFormField,
} from '../types';
import type {
  RemoteCache,
  SyncCustomFieldPayload,
  SyncRepairRequestPayload,
  SyncSettingsPayload,
  SyncSnapshot,
  SyncVehiclePayload,
} from './firebaseSync';
import {
  buildTemplateExcelBytes,
  buildVehiclesExcelBytes,
  parseVehiclesExcelBytes,
} from '../utils/excelCodec';

const STORAGE_KEY = 'flotte_controle_standalone_v1';

const SYSTEM_FIELD_PREFIX = '__sys_';

const SYSTEM_FIELD_MAP: Record<string, SystemVehicleFieldName> = {
  __sys_matricule: 'matricule',
  __sys_marque_modele: 'marque_modele',
  __sys_proprietaire: 'proprietaire',
  __sys_affectation: 'affectation',
  __sys_conducteur: 'conducteur',
  __sys_telephone: 'telephone',
  __sys_derniere_visite: 'derniere_visite',
  __sys_prochaine_visite: 'prochaine_visite',
  __sys_notes: 'notes',
};

const DEFAULT_VEHICLE_FORM_SCHEMA: Array<{
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
}> = [
  { field_key: '__sys_matricule', field_name: 'Immatriculation', field_type: 'text', options: [] },
  { field_key: 'sql', field_name: 'SQL', field_type: 'text', options: [] },
  { field_key: '__sys_marque_modele', field_name: 'Marque / Modèle', field_type: 'text', options: [] },
  { field_key: 'type_vehicule', field_name: 'Type véhicule', field_type: 'text', options: [] },
  { field_key: '__sys_affectation', field_name: "Site / Agence d'affectation", field_type: 'text', options: [] },
  { field_key: '__sys_derniere_visite', field_name: 'Date de la Dérnière VT', field_type: 'date', options: [] },
  { field_key: '__sys_prochaine_visite', field_name: 'Date de la Prochaine VT', field_type: 'date', options: [] },
  { field_key: 'annee_mec', field_name: 'Année MEC', field_type: 'text', options: [] },
  { field_key: 'ref_marche', field_name: 'Réf. Marché', field_type: 'text', options: [] },
  {
    field_key: '__sys_proprietaire',
    field_name: 'Prestataire',
    field_type: 'select',
    options: ['CHAABI LLD', 'WAFA LLD', 'SRM-FM (M-rouge)'],
  },
  { field_key: 'dt_deb_loc', field_name: 'Dt_Déb_Loc', field_type: 'date', options: [] },
  { field_key: 'd_fin_loc', field_name: 'D_Fin_Loc', field_type: 'date', options: [] },
  { field_key: 'n_carte', field_name: 'N° Carte', field_type: 'text', options: [] },
  { field_key: 'pin', field_name: 'PIN', field_type: 'text', options: [] },
  { field_key: 'date_d_exp', field_name: "Date d'exp", field_type: 'date', options: [] },
  { field_key: '__sys_conducteur', field_name: 'Conducteur', field_type: 'text', options: [] },
  { field_key: '__sys_telephone', field_name: 'Téléphone WhatsApp', field_type: 'phone', options: [] },
  { field_key: '__sys_notes', field_name: 'Observations', field_type: 'text', options: [] },
];

interface StandaloneRepairHistoryLog {
  id: number;
  repair_request_id: number;
  request_number: string;
  matricule: string;
  event_type: string;
  description: string;
  details_json: string | null;
  created_at: string;
}

interface StandaloneStore {
  nextId: number;
  schemaSeeded?: boolean;
  vehicles: Array<SyncVehiclePayload & { id: number }>;
  customFields: Array<SyncCustomFieldPayload & { id: number }>;
  repairRequests: Array<SyncRepairRequestPayload & { id: number }>;
  notifications: FleetNotification[];
  repairNotifications: RepairNotification[];
  historyLogs: HistoryLog[];
  repairHistoryLogs: StandaloneRepairHistoryLog[];
  settings: SyncSettingsPayload;
  deletions: SyncSnapshot['deletions'];
}

let isStandaloneMode = false;
let mutationCallback: (() => void) | null = null;
let fetchInterceptorInstalled = false;

export function isRunningStandalone(): boolean {
  return isStandaloneMode;
}

export function setStandaloneMode(enabled: boolean): void {
  isStandaloneMode = enabled;
}

export function setStandaloneMutationHandler(cb: (() => void) | null): void {
  mutationCallback = cb;
}

function getCasablancaNowClient(): CasablancaTime {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Casablanca',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const year = map.year || '2026';
  const month = map.month || '01';
  const day = map.day || '01';
  const rawHour = Number(map.hour ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute ?? '0');
  const second = map.second || '00';
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`;
  return {
    dateStr,
    timeStr: `${hh}:${mm}`,
    hour,
    minute,
    iso: `${dateStr}T${hh}:${mm}:${second}`,
  };
}

function isValidYMD(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

function diffDaysYMD(fromYMD: string, toYMD: string): number {
  if (!isValidYMD(fromYMD) || !isValidYMD(toYMD)) return 999;
  const [fy, fm, fd] = fromYMD.split('-').map(Number);
  const [ty, tm, td] = toYMD.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

function formatDateFR(ymd: string): string {
  if (!isValidYMD(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function normalizePhone(phone: string, code = '212'): string {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length >= 9) digits = `${code}${digits.slice(1)}`;
  return digits;
}

function buildWhatsAppUrl(phone: string, message: string, code = '212'): string {
  const digits = normalizePhone(phone, code);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function normalizeFieldKey(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || 'champ_personnalise';
}

function normalizeOwner(
  raw: string | undefined
): 'CHAABI LLD' | 'WAFA LLD' | 'SRM-FM (M-rouge)' | '' {
  const val = String(raw ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (!val) return '';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (
    val === 'M-ROUGE' ||
    val === 'M ROUGE' ||
    val === 'MROUGE' ||
    val.includes('ROUGE') ||
    val.includes('SRM')
  ) {
    return 'SRM-FM (M-rouge)';
  }
  return '';
}

function isTireChange(nature: string): boolean {
  return (
    String(nature || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') === 'changement de pneus'
  );
}

function defaultSettings(): SyncSettingsPayload {
  return {
    timezone: 'Africa/Casablanca',
    defaultCountryCode: '212',
    soundEnabled: 'true',
    autoBackupEnabled: 'true',
    companyName: 'Parc Automobile',
    updatedBadgeDays: '7',
    repairReminderTime: '10:30',
    repairStorageSubfolder: 'bons-commande',
    appPublicUrl: '',
    chaabiRecipients: { to: [], cc: [], bcc: [] },
    wafaRecipients: { to: [], cc: [], bcc: [] },
    mrougeRecipients: { to: [], cc: [], bcc: [] },
    localUpdatedAt: '',
  };
}

function parseTimeHHMMClient(
  raw: string | undefined,
  defaultHour = 10,
  defaultMinute = 30
): { hour: number; minute: number; timeStr: string } {
  const match = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return {
        hour: h,
        minute: m,
        timeStr: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
      };
    }
  }
  return {
    hour: defaultHour,
    minute: defaultMinute,
    timeStr: `${String(defaultHour).padStart(2, '0')}:${String(defaultMinute).padStart(2, '0')}`,
  };
}

function buildReminderWhatsAppMessageClient(
  triggerType: TriggerType,
  matricule: string,
  prochaineVisiteYMD: string
): string {
  const dateFR = formatDateFR(prochaineVisiteYMD);
  switch (triggerType) {
    case 'J_MINUS_7':
      return `Bonjour,\n\nnous vous informons que la visite technique du véhicule ${matricule} arrive à échéance le ${dateFR}. Merci de bien vouloir programmer la visite technique dans les délais.\n\nCordialement.`;
    case 'J_MINUS_3':
      return `Bonjour,\n\nrappel : la visite technique du véhicule ${matricule} est prévue dans 3 jours, le ${dateFR}. Merci de prendre les dispositions nécessaires pour effectuer cette visite dans les délais.\n\nCordialement.`;
    case 'JOUR_J':
      return `Bonjour,\n\nla date prévue pour la visite technique du véhicule ${matricule} est arrivée. Merci de nous confirmer si la visite technique a été effectuée.\n\nSi oui, merci de nous communiquer les nouvelles dates de visite technique afin de mettre à jour les informations.\n\nSi non, merci de bien vouloir orienter le véhicule pour effectuer la visite technique dans les meilleurs délais.\n\nCordialement.`;
    case 'J_PLUS_1':
      return `Bonjour,\n\nnous vous prions de bien vouloir nous communiquer les nouvelles dates de visite technique du véhicule ${matricule}, si la visite a déjà été effectuée.\n\nDans le cas contraire, merci de bien vouloir orienter le véhicule pour effectuer la visite technique dans les meilleurs délais.\n\nNous vous remercions pour votre collaboration.\n\nCordialement.`;
  }
}

function getReminderMotifClient(
  triggerType: TriggerType,
  matricule: string,
  conducteur: string,
  prochaineVisiteYMD: string
): string {
  const dateFR = formatDateFR(prochaineVisiteYMD);
  const driverLabel = conducteur?.trim() || 'Non renseigné';
  switch (triggerType) {
    case 'J_MINUS_7':
      return `La visite technique du véhicule ${matricule} (${driverLabel}) arrive à échéance le ${dateFR}.`;
    case 'J_MINUS_3':
      return `Rappel : la visite technique du véhicule ${matricule} (${driverLabel}) est prévue le ${dateFR}.`;
    case 'JOUR_J':
      return `La date prévue pour la visite technique du véhicule ${matricule} (${driverLabel}) est arrivée (${dateFR}).`;
    case 'J_PLUS_1':
      return `Bonjour, les informations relatives à la visite technique du véhicule ${matricule} (conducteur : ${driverLabel}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`;
  }
}

function enrichNotificationClient(
  n: FleetNotification,
  settings: SyncSettingsPayload
): FleetNotification {
  const countryCode = settings.defaultCountryCode || '212';
  const formattedMessage = buildReminderWhatsAppMessageClient(
    n.trigger_type,
    n.matricule,
    n.target_due_date
  );
  const cleanMotif =
    n.trigger_type === 'J_PLUS_1'
      ? `Bonjour, les informations relatives à la visite technique du véhicule ${n.matricule} (conducteur : ${n.conducteur}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`
      : n.motif;
  return {
    ...n,
    motif: cleanMotif,
    whatsapp_message: formattedMessage,
    whatsappUrl: buildWhatsAppUrl(n.telephone, formattedMessage, countryCode),
  };
}

function addHistoryLogClient(
  store: StandaloneStore,
  vehicleId: number | null,
  matricule: string,
  eventType: string,
  description: string,
  details?: unknown,
  createdAt?: string
): void {
  store.historyLogs.unshift({
    id: allocId(store),
    vehicle_id: vehicleId,
    matricule,
    event_type: eventType,
    description,
    details_json: details !== undefined ? JSON.stringify(details) : null,
    created_at: createdAt ?? getCasablancaNowClient().iso,
  });
  if (store.historyLogs.length > 500) {
    store.historyLogs.length = 500;
  }
}

function addRepairHistoryLogClient(
  store: StandaloneStore,
  repairRequestId: number,
  requestNumber: string,
  matricule: string,
  eventType: string,
  description: string,
  details?: unknown,
  createdAt?: string
): void {
  store.repairHistoryLogs.unshift({
    id: allocId(store),
    repair_request_id: repairRequestId,
    request_number: requestNumber,
    matricule,
    event_type: eventType,
    description,
    details_json: details !== undefined ? JSON.stringify(details) : null,
    created_at: createdAt ?? getCasablancaNowClient().iso,
  });
  if (store.repairHistoryLogs.length > 500) {
    store.repairHistoryLogs.length = 500;
  }
}

function evaluateRemindersClient(
  store: StandaloneStore,
  nowOverride?: CasablancaTime
): { created: FleetNotification[]; evaluatedAt: CasablancaTime; changed: boolean } {
  const now = nowOverride ?? getCasablancaNowClient();
  const currentMinutes = now.hour * 60 + now.minute;
  const created: FleetNotification[] = [];
  let changed = false;

  for (const v of store.vehicles) {
    if (!isValidYMD(v.prochaineVisite)) continue;
    const daysRemaining = diffDaysYMD(now.dateStr, v.prochaineVisite);
    let triggerType: TriggerType | null = null;
    let scheduledTime = '09:00';

    if (daysRemaining === 7 && currentMinutes >= 9 * 60) {
      triggerType = 'J_MINUS_7';
      scheduledTime = '09:00';
    } else if (daysRemaining === 3 && currentMinutes >= 9 * 60) {
      triggerType = 'J_MINUS_3';
      scheduledTime = '09:00';
    } else if (daysRemaining === 0 && currentMinutes >= 15 * 60) {
      triggerType = 'JOUR_J';
      scheduledTime = '15:00';
    } else if (daysRemaining < 0 && currentMinutes >= 9 * 60) {
      triggerType = 'J_PLUS_1';
      scheduledTime = '09:00';
    }

    if (!triggerType) continue;

    if (triggerType === 'J_PLUS_1') {
      for (const n of store.notifications) {
        if (
          n.vehicle_id === v.id &&
          n.target_due_date === v.prochaineVisite &&
          n.trigger_type === 'J_PLUS_1' &&
          n.trigger_date < now.dateStr &&
          n.status === 'PENDING'
        ) {
          n.status = 'SUPERSEDED';
          n.resolved_action = n.resolved_action || 'REMPLACEE_NOUVELLE_RELANCE';
          n.resolved_at = n.resolved_at || now.iso;
          changed = true;
        }
      }
    }

    const exists = store.notifications.some(
      (n) =>
        n.vehicle_id === v.id &&
        n.target_due_date === v.prochaineVisite &&
        n.trigger_type === triggerType &&
        n.trigger_date === now.dateStr
    );
    if (exists) continue;

    const motif = getReminderMotifClient(
      triggerType,
      v.matricule,
      v.conducteur,
      v.prochaineVisite
    );
    const whatsappMessage = buildReminderWhatsAppMessageClient(
      triggerType,
      v.matricule,
      v.prochaineVisite
    );

    const notif: FleetNotification = {
      id: allocId(store),
      vehicle_id: v.id,
      matricule: v.matricule,
      conducteur: v.conducteur,
      telephone: v.telephone,
      target_due_date: v.prochaineVisite,
      trigger_type: triggerType,
      trigger_date: now.dateStr,
      scheduled_time: scheduledTime,
      motif,
      whatsapp_message: whatsappMessage,
      whatsappUrl: buildWhatsAppUrl(
        v.telephone,
        whatsappMessage,
        store.settings.defaultCountryCode || '212'
      ),
      status: 'PENDING',
      sound_played: 0,
      resolved_action: null,
      resolved_at: null,
      user_choice: null,
      whatsapp_confirmed: 0,
      whatsapp_confirmed_at: null,
      dates_updated: 0,
      created_at: now.iso,
    };

    store.notifications.push(notif);
    created.push(notif);
    changed = true;

    addHistoryLogClient(
      store,
      v.id,
      v.matricule,
      'NOTIFICATION',
      motif,
      {
        notificationId: notif.id,
        triggerType,
        triggerDate: now.dateStr,
        targetDueDate: v.prochaineVisite,
      },
      now.iso
    );
  }

  if (store.notifications.length > 600) {
    store.notifications = store.notifications.slice(-600);
  }

  return { created, evaluatedAt: now, changed };
}

function evaluateRepairRemindersClient(
  store: StandaloneStore,
  nowOverride?: CasablancaTime
): { created: RepairNotification[]; evaluatedAt: CasablancaTime; reminderTime: string; changed: boolean } {
  const now = nowOverride ?? getCasablancaNowClient();
  const parsedTime = parseTimeHHMMClient(store.settings.repairReminderTime, 10, 30);
  const currentMinutes = now.hour * 60 + now.minute;
  const targetMinutes = parsedTime.hour * 60 + parsedTime.minute;

  if (currentMinutes < targetMinutes) {
    return { created: [], evaluatedAt: now, reminderTime: parsedTime.timeStr, changed: false };
  }

  const eligibleStatuses = new Set([
    'DEMANDE_TRANSMISE',
    'EN_ATTENTE_BC',
    'RAPPEL_ENVOYE',
    'BC_RECU',
    'CONDUCTEUR_A_INFORMER',
  ]);
  const created: RepairNotification[] = [];
  let changed = false;

  for (const req of store.repairRequests) {
    if (
      req.status === 'CLOTUREE' ||
      req.whatsappSentConfirmed !== 0 ||
      normalizeOwner(req.proprietaire) !== 'CHAABI LLD' ||
      !eligibleStatuses.has(req.status)
    ) {
      continue;
    }

    const createdDate = String(req.localCreatedAt || '').slice(0, 10);
    if (createdDate && createdDate > now.dateStr) continue;

    const phase: 'ATTENTE_BC' | 'ACTION_WHATSAPP' =
      req.bcReceived === 0 ? 'ATTENTE_BC' : 'ACTION_WHATSAPP';

    if (
      phase === 'ATTENTE_BC' &&
      createdDate === now.dateStr &&
      String(req.localCreatedAt || '').slice(11, 16) > parsedTime.timeStr
    ) {
      continue;
    }

    const message =
      phase === 'ATTENTE_BC'
        ? `RAPPEL : Vérifier la réception du bon de commande pour la réparation du véhicule ${req.matricule}.`
        : `ACTION REQUISE : Envoyer le bon de commande ou les instructions au conducteur du véhicule ${req.matricule}.`;

    for (const rn of store.repairNotifications) {
      if (
        rn.repair_request_id === req.id &&
        rn.status === 'PENDING' &&
        (rn.trigger_date < now.dateStr || rn.reminder_phase !== phase)
      ) {
        rn.status = 'SUPERSEDED';
        rn.resolved_at = rn.resolved_at || now.iso;
        changed = true;
      }
    }

    const exists = store.repairNotifications.some(
      (rn) =>
        rn.repair_request_id === req.id &&
        rn.trigger_date === now.dateStr &&
        rn.reminder_phase === phase
    );
    if (exists) continue;

    const notif: RepairNotification = {
      id: allocId(store),
      repair_request_id: req.id,
      matricule: req.matricule,
      proprietaire: req.proprietaire,
      conducteur: req.conducteur,
      telephone: req.telephone,
      reminder_phase: phase,
      trigger_date: now.dateStr,
      scheduled_time: parsedTime.timeStr,
      message,
      status: 'PENDING',
      sound_played: 0,
      resolved_at: null,
      created_at: now.iso,
    };

    store.repairNotifications.push(notif);
    created.push(notif);
    changed = true;

    addRepairHistoryLogClient(
      store,
      req.id,
      req.requestNumber,
      req.matricule,
      phase === 'ATTENTE_BC' ? 'RAPPEL_BC' : 'RAPPEL_WHATSAPP',
      message,
      {
        notificationId: notif.id,
        triggerDate: now.dateStr,
        scheduledTime: parsedTime.timeStr,
        phase,
      },
      now.iso
    );
  }

  if (store.repairNotifications.length > 400) {
    store.repairNotifications = store.repairNotifications.slice(-400);
  }

  return { created, evaluatedAt: now, reminderTime: parsedTime.timeStr, changed };
}

function seedDefaultFormSchema(store: StandaloneStore, nowIso: string): boolean {
  if (store.schemaSeeded) return false;
  const defaultKeys = new Set(DEFAULT_VEHICLE_FORM_SCHEMA.map((d) => d.field_key));
  const extraFields = store.customFields.filter((f) => !defaultKeys.has(f.fieldKey));
  const byKey = new Map(store.customFields.map((f) => [f.fieldKey, f]));

  const seeded: Array<SyncCustomFieldPayload & { id: number }> = DEFAULT_VEHICLE_FORM_SCHEMA.map(
    (item, idx) => {
      const existing = byKey.get(item.field_key);
      if (existing) {
        return { ...existing, sortOrder: idx, isDeleted: false };
      }
      return {
        id: allocId(store),
        fieldKey: item.field_key,
        fieldName: item.field_name,
        fieldType: item.field_type,
        options: [...item.options],
        sortOrder: idx,
        isDeleted: false,
        localUpdatedAt: nowIso,
      };
    }
  );

  extraFields
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((ex, idx) => {
      seeded.push({
        ...ex,
        sortOrder: DEFAULT_VEHICLE_FORM_SCHEMA.length + idx,
      });
    });

  store.customFields = seeded;
  store.deletions.customFields = store.deletions.customFields.filter(
    (d) => !defaultKeys.has(d.syncUid)
  );
  store.schemaSeeded = true;
  return true;
}

function migrateSrmFmOwnerInStore(store: StandaloneStore, nowIso: string): boolean {
  let dirty = false;
  const target = 'SRM-FM (M-rouge)';
  const propField = store.customFields.find((f) => f.fieldKey === '__sys_proprietaire');
  if (propField && Array.isArray(propField.options)) {
    const nextOpts = Array.from(
      new Set(
        propField.options.map((opt) => {
          const u = String(opt || '').trim().toUpperCase();
          return u.includes('ROUGE') || u.includes('SRM') ? target : opt;
        })
      )
    );
    if (JSON.stringify(nextOpts) !== JSON.stringify(propField.options)) {
      propField.options = nextOpts;
      propField.localUpdatedAt = nowIso;
      dirty = true;
    }
  }
  for (const v of store.vehicles) {
    const u = String(v.proprietaire || '').trim().toUpperCase();
    if ((u.includes('ROUGE') || u.includes('SRM')) && v.proprietaire !== target) {
      v.proprietaire = target;
      v.localUpdatedAt = nowIso;
      dirty = true;
    }
  }
  for (const rr of store.repairRequests) {
    const u = String(rr.proprietaire || '').trim().toUpperCase();
    if ((u.includes('ROUGE') || u.includes('SRM')) && rr.proprietaire !== target) {
      rr.proprietaire = target;
      rr.localUpdatedAt = nowIso;
      dirty = true;
    }
  }
  return dirty;
}

function loadStore(): StandaloneStore {
  const nowIso = getCasablancaNowClient().iso;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StandaloneStore>;
      if (parsed && Array.isArray(parsed.vehicles)) {
        const store: StandaloneStore = {
          nextId: Number(parsed.nextId) || 1,
          schemaSeeded: Boolean(parsed.schemaSeeded),
          vehicles: parsed.vehicles || [],
          customFields: parsed.customFields || [],
          repairRequests: parsed.repairRequests || [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          repairNotifications: Array.isArray(parsed.repairNotifications)
            ? parsed.repairNotifications
            : [],
          historyLogs: Array.isArray(parsed.historyLogs) ? parsed.historyLogs : [],
          repairHistoryLogs: Array.isArray(parsed.repairHistoryLogs)
            ? parsed.repairHistoryLogs
            : [],
          settings: { ...defaultSettings(), ...(parsed.settings || {}) },
          deletions: parsed.deletions || { vehicles: [], customFields: [], repairRequests: [] },
        };
        const seeded = seedDefaultFormSchema(store, nowIso);
        const migrated = migrateSrmFmOwnerInStore(store, nowIso);
        if (seeded || migrated) {
          saveStore(store);
        }
        return store;
      }
    }
  } catch {
    // ignore corrupted cache
  }
  const fresh: StandaloneStore = {
    nextId: 1,
    schemaSeeded: false,
    vehicles: [],
    customFields: [],
    repairRequests: [],
    notifications: [],
    repairNotifications: [],
    historyLogs: [],
    repairHistoryLogs: [],
    settings: defaultSettings(),
    deletions: { vehicles: [], customFields: [], repairRequests: [] },
  };
  seedDefaultFormSchema(fresh, nowIso);
  return fresh;
}

function saveStore(store: StandaloneStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota
  }
}

function allocId(store: StandaloneStore): number {
  const id = store.nextId;
  store.nextId += 1;
  return id;
}

function buildFormFields(store: StandaloneStore): VehicleFormField[] {
  return store.customFields
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((cf) => {
      const sysField = SYSTEM_FIELD_MAP[cf.fieldKey] ?? null;
      return {
        id: cf.id,
        field_key: cf.fieldKey,
        field_name: cf.fieldName,
        field_type: cf.fieldType,
        options: Array.isArray(cf.options) ? cf.options : [],
        sort_order: cf.sortOrder,
        is_system: sysField !== null,
        system_field: sysField,
        is_required: sysField === 'matricule',
      };
    });
}

function buildHiddenSystemFields(store: StandaloneStore): HiddenSystemField[] {
  const activeKeys = new Set(
    store.customFields
      .filter((f) => f.fieldKey.startsWith(SYSTEM_FIELD_PREFIX))
      .map((f) => f.fieldKey)
  );
  return DEFAULT_VEHICLE_FORM_SCHEMA.filter(
    (d) => d.field_key.startsWith(SYSTEM_FIELD_PREFIX) && !activeKeys.has(d.field_key)
  ).map((d) => ({
    field_key: d.field_key,
    field_name: d.field_name,
    field_type: d.field_type,
    options: [...d.options],
    system_field: SYSTEM_FIELD_MAP[d.field_key],
  }));
}

function toAppSettings(s: SyncSettingsPayload): AppSettings {
  return {
    timezone: s.timezone || 'Africa/Casablanca',
    default_country_code: s.defaultCountryCode || '212',
    sound_enabled: s.soundEnabled || 'true',
    auto_backup_enabled: s.autoBackupEnabled || 'true',
    company_name: s.companyName || 'Parc Automobile',
    updated_badge_days: s.updatedBadgeDays || '7',
    wafa_lld_emails: JSON.stringify(s.wafaRecipients?.to || []),
    chaabi_lld_emails: JSON.stringify(s.chaabiRecipients?.to || []),
    chaabi_recipients_json: JSON.stringify(s.chaabiRecipients || { to: [], cc: [], bcc: [] }),
    wafa_recipients_json: JSON.stringify(s.wafaRecipients || { to: [], cc: [], bcc: [] }),
    mrouge_recipients_json: JSON.stringify(s.mrougeRecipients || { to: [], cc: [], bcc: [] }),
    repair_reminder_time: s.repairReminderTime || '10:30',
    repair_storage_subfolder: s.repairStorageSubfolder || 'bons-commande',
    app_public_url: s.appPublicUrl || '',
  };
}

function enrichVehicleClient(
  v: SyncVehiclePayload & { id: number },
  todayYMD: string,
  settings: SyncSettingsPayload,
  defs: Array<SyncCustomFieldPayload & { id: number }>
): Vehicle {
  const hasValidDue = isValidYMD(v.prochaineVisite);
  const daysRemaining = hasValidDue ? diffDaysYMD(todayYMD, v.prochaineVisite) : 999;
  const updatedBadgeDays = Number(settings.updatedBadgeDays || '7');
  let statusCode: Vehicle['statusCode'] = 'UP_TO_DATE';
  let statusLabel = hasValidDue ? 'À jour' : 'Visite non planifiée';
  let color: Vehicle['color'] = hasValidDue ? 'green' : 'blue';

  if (hasValidDue) {
    if (daysRemaining < 0) {
      statusCode = 'PENDING_UPDATE';
      statusLabel = 'En attente de mise à jour';
      color = 'red';
    } else if (daysRemaining === 0) {
      statusCode = 'DUE_TODAY';
      statusLabel = "Échéance aujourd'hui";
      color = 'red';
    } else if (daysRemaining <= 3) {
      statusCode = 'DUE_3_DAYS';
      statusLabel = `Dans ${daysRemaining} jour${daysRemaining > 1 ? 's' : ''}`;
      color = 'orange';
    } else if (daysRemaining <= 7) {
      statusCode = 'DUE_7_DAYS';
      statusLabel = `Dans ${daysRemaining} jours`;
      color = 'orange';
    } else if (v.updatedDatesAt && isValidYMD(v.updatedDatesAt.slice(0, 10))) {
      const since = diffDaysYMD(v.updatedDatesAt.slice(0, 10), todayYMD);
      if (since >= 0 && since <= updatedBadgeDays) {
        statusCode = 'UPDATED';
        statusLabel = 'Informations mises à jour';
        color = 'blue';
      }
    }
  }

  const suggestedTrigger: Vehicle['suggestedTrigger'] =
    daysRemaining < 0
      ? 'J_PLUS_1'
      : daysRemaining === 0
        ? 'JOUR_J'
        : daysRemaining <= 3
          ? 'J_MINUS_3'
          : 'J_MINUS_7';

  const dateFR = hasValidDue ? formatDateFR(v.prochaineVisite) : 'Non planifiée';
  const whatsappMessage = `Bonjour,\n\nla visite technique du véhicule ${v.matricule} est prévue le ${dateFR}.`;
  const defByKey = new Map(defs.map((d) => [d.fieldKey, d]));

  const custom_fields: VehicleCustomField[] = Object.entries(v.customFieldValues || {})
    .filter(([key]) => !key.startsWith(SYSTEM_FIELD_PREFIX))
    .map(
    ([key, val], idx) => {
      const def = defByKey.get(key);
      const meta = v.customFieldMeta?.[key];
      return {
        vehicle_id: v.id,
        definition_id: def?.id ?? null,
        field_key: key,
        field_name: def?.fieldName || meta?.fieldName || key,
        field_type: (def?.fieldType || meta?.fieldType || 'text') as CustomFieldType,
        field_value: String(val ?? ''),
        options: def?.options || meta?.options || [],
        sort_order: def?.sortOrder ?? meta?.sortOrder ?? idx,
      };
    }
  );

  return {
    id: v.id,
    matricule: v.matricule,
    marque_modele: v.marqueModele,
    proprietaire: v.proprietaire,
    affectation: v.affectation,
    conducteur: v.conducteur,
    telephone: v.telephone,
    derniere_visite: v.derniereVisite,
    prochaine_visite: v.prochaineVisite,
    updated_dates_at: v.updatedDatesAt || null,
    last_relance_date: v.lastRelanceDate || null,
    notes: v.notes || '',
    created_at: v.localCreatedAt,
    updated_at: v.localUpdatedAt,
    custom_fields,
    statusCode,
    statusLabel,
    color,
    daysRemaining,
    suggestedTrigger,
    whatsappMessage,
    whatsappUrl: buildWhatsAppUrl(v.telephone, whatsappMessage, settings.defaultCountryCode),
  };
}

const REPAIR_STATUS_LABELS: Record<string, string> = {
  DEMANDE_ENREGISTREE: 'Demande enregistrée',
  DEMANDE_TRANSMISE: 'Demande transmise',
  EN_ATTENTE_BC: 'En attente du bon de commande',
  RAPPEL_ENVOYE: 'Rappel envoyé',
  BC_RECU: 'Bon de commande reçu',
  CONDUCTEUR_A_INFORMER: 'Conducteur à informer',
  CONDUCTEUR_INFORME: 'Conducteur informé',
  PRESTATAIRE_RENSEIGNE: 'Prestataire renseigné',
  DESCRIPTION_ENREGISTREE: 'Description des interventions enregistrée',
  DEVIS_EN_COURS: 'Devis en cours de remplissage',
  AVIS_ETABLI: "Avis d'entretien établi",
  AVIS_TRANSMIS: 'Avis transmis au service régional',
  EN_ATTENTE_OT: "En attente de l'OT",
  OT_RECU: 'OT reçu',
  REPARATION_EN_COURS: 'Réparation en cours',
  WHATSAPP_A_ENVOYER: 'Conducteur à informer',
  ORIENTE_PRESTATAIRE: 'Conducteur informé',
  CLOTUREE: 'Procédure clôturée',
};

function getRecipientsForOwner(owner: string, settings: SyncSettingsPayload): RepairRecipientConfig {
  const norm = normalizeOwner(owner);
  if (norm === 'CHAABI LLD') return settings.chaabiRecipients || { to: [], cc: [], bcc: [] };
  if (norm === 'WAFA LLD') return settings.wafaRecipients || { to: [], cc: [], bcc: [] };
  if (norm === 'SRM-FM (M-rouge)') return settings.mrougeRecipients || { to: [], cc: [], bcc: [] };
  return { to: [], cc: [], bcc: [] };
}

function buildMailto(cfg: RepairRecipientConfig, subject: string, body: string): string {
  const params: string[] = [];
  if (cfg.cc.length > 0) params.push(`cc=${encodeURIComponent(cfg.cc.join(','))}`);
  if (cfg.bcc.length > 0) params.push(`bcc=${encodeURIComponent(cfg.bcc.join(','))}`);
  params.push(`subject=${encodeURIComponent(subject)}`);
  params.push(`body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`);
  return `mailto:${cfg.to.join(',')}?${params.join('&')}`;
}

function buildOutlookWeb(cfg: RepairRecipientConfig, subject: string, body: string): string {
  const q = new URLSearchParams();
  if (cfg.to.length > 0) q.set('to', cfg.to.join(';'));
  if (cfg.cc.length > 0) q.set('cc', cfg.cc.join(';'));
  if (cfg.bcc.length > 0) q.set('bcc', cfg.bcc.join(';'));
  q.set('subject', subject);
  q.set('body', body);
  return `https://outlook.office.com/mail/deeplink/compose?${q.toString()}`;
}

function enrichRepairClient(
  r: SyncRepairRequestPayload & { id: number },
  settings: SyncSettingsPayload,
  vehicles: Array<SyncVehiclePayload & { id: number }>
): RepairRequest {
  const recCfg = getRecipientsForOwner(r.proprietaire, settings);
  const owner = normalizeOwner(r.proprietaire);
  const subject =
    owner === 'SRM-FM (M-rouge)'
      ? `Avis d'entretien - Véhicule ${r.matricule}`
      : `Demande de réparation/entretien concernant le véhicule ${r.matricule}`;
  const reminderSubject = `Rappel - Demande de réparation/entretien concernant le véhicule ${r.matricule}`;
  const refLine =
    isTireChange(r.natureIntervention) && r.tireReference
      ? `\n\n- Réf. : ${r.tireReference}`
      : '';
  const body =
    `Bonjour,\n\nNous avons l'honneur de vous demander d'intervenir pour le véhicule ${r.matricule}.\n\n` +
    `Entretien demandé : ${r.natureIntervention}${refLine}\n\n` +
    `Kilométrage : ${Math.round(r.kilometrage).toLocaleString('fr-FR')} km\n\n` +
    `Affectation du véhicule : ${r.affectation || 'Non renseignée'}\n\n` +
    `Conducteur : ${r.conducteur || 'Non renseigné'}\n\nN° TEL : ${r.telephone || 'Non renseigné'}`;

  const matchedVeh = vehicles.find(
    (v) => v.syncUid === r.vehicleSyncUid || v.matricule === r.matricule
  );

  const interventions: RepairInterventionItem[] = (r.interventions || []).map((it, idx) => ({
    id: idx + 1,
    repair_request_id: r.id,
    prestation: it.prestation,
    quantite: it.quantite || '1',
    sort_order: it.sortOrder ?? idx,
  }));

  const quotes: RepairQuote[] = ([1, 2, 3] as const).map((num) => {
    const saved = (r.quotes || []).find((q) => Number(q.quoteNumber) === num);
    const items = interventions.map((it, idx) => {
      const amt = saved?.amounts?.[idx] ?? null;
      return {
        intervention_id: it.id || idx + 1,
        prestation: it.prestation,
        quantite: it.quantite,
        montant: amt !== null && amt !== undefined ? Number(amt) : null,
        sort_order: idx,
      };
    });
    return {
      quote_number: num,
      prestataire: saved?.prestataire || '',
      adresse: saved?.adresse || '',
      numero_sntl: saved?.numeroSntl || '',
      items,
      total: items.reduce((s, it) => s + (it.montant ?? 0), 0),
    };
  });

  const waMessage =
    owner === 'WAFA LLD'
      ? `Bonjour,\n\nNous vous informons que votre demande d'entretien pour le véhicule ${r.matricule} est acceptée.\n\nVeuillez orienter le véhicule vers le prestataire : ${r.prestataire || 'concerné'}.\n\nCordialement.`
      : `Bonjour ${r.conducteur},\n\nVotre véhicule ${r.matricule} doit être orienté vers le prestataire pour : ${r.natureIntervention} (${Math.round(r.kilometrage).toLocaleString('fr-FR')} km).`;

  return {
    id: r.id,
    request_number: r.requestNumber,
    vehicle_id: matchedVeh?.id ?? null,
    matricule: r.matricule,
    marque_modele: r.marqueModele,
    proprietaire: r.proprietaire,
    affectation: r.affectation,
    conducteur: r.conducteur,
    telephone: r.telephone,
    nature_intervention: r.natureIntervention,
    tire_reference: r.tireReference || '',
    kilometrage: r.kilometrage,
    prestataire: r.prestataire || '',
    notes: r.notes || '',
    status: r.status as RepairStatusCode,
    statusLabel: REPAIR_STATUS_LABELS[r.status] ?? r.status,
    outlook_opened_at: r.outlookOpenedAt || null,
    outlook_sent_confirmed: r.outlookSentConfirmed,
    outlook_sent_at: r.outlookSentAt || null,
    outlook_recipients: JSON.stringify(recCfg.to),
    outlookRecipientConfig: recCfg,
    outlookRecipients: recCfg.to,
    outlookCc: recCfg.cc,
    outlookBcc: recCfg.bcc,
    outlookSubject: subject,
    outlookReminderSubject: reminderSubject,
    outlookMailtoUrl: buildMailto(recCfg, subject, body),
    outlookWebUrl: buildOutlookWeb(recCfg, subject, body),
    outlookReminderMailtoUrl: buildMailto(recCfg, reminderSubject, body),
    outlookReminderWebUrl: buildOutlookWeb(recCfg, reminderSubject, body),
    reminder_count: r.reminderCount,
    last_reminder_sent_at: r.lastReminderSentAt || null,
    bc_received: r.bcReceived,
    bc_received_at: r.bcReceivedAt || null,
    bc_filename: null,
    bc_original_name: null,
    bc_mime_type: null,
    bc_size_bytes: null,
    bc_token: null,
    bc_uploaded_at: null,
    hasDocument: false,
    bcRelativePath: null,
    bcDownloadUrl: null,
    avis_established_at: r.avisEstablishedAt || null,
    avis_sent_at: r.avisSentAt || null,
    hasSignedAvis: false,
    signed_avis_original_name: null,
    signed_avis_size_bytes: null,
    signedAvisRelativePath: null,
    avisPdfPath: `/api/repairs/${r.id}/avis-pdf`,
    ot_received: r.otReceived,
    ot_received_at: r.otReceivedAt || null,
    whatsapp_prepared_at: r.whatsappPreparedAt || null,
    whatsapp_sent_confirmed: r.whatsappSentConfirmed,
    whatsapp_sent_at: r.whatsappSentAt || null,
    whatsappUrl: buildWhatsAppUrl(r.telephone, waMessage, settings.defaultCountryCode),
    interventions,
    quotes,
    closed_at: r.closedAt || null,
    last_reminded_date: null,
    created_at: r.localCreatedAt,
    updated_at: r.localUpdatedAt,
  };
}

function buildRepairStats(requests: RepairRequest[]): RepairStats {
  const active = requests.filter((r) => r.status !== 'CLOTUREE');
  return {
    total: requests.length,
    pendingBc: active.filter((r) =>
      ['EN_ATTENTE_BC', 'DEMANDE_TRANSMISE', 'RAPPEL_ENVOYE'].includes(r.status)
    ).length,
    bcReceived: active.filter((r) => r.bc_received === 1).length,
    toSendWhatsapp: active.filter(
      (r) =>
        r.whatsapp_sent_confirmed === 0 &&
        ['BC_RECU', 'CONDUCTEUR_A_INFORMER', 'PRESTATAIRE_RENSEIGNE', 'WHATSAPP_A_ENVOYER'].includes(
          r.status
        )
    ).length,
    oriented: active.filter((r) =>
      ['ORIENTE_PRESTATAIRE', 'CONDUCTEUR_INFORME', 'REPARATION_EN_COURS'].includes(r.status)
    ).length,
    closed: requests.filter((r) => r.status === 'CLOTUREE').length,
    activeCount: active.length,
    chaabiActive: active.filter((r) => normalizeOwner(r.proprietaire) === 'CHAABI LLD').length,
    wafaActive: active.filter((r) => normalizeOwner(r.proprietaire) === 'WAFA LLD').length,
    mrougeActive: active.filter((r) => normalizeOwner(r.proprietaire) === 'SRM-FM (M-rouge)').length,
  };
}

export function getStandaloneSyncSnapshot(): SyncSnapshot {
  const store = loadStore();
  return {
    vehicles: store.vehicles.map(({ id: _id, ...v }) => v),
    customFields: store.customFields.map(({ id: _id, ...cf }) => cf),
    repairRequests: store.repairRequests.map(({ id: _id, ...rr }) => rr),
    settings: store.settings,
    deletions: store.deletions,
  };
}

export function applyRemoteCacheToStandalone(cache: RemoteCache): {
  changedVehicles: boolean;
  changedCustomFields: boolean;
  changedRepairs: boolean;
  changedSettings: boolean;
} {
  const store = loadStore();
  let changedVehicles = false;
  let changedCustomFields = false;
  let changedRepairs = false;
  let changedSettings = false;

  // 1. Custom fields
  let hasRemoteSysFields = false;
  for (const cf of cache.customFields.values()) {
    const idx = store.customFields.findIndex((x) => x.fieldKey === cf.fieldKey);
    if (cf.isDeleted) {
      if (idx >= 0 && (!store.customFields[idx].localUpdatedAt || cf.localUpdatedAt >= store.customFields[idx].localUpdatedAt)) {
        store.customFields.splice(idx, 1);
        changedCustomFields = true;
      }
      continue;
    }
    if (cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX)) {
      hasRemoteSysFields = true;
    }
    const localDel = store.deletions.customFields.find((d) => d.syncUid === cf.fieldKey);
    if (localDel && localDel.deletedAt > cf.localUpdatedAt) continue;
    store.deletions.customFields = store.deletions.customFields.filter((d) => d.syncUid !== cf.fieldKey);

    if (idx < 0) {
      store.customFields.push({ ...cf, id: allocId(store) });
      changedCustomFields = true;
    } else if (cf.localUpdatedAt > store.customFields[idx].localUpdatedAt) {
      store.customFields[idx] = { ...cf, id: store.customFields[idx].id };
      changedCustomFields = true;
    }
  }
  if (hasRemoteSysFields) {
    store.schemaSeeded = true;
  }

  // 2. Vehicles
  const nowClient = getCasablancaNowClient();
  for (const rv of cache.vehicles.values()) {
    const idx = store.vehicles.findIndex(
      (x) => x.syncUid === rv.syncUid || x.matricule === rv.matricule.toUpperCase()
    );
    if (rv.isDeleted) {
      if (idx >= 0 && (!store.vehicles[idx].localUpdatedAt || rv.localUpdatedAt >= store.vehicles[idx].localUpdatedAt)) {
        const removedId = store.vehicles[idx].id;
        store.vehicles.splice(idx, 1);
        store.notifications = store.notifications.filter((n) => n.vehicle_id !== removedId);
        changedVehicles = true;
      }
      continue;
    }
    const localDel = store.deletions.vehicles.find((d) => d.syncUid === rv.syncUid);
    if (localDel && localDel.deletedAt > rv.localUpdatedAt) continue;
    store.deletions.vehicles = store.deletions.vehicles.filter((d) => d.syncUid !== rv.syncUid);

    if (idx < 0) {
      store.vehicles.push({ ...rv, id: allocId(store) });
      changedVehicles = true;
    } else if (rv.localUpdatedAt > store.vehicles[idx].localUpdatedAt) {
      const existingVeh = store.vehicles[idx];
      const existingId = existingVeh.id;
      const datesChanged = existingVeh.prochaineVisite !== rv.prochaineVisite;
      store.vehicles[idx] = { ...rv, id: existingId };
      if (datesChanged) {
        for (const n of store.notifications) {
          if (
            n.vehicle_id === existingId &&
            (n.status === 'PENDING' || n.status === 'WHATSAPP_SENT') &&
            n.target_due_date !== rv.prochaineVisite
          ) {
            n.status = 'SUPERSEDED';
            n.resolved_action = 'CYCLE_REINITIALISE';
            n.resolved_at = nowClient.iso;
          }
        }
      }
      changedVehicles = true;
    }
  }

  // 3. Settings
  if (cache.settings) {
    const rs = cache.settings;
    if (!store.settings.localUpdatedAt || rs.localUpdatedAt > store.settings.localUpdatedAt) {
      store.settings = { ...rs };
      changedSettings = true;
    }
  }

  // 4. Repair requests
  for (const rr of cache.repairRequests.values()) {
    const idx = store.repairRequests.findIndex(
      (x) => x.syncUid === rr.syncUid || x.requestNumber === rr.requestNumber
    );
    if (rr.isDeleted) {
      if (idx >= 0 && (!store.repairRequests[idx].localUpdatedAt || rr.localUpdatedAt >= store.repairRequests[idx].localUpdatedAt)) {
        const removedId = store.repairRequests[idx].id;
        store.repairRequests.splice(idx, 1);
        store.repairNotifications = store.repairNotifications.filter(
          (rn) => rn.repair_request_id !== removedId
        );
        changedRepairs = true;
      }
      continue;
    }
    const localDel = store.deletions.repairRequests.find((d) => d.syncUid === rr.syncUid);
    if (localDel && localDel.deletedAt > rr.localUpdatedAt) continue;
    store.deletions.repairRequests = store.deletions.repairRequests.filter((d) => d.syncUid !== rr.syncUid);

    if (idx < 0) {
      store.repairRequests.push({ ...rr, id: allocId(store) });
      changedRepairs = true;
    } else if (rr.localUpdatedAt > store.repairRequests[idx].localUpdatedAt) {
      const existingId = store.repairRequests[idx].id;
      store.repairRequests[idx] = { ...rr, id: existingId };
      for (const rn of store.repairNotifications) {
        if (rn.repair_request_id !== existingId || rn.status !== 'PENDING') continue;
        if (
          rr.status === 'CLOTUREE' ||
          rr.whatsappSentConfirmed === 1 ||
          (rr.bcReceived === 1 && rn.reminder_phase === 'ATTENTE_BC')
        ) {
          rn.status = 'RESOLVED';
          rn.resolved_at = rn.resolved_at || nowClient.iso;
        }
      }
      changedRepairs = true;
    }
  }

  migrateSrmFmOwnerInStore(store, nowClient.iso);
  evaluateRemindersClient(store, nowClient);
  evaluateRepairRemindersClient(store, nowClient);
  saveStore(store);
  return { changedVehicles, changedCustomFields, changedRepairs, changedSettings };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (!init?.body || typeof init.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function handleStandaloneRequest(urlStr: string, init?: RequestInit): Promise<Response> {
  const url = new URL(urlStr, window.location.origin);
  const path = url.pathname;
  const method = (init?.method || 'GET').toUpperCase();
  const store = loadStore();
  const now = getCasablancaNowClient();

  const notifyMutated = () => {
    saveStore(store);
    mutationCallback?.();
  };

  // Dashboard
  if (path === '/api/dashboard' && method === 'GET') {
    const evalRes = evaluateRemindersClient(store, now);
    const repEvalRes = evaluateRepairRemindersClient(store, now);
    if (evalRes.changed || repEvalRes.changed) {
      saveStore(store);
    }

    const vehicles = store.vehicles
      .map((v) => enrichVehicleClient(v, now.dateStr, store.settings, store.customFields))
      .sort((a, b) => a.prochaine_visite.localeCompare(b.prochaine_visite));
    const repairs = store.repairRequests.map((r) =>
      enrichRepairClient(r, store.settings, store.vehicles)
    );
    const pendingNotifications = store.notifications
      .filter((n) => n.status === 'PENDING')
      .slice()
      .sort(
        (a, b) =>
          a.target_due_date.localeCompare(b.target_due_date) ||
          a.trigger_date.localeCompare(b.trigger_date) ||
          a.id - b.id
      )
      .map((n) => enrichNotificationClient(n, store.settings));
    const pendingRepairNotifications = store.repairNotifications
      .filter((rn) => rn.status === 'PENDING')
      .slice()
      .sort((a, b) => a.trigger_date.localeCompare(b.trigger_date) || a.id - b.id);

    return jsonResponse({
      now,
      stats: {
        total: vehicles.length,
        dueWithin7Days: vehicles.filter((v) => v.daysRemaining >= 1 && v.daysRemaining <= 7).length,
        dueWithin3Days: vehicles.filter((v) => v.daysRemaining >= 1 && v.daysRemaining <= 3).length,
        dueArrived: vehicles.filter((v) => v.daysRemaining <= 0).length,
        pendingUpdate: vehicles.filter((v) => v.daysRemaining < 0).length,
        upToDate: vehicles.filter((v) => v.daysRemaining > 7).length,
        recentlyUpdated: vehicles.filter((v) => v.statusCode === 'UPDATED').length,
      },
      vehicles,
      pendingNotifications,
      settings: toAppSettings(store.settings),
      repairStats: buildRepairStats(repairs),
      pendingRepairNotifications,
    });
  }

  // Unified vehicle form fields
  if (path === '/api/vehicle-form-fields' && method === 'GET') {
    return jsonResponse({
      fields: buildFormFields(store),
      hiddenSystemFields: buildHiddenSystemFields(store),
    });
  }

  if (path === '/api/vehicle-form-fields' && method === 'POST') {
    const body = parseBody(init);
    const fieldName = String(body.field_name ?? '').trim();
    if (!fieldName) return jsonResponse({ error: 'Veuillez saisir le nom du champ.' }, 400);
    const fieldKey = normalizeFieldKey(fieldName);
    if (
      store.customFields.some(
        (f) => f.fieldKey === fieldKey || f.fieldName.trim().toLowerCase() === fieldName.toLowerCase()
      )
    ) {
      return jsonResponse({ error: `Un champ « ${fieldName} » existe déjà dans le formulaire.` }, 409);
    }
    const sorted = store.customFields
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const rawInsert = body.insert_index;
    const insertAt =
      rawInsert !== undefined &&
      rawInsert !== null &&
      Number.isInteger(Number(rawInsert)) &&
      Number(rawInsert) >= 0 &&
      Number(rawInsert) <= sorted.length
        ? Number(rawInsert)
        : sorted.length;

    const newField: SyncCustomFieldPayload & { id: number } = {
      id: allocId(store),
      fieldKey,
      fieldName,
      fieldType: (body.field_type as CustomFieldType) || 'text',
      options: Array.isArray(body.options) ? body.options.map(String).filter(Boolean) : [],
      sortOrder: insertAt,
      isDeleted: false,
      localUpdatedAt: now.iso,
    };

    sorted.splice(insertAt, 0, newField);
    sorted.forEach((f, idx) => {
      f.sortOrder = idx;
      f.localUpdatedAt = now.iso;
    });
    store.customFields = sorted;
    store.deletions.customFields = store.deletions.customFields.filter((d) => d.syncUid !== fieldKey);
    notifyMutated();
    const fields = buildFormFields(store);
    return jsonResponse(
      {
        definition: fields.find((f) => f.id === newField.id),
        fields,
        hiddenSystemFields: buildHiddenSystemFields(store),
      },
      201
    );
  }

  if (path === '/api/vehicle-form-fields/reorder' && method === 'PUT') {
    const body = parseBody(init);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    const seen = new Set<number>();
    let idx = 0;
    for (const id of ids) {
      if (!seen.has(id)) {
        const f = store.customFields.find((x) => x.id === id);
        if (f) {
          seen.add(id);
          f.sortOrder = idx++;
          f.localUpdatedAt = now.iso;
        }
      }
    }
    store.customFields
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .forEach((f) => {
        if (!seen.has(f.id)) {
          f.sortOrder = idx++;
          f.localUpdatedAt = now.iso;
        }
      });
    notifyMutated();
    return jsonResponse({
      fields: buildFormFields(store),
      hiddenSystemFields: buildHiddenSystemFields(store),
    });
  }

  if (path === '/api/vehicle-form-fields/reset-default' && method === 'POST') {
    const defaultKeys = new Set(DEFAULT_VEHICLE_FORM_SCHEMA.map((d) => d.field_key));
    const extras = store.customFields
      .filter((f) => !defaultKeys.has(f.fieldKey))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const byKey = new Map(store.customFields.map((f) => [f.fieldKey, f]));

    const nextFields: Array<SyncCustomFieldPayload & { id: number }> = DEFAULT_VEHICLE_FORM_SCHEMA.map(
      (item, idx) => {
        const existing = byKey.get(item.field_key);
        return {
          id: existing?.id ?? allocId(store),
          fieldKey: item.field_key,
          fieldName: item.field_name,
          fieldType: item.field_type,
          options: [...item.options],
          sortOrder: idx,
          isDeleted: false,
          localUpdatedAt: now.iso,
        };
      }
    );
    extras.forEach((ex, idx) => {
      nextFields.push({
        ...ex,
        sortOrder: DEFAULT_VEHICLE_FORM_SCHEMA.length + idx,
        localUpdatedAt: now.iso,
      });
    });

    store.customFields = nextFields;
    store.deletions.customFields = store.deletions.customFields.filter(
      (d) => !defaultKeys.has(d.syncUid)
    );
    store.schemaSeeded = true;
    notifyMutated();
    return jsonResponse({
      fields: buildFormFields(store),
      hiddenSystemFields: buildHiddenSystemFields(store),
    });
  }

  const restoreMatch = path.match(/^\/api\/vehicle-form-fields\/restore\/([^/]+)$/);
  if (restoreMatch && method === 'POST') {
    const key = decodeURIComponent(restoreMatch[1]);
    const spec = DEFAULT_VEHICLE_FORM_SCHEMA.find(
      (d) => d.field_key === key && d.field_key.startsWith(SYSTEM_FIELD_PREFIX)
    );
    if (!spec) return jsonResponse({ error: 'Champ système introuvable.' }, 404);
    let existing = store.customFields.find((f) => f.fieldKey === key);
    if (!existing) {
      const maxOrder = store.customFields.reduce((m, f) => Math.max(m, f.sortOrder), -1);
      existing = {
        id: allocId(store),
        fieldKey: spec.field_key,
        fieldName: spec.field_name,
        fieldType: spec.field_type,
        options: [...spec.options],
        sortOrder: maxOrder + 1,
        isDeleted: false,
        localUpdatedAt: now.iso,
      };
      store.customFields.push(existing);
    } else {
      existing.localUpdatedAt = now.iso;
    }
    store.deletions.customFields = store.deletions.customFields.filter((d) => d.syncUid !== key);
    notifyMutated();
    const fields = buildFormFields(store);
    return jsonResponse({
      field: fields.find((f) => f.id === existing!.id),
      fields,
      hiddenSystemFields: buildHiddenSystemFields(store),
    });
  }

  const vffMatch = path.match(/^\/api\/vehicle-form-fields\/(\d+)$/);
  if (vffMatch) {
    const id = Number(vffMatch[1]);
    const cf = store.customFields.find((f) => f.id === id);
    if (!cf) return jsonResponse({ error: 'Champ introuvable.' }, 404);

    if (method === 'PUT') {
      const body = parseBody(init);
      const nextName = String(body.field_name ?? cf.fieldName).trim();
      if (!nextName) return jsonResponse({ error: 'Veuillez saisir le nom du champ.' }, 400);
      const isSystem = cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX);
      const nextKey = isSystem ? cf.fieldKey : normalizeFieldKey(nextName);
      if (
        store.customFields.some(
          (f) =>
            f.id !== id &&
            (f.fieldName.trim().toLowerCase() === nextName.toLowerCase() ||
              (!isSystem && f.fieldKey === nextKey))
        )
      ) {
        return jsonResponse({ error: `Un autre champ utilise déjà le nom « ${nextName} ».` }, 409);
      }
      const oldKey = cf.fieldKey;
      cf.fieldKey = nextKey;
      cf.fieldName = nextName;
      cf.fieldType = (body.field_type as CustomFieldType) || cf.fieldType;
      cf.options =
        cf.fieldType === 'select' && Array.isArray(body.options)
          ? Array.from(new Set(body.options.map((x) => String(x ?? '').trim()).filter(Boolean)))
          : cf.fieldType === 'select'
            ? cf.options
            : [];
      cf.localUpdatedAt = now.iso;

      if (!isSystem && oldKey !== nextKey) {
        store.deletions.customFields.push({ syncUid: oldKey, deletedAt: now.iso });
        store.deletions.customFields = store.deletions.customFields.filter((d) => d.syncUid !== nextKey);
        store.vehicles.forEach((v) => {
          if (v.customFieldValues && oldKey in v.customFieldValues) {
            v.customFieldValues[nextKey] = v.customFieldValues[oldKey];
            delete v.customFieldValues[oldKey];
          }
          if (v.customFieldMeta && oldKey in v.customFieldMeta) {
            v.customFieldMeta[nextKey] = { ...v.customFieldMeta[oldKey], fieldName: nextName };
            delete v.customFieldMeta[oldKey];
          }
        });
      }

      notifyMutated();
      const fields = buildFormFields(store);
      return jsonResponse({
        definition: fields.find((f) => f.id === id),
        fields,
        hiddenSystemFields: buildHiddenSystemFields(store),
      });
    }

    if (method === 'DELETE') {
      if (cf.fieldKey === '__sys_matricule') {
        return jsonResponse(
          {
            error: `Le champ « ${cf.fieldName} » est obligatoire pour identifier chaque véhicule et ne peut pas être supprimé.`,
          },
          400
        );
      }
      store.customFields = store.customFields.filter((f) => f.id !== id);
      store.deletions.customFields.push({ syncUid: cf.fieldKey, deletedAt: now.iso });
      if (!cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX)) {
        store.vehicles.forEach((v) => {
          if (v.customFieldValues) delete v.customFieldValues[cf.fieldKey];
          if (v.customFieldMeta) delete v.customFieldMeta[cf.fieldKey];
        });
      }
      notifyMutated();
      return jsonResponse({
        deleted: true,
        fields: buildFormFields(store),
        hiddenSystemFields: buildHiddenSystemFields(store),
      });
    }
  }

  // Custom field definitions (non-system compatibility)
  if (path === '/api/custom-field-definitions' && method === 'GET') {
    const defs: CustomFieldDefinition[] = store.customFields
      .filter((cf) => !cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX))
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((cf) => ({
        id: cf.id,
        field_key: cf.fieldKey,
        field_name: cf.fieldName,
        field_type: cf.fieldType,
        options: cf.options,
        sort_order: cf.sortOrder,
      }));
    return jsonResponse({ definitions: defs });
  }

  if (path === '/api/custom-field-definitions' && method === 'POST') {
    const body = parseBody(init);
    const fieldName = String(body.field_name ?? '').trim();
    if (!fieldName) return jsonResponse({ error: 'Veuillez saisir le nom du champ.' }, 400);
    const fieldKey = normalizeFieldKey(fieldName);
    if (store.customFields.some((f) => f.fieldKey === fieldKey)) {
      return jsonResponse({ error: `Le champ « ${fieldName} » existe déjà.` }, 409);
    }
    const def: SyncCustomFieldPayload & { id: number } = {
      id: allocId(store),
      fieldKey,
      fieldName,
      fieldType: (body.field_type as CustomFieldType) || 'text',
      options: Array.isArray(body.options) ? body.options.map(String) : [],
      sortOrder: store.customFields.length,
      isDeleted: false,
      localUpdatedAt: now.iso,
    };
    store.customFields.push(def);
    store.deletions.customFields = store.deletions.customFields.filter((d) => d.syncUid !== fieldKey);
    notifyMutated();
    const nonSys = store.customFields.filter((cf) => !cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX));
    return jsonResponse(
      {
        definition: {
          id: def.id,
          field_key: def.fieldKey,
          field_name: def.fieldName,
          field_type: def.fieldType,
          options: def.options,
          sort_order: def.sortOrder,
        },
        definitions: nonSys.map((cf) => ({
          id: cf.id,
          field_key: cf.fieldKey,
          field_name: cf.fieldName,
          field_type: cf.fieldType,
          options: cf.options,
          sort_order: cf.sortOrder,
        })),
      },
      201
    );
  }

  if (path === '/api/custom-field-definitions/reorder' && method === 'PUT') {
    const body = parseBody(init);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    ids.forEach((id, idx) => {
      const cf = store.customFields.find((f) => f.id === id);
      if (cf) {
        cf.sortOrder = idx;
        cf.localUpdatedAt = now.iso;
      }
    });
    notifyMutated();
    return jsonResponse({
      definitions: store.customFields
        .filter((cf) => !cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX))
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((cf) => ({
          id: cf.id,
          field_key: cf.fieldKey,
          field_name: cf.fieldName,
          field_type: cf.fieldType,
          options: cf.options,
          sort_order: cf.sortOrder,
        })),
    });
  }

  const cfMatch = path.match(/^\/api\/custom-field-definitions\/(\d+)$/);
  if (cfMatch) {
    const id = Number(cfMatch[1]);
    const cf = store.customFields.find((f) => f.id === id);
    if (!cf) return jsonResponse({ error: 'Champ introuvable.' }, 404);
    if (method === 'PUT') {
      const body = parseBody(init);
      cf.fieldName = String(body.field_name ?? cf.fieldName).trim() || cf.fieldName;
      cf.fieldType = (body.field_type as CustomFieldType) || cf.fieldType;
      cf.options = Array.isArray(body.options) ? body.options.map(String) : cf.options;
      cf.localUpdatedAt = now.iso;
      notifyMutated();
      return jsonResponse({
        definition: {
          id: cf.id,
          field_key: cf.fieldKey,
          field_name: cf.fieldName,
          field_type: cf.fieldType,
          options: cf.options,
          sort_order: cf.sortOrder,
        },
        definitions: store.customFields.filter((x) => !x.fieldKey.startsWith(SYSTEM_FIELD_PREFIX)),
      });
    }
    if (method === 'DELETE') {
      if (cf.fieldKey === '__sys_matricule') {
        return jsonResponse({ error: 'Ce champ obligatoire ne peut pas être supprimé.' }, 400);
      }
      store.customFields = store.customFields.filter((f) => f.id !== id);
      store.deletions.customFields.push({ syncUid: cf.fieldKey, deletedAt: now.iso });
      notifyMutated();
      return jsonResponse({
        deleted: true,
        definitions: store.customFields.filter((x) => !x.fieldKey.startsWith(SYSTEM_FIELD_PREFIX)),
      });
    }
  }

  if (path === '/api/vehicle-custom-field-catalog' && method === 'GET') {
    return jsonResponse({
      fields: store.customFields
        .filter((cf) => !cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX))
        .map((cf) => ({
          id: cf.id,
          field_key: cf.fieldKey,
          field_name: cf.fieldName,
          field_type: cf.fieldType,
          options: cf.options,
        })),
    });
  }

  // Vehicles
  if (path === '/api/vehicles' && method === 'GET') {
    return jsonResponse({
      now,
      vehicles: store.vehicles.map((v) =>
        enrichVehicleClient(v, now.dateStr, store.settings, store.customFields)
      ),
    });
  }

  if (path === '/api/vehicles' && method === 'POST') {
    const body = parseBody(init);
    const matricule = String(body.matricule ?? '').trim().toUpperCase();
    if (!matricule) return jsonResponse({ error: 'Matricule obligatoire.' }, 400);
    if (store.vehicles.some((v) => v.matricule === matricule)) {
      return jsonResponse({ error: `Un véhicule avec le matricule ${matricule} existe déjà.` }, 409);
    }
    const cfValues: Record<string, string> = {};
    const cfMeta: SyncVehiclePayload['customFieldMeta'] = {};
    if (Array.isArray(body.custom_fields)) {
      body.custom_fields.forEach((raw: Record<string, unknown>, idx: number) => {
        const name = String(raw.field_name ?? '').trim();
        const explicitKey = String(raw.field_key ?? '').trim();
        if (!name && !explicitKey) return;
        const key = explicitKey || normalizeFieldKey(name);
        cfValues[key] = String(raw.field_value ?? '');
        cfMeta[key] = {
          fieldName: name || key,
          fieldType: (raw.field_type as CustomFieldType) || 'text',
          options: Array.isArray(raw.options) ? raw.options.map(String) : [],
          sortOrder: idx,
        };
      });
    }
    const veh: SyncVehiclePayload & { id: number } = {
      id: allocId(store),
      syncUid: crypto.randomUUID(),
      matricule,
      marqueModele: String(body.marque_modele ?? '').trim(),
      proprietaire:
        normalizeOwner(String(body.proprietaire ?? '')) ||
        String(body.proprietaire ?? '').trim().toUpperCase(),
      affectation: String(body.affectation ?? '').trim(),
      conducteur: String(body.conducteur ?? '').trim(),
      telephone: String(body.telephone ?? '').trim(),
      derniereVisite: String(body.derniere_visite ?? '').trim(),
      prochaineVisite: String(body.prochaine_visite ?? '').trim(),
      updatedDatesAt: '',
      lastRelanceDate: '',
      notes: String(body.notes ?? '').trim(),
      customFieldValues: cfValues,
      customFieldMeta: cfMeta,
      isDeleted: false,
      localCreatedAt: now.iso,
      localUpdatedAt: now.iso,
    };
    store.vehicles.push(veh);
    addHistoryLogClient(
      store,
      veh.id,
      veh.matricule,
      'CREATION',
      `Véhicule ${veh.matricule} ajouté`,
      undefined,
      now.iso
    );
    evaluateRemindersClient(store, now);
    notifyMutated();
    return jsonResponse(
      { vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields) },
      201
    );
  }

  const vehMatch = path.match(/^\/api\/vehicles\/(\d+)$/);
  if (vehMatch) {
    const id = Number(vehMatch[1]);
    const veh = store.vehicles.find((v) => v.id === id);
    if (!veh) return jsonResponse({ error: 'Véhicule introuvable.' }, 404);
    if (method === 'GET') {
      const vehNotifications = store.notifications
        .filter((n) => n.vehicle_id === id)
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(0, 100)
        .map((n) => enrichNotificationClient(n, store.settings));
      const vehHistory = store.historyLogs
        .filter((h) => h.vehicle_id === id)
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(0, 100);
      return jsonResponse({
        vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields),
        notifications: vehNotifications,
        history: vehHistory,
      });
    }
    if (method === 'PUT') {
      const body = parseBody(init);
      veh.matricule = String(body.matricule ?? veh.matricule).trim().toUpperCase();
      veh.marqueModele = String(body.marque_modele ?? veh.marqueModele).trim();
      const rawProp = String(body.proprietaire ?? veh.proprietaire).trim();
      veh.proprietaire = normalizeOwner(rawProp) || rawProp.toUpperCase();
      veh.affectation = String(body.affectation ?? veh.affectation).trim();
      veh.conducteur = String(body.conducteur ?? veh.conducteur).trim();
      veh.telephone = String(body.telephone ?? veh.telephone).trim();
      const nextLast = String(body.derniere_visite ?? veh.derniereVisite).trim();
      const nextDue = String(body.prochaine_visite ?? veh.prochaineVisite).trim();
      const datesChanged = nextLast !== veh.derniereVisite || nextDue !== veh.prochaineVisite;
      if (datesChanged) {
        veh.updatedDatesAt = now.iso;
        veh.lastRelanceDate = '';
        for (const n of store.notifications) {
          if (n.vehicle_id === id && (n.status === 'PENDING' || n.status === 'WHATSAPP_SENT')) {
            n.status = 'SUPERSEDED';
            n.resolved_action = 'CYCLE_REINITIALISE';
            n.resolved_at = now.iso;
          }
        }
      }
      veh.derniereVisite = nextLast;
      veh.prochaineVisite = nextDue;
      veh.notes = String(body.notes ?? veh.notes).trim();
      if (Array.isArray(body.custom_fields)) {
        const cfValues: Record<string, string> = {};
        const cfMeta: SyncVehiclePayload['customFieldMeta'] = {};
        body.custom_fields.forEach((raw: Record<string, unknown>, idx: number) => {
          const name = String(raw.field_name ?? '').trim();
          const explicitKey = String(raw.field_key ?? '').trim();
          if (!name && !explicitKey) return;
          const key = explicitKey || normalizeFieldKey(name);
          cfValues[key] = String(raw.field_value ?? '');
          cfMeta[key] = {
            fieldName: name || key,
            fieldType: (raw.field_type as CustomFieldType) || 'text',
            options: Array.isArray(raw.options) ? raw.options.map(String) : [],
            sortOrder: idx,
          };
        });
        veh.customFieldValues = cfValues;
        veh.customFieldMeta = cfMeta;
      }
      veh.localUpdatedAt = now.iso;
      addHistoryLogClient(
        store,
        id,
        veh.matricule,
        datesChanged ? 'MISE_A_JOUR_DATES' : 'MODIFICATION',
        datesChanged
          ? `Modification de la fiche et nouvelles dates enregistrées (Prochaine visite : ${nextDue})`
          : `Modification des informations du véhicule ${veh.matricule}`,
        undefined,
        now.iso
      );
      evaluateRemindersClient(store, now);
      notifyMutated();
      return jsonResponse({
        vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields),
      });
    }
    if (method === 'DELETE') {
      store.vehicles = store.vehicles.filter((v) => v.id !== id);
      store.notifications = store.notifications.filter((n) => n.vehicle_id !== id);
      store.deletions.vehicles.push({ syncUid: veh.syncUid, deletedAt: now.iso });
      addHistoryLogClient(
        store,
        null,
        veh.matricule,
        'SUPPRESSION',
        `Véhicule ${veh.matricule} (${veh.marqueModele}) supprimé`,
        undefined,
        now.iso
      );
      notifyMutated();
      return jsonResponse({ deleted: true });
    }
  }

  const vehInspMatch = path.match(/^\/api\/vehicles\/(\d+)\/update-inspection$/);
  if (vehInspMatch && method === 'POST') {
    const id = Number(vehInspMatch[1]);
    const veh = store.vehicles.find((v) => v.id === id);
    if (!veh) return jsonResponse({ error: 'Véhicule introuvable.' }, 404);
    const body = parseBody(init);
    const oldDue = veh.prochaineVisite;
    const nextLast = String(body.derniere_visite ?? veh.derniereVisite);
    const nextDue = String(body.prochaine_visite ?? veh.prochaineVisite);
    const notificationId = body.notification_id ? Number(body.notification_id) : null;
    veh.derniereVisite = nextLast;
    veh.prochaineVisite = nextDue;
    veh.updatedDatesAt = now.iso;
    veh.lastRelanceDate = '';
    veh.localUpdatedAt = now.iso;

    for (const n of store.notifications) {
      if (n.vehicle_id === id && (n.status === 'PENDING' || n.status === 'WHATSAPP_SENT')) {
        n.status = 'RESOLVED';
        n.user_choice = 'OUI';
        n.dates_updated = 1;
        n.resolved_action = n.id === notificationId ? 'OUI_MIS_A_JOUR' : 'CYCLE_REINITIALISE';
        n.resolved_at = now.iso;
      }
    }

    addHistoryLogClient(
      store,
      id,
      veh.matricule,
      'MISE_A_JOUR_DATES',
      `Nouvelles dates enregistrées : Dernière visite ${nextLast}, Prochaine visite ${nextDue}. Cycle des rappels réinitialisé.`,
      {
        old_prochaine_visite: oldDue,
        new_derniere_visite: nextLast,
        new_prochaine_visite: nextDue,
        notificationId,
      },
      now.iso
    );
    evaluateRemindersClient(store, now);
    notifyMutated();
    return jsonResponse({
      vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields),
    });
  }

  const vehRelanceMatch = path.match(/^\/api\/vehicles\/(\d+)\/relance$/);
  if (vehRelanceMatch && method === 'POST') {
    const id = Number(vehRelanceMatch[1]);
    const veh = store.vehicles.find((v) => v.id === id);
    if (!veh) return jsonResponse({ error: 'Véhicule introuvable.' }, 404);
    const body = parseBody(init);
    const notificationId = body.notification_id ? Number(body.notification_id) : null;
    const msg = buildReminderWhatsAppMessageClient('J_PLUS_1', veh.matricule, veh.prochaineVisite);
    if (body.confirm_whatsapp === true) {
      veh.lastRelanceDate = now.dateStr;
      veh.localUpdatedAt = now.iso;
      if (notificationId) {
        const target = store.notifications.find((n) => n.id === notificationId && n.vehicle_id === id);
        if (target) {
          target.status = 'WHATSAPP_SENT';
          target.user_choice = 'NON';
          target.whatsapp_confirmed = 1;
          target.whatsapp_confirmed_at = now.iso;
          target.dates_updated = 0;
          target.resolved_action = 'NON_RELANCE';
          target.resolved_at = now.iso;
        }
      }
      addHistoryLogClient(
        store,
        id,
        veh.matricule,
        'RELANCE_NON',
        `Relance WhatsApp envoyée pour ${veh.matricule}`,
        { relanceDate: now.dateStr, notificationId, choice: 'NON', whatsappConfirmed: true },
        now.iso
      );
      notifyMutated();
    } else if (notificationId) {
      const target = store.notifications.find(
        (n) => n.id === notificationId && n.vehicle_id === id && n.status === 'PENDING'
      );
      if (target) {
        target.user_choice = 'NON';
        saveStore(store);
      }
    }
    return jsonResponse({
      relanceDate: now.dateStr,
      whatsappMessage: msg,
      whatsappUrl: buildWhatsAppUrl(veh.telephone, msg, store.settings.defaultCountryCode),
      confirmed: body.confirm_whatsapp === true,
    });
  }

  // Repairs
  if (path === '/api/repairs' && method === 'GET') {
    const repEval = evaluateRepairRemindersClient(store, now);
    if (repEval.changed) {
      saveStore(store);
    }
    const requests = store.repairRequests.map((r) =>
      enrichRepairClient(r, store.settings, store.vehicles)
    );
    const pendingNotifications = store.repairNotifications
      .filter((rn) => rn.status === 'PENDING')
      .slice()
      .sort((a, b) => a.trigger_date.localeCompare(b.trigger_date) || a.id - b.id);
    return jsonResponse({
      now,
      settings: toAppSettings(store.settings),
      stats: buildRepairStats(requests),
      requests,
      pendingNotifications,
    });
  }

  if (path === '/api/repairs' && method === 'POST') {
    const body = parseBody(init);
    const matricule = String(body.matricule ?? '').trim().toUpperCase();
    const matchedVeh = store.vehicles.find((v) => v.matricule === matricule);
    const yearStr = now.dateStr.slice(0, 4);
    const nextNum = store.repairRequests.length + 1;
    const requestNumber = `DEM-${yearStr}-${String(nextNum).padStart(4, '0')}`;
    const rr: SyncRepairRequestPayload & { id: number } = {
      id: allocId(store),
      syncUid: crypto.randomUUID(),
      requestNumber,
      vehicleSyncUid: matchedVeh?.syncUid || '',
      matricule,
      marqueModele: String(body.marque_modele ?? matchedVeh?.marqueModele ?? ''),
      proprietaire: normalizeOwner(String(body.proprietaire || matchedVeh?.proprietaire || '')),
      affectation: String(body.affectation ?? matchedVeh?.affectation ?? ''),
      conducteur: String(body.conducteur ?? matchedVeh?.conducteur ?? ''),
      telephone: String(body.telephone ?? matchedVeh?.telephone ?? ''),
      natureIntervention: String(body.nature_intervention ?? ''),
      tireReference: String(body.tire_reference ?? ''),
      kilometrage: Math.max(0, Number(body.kilometrage ?? 0) || 0),
      prestataire: '',
      notes: String(body.notes ?? ''),
      status: 'DEMANDE_ENREGISTREE',
      outlookOpenedAt: '',
      outlookSentConfirmed: 0,
      outlookSentAt: '',
      reminderCount: 0,
      lastReminderSentAt: '',
      bcReceived: 0,
      bcReceivedAt: '',
      avisEstablishedAt: '',
      avisSentAt: '',
      otReceived: 0,
      otReceivedAt: '',
      whatsappPreparedAt: '',
      whatsappSentConfirmed: 0,
      whatsappSentAt: '',
      closedAt: '',
      interventions: [],
      quotes: [],
      isDeleted: false,
      localCreatedAt: now.iso,
      localUpdatedAt: now.iso,
    };
    store.repairRequests.unshift(rr);
    notifyMutated();
    return jsonResponse(
      { request: enrichRepairClient(rr, store.settings, store.vehicles) },
      201
    );
  }

  const repMatch = path.match(/^\/api\/repairs\/(\d+)$/);
  if (repMatch) {
    const id = Number(repMatch[1]);
    const rr = store.repairRequests.find((r) => r.id === id);
    if (!rr) return jsonResponse({ error: 'Demande introuvable.' }, 404);
    if (method === 'GET') {
      const notifications = store.repairNotifications
        .filter((rn) => rn.repair_request_id === id)
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
      const history = store.repairHistoryLogs
        .filter((h) => h.repair_request_id === id)
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
      return jsonResponse({
        request: enrichRepairClient(rr, store.settings, store.vehicles),
        history,
        notifications,
      });
    }
    if (method === 'PUT') {
      const body = parseBody(init);
      rr.matricule = String(body.matricule ?? rr.matricule).trim().toUpperCase();
      rr.marqueModele = String(body.marque_modele ?? rr.marqueModele);
      rr.proprietaire = normalizeOwner(String(body.proprietaire ?? rr.proprietaire)) || rr.proprietaire;
      rr.affectation = String(body.affectation ?? rr.affectation);
      rr.conducteur = String(body.conducteur ?? rr.conducteur);
      rr.telephone = String(body.telephone ?? rr.telephone);
      rr.natureIntervention = String(body.nature_intervention ?? rr.natureIntervention);
      rr.tireReference = String(body.tire_reference ?? rr.tireReference);
      rr.kilometrage = Math.max(0, Number(body.kilometrage ?? rr.kilometrage) || 0);
      rr.prestataire = String(body.prestataire ?? rr.prestataire);
      rr.notes = String(body.notes ?? rr.notes);
      rr.localUpdatedAt = now.iso;
      notifyMutated();
      return jsonResponse({ request: enrichRepairClient(rr, store.settings, store.vehicles) });
    }
    if (method === 'DELETE') {
      store.repairRequests = store.repairRequests.filter((r) => r.id !== id);
      store.repairNotifications = store.repairNotifications.filter(
        (rn) => rn.repair_request_id !== id
      );
      store.deletions.repairRequests.push({ syncUid: rr.syncUid, deletedAt: now.iso });
      notifyMutated();
      return jsonResponse({ deleted: true });
    }
  }

  const repActionMatch = path.match(/^\/api\/repairs\/(\d+)\/([a-z-]+)$/);
  if (repActionMatch) {
    const id = Number(repActionMatch[1]);
    const action = repActionMatch[2];
    const rr = store.repairRequests.find((r) => r.id === id);
    if (!rr) return jsonResponse({ error: 'Demande introuvable.' }, 404);
    const body = parseBody(init);

    if (action === 'prestataire') {
      rr.prestataire = String(body.prestataire ?? '').trim();
      if (rr.status !== 'CLOTUREE') rr.status = 'PRESTATAIRE_RENSEIGNE';
    } else if (action === 'outlook-open') {
      rr.outlookOpenedAt = now.iso;
    } else if (action === 'outlook-confirm') {
      rr.outlookSentConfirmed = 1;
      rr.outlookSentAt = now.iso;
      rr.status = normalizeOwner(rr.proprietaire) === 'SRM-FM (M-rouge)' ? 'AVIS_TRANSMIS' : 'EN_ATTENTE_BC';
      if (normalizeOwner(rr.proprietaire) === 'SRM-FM (M-rouge)') rr.avisSentAt = now.iso;
    } else if (action === 'mark-bc-received') {
      rr.bcReceived = 1;
      rr.bcReceivedAt = now.iso;
      rr.status = 'CONDUCTEUR_A_INFORMER';
      for (const rn of store.repairNotifications) {
        if (
          rn.repair_request_id === id &&
          rn.reminder_phase === 'ATTENTE_BC' &&
          rn.status === 'PENDING'
        ) {
          rn.status = 'RESOLVED';
          rn.resolved_at = rn.resolved_at || now.iso;
        }
      }
      evaluateRepairRemindersClient(store, now);
    } else if (action === 'interventions') {
      const items = Array.isArray(body.interventions) ? body.interventions : [];
      rr.interventions = items.map((it: Record<string, unknown>, idx: number) => ({
        prestation: String(it.prestation ?? ''),
        quantite: String(it.quantite || '1'),
        sortOrder: idx,
      }));
      rr.status = 'DESCRIPTION_ENREGISTREE';
    } else if (action === 'quotes') {
      const quotes = Array.isArray(body.quotes) ? body.quotes : [];
      rr.quotes = quotes.map((q: Record<string, unknown>, idx: number) => ({
        quoteNumber: Number(q.quote_number ?? idx + 1),
        prestataire: String(q.prestataire ?? ''),
        adresse: String(q.adresse ?? ''),
        numeroSntl: String(q.numero_sntl ?? ''),
        amounts: Array.isArray(q.items)
          ? q.items.map((it: Record<string, unknown>) =>
              it.montant !== null && it.montant !== undefined && it.montant !== ''
                ? Number(it.montant)
                : null
            )
          : [],
      }));
      rr.avisEstablishedAt = now.iso;
      rr.status = 'AVIS_ETABLI';
    } else if (action === 'ot-status') {
      rr.otReceived = 1;
      rr.otReceivedAt = now.iso;
      rr.status = 'OT_RECU';
    } else if (action === 'whatsapp-prepare') {
      rr.whatsappPreparedAt = now.iso;
    } else if (action === 'whatsapp-confirm') {
      rr.whatsappSentConfirmed = 1;
      rr.whatsappSentAt = now.iso;
      rr.status = 'CONDUCTEUR_INFORME';
      for (const rn of store.repairNotifications) {
        if (rn.repair_request_id === id && rn.status === 'PENDING') {
          rn.status = 'RESOLVED';
          rn.resolved_at = rn.resolved_at || now.iso;
        }
      }
    } else if (action === 'close') {
      rr.closedAt = now.iso;
      rr.status = 'CLOTUREE';
      for (const rn of store.repairNotifications) {
        if (rn.repair_request_id === id && rn.status === 'PENDING') {
          rn.status = 'RESOLVED';
          rn.resolved_at = rn.resolved_at || now.iso;
        }
      }
    }

    rr.localUpdatedAt = now.iso;
    notifyMutated();
    return jsonResponse({ request: enrichRepairClient(rr, store.settings, store.vehicles) });
  }

  // Settings
  if (path === '/api/settings' && method === 'GET') {
    return jsonResponse({ settings: toAppSettings(store.settings) });
  }
  if (path === '/api/settings' && method === 'PUT') {
    const body = parseBody(init);
    const parseRec = (raw: unknown): RepairRecipientConfig => {
      try {
        if (typeof raw === 'string') return JSON.parse(raw) as RepairRecipientConfig;
      } catch {
        // ignore
      }
      return { to: [], cc: [], bcc: [] };
    };
    store.settings = {
      timezone: String(body.timezone ?? store.settings.timezone),
      defaultCountryCode: String(body.default_country_code ?? store.settings.defaultCountryCode),
      soundEnabled: String(body.sound_enabled ?? store.settings.soundEnabled),
      autoBackupEnabled: String(body.auto_backup_enabled ?? store.settings.autoBackupEnabled),
      companyName: String(body.company_name ?? store.settings.companyName),
      updatedBadgeDays: String(body.updated_badge_days ?? store.settings.updatedBadgeDays),
      repairReminderTime: String(body.repair_reminder_time ?? store.settings.repairReminderTime),
      repairStorageSubfolder: String(
        body.repair_storage_subfolder ?? store.settings.repairStorageSubfolder
      ),
      appPublicUrl: String(body.app_public_url ?? store.settings.appPublicUrl),
      chaabiRecipients: body.chaabi_recipients_json
        ? parseRec(body.chaabi_recipients_json)
        : store.settings.chaabiRecipients,
      wafaRecipients: body.wafa_recipients_json
        ? parseRec(body.wafa_recipients_json)
        : store.settings.wafaRecipients,
      mrougeRecipients: body.mrouge_recipients_json
        ? parseRec(body.mrouge_recipients_json)
        : store.settings.mrougeRecipients,
      localUpdatedAt: now.iso,
    };
    notifyMutated();
    return jsonResponse({ settings: toAppSettings(store.settings) });
  }

  if (path === '/api/notifications' && method === 'GET') {
    const evalRes = evaluateRemindersClient(store, now);
    if (evalRes.changed) {
      saveStore(store);
    }
    const notifications = store.notifications
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
      .slice(0, 300)
      .map((n) => enrichNotificationClient(n, store.settings));
    const history = store.historyLogs
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
      .slice(0, 300);
    return jsonResponse({ notifications, history });
  }

  const notifActionMatch = path.match(/^\/api\/notifications\/(\d+)\/action$/);
  if (notifActionMatch && method === 'POST') {
    const id = Number(notifActionMatch[1]);
    const notif = store.notifications.find((n) => n.id === id);
    if (!notif) return jsonResponse({ error: 'Notification introuvable.' }, 404);
    const action = String(parseBody(init).action ?? '');
    if (action === 'sound_played') {
      notif.sound_played = 1;
    } else if (action === 'whatsapp_sent') {
      if (notif.status === 'PENDING') notif.status = 'WHATSAPP_SENT';
      notif.whatsapp_confirmed = 1;
      notif.whatsapp_confirmed_at = notif.whatsapp_confirmed_at || now.iso;
      notif.resolved_action = notif.resolved_action || 'WHATSAPP_OUVERT';
      notif.resolved_at = notif.resolved_at || now.iso;
      addHistoryLogClient(
        store,
        notif.vehicle_id,
        notif.matricule,
        'WHATSAPP_ENVOYE',
        `Message WhatsApp ouvert pour ${notif.matricule}`,
        { notificationId: id, triggerType: notif.trigger_type, whatsappConfirmed: true },
        now.iso
      );
    } else if (action === 'dismiss') {
      notif.status = 'RESOLVED';
      notif.resolved_action = 'TRAITE';
      notif.resolved_at = now.iso;
    } else {
      return jsonResponse({ error: 'Action non reconnue.' }, 400);
    }
    saveStore(store);
    return jsonResponse({ notification: enrichNotificationClient(notif, store.settings) });
  }

  const repNotifActionMatch = path.match(/^\/api\/repairs\/notifications\/(\d+)\/action$/);
  if (repNotifActionMatch && method === 'POST') {
    const id = Number(repNotifActionMatch[1]);
    const notif = store.repairNotifications.find((rn) => rn.id === id);
    if (!notif) return jsonResponse({ error: 'Notification introuvable.' }, 404);
    const action = String(parseBody(init).action ?? '');
    if (action === 'sound_played') {
      notif.sound_played = 1;
    } else if (action === 'dismiss') {
      notif.status = 'RESOLVED';
      notif.resolved_at = now.iso;
    } else {
      return jsonResponse({ error: 'Action non reconnue.' }, 400);
    }
    saveStore(store);
    return jsonResponse({ notification: notif });
  }

  if (path === '/api/backups' && method === 'GET') {
    return jsonResponse({ backups: [] });
  }
  if (path === '/api/repairs-storage-info' && method === 'GET') {
    return jsonResponse({
      subfolder: store.settings.repairStorageSubfolder || 'bons-commande',
      fullPath: 'Cloud Firestore',
      avisPath: 'Cloud Firestore',
    });
  }
  if (path === '/api/scheduler/run' && method === 'POST') {
    const body = parseBody(init);
    let override: CasablancaTime | undefined;
    if (body.simulateDate && isValidYMD(String(body.simulateDate))) {
      const timeStr =
        typeof body.simulateTime === 'string' && /^\d{2}:\d{2}$/.test(body.simulateTime)
          ? body.simulateTime
          : '09:00';
      const [hh, mm] = timeStr.split(':').map(Number);
      override = {
        dateStr: String(body.simulateDate),
        timeStr,
        hour: hh,
        minute: mm,
        iso: `${body.simulateDate}T${timeStr}:00`,
      };
    }
    const result = evaluateRemindersClient(store, override);
    if (result.changed) {
      saveStore(store);
    }
    return jsonResponse({
      ok: true,
      evaluatedAt: result.evaluatedAt,
      createdCount: result.created.length,
      created: result.created.map((n) => enrichNotificationClient(n, store.settings)),
    });
  }
  if (path === '/api/repairs/scheduler/run' && method === 'POST') {
    const body = parseBody(init);
    let override: CasablancaTime | undefined;
    if (body.simulateDate && isValidYMD(String(body.simulateDate))) {
      const timeStr =
        typeof body.simulateTime === 'string' && /^\d{2}:\d{2}$/.test(body.simulateTime)
          ? body.simulateTime
          : '10:30';
      const [hh, mm] = timeStr.split(':').map(Number);
      override = {
        dateStr: String(body.simulateDate),
        timeStr,
        hour: hh,
        minute: mm,
        iso: `${body.simulateDate}T${timeStr}:00`,
      };
    }
    const result = evaluateRepairRemindersClient(store, override);
    if (result.changed) {
      saveStore(store);
    }
    return jsonResponse({
      ok: true,
      evaluatedAt: result.evaluatedAt,
      reminderTime: result.reminderTime,
      createdCount: result.created.length,
      created: result.created,
    });
  }

  // Excel import (preview or commit) in standalone mode
  if (path === '/api/import-excel' && method === 'POST') {
    const body = init?.body;
    const file = body instanceof FormData ? body.get('file') : null;
    if (!(file instanceof Blob)) {
      return jsonResponse({ error: 'Aucun fichier Excel fourni.' }, 400);
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return jsonResponse({ error: 'Impossible de lire le fichier Excel.' }, 400);
    }

    const mode = url.searchParams.get('mode') === 'preview' ? 'preview' : 'commit';
    const formFields = buildFormFields(store);
    const parsed = parseVehiclesExcelBytes(bytes, formFields);

    if (mode === 'preview') {
      return jsonResponse(parsed);
    }

    if (parsed.validRows.length === 0) {
      return jsonResponse(
        {
          error: 'Aucune ligne valide trouvée dans le fichier Excel.',
          errors: parsed.errors,
        },
        400
      );
    }

    const defByKey = new Map(
      store.customFields
        .filter((cf) => !cf.fieldKey.startsWith(SYSTEM_FIELD_PREFIX))
        .map((cf) => [cf.fieldKey, cf])
    );

    let inserted = 0;
    let updated = 0;

    for (const row of parsed.validRows) {
      const existing = store.vehicles.find((v) => v.matricule === row.matricule);
      if (existing) {
        const oldDue = existing.prochaineVisite;
        if (row.marque_modele) existing.marqueModele = row.marque_modele;
        if (row.proprietaire) existing.proprietaire = row.proprietaire;
        if (row.affectation) existing.affectation = row.affectation;
        if (row.conducteur) existing.conducteur = row.conducteur;
        if (row.telephone) existing.telephone = row.telephone;
        if (row.derniere_visite) existing.derniereVisite = row.derniere_visite;
        if (row.prochaine_visite) existing.prochaineVisite = row.prochaine_visite;
        if (row.notes) existing.notes = row.notes;

        if (row.prochaine_visite && oldDue !== row.prochaine_visite) {
          existing.updatedDatesAt = now.iso;
          existing.lastRelanceDate = '';
          for (const n of store.notifications) {
            if (
              n.vehicle_id === existing.id &&
              (n.status === 'PENDING' || n.status === 'WHATSAPP_SENT')
            ) {
              n.status = 'SUPERSEDED';
              n.resolved_action = 'CYCLE_REINITIALISE';
              n.resolved_at = now.iso;
            }
          }
        }

        const nextValues = { ...(existing.customFieldValues ?? {}) };
        const nextMeta = { ...(existing.customFieldMeta ?? {}) };
        for (const [key, val] of Object.entries(row.customFields)) {
          if (val !== '') {
            nextValues[key] = val;
          }
          const def = defByKey.get(key);
          if (def) {
            nextMeta[key] = {
              fieldName: def.fieldName,
              fieldType: def.fieldType,
              options: [...def.options],
              sortOrder: def.sortOrder,
            };
          }
        }
        existing.customFieldValues = nextValues;
        existing.customFieldMeta = nextMeta;
        existing.localUpdatedAt = now.iso;
        updated++;
      } else {
        const cfValues: Record<string, string> = {};
        const cfMeta: SyncVehiclePayload['customFieldMeta'] = {};
        for (const [key, val] of Object.entries(row.customFields)) {
          cfValues[key] = val;
          const def = defByKey.get(key);
          if (def) {
            cfMeta[key] = {
              fieldName: def.fieldName,
              fieldType: def.fieldType,
              options: [...def.options],
              sortOrder: def.sortOrder,
            };
          }
        }
        const newVehId = allocId(store);
        store.vehicles.push({
          id: newVehId,
          syncUid: crypto.randomUUID(),
          matricule: row.matricule,
          marqueModele: row.marque_modele,
          proprietaire: row.proprietaire,
          affectation: row.affectation,
          conducteur: row.conducteur,
          telephone: row.telephone,
          derniereVisite: row.derniere_visite,
          prochaineVisite: row.prochaine_visite,
          updatedDatesAt: '',
          lastRelanceDate: '',
          notes: row.notes,
          customFieldValues: cfValues,
          customFieldMeta: cfMeta,
          isDeleted: false,
          localCreatedAt: now.iso,
          localUpdatedAt: now.iso,
        });
        addHistoryLogClient(
          store,
          newVehId,
          row.matricule,
          'IMPORT_EXCEL',
          `Importation Excel : véhicule ${row.matricule} intégré${row.conducteur ? ` (${row.conducteur})` : ''}`,
          {
            proprietaire: row.proprietaire,
            affectation: row.affectation,
            derniere_visite: row.derniere_visite,
            prochaine_visite: row.prochaine_visite,
            customFieldsCount: Object.keys(row.customFields).length,
          },
          now.iso
        );
        inserted++;
      }
    }

    addHistoryLogClient(
      store,
      null,
      'IMPORT EXCEL',
      'IMPORT_EXCEL',
      `Importation Excel terminée : ${inserted} ajouté(s), ${updated} mis à jour, ${parsed.errors.length} erreur(s)`,
      { inserted, updated, errorCount: parsed.errors.length },
      now.iso
    );
    evaluateRemindersClient(store, now);
    notifyMutated();
    return jsonResponse({
      inserted,
      updated,
      errors: parsed.errors,
      totalValid: parsed.validRows.length,
    });
  }

  // Excel export in standalone mode
  if (path === '/api/export-excel' && method === 'GET') {
    const formFields = buildFormFields(store);
    const enriched = store.vehicles
      .slice()
      .sort((a, b) => (a.prochaineVisite || '9999').localeCompare(b.prochaineVisite || '9999'))
      .map((v) => enrichVehicleClient(v, now.dateStr, store.settings, store.customFields));
    const bytes = buildVehiclesExcelBytes(enriched, formFields);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Response(copy.buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="visites_techniques_${now.dateStr}.xlsx"`,
      },
    });
  }

  // Excel template export in standalone mode
  if (path === '/api/export-template' && method === 'GET') {
    const formFields = buildFormFields(store);
    const bytes = buildTemplateExcelBytes(formFields);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Response(copy.buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="modele_import_vehicules.xlsx"',
      },
    });
  }

  return jsonResponse({ ok: true });
}

export function installStandaloneApiInterceptor(): void {
  if (fetchInterceptorInstalled || typeof window === 'undefined') return;
  fetchInterceptorInstalled = true;

  const originalFetch = window.fetch.bind(window);

  const wrappedFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const isApiCall =
      rawUrl.startsWith('/api/') || rawUrl.startsWith(`${window.location.origin}/api/`);

    if (!isApiCall) {
      return originalFetch(input, init);
    }

    const urlObj = new URL(rawUrl, window.location.origin);
    if (
      urlObj.pathname === '/api/sync/snapshot' ||
      urlObj.pathname === '/api/sync/apply'
    ) {
      return originalFetch(input, init);
    }

    if (isStandaloneMode) {
      return handleStandaloneRequest(rawUrl, init);
    }

    const res = await originalFetch(input, init);
    const contentType = res.headers.get('content-type') || '';
    if ((res.status === 404 || res.status === 405) && !contentType.includes('application/json')) {
      isStandaloneMode = true;
      return handleStandaloneRequest(rawUrl, init);
    }
    return res;
  };

  try {
    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!ownDesc || ownDesc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        configurable: true,
        writable: true,
      });
    } else if (ownDesc.writable) {
      window.fetch = wrappedFetch;
    }
  } catch {
    // Keep native fetch if window.fetch is locked by the host environment
  }
}
