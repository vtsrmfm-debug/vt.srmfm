import { useMemo, useState } from 'react';
import { Archive, Download, Eye, FileText, Search, Trash2 } from 'lucide-react';
import type { RepairRequest } from '../types';
import {
  formatDateTimeFR,
  formatKilometrageFR,
  getRepairStatusBadgeClasses,
  isTireChangeInterventionClient,
} from '../utils/format';

interface RepairsHistoryViewProps {
  requests: RepairRequest[];
  onOpenDetail: (id: number) => void;
  onRefresh: () => Promise<void>;
}

export function RepairsHistoryView({
  requests,
  onOpenDetail,
  onRefresh,
}: RepairsHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [ownerFilter, setOwnerFilter] = useState<'ALL' | 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE'>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deletingRequest, setDeletingRequest] = useState<RepairRequest | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!deletingRequest) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/repairs/${deletingRequest.id}`, { method: 'DELETE' });
      if (res.ok) {
        setDeletingRequest(null);
        await onRefresh();
      } else {
        const data = await res.json().catch(() => null);
        setDeleteError(data?.error || 'Impossible de supprimer cette demande.');
      }
    } catch {
      setDeleteError('Erreur de connexion au serveur.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const closedRequests = useMemo(
    () => requests.filter((r) => r.status === 'CLOTUREE'),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return closedRequests.filter((r) => {
      if (ownerFilter !== 'ALL' && r.proprietaire.toUpperCase() !== ownerFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.request_number} ${r.matricule} ${r.marque_modele} ${r.conducteur} ${r.nature_intervention} ${r.tire_reference} ${r.prestataire} ${r.affectation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const closedDate = (r.closed_at || r.updated_at).slice(0, 10);
      if (dateFrom && closedDate < dateFrom) return false;
      if (dateTo && closedDate > dateTo) return false;
      return true;
    });
  }, [closedRequests, searchQuery, ownerFilter, dateFrom, dateTo]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-slate-900 text-white">
              <Archive className="w-4 h-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Historique des demandes clôturées
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Archive permanente des demandes de réparation et d’entretien clôturées, avec documents et traçabilité complète
          </p>
        </div>

        <span className="font-mono-tabular text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg self-start sm:self-auto">
          {closedRequests.length} demande(s) archivée(s)
        </span>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher par matricule, N°, conducteur..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50/70 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          />
        </div>

        <select
          value={ownerFilter}
          onChange={(e) =>
            setOwnerFilter(
              e.target.value as 'ALL' | 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE'
            )
          }
          className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-slate-50/70 text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="ALL">Tous les propriétaires</option>
          <option value="CHAABI LLD">CHAABI LLD</option>
          <option value="WAFA LLD">WAFA LLD</option>
          <option value="M-ROUGE">M-ROUGE</option>
        </select>

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date clôture début"
            className="flex-1 min-w-0 px-2.5 py-2 text-xs font-mono-tabular bg-slate-50/70 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <span className="text-xs text-slate-400">→</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date clôture fin"
            className="flex-1 min-w-0 px-2.5 py-2 text-xs font-mono-tabular bg-slate-50/70 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {filteredRequests.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            {closedRequests.length === 0
              ? 'Aucune demande clôturée pour le moment.'
              : 'Aucune demande clôturée ne correspond aux filtres sélectionnés.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-3 whitespace-nowrap">N° demande</th>
                  <th className="py-3 px-3 whitespace-nowrap">Date clôture</th>
                  <th className="py-3 px-3 whitespace-nowrap">Matricule</th>
                  <th className="py-3 px-3 whitespace-nowrap">Propriétaire</th>
                  <th className="py-3 px-3 whitespace-nowrap">Conducteur</th>
                  <th className="py-3 px-3 whitespace-nowrap">Entretien effectué</th>
                  <th className="py-3 px-3 whitespace-nowrap">Kilométrage</th>
                  <th className="py-3 px-3 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-3 whitespace-nowrap">Documents</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Consultation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-xs">
                {filteredRequests.map((r) => {
                  const badge = getRepairStatusBadgeClasses(r.status);
                  const showTireRef =
                    isTireChangeInterventionClient(r.nature_intervention) &&
                    Boolean(r.tire_reference?.trim());
                  const isMrouge = r.proprietaire.toUpperCase() === 'M-ROUGE';

                  return (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-3 font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(r.id)}
                          className="hover:text-blue-700 hover:underline"
                        >
                          {r.request_number}
                        </button>
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatDateTimeFR(r.closed_at || r.updated_at)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono-tabular font-semibold text-slate-900">
                          {r.matricule}
                        </div>
                        <div className="text-[11px] text-slate-500">{r.marque_modele}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold border border-slate-200/70">
                          {r.proprietaire}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{r.conducteur}</div>
                        <div className="text-[11px] font-mono-tabular text-slate-500">
                          {r.telephone}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[220px]">
                        <div className="font-medium">{r.nature_intervention}</div>
                        {showTireRef && (
                          <div className="text-[11px] font-mono-tabular text-blue-700 mt-0.5">
                            Réf. : {r.tire_reference}
                          </div>
                        )}
                        {r.prestataire && (
                          <div className="text-[11px] text-indigo-700 mt-0.5">
                            Prestataire : {r.prestataire}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-slate-800 whitespace-nowrap">
                        {formatKilometrageFR(r.kilometrage)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border rounded-md ${badge.bg} ${badge.text}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-xs ${badge.dot}`} />
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-2">
                          {isMrouge && r.interventions.length > 0 && (
                            <a
                              href={`${r.avisPdfPath}?download=1`}
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Avis PDF
                            </a>
                          )}
                          {r.hasSignedAvis && r.signedAvisRelativePath && (
                            <a
                              href={`${r.signedAvisRelativePath}?download=1`}
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Signé
                            </a>
                          )}
                          {r.hasDocument && r.bcRelativePath && (
                            <a
                              href={`${r.bcRelativePath}?download=1`}
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                            >
                              <Download className="w-3.5 h-3.5" />
                              BC
                            </a>
                          )}
                          {!isMrouge && !r.hasDocument && (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(r.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Détails
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeletingRequest(r);
                            }}
                            title="Supprimer"
                            aria-label={`Supprimer la demande ${r.request_number}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deletingRequest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              Supprimer la demande clôturée {deletingRequest.request_number} ?
            </h3>
            <p className="text-sm text-slate-600">
              Cette action supprimera définitivement cette demande archivée pour{' '}
              <strong className="font-mono-tabular">{deletingRequest.matricule}</strong> ainsi que ses documents associés.
            </p>
            {deleteError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => {
                  setDeleteError(null);
                  setDeletingRequest(null);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60"
              >
                {deletingBusy ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
