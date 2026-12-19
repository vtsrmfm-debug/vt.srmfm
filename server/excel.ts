import * as XLSX from 'xlsx';
import {
  normalizeCustomFieldKey,
  type CustomFieldDefinitionDTO,
  type CustomFieldType,
  type VehicleCustomFieldDTO,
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
  'leasing',
  'loueur',
  'affectation',
  'nom du conducteur',
  'conducteur',
  'chauffeur',
  'numero de telephone whatsapp du conducteur',
  'telephone',
  'date de la derniere visite technique',
  'derniere visite',
  'date de la prochaine visite technique',
  'prochaine visite',
  'statut',
]);

function resolveFieldKey(
  normalizedHeader: string
): Exclude<keyof ParsedVehicleImport, 'customFields'> | null {
  if (
    normalizedHeader.includes('derniere') ||
    normalizedHeader.includes('precedente')
  ) {
    return 'derniere_visite';
  }
  if (
    normalizedHeader.includes('prochaine') ||
    normalizedHeader.includes('echeance') ||
    normalizedHeader.includes('suivante')
  ) {
    return 'prochaine_visite';
  }
  if (
    normalizedHeader.includes('telephone') ||
    normalizedHeader.includes('whatsapp') ||
    normalizedHeader.includes('tel') ||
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
    normalizedHeader.includes('leasing') ||
    normalizedHeader.includes('loueur') ||
    normalizedHeader.includes('societe')
  ) {
    return 'proprietaire';
  }
  if (
    normalizedHeader.includes('affectation') ||
    normalizedHeader.includes('service') ||
    normalizedHeader.includes('departement') ||
    normalizedHeader.includes('site')
  ) {
    return 'affectation';
  }
  if (
    normalizedHeader.includes('conducteur') ||
    normalizedHeader.includes('chauffeur') ||
    normalizedHeader.includes('nom')
  ) {
    return 'conducteur';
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

export function parseVehiclesExcelBuffer(
  buffer: Buffer,
  customDefinitions: CustomFieldDefinitionDTO[] = []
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

  // Index official custom field definitions by normalized name & field_key
  const customByNorm = new Map<string, CustomFieldDefinitionDTO>();
  const customByKey = new Map<string, CustomFieldDefinitionDTO>();
  for (const def of customDefinitions) {
    customByNorm.set(normalizeHeader(def.field_name), def);
    customByKey.set(def.field_key, def);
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

      // Match custom field definitions first unless it's an exact standard export/import header
      const strippedCol = normCol.replace(/ champ personnalise$/, '').trim();
      const matchedDef =
        !EXACT_STANDARD_HEADERS.has(normCol)
          ? customByNorm.get(normCol) ??
            customByNorm.get(strippedCol) ??
            customByKey.get(normalizeCustomFieldKey(colName))
          : customByNorm.get(normCol) && normCol !== 'affectation' && normCol !== 'statut'
            ? customByNorm.get(normCol)
            : undefined;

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
    const derniereVisite = parseFlexibleDate(mapped.derniere_visite);
    const prochaineVisite = parseFlexibleDate(mapped.prochaine_visite);

    if (!matricule && !marqueModele && !conducteur) {
      return; // ignore trailing blank lines
    }

    const missing: string[] = [];
    if (!matricule) missing.push('Matricule');
    if (!marqueModele) missing.push('Marque et modèle');
    if (!conducteur) missing.push('Conducteur');
    if (!telephone) missing.push('Téléphone WhatsApp');
    if (!derniereVisite) missing.push('Date de dernière visite valide');
    if (!prochaineVisite) missing.push('Date de prochaine visite valide');

    if (missing.length > 0 || rowFieldErrors.length > 0) {
      const reasons = [
        ...(missing.length > 0 ? [`champs invalides ou manquants (${missing.join(', ')})`] : []),
        ...rowFieldErrors,
      ];
      errors.push({
        rowNumber: excelRowNum,
        message: `Ligne ${excelRowNum} (${matricule || 'sans matricule'}) : ${reasons.join(' ; ')}.`,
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
      derniere_visite: derniereVisite!,
      prochaine_visite: prochaineVisite!,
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

interface ExportCustomColumn {
  field_key: string;
  header: string;
  field_type: CustomFieldType;
}

function buildOfficialExportColumns(
  baseHeaders: string[],
  customDefinitions: CustomFieldDefinitionDTO[],
  vehicles: Array<{ custom_fields?: VehicleCustomFieldDTO[] }> = []
): ExportCustomColumn[] {
  const usedHeaders = new Set(baseHeaders.map((h) => h.toLowerCase()));
  const seenKeys = new Set<string>();
  const columns: ExportCustomColumn[] = [];

  const allocateHeader = (preferredName: string): string => {
    const clean = preferredName.trim() || 'Champ personnalisé';
    if (!usedHeaders.has(clean.toLowerCase())) {
      usedHeaders.add(clean.toLowerCase());
      return clean;
    }
    const disambiguated = `${clean} (champ personnalisé)`;
    usedHeaders.add(disambiguated.toLowerCase());
    return disambiguated;
  };

  for (const def of customDefinitions) {
    if (seenKeys.has(def.field_key)) continue;
    seenKeys.add(def.field_key);
    columns.push({
      field_key: def.field_key,
      header: allocateHeader(def.field_name),
      field_type: def.field_type,
    });
  }

  // Also include any per-vehicle custom field keys not in global definitions so no data is ever lost
  for (const v of vehicles) {
    for (const cf of v.custom_fields ?? []) {
      if (seenKeys.has(cf.field_key)) continue;
      seenKeys.add(cf.field_key);
      columns.push({
        field_key: cf.field_key,
        header: allocateHeader(cf.field_name),
        field_type: cf.field_type,
      });
    }
  }

  return columns;
}

export function buildVehiclesExcelBuffer(
  vehicles: Array<
    VehicleRow & { statusLabel?: string; custom_fields?: VehicleCustomFieldDTO[] }
  >,
  customDefinitions: CustomFieldDefinitionDTO[] = []
): Buffer {
  const baseHeaders = [
    'Matricule du véhicule',
    'Marque et modèle',
    'Propriétaire / Leasing',
    'Affectation',
    'Nom du conducteur',
    'Numéro de téléphone WhatsApp du conducteur',
    'Date de la dernière visite technique',
    'Date de la prochaine visite technique',
    'Statut',
  ];

  const customColumns = buildOfficialExportColumns(
    baseHeaders,
    customDefinitions,
    vehicles
  );
  const allHeaders = [...baseHeaders, ...customColumns.map((c) => c.header)];

  const rows = vehicles.map((v) => {
    const cfMap = new Map((v.custom_fields ?? []).map((cf) => [cf.field_key, cf]));
    const row: Record<string, string | number> = {
      'Matricule du véhicule': v.matricule,
      'Marque et modèle': v.marque_modele,
      'Propriétaire / Leasing': v.proprietaire || '',
      Affectation: v.affectation || '',
      'Nom du conducteur': v.conducteur,
      'Numéro de téléphone WhatsApp du conducteur': v.telephone,
      'Date de la dernière visite technique': formatDateFR(v.derniere_visite),
      'Date de la prochaine visite technique': formatDateFR(v.prochaine_visite),
      Statut: v.statusLabel ?? '',
    };

    for (const col of customColumns) {
      const cf = cfMap.get(col.field_key);
      row[col.header] = formatCustomFieldForExcel(cf?.field_value, cf?.field_type ?? col.field_type);
    }

    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: allHeaders });
  worksheet['!cols'] = [
    { wch: 22 },
    { wch: 26 },
    { wch: 18 },
    { wch: 22 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 24 },
    { wch: 26 },
    ...customColumns.map((col) => ({
      wch: Math.min(36, Math.max(18, col.header.length + 4)),
    })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Véhicules');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function getSampleCustomFieldValue(
  def: CustomFieldDefinitionDTO,
  rowIndex: number
): string {
  switch (def.field_type) {
    case 'date':
      return rowIndex === 0 ? '15/06/2026' : '20/09/2026';
    case 'number':
      return rowIndex === 0 ? '45000' : '78500';
    case 'phone':
      return rowIndex === 0 ? '0612345678' : '+212622334455';
    case 'boolean':
      return rowIndex === 0 ? 'Oui' : 'Non';
    case 'select':
      return def.options[rowIndex % Math.max(1, def.options.length)] || 'Option 1';
    default:
      return rowIndex === 0 ? 'Exemple 1' : 'Exemple 2';
  }
}

export function buildTemplateExcelBuffer(
  customDefinitions: CustomFieldDefinitionDTO[] = []
): Buffer {
  const baseHeaders = [
    'Matricule du véhicule',
    'Marque et modèle',
    'Propriétaire / Leasing',
    'Affectation',
    'Nom du conducteur',
    'Numéro de téléphone WhatsApp du conducteur',
    'Date de la dernière visite technique',
    'Date de la prochaine visite technique',
  ];

  const customColumns = buildOfficialExportColumns(baseHeaders, customDefinitions);
  const defByKey = new Map(customDefinitions.map((d) => [d.field_key, d]));
  const allHeaders = [...baseHeaders, ...customColumns.map((c) => c.header)];

  const rawSamples: Array<Record<string, string>> = [
    {
      'Matricule du véhicule': '12345-A-26',
      'Marque et modèle': 'Dacia Dokker Van',
      'Propriétaire / Leasing': 'WAFA LLD',
      Affectation: 'Agence Casablanca',
      'Nom du conducteur': 'Karim Bennani',
      'Numéro de téléphone WhatsApp du conducteur': '0612345678',
      'Date de la dernière visite technique': '15/06/2026',
      'Date de la prochaine visite technique': '15/12/2026',
    },
    {
      'Matricule du véhicule': '67890-B-1',
      'Marque et modèle': 'Renault Kangoo Express',
      'Propriétaire / Leasing': 'CHAABI LLD',
      Affectation: 'Direction Technique Rabat',
      'Nom du conducteur': 'Youssef El Amrani',
      'Numéro de téléphone WhatsApp du conducteur': '+212622334455',
      'Date de la dernière visite technique': '20/06/2026',
      'Date de la prochaine visite technique': '20/12/2026',
    },
  ];

  const sampleRows = rawSamples.map((baseRow, idx) => {
    const row: Record<string, string> = { ...baseRow };
    for (const col of customColumns) {
      const def = defByKey.get(col.field_key);
      row[col.header] = def ? getSampleCustomFieldValue(def, idx) : '';
    }
    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(sampleRows, { header: allHeaders });
  worksheet['!cols'] = [
    { wch: 24 },
    { wch: 26 },
    { wch: 22 },
    { wch: 24 },
    { wch: 24 },
    { wch: 36 },
    { wch: 34 },
    { wch: 34 },
    ...customColumns.map((col) => ({
      wch: Math.min(36, Math.max(18, col.header.length + 4)),
    })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Modèle Import');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
