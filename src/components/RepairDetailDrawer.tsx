import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Mail,
  MessageCircle,
  Pencil,
  X,
} from 'lucide-react';
import type { RepairHistoryLog, RepairRequest } from '../types';
import {
  formatDateTimeFR,
  formatKilometrageFR,
  getRepairStatusBadgeClasses,
  isSrmFmOwner,
  isTireChangeInterventionClient,
} from '../utils/format';

interface RepairDetailDrawerProps {
  repairId: number | null;
  onClose: () => void;
  onEdit: (req: RepairRequest) => void;
  onCompleteProcedure: (req: RepairRequest) => void;
  onOpenMrougeAvis: (req: RepairRequest) => void;
}

export function RepairDetailDrawer({
  repairId,
  onClose,
  onEdit,
  onCompleteProcedure,
  onOpenMrougeAvis,
}: RepairDetailDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [request, setRequest] = useState<RepairRequest | null>(null);
  const [history, setHistory] = useState<RepairHistoryLog[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repairId) {
      setRequest(null);
      setHistory([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/repairs/${repairId}`)
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (ok && data.request) {
          setRequest(data.request);
          setHistory(data.history || []);
        } else {
          setError(data.error || 'Impossible de charger la demande.');
        }
      })
      .catch(() => {
        if (!cancelled) setError('Erreur de connexion au serveur.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repairId]);

  if (!repairId) return null;

  const badge = request ? getRepairStatusBadgeClasses(request.status) : null;
  const showTireRef =
    request &&
    isTireChangeInterventionClient(request.nature_intervention) &&
    Boolean(request.tire_reference?.trim());
  const isMrouge = isSrmFmOwner(request?.proprietaire);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="animate-drawer-in relative z-10 w-full max-w-2xl bg-white h-full border-l border-slate-200 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 bg-slate-50/50 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 truncate">
              {request
                ? `${request.request_number} · ${request.matricule}`
                : 'Chargement de la demande...'}
            </h2>
            {request && (
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {request.marque_modele} · {request.proprietaire} · Créée le{' '}
                {formatDateTimeFR(request.created_at)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {request && request.status !== 'CLOTUREE' && (
              <button
                type="button"
                onClick={() => onEdit(request)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Pencil className="w-3.5 h-3.5" />
                Modifier
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
              {error}
            </div>
          )}

          {loading || !request ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-24 bg-slate-100 rounded-xl" />
              <div className="h-44 bg-slate-100 rounded-xl" />
            </div>
          ) : (
            <>
              {/* Status + Complete Procedure */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  {badge && (
                    <span
                      className={`inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold border rounded-lg ${badge.bg} ${badge.text}`}
                    >
                      <span className={`w-2 h-2 rounded-xs ${badge.dot}`} />
                      {badge.label}
                    </span>
                  )}

                  {request.status !== 'CLOTUREE' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onCompleteProcedure(request);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      COMPLÉTER LA PROCÉDURE
                    </button>
                  )}
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Propriétaire</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {request.proprietaire}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Affectation</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {request.affectation || 'Non renseignée'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Kilométrage</dt>
                    <dd className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                      {formatKilometrageFR(request.kilometrage)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Conducteur</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">{request.conducteur}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">N° TEL</dt>
                    <dd className="font-mono-tabular text-slate-900 mt-0.5">{request.telephone}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Entretien demandé</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {request.nature_intervention}
                    </dd>
                  </div>
                  {showTireRef && (
                    <div className="col-span-2 sm:col-span-3">
                      <dt className="text-xs text-slate-500">Réf. : (Référence des pneus)</dt>
                      <dd className="font-mono-tabular font-semibold text-blue-800 mt-0.5">
                        {request.tire_reference}
                      </dd>
                    </div>
                  )}
                  {request.prestataire && (
                    <div className="col-span-2 sm:col-span-3">
                      <dt className="text-xs text-slate-500">Prestataire</dt>
                      <dd className="font-semibold text-indigo-900 mt-0.5">
                        {request.prestataire}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Transmission & Milestones Summary (no raw body text shown) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Mail className="w-3.5 h-3.5 text-blue-600" />
                    Suivi Outlook
                  </div>
                  <div className="text-slate-600">
                    {request.outlook_sent_confirmed === 1 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Envoyé le {formatDateTimeFR(request.outlook_sent_at)}
                      </span>
                    ) : (
                      'Non encore envoyé'
                    )}
                  </div>
                  {request.reminder_count > 0 && (
                    <div className="text-amber-700 font-mono-tabular">
                      Rappels envoyés : {request.reminder_count}
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                    Suivi Conducteur (WhatsApp)
                  </div>
                  <div className="text-slate-600">
                    {request.whatsapp_sent_confirmed === 1 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Conducteur informé le {formatDateTimeFR(request.whatsapp_sent_at)}
                      </span>
                    ) : (
                      'En attente d’information du conducteur'
                    )}
                  </div>
                </div>
              </div>

              {/* M-ROUGE Interventions & Quotes Summary */}
              {isMrouge && (
                <section className="border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-slate-700" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Avis d’entretien & comparatif des 3 devis
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {request.interventions.length > 0 && (
                        <a
                          href={`${request.avisPdfPath}?download=1`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" />
                          PDF Avis
                        </a>
                      )}
                      {request.status !== 'CLOTUREE' && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenMrougeAvis(request);
                          }}
                          className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                        >
                          Éditer avis / devis
                        </button>
                      )}
                    </div>
                  </div>

                  {request.interventions.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Aucune prestation encore enregistrée pour cet avis d’entretien.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                              <th className="py-2 px-2.5">Prestation</th>
                              <th className="py-2 px-2.5 text-center">Qté</th>
                              <th className="py-2 px-2.5 text-right">Devis 1</th>
                              <th className="py-2 px-2.5 text-right">Devis 2</th>
                              <th className="py-2 px-2.5 text-right">Devis 3</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {request.interventions.map((interv) => {
                              const m1 = request.quotes[0]?.items.find(
                                (it) => it.intervention_id === interv.id
                              )?.montant;
                              const m2 = request.quotes[1]?.items.find(
                                (it) => it.intervention_id === interv.id
                              )?.montant;
                              const m3 = request.quotes[2]?.items.find(
                                (it) => it.intervention_id === interv.id
                              )?.montant;
                              return (
                                <tr key={interv.id}>
                                  <td className="py-2 px-2.5 font-medium text-slate-800">
                                    {interv.prestation}
                                  </td>
                                  <td className="py-2 px-2.5 text-center font-mono-tabular">
                                    {interv.quantite}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-tabular">
                                    {m1 !== null && m1 !== undefined ? `${m1} DH` : '—'}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-tabular">
                                    {m2 !== null && m2 !== undefined ? `${m2} DH` : '—'}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono-tabular">
                                    {m3 !== null && m3 !== undefined ? `${m3} DH` : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                        {request.quotes.map((q) => (
                          <div
                            key={q.quote_number}
                            className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-0.5"
                          >
                            <div className="font-semibold text-slate-900">
                              Devis N° {q.quote_number} : {q.prestataire || '—'}
                            </div>
                            <div className="text-slate-500">N° SNTL : {q.numero_sntl || '—'}</div>
                            <div className="font-mono-tabular font-semibold text-slate-800">
                              Total : {q.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} DH
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Chronological History */}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Historique et traçabilité ({history.length})
                </h3>
                {history.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun événement enregistré.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {history.map((h) => (
                      <div key={h.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2 text-slate-500">
                          <span className="font-semibold text-slate-700">{h.event_type}</span>
                          <span className="font-mono-tabular">
                            {formatDateTimeFR(h.created_at)}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{h.description}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
