import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Check,
  Database,
  Download,
  GripVertical,
  ListPlus,
  Lock,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BackupEntry,
  CasablancaTime,
  CustomFieldType,
  HiddenSystemField,
  RepairRecipientConfig,
  VehicleFormField,
} from '../types';
import {
  downloadExcelEndpoint,
  formatBytes,
  formatDateTimeFR,
  getCustomFieldTypeLabel,
  parseRecipientConfigClient,
} from '../utils/format';

interface SettingsViewProps {
  settings: AppSettings;
  now: CasablancaTime | null;
  onSettingsUpdated: (updated: AppSettings) => void;
  onCustomFieldsUpdated?: () => void;
  onTestSound: () => void;
  onRunSchedulerNow: () => Promise<void>;
  onRunRepairSchedulerNow: () => Promise<void>;
}

const CUSTOM_FIELD_TYPES: CustomFieldType[] = [
  'text',
  'number',
  'date',
  'phone',
  'select',
  'boolean',
];

const FIELD_SUGGESTIONS = [
  'SQL',
  'Type véhicule',
  'Année MEC',
  'Réf. Marché',
  'Dt_Déb_Loc',
  'D_Fin_Loc',
  'N° Carte',
  'PIN',
  "Date d'exp",
  'Carte grise',
  'Assurance',
  'Kilométrage',
];

