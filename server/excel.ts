import * as XLSX from 'xlsx';
import { formatDateFR, parseFlexibleDate } from './utils.ts';
import type { VehicleRow } from './db.ts';

export interface ParsedVehicleImport {
  matricule: string;
  marque_modele: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
}

export interface ExcelParseResult {
  validRows: ParsedVehicleImport[];
  errors: Array<{ rowNumber: number; message: string }>;
  totalRows: number;
}

function normalizeHeader(header: string): string {
  return String(header || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function resolveFieldKey(normalizedHeader: string): keyof ParsedVehicleImport | null {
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
    normalizedHeader.includes('conducteur') ||
    normalizedHeader.includes('chauffeur') ||
    normalizedHeader.includes('nom')
  ) {
    return 'conducteur';
  }
  return null;
}

export function parseVehiclesExcelBuffer(buffer: Buffer): ExcelParseResult {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      validRows: [],
      errors: [{ rowNumber: 0, message: 'Le fichier Excel ne contient aucune feuille.' }],
      totalRows: 0,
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
    };
  }

  const validRows: ParsedVehicleImport[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];

  rawRows.forEach((rawRow, index) => {
    const excelRowNum = index + 2;
    const mapped: Partial<Record<keyof ParsedVehicleImport, unknown>> = {};

    for (const [colName, colVal] of Object.entries(rawRow)) {
      const key = resolveFieldKey(normalizeHeader(colName));
      if (key && mapped[key] === undefined) {
        mapped[key] = colVal;
      }
    }

    const matricule = String(mapped.matricule ?? '').trim().toUpperCase();
    const marqueModele = String(mapped.marque_modele ?? '').trim();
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

    if (missing.length > 0) {
      errors.push({
        rowNumber: excelRowNum,
        message: `Ligne ${excelRowNum} (${matricule || 'sans matricule'}) : champs invalides ou manquants (${missing.join(', ')}).`,
      });
      return;
    }

    validRows.push({
      matricule,
      marque_modele: marqueModele,
      conducteur,
      telephone,
      derniere_visite: derniereVisite!,
      prochaine_visite: prochaineVisite!,
    });
  });

  return {
    validRows,
    errors,
    totalRows: rawRows.length,
  };
}

export function buildVehiclesExcelBuffer(
  vehicles: Array<VehicleRow & { statusLabel?: string }>
): Buffer {
  const rows = vehicles.map((v) => ({
    'Matricule du véhicule': v.matricule,
    'Marque et modèle': v.marque_modele,
    'Nom du conducteur': v.conducteur,
    'Numéro de téléphone WhatsApp du conducteur': v.telephone,
    'Date de la dernière visite technique': formatDateFR(v.derniere_visite),
    'Date de la prochaine visite technique': formatDateFR(v.prochaine_visite),
    Statut: v.statusLabel ?? '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 22 },
    { wch: 26 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 24 },
    { wch: 26 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Véhicules');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildTemplateExcelBuffer(): Buffer {
  const sampleRows = [
    {
      'Matricule du véhicule': '12345-A-26',
      'Marque et modèle': 'Dacia Dokker Van',
      'Nom du conducteur': 'Karim Bennani',
      'Numéro de téléphone WhatsApp du conducteur': '0612345678',
      'Date de la dernière visite technique': '15/06/2026',
      'Date de la prochaine visite technique': '15/12/2026',
    },
    {
      'Matricule du véhicule': '67890-B-1',
      'Marque et modèle': 'Renault Kangoo Express',
      'Nom du conducteur': 'Youssef El Amrani',
      'Numéro de téléphone WhatsApp du conducteur': '+212622334455',
      'Date de la dernière visite technique': '20/06/2026',
      'Date de la prochaine visite technique': '20/12/2026',
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  worksheet['!cols'] = [
    { wch: 24 },
    { wch: 26 },
    { wch: 24 },
    { wch: 36 },
    { wch: 34 },
    { wch: 34 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Modèle Import');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
