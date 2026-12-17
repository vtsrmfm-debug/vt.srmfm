import type {
  CustomFieldType,
  RepairStatusCode,
  TriggerType,
  Vehicle,
  VehicleCustomField,
} from '../types';

export function formatDateFR(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  const match = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(ymd);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatDateTimeFR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return formatDateFR(iso);
  return `${match[3]}/${match[2]}/${match[1]} à ${match[4]}:${match[5]}`;
}

export function calculateNextInspectionDate(
  derniereVisiteYMD: string,
  months: 6 | 12
): string {
  const match = String(derniereVisiteYMD).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = totalMonths % 12;
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth0 + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  const dt = new Date(Date.UTC(targetYear, targetMonth0, clampedDay - 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getTriggerLabel(triggerType: TriggerType): string {
  switch (triggerType) {
    case 'J_MINUS_7':
      return 'Rappel avant échéance (7 jours)';
    case 'J_MINUS_3':
      return 'Rappel avant échéance (3 jours)';
    case 'JOUR_J':
      return 'Visite technique prévue ce jour';
    case 'J_PLUS_1':
      return 'Mise à jour des informations du véhicule';
  }
}

export function getStatusTextClass(color: Vehicle['color']): string {
  switch (color) {
    case 'green':
      return 'text-emerald-700';
    case 'orange':
      return 'text-amber-700';
    case 'red':
      return 'text-red-700';
    case 'blue':
      return 'text-blue-700';
  }
}

export function getStatusDotBgClass(color: Vehicle['color']): string {
  switch (color) {
    case 'green':
      return 'bg-emerald-600';
    case 'orange':
      return 'bg-amber-600';
    case 'red':
      return 'bg-red-600';
    case 'blue':
      return 'bg-blue-600';
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function formatKilometrageFR(km: number | null | undefined): string {
  if (km === null || km === undefined) return '—';
  const num = Number(km);
  if (!Number.isFinite(num)) return String(km);
  return `${Math.round(num).toLocaleString('fr-FR')} km`;
}

export function parseEmailListClient(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v || '').trim()).filter(Boolean);
      }
    } catch {
      // fall through
    }
  }
  return trimmed
    .split(/[\s,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

export function parseRecipientConfigClient(
  rawJson: string | undefined,
  legacyRaw?: string
): { to: string[]; cc: string[]; bcc: string[] } {
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        const to = Array.isArray(parsed.to) ? parsed.to.map(String).filter(Boolean) : [];
        const cc = Array.isArray(parsed.cc) ? parsed.cc.map(String).filter(Boolean) : [];
        const bcc = Array.isArray(parsed.bcc) ? parsed.bcc.map(String).filter(Boolean) : [];
        if (to.length > 0 || cc.length > 0 || bcc.length > 0) {
          return { to, cc, bcc };
        }
      }
    } catch {
      // fall through
    }
  }
  return {
    to: parseEmailListClient(legacyRaw),
    cc: [],
    bcc: [],
  };
}

