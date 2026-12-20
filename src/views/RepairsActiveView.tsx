import { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { RepairNotification, RepairRequest } from '../types';
import {
  formatDateFR,
  formatDateTimeFR,
  formatKilometrageFR,
  getRepairStatusBadgeClasses,
  isTireChangeInterventionClient,
} from '../utils/format';

interface RepairsActiveViewProps {
  requests: RepairRequest[];
  pendingNotifications: RepairNotification[];
  onCreateNew: () => void;
  onCompleteProcedure: (req: RepairRequest) => void;
  onOpenDetail: (id: number) => void;
  onEdit: (req: RepairRequest) => void;
  onRefresh: () => Promise<void>;
}

export function RepairsActiveView({
  requests,
  pendingNotifications,
  onCreateNew,
  onCompleteProcedure,
  onOpenDetail,
  onEdit,
  onRefresh,
}: RepairsActiveViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [ownerFilter, setOwnerFilter] = useState<'ALL' | 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE'>('ALL');
  const [deletingRequest, setDeletingRequest] = useState<RepairRequest | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const activeRequests = useMemo(
    () => requests.filter((r) => r.status !== 'CLOTUREE'),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeRequests.filter((r) => {
      if (ownerFilter !== 'ALL' && r.proprietaire.toUpperCase() !== ownerFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.request_number} ${r.matricule} ${r.marque_modele} ${r.conducteur} ${r.nature_intervention} ${r.tire_reference} ${r.prestataire} ${r.affectation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeRequests, searchQuery, ownerFilter]);

  const handleConfirmDelete = async () => {
    if (!deletingRequest) return;
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/repairs/${deletingRequest.id}`, { method: 'DELETE' });
      if (res.ok) {
        setDeletingRequest(null);
        await onRefresh();
      }
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Liste des demandes de réparation / entretien en cours
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Suivez les demandes actives et cliquez sur « COMPLÉTER LA PROCÉDURE » pour avancer chaque dossier selon son circuit
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nouvelle demande
        </button>
      </div>

      {/* Circuit counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total en cours', value: activeRequests.length, filter: 'ALL' as const },
          {
            label: 'CHAABI LLD',
            value: activeRequests.filter((r) => r.proprietaire.toUpperCase() === 'CHAABI LLD').length,
            filter: 'CHAABI LLD' as const,
          },
          {
            label: 'WAFA LLD',
            value: activeRequests.filter((r) => r.proprietaire.toUpperCase() === 'WAFA LLD').length,
            filter: 'WAFA LLD' as const,
          },
          {
            label: 'M-ROUGE',
            value: activeRequests.filter((r) => r.proprietaire.toUpperCase() === 'M-ROUGE').length,
            filter: 'M-ROUGE' as const,
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => setOwnerFilter(card.filter)}
            className={`text-left bg-white border rounded-xl p-4 transition-colors ${
              ownerFilter === card.filter
                ? 'border-blue-600 ring-1 ring-blue-600 bg-blue-50/20'
                : 'border-slate-200/90 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-medium text-slate-500">{card.label}</div>
            <div className="font-mono-tabular text-2xl font-bold text-slate-900 mt-1">
              {card.value}
            </div>
          </button>
        ))}
      </div>

      {/* Active 10:30 Repair Reminders */}
      {pendingNotifications.length > 0 && (
        <section className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
            <BellRing className="w-4 h-4 text-amber-700" />
            Rappels quotidiens actifs ({pendingNotifications.length})
          </div>
          <div className="space-y-2">
            {pendingNotifications.map((n) => {
              const linked = requests.find((r) => r.id === n.repair_request_id);
              return (
                <div
                  key={n.id}
                  className="bg-white border border-amber-200/90 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs text-slate-500 font-mono-tabular">
                      {formatDateFR(n.trigger_date)} · {n.scheduled_time} · {n.proprietaire}
                    </div>
                    <p className="text-sm font-medium text-slate-900">{n.message}</p>
                  </div>
                  {linked && (
                    <button
                      type="button"
                      onClick={() => onCompleteProcedure(linked)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      COMPLÉTER LA PROCÉDURE
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher par matricule, N°, conducteur, intervention..."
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
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {filteredRequests.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm text-slate-600">
              {activeRequests.length === 0
                ? 'Aucune demande de réparation ou d’entretien en cours.'
                : 'Aucune demande en cours ne correspond à votre recherche.'}
            </p>
            {activeRequests.length === 0 && (
              <button
                type="button"
                onClick={onCreateNew}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Créer une nouvelle demande
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-3 whitespace-nowrap">N° demande</th>
                  <th className="py-3 px-3 whitespace-nowrap">Date</th>
                  <th className="py-3 px-3 whitespace-nowrap">Matricule</th>
                  <th className="py-3 px-3 whitespace-nowrap">Propriétaire</th>
                  <th className="py-3 px-3 whitespace-nowrap">Conducteur</th>
                  <th className="py-3 px-3 whitespace-nowrap">Entretien demandé</th>
                  <th className="py-3 px-3 whitespace-nowrap">Kilométrage</th>
                  <th className="py-3 px-3 whitespace-nowrap">Statut</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Procédure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-xs">
                {filteredRequests.map((r) => {
                  const badge = getRepairStatusBadgeClasses(r.status);
                  const showTireRef =
                    isTireChangeInterventionClient(r.nature_intervention) &&
                    Boolean(r.tire_reference?.trim());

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
                        {formatDateTimeFR(r.created_at)}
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
                        {r.reminder_count > 0 && (
                          <div className="text-[11px] text-amber-700 mt-0.5 font-mono-tabular">
                            Rappels envoyés : {r.reminder_count}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onCompleteProcedure(r)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            COMPLÉTER LA PROCÉDURE
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDetail(r.id)}
                            title="Voir la fiche"
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(r)}
                            title="Modifier"
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingRequest(r)}
                            title="Supprimer"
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
              Supprimer la demande {deletingRequest.request_number} ?
            </h3>
            <p className="text-sm text-slate-600">
              Cette action supprimera définitivement cette demande pour{' '}
              <strong className="font-mono-tabular">{deletingRequest.matricule}</strong>.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeletingRequest(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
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
