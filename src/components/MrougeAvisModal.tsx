import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { RepairQuote, RepairRequest } from '../types';
import { formatKilometrageFR, isTireChangeInterventionClient } from '../utils/format';

interface MrougeAvisModalProps {
  open: boolean;
  request: RepairRequest | null;
  onClose: () => void;
  onUpdated: (updated: RepairRequest) => void;
}

interface InterventionDraft {
  id?: number;
  prestation: string;
  quantite: string;
}

function makeInitialRows(req: RepairRequest): InterventionDraft[] {
  if (req.interventions && req.interventions.length > 0) {
    return req.interventions.map((it) => ({
      id: it.id,
      prestation: it.prestation,
      quantite: it.quantite,
    }));
  }
  return [
    { prestation: '', quantite: '1' },
    { prestation: '', quantite: '1' },
    { prestation: '', quantite: '1' },
    { prestation: '', quantite: '1' },
  ];
}

function buildQuotesState(req: RepairRequest): RepairQuote[] {
  if (req.quotes && req.quotes.length === 3) {
    return req.quotes.map((q) => ({
      ...q,
      items: q.items.map((it) => ({ ...it })),
    }));
  }
  return ([1, 2, 3] as const).map((num) => ({
    quote_number: num,
    prestataire: '',
    adresse: '',
    numero_sntl: '',
    items: req.interventions.map((it, idx) => ({
      intervention_id: it.id || 0,
      prestation: it.prestation,
      quantite: it.quantite,
      montant: null,
      sort_order: idx,
    })),
    total: 0,
  }));
}