function parseOptionsInput(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function EmailListEditor({
  title,
  emails,
  onChange,
}: {
  title: string;
  emails: string[];
  onChange: (next: string[]) => void;
}) {
  const [newEmail, setNewEmail] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);

  const isValidEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const handleAdd = () => {
    const candidate = newEmail.trim();
    if (!isValidEmail(candidate)) {
      setEmailError('Adresse e-mail invalide.');
      return;
    }
    if (emails.some((e) => e.toLowerCase() === candidate.toLowerCase())) {
      setEmailError('Cette adresse est déjà enregistrée.');
      return;
    }
    setEmailError(null);
    onChange([...emails, candidate]);
    setNewEmail('');
  };

  const handleSaveEdit = (idx: number) => {
    const candidate = editingValue.trim();
    if (!isValidEmail(candidate)) {
      setEmailError('Adresse e-mail invalide.');
      return;
    }
    setEmailError(null);
    const next = [...emails];
    next[idx] = candidate;
    onChange(Array.from(new Set(next)));
    setEditingIndex(null);
    setEditingValue('');
  };

  return (
    <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
          <Mail className="w-4 h-4 text-blue-600" />
          <span>{title}</span>
        </div>
        <span className="text-[11px] font-mono-tabular text-slate-500">
          {emails.length} adresse(s)
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="email"
          value={newEmail}
          onChange={(e) => {
            setNewEmail(e.target.value);
            if (emailError) setEmailError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="ex : sinistres@societe.ma"
          className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Ajouter
        </button>
      </div>

      {emailError && <p className="text-xs text-red-700">{emailError}</p>}

      {emails.length === 0 ? (
        <p className="text-xs text-slate-500">Aucune adresse configurée pour le moment.</p>
      ) : (
        <ul className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
          {emails.map((email, idx) => (
            <li key={`${email}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
              {editingIndex === idx ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="email"
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-1 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(idx)}
                    className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                    aria-label="Valider"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <span className="font-mono-tabular text-slate-800 truncate">{email}</span>
              )}

              <div className="flex items-center gap-1 shrink-0">
                {editingIndex !== idx && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIndex(idx);
                      setEditingValue(email);
                      setEmailError(null);
                    }}
                    className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                    aria-label={`Modifier ${email}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange(emails.filter((_, i) => i !== idx));
                    if (editingIndex === idx) setEditingIndex(null);
                  }}
                  className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                  aria-label={`Supprimer ${email}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OwnerRecipientConfigCard({
  ownerLabel,
  subtitle,
  config,
  onChange,
}: {
  ownerLabel: 'CHAABI LLD' | 'WAFA LLD' | 'SRM-FM (M-rouge)';
  subtitle: string;
  config: RepairRecipientConfig;
  onChange: (next: RepairRecipientConfig) => void;
}) {
  return (
    <div className="border border-slate-200/90 rounded-xl p-4 sm:p-5 bg-white space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{ownerLabel}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <span className="text-[11px] font-mono-tabular text-slate-600 bg-slate-100 border border-slate-200/70 px-2.5 py-1 rounded-md">
          {config.to.length} À · {config.cc.length} Cc · {config.bcc.length} Cci
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <EmailListEditor
          title="À (Destinataires principaux)"
          emails={config.to}
          onChange={(nextTo) => onChange({ ...config, to: nextTo })}
        />
        <EmailListEditor
          title="Cc (Copie)"
          emails={config.cc}
          onChange={(nextCc) => onChange({ ...config, cc: nextCc })}
        />
        <EmailListEditor
          title="Cci (Copie cachée)"
          emails={config.bcc}
          onChange={(nextBcc) => onChange({ ...config, bcc: nextBcc })}
        />
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  now,
  onSettingsUpdated,
  onCustomFieldsUpdated,
  onTestSound,
  onRunSchedulerNow,
  onRunRepairSchedulerNow,
}: SettingsViewProps) {
  const [companyName, setCompanyName] = useState(settings.company_name);
  const [countryCode, setCountryCode] = useState(settings.default_country_code);
  const [soundEnabled, setSoundEnabled] = useState(settings.sound_enabled === 'true');
  const [autoBackup, setAutoBackup] = useState(settings.auto_backup_enabled === 'true');
  const [updatedBadgeDays, setUpdatedBadgeDays] = useState(settings.updated_badge_days);

  const [chaabiRecipients, setChaabiRecipients] = useState<RepairRecipientConfig>(() =>
    parseRecipientConfigClient(settings.chaabi_recipients_json, settings.chaabi_lld_emails)
  );
  const [wafaRecipients, setWafaRecipients] = useState<RepairRecipientConfig>(() =>
    parseRecipientConfigClient(settings.wafa_recipients_json, settings.wafa_lld_emails)
  );
  const [mrougeRecipients, setMrougeRecipients] = useState<RepairRecipientConfig>(() =>
    parseRecipientConfigClient(settings.mrouge_recipients_json)
  );

  const [repairReminderTime, setRepairReminderTime] = useState(
    settings.repair_reminder_time || '10:30'
  );
  const [storageSubfolder, setStorageSubfolder] = useState(
    settings.repair_storage_subfolder || 'bons-commande'
  );
  const [appPublicUrl, setAppPublicUrl] = useState(settings.app_public_url || '');
  const [storageInfo, setStorageInfo] = useState<{
    resolvedDir: string;
    fileCount: number;
    totalBytes: number;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [savingRepair, setSavingRepair] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [repairSaveMessage, setRepairSaveMessage] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);
  const [runningRepairCheck, setRunningRepairCheck] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  // Global vehicle form fields state
  const [fieldDefinitions, setFieldDefinitions] = useState<VehicleFormField[]>([]);
  const [hiddenSystemFields, setHiddenSystemFields] = useState<HiddenSystemField[]>([]);
  const [loadingFields, setLoadingFields] = useState(true);
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldInsertPos, setNewFieldInsertPos] = useState('end');
  const [fieldBusy, setFieldBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fieldSuccess, setFieldSuccess] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<number | null>(null);
  const [editFieldName, setEditFieldName] = useState('');
  const [editFieldType, setEditFieldType] = useState<CustomFieldType>('text');
  const [editFieldOptions, setEditFieldOptions] = useState('');
  const [confirmDeleteFieldId, setConfirmDeleteFieldId] = useState<number | null>(null);
  const [confirmResetSchema, setConfirmResetSchema] = useState(false);
  const [draggedFieldId, setDraggedFieldId] = useState<number | null>(null);
  const [dragOverFieldId, setDragOverFieldId] = useState<number | null>(null);

  const loadBackups = () => {
    fetch('/api/backups')
      .then((res) => res.json())
      .then((data) => setBackups(data.backups || []))
      .catch(() => {});
  };

  const loadStorageInfo = () => {
    fetch('/api/repairs-storage-info')
      .then((res) => res.json())
      .then((data) => setStorageInfo(data))
      .catch(() => {});
  };

  const loadFieldDefinitions = () => {
    setLoadingFields(true);
    fetch('/api/vehicle-form-fields')
      .then((res) => res.json())
      .then((data) => {
        setFieldDefinitions(data.fields || []);
        setHiddenSystemFields(data.hiddenSystemFields || []);
      })
      .catch(() => {})
      .finally(() => setLoadingFields(false));
  };

  useEffect(() => {
    setCompanyName(settings.company_name);
    setCountryCode(settings.default_country_code);
    setSoundEnabled(settings.sound_enabled === 'true');
    setAutoBackup(settings.auto_backup_enabled === 'true');
    setUpdatedBadgeDays(settings.updated_badge_days);
    setChaabiRecipients(
      parseRecipientConfigClient(settings.chaabi_recipients_json, settings.chaabi_lld_emails)
    );
    setWafaRecipients(
      parseRecipientConfigClient(settings.wafa_recipients_json, settings.wafa_lld_emails)
    );
    setMrougeRecipients(parseRecipientConfigClient(settings.mrouge_recipients_json));
    setRepairReminderTime(settings.repair_reminder_time || '10:30');
    setStorageSubfolder(settings.repair_storage_subfolder || 'bons-commande');
    setAppPublicUrl(settings.app_public_url || '');
  }, [settings]);

  useEffect(() => {
    loadBackups();
    loadStorageInfo();
    loadFieldDefinitions();
  }, []);

  const handleAddGlobalField = async () => {
    const trimmed = newFieldName.trim();
    if (!trimmed) {
      setFieldError('Veuillez saisir le nom du champ.');
      return;
    }
    const options = newFieldType === 'select' ? parseOptionsInput(newFieldOptions) : [];
    if (newFieldType === 'select' && options.length === 0) {
      setFieldError('Veuillez indiquer au moins une option pour la liste déroulante.');
      return;
    }

    let insert_index: number | undefined = undefined;
    if (newFieldInsertPos === 'start') {
      insert_index = 0;
    } else if (newFieldInsertPos.startsWith('after:')) {
      const afterId = Number(newFieldInsertPos.slice(6));
      const idx = fieldDefinitions.findIndex((f) => f.id === afterId);
      if (idx >= 0) insert_index = idx + 1;
    }

    setFieldBusy(true);
    setFieldError(null);
    setFieldSuccess(null);
    try {
      const res = await fetch('/api/vehicle-form-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field_name: trimmed,
          field_type: newFieldType,
          options,
          insert_index,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFieldError(data.error || "Impossible d'ajouter ce champ.");
        return;
      }
      setFieldDefinitions(data.fields || []);
      setHiddenSystemFields(data.hiddenSystemFields || []);
      setNewFieldName('');
      setNewFieldType('text');
      setNewFieldOptions('');
      setNewFieldInsertPos('end');
      setFieldSuccess(`Champ « ${trimmed} » ajouté au formulaire de tous les véhicules.`);
      onCustomFieldsUpdated?.();
    } catch {
      setFieldError('Erreur réseau lors de la création du champ.');
    } finally {
      setFieldBusy(false);
    }
  };

  const handleSaveEditedField = async (id: number) => {
    const trimmed = editFieldName.trim();
    if (!trimmed) {
      setFieldError('Le nom du champ ne peut pas être vide.');
      return;
    }
    const options = editFieldType === 'select' ? parseOptionsInput(editFieldOptions) : [];
    if (editFieldType === 'select' && options.length === 0) {
      setFieldError('Veuillez indiquer au moins une option pour la liste déroulante.');
      return;
    }

    setFieldBusy(true);
    setFieldError(null);
    setFieldSuccess(null);
    try {
      const res = await fetch(`/api/vehicle-form-fields/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field_name: trimmed,
          field_type: editFieldType,
          options,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFieldError(data.error || 'Impossible de modifier ce champ.');
        return;
      }
      setFieldDefinitions(data.fields || []);
      setHiddenSystemFields(data.hiddenSystemFields || []);
      setEditingFieldId(null);
      setFieldSuccess(`Champ « ${trimmed} » mis à jour sur l’ensemble de l’application.`);
      onCustomFieldsUpdated?.();
    } catch {
      setFieldError('Erreur réseau lors de la mise à jour du champ.');
    } finally {
      setFieldBusy(false);
    }
  };

  const persistFieldOrder = async (reordered: VehicleFormField[]) => {
    setFieldDefinitions(reordered);
    try {
      const res = await fetch('/api/vehicle-form-fields/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: reordered.map((d) => d.id) }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.fields)) {
        setFieldDefinitions(data.fields);
        setHiddenSystemFields(data.hiddenSystemFields || []);
        onCustomFieldsUpdated?.();
      }
    } catch {
      loadFieldDefinitions();
    }
  };

  const handleMoveField = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= fieldDefinitions.length) return;
    const reordered = [...fieldDefinitions];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    await persistFieldOrder(reordered);
  };

  const handleDropField = async (targetFieldId: number) => {
    if (draggedFieldId === null || draggedFieldId === targetFieldId) {
      setDraggedFieldId(null);
      setDragOverFieldId(null);
      return;
    }
    const fromIdx = fieldDefinitions.findIndex((f) => f.id === draggedFieldId);
    const toIdx = fieldDefinitions.findIndex((f) => f.id === targetFieldId);
    setDraggedFieldId(null);
    setDragOverFieldId(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const reordered = [...fieldDefinitions];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    await persistFieldOrder(reordered);
  };

  const handleDeleteFieldDefinition = async (id: number, keepValues: boolean) => {
    setFieldBusy(true);
    setFieldError(null);
    setFieldSuccess(null);
    try {
      const res = await fetch(
        `/api/vehicle-form-fields/${id}${keepValues ? '?keepValues=1' : ''}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setFieldError(data.error || 'Impossible de supprimer ce champ.');
        return;
      }
      setFieldDefinitions(data.fields || []);
      setHiddenSystemFields(data.hiddenSystemFields || []);
      setConfirmDeleteFieldId(null);
      setFieldSuccess(
        keepValues
          ? 'Champ retiré du formulaire global (valeurs existantes conservées sur les fiches).'
          : 'Champ supprimé du formulaire global et des fiches véhicules.'
      );
      onCustomFieldsUpdated?.();
    } catch {
      setFieldError('Erreur réseau lors de la suppression.');
    } finally {
      setFieldBusy(false);
    }
  };

  const handleRestoreSystemField = async (fieldKey: string) => {
    setFieldBusy(true);
    setFieldError(null);
    setFieldSuccess(null);
    try {
      const res = await fetch(`/api/vehicle-form-fields/restore/${encodeURIComponent(fieldKey)}`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setFieldError(data.error || 'Impossible de réactiver ce champ.');
        return;
      }
      setFieldDefinitions(data.fields || []);
      setHiddenSystemFields(data.hiddenSystemFields || []);
      setFieldSuccess('Champ réactivé dans le formulaire.');
      onCustomFieldsUpdated?.();
    } catch {
      setFieldError('Erreur réseau.');
    } finally {
      setFieldBusy(false);
    }
  };

  const handleResetDefaultSchema = async () => {
    setFieldBusy(true);
    setFieldError(null);
    setFieldSuccess(null);
    try {
      const res = await fetch('/api/vehicle-form-fields/reset-default', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setFieldError(data.error || 'Impossible de réinitialiser.');
        return;
      }
      setFieldDefinitions(data.fields || []);
      setHiddenSystemFields(data.hiddenSystemFields || []);
      setConfirmResetSchema(false);
      setFieldSuccess('Grille par défaut (15 colonnes + suivi) restaurée.');
      onCustomFieldsUpdated?.();
    } catch {
      setFieldError('Erreur réseau.');
    } finally {
      setFieldBusy(false);
    }
  };

  const persistRepairSettings = async (
    nextChaabi: RepairRecipientConfig,
    nextWafa: RepairRecipientConfig,
    nextMrouge: RepairRecipientConfig,
    nextTime: string,
    nextSubfolder: string,
    nextPublicUrl: string
  ) => {
    setSavingRepair(true);
    setRepairSaveMessage(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chaabi_recipients_json: JSON.stringify(nextChaabi),
          wafa_recipients_json: JSON.stringify(nextWafa),
          mrouge_recipients_json: JSON.stringify(nextMrouge),
          chaabi_lld_emails: JSON.stringify(nextChaabi.to),
          wafa_lld_emails: JSON.stringify(nextWafa.to),
          repair_reminder_time: nextTime || '10:30',
          repair_storage_subfolder: nextSubfolder.trim() || 'bons-commande',
          app_public_url: nextPublicUrl.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.settings) {
        onSettingsUpdated(data.settings);
        setRepairSaveMessage('Paramètres des destinataires et de réparation enregistrés.');
        loadStorageInfo();
      }
    } finally {
      setSavingRepair(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim() || 'Parc Automobile',
          default_country_code: countryCode.replace(/\D/g, '') || '212',
          sound_enabled: soundEnabled ? 'true' : 'false',
          auto_backup_enabled: autoBackup ? 'true' : 'false',
          updated_badge_days: updatedBadgeDays || '7',
        }),
      });
      const data = await res.json();
      if (res.ok && data.settings) {
        onSettingsUpdated(data.settings);
        setSaveMessage('Paramètres enregistrés.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await fetch('/api/backups', { method: 'POST' });
      if (res.ok) {
        loadBackups();
      }
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  const handleCheckNow = async () => {
    setRunningCheck(true);
    try {
      await onRunSchedulerNow();
    } finally {
      setRunningCheck(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Paramètres</h1>
        <p className="text-xs text-slate-500 mt-1">
          Configuration du fuseau horaire, des alertes sonores, de WhatsApp et des sauvegardes de la base de données
        </p>
      </div>

      {/* General & Notification Settings */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-5"
      >
        <h2 className="text-base font-semibold text-slate-900 pb-2 border-b border-slate-200/70">
          Paramètres généraux et automatisation
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nom de l’entreprise / parc
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Indicatif pays WhatsApp par défaut
            </label>
            <input
              type="text"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              placeholder="212"
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-xs text-slate-500 mt-1">
              Utilisé pour convertir automatiquement les numéros locaux (ex : 06... → +2126...)
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Fuseau horaire du planificateur serveur
            </label>
            <input
              type="text"
              readOnly
              value="Africa/Casablanca"
              className="w-full px-3 py-2 text-sm font-mono-tabular bg-slate-50 text-slate-700 border border-slate-200 rounded-lg"
            />
            {now && (
              <p className="text-xs text-slate-500 mt-1">
                Heure serveur actuelle : <span className="font-mono-tabular">{formatDateTimeFR(now.iso)}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Durée d’affichage « Informations mises à jour » (jours)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={updatedBadgeDays}
              onChange={(e) => setUpdatedBadgeDays(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-100">
          <label className="flex items-center gap-3 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            <span>Activer l’alerte sonore automatique lors des rappels (09h00 et 15h00)</span>
          </label>

          <label className="flex items-center gap-3 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackup}
              onChange={(e) => setAutoBackup(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            <span>Sauvegarde automatique quotidienne de la base de données (23h55 Africa/Casablanca)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTestSound}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Volume2 className="w-4 h-4 text-slate-500" />
              Tester l’alerte sonore
            </button>

            {notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={handleRequestBrowserNotifications}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Bell className="w-4 h-4 text-slate-500" />
                {notifPermission === 'granted'
                  ? 'Notifications bureau autorisées'
                  : 'Autoriser les notifications bureau'}
              </button>
            )}

            <button
              type="button"
              disabled={runningCheck}
              onClick={handleCheckNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 text-slate-500 ${runningCheck ? 'animate-spin' : ''}`} />
              Vérifier les échéances maintenant
            </button>
          </div>

          <div className="flex items-center gap-3">
            {saveMessage && <span className="text-xs font-medium text-emerald-700">{saveMessage}</span>}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </div>
      </form>

      {/* Repair & Maintenance Module Settings */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          persistRepairSettings(
            chaabiRecipients,
            wafaRecipients,
            mrougeRecipients,
            repairReminderTime,
            storageSubfolder,
            appPublicUrl
          );
        }}
        className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-5"
      >
        <div className="pb-2 border-b border-slate-200/70">
          <h2 className="text-base font-bold tracking-tight text-slate-900">
            Paramètres des destinataires – Demandes de réparation / entretien
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Configurez indépendamment les adresses e-mail (À, Cc, Cci) pour chaque circuit (CHAABI LLD, WAFA LLD, SRM-FM (M-rouge)). Lorsque vous cliquez sur « ENVOYER MESSAGE VIA OUTLOOK », l’application ouvre Outlook avec ces destinataires, l’objet et le message préremplis afin que vous vérifiiez et envoyiez le courriel vous-même.
          </p>
        </div>

        {/* 3 Independent Owner Recipient Sections */}
        <div className="space-y-4">
          <OwnerRecipientConfigCard
            ownerLabel="CHAABI LLD"
            subtitle="Destinataires utilisés lors de l’envoi initial et des rappels Outlook CHAABI LLD"
            config={chaabiRecipients}
            onChange={(next) => {
              setChaabiRecipients(next);
              persistRepairSettings(
                next,
                wafaRecipients,
                mrougeRecipients,
                repairReminderTime,
                storageSubfolder,
                appPublicUrl
              );
            }}
          />

          <OwnerRecipientConfigCard
            ownerLabel="WAFA LLD"
            subtitle="Destinataires enregistrés pour le circuit WAFA LLD (indépendants de CHAABI LLD et SRM-FM (M-rouge))"
            config={wafaRecipients}
            onChange={(next) => {
              setWafaRecipients(next);
              persistRepairSettings(
                chaabiRecipients,
                next,
                mrougeRecipients,
                repairReminderTime,
                storageSubfolder,
                appPublicUrl
              );
            }}
          />

          <OwnerRecipientConfigCard
            ownerLabel="SRM-FM (M-rouge)"
            subtitle="Destinataires du service régional pour la transmission PDF de l’avis d’entretien et des 3 devis"
            config={mrougeRecipients}
            onChange={(next) => {
              setMrougeRecipients(next);
              persistRepairSettings(
                chaabiRecipients,
                wafaRecipients,
                next,
                repairReminderTime,
                storageSubfolder,
                appPublicUrl
              );
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Heure des rappels quotidiens (Réparations)
            </label>
            <input
              type="time"
              value={repairReminderTime}
              onChange={(e) => setRepairReminderTime(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Par défaut : 10:30 (Africa/Casablanca)
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Sous-dossier de stockage (data/)
            </label>
            <input
              type="text"
              value={storageSubfolder}
              onChange={(e) => setStorageSubfolder(e.target.value)}
              placeholder="bons-commande"
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {storageInfo && (
              <p className="text-[11px] text-slate-500 mt-1 font-mono-tabular">
                {storageInfo.resolvedDir} · {storageInfo.fileCount} fichier(s) ({formatBytes(storageInfo.totalBytes)})
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              URL publique des liens BC (optionnel)
            </label>
            <input
              type="url"
              value={appPublicUrl}
              onChange={(e) => setAppPublicUrl(e.target.value)}
              placeholder="Automatique selon l’adresse active"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Laissez vide pour utiliser automatiquement l’URL du serveur
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
          <button
            type="button"
            disabled={runningRepairCheck}
            onClick={async () => {
              setRunningRepairCheck(true);
              try {
                await onRunRepairSchedulerNow();
              } finally {
                setRunningRepairCheck(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-slate-500 ${runningRepairCheck ? 'animate-spin' : ''}`} />
            Vérifier les rappels réparations maintenant
          </button>

          <div className="flex items-center gap-3">
            {repairSaveMessage && (
              <span className="text-xs font-medium text-emerald-700">{repairSaveMessage}</span>
            )}
            <button
              type="submit"
              disabled={savingRepair}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingRepair ? 'Enregistrement...' : 'Enregistrer les paramètres réparation'}
            </button>
          </div>
        </div>
      </form>

      {/* Global Vehicle Form Fields Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ListPlus className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Champs et classement des fiches véhicules
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Ajoutez, modifiez, supprimez et glissez-déposez n&apos;importe quel champ pour définir l&apos;ordre exact du formulaire, du tableau et des imports/exports Excel.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono-tabular text-slate-500">
              {fieldDefinitions.length} champ(s)
            </span>
            <button
              type="button"
              onClick={() => setConfirmResetSchema((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Ordre par défaut
            </button>
          </div>
        </div>

        {confirmResetSchema && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-amber-900">
              Rétablir les 15 colonnes Excel d&apos;origine + 3 champs de suivi dans l&apos;ordre par défaut ?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetSchema(false)}
                className="px-2.5 py-1 bg-white border border-amber-300 rounded text-amber-900"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={fieldBusy}
                onClick={handleResetDefaultSchema}
                className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded"
              >
                Confirmer
              </button>
            </div>
          </div>
        )}

        {/* Add new global field */}
        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nom du nouveau champ
              </label>
              <input
                type="text"
                list="settings-custom-field-suggestions"
                value={newFieldName}
                onChange={(e) => {
                  setNewFieldName(e.target.value);
                  if (fieldError) setFieldError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddGlobalField();
                  }
                }}
                placeholder="ex : Assurance, Carte grise, Kilométrage..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <datalist id="settings-custom-field-suggestions">
                {FIELD_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Type de donnée
              </label>
              <select
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CUSTOM_FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {getCustomFieldTypeLabel(t)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Position
              </label>
              <select
                value={newFieldInsertPos}
                onChange={(e) => setNewFieldInsertPos(e.target.value)}
                className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="end">À la fin ({fieldDefinitions.length + 1})</option>
                <option value="start">Au début (1)</option>
                {fieldDefinitions.map((f, i) => (
                  <option key={f.id} value={`after:${f.id}`}>
                    Après #{i + 1} ({f.field_name})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                disabled={fieldBusy}
                onClick={handleAddGlobalField}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                Ajouter
              </button>
            </div>
          </div>

          {newFieldType === 'select' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Choix de la liste déroulante (séparés par des virgules)
              </label>
              <input
                type="text"
                value={newFieldOptions}
                onChange={(e) => setNewFieldOptions(e.target.value)}
                placeholder="ex : Bon état, Moyen, À réviser"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
        </div>

        {fieldError && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {fieldError}
          </div>
        )}
        {fieldSuccess && (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
            {fieldSuccess}
          </div>
        )}

        {loadingFields ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-12 bg-slate-100 rounded-lg" />
            <div className="h-12 bg-slate-100 rounded-lg" />
          </div>
        ) : fieldDefinitions.length === 0 ? (
          <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-500">
            Aucun champ configuré pour le moment.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {fieldDefinitions.map((def, idx) => {
              const isEditing = editingFieldId === def.id;
              const isConfirmDelete = confirmDeleteFieldId === def.id;
              const isDragging = draggedFieldId === def.id;
              const isDragOver = dragOverFieldId === def.id && draggedFieldId !== def.id;

              return (
                <div
                  key={def.id}
                  draggable={!isEditing}
                  onDragStart={() => setDraggedFieldId(def.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverFieldId !== def.id) setDragOverFieldId(def.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropField(def.id);
                  }}
                  onDragEnd={() => {
                    setDraggedFieldId(null);
                    setDragOverFieldId(null);
                  }}
                  className={`p-3.5 transition-colors ${
                    isDragging
                      ? 'opacity-50 bg-blue-50'
                      : isDragOver
                        ? 'bg-blue-50/70 border-t-2 border-t-blue-500'
                        : 'bg-white hover:bg-slate-50/60'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Nom du champ
                          </label>
                          <input
                            type="text"
                            value={editFieldName}
                            onChange={(e) => setEditFieldName(e.target.value)}
                            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Type
                          </label>
                          <select
                            value={editFieldType}
                            onChange={(e) => setEditFieldType(e.target.value as CustomFieldType)}
                            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            {CUSTOM_FIELD_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {getCustomFieldTypeLabel(t)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={fieldBusy}
                            onClick={() => handleSaveEditedField(def.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Valider
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFieldId(null);
                              setFieldError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {editFieldType === 'select' && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Choix (séparés par des virgules)
                          </label>
                          <input
                            type="text"
                            value={editFieldOptions}
                            onChange={(e) => setEditFieldOptions(e.target.value)}
                            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 shrink-0"
                          title="Glisser-déposer pour classer"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                        <span className="inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono-tabular font-semibold bg-slate-100 text-slate-700 rounded-md shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {def.field_name}
                            </span>
                            <span className="text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                              {getCustomFieldTypeLabel(def.field_type)}
                            </span>
                            {def.is_required && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                                <Lock className="w-3 h-3" />
                                Obligatoire
                              </span>
                            )}
                            <span className="text-[11px] font-mono-tabular text-slate-500">
                              {def.usage_count ?? 0} véhicule(s)
                            </span>
                          </div>
                          {def.field_type === 'select' && def.options.length > 0 && (
                            <div className="text-xs text-slate-500">
                              Options : {def.options.join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0 || fieldBusy}
                          onClick={() => handleMoveField(idx, -1)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded disabled:opacity-30"
                          title="Monter"
                          aria-label={`Monter ${def.field_name}`}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === fieldDefinitions.length - 1 || fieldBusy}
                          onClick={() => handleMoveField(idx, 1)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded disabled:opacity-30"
                          title="Descendre"
                          aria-label={`Descendre ${def.field_name}`}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldId(def.id);
                            setEditFieldName(def.field_name);
                            setEditFieldType(def.field_type);
                            setEditFieldOptions(def.options.join(', '));
                            setConfirmDeleteFieldId(null);
                            setFieldError(null);
                          }}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                          title="Modifier"
                          aria-label={`Modifier ${def.field_name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {!def.is_required && def.field_key !== '__sys_matricule' && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteFieldId(isConfirmDelete ? null : def.id)
                            }
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                            title="Supprimer"
                            aria-label={`Supprimer ${def.field_name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {isConfirmDelete && !isEditing && (
                    <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-red-50/70 rounded-lg p-3">
                      <span className="text-xs text-red-900">
                        Supprimer « {def.field_name} » du formulaire ?
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {!def.is_system && (def.usage_count ?? 0) > 0 && (
                          <button
                            type="button"
                            disabled={fieldBusy}
                            onClick={() => handleDeleteFieldDefinition(def.id, true)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                          >
                            Retirer du formulaire (garder valeurs)
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={fieldBusy}
                          onClick={() => handleDeleteFieldDefinition(def.id, false)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                        >
                          Supprimer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFieldId(null)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {hiddenSystemFields.length > 0 && (
          <div className="border border-dashed border-slate-300 rounded-xl p-4 space-y-2 bg-slate-50/60">
            <h3 className="text-xs font-semibold text-slate-700">
              Champs standards masqués (cliquer pour réactiver)
            </h3>
            <div className="flex flex-wrap gap-2">
              {hiddenSystemFields.map((hf) => (
                <button
                  key={hf.field_key}
                  type="button"
                  disabled={fieldBusy}
                  onClick={() => handleRestoreSystemField(hf.field_key)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {hf.field_name}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Backups & Excel Export */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Sauvegardes de la base de données et exportation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stockage persistant SQLite avec historique des sauvegardes automatiques et manuelles
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void downloadExcelEndpoint(
                  '/api/export-excel',
                  'visites_techniques.xlsx'
                );
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Upload className="w-4 h-4 text-slate-600" />
              Exporter Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              {creatingBackup ? 'Sauvegarde...' : 'Créer une sauvegarde'}
            </button>
          </div>
        </div>

        {backups.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Aucune sauvegarde enregistrée pour l’instant. Cliquez sur « Créer une sauvegarde » ou attendez la sauvegarde automatique de 23h55.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Fichier</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Véhicules</th>
                  <th className="py-3 px-4">Taille</th>
                  <th className="py-3 px-4 text-right">Télécharger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono-tabular text-slate-600 whitespace-nowrap">
                      {formatDateTimeFR(b.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-900">{b.filename}</td>
                    <td className="py-3 px-4 text-slate-700">{b.backup_type}</td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-700">{b.vehicle_count}</td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-600">
                      {formatBytes(b.size_bytes)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <a
                        href={`/api/backups/${encodeURIComponent(b.filename)}/download`}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger (.db)
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
