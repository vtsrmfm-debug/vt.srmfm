import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import type { VehicleFormField } from '../types';
import { downloadExcelEndpoint, formatDateFR } from '../utils/format';

interface ParsedRow {
  matricule: string;
  marque_modele: string;
  proprietaire?: string;
  affectation?: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
  notes?: string;
  customFields?: Record<string, string>;
}

interface ExcelImportModalProps {
  open: boolean;
  formFields?: VehicleFormField[];
  onClose: () => void;
  onImported: () => void;
}

function getPreviewCellValue(row: ParsedRow, field: VehicleFormField): string {
  if (field.is_system && field.system_field) {
    const raw = String(row[field.system_field] ?? '').trim();
    if (!raw) return '—';
    return field.field_type === 'date' ? formatDateFR(raw) : raw;
  }
  const rawVal = String(row.customFields?.[field.field_key] ?? '').trim();
  if (!rawVal) return '—';
  if (field.field_type === 'date') return formatDateFR(rawVal);
  if (field.field_type === 'boolean') return rawVal === 'true' ? 'Oui' : 'Non';
  return rawVal;
}

export function ExcelImportModal({
  open,
  formFields: propFormFields,
  onClose,
  onImported,
}: ExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [activeFields, setActiveFields] = useState<VehicleFormField[]>(propFormFields ?? []);
  const [previewData, setPreviewData] = useState<{
    validRows: ParsedRow[];
    errors: Array<{ rowNumber: number; message: string }>;
    totalRows: number;
    detectedCustomColumns?: Array<{ field_key: string; field_name: string }>;
  } | null>(null);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    updated: number;
    totalValid: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (propFormFields && propFormFields.length > 0) {
      setActiveFields(propFormFields);
    }
    fetch('/api/vehicle-form-fields')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.fields)) setActiveFields(data.fields);
      })
      .catch(() => {});
  }, [open, propFormFields]);

  if (!open) return null;

  const resetState = () => {
    setSelectedFile(null);
    setPreviewData(null);
    setImportResult(null);
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setImportResult(null);
    setErrorMsg(null);
    setPreviewing(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/import-excel?mode=preview', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Impossible de lire le fichier Excel.');
        setPreviewData(null);
        return;
      }
      if (!data || !Array.isArray(data.validRows) || !Array.isArray(data.errors)) {
        setErrorMsg(
          'Réponse invalide lors de la lecture du fichier Excel. Veuillez réessayer.'
        );
        setPreviewData(null);
        return;
      }
      setPreviewData({
        validRows: data.validRows,
        errors: data.errors,
        totalRows: Number(data.totalRows ?? data.validRows.length),
        detectedCustomColumns: Array.isArray(data.detectedCustomColumns)
          ? data.detectedCustomColumns
          : [],
      });
    } catch {
      setErrorMsg('Erreur lors de l’analyse du fichier Excel.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommitImport = async () => {
    if (!selectedFile) return;
    setCommitting(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await fetch('/api/import-excel?mode=commit', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Erreur lors de l’importation.');
        return;
      }
      setImportResult(data);
      setPreviewData(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onImported();
    } catch {
      setErrorMsg('Impossible de joindre le serveur.');
    } finally {
      setCommitting(false);
    }
  };

  const activeFieldKeys = new Set(activeFields.map((f) => f.field_key));
  const extraDetectedCols = (previewData?.detectedCustomColumns ?? []).filter(
    (col) => !activeFieldKeys.has(col.field_key)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-modal-title"
    >
      <div className="animate-modal-in bg-white rounded-xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200/90 bg-slate-50/50 rounded-t-xl shrink-0">
          <div>
            <h2 id="excel-import-modal-title" className="text-lg font-bold text-slate-900">
              Importer une liste Excel
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Importez ou mettez à jour vos véhicules depuis un fichier .xlsx, .xls ou .csv (seule l&apos;immatriculation est obligatoire)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void downloadExcelEndpoint(
                  '/api/export-template',
                  'modele_import_vehicules.xlsx'
                ).catch(() =>
                  setErrorMsg('Impossible de télécharger le modèle Excel.')
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
              Modèle Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Expected columns info */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Colonnes configurées dans votre formulaire ({activeFields.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-600">
              {activeFields.map((field, idx) => (
                <div
                  key={field.id}
                  className={field.is_required ? 'font-semibold text-slate-900' : 'text-slate-600'}
                >
                  {idx + 1}. {field.field_name}
                  {field.is_required ? ' *' : ''}
                </div>
              ))}
            </div>
          </div>

          {/* Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileSelected(f);
            }}
            className="bg-white border-2 border-dashed border-slate-300 hover:border-slate-400 rounded-xl p-7 text-center space-y-3 transition-colors"
          >
            <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-900">
                Glissez-déposez votre fichier Excel ici ou sélectionnez-le sur votre ordinateur
              </p>
              <p className="text-xs text-slate-500">
                Formats acceptés : .xlsx, .xls, .csv · Les véhicules existants (même immatriculation) sont mis à jour automatiquement
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
              className="hidden"
              id="excel-modal-file-input"
            />
            <label
              htmlFor="excel-modal-file-input"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {previewing ? 'Analyse en cours...' : 'Choisir un fichier Excel'}
            </label>
          </div>

          {errorMsg && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {importResult && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Importation réussie</p>
                <p className="text-xs text-emerald-800 mt-1">
                  {importResult.inserted} véhicule(s) ajouté(s), {importResult.updated} véhicule(s) mis à jour. Le système de surveillance automatique des rappels a été actualisé.
                </p>
              </div>
            </div>
          )}

          {/* Preview Table */}
          {previewData && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Aperçu avant importation ({previewData.validRows.length} ligne(s) valide(s))
                  </h3>
                  {selectedFile && (
                    <p className="text-xs text-slate-500 mt-0.5">Fichier : {selectedFile.name}</p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={committing || previewData.validRows.length === 0}
                  onClick={handleCommitImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {committing
                    ? 'Importation en cours...'
                    : `Confirmer l'importation (${previewData.validRows.length})`}
                </button>
              </div>

              {(previewData.errors?.length ?? 0) > 0 && (
                <div className="p-4 bg-amber-50 border-b border-amber-200 space-y-1">
                  <div className="text-xs font-semibold text-amber-900">
                    {previewData.errors.length} ligne(s) ignorée(s) :
                  </div>
                  <ul className="text-xs text-amber-800 list-disc pl-4 space-y-0.5">
                    {previewData.errors.slice(0, 8).map((err, i) => (
                      <li key={i}>{err.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {(previewData.validRows?.length ?? 0) > 0 && (
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {activeFields.map((col) => (
                          <th key={col.id} className="py-2.5 px-4 whitespace-nowrap">
                            {col.field_name}
                          </th>
                        ))}
                        {extraDetectedCols.map((col) => (
                          <th key={col.field_key} className="py-2.5 px-4 whitespace-nowrap">
                            {col.field_name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {previewData.validRows.map((row, idx) => (
                        <tr key={`${row.matricule}-${idx}`}>
                          {activeFields.map((col) => (
                            <td
                              key={col.id}
                              className={`py-2.5 px-4 whitespace-nowrap ${
                                col.system_field === 'matricule'
                                  ? 'font-mono-tabular font-semibold text-slate-900'
                                  : 'text-slate-700'
                              }`}
                            >
                              {getPreviewCellValue(row, col)}
                            </td>
                          ))}
                          {extraDetectedCols.map((col) => (
                            <td key={col.field_key} className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                              {row.customFields?.[col.field_key] || '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
