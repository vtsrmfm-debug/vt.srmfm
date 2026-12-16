import * as XLSX from 'xlsx';
import {
  DEFAULT_VEHICLE_FORM_SCHEMA,
  SYSTEM_FIELD_MAP,
  normalizeCustomFieldKey,
  type CustomFieldDefinitionDTO,
  type CustomFieldType,
  type SystemVehicleFieldName,
  type VehicleCustomFieldDTO,
  type VehicleFormFieldDTO,
  type VehicleRow,
} from './db.ts';
import { formatDateFR, parseFlexibleDate } from './utils.ts';

export interface ParsedVehicleImport {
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
  validRows: ParsedVehicleImport[];
  errors: Array<{ rowNumber: number; message: string }>;
  totalRows: number;
  detectedCustomColumns: Array<{ field_key: string; field_name: string }>;
}

function normalizeHeader(header: string): string {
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

function resolveFieldKey(
  normalizedHeader: string
): Exclude<keyof ParsedVehicleImport, 'customFields'> | null {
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
  if (val.includes('ROUGE')) return 'M-ROUGE';
  return String(raw ?? '').trim();
}

function parseCustomFieldExcelValue(
  raw: unknown,
  def: CustomFieldDefinitionDTO
): { value: string; error?: string } {
  if (raw === null || raw === undefined) return { value: '' };
  if (raw instanceof Date) {
    const parsed = parseFlexibleDate(raw);
    return { value: parsed ?? '' };
  }
  const str = String(raw).trim();
  if (!str) return { value: '' };

  if (def.field_type === 'date') {
    const parsed = parseFlexibleDate(raw);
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

export function parseVehiclesExcelBuffer(
  buffer: Buffer,
  formFieldsOrDefs: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): ExcelParseResult {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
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
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    return {
      validRows: [],
      errors: [{ rowNumber: 0, message: 'La feuille Excel est vide.' }],
      totalRows: 0,
      detectedCustomColumns: [],
    };
  }

  // Separate custom fields from system-mapped fields
  const customByNorm = new Map<string, CustomFieldDefinitionDTO>();
  const customByKey = new Map<string, CustomFieldDefinitionDTO>();
  const systemFieldByNorm = new Map<string, SystemVehicleFieldName>();

  for (const def of formFieldsOrDefs) {
    const sysField =
      ('system_field' in def && def.system_field) || SYSTEM_FIELD_MAP[def.field_key] || null;
    if (sysField) {
      systemFieldByNorm.set(normalizeHeader(def.field_name), sysField);
    } else {
      customByNorm.set(normalizeHeader(def.field_name), def);
      customByKey.set(def.field_key, def);
    }
  }

  const detectedCustomMap = new Map<string, string>();
  const validRows: ParsedVehicleImport[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];

  rawRows.forEach((rawRow, index) => {
    const excelRowNum = index + 2;
    const mapped: Partial<
      Record<Exclude<keyof ParsedVehicleImport, 'customFields'>, unknown>
    > = {};
    const customFields: Record<string, string> = {};
    const rowFieldErrors: string[] = [];

    for (const [colName, colVal] of Object.entries(rawRow)) {
      const normCol = normalizeHeader(colName);
      if (!normCol) continue;

      // 1. Exact configured system field label (supports renamed system fields!)
      const configuredSysField = systemFieldByNorm.get(normCol);
      if (configuredSysField && mapped[configuredSysField] === undefined) {
        mapped[configuredSysField] = colVal;
        continue;
      }

      // 2. Match custom field definitions (non-system) unless standard header takes precedence
      const strippedCol = normCol.replace(/ champ personnalise$/, '').trim();
      const matchedDef =
        customByNorm.get(normCol) ??
        customByNorm.get(strippedCol) ??
        customByKey.get(normalizeCustomFieldKey(colName));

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
      const key = resolveFieldKey(normCol);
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
    const derniereVisite = derniereProvided ? parseFlexibleDate(mapped.derniere_visite) : '';
    const prochaineVisite = prochaineProvided ? parseFlexibleDate(mapped.prochaine_visite) : '';

    const hasAnyCustomValue = Object.values(customFields).some((v) => v !== '');
    if (!matricule && !marqueModele && !conducteur && !hasAnyCustomValue) {
      return; // ignore blank lines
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
    return formatDateFR(trimmed);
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
  v: VehicleRow,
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
      return v.derniere_visite ? formatDateFR(v.derniere_visite) : '';
    case 'prochaine_visite':
      return v.prochaine_visite ? formatDateFR(v.prochaine_visite) : '';
    case 'notes':
      return v.notes || '';
  }
}

function resolveSchemaFields(
  formFields: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO>
): VehicleFormFieldDTO[] {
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

export function buildVehiclesExcelBuffer(
  vehicles: Array<
    VehicleRow & { statusLabel?: string; custom_fields?: VehicleCustomFieldDTO[] }
  >,
  formFields: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): Buffer {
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

  // Ensure any vehicle-specific extra custom field not in global schema is preserved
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
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function getSampleValueForField(
  field: VehicleFormFieldDTO,
  rowIndex: number
): string {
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

export function buildTemplateExcelBuffer(
  formFields: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): Buffer {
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
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
