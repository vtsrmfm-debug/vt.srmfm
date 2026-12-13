import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { getCasablancaNow } from './utils.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
const DB_PATH = path.resolve(DATA_DIR, 'visites.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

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

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_vehicles_prochaine ON vehicles(prochaine_visite);
  CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status);
  CREATE INDEX IF NOT EXISTS idx_notifications_vehicle ON notifications(vehicle_id);
  CREATE INDEX IF NOT EXISTS idx_history_vehicle ON history_logs(vehicle_id);
`);

db.prepare(
  'INSERT OR IGNORE INTO users (username, password_hash, created_at) VALUES (?, ?, ?)'
).run(
  'vt.srmfm',
  '2f104080783cea74ef44ca58a7980aad:a31d216336d832a56b47e975dce3a72a08abb187ed1fc15e41fe2409b1c429f3aa1533bc5c92837e928d68f7c1d2fad8982499c56fb4de361b1a7c2422736781',
  getCasablancaNow().iso
);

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

const defaultSettings: Record<string, string> = {
  timezone: 'Africa/Casablanca',
  default_country_code: '212',
  sound_enabled: 'true',
  auto_backup_enabled: 'true',
  company_name: 'Parc Automobile',
  updated_badge_days: '7',
};

const insertSettingStmt = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
);
for (const [k, v] of Object.entries(defaultSettings)) {
  insertSettingStmt.run(k, v);
}

export interface VehicleRow {
  id: number;
  matricule: string;
  marque_modele: string;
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

export function updateSettings(entries: Record<string, string>): Record<string, string> {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const tx = db.transaction((items: Array<[string, string]>) => {
    for (const [k, v] of items) {
      if (k in defaultSettings) {
        upsert.run(k, String(v));
      }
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
