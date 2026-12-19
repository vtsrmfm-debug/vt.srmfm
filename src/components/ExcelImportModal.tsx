import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import type { CustomFieldDefinition } from '../types';
import { formatDateFR } from '../utils/format';

interface ParsedRow {
  matricule: string;
  marque_modele: string;
  proprietaire?: string;
  affectation?: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
  customFields?: Record<string, string>;
}

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function ExcelImportModal({ open, onClose, onImported }: ExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [customDefinitions, setCustomDefinitions] = useState<CustomFieldDefinition[]>([]);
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
    fetch('/api/custom-field-definitions')
      .then((res) => res.json())
      .then((data) => setCustomDefinitions(data.definitions || []))
      .catch(() => {});
  }, [open]);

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
      setPreviewData(data);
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-modal-title"
    >
      <div className="animate-modal-in bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200/90 bg-slate-50/50 rounded-t-xl shrink-0">
          <div>
            <h2 id="excel-import-modal-title" className="text-lg font-bold text-slate-900">
              Importer une liste Excel
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Importez ou mettez à jour vos véhicules depuis un fichier .xlsx, .xls ou .csv
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/api/export-template"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
              Modèle Excel (.xlsx)
            </a>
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
              Colonnes attendues dans le fichier Excel
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-600">
              <div>1. Matricule du véhicule</div>
              <div>2. Marque et modèle</div>
              <div>3. Nom du conducteur</div>
              <div>4. Numéro de téléphone WhatsApp</div>
              <div>5. Date de la dernière visite technique</div>
              <div>6. Date de la prochaine visite technique</div>
              <div className="text-slate-500">7. Propriétaire / Leasing (optionnel)</div>
              <div className="text-slate-500">8. Affectation (optionnel)</div>
              {customDefinitions.map((def, idx) => (
                <div key={def.id} className="text-slate-500">
                  {9 + idx}. {def.field_name} (paramètres)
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
                Formats acceptés : .xlsx, .xls, .csv · Les véhicules existants (même matricule) sont mis à jour automatiquement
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

              {previewData.errors.length > 0 && (
                <div className="p-4 bg-amber-50 border-b border-amber-200 space-y-1">
                  <div className="text-xs font-semibold text-amber-900">
                    {previewData.errors.length} ligne(s) ignorée(s) pour données incomplètes :
                  </div>
                  <ul className="text-xs text-amber-800 list-disc pl-4 space-y-0.5">
                    {previewData.errors.slice(0, 8).map((err, i) => (
                      <li key={i}>{err.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {previewData.validRows.length > 0 && (
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-4">Matricule</th>
                        <th className="py-2.5 px-4">Marque et modèle</th>
                        <th className="py-2.5 px-4">Conducteur</th>
                        <th className="py-2.5 px-4">Téléphone</th>
                        <th className="py-2.5 px-4">Dernière visite</th>
                        <th className="py-2.5 px-4">Prochaine visite</th>
                        {(previewData.detectedCustomColumns ?? []).map((col) => (
                          <th key={col.field_key} className="py-2.5 px-4 whitespace-nowrap">
                            {col.field_name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {previewData.validRows.map((row, idx) => (
                        <tr key={`${row.matricule}-${idx}`}>
                          <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-900">
                            {row.matricule}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{row.marque_modele}</td>
                          <td className="py-2.5 px-4 text-slate-700">{row.conducteur}</td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                            {row.telephone}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                            {formatDateFR(row.derniere_visite)}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular font-medium text-slate-900">
                            {formatDateFR(row.prochaine_visite)}
                          </td>
                          {(previewData.detectedCustomColumns ?? []).map((col) => {
                            const rawVal = row.customFields?.[col.field_key] ?? '';
                            const def = customDefinitions.find((d) => d.field_key === col.field_key);
                            let display = rawVal || '—';
                            if (rawVal && def?.field_type === 'date') {
                              display = formatDateFR(rawVal);
                            } else if (rawVal && def?.field_type === 'boolean') {
                              display = rawVal === 'true' ? 'Oui' : 'Non';
                            }
                            return (
                              <td key={col.field_key} className="py-2.5 px-4 text-slate-600">
                                {display}
                              </td>
                            );
                          })}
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
