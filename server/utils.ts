export type TriggerType = 'J_MINUS_7' | 'J_MINUS_3' | 'JOUR_J' | 'J_PLUS_1';

export type VehicleStatusCode =
  | 'UP_TO_DATE'
  | 'UPDATED'
  | 'DUE_7_DAYS'
  | 'DUE_3_DAYS'
  | 'DUE_TODAY'
  | 'PENDING_UPDATE';

export interface CasablancaTime {
  dateStr: string;
  timeStr: string;
  hour: number;
  minute: number;
  iso: string;
}

export function getCasablancaNow(referenceDate: Date = new Date()): CasablancaTime {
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

  const parts = formatter.formatToParts(referenceDate);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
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
  const timeStr = `${hh}:${mm}`;

  return {
    dateStr,
    timeStr,
    hour,
    minute,
    iso: `${dateStr}T${hh}:${mm}:${second}`,
  };
}

export function isValidYMD(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function diffDaysYMD(fromYMD: string, toYMD: string): number {
  const [fy, fm, fd] = fromYMD.split('-').map(Number);
  const [ty, tm, td] = toYMD.split('-').map(Number);
  const fromUTC = Date.UTC(fy, fm - 1, fd);
  const toUTC = Date.UTC(ty, tm - 1, td);
  return Math.round((toUTC - fromUTC) / 86_400_000);
}

export function addDaysYMD(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function calculateNextInspectionDate(
  derniereVisiteYMD: string,
  months: 6 | 12
): string | null {
  if (!isValidYMD(derniereVisiteYMD)) return null;
  const [y, m, d] = derniereVisiteYMD.split('-').map(Number);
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

export function formatDateFR(ymd: string): string {
  if (!isValidYMD(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function parseFlexibleDate(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const yy = val.getFullYear();
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    const formatted = `${yy}-${mm}-${dd}`;
    return isValidYMD(formatted) ? formatted : null;
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 1000 && val < 100000) {
    // Excel serial date (epoch 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86_400_000;
    const dt = new Date(utcMs);
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const formatted = `${yy}-${mm}-${dd}`;
    return isValidYMD(formatted) ? formatted : null;
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    return isValidYMD(candidate) ? candidate : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const frMatch = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (frMatch) {
    const candidate = `${frMatch[3]}-${frMatch[2].padStart(2, '0')}-${frMatch[1].padStart(2, '0')}`;
    return isValidYMD(candidate) ? candidate : null;
  }

  return null;
}

export function normalizeWhatsAppPhone(phone: string, defaultCountryCode = '212'): string {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = `${defaultCountryCode}${digits.slice(1)}`;
  }
  return digits;
}

export function buildWhatsAppMessage(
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

export function buildWhatsAppUrl(
  phone: string,
  message: string,
  defaultCountryCode = '212'
): string {
  const digits = normalizeWhatsAppPhone(phone, defaultCountryCode);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function computeVehicleStatus(
  prochaineVisiteYMD: string,
  todayYMD: string,
  updatedDatesAt: string | null,
  updatedBadgeDays = 7
): {
  statusCode: VehicleStatusCode;
  statusLabel: string;
  color: 'green' | 'orange' | 'red' | 'blue';
  daysRemaining: number;
} {
  const daysRemaining = diffDaysYMD(todayYMD, prochaineVisiteYMD);

  if (daysRemaining < 0) {
    return {
      statusCode: 'PENDING_UPDATE',
      statusLabel: 'En attente de mise à jour',
      color: 'red',
      daysRemaining,
    };
  }
  if (daysRemaining === 0) {
    return {
      statusCode: 'DUE_TODAY',
      statusLabel: "Échéance aujourd'hui",
      color: 'red',
      daysRemaining,
    };
  }
  if (daysRemaining <= 3) {
    return {
      statusCode: 'DUE_3_DAYS',
      statusLabel: `Dans ${daysRemaining} jour${daysRemaining > 1 ? 's' : ''}`,
      color: 'orange',
      daysRemaining,
    };
  }
  if (daysRemaining <= 7) {
    return {
      statusCode: 'DUE_7_DAYS',
      statusLabel: `Dans ${daysRemaining} jours`,
      color: 'orange',
      daysRemaining,
    };
  }

  if (updatedDatesAt) {
    const updatedDateYMD = updatedDatesAt.slice(0, 10);
    if (isValidYMD(updatedDateYMD)) {
      const daysSinceUpdate = diffDaysYMD(updatedDateYMD, todayYMD);
      if (daysSinceUpdate >= 0 && daysSinceUpdate <= updatedBadgeDays) {
        return {
          statusCode: 'UPDATED',
          statusLabel: 'Informations mises à jour',
          color: 'blue',
          daysRemaining,
        };
      }
    }
  }

  return {
    statusCode: 'UP_TO_DATE',
    statusLabel: 'À jour',
    color: 'green',
    daysRemaining,
  };
}
