import crypto from 'crypto';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { getCasablancaNow } from './utils.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
const DEFAULT_BONS_DIR = path.resolve(DATA_DIR, 'bons-commande');
const DEFAULT_AVIS_DIR = path.resolve(DATA_DIR, 'avis-entretien');
const DB_PATH = path.resolve(DATA_DIR, 'visites.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });
fs.mkdirSync(DEFAULT_BONS_DIR, { recursive: true });
fs.mkdirSync(DEFAULT_AVIS_DIR, { recursive: true });

export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matricule TEXT NOT NULL UNIQUE,
    marque_modele TEXT NOT NULL,
    conducteur TEXT NOT NULL,
    telephone TEXT NOT NULL,
    derniere_visite TEXT NOT NULL,
    prochaine_visite TEXT NOT NULL,
    updated_dates_at TEXT,
    last_relance_date TEXT,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    matricule TEXT NOT NULL,
    conducteur TEXT NOT NULL,
    telephone TEXT NOT NULL,
    target_due_date TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    trigger_date TEXT NOT NULL,
    scheduled_time TEXT NOT NULL,
    motif TEXT NOT NULL,
    whatsapp_message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    sound_played INTEGER NOT NULL DEFAULT 0,
    resolved_action TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(vehicle_id, target_due_date, trigger_type, trigger_date)
  );

  CREATE TABLE IF NOT EXISTS history_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    matricule TEXT NOT NULL,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    details_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS backups_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    vehicle_count INTEGER NOT NULL,
    backup_type TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS repair_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_number TEXT NOT NULL UNIQUE,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    matricule TEXT NOT NULL,
    marque_modele TEXT NOT NULL,
    proprietaire TEXT NOT NULL DEFAULT '',
    affectation TEXT NOT NULL DEFAULT '',
    conducteur TEXT NOT NULL,
    telephone TEXT NOT NULL,
    nature_intervention TEXT NOT NULL,
    kilometrage INTEGER NOT NULL,
    notes TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'EN_ATTENTE_BC',
    outlook_opened_at TEXT,
    outlook_sent_confirmed INTEGER NOT NULL DEFAULT 0,
    outlook_sent_at TEXT,
    outlook_recipients TEXT DEFAULT '',
    bc_received INTEGER NOT NULL DEFAULT 0,
    bc_received_at TEXT,
    bc_filename TEXT,
    bc_original_name TEXT,
    bc_mime_type TEXT,
    bc_size_bytes INTEGER,
    bc_token TEXT,
    bc_uploaded_at TEXT,
    whatsapp_prepared_at TEXT,
    whatsapp_sent_confirmed INTEGER NOT NULL DEFAULT 0,
    whatsapp_sent_at TEXT,
    closed_at TEXT,
    last_reminded_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS repair_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_request_id INTEGER NOT NULL REFERENCES repair_requests(id) ON DELETE CASCADE,
    matricule TEXT NOT NULL,
    proprietaire TEXT NOT NULL DEFAULT '',
    conducteur TEXT NOT NULL,
    telephone TEXT NOT NULL,
    reminder_phase TEXT NOT NULL,
    trigger_date TEXT NOT NULL,
    scheduled_time TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    sound_played INTEGER NOT NULL DEFAULT 0,
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(repair_request_id, reminder_phase, trigger_date)
  );

  CREATE TABLE IF NOT EXISTS repair_history_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE,
    request_number TEXT NOT NULL,
    matricule TEXT NOT NULL,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    details_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS custom_field_definitions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    field_key TEXT NOT NULL UNIQUE,
    field_name TEXT NOT NULL,
    field_type TEXT NOT NULL,
    options_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vehicle_custom_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    definition_id INTEGER REFERENCES custom_field_definitions(id) ON DELETE SET NULL,
    field_key TEXT NOT NULL,
    field_name TEXT NOT NULL,
    field_type TEXT NOT NULL,
    field_value TEXT NOT NULL DEFAULT '',
    options_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(vehicle_id, field_key)
  );

  CREATE TABLE IF NOT EXISTS repair_interventions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_request_id INTEGER NOT NULL REFERENCES repair_requests(id) ON DELETE CASCADE,
    prestation TEXT NOT NULL,
    quantite TEXT NOT NULL DEFAULT '1',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS repair_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_request_id INTEGER NOT NULL REFERENCES repair_requests(id) ON DELETE CASCADE,
    quote_number INTEGER NOT NULL,
    prestataire TEXT NOT NULL DEFAULT '',
    adresse TEXT NOT NULL DEFAULT '',
    numero_sntl TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(repair_request_id, quote_number)
  );

  CREATE TABLE IF NOT EXISTS repair_quote_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quote_id INTEGER NOT NULL REFERENCES repair_quotes(id) ON DELETE CASCADE,
    intervention_id INTEGER NOT NULL REFERENCES repair_interventions(id) ON DELETE CASCADE,
    prestation TEXT NOT NULL DEFAULT '',
    quantite TEXT NOT NULL DEFAULT '',
    montant REAL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(quote_id, intervention_id)
  );

  CREATE TABLE IF NOT EXISTS oauth_sessions (
    session_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    account_email TEXT NOT NULL DEFAULT '',
    account_name TEXT NOT NULL DEFAULT '',
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_vehicles_prochaine ON vehicles(prochaine_visite);
  CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status);
  CREATE INDEX IF NOT EXISTS idx_notifications_vehicle ON notifications(vehicle_id);
  CREATE INDEX IF NOT EXISTS idx_history_vehicle ON history_logs(vehicle_id);
  CREATE INDEX IF NOT EXISTS idx_repairs_status ON repair_requests(status);
  CREATE INDEX IF NOT EXISTS idx_repairs_matricule ON repair_requests(matricule);
  CREATE INDEX IF NOT EXISTS idx_repairs_bc_token ON repair_requests(bc_token);
  CREATE INDEX IF NOT EXISTS idx_repair_notif_status ON repair_notifications(status);
  CREATE INDEX IF NOT EXISTS idx_repair_history_req ON repair_history_logs(repair_request_id);
  CREATE INDEX IF NOT EXISTS idx_repair_interventions_req ON repair_interventions(repair_request_id);
  CREATE INDEX IF NOT EXISTS idx_repair_quotes_req ON repair_quotes(repair_request_id);
  CREATE INDEX IF NOT EXISTS idx_repair_quote_items_q ON repair_quote_items(quote_id);
  CREATE INDEX IF NOT EXISTS idx_cfd_order ON custom_field_definitions(sort_order);
  CREATE INDEX IF NOT EXISTS idx_vcf_vehicle ON vehicle_custom_fields(vehicle_id);
  CREATE INDEX IF NOT EXISTS idx_vcf_key ON vehicle_custom_fields(field_key);
