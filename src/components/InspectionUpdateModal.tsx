import { useEffect, useState } from 'react';
import { Check, CheckCircle2, MessageCircle, X } from 'lucide-react';
import type { FleetNotification, Vehicle } from '../types';
import { calculateNextInspectionDate, formatDateFR, getTriggerLabel } from '../utils/format';

export type ModalStep =
  | 'question'
  | 'form_oui'
  | 'relance_non'
  | 'reminder_whatsapp'
  | 'completed';

interface InspectionUpdateModalProps {
  open: boolean;
  vehicle: Pick<
    Vehicle,
    'id' | 'matricule' | 'marque_modele' | 'conducteur' | 'telephone' | 'prochaine_visite'
  > | null;
  notification?: FleetNotification | null;
  initialStep?: ModalStep;
  queueMode?: boolean;
  pendingCount?: number;
  todayYMD: string;
  onClose: () => void;
  onReturnToDashboard: () => void;
  onCompleted: () => Promise<FleetNotification[]>;
  onAdvanceToNotification: (nextNotification: FleetNotification) => void;
}

export function InspectionUpdateModal({
  open,
  vehicle,
  notification,
  initialStep = 'question',
  queueMode = false,
  pendingCount = 0,
  todayYMD,
  onClose,
  onReturnToDashboard,
  onCompleted,
  onAdvanceToNotification,
}: InspectionUpdateModalProps) {
  const [step, setStep] = useState<ModalStep>(initialStep);
  const [validityMonths, setValidityMonths] = useState<6 | 12>(12);
  const [derniereVisite, setDerniereVisite] = useState(todayYMD);
  const [prochaineVisite, setProchaineVisite] = useState(() =>
    calculateNextInspectionDate(todayYMD, 12)
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relancePreview, setRelancePreview] = useState<{
    relanceDate: string;
    whatsappMessage: string;
    whatsappUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRelancePreview(null);
    setValidityMonths(12);
    setDerniereVisite(todayYMD);
    setProchaineVisite(calculateNextInspectionDate(todayYMD, 12));

    if (initialStep === 'completed') {
      setStep('completed');
      return;
    }

    if (!vehicle) return;

    if (initialStep === 'relance_non') {
      setStep('relance_non');
      setSubmitting(true);
      fetch(`/api/vehicles/${vehicle.id}/relance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notification_id: notification?.id ?? null,
          confirm_whatsapp: false,
        }),
      })
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) {
            setError(data.error || 'Erreur lors de la préparation de la relance.');
            return;
          }
          setRelancePreview(data);
        })
        .catch(() => {
          setError('Erreur de connexion avec le serveur.');
        })
        .finally(() => {
          setSubmitting(false);
        });
    } else {
      setStep(initialStep);
    }
  }, [open, initialStep, todayYMD, vehicle?.id, notification?.id]);

  if (!open) return null;
  if (step !== 'completed' && !vehicle) return null;

  const advanceOrFinish = (remaining: FleetNotification[]) => {
    if (remaining.length > 0) {
      onAdvanceToNotification(remaining[0]);
    } else {
      setStep('completed');
    }
  };

  const handleSaveDates = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vehicle) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/update-inspection`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          derniere_visite: derniereVisite,
          prochaine_visite: prochaineVisite,
          notification_id: notification?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Impossible de mettre à jour les dates.');
        return;
      }
      const remaining = await onCompleted();
      if (queueMode) {
        advanceOrFinish(remaining);
      } else {
        onClose();
      }
    } catch {
      setError('Erreur de connexion avec le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClickNon = async () => {
    if (!vehicle) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/relance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notification_id: notification?.id ?? null,
          confirm_whatsapp: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la préparation de la relance.');
        return;
      }
      setRelancePreview(data);
      setStep('relance_non');
    } catch {
      setError('Erreur de connexion avec le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRelanceWhatsappSent = async () => {
    if (!vehicle) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/relance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notification_id: notification?.id ?? null,
          confirm_whatsapp: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Erreur lors de la confirmation de la relance.');
        return;
      }
      const remaining = await onCompleted();
      if (queueMode) {
        advanceOrFinish(remaining);
      } else {
        onClose();
      }
    } catch {
      setError('Erreur de connexion avec le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReminderWhatsappSent = async () => {
    if (!notification) return;
    setSubmitting(true);
    setError(null);
    try {
      await fetch(`/api/notifications/${notification.id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'whatsapp_sent' }),
      });
      const remaining = await onCompleted();
      if (queueMode) {
        advanceOrFinish(remaining);
      } else {
        onClose();
      }
    } catch {
      setError('Erreur de connexion avec le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspection-update-title"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 bg-slate-50/50">
          <div>
            <h2 id="inspection-update-title" className="text-base font-semibold text-slate-900">
              {step === 'completed'
                ? 'Traitement terminé'
                : `Suivi de visite technique · ${vehicle?.matricule ?? ''}`}
            </h2>
            {step !== 'completed' && vehicle && (
              <p className="text-xs text-slate-500 mt-0.5">
                Conducteur : {vehicle.conducteur} · Échéance :{' '}
                <span className="font-mono-tabular">{formatDateFR(vehicle.prochaine_visite)}</span>
                {queueMode && pendingCount > 1 && (
                  <span> · 1 sur {pendingCount} en attente</span>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
              {error}
            </div>
          )}

          {step === 'question' && vehicle && (
            <div className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Mise à jour des informations du véhicule
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Bonjour, les informations relatives à la visite technique du véhicule{' '}
                  <span className="font-mono-tabular font-semibold text-slate-900">
                    {vehicle.matricule}
                  </span>{' '}
                  (conducteur : <span className="font-medium text-slate-900">{vehicle.conducteur}</span>)
                  nécessitent une mise à jour.
                </p>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setStep('form_oui')}
                  className="flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors min-h-[46px]"
                >
                  <Check className="w-4 h-4" />
                  OUI
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleClickNon}
                  className="flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors min-h-[46px] disabled:opacity-60"
                >
                  <MessageCircle className="w-4 h-4 text-amber-700" />
                  {submitting ? 'Préparation...' : 'NON'}
                </button>
              </div>
            </div>
          )}

          {step === 'form_oui' && vehicle && (
            <form onSubmit={handleSaveDates} className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Durée de validité de la visite technique
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setValidityMonths(6);
                      const calc = calculateNextInspectionDate(derniereVisite, 6);
                      if (calc) setProchaineVisite(calc);
                    }}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      validityMonths === 6
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    6 mois (valable 6 mois)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setValidityMonths(12);
                      const calc = calculateNextInspectionDate(derniereVisite, 12);
                      if (calc) setProchaineVisite(calc);
                    }}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      validityMonths === 12
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    1 an (valable 12 mois)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nouvelle date de la dernière visite *
                  </label>
                  <input
                    type="date"
                    required
                    value={derniereVisite}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDerniereVisite(val);
                      const calc = calculateNextInspectionDate(val, validityMonths);
                      if (calc) setProchaineVisite(calc);
                    }}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nouvelle date de la prochaine visite *
                  </label>
                  <input
                    type="date"
                    required
                    value={prochaineVisite}
                    onChange={(e) => setProchaineVisite(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {prochaineVisite && (
                <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950 space-y-1">
                  <div className="font-semibold">Vérification de la date calculée</div>
                  <div>
                    Visite effectuée le{' '}
                    <span className="font-mono-tabular font-semibold">
                      {formatDateFR(derniereVisite)}
                    </span>{' '}
                    · Validité : {validityMonths === 6 ? '6 mois' : '1 an'} → Prochaine visite à enregistrer :{' '}
                    <span className="font-mono-tabular font-bold text-blue-700">
                      {formatDateFR(prochaineVisite)}
                    </span>
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500">
                L’enregistrement mettra à jour la fiche du véhicule et réinitialisera automatiquement le cycle des rappels.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStep('question')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {submitting ? 'Mise à jour...' : 'Enregistrer les nouvelles dates'}
                </button>
              </div>
            </form>
          )}

          {step === 'relance_non' && !relancePreview && submitting && (
            <div className="py-6 text-center text-sm text-slate-500">
              Préparation du message WhatsApp en cours...
            </div>
          )}

          {step === 'relance_non' && relancePreview && vehicle && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Message WhatsApp préparé pour {vehicle.conducteur} ({vehicle.telephone})
                </label>
                <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed">
                  {relancePreview.whatsappMessage}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Fermer
                </button>
                <a
                  href={relancePreview.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleConfirmRelanceWhatsappSent}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Envoyer sur WhatsApp
                </a>
              </div>
            </div>
          )}

          {step === 'reminder_whatsapp' && notification && vehicle && (
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-amber-800">
                  {getTriggerLabel(notification.trigger_type)}
                </div>
                <p className="text-sm text-slate-800">{notification.motif}</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Message WhatsApp préparé pour {vehicle.conducteur} ({vehicle.telephone})
                </label>
                <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed">
                  {notification.whatsapp_message}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Fermer
                </button>
                <a
                  href={notification.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleConfirmReminderWhatsappSent}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Envoyer sur WhatsApp
                </a>
              </div>
            </div>
          )}

          {step === 'completed' && (
            <div className="py-4 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-slate-900">
                  Toutes les notifications ont été traitées
                </h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  Toutes les notifications ont été traitées. Aucun autre rappel n’est en attente pour le moment.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onReturnToDashboard}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Retour au tableau de bord
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
