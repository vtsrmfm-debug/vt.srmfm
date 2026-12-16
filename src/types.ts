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
  | 'repairs'
  | 'repairs_active'
  | 'repairs_history'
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

export interface CustomFieldDefinition {
  id: number;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
  sort_order: number;
  usage_count?: number;
}

export interface VehicleFormField extends CustomFieldDefinition {
  is_system: boolean;
  system_field: SystemVehicleFieldName | null;
  is_required?: boolean;
}

export interface HiddenSystemField {
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
  system_field: SystemVehicleFieldName;
}

export interface VehicleCustomField {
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

export interface CustomFieldCatalogItem {
  id?: number;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  options: string[];
}

export interface Vehicle {
  id: number;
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
  custom_fields: VehicleCustomField[];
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

export interface RepairRecipientConfig {
  to: string[];
  cc: string[];
  bcc: string[];
}

export interface AppSettings {
  timezone: string;
  default_country_code: string;
  sound_enabled: string;
  auto_backup_enabled: string;
  company_name: string;
  updated_badge_days: string;
  wafa_lld_emails: string;
  chaabi_lld_emails: string;
  chaabi_recipients_json: string;
  wafa_recipients_json: string;
  mrouge_recipients_json: string;
  repair_reminder_time: string;
  repair_storage_subfolder: string;
  app_public_url: string;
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

export interface RepairInterventionItem {
  id?: number;
  repair_request_id?: number;
  prestation: string;
  quantite: string;
  sort_order: number;
}

export interface RepairQuoteItem {
  intervention_id: number;
  prestation: string;
  quantite: string;
  montant: number | null;
  sort_order: number;
}

export interface RepairQuote {
  id?: number;
  quote_number: 1 | 2 | 3;
  prestataire: string;
  adresse: string;
  numero_sntl: string;
  items: RepairQuoteItem[];
  total: number;
}

export interface RepairRequest {
  id: number;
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
  statusLabel: string;
  outlook_opened_at: string | null;
  outlook_sent_confirmed: number;
  outlook_sent_at: string | null;
  outlook_recipients: string;
  outlookRecipientConfig: RepairRecipientConfig;
  outlookRecipients: string[];
  outlookCc: string[];
  outlookBcc: string[];
  outlookSubject: string;
  outlookReminderSubject: string;
  outlookMailtoUrl: string;
  outlookWebUrl: string;
  outlookReminderMailtoUrl: string;
  outlookReminderWebUrl: string;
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
  hasDocument: boolean;
  bcRelativePath: string | null;
  bcDownloadUrl: string | null;
  avis_established_at: string | null;
  avis_sent_at: string | null;
  hasSignedAvis: boolean;
  signed_avis_original_name: string | null;
  signed_avis_size_bytes: number | null;
  signedAvisRelativePath: string | null;
  avisPdfPath: string;
  ot_received: number;
  ot_received_at: string | null;
  whatsapp_prepared_at: string | null;
  whatsapp_sent_confirmed: number;
  whatsapp_sent_at: string | null;
  whatsappUrl: string;
  interventions: RepairInterventionItem[];
  quotes: RepairQuote[];
  closed_at: string | null;
  last_reminded_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepairStats {
  total: number;
  pendingBc: number;
  bcReceived: number;
  toSendWhatsapp: number;
  oriented: number;
  closed: number;
  activeCount: number;
  chaabiActive?: number;
  wafaActive?: number;
  mrougeActive?: number;
}

export interface RepairNotification {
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

export interface RepairHistoryLog {
  id: number;
  repair_request_id: number | null;
  request_number: string;
  matricule: string;
  event_type: string;
  description: string;
  details_json: string | null;
  created_at: string;
}