`);

// Safe migration for vehicles (proprietaire & affectation)
const vehicleColumns = db
  .prepare('PRAGMA table_info(vehicles)')
  .all() as Array<{ name: string }>;
const vehicleColSet = new Set(vehicleColumns.map((c) => c.name));
if (!vehicleColSet.has('proprietaire')) {
  db.exec("ALTER TABLE vehicles ADD COLUMN proprietaire TEXT NOT NULL DEFAULT ''");
}
if (!vehicleColSet.has('affectation')) {
  db.exec("ALTER TABLE vehicles ADD COLUMN affectation TEXT NOT NULL DEFAULT ''");
}

// Safe migration for vehicle_custom_fields (definition_id)
const vcfColumns = db
  .prepare('PRAGMA table_info(vehicle_custom_fields)')
  .all() as Array<{ name: string }>;
const vcfColSet = new Set(vcfColumns.map((c) => c.name));
if (!vcfColSet.has('definition_id')) {
  db.exec(
    'ALTER TABLE vehicle_custom_fields ADD COLUMN definition_id INTEGER REFERENCES custom_field_definitions(id) ON DELETE SET NULL'
  );
}
db.exec('CREATE INDEX IF NOT EXISTS idx_vcf_def ON vehicle_custom_fields(definition_id)');

// Safe migration for treatment audit columns on notifications
const notifColumns = db
  .prepare('PRAGMA table_info(notifications)')
  .all() as Array<{ name: string }>;
const notifColSet = new Set(notifColumns.map((c) => c.name));
if (!notifColSet.has('user_choice')) {
  db.exec('ALTER TABLE notifications ADD COLUMN user_choice TEXT');
}
if (!notifColSet.has('whatsapp_confirmed')) {
  db.exec('ALTER TABLE notifications ADD COLUMN whatsapp_confirmed INTEGER NOT NULL DEFAULT 0');
}
if (!notifColSet.has('whatsapp_confirmed_at')) {
  db.exec('ALTER TABLE notifications ADD COLUMN whatsapp_confirmed_at TEXT');
}
if (!notifColSet.has('dates_updated')) {
  db.exec('ALTER TABLE notifications ADD COLUMN dates_updated INTEGER NOT NULL DEFAULT 0');
}

// Safe migration for repair_requests (3-circuit workflow columns)
const repairReqColumns = db
  .prepare('PRAGMA table_info(repair_requests)')
  .all() as Array<{ name: string }>;
const repairReqColSet = new Set(repairReqColumns.map((c) => c.name));
const repairMigrations: Array<[string, string]> = [
  ['tire_reference', "ALTER TABLE repair_requests ADD COLUMN tire_reference TEXT NOT NULL DEFAULT ''"],
  ['prestataire', "ALTER TABLE repair_requests ADD COLUMN prestataire TEXT NOT NULL DEFAULT ''"],
  ['outlook_cc', "ALTER TABLE repair_requests ADD COLUMN outlook_cc TEXT NOT NULL DEFAULT ''"],
  ['outlook_bcc', "ALTER TABLE repair_requests ADD COLUMN outlook_bcc TEXT NOT NULL DEFAULT ''"],
  ['reminder_count', 'ALTER TABLE repair_requests ADD COLUMN reminder_count INTEGER NOT NULL DEFAULT 0'],
  ['last_reminder_sent_at', 'ALTER TABLE repair_requests ADD COLUMN last_reminder_sent_at TEXT'],
  ['avis_established_at', 'ALTER TABLE repair_requests ADD COLUMN avis_established_at TEXT'],
  ['avis_sent_at', 'ALTER TABLE repair_requests ADD COLUMN avis_sent_at TEXT'],
  ['signed_avis_filename', 'ALTER TABLE repair_requests ADD COLUMN signed_avis_filename TEXT'],
  ['signed_avis_original_name', 'ALTER TABLE repair_requests ADD COLUMN signed_avis_original_name TEXT'],
  ['signed_avis_mime_type', 'ALTER TABLE repair_requests ADD COLUMN signed_avis_mime_type TEXT'],
  ['signed_avis_size_bytes', 'ALTER TABLE repair_requests ADD COLUMN signed_avis_size_bytes INTEGER'],
  ['signed_avis_token', 'ALTER TABLE repair_requests ADD COLUMN signed_avis_token TEXT'],
  ['ot_received', 'ALTER TABLE repair_requests ADD COLUMN ot_received INTEGER NOT NULL DEFAULT 0'],
  ['ot_received_at', 'ALTER TABLE repair_requests ADD COLUMN ot_received_at TEXT'],
];
for (const [col, sql] of repairMigrations) {
  if (!repairReqColSet.has(col)) {
    db.exec(sql);
  }
}
db.exec('CREATE INDEX IF NOT EXISTS idx_repairs_signed_avis_token ON repair_requests(signed_avis_token)');

// Safe migration for Firebase sync tracking (sync_uid, sync_deletions, sync_metadata)
db.exec(`
  CREATE TABLE IF NOT EXISTS sync_deletions (
    entity_type TEXT NOT NULL,
    sync_uid TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    PRIMARY KEY (entity_type, sync_uid)
  );

  CREATE TABLE IF NOT EXISTS sync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

if (!vehicleColSet.has('sync_uid')) {
  db.exec('ALTER TABLE vehicles ADD COLUMN sync_uid TEXT');
}
const missingVehicleSyncRows = db
  .prepare("SELECT id FROM vehicles WHERE sync_uid IS NULL OR TRIM(sync_uid) = ''")
  .all() as Array<{ id: number }>;
