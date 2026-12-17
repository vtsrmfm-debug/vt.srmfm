import * as XLSX from 'xlsx';
import type {
  CustomFieldDefinition,
  CustomFieldType,
  SystemVehicleFieldName,
  VehicleCustomField,
  VehicleFormField,
} from '../types';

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

export const DEFAULT_VEHICLE_FORM_SCHEMA: Array<{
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

export interface ParsedVehicleImportRow {
  matricule: string;
  marque_modele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
  notes: string;
  customFields: Record<string, string>;
}

export interface ExcelParseResult {
  validRows: ParsedVehicleImportRow[];
  errors: Array<{ rowNumber: number; message: string }>;
  totalRows: number;
  detectedCustomColumns: Array<{ field_key: string; field_name: string }>;
}

export interface ExcelExportVehicleShape {
  matricule: string;
  marque_modele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
  notes: string;
  statusLabel?: string;
  custom_fields?: VehicleCustomField[];
}

export function normalizeFieldKeyCodec(name: string): string {
  const ascii = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || 'champ_personnalise';
}

function isValidYMDCodec(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

function formatDateFRCodec(ymd: string): string {
  if (!isValidYMDCodec(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function parseFlexibleDateCodec(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // Compensate SheetJS historical-LMT 23:59:xx offset by adding 5 minutes
    const rounded = new Date(val.getTime() + 5 * 60_000);
    const yy = rounded.getFullYear();
    const mm = String(rounded.getMonth() + 1).padStart(2, '0');
    const dd = String(rounded.getDate()).padStart(2, '0');
    const formatted = `${yy}-${mm}-${dd}`;
    return isValidYMDCodec(formatted) ? formatted : null;
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 1000 && val < 100000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86_400_000;
    const dt = new Date(utcMs);
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const formatted = `${yy}-${mm}-${dd}`;
    return isValidYMDCodec(formatted) ? formatted : null;
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // Numeric Excel serial passed as string
  if (/^\d{4,5}(\.\d+)?$/.test(raw)) {
    const serial = Number(raw);
    if (serial > 1000 && serial < 100000) {
      return parseFlexibleDateCodec(serial);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|T|\s)/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    return isValidYMDCodec(candidate) ? candidate : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (with optional time)
  const frMatch = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s.*)?$/);
  if (frMatch) {
    const candidate = `${frMatch[3]}-${frMatch[2].padStart(2, '0')}-${frMatch[1].padStart(2, '0')}`;
    return isValidYMDCodec(candidate) ? candidate : null;
  }

  // DD/MM/YY or DD-MM-YY
  const frShortMatch = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$/);
  if (frShortMatch) {
    const yearNum = Number(frShortMatch[3]);
    const fullYear = yearNum >= 70 ? 1900 + yearNum : 2000 + yearNum;
    const candidate = `${fullYear}-${frShortMatch[2].padStart(2, '0')}-${frShortMatch[1].padStart(2, '0')}`;
    return isValidYMDCodec(candidate) ? candidate : null;
  }

  // MM/YYYY or MM/YY (common for card expiry dates like Date d'exp -> last day of month)
  const monthYearMatch = raw.match(/^(\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (monthYearMatch) {
    const month = Number(monthYearMatch[1]);
    const rawYear = Number(monthYearMatch[2]);
    const fullYear = monthYearMatch[2].length === 2 ? 2000 + rawYear : rawYear;
    if (month >= 1 && month <= 12 && fullYear >= 1990 && fullYear <= 2099) {
      const lastDay = new Date(Date.UTC(fullYear, month, 0)).getUTCDate();
      const candidate = `${fullYear}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return isValidYMDCodec(candidate) ? candidate : null;
    }
  }

  return null;
}

export function normalizeExcelHeader(header: string): string {
  return String(header || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const EXACT_STANDARD_HEADERS = new Set([
  'matricule du vehicule',
  'matricule',
  'immatriculation',
  'plaque',
  'marque et modele',
  'marque modele',
  'vehicule',
  'proprietaire leasing',
  'proprietaire',
  'prestataire',
  'leasing',
  'loueur',
  'affectation',
  'site agence d affectation',
  'nom du conducteur',
  'conducteur',
  'chauffeur',
  'numero de telephone whatsapp du conducteur',
  'telephone whatsapp',
  'telephone',
  'date de la derniere visite technique',
  'date de la derniere vt',
  'derniere visite',
  'derniere vt',
  'date de la prochaine visite technique',
  'date de la prochaine vt',
  'prochaine visite',
  'prochaine vt',
  'observations',
  'statut',
]);

function resolveSystemFieldKey(
  normalizedHeader: string
): Exclude<keyof ParsedVehicleImportRow, 'customFields'> | null {
  if (
    normalizedHeader.includes('derniere vt') ||
    normalizedHeader.includes('derniere visite') ||
    normalizedHeader.includes('precedente')
  ) {
    return 'derniere_visite';
  }
  if (
    normalizedHeader.includes('prochaine vt') ||
    normalizedHeader.includes('prochaine visite') ||
    normalizedHeader.includes('echeance') ||
    normalizedHeader.includes('suivante')
  ) {
    return 'prochaine_visite';
  }
  if (
    normalizedHeader.includes('telephone') ||
    normalizedHeader.includes('whatsapp') ||
    normalizedHeader === 'tel' ||
    normalizedHeader.includes('gsm') ||
    normalizedHeader.includes('mobile')
  ) {
    return 'telephone';
  }
  if (
    normalizedHeader.includes('matricule') ||
    normalizedHeader.includes('immatriculation') ||
    normalizedHeader === 'plaque'
  ) {
    return 'matricule';
  }
  if (
    normalizedHeader.includes('marque') ||
    normalizedHeader.includes('modele') ||
    normalizedHeader === 'vehicule'
  ) {
    return 'marque_modele';
  }
  if (
    normalizedHeader.includes('proprietaire') ||
    normalizedHeader.includes('prestataire') ||
    normalizedHeader.includes('leasing') ||
    normalizedHeader.includes('loueur')
  ) {
    return 'proprietaire';
  }
  if (
    normalizedHeader.includes('affectation') ||
    normalizedHeader.includes('agence') ||
    normalizedHeader.includes('departement') ||
    normalizedHeader === 'site'
  ) {
    return 'affectation';
  }
  if (
    normalizedHeader.includes('conducteur') ||
    normalizedHeader.includes('chauffeur') ||
    normalizedHeader === 'nom'
  ) {
    return 'conducteur';
  }
  if (normalizedHeader === 'observations' || normalizedHeader === 'notes') {
    return 'notes';
  }
  return null;
}

function normalizeProprietaire(raw: unknown): string {
  const val = String(raw ?? '').trim().toUpperCase();
  if (!val) return '';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('ROUGE') || val.includes('SRM')) return 'SRM-FM (M-rouge)';
  return String(raw ?? '').trim();
}

function parseCustomFieldExcelValue(
  raw: unknown,
  def: CustomFieldDefinition
): { value: string; error?: string } {
  if (raw === null || raw === undefined) return { value: '' };
  if (raw instanceof Date) {
    const parsed = parseFlexibleDateCodec(raw);
    return { value: parsed ?? '' };
  }
  const str = String(raw).trim();
  if (!str) return { value: '' };

  if (def.field_type === 'date') {
    const parsed = parseFlexibleDateCodec(raw);
    if (!parsed) {
      return { value: '', error: `Date invalide pour « ${def.field_name} »` };
    }
    return { value: parsed };
  }

  if (def.field_type === 'number') {
    const cleaned = str.replace(/\s+/g, '').replace(',', '.');
    const num = Number(cleaned);
    if (!Number.isFinite(num)) {
      return { value: '', error: `Nombre invalide pour « ${def.field_name} »` };
    }
    return { value: String(num) };
  }

  if (def.field_type === 'boolean') {
    const lower = str.toLowerCase();
    if (lower === 'oui' || lower === 'true' || lower === '1' || lower === 'vrai') {
      return { value: 'true' };
    }
    if (lower === 'non' || lower === 'false' || lower === '0' || lower === 'faux') {
      return { value: 'false' };
    }
    return { value: '', error: `Valeur Oui/Non invalide pour « ${def.field_name} »` };
  }

  return { value: str };
}

function hasRawValue(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (raw instanceof Date) return !Number.isNaN(raw.getTime());
  return String(raw).trim() !== '';
}

function detectHeaderRowIndex(
  sheet: XLSX.WorkSheet,
  configuredNorms: Set<string>
): number {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });
  const limit = Math.min(matrix.length, 15);
  let bestIndex = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = Array.isArray(matrix[i]) ? matrix[i] : [];
    let score = 0;
    let hasMatriculeCol = false;
    for (const cell of row) {
      const norm = normalizeExcelHeader(String(cell ?? ''));
      if (!norm) continue;
      if (
        norm.includes('immatriculation') ||
        norm.includes('matricule') ||
        norm === 'plaque'
      ) {
        hasMatriculeCol = true;
        score += 5;
      } else if (configuredNorms.has(norm) || EXACT_STANDARD_HEADERS.has(norm)) {
        score += 2;
      } else if (resolveSystemFieldKey(norm)) {
        score += 1;
      }
    }
    if (hasMatriculeCol && score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}

export function parseVehiclesExcelBytes(
  data: Uint8Array | ArrayBuffer,
  formFieldsOrDefs: Array<CustomFieldDefinition | VehicleFormField> = []
): ExcelParseResult {
  const workbook = XLSX.read(data, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      validRows: [],
      errors: [{ rowNumber: 0, message: 'Le fichier Excel ne contient aucune feuille.' }],
      totalRows: 0,
      detectedCustomColumns: [],
    };
  }

  const sheet = workbook.Sheets[firstSheetName];

  const customByNorm = new Map<string, CustomFieldDefinition>();
  const customByKey = new Map<string, CustomFieldDefinition>();
  const systemFieldByNorm = new Map<string, SystemVehicleFieldName>();
  const configuredNorms = new Set<string>();

  for (const def of formFieldsOrDefs) {
    const norm = normalizeExcelHeader(def.field_name);
    if (norm) configuredNorms.add(norm);
    const sysField =
      ('system_field' in def && def.system_field) || SYSTEM_FIELD_MAP[def.field_key] || null;
    if (sysField) {
      systemFieldByNorm.set(norm, sysField);
    } else {
      customByNorm.set(norm, def);
      customByKey.set(def.field_key, def);
    }
  }

  const headerRowIndex = detectHeaderRowIndex(sheet, configuredNorms);
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
    range: headerRowIndex,
  });

  if (rawRows.length === 0) {
    return {
      validRows: [],
      errors: [{ rowNumber: 0, message: 'La feuille Excel est vide.' }],
      totalRows: 0,
      detectedCustomColumns: [],
    };
  }

  const detectedCustomMap = new Map<string, string>();
  const validRows: ParsedVehicleImportRow[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];

  rawRows.forEach((rawRow, index) => {
    const excelRowNum = headerRowIndex + index + 2;
    const mapped: Partial<
      Record<Exclude<keyof ParsedVehicleImportRow, 'customFields'>, unknown>
    > = {};
    const customFields: Record<string, string> = {};
    const rowFieldErrors: string[] = [];

    for (const [colName, colVal] of Object.entries(rawRow)) {
      const normCol = normalizeExcelHeader(colName);
      if (!normCol || normCol.startsWith('empty')) continue;

      // 1. Configured system field label
      const configuredSysField = systemFieldByNorm.get(normCol);
      if (configuredSysField && mapped[configuredSysField] === undefined) {
        mapped[configuredSysField] = colVal;
        continue;
      }

      // 2. Match configured custom field definitions (non-system)
      const strippedCol = normCol.replace(/ champ personnalise$/, '').trim();
      const matchedDef =
        customByNorm.get(normCol) ??
        customByNorm.get(strippedCol) ??
        customByKey.get(normalizeFieldKeyCodec(colName));

      if (matchedDef && !EXACT_STANDARD_HEADERS.has(normCol)) {
        detectedCustomMap.set(matchedDef.field_key, matchedDef.field_name);
        const parsedCustom = parseCustomFieldExcelValue(colVal, matchedDef);
        if (parsedCustom.error) {
          rowFieldErrors.push(parsedCustom.error);
        } else {
          customFields[matchedDef.field_key] = parsedCustom.value;
        }
        continue;
      }

      // 3. Standard system headers fallback
      const key = resolveSystemFieldKey(normCol);
      if (key && mapped[key] === undefined) {
        mapped[key] = colVal;
      } else if (matchedDef) {
        detectedCustomMap.set(matchedDef.field_key, matchedDef.field_name);
        const parsedCustom = parseCustomFieldExcelValue(colVal, matchedDef);
        if (parsedCustom.error) {
          rowFieldErrors.push(parsedCustom.error);
        } else {
          customFields[matchedDef.field_key] = parsedCustom.value;
        }
      }
    }

    const matricule = String(mapped.matricule ?? '').trim().toUpperCase();
    const marqueModele = String(mapped.marque_modele ?? '').trim();
    const proprietaire = normalizeProprietaire(mapped.proprietaire);
    const affectation = String(mapped.affectation ?? '').trim();
    const conducteur = String(mapped.conducteur ?? '').trim();
    const telephone = String(mapped.telephone ?? '').trim();
    const notes = String(mapped.notes ?? '').trim();

    const derniereProvided = hasRawValue(mapped.derniere_visite);
    const prochaineProvided = hasRawValue(mapped.prochaine_visite);
    const derniereVisite = derniereProvided ? parseFlexibleDateCodec(mapped.derniere_visite) : '';
    const prochaineVisite = prochaineProvided ? parseFlexibleDateCodec(mapped.prochaine_visite) : '';

    const hasAnyCustomValue = Object.values(customFields).some((v) => v !== '');
    if (!matricule && !marqueModele && !conducteur && !hasAnyCustomValue) {
      return;
    }

    if (!matricule) {
      rowFieldErrors.unshift('Immatriculation / Matricule manquant');
    }
    if (derniereProvided && !derniereVisite) {
      rowFieldErrors.push('Date de dernière visite invalide');
    }
    if (prochaineProvided && !prochaineVisite) {
      rowFieldErrors.push('Date de prochaine visite invalide');
    }

    if (rowFieldErrors.length > 0) {
      errors.push({
        rowNumber: excelRowNum,
        message: `Ligne ${excelRowNum} (${matricule || 'sans matricule'}) : ${rowFieldErrors.join(' ; ')}.`,
      });
      return;
    }

    validRows.push({
      matricule,
      marque_modele: marqueModele,
      proprietaire,
      affectation,
      conducteur,
      telephone,
      derniere_visite: derniereVisite || '',
      prochaine_visite: prochaineVisite || '',
      notes,
      customFields,
    });
  });

  return {
    validRows,
    errors,
    totalRows: rawRows.length,
    detectedCustomColumns: Array.from(detectedCustomMap.entries()).map(
      ([field_key, field_name]) => ({ field_key, field_name })
    ),
  };
}

function formatCustomFieldForExcel(
  value: string | undefined,
  type: CustomFieldType
): string | number {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (type === 'date') {
    return formatDateFRCodec(trimmed);
  }
  if (type === 'boolean') {
    const lower = trimmed.toLowerCase();
    if (lower === 'true' || lower === 'oui' || lower === '1') return 'Oui';
    if (lower === 'false' || lower === 'non' || lower === '0') return 'Non';
    return trimmed;
  }
  if (type === 'number') {
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : trimmed;
  }
  return trimmed;
}

function getSystemFieldExcelValue(
  v: ExcelExportVehicleShape,
  sysField: SystemVehicleFieldName
): string {
  switch (sysField) {
    case 'matricule':
      return v.matricule || '';
    case 'marque_modele':
      return v.marque_modele || '';
    case 'proprietaire':
      return v.proprietaire || '';
    case 'affectation':
      return v.affectation || '';
    case 'conducteur':
      return v.conducteur || '';
    case 'telephone':
      return v.telephone || '';
    case 'derniere_visite':
      return v.derniere_visite ? formatDateFRCodec(v.derniere_visite) : '';
    case 'prochaine_visite':
      return v.prochaine_visite ? formatDateFRCodec(v.prochaine_visite) : '';
    case 'notes':
      return v.notes || '';
  }
}

function resolveSchemaFields(
  formFields: Array<CustomFieldDefinition | VehicleFormField>
): VehicleFormField[] {
  if (formFields.length > 0) {
    return formFields.map((f, idx) => ({
      ...f,
      is_system: 'is_system' in f ? f.is_system : Boolean(SYSTEM_FIELD_MAP[f.field_key]),
      system_field:
        'system_field' in f
          ? f.system_field
          : SYSTEM_FIELD_MAP[f.field_key] ?? null,
      is_required:
        'is_required' in f
          ? Boolean(f.is_required)
          : SYSTEM_FIELD_MAP[f.field_key] === 'matricule',
      sort_order: f.sort_order ?? idx,
    }));
  }

  return DEFAULT_VEHICLE_FORM_SCHEMA.map((d, idx) => ({
    id: idx + 1,
    field_key: d.field_key,
    field_name: d.field_name,
    field_type: d.field_type,
    options: d.options,
    sort_order: idx,
    is_system: Boolean(SYSTEM_FIELD_MAP[d.field_key]),
    system_field: SYSTEM_FIELD_MAP[d.field_key] ?? null,
    is_required: SYSTEM_FIELD_MAP[d.field_key] === 'matricule',
  }));
}

export function buildVehiclesExcelBytes(
  vehicles: ExcelExportVehicleShape[],
  formFields: Array<CustomFieldDefinition | VehicleFormField> = []
): Uint8Array {
  const orderedFields = resolveSchemaFields(formFields);
  const usedHeaders = new Set<string>();
  const allocateHeader = (preferred: string): string => {
    const clean = preferred.trim() || 'Champ';
    if (!usedHeaders.has(clean.toLowerCase())) {
      usedHeaders.add(clean.toLowerCase());
      return clean;
    }
    const alt = `${clean} (supplémentaire)`;
    usedHeaders.add(alt.toLowerCase());
    return alt;
  };

  interface ExportCol {
    header: string;
    system_field: SystemVehicleFieldName | null;
    field_key: string;
    field_type: CustomFieldType;
  }

  const columns: ExportCol[] = [];
  const seenKeys = new Set<string>();

  for (const f of orderedFields) {
    if (seenKeys.has(f.field_key)) continue;
    seenKeys.add(f.field_key);
    columns.push({
      header: allocateHeader(f.field_name),
      system_field: f.system_field,
      field_key: f.field_key,
      field_type: f.field_type,
    });
  }

  for (const v of vehicles) {
    for (const cf of v.custom_fields ?? []) {
      if (seenKeys.has(cf.field_key)) continue;
      seenKeys.add(cf.field_key);
      columns.push({
        header: allocateHeader(cf.field_name),
        system_field: null,
        field_key: cf.field_key,
        field_type: cf.field_type,
      });
    }
  }

  const statusHeader = allocateHeader('Statut');
  const allHeaders = [...columns.map((c) => c.header), statusHeader];

  const rows = vehicles.map((v) => {
    const cfMap = new Map((v.custom_fields ?? []).map((cf) => [cf.field_key, cf]));
    const row: Record<string, string | number> = {};
    for (const col of columns) {
      if (col.system_field) {
        row[col.header] = getSystemFieldExcelValue(v, col.system_field);
      } else {
        const cf = cfMap.get(col.field_key);
        row[col.header] = formatCustomFieldForExcel(
          cf?.field_value,
          cf?.field_type ?? col.field_type
        );
      }
    }
    row[statusHeader] = v.statusLabel ?? '';
    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: allHeaders });
  worksheet['!cols'] = allHeaders.map((h) => ({
    wch: Math.min(36, Math.max(16, h.length + 4)),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Véhicules');
  const out = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

function getSampleValueForField(field: VehicleFormField, rowIndex: number): string {
  if (field.system_field) {
    switch (field.system_field) {
      case 'matricule':
        return rowIndex === 0 ? '12345-A-26' : '67890-B-1';
      case 'marque_modele':
        return rowIndex === 0 ? 'Dacia Dokker Van' : 'Renault Kangoo Express';
      case 'proprietaire':
        return rowIndex === 0 ? 'WAFA LLD' : 'CHAABI LLD';
      case 'affectation':
        return rowIndex === 0 ? 'Agence Casablanca' : 'Direction Technique Rabat';
      case 'conducteur':
        return rowIndex === 0 ? 'Karim Bennani' : 'Youssef El Amrani';
      case 'telephone':
        return rowIndex === 0 ? '0612345678' : '+212622334455';
      case 'derniere_visite':
        return rowIndex === 0 ? '15/06/2026' : '20/06/2026';
      case 'prochaine_visite':
        return rowIndex === 0 ? '15/12/2026' : '20/12/2026';
      case 'notes':
        return rowIndex === 0 ? 'RAS' : '';
    }
  }

  switch (field.field_key) {
    case 'sql':
      return rowIndex === 0 ? 'SQL-1042' : 'SQL-1043';
    case 'type_vehicule':
      return rowIndex === 0 ? 'Utilitaire' : 'Berline';
    case 'annee_mec':
      return rowIndex === 0 ? '2023' : '2024';
    case 'ref_marche':
      return rowIndex === 0 ? 'M-2023-04' : 'M-2024-11';
    case 'dt_deb_loc':
      return rowIndex === 0 ? '01/01/2024' : '15/03/2024';
    case 'd_fin_loc':
      return rowIndex === 0 ? '31/12/2027' : '14/03/2028';
    case 'n_carte':
      return rowIndex === 0 ? '601234567890' : '609876543210';
    case 'pin':
      return rowIndex === 0 ? '1234' : '5678';
    case 'date_d_exp':
      return rowIndex === 0 ? '31/12/2028' : '30/06/2029';
  }

  switch (field.field_type) {
    case 'date':
      return rowIndex === 0 ? '15/06/2026' : '20/09/2026';
    case 'number':
      return rowIndex === 0 ? '45000' : '78500';
    case 'phone':
      return rowIndex === 0 ? '0612345678' : '+212622334455';
    case 'boolean':
      return rowIndex === 0 ? 'Oui' : 'Non';
    case 'select':
      return field.options[rowIndex % Math.max(1, field.options.length)] || 'Option 1';
    default:
      return rowIndex === 0 ? 'Exemple 1' : 'Exemple 2';
  }
}

export function buildTemplateExcelBytes(
  formFields: Array<CustomFieldDefinition | VehicleFormField> = []
): Uint8Array {
  const orderedFields = resolveSchemaFields(formFields);
  const usedHeaders = new Set<string>();
  const headers: string[] = [];
  const sampleRows: Array<Record<string, string>> = [{}, {}];

  for (const field of orderedFields) {
    const clean = field.field_name.trim() || 'Champ';
    let header = clean;
    if (usedHeaders.has(clean.toLowerCase())) {
      header = `${clean} (2)`;
    }
    usedHeaders.add(header.toLowerCase());
    headers.push(header);
    sampleRows[0][header] = getSampleValueForField(field, 0);
    sampleRows[1][header] = getSampleValueForField(field, 1);
  }

  const worksheet = XLSX.utils.json_to_sheet(sampleRows, { header: headers });
  worksheet['!cols'] = headers.map((h) => ({
    wch: Math.min(36, Math.max(16, h.length + 4)),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Modèle Import');
  const out = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}
