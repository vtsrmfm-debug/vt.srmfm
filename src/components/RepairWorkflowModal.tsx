import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  Upload,
  X,
} from 'lucide-react';
import type { RepairRequest, RepairStatusCode } from '../types';
import {
  formatBytes,
  formatDateTimeFR,
  formatKilometrageFR,
  getRepairStatusBadgeClasses,
} from '../utils/format';
import { isWafaTireOnlyRequest } from '../../shared/messages';

interface RepairWorkflowModalProps {
  open: boolean;
  request: RepairRequest | null;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onReturnToDashboard: () => void;
  onOpenMrougeAvis: (req: RepairRequest) => void;
  onOpenSettings: () => void;
}

type WorkflowStage =
  | 'chaabi_ask_bc'
  | 'chaabi_case_a_whatsapp'
  | 'chaabi_case_b_ask_reminder'
  | 'chaabi_case_b_send_reminder'
  | 'chaabi_reminder_sent_done'
  | 'wafa_tire_send_outlook'
  | 'wafa_ask_response'
  | 'wafa_case_b_ask_reminder'
  | 'wafa_case_b_send_reminder'
  | 'wafa_reminder_sent_done'
  | 'wafa_step'
  | 'mrouge_pre_avis'
  | 'mrouge_outlook_send'
  | 'mrouge_sent_done'
  | 'mrouge_post_transmission'
  | 'ask_close'
  | 'closed_done';