const assignVehicleSyncStmt = db.prepare('UPDATE vehicles SET sync_uid = ? WHERE id = ?');
for (const row of missingVehicleSyncRows) {
  assignVehicleSyncStmt.run(crypto.randomUUID(), row.id);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicles_sync_uid ON vehicles(sync_uid)');

if (!repairReqColSet.has('sync_uid')) {
  db.exec('ALTER TABLE repair_requests ADD COLUMN sync_uid TEXT');
}
const missingRepairSyncRows = db
  .prepare("SELECT id FROM repair_requests WHERE sync_uid IS NULL OR TRIM(sync_uid) = ''")
  .all() as Array<{ id: number }>;
const assignRepairSyncStmt = db.prepare('UPDATE repair_requests SET sync_uid = ? WHERE id = ?');
for (const row of missingRepairSyncRows) {
  assignRepairSyncStmt.run(crypto.randomUUID(), row.id);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_repairs_sync_uid ON repair_requests(sync_uid)');

const EMPTY_RECIPIENTS_JSON = '{"to":[],"cc":[],"bcc":[]}';

const defaultSettings: Record<string, string> = {
  timezone: 'Africa/Casablanca',
  default_country_code: '212',
  sound_enabled: 'true',
  auto_backup_enabled: 'true',
  company_name: 'Parc Automobile',
  updated_badge_days: '7',
  wafa_lld_emails: '[]',
  chaabi_lld_emails: '[]',
  chaabi_recipients_json: EMPTY_RECIPIENTS_JSON,
  wafa_recipients_json: EMPTY_RECIPIENTS_JSON,
  mrouge_recipients_json: EMPTY_RECIPIENTS_JSON,
  repair_reminder_time: '10:30',
  repair_storage_subfolder: 'bons-commande',
  app_public_url: '',
};

const insertSettingStmt = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
);
for (const [k, v] of Object.entries(defaultSettings)) {
  insertSettingStmt.run(k, v);
}

// Seed independent recipient JSON from legacy wafa_lld_emails / chaabi_lld_emails if not populated yet
try {
  const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const setSettingStmt = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const migrateOwner = (legacyKey: string, jsonKey: string) => {
    const legacyRow = getSettingStmt.get(legacyKey) as { value: string } | undefined;
    const jsonRow = getSettingStmt.get(jsonKey) as { value: string } | undefined;
    if (!legacyRow || !jsonRow) return;
    let current = { to: [] as string[], cc: [] as string[], bcc: [] as string[] };
    try {
      const parsed = JSON.parse(jsonRow.value);
      if (parsed && typeof parsed === 'object') {
        current = {
          to: Array.isArray(parsed.to) ? parsed.to : [],
          cc: Array.isArray(parsed.cc) ? parsed.cc : [],
          bcc: Array.isArray(parsed.bcc) ? parsed.bcc : [],
        };
      }
    } catch {
      // ignore
    }
    if (current.to.length === 0 && current.cc.length === 0 && current.bcc.length === 0) {
      let legacyEmails: string[] = [];
      try {
        const parsedLegacy = JSON.parse(legacyRow.value);
        if (Array.isArray(parsedLegacy)) {
          legacyEmails = parsedLegacy.map((x) => String(x || '').trim()).filter(Boolean);
        }
      } catch {
        // ignore
      }
      if (legacyEmails.length > 0) {
        setSettingStmt.run(
          jsonKey,
          JSON.stringify({ to: legacyEmails, cc: [], bcc: [] })
        );
      }
    }
  };
  migrateOwner('chaabi_lld_emails', 'chaabi_recipients_json');
  migrateOwner('wafa_lld_emails', 'wafa_recipients_json');
} catch {
  // ignore migration errors
}

export interface VehicleRow {
  id: number;
  sync_uid?: string;
  matricule: string;
  marque_modele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
  updated_dates_at: string | null;
  last_relance_date: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface NotificationRow {
  id: number;
  vehicle_id: number;
  matricule: string;
  conducteur: string;
  telephone: string;
  target_due_date: string;
  trigger_type: 'J_MINUS_7' | 'J_MINUS_3' | 'JOUR_J' | 'J_PLUS_1';
  trigger_date: string;
  scheduled_time: string;
  motif: string;
  whatsapp_message: string;
  status: 'PENDING' | 'WHATSAPP_SENT' | 'RESOLVED' | 'SUPERSEDED';
  sound_played: number;
  resolved_action: string | null;
  resolved_at: string | null;
  user_choice: 'OUI' | 'NON' | null;
  whatsapp_confirmed: number;
  whatsapp_confirmed_at: string | null;
  dates_updated: number;
  created_at: string;
}

export interface HistoryLogRow {
  id: number;
  vehicle_id: number | null;
  matricule: string;
  event_type: string;
  description: string;
  details_json: string | null;
  created_at: string;
}

export type RepairStatusCode =
  | 'DEMANDE_ENREGISTREE'
  | 'DEMANDE_TRANSMISE'
  | 'EN_ATTENTE_BC'
  | 'RAPPEL_ENVOYE'
  | 'BC_RECU'
  | 'CONDUCTEUR_A_INFORMER'
  | 'CONDUCTEUR_INFORME'
  | 'PRESTATAIRE_RENSEIGNE'
  | 'DESCRIPTION_ENREGISTREE'
  | 'DEVIS_EN_COURS'
  | 'AVIS_ETABLI'
  | 'AVIS_TRANSMIS'
  | 'EN_ATTENTE_OT'
  | 'OT_RECU'
  | 'REPARATION_EN_COURS'
  | 'WHATSAPP_A_ENVOYER'
  | 'ORIENTE_PRESTATAIRE'
  | 'CLOTUREE';

export interface RepairRecipientConfig {
  to: string[];
  cc: string[];
  bcc: string[];
}

export interface RepairInterventionRow {
  id: number;
  repair_request_id: number;
  prestation: string;
  quantite: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface RepairQuoteItemRow {
  id: number;
  quote_id: number;
  intervention_id: number;
  prestation: string;
  quantite: string;
  montant: number | null;
  sort_order: number;
}

export interface RepairQuoteRow {
  id: number;
  repair_request_id: number;
  quote_number: number;
  prestataire: string;
  adresse: string;
  numero_sntl: string;
  created_at: string;
  updated_at: string;
}

export interface RepairQuoteDTO {
  id?: number;
  quote_number: 1 | 2 | 3;
  prestataire: string;
  adresse: string;
  numero_sntl: string;
  items: Array<{
    intervention_id: number;
    prestation: string;
    quantite: string;
    montant: number | null;
    sort_order: number;
  }>;
  total: number;
}

export interface RepairRequestRow {
  id: number;
  sync_uid?: string;
  request_number: string;
  vehicle_id: number | null;
  matricule: string;
  marque_modele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  nature_intervention: string;
  tire_reference: string;
  kilometrage: number;
  prestataire: string;
  notes: string;
  status: RepairStatusCode;
  outlook_opened_at: string | null;
  outlook_sent_confirmed: number;
  outlook_sent_at: string | null;
  outlook_recipients: string;
  outlook_cc: string;
  outlook_bcc: string;
  reminder_count: number;
  last_reminder_sent_at: string | null;
  bc_received: number;
  bc_received_at: string | null;
  bc_filename: string | null;
  bc_original_name: string | null;
  bc_mime_type: string | null;
  bc_size_bytes: number | null;
  bc_token: string | null;
  bc_uploaded_at: string | null;
  avis_established_at: string | null;
  avis_sent_at: string | null;
  signed_avis_filename: string | null;
  signed_avis_original_name: string | null;
  signed_avis_mime_type: string | null;
  signed_avis_size_bytes: number | null;
  signed_avis_token: string | null;
  ot_received: number;
  ot_received_at: string | null;
  whatsapp_prepared_at: string | null;
  whatsapp_sent_confirmed: number;
  whatsapp_sent_at: string | null;
  closed_at: string | null;
  last_reminded_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepairNotificationRow {
  id: number;
  repair_request_id: number;
  matricule: string;
  proprietaire: string;
  conducteur: string;
  telephone: string;
  reminder_phase: 'ATTENTE_BC' | 'ACTION_WHATSAPP';
  trigger_date: string;
  scheduled_time: string;
  message: string;
  status: 'PENDING' | 'RESOLVED' | 'SUPERSEDED';
  sound_played: number;
  resolved_at: string | null;
  created_at: string;
}

export interface RepairHistoryLogRow {
  id: number;
  repair_request_id: number | null;
  request_number: string;
  matricule: string;
  event_type: string;
  description: string;
  details_json: string | null;
  created_at: string;
}

export function getSyncMeta(key: string): string {
  const row = db.prepare('SELECT value FROM sync_metadata WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? '';
}

export function setSyncMeta(key: string, value: string): void {
  db.prepare(
    'INSERT INTO sync_metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function recordSyncDeletion(
  entityType: 'vehicle' | 'customField' | 'repairRequest',
  syncUid: string,
  deletedAtIso: string
): void {
  const cleanId = String(syncUid || '').trim();
  if (!cleanId) return;
  db.prepare(
    `INSERT INTO sync_deletions (entity_type, sync_uid, deleted_at)
     VALUES (?, ?, ?)
     ON CONFLICT(entity_type, sync_uid) DO UPDATE SET deleted_at = excluded.deleted_at`
  ).run(entityType, cleanId, deletedAtIso);
}

export function clearSyncDeletion(
  entityType: 'vehicle' | 'customField' | 'repairRequest',
  syncUid: string
): void {
  const cleanId = String(syncUid || '').trim();
  if (!cleanId) return;
  db.prepare('DELETE FROM sync_deletions WHERE entity_type = ? AND sync_uid = ?').run(
    entityType,
    cleanId
  );
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const result: Record<string, string> = { ...defaultSettings };
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

export function updateSettings(
  entries: Record<string, string>,
  skipMetaTouch = false
): Record<string, string> {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const tx = db.transaction((items: Array<[string, string]>) => {
    for (const [k, v] of items) {
      if (k in defaultSettings) {
        upsert.run(k, String(v));
      }
    }
    if (!skipMetaTouch) {
      setSyncMeta('settings_updated_at', getCasablancaNow().iso);
    }
  });
  tx(Object.entries(entries));
  return getAllSettings();
}

export function logHistory(
  vehicleId: number | null,
  matricule: string,
  eventType: string,
  description: string,
  details?: Record<string, unknown>
): void {
  const now = getCasablancaNow().iso;
  db.prepare(
    `INSERT INTO history_logs (vehicle_id, matricule, event_type, description, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(vehicleId, matricule, eventType, description, details ? JSON.stringify(details) : null, now);
}

export async function createDatabaseBackup(
  backupType: 'AUTO' | 'MANUEL' = 'MANUEL'
): Promise<{ filename: string; sizeBytes: number; vehicleCount: number; createdAt: string }> {
  const now = getCasablancaNow();
  const safeStamp = now.iso.replace(/[:T]/g, '-');
  const filename = `sauvegarde_visites_${safeStamp}.db`;
  const destPath = path.resolve(BACKUP_DIR, filename);

  await db.backup(destPath);
  const stats = fs.statSync(destPath);
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM vehicles').get() as { cnt: number };

  db.prepare(
    `INSERT INTO backups_log (filename, size_bytes, vehicle_count, backup_type, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(filename, stats.size, countRow.cnt, backupType, now.iso);

  logHistory(
    null,
    'SYSTÈME',
    'SAUVEGARDE',
    `Sauvegarde ${backupType === 'AUTO' ? 'automatique' : 'manuelle'} effectuée (${filename})`,
    { filename, sizeBytes: stats.size, vehicleCount: countRow.cnt }
  );

  // Keep only the 30 most recent backups on disk
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .sort()
    .reverse();
  for (const oldFile of files.slice(30)) {
    const oldPath = path.resolve(BACKUP_DIR, oldFile);
    if (oldPath.startsWith(BACKUP_DIR + path.sep) && fs.existsSync(oldPath)) {
      fs.unlinkSync(oldPath);
    }
  }

  return {
    filename,
    sizeBytes: stats.size,
    vehicleCount: countRow.cnt,
    createdAt: now.iso,
  };
}

export function getBackupFilePath(filename: string): string | null {
  const safeName = path.basename(filename);
  if (!safeName.endsWith('.db')) return null;
  const resolved = path.resolve(BACKUP_DIR, safeName);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

export function getDatabasePath(): string {
  return DB_PATH;
}

export function logRepairHistory(
  repairRequestId: number | null,
  requestNumber: string,
  matricule: string,
  eventType: string,
  description: string,
  details?: Record<string, unknown>
): void {
  const now = getCasablancaNow().iso;
  db.prepare(
    `INSERT INTO repair_history_logs (repair_request_id, request_number, matricule, event_type, description, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    repairRequestId,
    requestNumber,
    matricule,
    eventType,
    description,
    details ? JSON.stringify(details) : null,
    now
  );
}

export function parseEmailList(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((v) => String(v || '').trim())
              .filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
          )
        );
      }
    } catch {
      // fall through to delimiter split
    }
  }
  return Array.from(
    new Set(
      trimmed
        .split(/[\s,;]+/)
        .map((v) => v.trim())
        .filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
    )
  );
}

export function parseRecipientConfig(
  rawJson: string | undefined,
  legacyRaw?: string
): RepairRecipientConfig {
  const empty: RepairRecipientConfig = { to: [], cc: [], bcc: [] };
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        const to = parseEmailList(JSON.stringify(Array.isArray(parsed.to) ? parsed.to : []));
        const cc = parseEmailList(JSON.stringify(Array.isArray(parsed.cc) ? parsed.cc : []));
        const bcc = parseEmailList(JSON.stringify(Array.isArray(parsed.bcc) ? parsed.bcc : []));
        if (to.length > 0 || cc.length > 0 || bcc.length > 0) {
          return { to, cc, bcc };
        }
      }
    } catch {
      // fall through
    }
  }
  if (legacyRaw) {
    return { to: parseEmailList(legacyRaw), cc: [], bcc: [] };
  }
  return empty;
}

export function getRepairRecipientsByOwner(
  proprietaire: string,
  settings: Record<string, string>
): RepairRecipientConfig {
  const norm = proprietaire.trim().toUpperCase();
  if (norm.includes('CHAABI')) {
    return parseRecipientConfig(settings.chaabi_recipients_json, settings.chaabi_lld_emails);
  }
  if (norm.includes('WAFA')) {
    return parseRecipientConfig(settings.wafa_recipients_json, settings.wafa_lld_emails);
  }
  if (norm.includes('ROUGE') || norm.includes('SRM')) {
    return parseRecipientConfig(settings.mrouge_recipients_json);
  }
  return { to: [], cc: [], bcc: [] };
}

export function getAvisDir(): string {
  fs.mkdirSync(DEFAULT_AVIS_DIR, { recursive: true });
  return DEFAULT_AVIS_DIR;
}

export function getAvisFilePath(storedFilename: string): string | null {
  const safeName = path.basename(storedFilename);
  if (!safeName) return null;
  const resolved = path.resolve(DEFAULT_AVIS_DIR, safeName);
  if (!resolved.startsWith(DEFAULT_AVIS_DIR + path.sep)) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

export function getRepairInterventions(repairRequestId: number): RepairInterventionRow[] {
  return db
    .prepare(
      'SELECT * FROM repair_interventions WHERE repair_request_id = ? ORDER BY sort_order ASC, id ASC'
    )
    .all(repairRequestId) as RepairInterventionRow[];
}

export function getRepairQuotes(repairRequestId: number): RepairQuoteDTO[] {
  const interventions = getRepairInterventions(repairRequestId);
  const quoteRows = db
    .prepare(
      'SELECT * FROM repair_quotes WHERE repair_request_id = ? ORDER BY quote_number ASC'
    )
    .all(repairRequestId) as RepairQuoteRow[];

  const quoteByNum = new Map<number, RepairQuoteRow>();
  for (const qr of quoteRows) {
    quoteByNum.set(qr.quote_number, qr);
  }

  const itemByQuoteAndIntervention = new Map<string, RepairQuoteItemRow>();
  if (quoteRows.length > 0) {
    const qIds = quoteRows.map((q) => q.id);
    const placeholders = qIds.map(() => '?').join(',');
    const itemRows = db
      .prepare(`SELECT * FROM repair_quote_items WHERE quote_id IN (${placeholders})`)
      .all(...qIds) as RepairQuoteItemRow[];
    for (const item of itemRows) {
      itemByQuoteAndIntervention.set(`${item.quote_id}:${item.intervention_id}`, item);
    }
  }

  const result: RepairQuoteDTO[] = [];
  for (const num of [1, 2, 3] as const) {
    const qr = quoteByNum.get(num);
    const items = interventions.map((interv, idx) => {
      const savedItem = qr ? itemByQuoteAndIntervention.get(`${qr.id}:${interv.id}`) : undefined;
      const montant =
        savedItem?.montant !== null && savedItem?.montant !== undefined && Number.isFinite(Number(savedItem.montant))
          ? Number(savedItem.montant)
          : null;
      return {
        intervention_id: interv.id,
        prestation: interv.prestation,
        quantite: interv.quantite,
        montant,
        sort_order: idx,
      };
    });
    const total = items.reduce((acc, it) => acc + (it.montant !== null ? it.montant : 0), 0);
    result.push({
      id: qr?.id,
      quote_number: num,
      prestataire: qr?.prestataire || '',
      adresse: qr?.adresse || '',
      numero_sntl: qr?.numero_sntl || '',
      items,
      total,
    });
  }
  return result;
}

export function getBonsCommandeDir(settingsOverride?: Record<string, string>): string {
  const settings = settingsOverride ?? getAllSettings();
  const rawSub = String(settings.repair_storage_subfolder || 'bons-commande').trim();
  const safeName = rawSub.replace(/[^a-zA-Z0-9_-]/g, '') || 'bons-commande';
  const resolved = path.resolve(DATA_DIR, safeName);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    fs.mkdirSync(DEFAULT_BONS_DIR, { recursive: true });
    return DEFAULT_BONS_DIR;
  }
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function getBonCommandeFilePath(storedFilename: string): string | null {
  const safeName = path.basename(storedFilename);
  if (!safeName) return null;
  const activeDir = getBonsCommandeDir();
  const candidates = [activeDir, DEFAULT_BONS_DIR];
  for (const dir of candidates) {
    const resolved = path.resolve(dir, safeName);
    if (resolved.startsWith(dir + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

export function generateNextRequestNumber(yearStr: string): string {
  const prefix = `DEM-${yearStr}-`;
  const row = db
    .prepare(
      `SELECT request_number FROM repair_requests
       WHERE request_number LIKE ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(`${prefix}%`) as { request_number: string } | undefined;

  let nextSeq = 1;
  if (row?.request_number) {
    const tail = Number(row.request_number.slice(prefix.length));
    if (Number.isInteger(tail) && tail >= 1) {
      nextSeq = tail + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export type CustomFieldType = 'text' | 'number' | 'date' | 'phone' | 'select' | 'boolean';

export type SystemVehicleFieldName =
  | 'matricule'
  | 'marque_modele'
  | 'proprietaire'
  | 'affectation'
  | 'conducteur'
  | 'telephone'
  | 'derniere_visite'
  | 'prochaine_visite'
  | 'notes';

export const SYSTEM_FIELD_PREFIX = '__sys_';

export const SYSTEM_FIELD_MAP: Record<string, SystemVehicleFieldName> = {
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

export interface DefaultVehicleFormSchemaItem {
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
}

export const DEFAULT_VEHICLE_FORM_SCHEMA: DefaultVehicleFormSchemaItem[] = [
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

export const ALLOWED_CUSTOM_FIELD_TYPES = new Set<CustomFieldType>([
  'text',
  'number',
  'date',
  'phone',
  'select',
  'boolean',
]);

export interface CustomFieldDefinitionRow {
  id: number;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options_json: string;
  sort_order: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface CustomFieldDefinitionDTO {
  id: number;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
  sort_order: number;
  usage_count?: number;
}

export interface VehicleFormFieldDTO extends CustomFieldDefinitionDTO {
  is_system: boolean;
  system_field: SystemVehicleFieldName | null;
  is_required: boolean;
}

export interface HiddenSystemFieldDTO {
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
  system_field: SystemVehicleFieldName;
}

export interface VehicleCustomFieldRow {
  id: number;
  vehicle_id: number;
  definition_id: number | null;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  field_value: string;
  options_json: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface VehicleCustomFieldDTO {
  id?: number;
  vehicle_id?: number;
  definition_id?: number | null;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  field_value: string;
  options: string[];
  sort_order: number;
  register_globally?: boolean;
}

export function normalizeCustomFieldKey(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || 'champ_personnalise';
}

function parseOptionsJson(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(parsed.map((item) => String(item ?? '').trim()).filter(Boolean))
      );
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

function rowToDefinitionDTO(
  row: CustomFieldDefinitionRow,
  usageCount = 0
): CustomFieldDefinitionDTO {
  return {
    id: row.id,
    field_key: row.field_key,
    field_name: row.field_name,
    field_type: ALLOWED_CUSTOM_FIELD_TYPES.has(row.field_type) ? row.field_type : 'text',
    options: parseOptionsJson(row.options_json),
    sort_order: row.sort_order,
    usage_count: usageCount,
  };
}

function rowToFormFieldDTO(
  row: CustomFieldDefinitionRow,
  usageCount = 0
): VehicleFormFieldDTO {
  const sysField = SYSTEM_FIELD_MAP[row.field_key] ?? null;
  return {
    ...rowToDefinitionDTO(row, usageCount),
    is_system: sysField !== null,
    system_field: sysField,
    is_required: sysField === 'matricule',
  };
}

export function ensureDefaultVehicleFormSchema(): void {
  if (getSyncMeta('default_form_schema_v1_seeded') === '1') {
    return;
  }
  const now = getCasablancaNow().iso;
  const existingCustomRows = db
    .prepare('SELECT id, field_key FROM custom_field_definitions ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; field_key: string }>;

  const defaultKeySet = new Set(DEFAULT_VEHICLE_FORM_SCHEMA.map((d) => d.field_key));
  const extraExisting = existingCustomRows.filter((r) => !defaultKeySet.has(r.field_key));

  const upsertDefault = db.prepare(`
    INSERT INTO custom_field_definitions (
      field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(field_key) DO UPDATE SET
      sort_order = excluded.sort_order,
      is_active = 1,
      updated_at = excluded.updated_at
  `);
  const updateExtraOrder = db.prepare(
    'UPDATE custom_field_definitions SET sort_order = ?, updated_at = ? WHERE id = ?'
  );

  const tx = db.transaction(() => {
    DEFAULT_VEHICLE_FORM_SCHEMA.forEach((item, idx) => {
      upsertDefault.run(
        item.field_key,
        item.field_name,
        item.field_type,
        JSON.stringify(item.options),
        idx,
        now,
        now
      );
      clearSyncDeletion('customField', item.field_key);
    });

    extraExisting.forEach((extra, idx) => {
      updateExtraOrder.run(DEFAULT_VEHICLE_FORM_SCHEMA.length + idx, now, extra.id);
    });

    setSyncMeta('default_form_schema_v1_seeded', '1');
  });

  tx();
}

ensureDefaultVehicleFormSchema();

export function migrateSrmFmMrougeOwner(): void {
  if (getSyncMeta('srm_fm_mrouge_migrated_v1') === '1') {
    return;
  }
  const now = getCasablancaNow().iso;
  const targetLabel = 'SRM-FM (M-rouge)';
  const tx = db.transaction(() => {
    const propDef = db
      .prepare('SELECT id, options_json FROM custom_field_definitions WHERE field_key = ?')
      .get('__sys_proprietaire') as { id: number; options_json: string } | undefined;
    if (propDef) {
      const currentOpts = parseOptionsJson(propDef.options_json);
      const nextOpts = Array.from(
        new Set(
          currentOpts.map((opt) => {
            const upper = opt.trim().toUpperCase();
            return upper.includes('ROUGE') || upper.includes('SRM') ? targetLabel : opt;
          })
        )
      );
      if (nextOpts.length === 0) {
        nextOpts.push('CHAABI LLD', 'WAFA LLD', targetLabel);
      }
      db.prepare('UPDATE custom_field_definitions SET options_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(nextOpts),
        now,
        propDef.id
      );
    }

    db.prepare(
      `UPDATE vehicles
       SET proprietaire = ?, updated_at = ?
       WHERE (UPPER(TRIM(proprietaire)) LIKE '%ROUGE%' OR UPPER(TRIM(proprietaire)) LIKE '%SRM%')
         AND proprietaire != ?`
    ).run(targetLabel, now, targetLabel);

    db.prepare(
      `UPDATE repair_requests
       SET proprietaire = ?, updated_at = ?
       WHERE (UPPER(TRIM(proprietaire)) LIKE '%ROUGE%' OR UPPER(TRIM(proprietaire)) LIKE '%SRM%')
         AND proprietaire != ?`
    ).run(targetLabel, now, targetLabel);

    db.prepare(
      `UPDATE repair_notifications
       SET proprietaire = ?
       WHERE (UPPER(TRIM(proprietaire)) LIKE '%ROUGE%' OR UPPER(TRIM(proprietaire)) LIKE '%SRM%')
         AND proprietaire != ?`
    ).run(targetLabel, targetLabel);

    setSyncMeta('srm_fm_mrouge_migrated_v1', '1');
  });
  tx();
}

migrateSrmFmMrougeOwner();

export function getAllCustomFieldDefinitions(): CustomFieldDefinitionDTO[] {
  const rows = db
    .prepare(
      `SELECT d.*,
              (SELECT COUNT(*) FROM vehicle_custom_fields v
               WHERE (v.definition_id = d.id OR v.field_key = d.field_key)
                 AND TRIM(v.field_value) != '') AS usage_count
       FROM custom_field_definitions d
       WHERE d.is_active = 1
         AND d.field_key NOT LIKE '__sys_%'
       ORDER BY d.sort_order ASC, d.id ASC`
    )
    .all() as Array<CustomFieldDefinitionRow & { usage_count: number }>;
  return rows.map((r) => rowToDefinitionDTO(r, Number(r.usage_count || 0)));
}

function getSystemFieldUsageCounts(): Record<SystemVehicleFieldName, number> {
  const row = db
    .prepare(
      `SELECT
        SUM(CASE WHEN TRIM(COALESCE(matricule, '')) != '' THEN 1 ELSE 0 END) AS matricule,
        SUM(CASE WHEN TRIM(COALESCE(marque_modele, '')) != '' THEN 1 ELSE 0 END) AS marque_modele,
        SUM(CASE WHEN TRIM(COALESCE(proprietaire, '')) != '' THEN 1 ELSE 0 END) AS proprietaire,
        SUM(CASE WHEN TRIM(COALESCE(affectation, '')) != '' THEN 1 ELSE 0 END) AS affectation,
        SUM(CASE WHEN TRIM(COALESCE(conducteur, '')) != '' THEN 1 ELSE 0 END) AS conducteur,
        SUM(CASE WHEN TRIM(COALESCE(telephone, '')) != '' THEN 1 ELSE 0 END) AS telephone,
        SUM(CASE WHEN TRIM(COALESCE(derniere_visite, '')) != '' THEN 1 ELSE 0 END) AS derniere_visite,
        SUM(CASE WHEN TRIM(COALESCE(prochaine_visite, '')) != '' THEN 1 ELSE 0 END) AS prochaine_visite,
        SUM(CASE WHEN TRIM(COALESCE(notes, '')) != '' THEN 1 ELSE 0 END) AS notes
       FROM vehicles`
    )
    .get() as Record<SystemVehicleFieldName, number | null> | undefined;

  return {
    matricule: Number(row?.matricule ?? 0),
    marque_modele: Number(row?.marque_modele ?? 0),
    proprietaire: Number(row?.proprietaire ?? 0),
    affectation: Number(row?.affectation ?? 0),
    conducteur: Number(row?.conducteur ?? 0),
    telephone: Number(row?.telephone ?? 0),
    derniere_visite: Number(row?.derniere_visite ?? 0),
    prochaine_visite: Number(row?.prochaine_visite ?? 0),
    notes: Number(row?.notes ?? 0),
  };
}

export function getAllVehicleFormFields(): VehicleFormFieldDTO[] {
  const rows = db
    .prepare(
      `SELECT d.*,
              (SELECT COUNT(*) FROM vehicle_custom_fields v
               WHERE (v.definition_id = d.id OR v.field_key = d.field_key)
                 AND TRIM(v.field_value) != '') AS usage_count
       FROM custom_field_definitions d
       WHERE d.is_active = 1
       ORDER BY d.sort_order ASC, d.id ASC`
    )
    .all() as Array<CustomFieldDefinitionRow & { usage_count: number }>;

  const sysUsage = getSystemFieldUsageCounts();
  return rows.map((r) => {
    const sysField = SYSTEM_FIELD_MAP[r.field_key] ?? null;
    const count = sysField ? sysUsage[sysField] : Number(r.usage_count || 0);
    return rowToFormFieldDTO(r, count);
  });
}

export function getHiddenSystemFields(): HiddenSystemFieldDTO[] {
  const activeKeys = new Set(
    (
      db
        .prepare("SELECT field_key FROM custom_field_definitions WHERE is_active = 1 AND field_key LIKE '__sys_%'")
        .all() as Array<{ field_key: string }>
    ).map((r) => r.field_key)
  );
  return DEFAULT_VEHICLE_FORM_SCHEMA.filter(
    (item) => item.field_key.startsWith(SYSTEM_FIELD_PREFIX) && !activeKeys.has(item.field_key)
  ).map((item) => ({
    field_key: item.field_key,
    field_name: item.field_name,
    field_type: item.field_type,
    options: item.options,
    system_field: SYSTEM_FIELD_MAP[item.field_key],
  }));
}

export function restoreSystemVehicleField(fieldKey: string): {
  field?: VehicleFormFieldDTO;
  fields?: VehicleFormFieldDTO[];
  error?: string;
  status?: number;
} {
  const spec = DEFAULT_VEHICLE_FORM_SCHEMA.find(
    (d) => d.field_key === fieldKey && d.field_key.startsWith(SYSTEM_FIELD_PREFIX)
  );
  if (!spec) {
    return { error: 'Champ système introuvable.', status: 404 };
  }

  const existing = db
    .prepare('SELECT id FROM custom_field_definitions WHERE field_key = ?')
    .get(fieldKey) as { id: number } | undefined;
  const now = getCasablancaNow().iso;

  if (existing) {
    db.prepare(
      'UPDATE custom_field_definitions SET is_active = 1, updated_at = ? WHERE id = ?'
    ).run(now, existing.id);
    clearSyncDeletion('customField', fieldKey);
    const all = getAllVehicleFormFields();
    return { field: all.find((f) => f.id === existing.id), fields: all };
  }

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM custom_field_definitions')
    .get() as { max_order: number };
  const nextOrder = Number(maxOrderRow?.max_order ?? -1) + 1;

  const info = db
    .prepare(
      `INSERT INTO custom_field_definitions (
        field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(
      spec.field_key,
      spec.field_name,
      spec.field_type,
      JSON.stringify(spec.options),
      nextOrder,
      now,
      now
    );
  clearSyncDeletion('customField', spec.field_key);
  const all = getAllVehicleFormFields();
  return { field: all.find((f) => f.id === Number(info.lastInsertRowid)), fields: all };
}

export function resetDefaultVehicleFormSchema(): VehicleFormFieldDTO[] {
  const now = getCasablancaNow().iso;
  const defaultKeys = new Set(DEFAULT_VEHICLE_FORM_SCHEMA.map((d) => d.field_key));
  const extraRows = db
    .prepare('SELECT id, field_key FROM custom_field_definitions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; field_key: string }>;
  const extras = extraRows.filter((r) => !defaultKeys.has(r.field_key));

  const upsertStmt = db.prepare(`
    INSERT INTO custom_field_definitions (
      field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(field_key) DO UPDATE SET
      field_name = excluded.field_name,
      field_type = excluded.field_type,
      options_json = excluded.options_json,
      sort_order = excluded.sort_order,
      is_active = 1,
      updated_at = excluded.updated_at
  `);
  const updateExtra = db.prepare(
    'UPDATE custom_field_definitions SET sort_order = ?, updated_at = ? WHERE id = ?'
  );

  const tx = db.transaction(() => {
    DEFAULT_VEHICLE_FORM_SCHEMA.forEach((item, idx) => {
      upsertStmt.run(
        item.field_key,
        item.field_name,
        item.field_type,
        JSON.stringify(item.options),
        idx,
        now,
        now
      );
      clearSyncDeletion('customField', item.field_key);
    });

    extras.forEach((ex, idx) => {
      updateExtra.run(DEFAULT_VEHICLE_FORM_SCHEMA.length + idx, now, ex.id);
    });

    setSyncMeta('default_form_schema_v1_seeded', '1');
  });

  tx();
  return getAllVehicleFormFields();
}

export function sanitizeSingleDefinitionInput(raw: Record<string, unknown>): {
  field_name: string;
  field_key: string;
  field_type: CustomFieldType;
  options: string[];
  error?: string;
} {
  const fieldName = String(raw?.field_name ?? '').trim();
  if (!fieldName) {
    return {
      field_name: '',
      field_key: '',
      field_type: 'text',
      options: [],
      error: 'Veuillez saisir le nom du champ.',
    };
  }
  const rawType = String(raw?.field_type ?? 'text').trim() as CustomFieldType;
  if (!ALLOWED_CUSTOM_FIELD_TYPES.has(rawType)) {
    return {
      field_name: fieldName,
      field_key: '',
      field_type: 'text',
      options: [],
      error: 'Type de donnée invalide.',
    };
  }
  const options =
    rawType === 'select' && Array.isArray(raw?.options)
      ? Array.from(new Set(raw.options.map((o) => String(o ?? '').trim()).filter(Boolean)))
      : [];
  return {
    field_name: fieldName,
    field_key: normalizeCustomFieldKey(fieldName),
    field_type: rawType,
    options,
  };
}

export function createCustomFieldDefinition(input: {
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
  insert_index?: number;
}): { definition?: VehicleFormFieldDTO; error?: string; status?: number } {
  const parsed = sanitizeSingleDefinitionInput(input);
  if (parsed.error) return { error: parsed.error, status: 400 };

  const existing = db
    .prepare('SELECT id FROM custom_field_definitions WHERE field_key = ?')
    .get(parsed.field_key) as { id: number } | undefined;
  const conflictByName = db
    .prepare('SELECT id FROM custom_field_definitions WHERE LOWER(TRIM(field_name)) = LOWER(?)')
    .get(parsed.field_name) as { id: number } | undefined;
  if (existing || conflictByName) {
    return {
      error: `Un champ « ${parsed.field_name} » existe déjà dans le formulaire.`,
      status: 409,
    };
  }

  const currentFields = db
    .prepare('SELECT id, sort_order FROM custom_field_definitions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; sort_order: number }>;

  const now = getCasablancaNow().iso;
  const insertAt =
    typeof input.insert_index === 'number' &&
    Number.isInteger(input.insert_index) &&
    input.insert_index >= 0 &&
    input.insert_index <= currentFields.length
      ? input.insert_index
      : currentFields.length;

  let createdId = 0;
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO custom_field_definitions (
          field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        parsed.field_key,
        parsed.field_name,
        parsed.field_type,
        JSON.stringify(parsed.options),
        insertAt,
        now,
        now
      );

    createdId = Number(info.lastInsertRowid);

    if (insertAt < currentFields.length) {
      const orderedIds = currentFields.map((f) => f.id);
      orderedIds.splice(insertAt, 0, createdId);
      const updateOrder = db.prepare(
        'UPDATE custom_field_definitions SET sort_order = ?, updated_at = ? WHERE id = ?'
      );
      orderedIds.forEach((fid, idx) => {
        updateOrder.run(idx, now, fid);
      });
    }

    // Link any existing orphan vehicle_custom_fields with same field_key
    db.prepare(
      `UPDATE vehicle_custom_fields
       SET definition_id = COALESCE(definition_id, ?),
           field_name = ?,
           field_type = ?,
           options_json = ?,
           updated_at = ?
       WHERE field_key = ?`
    ).run(
      createdId,
      parsed.field_name,
      parsed.field_type,
      JSON.stringify(parsed.options),
      now,
      parsed.field_key
    );

    clearSyncDeletion('customField', parsed.field_key);
  });

  tx();
  const created = db
    .prepare('SELECT * FROM custom_field_definitions WHERE id = ?')
    .get(createdId) as CustomFieldDefinitionRow;
  return { definition: rowToFormFieldDTO(created, 0) };
}

export function updateCustomFieldDefinition(
  id: number,
  input: { field_name: string; field_type: CustomFieldType; options: string[] }
): { definition?: VehicleFormFieldDTO; error?: string; status?: number } {
  const existing = db
    .prepare('SELECT * FROM custom_field_definitions WHERE id = ?')
    .get(id) as CustomFieldDefinitionRow | undefined;
  if (!existing) return { error: 'Définition de champ introuvable.', status: 404 };

  const parsed = sanitizeSingleDefinitionInput(input);
  if (parsed.error) return { error: parsed.error, status: 400 };

  const isSystem = existing.field_key.startsWith(SYSTEM_FIELD_PREFIX);
  const nextFieldKey = isSystem ? existing.field_key : parsed.field_key;

  const conflictKey = !isSystem
    ? (db
        .prepare('SELECT id FROM custom_field_definitions WHERE field_key = ? AND id != ?')
        .get(nextFieldKey, id) as { id: number } | undefined)
    : undefined;
  const conflictName = db
    .prepare('SELECT id FROM custom_field_definitions WHERE LOWER(TRIM(field_name)) = LOWER(?) AND id != ?')
    .get(parsed.field_name, id) as { id: number } | undefined;

  if (conflictKey || conflictName) {
    return {
      error: `Un autre champ utilise déjà le nom « ${parsed.field_name} ».`,
      status: 409,
    };
  }

  const now = getCasablancaNow().iso;
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE custom_field_definitions
       SET field_key = ?, field_name = ?, field_type = ?, options_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextFieldKey,
      parsed.field_name,
      parsed.field_type,
      JSON.stringify(parsed.options),
      now,
      id
    );

    if (!isSystem) {
      db.prepare(
        `UPDATE vehicle_custom_fields
         SET definition_id = ?,
             field_key = ?,
             field_name = ?,
             field_type = ?,
             options_json = ?,
             updated_at = ?
         WHERE definition_id = ? OR field_key = ?`
      ).run(
        id,
        nextFieldKey,
        parsed.field_name,
        parsed.field_type,
        JSON.stringify(parsed.options),
        now,
        id,
        existing.field_key
      );

      if (nextFieldKey !== existing.field_key) {
        recordSyncDeletion('customField', existing.field_key, now);
        clearSyncDeletion('customField', nextFieldKey);
      }
    }
  });

  tx();
  const updated = db
    .prepare('SELECT * FROM custom_field_definitions WHERE id = ?')
    .get(id) as CustomFieldDefinitionRow;
  return { definition: rowToFormFieldDTO(updated) };
}

export function reorderCustomFieldDefinitions(ids: number[]): VehicleFormFieldDTO[] {
  const now = getCasablancaNow().iso;
  const stmt = db.prepare(
    'UPDATE custom_field_definitions SET sort_order = ?, updated_at = ? WHERE id = ?'
  );
  const tx = db.transaction(() => {
    let idx = 0;
    const seen = new Set<number>();
    for (const defId of ids) {
      if (Number.isInteger(defId) && defId > 0 && !seen.has(defId)) {
        seen.add(defId);
        stmt.run(idx++, now, defId);
      }
    }
    const remaining = db
      .prepare('SELECT id FROM custom_field_definitions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Array<{ id: number }>;
    for (const r of remaining) {
      if (!seen.has(r.id)) {
        stmt.run(idx++, now, r.id);
      }
    }
  });
  tx();
  return getAllVehicleFormFields();
}

export function deleteCustomFieldDefinition(
  id: number,
  deleteValues = true
): { deleted: boolean; error?: string; status?: number } {
  const existing = db
    .prepare('SELECT * FROM custom_field_definitions WHERE id = ?')
    .get(id) as CustomFieldDefinitionRow | undefined;
  if (!existing) return { deleted: false, error: 'Champ introuvable.', status: 404 };

  if (existing.field_key === '__sys_matricule') {
    return {
      deleted: false,
      error: `Le champ « ${existing.field_name} » est obligatoire pour identifier chaque véhicule et ne peut pas être supprimé.`,
      status: 400,
    };
  }

  const isSystem = existing.field_key.startsWith(SYSTEM_FIELD_PREFIX);
  const now = getCasablancaNow().iso;
  const tx = db.transaction(() => {
    if (!isSystem && deleteValues) {
      db.prepare(
        'DELETE FROM vehicle_custom_fields WHERE definition_id = ? OR field_key = ?'
      ).run(id, existing.field_key);
    }
    db.prepare('DELETE FROM custom_field_definitions WHERE id = ?').run(id);
    recordSyncDeletion('customField', existing.field_key, now);
  });
  tx();
  return { deleted: true };
}

function rowToCustomFieldDTO(row: VehicleCustomFieldRow): VehicleCustomFieldDTO {
  return {
    id: row.id,
    vehicle_id: row.vehicle_id,
    definition_id: row.definition_id ?? null,
    field_key: row.field_key,
    field_name: row.field_name,
    field_type: ALLOWED_CUSTOM_FIELD_TYPES.has(row.field_type) ? row.field_type : 'text',
    field_value: row.field_value,
    options: parseOptionsJson(row.options_json),
    sort_order: row.sort_order,
  };
}

export function getCustomFieldsForVehicle(vehicleId: number): VehicleCustomFieldDTO[] {
  const rows = db
    .prepare(
      `SELECT * FROM vehicle_custom_fields
       WHERE vehicle_id = ?
       ORDER BY sort_order ASC, id ASC`
    )
    .all(vehicleId) as VehicleCustomFieldRow[];
  return rows.map(rowToCustomFieldDTO);
}

export function getCustomFieldsMapForAllVehicles(): Map<number, VehicleCustomFieldDTO[]> {
  const rows = db
    .prepare(
      `SELECT * FROM vehicle_custom_fields
       ORDER BY vehicle_id ASC, sort_order ASC, id ASC`
    )
    .all() as VehicleCustomFieldRow[];
  const map = new Map<number, VehicleCustomFieldDTO[]>();
  for (const row of rows) {
    const list = map.get(row.vehicle_id) ?? [];
    list.push(rowToCustomFieldDTO(row));
    map.set(row.vehicle_id, list);
  }
  return map;
}

export function getCustomFieldCatalog(): Array<{
  id?: number;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
}> {
  const defs = getAllCustomFieldDefinitions();
  const seen = new Map<
    string,
    {
      id?: number;
      field_key: string;
      field_name: string;
      field_type: CustomFieldType;
      options: Set<string>;
    }
  >();

  for (const d of defs) {
    seen.set(d.field_key, {
      id: d.id,
      field_key: d.field_key,
      field_name: d.field_name,
      field_type: d.field_type,
      options: new Set(d.options),
    });
  }

  const rows = db
    .prepare(
      `SELECT field_key, field_name, field_type, options_json
       FROM vehicle_custom_fields
       ORDER BY updated_at DESC, id DESC`
    )
    .all() as Array<{
    field_key: string;
    field_name: string;
    field_type: CustomFieldType;
    options_json: string;
  }>;

  for (const row of rows) {
    const existing = seen.get(row.field_key);
    const opts = parseOptionsJson(row.options_json);
    if (!existing) {
      seen.set(row.field_key, {
        field_key: row.field_key,
        field_name: row.field_name,
        field_type: ALLOWED_CUSTOM_FIELD_TYPES.has(row.field_type) ? row.field_type : 'text',
        options: new Set(opts),
      });
    } else {
      for (const o of opts) existing.options.add(o);
    }
  }

  return Array.from(seen.values()).map((item) => ({
    id: item.id,
    field_key: item.field_key,
    field_name: item.field_name,
    field_type: item.field_type,
    options: Array.from(item.options),
  }));
}

export function sanitizeCustomFieldsInput(rawFields: unknown): {
  fields: VehicleCustomFieldDTO[];
  error?: string;
} {
  if (rawFields === undefined || rawFields === null) {
    return { fields: [] };
  }
  if (!Array.isArray(rawFields)) {
    return { fields: [], error: 'Format des champs personnalisés invalide.' };
  }

  const normalized: VehicleCustomFieldDTO[] = [];
  const usedKeys = new Set<string>();

  for (let i = 0; i < rawFields.length; i++) {
    const item = rawFields[i] as Record<string, unknown>;
    const fieldName = String(item?.field_name ?? '').trim();
    if (!fieldName) {
      return {
        fields: [],
        error: `Veuillez saisir un nom pour chaque champ personnalisé (ligne ${i + 1}).`,
      };
    }

    const rawType = String(item?.field_type ?? 'text').trim() as CustomFieldType;
    if (!ALLOWED_CUSTOM_FIELD_TYPES.has(rawType)) {
      return {
        fields: [],
        error: `Type de donnée invalide pour le champ « ${fieldName} ».`,
      };
    }

    const fieldKey = normalizeCustomFieldKey(fieldName);
    if (usedKeys.has(fieldKey)) {
      return {
        fields: [],
        error: `Le champ personnalisé « ${fieldName} » est défini en double sur ce véhicule.`,
      };
    }
    usedKeys.add(fieldKey);

    let fieldValue = String(item?.field_value ?? '').trim();
    if (rawType === 'number' && fieldValue !== '') {
      const num = Number(fieldValue.replace(',', '.'));
      if (!Number.isFinite(num)) {
        return {
          fields: [],
          error: `La valeur du champ numérique « ${fieldName} » est invalide.`,
        };
      }
      fieldValue = String(num);
    } else if (rawType === 'boolean' && fieldValue !== '') {
      const lower = fieldValue.toLowerCase();
      if (lower === 'oui' || lower === 'true' || lower === '1') {
        fieldValue = 'true';
      } else if (lower === 'non' || lower === 'false' || lower === '0') {
        fieldValue = 'false';
      } else {
        return {
          fields: [],
          error: `La valeur du champ Oui/Non « ${fieldName} » est invalide.`,
        };
      }
    }

    let options: string[] = [];
    if (rawType === 'select') {
      if (Array.isArray(item?.options)) {
        options = Array.from(
          new Set(item.options.map((o) => String(o ?? '').trim()).filter(Boolean))
        );
      }
      if (fieldValue && !options.includes(fieldValue)) {
        options.push(fieldValue);
      }
    }

    const defId =
      item?.definition_id !== undefined && item?.definition_id !== null
        ? Number(item.definition_id)
        : null;

    normalized.push({
      definition_id: defId && Number.isInteger(defId) && defId > 0 ? defId : null,
      field_key: fieldKey,
      field_name: fieldName,
      field_type: rawType,
      field_value: fieldValue,
      options,
      sort_order: i,
      register_globally: item?.register_globally !== false,
    });
  }

  return { fields: normalized };
}

export function replaceVehicleCustomFields(
  vehicleId: number,
  fields: VehicleCustomFieldDTO[],
  nowIso: string
): void {
  db.prepare('DELETE FROM vehicle_custom_fields WHERE vehicle_id = ?').run(vehicleId);

  const findDefByIdStmt = db.prepare('SELECT * FROM custom_field_definitions WHERE id = ?');
  const findDefByKeyStmt = db.prepare('SELECT * FROM custom_field_definitions WHERE field_key = ?');
  const maxOrderStmt = db.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM custom_field_definitions'
  );
  const insertDefStmt = db.prepare(`
    INSERT INTO custom_field_definitions (
      field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const updateDefOptionsStmt = db.prepare(`
    UPDATE custom_field_definitions SET options_json = ?, updated_at = ? WHERE id = ?
  `);

  const insertValueStmt = db.prepare(`
    INSERT INTO vehicle_custom_fields (
      vehicle_id, definition_id, field_key, field_name, field_type, field_value,
      options_json, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    let resolvedDefId: number | null = f.definition_id ?? null;

    const existingDef = (
      resolvedDefId
        ? findDefByIdStmt.get(resolvedDefId)
        : findDefByKeyStmt.get(f.field_key)
    ) as CustomFieldDefinitionRow | undefined;

    if (existingDef) {
      resolvedDefId = existingDef.id;
      // Merge any newly added select options into global definition
      if (f.field_type === 'select' && f.options.length > 0) {
        const merged = Array.from(
          new Set([...parseOptionsJson(existingDef.options_json), ...f.options])
        );
        updateDefOptionsStmt.run(JSON.stringify(merged), nowIso, existingDef.id);
      }
    } else if (f.register_globally !== false) {
      // Automatically register newly added custom field as part of the app's global vehicle form
      const maxOrder = Number(
        (maxOrderStmt.get() as { max_order: number })?.max_order ?? -1
      );
      const defInfo = insertDefStmt.run(
        f.field_key,
        f.field_name,
        f.field_type,
        JSON.stringify(f.options || []),
        maxOrder + 1,
        nowIso,
        nowIso
      );
      resolvedDefId = Number(defInfo.lastInsertRowid);
    }

    // Persist value on this vehicle if filled OR if it's a vehicle-only (non-global) custom field
    if (f.field_value !== '' || !resolvedDefId) {
      insertValueStmt.run(
        vehicleId,
        resolvedDefId,
        f.field_key,
        f.field_name,
        f.field_type,
        f.field_value,
        JSON.stringify(f.options || []),
        i,
        nowIso,
        nowIso
      );
    }
  }
}

export function upsertVehicleCustomFieldsFromImport(
  vehicleId: number,
  importedValues: Record<string, string>,
  definitions: CustomFieldDefinitionDTO[],
  nowIso: string
): void {
  const keys = Object.keys(importedValues);
  if (keys.length === 0) return;

  const defByKey = new Map(definitions.map((d) => [d.field_key, d]));
  const deleteStmt = db.prepare(
    'DELETE FROM vehicle_custom_fields WHERE vehicle_id = ? AND field_key = ?'
  );
  const upsertStmt = db.prepare(`
    INSERT INTO vehicle_custom_fields (
      vehicle_id, definition_id, field_key, field_name, field_type, field_value,
      options_json, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(vehicle_id, field_key) DO UPDATE SET
      definition_id = excluded.definition_id,
      field_name = excluded.field_name,
      field_type = excluded.field_type,
      field_value = excluded.field_value,
      options_json = excluded.options_json,
      sort_order = excluded.sort_order,
      updated_at = excluded.updated_at
  `);

  for (const fieldKey of keys) {
    const def = defByKey.get(fieldKey);
    if (!def) continue;

    const val = String(importedValues[fieldKey] ?? '').trim();
    if (!val) {
      deleteStmt.run(vehicleId, fieldKey);
      continue;
    }

    let options = [...def.options];
    if (def.field_type === 'select' && !options.includes(val)) {
      options = [...options, val];
      db.prepare('UPDATE custom_field_definitions SET options_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(options),
        nowIso,
        def.id
      );
    }

    upsertStmt.run(
      vehicleId,
      def.id,
      def.field_key,
      def.field_name,
      def.field_type,
      val,
      JSON.stringify(options),
      def.sort_order,
      nowIso,
      nowIso
    );
  }
}
