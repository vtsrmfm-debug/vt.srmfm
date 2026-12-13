import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, AlertCircle } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../utils/api';
import { formatDateFR } from '../utils/format';

interface ParsedRow {
  matricule: string;
  marque_modele: string;
  conducteur: string;
  telephone: string;
  derniere_visite: string;
  prochaine_visite: string;
}

interface ExcelImportViewProps {
  onImported: () => void;
}

export function ExcelImportView({ onImported }: ExcelImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [previewData, setPreviewData] = useState<{
    validRows: ParsedRow[];
    errors: Array<{ rowNumber: number; message: string }>;
    totalRows: number;
  } | null>(null);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    updated: number;
    totalValid: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setImportResult(null);
    setErrorMsg(null);
    setPreviewing(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch('/api/import-excel?mode=preview', {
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
      const res = await apiFetch('/api/import-excel?mode=commit', {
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
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Importation Excel
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Importez la liste complète de vos véhicules depuis un fichier .xlsx, .xls ou .csv
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadAuthenticatedFile(
              '/api/export-template',
              'modele_import_vehicules.xlsx'
            ).catch(() => {})
          }
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
        >
          <Download className="w-4 h-4 text-slate-500" />
          Télécharger le modèle Excel (.xlsx)
        </button>
      </div>

      {/* Expected columns info */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Colonnes attendues dans le fichier Excel
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs text-slate-600">
          <div>1. Matricule du véhicule</div>
          <div>2. Marque et modèle</div>
          <div>3. Nom du conducteur</div>
          <div>4. Numéro de téléphone WhatsApp</div>
          <div>5. Date de la dernière visite technique</div>
          <div>6. Date de la prochaine visite technique</div>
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
        className="bg-white border-2 border-dashed border-slate-300 hover:border-slate-400 rounded-xl p-8 text-center space-y-4 transition-colors"
      >
        <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
          <FileSpreadsheet className="w-6 h-6" />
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
          id="excel-file-input"
        />
        <label
          htmlFor="excel-file-input"
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          <Upload className="w-4 h-4" />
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
        <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-start gap-3">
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
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden space-y-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Aperçu avant importation ({previewData.validRows.length} ligne(s) valide(s))
              </h2>
              {selectedFile && (
                <p className="text-xs text-slate-500 mt-0.5">Fichier : {selectedFile.name}</p>
              )}
            </div>

            <button
              type="button"
              disabled={committing || previewData.validRows.length === 0}
              onClick={handleCommitImport}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 whitespace-nowrap"
            >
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
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Matricule</th>
                    <th className="py-2.5 px-4">Marque et modèle</th>
                    <th className="py-2.5 px-4">Conducteur</th>
                    <th className="py-2.5 px-4">Téléphone</th>
                    <th className="py-2.5 px-4">Dernière visite</th>
                    <th className="py-2.5 px-4">Prochaine visite</th>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