export function isTireChangeInterventionClient(nature: string): boolean {
  const norm = String(nature || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm === 'changement de pneus';
}

export function getRepairStatusBadgeClasses(status: RepairStatusCode): {
  bg: string;
  text: string;
  dot: string;
  label: string;
} {
  switch (status) {
    case 'DEMANDE_ENREGISTREE':
      return {
        bg: 'bg-slate-100 border-slate-300',
        text: 'text-slate-800',
        dot: 'bg-slate-500',
        label: 'Demande enregistrée',
      };
    case 'DEMANDE_TRANSMISE':
      return {
        bg: 'bg-blue-50 border-blue-200',
        text: 'text-blue-800',
        dot: 'bg-blue-600',
        label: 'Demande transmise',
      };
    case 'EN_ATTENTE_BC':
      return {
        bg: 'bg-amber-50 border-amber-200',
        text: 'text-amber-800',
        dot: 'bg-amber-500',
        label: 'En attente du bon de commande',
      };
    case 'RAPPEL_ENVOYE':
      return {
        bg: 'bg-amber-50 border-amber-300',
        text: 'text-amber-900',
        dot: 'bg-amber-600',
        label: 'Rappel envoyé',
      };
    case 'BC_RECU':
      return {
        bg: 'bg-blue-50 border-blue-200',
        text: 'text-blue-800',
        dot: 'bg-blue-600',
        label: 'Bon de commande reçu',
      };
    case 'CONDUCTEUR_A_INFORMER':
    case 'WHATSAPP_A_ENVOYER':
      return {
        bg: 'bg-orange-50 border-orange-200',
        text: 'text-orange-800',
        dot: 'bg-orange-500',
        label: 'Conducteur à informer',
      };
    case 'CONDUCTEUR_INFORME':
    case 'ORIENTE_PRESTATAIRE':
      return {
        bg: 'bg-emerald-50 border-emerald-200',
        text: 'text-emerald-800',
        dot: 'bg-emerald-600',
        label: 'Conducteur informé',
      };
    case 'PRESTATAIRE_RENSEIGNE':
      return {
        bg: 'bg-indigo-50 border-indigo-200',
        text: 'text-indigo-800',
        dot: 'bg-indigo-600',
        label: 'Prestataire renseigné',
      };
    case 'DESCRIPTION_ENREGISTREE':
      return {
        bg: 'bg-sky-50 border-sky-200',
        text: 'text-sky-800',
        dot: 'bg-sky-600',
        label: 'Description des interventions enregistrée',
      };
    case 'DEVIS_EN_COURS':
      return {
        bg: 'bg-violet-50 border-violet-200',
        text: 'text-violet-800',
        dot: 'bg-violet-600',
        label: 'Devis en cours de remplissage',
      };
    case 'AVIS_ETABLI':
      return {
        bg: 'bg-blue-50 border-blue-200',
        text: 'text-blue-800',
        dot: 'bg-blue-600',
        label: "Avis d'entretien établi",
      };
    case 'AVIS_TRANSMIS':
      return {
        bg: 'bg-indigo-50 border-indigo-200',
        text: 'text-indigo-800',
        dot: 'bg-indigo-600',
        label: 'Avis transmis au service régional',
      };
    case 'EN_ATTENTE_OT':
      return {
        bg: 'bg-amber-50 border-amber-200',
        text: 'text-amber-800',
        dot: 'bg-amber-500',
        label: "En attente de l'OT",
      };
    case 'OT_RECU':
      return {
        bg: 'bg-blue-50 border-blue-200',
        text: 'text-blue-800',
        dot: 'bg-blue-600',
        label: 'OT reçu',
      };
    case 'REPARATION_EN_COURS':
      return {
        bg: 'bg-emerald-50 border-emerald-200',
        text: 'text-emerald-800',
        dot: 'bg-emerald-600',
        label: 'Réparation en cours',
      };
    case 'CLOTUREE':
      return {
        bg: 'bg-slate-100 border-slate-200',
        text: 'text-slate-700',
        dot: 'bg-slate-500',
        label: 'Procédure clôturée',
      };
  }
}

export function getCustomFieldTypeLabel(type: CustomFieldType): string {
  switch (type) {
    case 'text':
      return 'Texte';
    case 'number':
      return 'Nombre';
    case 'date':
      return 'Date';
    case 'phone':
      return 'Téléphone';
    case 'select':
      return 'Liste déroulante';
    case 'boolean':
      return 'Oui / Non';
  }
}

export function formatCustomFieldValue(field: VehicleCustomField): string {
  const val = String(field.field_value ?? '').trim();
  if (!val) return 'Non renseigné';
  if (field.field_type === 'date') {
    return formatDateFR(val);
  }
  if (field.field_type === 'number') {
    const num = Number(val);
    return Number.isFinite(num) ? num.toLocaleString('fr-FR') : val;
  }
  if (field.field_type === 'boolean') {
    const lower = val.toLowerCase();
    if (lower === 'true' || lower === 'oui' || lower === '1') return 'Oui';
    if (lower === 'false' || lower === 'non' || lower === '0') return 'Non';
  }
  return val;
}

export async function downloadExcelEndpoint(
  url: string,
  fallbackFilename: string
): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Téléchargement impossible (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export const SRM_FM_OWNER_LABEL = 'SRM-FM (M-rouge)';

export type CanonicalOwner = 'CHAABI LLD' | 'WAFA LLD' | 'SRM-FM (M-rouge)';

export function normalizeOwnerLabel(raw: string | undefined | null): CanonicalOwner | '' {
  const val = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (!val) return '';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val.includes('ROUGE') || val.includes('SRM')) return SRM_FM_OWNER_LABEL;
  return '';
}

export function isSrmFmOwner(raw: string | undefined | null): boolean {
  return normalizeOwnerLabel(raw) === SRM_FM_OWNER_LABEL;
}


