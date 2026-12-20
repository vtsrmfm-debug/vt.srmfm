import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Wrench,
} from 'lucide-react';
import type { RepairRequest, Vehicle } from '../types';
import { isTireChangeInterventionClient } from '../utils/format';
import { isWafaTireOnlyRequest } from '../../shared/messages';

interface RepairFormViewProps {
  vehicles: Vehicle[];
  editingRequest: RepairRequest | null;
  onRefreshRepairs: () => Promise<void>;
  onOpenMrougeAvis: (req: RepairRequest) => void;
  onNavigateDashboard: () => void;
  onNavigateActiveList: () => void;
  onOpenSettings: () => void;
  onClearEditing: () => void;
}

const PRESTATIONS_OPTIONS = [
  'Changement de pneus',
  'Réparation de pneus',
  'Vidange',
  'Révision générale',
  'Réparation mécanique',
  'Réparation électrique',
  'Réparation de carrosserie',
  'Remplacement de batterie',
  'Autre intervention',
];

function normalizeOwnerUI(raw: string | undefined): 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE' | '' {
  const val = String(raw || '').trim().toUpperCase();
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val.includes('ROUGE')) return 'M-ROUGE';
  return '';
}

export function RepairFormView({
  vehicles,
  editingRequest,
  onRefreshRepairs,
  onOpenMrougeAvis,
  onNavigateDashboard,
  onNavigateActiveList,
  onOpenSettings,
  onClearEditing,
}: RepairFormViewProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [matriculeSearch, setMatriculeSearch] = useState('');
  const [showVehicleDropdown, setShowVehicleDropdown] = useState(false);

  const [selectedPrestation, setSelectedPrestation] = useState('');
  const [customPrestation, setCustomPrestation] = useState('');
  const [tireReference, setTireReference] = useState('');
  const [kilometrage, setKilometrage] = useState('');
  const [prestataire, setPrestataire] = useState('');

  const [savedRequest, setSavedRequest] = useState<RepairRequest | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const [chaabiModalOpen, setChaabiModalOpen] = useState(false);
  const [chaabiConfirmOpen, setChaabiConfirmOpen] = useState(false);

  const [wafaWhatsappOpened, setWafaWhatsappOpened] = useState(false);
  const [wafaCloseModalState, setWafaCloseModalState] = useState<
    'closed' | 'ask_close' | 'closed_confirmed'
  >('closed');

  useEffect(() => {
    if (!editingRequest) return;
    setSavedRequest(editingRequest);
    setIsLocked(true);
    setMatriculeSearch(editingRequest.matricule);
    const foundVehicle =
      vehicles.find(
        (v) => v.matricule.toUpperCase() === editingRequest.matricule.toUpperCase()
      ) ?? null;
    setSelectedVehicleId(foundVehicle?.id ?? editingRequest.vehicle_id ?? null);

    const isKnown = PRESTATIONS_OPTIONS.includes(editingRequest.nature_intervention);
    if (isKnown && editingRequest.nature_intervention !== 'Autre intervention') {
      setSelectedPrestation(editingRequest.nature_intervention);
      setCustomPrestation('');
    } else {
      setSelectedPrestation('Autre intervention');
      setCustomPrestation(editingRequest.nature_intervention);
    }
    setTireReference(editingRequest.tire_reference || '');
    setKilometrage(String(editingRequest.kilometrage));
    setPrestataire(editingRequest.prestataire || '');
    setWafaWhatsappOpened(Boolean(editingRequest.whatsapp_prepared_at));
    setError(null);
    setInfoNotice(null);
  }, [editingRequest, vehicles]);

  const selectedVehicle = useMemo(() => {
    if (selectedVehicleId) {
      const byId = vehicles.find((v) => v.id === selectedVehicleId);
      if (byId) return byId;
    }
    const q = matriculeSearch.trim().toUpperCase();
    if (!q) return null;
    return vehicles.find((v) => v.matricule.toUpperCase() === q) ?? null;
  }, [selectedVehicleId, matriculeSearch, vehicles]);

  const effectiveOwner = normalizeOwnerUI(
    selectedVehicle?.proprietaire || savedRequest?.proprietaire
  );
  const effectiveMarque =
    selectedVehicle?.marque_modele || savedRequest?.marque_modele || '';
  const effectiveAffectation =
    selectedVehicle?.affectation || savedRequest?.affectation || '';
  const effectiveConducteur =
    selectedVehicle?.conducteur || savedRequest?.conducteur || '';
  const effectiveTelephone =
    selectedVehicle?.telephone || savedRequest?.telephone || '';

  const effectiveNature =
    selectedPrestation === 'Autre intervention'
      ? customPrestation.trim()
      : selectedPrestation.trim();

  const isTireChange = isTireChangeInterventionClient(effectiveNature);
  const isWafaTireOnly = isWafaTireOnlyRequest(effectiveOwner, effectiveNature);

  const matchingVehicles = useMemo(() => {
    const q = matriculeSearch.trim().toUpperCase();
    if (!q) return vehicles.slice(0, 12);
    return vehicles
      .filter(
        (v) =>
          v.matricule.toUpperCase().includes(q) ||
          v.marque_modele.toUpperCase().includes(q) ||
          v.conducteur.toUpperCase().includes(q)
      )
      .slice(0, 12);
  }, [matriculeSearch, vehicles]);

  const resetForm = () => {
    onClearEditing();
    setSelectedVehicleId(null);
    setMatriculeSearch('');
    setSelectedPrestation('');
    setCustomPrestation('');
    setTireReference('');
    setKilometrage('');
    setPrestataire('');
    setSavedRequest(null);
    setIsLocked(false);
    setError(null);
    setInfoNotice(null);
    setWafaWhatsappOpened(false);
    setWafaCloseModalState('closed');
    setChaabiModalOpen(false);
    setChaabiConfirmOpen(false);
  };

  const handleSelectVehicle = (v: Vehicle) => {
    setSelectedVehicleId(v.id);
    setMatriculeSearch(v.matricule);
    setShowVehicleDropdown(false);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    if (!selectedVehicle && !savedRequest) {
      setError('Veuillez sélectionner un véhicule enregistré depuis la liste des véhicules.');
      return;
    }
    if (!effectiveOwner) {
      setError(
        'Le propriétaire de ce véhicule doit être renseigné (CHAABI LLD, WAFA LLD ou M-ROUGE) dans la fiche du véhicule.'
      );
      return;
    }
    if (!effectiveNature) {
      setError("Veuillez sélectionner ou saisir l'entretien demandé.");
      return;
    }
    if (isTireChange && !tireReference.trim()) {
      setError('Veuillez saisir la référence des pneus (Réf. :) pour un changement de pneus.');
      return;
    }
    const kmNum = Number(kilometrage);
    if (!kilometrage.trim() || !Number.isFinite(kmNum) || kmNum < 0) {
      setError('Veuillez saisir un kilométrage valide en kilomètres.');
      return;
    }

    setSaving(true);
    try {
      const url = savedRequest ? `/api/repairs/${savedRequest.id}` : '/api/repairs';
      const method = savedRequest ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicle_id: selectedVehicle?.id ?? savedRequest?.vehicle_id ?? null,
          matricule: selectedVehicle?.matricule ?? savedRequest?.matricule,
          marque_modele: effectiveMarque,
          proprietaire: effectiveOwner,
          affectation: effectiveAffectation,
          conducteur: effectiveConducteur,
          telephone: effectiveTelephone,
          nature_intervention: effectiveNature,
          tire_reference: isTireChange ? tireReference.trim() : '',
          kilometrage: Math.round(kmNum),
          prestataire: effectiveOwner === 'WAFA LLD' && !isWafaTireOnly ? prestataire.trim() : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erreur lors de l'enregistrement de la demande.");
        return;
      }
      setSavedRequest(data.request);
      setIsLocked(true);
      setInfoNotice(
        `Demande ${data.request.request_number} enregistrée (${effectiveOwner}).`
      );
      await onRefreshRepairs();
    } catch {
      setError('Impossible de joindre le serveur.');
    } finally {
      setSaving(false);
    }
  };

  const chaabiHasRecipients = Boolean(
    savedRequest &&
      (savedRequest.outlookRecipients.length > 0 ||
        savedRequest.outlookCc.length > 0 ||
        savedRequest.outlookBcc.length > 0)
  );

  // CHAABI LLD Part 2.2: Ouverture directe d'Outlook (sans marquer envoyé tant que l'utilisateur n'a pas confirmé)
  const handleChaabiRecordOpen = async () => {
    if (!savedRequest) return;
    setChaabiConfirmOpen(true);
    await fetch(`/api/repairs/${savedRequest.id}/outlook-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isReminder: false }),
    }).catch(() => {});
    await onRefreshRepairs();
  };

  const handleChaabiOpenOutlook = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!savedRequest) {
      e.preventDefault();
      return;
    }
    setError(null);
    if (!chaabiHasRecipients) {
      e.preventDefault();
      setError(
        `Aucun destinataire Outlook configuré pour ${effectiveOwner || savedRequest.proprietaire}. Configurez les champs À, Cc ou Cci dans Paramètres.`
      );
      return;
    }
    void handleChaabiRecordOpen();
  };

  const handleChaabiConfirmSent = async () => {
    if (!savedRequest) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${savedRequest.id}/outlook-confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isReminder: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Confirmation impossible.');
        return;
      }
      setSavedRequest(data.request);
      setChaabiConfirmOpen(false);
      await onRefreshRepairs();
      setChaabiModalOpen(true);
    } catch {
      setError('Erreur réseau.');
    } finally {
      setActionBusy(false);
    }
  };

  // WAFA LLD Part 3.2: Save prestataire then prepare/open WhatsApp
  const handleWafaSavePrestataire = async (): Promise<RepairRequest | null> => {
    if (!savedRequest) return null;
    const trimmed = prestataire.trim();
    if (!trimmed) {
      setError('Veuillez saisir le nom du prestataire (ex : FAOUZI VIP) avant d’envoyer le message.');
      return null;
    }
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${savedRequest.id}/prestataire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prestataire: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la sauvegarde du prestataire.');
        return null;
      }
      setSavedRequest(data.request);
      await onRefreshRepairs();
      return data.request as RepairRequest;
    } catch {
      setError('Erreur réseau.');
      return null;
    } finally {
      setActionBusy(false);
    }
  };

  const handleWafaWhatsappPrepare = async () => {
    if (!savedRequest) return;
    setWafaWhatsappOpened(true);
    await fetch(`/api/repairs/${savedRequest.id}/whatsapp-prepare`, {
      method: 'POST',
    }).catch(() => {});
    await onRefreshRepairs();
  };

  const handleWafaWhatsappConfirm = async () => {
    if (!savedRequest) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${savedRequest.id}/whatsapp-confirm`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la confirmation WhatsApp.');
        return;
      }
      setSavedRequest(data.request);
      await onRefreshRepairs();
      setWafaCloseModalState('ask_close');
    } catch {
      setError('Erreur réseau.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleWafaCloseConfirm = async () => {
    if (!savedRequest) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/repairs/${savedRequest.id}/close`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de la clôture.');
        return;
      }
      setSavedRequest(data.request);
      await onRefreshRepairs();
      setWafaCloseModalState('closed_confirmed');
    } catch {
      setError('Erreur réseau.');
    } finally {
      setActionBusy(false);
    }
  };

  const isSavedAndLocked = Boolean(savedRequest && isLocked);
  const wafaTireAwaitingResponse = Boolean(
    isWafaTireOnly &&
      savedRequest &&
      savedRequest.status === 'EN_ATTENTE_REPONSE' &&
      !savedRequest.response_received
  );
  const wafaTireNeedsOutlook = Boolean(
    isWafaTireOnly &&
      isSavedAndLocked &&
      savedRequest &&
      !savedRequest.outlook_sent_confirmed &&
      !savedRequest.response_received &&
      savedRequest.status === 'DEMANDE_ENREGISTREE'
  );
  const wafaTireReadyForProvider = Boolean(
    isWafaTireOnly &&
      savedRequest &&
      (Boolean(savedRequest.response_received) ||
        savedRequest.status === 'CONDUCTEUR_A_INFORMER' ||
        savedRequest.status === 'PRESTATAIRE_RENSEIGNE' ||
        savedRequest.status === 'CONDUCTEUR_INFORME')
  );
  const showWafaProviderBlock = Boolean(
    savedRequest &&
      effectiveOwner === 'WAFA LLD' &&
      (!isWafaTireOnly || wafaTireReadyForProvider)
  );
  const wafaCanSendWhatsapp =
    effectiveOwner === 'WAFA LLD' &&
    (!isWafaTireOnly || wafaTireReadyForProvider) &&
    isSavedAndLocked &&
    prestataire.trim().length > 0;

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-slate-900 text-white">
              <Wrench className="w-4 h-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Demande de réparation / entretien
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Sélectionnez un véhicule pour déclencher automatiquement le circuit de traitement (CHAABI LLD, WAFA LLD ou M-ROUGE)
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {savedRequest && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Nouvelle demande
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateActiveList}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-lg"
          >
            Voir les demandes en cours
          </button>
        </div>
      </div>

      {/* Main Form Card */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200/90 rounded-xl p-6 space-y-6"
      >
        {error && (
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {infoNotice && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-medium">{infoNotice}</span>
            </div>
            {savedRequest && (
              <span className="font-mono-tabular text-xs font-semibold bg-white border border-emerald-200 px-2.5 py-0.5 rounded-md">
                {savedRequest.request_number}
              </span>
            )}
          </div>
        )}

        {/* Section 1: Informations à saisir */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200/80 pb-2.5">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Informations à saisir
            </h2>
            {effectiveOwner && (
              <span className="px-2.5 py-1 text-xs font-bold rounded-md bg-slate-900 text-white font-mono-tabular">
                Circuit : {effectiveOwner}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Matricule selector */}
            <div className="relative">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Matricule du véhicule *
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  disabled={isSavedAndLocked}
                  value={matriculeSearch}
                  onFocus={() => setShowVehicleDropdown(true)}
                  onBlur={() => setTimeout(() => setShowVehicleDropdown(false), 180)}
                  onChange={(e) => {
                    const upper = e.target.value.toUpperCase();
                    setMatriculeSearch(upper);
                    setShowVehicleDropdown(true);
                    const exact = vehicles.find(
                      (v) => v.matricule.toUpperCase() === upper.trim()
                    );
                    setSelectedVehicleId(exact ? exact.id : null);
                  }}
                  placeholder="Sélectionnez ou saisissez un matricule..."
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-tabular bg-slate-50/70 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              {showVehicleDropdown && !isSavedAndLocked && matchingVehicles.length > 0 && (
                <div className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {matchingVehicles.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectVehicle(v);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono-tabular font-semibold text-slate-900">
                          {v.matricule}
                        </span>{' '}
                        <span className="text-slate-600">· {v.marque_modele}</span>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {v.conducteur} · {v.telephone}
                          {v.affectation ? ` · ${v.affectation}` : ''}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded shrink-0">
                        {v.proprietaire || 'Non défini'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Kilométrage */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kilométrage (km) *
              </label>
              <input
                type="number"
                required
                min={0}
                step={1}
                disabled={isSavedAndLocked}
                value={kilometrage}
                onChange={(e) => setKilometrage(e.target.value)}
                placeholder="ex : 92400"
                className="w-full px-3 py-2.5 text-sm font-mono-tabular bg-slate-50/70 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Entretien demandé dropdown + free text + conditional tire reference */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Entretien demandé *
              </label>
              <select
                required
                disabled={isSavedAndLocked}
                value={selectedPrestation}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedPrestation(val);
                  if (val !== 'Autre intervention') {
                    setCustomPrestation('');
                  }
                  if (!isTireChangeInterventionClient(val)) {
                    setTireReference('');
                  }
                }}
                className="w-full px-3 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                <option value="">Sélectionner une prestation...</option>
                {PRESTATIONS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {selectedPrestation === 'Autre intervention' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Précisez l’intervention *
                </label>
                <input
                  type="text"
                  required
                  disabled={isSavedAndLocked}
                  value={customPrestation}
                  onChange={(e) => setCustomPrestation(e.target.value)}
                  placeholder="Saisissez librement la nature de l’intervention..."
                  className="w-full px-3 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            )}

            {isTireChange && (
              <div>
                <label className="block text-xs font-semibold text-blue-900 mb-1.5">
                  Réf. : (Référence des pneus) *
                </label>
                <input
                  type="text"
                  required
                  disabled={isSavedAndLocked}
                  value={tireReference}
                  onChange={(e) => setTireReference(e.target.value)}
                  placeholder="ex : 205/55 R16 Michelin Primacy 4"
                  className="w-full px-3 py-2.5 text-sm font-mono-tabular bg-blue-50/60 border border-blue-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Informations récupérées automatiquement */}
        <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="text-xs font-semibold text-slate-700">
            2. Informations récupérées automatiquement depuis la fiche véhicule
          </div>

          {!selectedVehicle && !savedRequest ? (
            <p className="text-xs text-slate-500">
              Sélectionnez un véhicule ci-dessus pour afficher automatiquement sa marque et modèle, son affectation, le conducteur, son téléphone et le propriétaire.
            </p>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm pt-1">
              <div>
                <dt className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                  Marque et modèle
                </dt>
                <dd className="font-semibold text-slate-900 mt-0.5">
                  {effectiveMarque || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                  Affectation
                </dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {effectiveAffectation || 'Non renseignée'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                  Propriétaire
                </dt>
                <dd className="font-bold text-slate-900 mt-0.5">
                  {effectiveOwner || (
                    <span className="text-red-600 font-normal text-xs">
                      Non renseigné sur la fiche véhicule
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                  Conducteur
                </dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {effectiveConducteur || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                  N° TEL
                </dt>
                <dd className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                  {effectiveTelephone || '—'}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {/* WAFA LLD Conditional Prestataire Field (classic after ENREGISTRER; tire-only after WAFA response) */}
        {showWafaProviderBlock && (
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 sm:p-5 space-y-2.5">
            <label className="block text-xs font-bold text-indigo-950 uppercase tracking-wider">
              PRESTATAIRE :
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={prestataire}
                onChange={(e) => setPrestataire(e.target.value)}
                placeholder="ex : FAOUZI VIP"
                className="flex-1 px-3 py-2 text-sm bg-white border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              <button
                type="button"
                disabled={actionBusy || !prestataire.trim()}
                onClick={handleWafaSavePrestataire}
                className="px-4 py-2 text-xs font-semibold text-indigo-900 bg-white border border-indigo-300 hover:bg-indigo-100 rounded-lg disabled:opacity-50"
              >
                Valider prestataire
              </button>
            </div>
            <p className="text-[11px] text-indigo-800">
              Renseignez le prestataire vers lequel le conducteur sera orienté par WhatsApp.
            </p>
          </div>
        )}

        {/* Action Bar (Owner-specific buttons) */}
        <div className="pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {effectiveOwner === 'CHAABI LLD' &&
              'Circuit 1 : CHAABI LLD (Envoi Outlook puis suivi Bon de commande)'}
            {effectiveOwner === 'WAFA LLD' &&
              (isWafaTireOnly
                ? 'Circuit 2 : WAFA LLD — Changement exclusif des pneus (Envoi Outlook puis attente de réponse)'
                : 'Circuit 2 : WAFA LLD (Prestataire puis orientation conducteur WhatsApp)')}
            {effectiveOwner === 'M-ROUGE' &&
              "Circuit 3 : M-ROUGE (Avis d'entretien, 3 devis comparatifs & PDF)"}
            {!effectiveOwner && 'Sélectionnez un véhicule pour activer le circuit correspondant.'}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Primary Save / Edit Toggle */}
            {isSavedAndLocked ? (
              <button
                type="button"
                onClick={() => {
                  setIsLocked(false);
                  setInfoNotice(null);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Pencil className="w-3.5 h-3.5" />
                MODIFIER
              </button>
            ) : (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Enregistrement...' : 'ENREGISTRER'}
              </button>
            )}

            {/* Circuit-specific second button */}
            {effectiveOwner === 'M-ROUGE' ? (
              <button
                type="button"
                disabled={!isSavedAndLocked}
                onClick={() => {
                  if (savedRequest) onOpenMrougeAvis(savedRequest);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {!isSavedAndLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                ÉTABLIR AVIS D’ENTRETIEN
              </button>
            ) : wafaTireNeedsOutlook && savedRequest ? (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={chaabiHasRecipients ? savedRequest.outlookMailtoUrl || '#' : '#'}
                  onClick={handleChaabiOpenOutlook}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  <Mail className="w-3.5 h-3.5" />
                  ENVOYER MESSAGE VIA OUTLOOK
                </a>
                {!chaabiHasRecipients && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-xs font-medium text-amber-800 underline"
                  >
                    Configurer destinataires
                  </button>
                )}
              </div>
            ) : wafaTireAwaitingResponse ? (
              <button
                type="button"
                onClick={onNavigateActiveList}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg"
              >
                En attente de réponse WAFA LLD
              </button>
            ) : effectiveOwner === 'WAFA LLD' ? (
              wafaCanSendWhatsapp ? (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={savedRequest?.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={async (e) => {
                      if (prestataire.trim() !== (savedRequest?.prestataire || '').trim()) {
                        e.preventDefault();
                        const updated = await handleWafaSavePrestataire();
                        if (updated) {
                          window.open(updated.whatsappUrl, '_blank', 'noopener,noreferrer');
                          await handleWafaWhatsappPrepare();
                        }
                        return;
                      }
                      await handleWafaWhatsappPrepare();
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    ENVOYER MESSAGE
                  </a>

                  {wafaWhatsappOpened && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleWafaWhatsappConfirm}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-lg"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirmer l’envoi WhatsApp
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-slate-400 bg-slate-200 rounded-lg cursor-not-allowed"
                >
                  <Lock className="w-3.5 h-3.5" />
                  ENVOYER MESSAGE
                </button>
              )
            ) : isSavedAndLocked && effectiveOwner === 'CHAABI LLD' && savedRequest ? (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={chaabiHasRecipients ? savedRequest.outlookMailtoUrl || '#' : '#'}
                  onClick={handleChaabiOpenOutlook}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  <Mail className="w-3.5 h-3.5" />
                  ENVOYER MESSAGE VIA OUTLOOK
                </a>
                {!chaabiHasRecipients && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-xs font-medium text-amber-800 underline"
                  >
                    Configurer destinataires
                  </button>
                )}
              </div>
            ) : (
              /* CHAABI LLD locked / default before ENREGISTRER */
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-slate-400 bg-slate-200 rounded-lg cursor-not-allowed"
              >
                <Lock className="w-3.5 h-3.5" />
                ENVOYER MESSAGE VIA OUTLOOK
              </button>
            )}
          </div>
        </div>
      </form>

      {/* CHAABI LLD Part 2.2 Success Modal */}
      {chaabiModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-5 shadow-xl">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-900">
                  Votre demande est en cours de traitement.
                </h3>
                <p className="text-xs text-slate-500">
                  {effectiveOwner === 'WAFA LLD'
                    ? 'Le courriel a été envoyé via Outlook à WAFA LLD. Vous pouvez suivre l’attente de réponse dans la liste des demandes en cours.'
                    : 'Le courriel a été envoyé via Outlook à CHAABI LLD. Vous pouvez suivre l’attente du bon de commande dans la liste des demandes en cours.'}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setChaabiModalOpen(false);
                  resetForm();
                }}
                className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                FERMER
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-opening Outlook Confirmation Modal (CHAABI LLD) */}
      {chaabiConfirmOpen && savedRequest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <Mail className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-900">
                  Vérifiez et envoyez le courriel dans Outlook
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Outlook a été ouvert avec les champs <strong>À</strong>, <strong>Cc</strong>,{' '}
                  <strong>Cci</strong>, l’<strong>objet</strong> et le texte préremplis. Vous pouvez modifier le courriel puis cliquer sur <strong>Envoyer</strong> dans Outlook.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs text-slate-700">
              <div>
                <span className="font-semibold text-slate-600">À : </span>
                <span className="font-mono-tabular">
                  {savedRequest.outlookRecipients.length > 0
                    ? savedRequest.outlookRecipients.join(', ')
                    : '—'}
                </span>
              </div>
              {savedRequest.outlookCc.length > 0 && (
                <div>
                  <span className="font-semibold text-slate-600">Cc : </span>
                  <span className="font-mono-tabular">{savedRequest.outlookCc.join(', ')}</span>
                </div>
              )}
              {savedRequest.outlookBcc.length > 0 && (
                <div>
                  <span className="font-semibold text-slate-600">Cci : </span>
                  <span className="font-mono-tabular">{savedRequest.outlookBcc.join(', ')}</span>
                </div>
              )}
              <div>
                <span className="font-semibold text-slate-600">Objet : </span>
                <span className="text-slate-900">{savedRequest.outlookSubject}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {savedRequest.outlookWebUrl && (
                <a
                  href={savedRequest.outlookWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleChaabiRecordOpen()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Ouvrir dans Outlook Web
                </a>
              )}
              <a
                href={`/api/repairs/${savedRequest.id}/outlook-eml`}
                onClick={() => void handleChaabiRecordOpen()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Télécharger brouillon (.eml)
              </a>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              L’ouverture d’Outlook ne marque pas le message comme envoyé. Confirmez uniquement après avoir cliqué sur <strong>Envoyer</strong> dans Outlook.
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setChaabiConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Pas encore envoyé
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleChaabiConfirmSent}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {actionBusy ? 'Validation...' : 'J’ai envoyé le courriel — Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WAFA LLD Part 3.2 Closure Modal */}
      {wafaCloseModalState !== 'closed' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-5 shadow-xl">
            {wafaCloseModalState === 'ask_close' ? (
              <>
                <h3 className="text-base font-semibold text-slate-900">
                  Voulez-vous clôturer cette procédure ?
                </h3>
                <p className="text-xs text-slate-500">
                  Si vous cliquez sur NON, la demande restera dans la liste des demandes en cours avec le statut « Conducteur informé ».
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setWafaCloseModalState('closed');
                      onNavigateActiveList();
                    }}
                    className="px-5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    NON
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleWafaCloseConfirm}
                    className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    {actionBusy ? 'Clôture...' : 'OUI'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Procédure clôturée avec succès.
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      La demande a été archivée dans « Historique des demandes clôturées ».
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setWafaCloseModalState('closed');
                      resetForm();
                      onNavigateDashboard();
                    }}
                    className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                  >
                    FERMER
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