export function RepairWorkflowModal({
  open,
  request,
  onClose,
  onRefresh,
  onReturnToDashboard,
  onOpenMrougeAvis,
  onOpenSettings,
}: RepairWorkflowModalProps) {
  const [currentReq, setCurrentReq] = useState<RepairRequest | null>(request);
  const [stage, setStage] = useState<WorkflowStage>('chaabi_ask_bc');
  const [whatsappOpened, setWhatsappOpened] = useState(false);
  const [prestataireInput, setPrestataireInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outlookOpened, setOutlookOpened] = useState(false);
  const signedInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !request) return;
    setCurrentReq(request);
    setPrestataireInput(request.prestataire || '');
    setWhatsappOpened(Boolean(request.whatsapp_prepared_at));
    setError(null);
    setOutlookOpened(false);

    const owner = request.proprietaire.trim().toUpperCase();
    if (request.status === 'CLOTUREE') {
      setStage('closed_done');
      return;
    }

    if (owner === 'CHAABI LLD') {
      if (
        request.whatsapp_sent_confirmed === 1 ||
        request.status === 'CONDUCTEUR_INFORME' ||
        request.status === 'ORIENTE_PRESTATAIRE'
      ) {
        setStage('ask_close');
      } else if (
        request.bc_received === 1 ||
        request.status === 'BC_RECU' ||
        request.status === 'CONDUCTEUR_A_INFORMER'
      ) {
        setStage('chaabi_case_a_whatsapp');
      } else {
        setStage('chaabi_ask_bc');
      }
    } else if (owner === 'WAFA LLD') {
      const isWafaTireOnly = isWafaTireOnlyRequest(
        request.proprietaire,
        request.nature_intervention
      );
      if (
        request.whatsapp_sent_confirmed === 1 ||
        request.status === 'CONDUCTEUR_INFORME' ||
        request.status === 'ORIENTE_PRESTATAIRE'
      ) {
        setStage('ask_close');
      } else if (isWafaTireOnly) {
        if (
          request.response_received === 1 ||
          request.status === 'CONDUCTEUR_A_INFORMER' ||
          request.status === 'PRESTATAIRE_RENSEIGNE'
        ) {
          setStage('wafa_step');
        } else if (
          request.status === 'DEMANDE_ENREGISTREE' &&
          !request.outlook_sent_confirmed
        ) {
          setStage('wafa_tire_send_outlook');
        } else {
          setStage('wafa_ask_response');
        }
      } else {
        setStage('wafa_step');
      }
    } else {
      // M-ROUGE
      const hasInterventions = request.interventions && request.interventions.length > 0;
      if (!hasInterventions) {
        setStage('mrouge_pre_avis');
      } else if (!request.avis_sent_at && !request.outlook_sent_confirmed) {
        setStage('mrouge_outlook_send');
      } else {
        setStage('mrouge_post_transmission');
      }
    }
  }, [open, request]);

  if (!open || !currentReq) return null;

  const badge = getRepairStatusBadgeClasses(currentReq.status);

  const handleChaabiBcOui = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/mark-bc-received`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Impossible de mettre à jour la réception du BC.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
      setStage('chaabi_case_a_whatsapp');
    } catch {
      setError('Erreur de connexion au serveur.');
    } finally {
      setBusy(false);
    }
  };

  const handleWafaResponseOui = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/mark-response-received`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Impossible de mettre à jour la réception de la réponse.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
      setStage('wafa_step');
    } catch {
      setError('Erreur de connexion au serveur.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWafaPrestataire = async () => {
    const trimmed = prestataireInput.trim();
    if (!trimmed) {
      setError('Veuillez renseigner le nom du prestataire.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/prestataire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prestataire: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la sauvegarde du prestataire.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
    } catch {
      setError('Erreur réseau.');
    } finally {
      setBusy(false);
    }
  };

  const handleWhatsappPrepare = async () => {
    setWhatsappOpened(true);
    await fetch(`/api/repairs/${currentReq.id}/whatsapp-prepare`, { method: 'POST' }).catch(
      () => {}
    );
    await onRefresh();
  };

  const handleWhatsappConfirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/whatsapp-confirm`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erreur lors de la confirmation de l'envoi WhatsApp.");
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
      setStage('ask_close');
    } catch {
      setError('Erreur réseau.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordOutlookOpen = async (isReminder: boolean) => {
    setOutlookOpened(true);
    await fetch(`/api/repairs/${currentReq.id}/outlook-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isReminder }),
    }).catch(() => {});
    await onRefresh();
  };

  const triggerMrougePdfDownload = () => {
    const pdfHref =
      currentReq.hasSignedAvis && currentReq.signedAvisRelativePath
        ? `${currentReq.signedAvisRelativePath}?download=1`
        : `${currentReq.avisPdfPath}?download=1`;
    const a = document.createElement('a');
    a.href = pdfHref;
    a.download =
      currentReq.hasSignedAvis && currentReq.signed_avis_original_name
        ? currentReq.signed_avis_original_name
        : `Avis_Entretien_${currentReq.matricule}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleConfirmManualOutlook = async (isReminder: boolean, nextStage: WorkflowStage) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/outlook-confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isReminder }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Impossible de confirmer l'envoi.");
        return;
      }
      setCurrentReq(data.request);
      setOutlookOpened(false);
      await onRefresh();
      setStage(nextStage);
    } catch {
      setError('Erreur réseau.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseProcedure = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/close`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Impossible de clôturer la procédure.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
      setStage('closed_done');
    } catch {
      setError('Erreur réseau.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadSignedAvis = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/repairs/${currentReq.id}/upload-signed-avis`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors du chargement du PDF signé.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
    } catch {
      setError('Erreur réseau lors du chargement du fichier.');
    } finally {
      setBusy(false);
      if (signedInputRef.current) signedInputRef.current.value = '';
    }
  };

  const handleUpdateOtStatus = async (status: RepairStatusCode) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/ot-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la mise à jour du statut OT.');
        return;
      }
      setCurrentReq(data.request);
      await onRefresh();
    } catch {
      setError('Erreur réseau.');
    } finally {
      setBusy(false);
    }
  };

  const renderOutlookRecipientsSummary = (
    recipientsTo: string[],
    recipientsCc: string[],
    recipientsBcc: string[],
    subject: string
  ) => {
    const hasRecipients =
      recipientsTo.length > 0 || recipientsCc.length > 0 || recipientsBcc.length > 0;

    return (
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
        <div className="font-semibold text-slate-800">
          Destinataires configurés ({currentReq.proprietaire}) :
        </div>
        {!hasRecipients ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-amber-800">
            <span>Aucun destinataire configuré pour {currentReq.proprietaire}.</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="font-semibold underline"
            >
              Configurer dans Paramètres
            </button>
          </div>
        ) : (
          <div className="space-y-1 text-slate-700 font-mono-tabular">
            <div>
              <span className="font-sans font-medium text-slate-500">À : </span>
              {recipientsTo.length > 0 ? recipientsTo.join(', ') : '—'}
            </div>
            {recipientsCc.length > 0 && (
              <div>
                <span className="font-sans font-medium text-slate-500">Cc : </span>
                {recipientsCc.join(', ')}
              </div>
            )}
            {recipientsBcc.length > 0 && (
              <div>
                <span className="font-sans font-medium text-slate-500">Cci : </span>
                {recipientsBcc.join(', ')}
              </div>
            )}
            <div className="font-sans pt-0.5">
              <span className="font-medium text-slate-500">Objet : </span>
              <span className="text-slate-900">{subject}</span>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repair-workflow-title"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 bg-slate-50/50">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 id="repair-workflow-title" className="text-base font-semibold text-slate-900 truncate">
                Compléter la procédure · {currentReq.matricule}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold border rounded ${badge.bg} ${badge.text}`}
              >
                <span className={`w-1.5 h-1.5 rounded-xs ${badge.dot}`} />
                {badge.label}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentReq.request_number} · {currentReq.proprietaire} · {currentReq.conducteur} (
              {currentReq.telephone}) · {formatKilometrageFR(currentReq.kilometrage)}
            </p>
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
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* CHAABI LLD — Question BC */}
          {stage === 'chaabi_ask_bc' && (
            <div className="space-y-5">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900">
                Avez-vous reçu le bon de commande relatif à la réparation demandée ?
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStage('chaabi_case_b_ask_reminder')}
                  className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  NON
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleChaabiBcOui}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                >
                  {busy ? 'Enregistrement...' : 'OUI'}
                </button>
              </div>
            </div>
          )}

          {/* CHAABI LLD Case A — WhatsApp au conducteur (sans afficher le texte du message) */}
          {stage === 'chaabi_case_a_whatsapp' && (
            <div className="space-y-4">
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-950 leading-relaxed">
                Vous avez reçu le bon de commande. Veuillez informer le conducteur et orienter le véhicule vers le prestataire pour effectuer les réparations/entretiens demandés.
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 flex items-center justify-between">
                <span>
                  Conducteur : <strong>{currentReq.conducteur}</strong>
                </span>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {currentReq.telephone}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <a
                  href={currentReq.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleWhatsappPrepare}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  <MessageCircle className="w-4 h-4" />
                  ENVOYER WHATSAPP
                </a>

                {whatsappOpened && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleWhatsappConfirm}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-lg disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmer l’envoi WhatsApp effectué
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CHAABI LLD Case B — Ask reminder */}
          {stage === 'chaabi_case_b_ask_reminder' && (
            <div className="space-y-5">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm font-medium text-amber-950">
                Souhaitez-vous envoyer un rappel concernant cette demande ?
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnToDashboard();
                  }}
                  className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  NON
                </button>
                <button
                  type="button"
                  onClick={() => setStage('chaabi_case_b_send_reminder')}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  OUI
                </button>
              </div>
            </div>
          )}

          {/* CHAABI LLD Case B — Send reminder via Outlook */}
          {stage === 'chaabi_case_b_send_reminder' && (() => {
            const hasRecipients =
              currentReq.outlookRecipients.length > 0 ||
              currentReq.outlookCc.length > 0 ||
              currentReq.outlookBcc.length > 0;

            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-700">
                  Envoi d’un rappel concernant la demande <strong>{currentReq.request_number}</strong>{' '}
                  (rappels déjà envoyés :{' '}
                  <span className="font-mono-tabular font-semibold">
                    {currentReq.reminder_count || 0}
                  </span>
                  ).
                </p>

                {renderOutlookRecipientsSummary(
                  currentReq.outlookRecipients,
                  currentReq.outlookCc,
                  currentReq.outlookBcc,
                  currentReq.outlookReminderSubject || ''
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {currentReq.outlookReminderWebUrl && hasRecipients && (
                    <a
                      href={currentReq.outlookReminderWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void handleRecordOutlookOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ouvrir dans Outlook Web
                    </a>
                  )}
                  <a
                    href={`/api/repairs/${currentReq.id}/outlook-eml?kind=reminder`}
                    onClick={() => void handleRecordOutlookOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger brouillon (.eml)
                  </a>
                </div>

                {outlookOpened && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5 text-xs text-amber-950">
                    <div className="font-semibold">
                      Avez-vous cliqué sur « Envoyer » dans Outlook ?
                    </div>
                    <p className="text-amber-900">
                      L’ouverture d’Outlook ne compte pas comme un envoi. Confirmez ci-dessous uniquement après avoir envoyé le courriel.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOutlookOpened(false)}
                        className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Pas encore envoyé
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleConfirmManualOutlook(true, 'chaabi_reminder_sent_done')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {busy ? 'Validation...' : 'J’ai envoyé le courriel — Confirmer'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    FERMER
                  </button>

                  <a
                    href={hasRecipients ? currentReq.outlookReminderMailtoUrl || '#' : '#'}
                    onClick={(e) => {
                      setError(null);
                      if (!hasRecipients) {
                        e.preventDefault();
                        setError(
                          'Aucun destinataire Outlook configuré pour CHAABI LLD. Configurez les adresses dans Paramètres.'
                        );
                        return;
                      }
                      void handleRecordOutlookOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <Mail className="w-4 h-4" />
                    ENVOYER MESSAGE VIA OUTLOOK
                  </a>
                </div>
              </div>
            );
          })()}

          {stage === 'chaabi_reminder_sent_done' && (
            <div className="space-y-5">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 text-sm text-emerald-950">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Rappel envoyé avec succès.</div>
                  <p className="text-xs text-emerald-800 mt-1">
                    La demande reste active dans la liste en attente du bon de commande (total rappels :{' '}
                    <span className="font-mono-tabular font-semibold">{currentReq.reminder_count}</span>).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  FERMER ET QUITTER
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnToDashboard();
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  RETOUR À LA PAGE PRINCIPALE
                </button>
              </div>
            </div>
          )}

          {/* WAFA LLD (changement exclusif des pneus) — Envoi initial Outlook */}
          {stage === 'wafa_tire_send_outlook' && (() => {
            const hasRecipients =
              currentReq.outlookRecipients.length > 0 ||
              currentReq.outlookCc.length > 0 ||
              currentReq.outlookBcc.length > 0;

            return (
              <div className="space-y-4">
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-950">
                  Demande de changement exclusif des pneus (WAFA LLD). Transmettez d’abord la demande par e-mail via Outlook pour passer au statut « En attente de réponse ».
                </div>

                {renderOutlookRecipientsSummary(
                  currentReq.outlookRecipients,
                  currentReq.outlookCc,
                  currentReq.outlookBcc,
                  currentReq.outlookSubject
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {currentReq.outlookWebUrl && hasRecipients && (
                    <a
                      href={currentReq.outlookWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void handleRecordOutlookOpen(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ouvrir dans Outlook Web
                    </a>
                  )}
                  <a
                    href={`/api/repairs/${currentReq.id}/outlook-eml`}
                    onClick={() => void handleRecordOutlookOpen(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger brouillon (.eml)
                  </a>
                </div>

                {outlookOpened && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5 text-xs text-amber-950">
                    <div className="font-semibold">
                      Avez-vous cliqué sur « Envoyer » dans Outlook ?
                    </div>
                    <p className="text-amber-900">
                      Confirmez ci-dessous uniquement après avoir envoyé le courriel à WAFA LLD.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOutlookOpened(false)}
                        className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Pas encore envoyé
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleConfirmManualOutlook(false, 'wafa_ask_response')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {busy ? 'Validation...' : 'J’ai envoyé le courriel — Confirmer'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    FERMER
                  </button>
                  <a
                    href={hasRecipients ? currentReq.outlookMailtoUrl || '#' : '#'}
                    onClick={(e) => {
                      setError(null);
                      if (!hasRecipients) {
                        e.preventDefault();
                        setError(
                          'Aucun destinataire Outlook configuré pour WAFA LLD. Configurez les adresses dans Paramètres.'
                        );
                        return;
                      }
                      void handleRecordOutlookOpen(false);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <Mail className="w-4 h-4" />
                    ENVOYER MESSAGE VIA OUTLOOK
                  </a>
                </div>
              </div>
            );
          })()}

          {/* WAFA LLD (changement exclusif des pneus) — Question réception réponse */}
          {stage === 'wafa_ask_response' && (
            <div className="space-y-5">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900">
                Avez-vous reçu la réponse de WAFA LLD concernant la demande de changement des pneus ?
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStage('wafa_case_b_ask_reminder')}
                  className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  NON
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleWafaResponseOui}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                >
                  {busy ? 'Enregistrement...' : 'OUI'}
                </button>
              </div>
            </div>
          )}

          {/* WAFA LLD (changement exclusif des pneus) — Proposition rappel */}
          {stage === 'wafa_case_b_ask_reminder' && (
            <div className="space-y-5">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm font-medium text-amber-950">
                Souhaitez-vous envoyer un rappel à WAFA LLD concernant cette demande ?
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnToDashboard();
                  }}
                  className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  NON
                </button>
                <button
                  type="button"
                  onClick={() => setStage('wafa_case_b_send_reminder')}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  OUI
                </button>
              </div>
            </div>
          )}

          {/* WAFA LLD (changement exclusif des pneus) — Envoi rappel Outlook */}
          {stage === 'wafa_case_b_send_reminder' && (() => {
            const hasRecipients =
              currentReq.outlookRecipients.length > 0 ||
              currentReq.outlookCc.length > 0 ||
              currentReq.outlookBcc.length > 0;

            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-700">
                  Envoi d’un rappel à WAFA LLD concernant la demande <strong>{currentReq.request_number}</strong>{' '}
                  (rappels déjà envoyés :{' '}
                  <span className="font-mono-tabular font-semibold">
                    {currentReq.reminder_count || 0}
                  </span>
                  ).
                </p>

                {renderOutlookRecipientsSummary(
                  currentReq.outlookRecipients,
                  currentReq.outlookCc,
                  currentReq.outlookBcc,
                  currentReq.outlookReminderSubject || ''
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {currentReq.outlookReminderWebUrl && hasRecipients && (
                    <a
                      href={currentReq.outlookReminderWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void handleRecordOutlookOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ouvrir dans Outlook Web
                    </a>
                  )}
                  <a
                    href={`/api/repairs/${currentReq.id}/outlook-eml?kind=reminder`}
                    onClick={() => void handleRecordOutlookOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger brouillon (.eml)
                  </a>
                </div>

                {outlookOpened && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5 text-xs text-amber-950">
                    <div className="font-semibold">
                      Avez-vous cliqué sur « Envoyer » dans Outlook ?
                    </div>
                    <p className="text-amber-900">
                      L’ouverture d’Outlook ne compte pas comme un envoi. Confirmez ci-dessous uniquement après avoir envoyé le courriel.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOutlookOpened(false)}
                        className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Pas encore envoyé
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleConfirmManualOutlook(true, 'wafa_reminder_sent_done')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {busy ? 'Validation...' : 'J’ai envoyé le courriel — Confirmer'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    FERMER
                  </button>

                  <a
                    href={hasRecipients ? currentReq.outlookReminderMailtoUrl || '#' : '#'}
                    onClick={(e) => {
                      setError(null);
                      if (!hasRecipients) {
                        e.preventDefault();
                        setError(
                          'Aucun destinataire Outlook configuré pour WAFA LLD. Configurez les adresses dans Paramètres.'
                        );
                        return;
                      }
                      void handleRecordOutlookOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <Mail className="w-4 h-4" />
                    ENVOYER MESSAGE VIA OUTLOOK
                  </a>
                </div>
              </div>
            );
          })()}

          {stage === 'wafa_reminder_sent_done' && (
            <div className="space-y-5">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 text-sm text-emerald-950">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Rappel envoyé avec succès.</div>
                  <p className="text-xs text-emerald-800 mt-1">
                    La demande reste active avec le statut « En attente de réponse » (total rappels :{' '}
                    <span className="font-mono-tabular font-semibold">{currentReq.reminder_count}</span>).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  FERMER ET QUITTER
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnToDashboard();
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  RETOUR À LA PAGE PRINCIPALE
                </button>
              </div>
            </div>
          )}

          {/* WAFA LLD Step */}
          {stage === 'wafa_step' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  PRESTATAIRE :
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={prestataireInput}
                    onChange={(e) => setPrestataireInput(e.target.value)}
                    placeholder="ex : FAOUZI VIP"
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveWafaPrestataire}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
                  >
                    Enregistrer
                  </button>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 flex items-center justify-between">
                <span>
                  Conducteur : <strong>{currentReq.conducteur}</strong>
                </span>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {currentReq.telephone}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {currentReq.prestataire?.trim() ? (
                  <a
                    href={currentReq.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleWhatsappPrepare}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageCircle className="w-4 h-4" />
                    ENVOYER WHATSAPP
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-400 bg-slate-200 rounded-lg cursor-not-allowed"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Renseignez d’abord le prestataire
                  </button>
                )}

                {whatsappOpened && currentReq.prestataire?.trim() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleWhatsappConfirm}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-lg"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmer l’envoi WhatsApp effectué
                  </button>
                )}
              </div>
            </div>
          )}

          {/* M-ROUGE: Pre-Avis */}
          {stage === 'mrouge_pre_avis' && (
            <div className="space-y-4">
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-950">
                L’avis d’entretien (description des interventions et 3 devis comparatifs) n’a pas encore été établi pour ce véhicule M-ROUGE.
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  FERMER
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMrougeAvis(currentReq);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  <FileText className="w-4 h-4" />
                  ÉTABLIR AVIS D’ENTRETIEN
                </button>
              </div>
            </div>
          )}

          {/* M-ROUGE Part 5: Transmission par Outlook */}
          {stage === 'mrouge_outlook_send' && (() => {
            const hasRecipients =
              currentReq.outlookRecipients.length > 0 ||
              currentReq.outlookCc.length > 0 ||
              currentReq.outlookBcc.length > 0;

            return (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Document PDF de l’avis d’entretien :
                    </span>
                    <div className="flex items-center gap-2">
                      <a
                        href={`${currentReq.avisPdfPath}?download=1`}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger PDF généré
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenMrougeAvis(currentReq);
                        }}
                        className="text-slate-600 hover:text-slate-900 underline"
                      >
                        Modifier devis
                      </button>
                    </div>
                  </div>

                  {currentReq.hasSignedAvis ? (
                    <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-emerald-900">
                      <span className="inline-flex items-center gap-1.5 font-medium truncate">
                        <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        PDF signé prêt : {currentReq.signed_avis_original_name} (
                        {formatBytes(currentReq.signed_avis_size_bytes || 0)})
                      </span>
                      <button
                        type="button"
                        onClick={() => signedInputRef.current?.click()}
                        className="text-xs font-semibold underline shrink-0"
                      >
                        Remplacer
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <span className="text-slate-600">
                        Par défaut, le PDF généré est utilisé. Vous pouvez aussi importer le PDF signé :
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => signedInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Importer PDF signé (optionnel)
                      </button>
                    </div>
                  )}

                  <input
                    ref={signedInputRef}
                    type="file"
                    accept=".pdf"
                    onChange={(e) => handleUploadSignedAvis(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </div>

                {renderOutlookRecipientsSummary(
                  currentReq.outlookRecipients,
                  currentReq.outlookCc,
                  currentReq.outlookBcc,
                  currentReq.outlookSubject
                )}

                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950 space-y-1">
                  <div className="font-semibold">Pièce jointe PDF dans Outlook :</div>
                  <p>
                    L’ouverture directe d’Outlook (<span className="font-mono-tabular">mailto:</span> ou Outlook Web) ne permet pas de joindre automatiquement un fichier PDF. Lorsque vous cliquez sur <strong>ENVOYER MESSAGE VIA OUTLOOK</strong>, le PDF est téléchargé automatiquement : sélectionnez-le et joignez-le dans Outlook avant d’envoyer. Vous pouvez aussi utiliser le brouillon <strong>.eml</strong> qui intègre déjà le PDF.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {currentReq.outlookWebUrl && hasRecipients && (
                    <a
                      href={currentReq.outlookWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void handleRecordOutlookOpen(false);
                        triggerMrougePdfDownload();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ouvrir dans Outlook Web (+ PDF)
                    </a>
                  )}
                  <a
                    href={`/api/repairs/${currentReq.id}/outlook-eml`}
                    onClick={() => void handleRecordOutlookOpen(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger brouillon (.eml avec PDF joint)
                  </a>
                </div>

                {outlookOpened && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5 text-xs text-amber-950">
                    <div className="font-semibold">
                      Avez-vous joint le PDF et cliqué sur « Envoyer » dans Outlook ?
                    </div>
                    <p className="text-amber-900">
                      L’ouverture d’Outlook ne marque pas l’avis d’entretien comme envoyé. Confirmez ci-dessous uniquement après avoir envoyé le courriel.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOutlookOpened(false)}
                        className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Pas encore envoyé
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleConfirmManualOutlook(false, 'mrouge_sent_done')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {busy ? 'Validation...' : 'J’ai envoyé l’avis d’entretien — Confirmer'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    FERMER
                  </button>
                  <a
                    href={hasRecipients ? currentReq.outlookMailtoUrl || '#' : '#'}
                    onClick={(e) => {
                      setError(null);
                      if (!hasRecipients) {
                        e.preventDefault();
                        setError(
                          'Aucun destinataire Outlook configuré pour M-ROUGE. Configurez les adresses dans Paramètres.'
                        );
                        return;
                      }
                      void handleRecordOutlookOpen(false);
                      triggerMrougePdfDownload();
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    <Mail className="w-4 h-4" />
                    ENVOYER MESSAGE VIA OUTLOOK
                  </a>
                </div>
              </div>
            );
          })()}

          {stage === 'mrouge_sent_done' && (
            <div className="space-y-5">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 text-sm text-emerald-950">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Avis d’entretien transmis avec succès au service régional.
                  </div>
                  <p className="text-xs text-emerald-800 mt-1">
                    La demande reste en cours (« En attente de l’OT ») jusqu’à réception de l’ordre de travaux et clôture.
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  FERMER
                </button>
              </div>
            </div>
          )}

          {/* M-ROUGE Part 5.6: Post-transmission OT & Clôture */}
          {stage === 'mrouge_post_transmission' && (
            <div className="space-y-5">
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-950 space-y-1">
                <div className="font-semibold">
                  Avis d’entretien déjà transmis le {formatDateTimeFR(currentReq.avis_sent_at || currentReq.outlook_sent_at)}.
                </div>
                <div>Suivez l’avancement de l’ordre de travaux (OT) ou clôturez la procédure ci-dessous.</div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Avancement de l’ordre de travaux (OT) :
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { code: 'EN_ATTENTE_OT', label: "En attente de l'OT" },
                      { code: 'OT_RECU', label: 'OT reçu' },
                      { code: 'REPARATION_EN_COURS', label: 'Réparation en cours' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      disabled={busy}
                      onClick={() => handleUpdateOtStatus(opt.code)}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                        currentReq.status === opt.code
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  <a
                    href={`${currentReq.avisPdfPath}?download=1`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF Avis
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setOutlookOpened(false);
                      setStage('mrouge_outlook_send');
                    }}
                    className="px-3 py-2 text-xs font-medium text-blue-700 hover:underline"
                  >
                    Réexpédier par Outlook
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setStage('ask_close')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  <Lock className="w-3.5 h-3.5" />
                  CLÔTURER LA PROCÉDURE
                </button>
              </div>
            </div>
          )}

          {/* Ask Close Confirmation */}
          {stage === 'ask_close' && (
            <div className="space-y-5">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900">
                Voulez-vous clôturer cette procédure ?
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  NON
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCloseProcedure}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
                >
                  {busy ? 'Clôture...' : 'OUI'}
                </button>
              </div>
            </div>
          )}

          {/* Closed Done Confirmation */}
          {stage === 'closed_done' && (
            <div className="space-y-5">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 text-sm text-emerald-950">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Procédure clôturée avec succès.</div>
                  <p className="text-xs text-emerald-800 mt-1">
                    Cette demande a été transférée vers « Historique des demandes clôturées ».
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReturnToDashboard();
                  }}
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  FERMER
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
