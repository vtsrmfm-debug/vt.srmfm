import type { TriggerType, Vehicle } from '../types';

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
