export type TriggerType = 'J_MINUS_7' | 'J_MINUS_3' | 'JOUR_J' | 'J_PLUS_1';

export type VehicleStatusCode =
  | 'UP_TO_DATE'
  | 'UPDATED'
  | 'DUE_7_DAYS'
  | 'DUE_3_DAYS'
  | 'DUE_TODAY'
  | 'PENDING_UPDATE';

export type NavSection =
  | 'dashboard'
  | 'vehicles'
  | 'import'
  | 'upcoming'
  | 'pending'
  | 'history'
  | 'settings';

export interface CasablancaTime {
  dateStr: string;
  timeStr: string;
  hour: number;
  minute: number;
  iso: string;
}

export interface Vehicle {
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
  statusCode: VehicleStatusCode;
  statusLabel: string;
  color: 'green' | 'orange' | 'red' | 'blue';
  daysRemaining: number;
  suggestedTrigger: TriggerType;
  whatsappMessage: string;
  whatsappUrl: string;
}

export interface FleetNotification {
  id: number;
  vehicle_id: number;
  matricule: string;
  conducteur: string;
  telephone: string;
  target_due_date: string;
  trigger_type: TriggerType;
  trigger_date: string;
  scheduled_time: string;
  motif: string;
  whatsapp_message: string;
  whatsappUrl: string;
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

export interface HistoryLog {
  id: number;
  vehicle_id: number | null;
  matricule: string;
  event_type: string;
  description: string;
  details_json: string | null;
  created_at: string;
}

export interface DashboardStats {
  total: number;
  dueWithin7Days: number;
  dueWithin3Days: number;
  dueArrived: number;
  pendingUpdate: number;
  upToDate: number;
  recentlyUpdated: number;
}

export interface BackupEntry {
  id: number;
  filename: string;
  size_bytes: number;
  vehicle_count: number;
  backup_type: string;
  created_at: string;
}

export interface AppSettings {
  timezone: string;
  default_country_code: string;
  sound_enabled: string;
  auto_backup_enabled: string;
  company_name: string;
  updated_badge_days: string;
}
