import { CalendarCheck2, MessageCircle } from 'lucide-react';
import type { Vehicle } from '../types';
import {
  formatDateFR,
  getStatusDotBgClass,
  getStatusTextClass,
} from '../utils/format';

interface UpcomingVisitsViewProps {
  vehicles: Vehicle[];
  onSelectVehicle: (id: number) => void;
  onOpenInspectionModal: (vehicle: Vehicle) => void;
}

export function UpcomingVisitsView({
  vehicles,
  onSelectVehicle,
  onOpenInspectionModal,
}: UpcomingVisitsViewProps) {
  const upcoming = vehicles.filter(
    (v) => v.daysRemaining >= 0 && v.daysRemaining <= 7
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Visites à effectuer ({upcoming.length})
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Véhicules dont l’échéance arrive aujourd’hui ou dans les 7 prochains jours (J-7, J-3 et Jour J)
        </p>
      </div>

      {upcoming.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-xl p-12 text-center text-sm text-slate-500">
          Aucune visite technique prévue dans les 7 prochains jours.
        </div>
      ) : (
        <div className="space-y-4">
          {upcoming.map((v) => (
            <div
              key={v.id}
              className="bg-white border border-slate-200/90 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200/70">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectVehicle(v.id)}
                      className="font-mono-tabular text-sm font-bold text-slate-900 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2.5 py-1 rounded-md"
                    >
                      {v.matricule}
                    </button>
                    <span className="text-sm font-medium text-slate-700">{v.marque_modele}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <span className={`w-2 h-2 rounded-xs ${getStatusDotBgClass(v.color)}`} />
                      <span className={getStatusTextClass(v.color)}>{v.statusLabel}</span>
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    Conducteur : <span className="text-slate-800 font-medium">{v.conducteur}</span>{' '}
                    · Tél : <span className="font-mono-tabular">{v.telephone}</span> · Date prévue :{' '}
                    <span className="font-mono-tabular font-semibold text-slate-900">
                      {formatDateFR(v.prochaine_visite)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenInspectionModal(v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-lg whitespace-nowrap"
                  >
                    <CalendarCheck2 className="w-3.5 h-3.5 text-blue-600" />
                    Mettre à jour les dates
                  </button>
                  <a
                    href={v.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Envoyer sur WhatsApp
                  </a>
                </div>
              </div>

              <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-3.5 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {v.whatsappMessage}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