export function MrougeAvisModal({
  open,
  request,
  onClose,
  onUpdated,
}: MrougeAvisModalProps) {
  const [step, setStep] = useState<'interventions' | 'quotes'>('interventions');
  const [currentReq, setCurrentReq] = useState<RepairRequest | null>(request);
  const [rows, setRows] = useState<InterventionDraft[]>([]);
  const [interventionsSaved, setInterventionsSaved] = useState(false);
  const [editingInterventions, setEditingInterventions] = useState(true);

  const [quotes, setQuotes] = useState<RepairQuote[]>([]);
  const [quotesSaved, setQuotesSaved] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !request) return;
    setCurrentReq(request);
    setRows(makeInitialRows(request));
    const hasSavedInterv = Boolean(request.interventions && request.interventions.length > 0);
    setInterventionsSaved(hasSavedInterv);
    setEditingInterventions(!hasSavedInterv);
    setQuotes(buildQuotesState(request));
    setQuotesSaved(Boolean(request.avis_established_at));
    setStep('interventions');
    setError(null);
    setSuccessMsg(null);
  }, [open, request]);

  if (!open || !currentReq) return null;

  const isTire =
    isTireChangeInterventionClient(currentReq.nature_intervention) &&
    Boolean(currentReq.tire_reference?.trim());

  const handleSaveInterventions = async () => {
    setError(null);
    setSuccessMsg(null);
    const nonEmpty = rows.filter((r) => r.prestation.trim().length > 0);
    if (nonEmpty.length === 0) {
      setError('Veuillez saisir au moins une prestation dans le tableau.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/interventions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          interventions: nonEmpty.map((r, idx) => ({
            id: r.id,
            prestation: r.prestation.trim(),
            quantite: r.quantite.trim() || '1',
            sort_order: idx,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erreur lors de l'enregistrement des interventions.");
        return;
      }
      const updated = data.request as RepairRequest;
      setCurrentReq(updated);
      setRows(makeInitialRows(updated));
      setQuotes(buildQuotesState(updated));
      setInterventionsSaved(true);
      setEditingInterventions(false);
      setSuccessMsg('Description des réparations / entretiens enregistrée.');
      onUpdated(updated);
    } catch {
      setError('Erreur réseau lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuoteMetaChange = (
    quoteNum: 1 | 2 | 3,
    field: 'prestataire' | 'adresse' | 'numero_sntl',
    value: string
  ) => {
    setQuotes((prev) =>
      prev.map((q) => (q.quote_number === quoteNum ? { ...q, [field]: value } : q))
    );
  };

  const handleQuoteAmountChange = (
    quoteNum: 1 | 2 | 3,
    interventionId: number,
    rawValue: string
  ) => {
    const parsed = rawValue.trim() === '' ? null : Number(rawValue.replace(',', '.'));
    setQuotes((prev) =>
      prev.map((q) => {
        if (q.quote_number !== quoteNum) return q;
        const nextItems = q.items.map((it) =>
          it.intervention_id === interventionId
            ? {
                ...it,
                montant:
                  parsed !== null && Number.isFinite(parsed) ? parsed : null,
              }
            : it
        );
        const total = nextItems.reduce(
          (acc, it) => acc + (it.montant !== null ? it.montant : 0),
          0
        );
        return { ...q, items: nextItems, total };
      })
    );
  };

  const handleSaveQuotes = async (finalize = true) => {
    setError(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/repairs/${currentReq.id}/quotes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          finalize,
          quotes: quotes.map((q) => ({
            quote_number: q.quote_number,
            prestataire: q.prestataire.trim(),
            adresse: q.adresse.trim(),
            numero_sntl: q.numero_sntl.trim(),
            items: q.items.map((it) => ({
              intervention_id: it.intervention_id,
              montant: it.montant,
            })),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erreur lors de l'enregistrement des devis.");
        return;
      }
      const updated = data.request as RepairRequest;
      setCurrentReq(updated);
      setQuotes(buildQuotesState(updated));
      setQuotesSaved(true);
      setSuccessMsg("Les 3 devis comparatifs et l'avis d'entretien ont été enregistrés.");
      onUpdated(updated);
    } catch {
      setError('Erreur réseau lors de la sauvegarde des devis.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mrouge-avis-title"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 bg-slate-50/50 rounded-t-xl shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-slate-800" />
              <h2 id="mrouge-avis-title" className="text-lg font-semibold text-slate-900">
                Avis d’entretien SRM-FM (M-rouge) · {currentReq.matricule}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentReq.request_number} · {currentReq.marque_modele} ·{' '}
              {currentReq.nature_intervention}
              {isTire ? ` (Réf. : ${currentReq.tire_reference})` : ''} ·{' '}
              {formatKilometrageFR(currentReq.kilometrage)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setStep('interventions')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  step === 'interventions'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                1. Description des interventions
              </button>
              <button
                type="button"
                disabled={!interventionsSaved}
                onClick={() => setStep('quotes')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors disabled:opacity-40 ${
                  step === 'quotes'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                2. Devis N° 1, 2 & 3
              </button>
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
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {step === 'interventions' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold tracking-wide text-slate-900 uppercase">
                    Description des réparations / entretiens
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Saisissez chaque prestation et sa quantité. Cliquez sur « + Ajouter » pour ajouter une ligne supplémentaire.
                  </p>
                </div>
                {editingInterventions && (
                  <button
                    type="button"
                    onClick={() => setRows((prev) => [...prev, { prestation: '', quantite: '1' }])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    + Ajouter
                  </button>
                )}
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-3 w-12">N°</th>
                      <th className="py-2.5 px-3">Prestation</th>
                      <th className="py-2.5 px-3 w-36">Quantité</th>
                      {editingInterventions && <th className="py-2.5 px-3 w-14 text-right" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {rows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-mono-tabular text-xs text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            disabled={!editingInterventions}
                            value={row.prestation}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, prestation: val } : r))
                              );
                            }}
                            placeholder={`Prestation ${idx + 1} (ex : Filtre à huile, Main d'œuvre...)`}
                            className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            disabled={!editingInterventions}
                            value={row.quantite}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, quantite: val } : r))
                              );
                            }}
                            placeholder="1"
                            className="w-full px-3 py-1.5 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>
                        {editingInterventions && (
                          <td className="py-2 px-3 text-right">
                            {rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRows((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                                aria-label={`Supprimer ligne ${idx + 1}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold tracking-wide text-slate-900 uppercase">
                    Comparatif des 3 devis (Devis N° 1, Devis N° 2, Devis N° 3)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Les prestations et quantités sont reprises automatiquement. Saisissez les informations des 3 prestataires et leurs montants (DH).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('interventions');
                    setSuccessMsg(null);
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  ← Revenir à la description des prestations
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {quotes.map((q) => (
                  <div
                    key={q.quote_number}
                    className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50 flex flex-col"
                  >
                    <div className="bg-[#0B1220] text-white px-4 py-2.5 flex items-center justify-between">
                      <span className="text-xs font-bold tracking-wide">
                        DEVIS N° {q.quote_number}
                      </span>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-200">
                        Total : {q.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} DH
                      </span>
                    </div>

                    <div className="p-3.5 space-y-2.5 border-b border-slate-200 bg-white">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Prestataire N° {q.quote_number}
                        </label>
                        <input
                          type="text"
                          value={q.prestataire}
                          onChange={(e) =>
                            handleQuoteMetaChange(q.quote_number, 'prestataire', e.target.value)
                          }
                          placeholder={`Nom du prestataire N° ${q.quote_number}`}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Adresse
                        </label>
                        <input
                          type="text"
                          value={q.adresse}
                          onChange={(e) =>
                            handleQuoteMetaChange(q.quote_number, 'adresse', e.target.value)
                          }
                          placeholder="Adresse du prestataire"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          N° SNTL
                        </label>
                        <input
                          type="text"
                          value={q.numero_sntl}
                          onChange={(e) =>
                            handleQuoteMetaChange(q.quote_number, 'numero_sntl', e.target.value)
                          }
                          placeholder="Référence / N° SNTL"
                          className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="p-3 space-y-2 flex-1">
                      <div className="text-[11px] font-semibold text-slate-600 uppercase">
                        Montants des prestations
                      </div>
                      {q.items.map((item) => (
                        <div
                          key={item.intervention_id}
                          className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-800 leading-snug">
                              {item.prestation}
                            </span>
                            <span className="font-mono-tabular text-[11px] text-slate-500 shrink-0">
                              Qté : {item.quantite}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={item.montant ?? ''}
                              onChange={(e) =>
                                handleQuoteAmountChange(
                                  q.quote_number,
                                  item.intervention_id,
                                  e.target.value
                                )
                              }
                              placeholder="Montant (DH)"
                              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <span className="text-[11px] font-medium text-slate-500 shrink-0">
                              DH
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0 rounded-b-xl">
          {step === 'interventions' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                FERMER
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                {interventionsSaved && !editingInterventions ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingInterventions(true);
                      setSuccessMsg(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    MODIFIER
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveInterventions}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Enregistrement...' : 'ENREGISTRER'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!interventionsSaved || editingInterventions}
                  onClick={() => {
                    setStep('quotes');
                    setSuccessMsg(null);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  {!interventionsSaved && <Lock className="w-3.5 h-3.5" />}
                  REMPLIR DEVIS
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                FERMER
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveQuotes(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Enregistrement...' : 'ENREGISTRER'}
                </button>

                <a
                  href={`/api/repairs/${currentReq.id}/avis-pdf?download=1`}
                  onClick={async (e) => {
                    if (!quotesSaved) {
                      e.preventDefault();
                      await handleSaveQuotes(true);
                      const a = document.createElement('a');
                      a.href = `/api/repairs/${currentReq.id}/avis-pdf?download=1`;
                      a.download = `Avis_Entretien_${currentReq.matricule}.pdf`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  TÉLÉCHARGER L’AVIS D’ENTRETIEN (PDF)
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
