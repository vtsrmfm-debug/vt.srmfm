import { Check, MessageCircle } from 'lucide-react';
import type { Vehicle } from '../types';
import { formatDateFR } from '../utils/format';

interface PendingUpdatesViewProps {
  vehicles: Vehicle[];
  onSelectVehicle: (id: number) => void;
  onAnswerOui: (vehicle: Vehicle) => void;
  onAnswerNon: (vehicle: Vehicle) => void;
}

export function PendingUpdatesView({
  vehicles,
  onSelectVehicle,
  onAnswerOui,
  onAnswerNon,
}: PendingUpdatesViewProps) {
  const pendingVehicles = vehicles.filter((v) => v.daysRemaining < 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Véhicules en attente de mise à jour ({pendingVehicles.length})
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Véhicules nécessitant une confirmation et la mise à jour des nouvelles dates de visite technique
        </p>
      </div>

      {pendingVehicles.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Aucun véhicule n’est en attente de mise à jour des dates.
        </div>
      ) : (
        <div className="space-y-4">
          {pendingVehicles.map((v) => (
            <div
              key={v.id}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-red-700">
                      Mise à jour des informations du véhicule
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onSelectVehicle(v.id)}
                      className="font-mono-tabular font-bold text-slate-900 hover:text-blue-700 hover:underline"
                    >
                      {v.matricule}
                    </button>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700">{v.marque_modele}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      Échéance du {formatDateFR(v.prochaine_visite)}
                    </span>
                    {v.last_relance_date && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Dernière relance :{' '}
                          <span className="font-mono-tabular text-amber-700 font-medium">
                            {formatDateFR(v.last_relance_date)}
                          </span>
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-sm text-slate-800 leading-relaxed pt-1">
                    Bonjour, les informations relatives à la visite technique du véhicule{' '}
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {v.matricule}
                    </span>{' '}
                    (conducteur : <span className="font-medium text-slate-900">{v.conducteur}</span>)
                    nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAnswerOui(v)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" />
                    OUI
                  </button>
                  <button
                    type="button"
                    onClick={() => onAnswerNon(v)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 text-amber-700" />
                    NON
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
