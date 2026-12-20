import type {
  AppSettings,
  CasablancaTime,
  CustomFieldDefinition,
  CustomFieldType,
  RepairInterventionItem,
  RepairNotification,
  RepairQuote,
  RepairRecipientConfig,
  RepairRequest,
  RepairStats,
  RepairStatusCode,
  Vehicle,
  VehicleCustomField,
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
  buildInspectionWhatsAppMessage,
  buildMrougeAvisOutlookBody,
  buildMrougeAvisOutlookSubject,
  buildRepairOutlookBody,
  buildRepairOutlookSubject,
  buildRepairReminderMessage,
  buildRepairReminderOutlookSubject,
  buildRepairWhatsAppMessage,
  isWafaTireOnlyRequest,
} from '../../shared/messages';

const STORAGE_KEY = 'flotte_controle_standalone_v1';

interface StandaloneStore {
  nextId: number;
  vehicles: Array<SyncVehiclePayload & { id: number }>;
  customFields: Array<SyncCustomFieldPayload & { id: number }>;
  repairRequests: Array<SyncRepairRequestPayload & { id: number }>;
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

function normalizePhone(phone: string, code = '212'): string {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length >= 9) digits = `${code}${digits.slice(1)}`;
  return digits;
}

function buildWhatsAppUrl(phone: string, message: string, code = '212'): string {
  if (!String(message || '').trim()) return '';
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

function normalizeOwner(raw: string | undefined): 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE' | '' {
  const val = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!val) return '';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val === 'M-ROUGE' || val === 'M ROUGE' || val === 'MROUGE' || val.includes('ROUGE')) {
    return 'M-ROUGE';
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

function loadStore(): StandaloneStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StandaloneStore;
      if (parsed && Array.isArray(parsed.vehicles)) {
        return {
          nextId: Number(parsed.nextId) || 1,
          vehicles: parsed.vehicles || [],
          customFields: parsed.customFields || [],
          repairRequests: parsed.repairRequests || [],
          settings: { ...defaultSettings(), ...(parsed.settings || {}) },
          deletions: parsed.deletions || { vehicles: [], customFields: [], repairRequests: [] },
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return {
    nextId: 1,
    vehicles: [],
    customFields: [],
    repairRequests: [],
    settings: defaultSettings(),
    deletions: { vehicles: [], customFields: [], repairRequests: [] },
  };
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
  const daysRemaining = diffDaysYMD(todayYMD, v.prochaineVisite);
  const updatedBadgeDays = Number(settings.updatedBadgeDays || '7');
  let statusCode: Vehicle['statusCode'] = 'UP_TO_DATE';
  let statusLabel = 'À jour';
  let color: Vehicle['color'] = 'green';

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

  const suggestedTrigger: Vehicle['suggestedTrigger'] =
    daysRemaining < 0
      ? 'J_PLUS_1'
      : daysRemaining === 0
        ? 'JOUR_J'
        : daysRemaining <= 3
          ? 'J_MINUS_3'
          : 'J_MINUS_7';

  const whatsappMessage = buildInspectionWhatsAppMessage(
    suggestedTrigger,
    v.matricule,
    v.prochaineVisite
  );
  const defByKey = new Map(defs.map((d) => [d.fieldKey, d]));

  const custom_fields: VehicleCustomField[] = Object.entries(v.customFieldValues || {}).map(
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
  EN_ATTENTE_REPONSE: 'En attente de réponse',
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
  if (norm === 'M-ROUGE') return settings.mrougeRecipients || { to: [], cc: [], bcc: [] };
  return { to: [], cc: [], bcc: [] };
}

function buildMailto(cfg: RepairRecipientConfig, subject: string, body: string): string {
  const params: string[] = [];
  if (cfg.cc.length > 0) params.push(`cc=${encodeURIComponent(cfg.cc.join(';'))}`);
  if (cfg.bcc.length > 0) params.push(`bcc=${encodeURIComponent(cfg.bcc.join(';'))}`);
  params.push(`subject=${encodeURIComponent(subject)}`);
  params.push(`body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`);
  return `mailto:${cfg.to.join(';')}?${params.join('&')}`;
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
    owner === 'M-ROUGE'
      ? buildMrougeAvisOutlookSubject(r.matricule)
      : buildRepairOutlookSubject(r.matricule);
  const reminderSubject =
    owner === 'M-ROUGE'
      ? buildMrougeAvisOutlookSubject(r.matricule)
      : buildRepairReminderOutlookSubject(r.matricule);
  const body =
    owner === 'M-ROUGE'
      ? buildMrougeAvisOutlookBody(r.matricule)
      : buildRepairOutlookBody({
          matricule: r.matricule,
          natureIntervention: r.natureIntervention,
          tireReference: isTireChange(r.natureIntervention) ? r.tireReference : '',
          kilometrage: r.kilometrage,
          affectation: r.affectation,
          conducteur: r.conducteur,
          telephone: r.telephone,
          isReminder: false,
        });
  const reminderBody =
    owner === 'M-ROUGE'
      ? buildMrougeAvisOutlookBody(r.matricule)
      : buildRepairOutlookBody({
          matricule: r.matricule,
          natureIntervention: r.natureIntervention,
          tireReference: isTireChange(r.natureIntervention) ? r.tireReference : '',
          kilometrage: r.kilometrage,
          affectation: r.affectation,
          conducteur: r.conducteur,
          telephone: r.telephone,
          isReminder: true,
          awaitingResponse: isWafaTireOnlyRequest(r.proprietaire, r.natureIntervention),
        });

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

  const waMessage = buildRepairWhatsAppMessage({
    proprietaire: r.proprietaire,
    matricule: r.matricule,
    prestataire: r.prestataire,
  });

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
    outlookReminderMailtoUrl: buildMailto(recCfg, reminderSubject, reminderBody),
    outlookReminderWebUrl: buildOutlookWeb(recCfg, reminderSubject, reminderBody),
    reminder_count: r.reminderCount,
    last_reminder_sent_at: r.lastReminderSentAt || null,
    bc_received: r.bcReceived,
    bc_received_at: r.bcReceivedAt || null,
    response_received: (r as SyncRepairRequestPayload & { responseReceived?: number }).responseReceived ?? 0,
    response_received_at: (r as SyncRepairRequestPayload & { responseReceivedAt?: string }).responseReceivedAt || null,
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
    mrougeActive: active.filter((r) => normalizeOwner(r.proprietaire) === 'M-ROUGE').length,
  };
}

function buildStandaloneRepairNotifications(
  store: StandaloneStore,
  now: CasablancaTime
): RepairNotification[] {
  const scheduledTime = store.settings.repairReminderTime || '10:30';
  return store.repairRequests
    .filter((r) => {
      const respRec = (r as SyncRepairRequestPayload & { responseReceived?: number }).responseReceived ?? 0;
      return (
        r.status === 'EN_ATTENTE_REPONSE' &&
        respRec === 0 &&
        isWafaTireOnlyRequest(r.proprietaire, r.natureIntervention)
      );
    })
    .map((r) => ({
      id: r.id,
      repair_request_id: r.id,
      matricule: r.matricule,
      proprietaire: r.proprietaire,
      conducteur: r.conducteur,
      telephone: r.telephone,
      reminder_phase: 'ATTENTE_REPONSE_WAFA' as const,
      trigger_date: now.dateStr,
      scheduled_time: scheduledTime,
      message: buildRepairReminderMessage('ATTENTE_REPONSE_WAFA', r.matricule),
      status: 'PENDING' as const,
      sound_played: 1,
      resolved_at: null,
      created_at: r.localCreatedAt || now.iso,
    }));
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
  for (const cf of cache.customFields.values()) {
    const idx = store.customFields.findIndex((x) => x.fieldKey === cf.fieldKey);
    if (cf.isDeleted) {
      if (idx >= 0 && (!store.customFields[idx].localUpdatedAt || cf.localUpdatedAt >= store.customFields[idx].localUpdatedAt)) {
        store.customFields.splice(idx, 1);
        changedCustomFields = true;
      }
      continue;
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

  // 2. Vehicles
  for (const rv of cache.vehicles.values()) {
    const idx = store.vehicles.findIndex(
      (x) => x.syncUid === rv.syncUid || x.matricule === rv.matricule.toUpperCase()
    );
    if (rv.isDeleted) {
      if (idx >= 0 && (!store.vehicles[idx].localUpdatedAt || rv.localUpdatedAt >= store.vehicles[idx].localUpdatedAt)) {
        store.vehicles.splice(idx, 1);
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
      store.vehicles[idx] = { ...rv, id: store.vehicles[idx].id };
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
        store.repairRequests.splice(idx, 1);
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
      store.repairRequests[idx] = { ...rr, id: store.repairRequests[idx].id };
      changedRepairs = true;
    }
  }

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
    const vehicles = store.vehicles
      .map((v) => enrichVehicleClient(v, now.dateStr, store.settings, store.customFields))
      .sort((a, b) => a.prochaine_visite.localeCompare(b.prochaine_visite));
    const repairs = store.repairRequests.map((r) =>
      enrichRepairClient(r, store.settings, store.vehicles)
    );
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
      pendingNotifications: [],
      settings: toAppSettings(store.settings),
      repairStats: buildRepairStats(repairs),
      pendingRepairNotifications: buildStandaloneRepairNotifications(store, now),
    });
  }

  // Custom field definitions
  if (path === '/api/custom-field-definitions' && method === 'GET') {
    const defs: CustomFieldDefinition[] = store.customFields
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
        definitions: store.customFields.map((cf) => ({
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
        definitions: store.customFields,
      });
    }
    if (method === 'DELETE') {
      store.customFields = store.customFields.filter((f) => f.id !== id);
      store.deletions.customFields.push({ syncUid: cf.fieldKey, deletedAt: now.iso });
      notifyMutated();
      return jsonResponse({ deleted: true, definitions: store.customFields });
    }
  }

  if (path === '/api/vehicle-custom-field-catalog' && method === 'GET') {
    return jsonResponse({
      fields: store.customFields.map((cf) => ({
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
        if (!name) return;
        const key = normalizeFieldKey(name);
        cfValues[key] = String(raw.field_value ?? '');
        cfMeta[key] = {
          fieldName: name,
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
      proprietaire: String(body.proprietaire ?? '').trim().toUpperCase(),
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
      return jsonResponse({
        vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields),
        notifications: [],
        history: [],
      });
    }
    if (method === 'PUT') {
      const body = parseBody(init);
      veh.matricule = String(body.matricule ?? veh.matricule).trim().toUpperCase();
      veh.marqueModele = String(body.marque_modele ?? veh.marqueModele).trim();
      veh.proprietaire = String(body.proprietaire ?? veh.proprietaire).trim().toUpperCase();
      veh.affectation = String(body.affectation ?? veh.affectation).trim();
      veh.conducteur = String(body.conducteur ?? veh.conducteur).trim();
      veh.telephone = String(body.telephone ?? veh.telephone).trim();
      const nextLast = String(body.derniere_visite ?? veh.derniereVisite).trim();
      const nextDue = String(body.prochaine_visite ?? veh.prochaineVisite).trim();
      if (nextLast !== veh.derniereVisite || nextDue !== veh.prochaineVisite) {
        veh.updatedDatesAt = now.iso;
      }
      veh.derniereVisite = nextLast;
      veh.prochaineVisite = nextDue;
      veh.notes = String(body.notes ?? veh.notes).trim();
      if (Array.isArray(body.custom_fields)) {
        const cfValues: Record<string, string> = {};
        const cfMeta: SyncVehiclePayload['customFieldMeta'] = {};
        body.custom_fields.forEach((raw: Record<string, unknown>, idx: number) => {
          const name = String(raw.field_name ?? '').trim();
          if (!name) return;
          const key = normalizeFieldKey(name);
          cfValues[key] = String(raw.field_value ?? '');
          cfMeta[key] = {
            fieldName: name,
            fieldType: (raw.field_type as CustomFieldType) || 'text',
            options: Array.isArray(raw.options) ? raw.options.map(String) : [],
            sortOrder: idx,
          };
        });
        veh.customFieldValues = cfValues;
        veh.customFieldMeta = cfMeta;
      }
      veh.localUpdatedAt = now.iso;
      notifyMutated();
      return jsonResponse({
        vehicle: enrichVehicleClient(veh, now.dateStr, store.settings, store.customFields),
      });
    }
    if (method === 'DELETE') {
      store.vehicles = store.vehicles.filter((v) => v.id !== id);
      store.deletions.vehicles.push({ syncUid: veh.syncUid, deletedAt: now.iso });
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
    veh.derniereVisite = String(body.derniere_visite ?? veh.derniereVisite);
    veh.prochaineVisite = String(body.prochaine_visite ?? veh.prochaineVisite);
    veh.updatedDatesAt = now.iso;
    veh.lastRelanceDate = '';
    veh.localUpdatedAt = now.iso;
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
    const msg = buildInspectionWhatsAppMessage('J_PLUS_1', veh.matricule, veh.prochaineVisite);
    if (body.confirm_whatsapp === true) {
      veh.lastRelanceDate = now.dateStr;
      veh.localUpdatedAt = now.iso;
      notifyMutated();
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
    const requests = store.repairRequests.map((r) =>
      enrichRepairClient(r, store.settings, store.vehicles)
    );
    return jsonResponse({
      now,
      settings: toAppSettings(store.settings),
      stats: buildRepairStats(requests),
      requests,
      pendingNotifications: buildStandaloneRepairNotifications(store, now),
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
      return jsonResponse({
        request: enrichRepairClient(rr, store.settings, store.vehicles),
        history: [],
        notifications: [],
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
      const isReminder = body.isReminder === true;
      const isWafaTireOnly = isWafaTireOnlyRequest(rr.proprietaire, rr.natureIntervention);
      rr.outlookSentConfirmed = 1;
      rr.outlookSentAt = rr.outlookSentAt || now.iso;
      if (isReminder) {
        rr.reminderCount = (rr.reminderCount || 0) + 1;
        rr.lastReminderSentAt = now.iso;
      }
      if (rr.status !== 'CLOTUREE') {
        if (isWafaTireOnly) {
          rr.status = 'EN_ATTENTE_REPONSE';
        } else if (isReminder) {
          rr.status = 'RAPPEL_ENVOYE';
        } else {
          rr.status = normalizeOwner(rr.proprietaire) === 'M-ROUGE' ? 'AVIS_TRANSMIS' : 'EN_ATTENTE_BC';
        }
      }
      if (normalizeOwner(rr.proprietaire) === 'M-ROUGE' && !isReminder) {
        rr.avisSentAt = rr.avisSentAt || now.iso;
      }
    } else if (action === 'mark-bc-received') {
      rr.bcReceived = 1;
      rr.bcReceivedAt = now.iso;
      rr.status = 'CONDUCTEUR_A_INFORMER';
    } else if (action === 'mark-response-received') {
      const ext = rr as SyncRepairRequestPayload & {
        responseReceived?: number;
        responseReceivedAt?: string;
      };
      ext.responseReceived = 1;
      ext.responseReceivedAt = ext.responseReceivedAt || now.iso;
      if (
        rr.status !== 'CLOTUREE' &&
        rr.status !== 'CONDUCTEUR_INFORME' &&
        rr.status !== 'PRESTATAIRE_RENSEIGNE'
      ) {
        rr.status = 'CONDUCTEUR_A_INFORMER';
      }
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
    } else if (action === 'close') {
      rr.closedAt = now.iso;
      rr.status = 'CLOTUREE';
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
    return jsonResponse({ notifications: [], history: [] });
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
  if (path === '/api/scheduler/run' || path === '/api/repairs/scheduler/run') {
    return jsonResponse({ ok: true, created: [] });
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
