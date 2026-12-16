import { useEffect, useState } from 'react';
import { CalendarCheck2, MessageCircle, Pencil, X } from 'lucide-react';
import type { FleetNotification, HistoryLog, Vehicle } from '../types';
import {
  formatCustomFieldValue,
  formatDateFR,
  formatDateTimeFR,
  getCustomFieldTypeLabel,
  getStatusDotBgClass,
  getStatusTextClass,
  getTriggerLabel,
} from '../utils/format';

interface VehicleDetailDrawerProps {
  vehicleId: number | null;
  onClose: () => void;
  onEdit: (vehicle: Vehicle) => void;
  onOpenInspectionUpdate: (vehicle: Vehicle) => void;
}

export function VehicleDetailDrawer({
  vehicleId,
  onClose,
  onEdit,
  onOpenInspectionUpdate,
}: VehicleDetailDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [notifications, setNotifications] = useState<FleetNotification[]>([]);
  const [history, setHistory] = useState<HistoryLog[]>([]);

  useEffect(() => {
    if (!vehicleId) {
      setVehicle(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/vehicles/${vehicleId}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.vehicle) {
          setVehicle(data.vehicle);
          setNotifications(data.notifications || []);
          setHistory(data.history || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vehicleId]);

  if (!vehicleId) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]" role="dialog" aria-modal="true">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="animate-drawer-in relative z-10 w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 bg-slate-50/50 shrink-0">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {vehicle ? `Fiche véhicule · ${vehicle.matricule}` : 'Chargement...'}
            </h2>
            {vehicle && (
              <p className="text-xs text-slate-500 mt-0.5">{vehicle.marque_modele}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Fermer la fiche"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading || !vehicle ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-20 bg-slate-100 rounded-lg" />
              <div className="h-32 bg-slate-100 rounded-lg" />
            </div>
          ) : (
            <>
              <div className="border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-xs shrink-0 ${getStatusDotBgClass(vehicle.color)}`}
                    />
                    <span className={`text-sm font-semibold ${getStatusTextClass(vehicle.color)}`}>
                      {vehicle.statusLabel}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-xs text-slate-500">
                    {vehicle.daysRemaining >= 0
                      ? `J-${vehicle.daysRemaining}`
                      : `Retard de ${Math.abs(vehicle.daysRemaining)} j`}
                  </span>
                </div>

                <dl className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Propriétaire / Leasing</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {vehicle.proprietaire || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Affectation</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {vehicle.affectation || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Conducteur</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">{vehicle.conducteur}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Téléphone WhatsApp</dt>
                    <dd className="font-mono-tabular text-slate-900 mt-0.5">{vehicle.telephone}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Dernière visite technique</dt>
                    <dd className="font-mono-tabular text-slate-900 mt-0.5">
                      {formatDateFR(vehicle.derniere_visite)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Prochaine visite technique</dt>
                    <dd className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                      {formatDateFR(vehicle.prochaine_visite)}
                    </dd>
                  </div>
                  {vehicle.last_relance_date && (
                    <div className="col-span-2">
                      <dt className="text-xs text-slate-500">Dernière relance enregistrée</dt>
                      <dd className="font-mono-tabular text-amber-700 mt-0.5">
                        {formatDateFR(vehicle.last_relance_date)}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onOpenInspectionUpdate(vehicle)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <CalendarCheck2 className="w-3.5 h-3.5" />
                    Mettre à jour les dates
                  </button>
                  <a
                    href={vehicle.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Envoyer sur WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => onEdit(vehicle)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Modifier la fiche
                  </button>
                </div>
              </div>

              {/* Dedicated Custom Fields Section */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Informations supplémentaires ({vehicle.custom_fields?.length ?? 0})
                  </h3>
                  <button
                    type="button"
                    onClick={() => onEdit(vehicle)}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    Compléter / Modifier
                  </button>
                </div>

                {!vehicle.custom_fields || vehicle.custom_fields.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aucune information supplémentaire renseignée pour ce véhicule. Cliquez sur « Modifier la fiche » pour remplir ou ajouter des champs personnalisés.
                  </p>
                ) : (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
                    {vehicle.custom_fields.map((cf, index) => {
                      const formatted = formatCustomFieldValue(cf);
                      const isEmpty = !String(cf.field_value ?? '').trim();
                      const isMono =
                        cf.field_type === 'date' ||
                        cf.field_type === 'number' ||
                        cf.field_type === 'phone';
                      return (
                        <div
                          key={cf.id ?? `${cf.field_key}-${index}`}
                          className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg"
                        >
                          <dt className="flex items-center justify-between gap-2 text-xs text-slate-500">
                            <span className="font-medium text-slate-700 truncate">
                              {cf.field_name}
                            </span>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {getCustomFieldTypeLabel(cf.field_type)}
                            </span>
                          </dt>
                          <dd
                            className={`mt-1 text-sm ${
                              isEmpty
                                ? 'text-slate-400 italic'
                                : cf.field_type === 'boolean' && formatted === 'Oui'
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-medium text-slate-900'
                            } ${isMono && !isEmpty ? 'font-mono-tabular' : ''}`}
                          >
                            {formatted}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Historique des rappels envoyés ({notifications.length})
                </h3>
                {notifications.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Aucun rappel généré pour ce véhicule pour le moment.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3.5 text-sm space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            {getTriggerLabel(n.trigger_type)}
                          </span>
                          <span className="font-mono-tabular text-xs text-slate-500">
                            {formatDateFR(n.trigger_date)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{n.motif}</p>
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span>
                            Statut :{' '}
                            {n.status === 'RESOLVED'
                              ? 'Traité / Mis à jour'
                              : n.status === 'WHATSAPP_SENT'
                                ? 'WhatsApp ouvert'
                                : n.status === 'SUPERSEDED'
                                  ? 'Cycle clôturé'
                                  : 'En attente'}
                          </span>
                          <a
                            href={n.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-700 hover:underline font-medium"
                          >
                            Ouvrir WhatsApp
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Historique des modifications ({history.length})
                </h3>
                {history.length === 0 ? (
                  <p className="text-sm text-slate-500">Aucune opération enregistrée.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {history.map((h) => (
                      <div key={h.id} className="p-3.5 text-sm">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                          <span className="font-medium text-slate-700">{h.event_type}</span>
                          <span className="font-mono-tabular">{formatDateTimeFR(h.created_at)}</span>
                        </div>
                        <p className="text-xs text-slate-700">{h.description}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
