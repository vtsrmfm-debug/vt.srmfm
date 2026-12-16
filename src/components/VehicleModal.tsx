import { useEffect, useMemo, useState } from 'react';
import { Eraser, Plus, Settings2, Trash2, X } from 'lucide-react';
import type {
  CustomFieldCatalogItem,
  CustomFieldDefinition,
  CustomFieldType,
  Vehicle,
} from '../types';
import {
  calculateNextInspectionDate,
  formatDateFR,
  getCustomFieldTypeLabel,
} from '../utils/format';

interface VehicleModalProps {
  open: boolean;
  vehicle: Vehicle | null;
  onClose: () => void;
  onSaved: () => void;
  onOpenSettings?: () => void;
}

interface CustomFieldDraft {
  uid: string;
  definition_id: number | null;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  field_value: string;
  optionsText: string;
  register_globally: boolean;
  isGlobal: boolean;
  typeLockedByUser: boolean;
}

const DEFAULT_FIELD_SUGGESTIONS = [
  'Carte grise',
  'Assurance',
  'Affectation',
  'Service',
  'Numéro de châssis',
  'Kilométrage',
  "Date d'acquisition",
  'État du véhicule',
];

function parseOptionsText(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function makeUid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeKeyClient(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function mergeDefinitionsAndVehicleFields(
  definitions: CustomFieldDefinition[],
  vehicleFields: Vehicle['custom_fields'] | undefined
): CustomFieldDraft[] {
  const existing = vehicleFields || [];
  const usedVehicleIndexes = new Set<number>();
  const drafts: CustomFieldDraft[] = [];

  for (const def of definitions) {
    const matchIdx = existing.findIndex(
      (vf, idx) =>
        !usedVehicleIndexes.has(idx) &&
        (vf.definition_id === def.id || vf.field_key === def.field_key)
    );
    let value = '';
    let mergedOptions = [...(def.options || [])];

    if (matchIdx >= 0) {
      usedVehicleIndexes.add(matchIdx);
      const vf = existing[matchIdx];
      value = vf.field_value ?? '';
      if (def.field_type === 'select' && vf.options?.length) {
        mergedOptions = Array.from(new Set([...mergedOptions, ...vf.options]));
      }
    }

    drafts.push({
      uid: `def-${def.id}`,
      definition_id: def.id,
      field_key: def.field_key,
      field_name: def.field_name,
      field_type: def.field_type,
      field_value: value,
      optionsText: mergedOptions.join(', '),
      register_globally: true,
      isGlobal: true,
      typeLockedByUser: true,
    });
  }

  // Append any vehicle-specific fields not in global definitions
  existing.forEach((vf, idx) => {
    if (usedVehicleIndexes.has(idx)) return;
    drafts.push({
      uid: makeUid(),
      definition_id: vf.definition_id ?? null,
      field_key: vf.field_key,
      field_name: vf.field_name,
      field_type: vf.field_type,
      field_value: vf.field_value,
      optionsText: (vf.options || []).join(', '),
      register_globally: false,
      isGlobal: false,
      typeLockedByUser: true,
    });
  });

  return drafts;
}

export function VehicleModal({
  open,
  vehicle,
  onClose,
  onSaved,
  onOpenSettings,
}: VehicleModalProps) {
  const [matricule, setMatricule] = useState('');
  const [marqueModele, setMarqueModele] = useState('');
  const [proprietaire, setProprietaire] = useState('');
  const [affectation, setAffectation] = useState('');
  const [conducteur, setConducteur] = useState('');
  const [telephone, setTelephone] = useState('');
  const [derniereVisite, setDerniereVisite] = useState('');
  const [prochaineVisite, setProchaineVisite] = useState('');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldDraft[]>([]);
  const [catalog, setCatalog] = useState<CustomFieldCatalogItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);

    if (vehicle) {
      setMatricule(vehicle.matricule);
      setMarqueModele(vehicle.marque_modele);
      setProprietaire(vehicle.proprietaire || '');
      setAffectation(vehicle.affectation || '');
      setConducteur(vehicle.conducteur);
      setTelephone(vehicle.telephone);
      setDerniereVisite(vehicle.derniere_visite);
      setProchaineVisite(vehicle.prochaine_visite);
      setNotes(vehicle.notes || '');
      setCustomFields(mergeDefinitionsAndVehicleFields([], vehicle.custom_fields));
    } else {
      setMatricule('');
      setMarqueModele('');
      setProprietaire('');
      setAffectation('');
      setConducteur('');
      setTelephone('');
      setDerniereVisite('');
      setProchaineVisite('');
      setNotes('');
      setCustomFields([]);
    }

    Promise.all([
      fetch('/api/custom-field-definitions')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch('/api/vehicle-custom-field-catalog')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([defsData, catData]) => {
      if (cancelled) return;
      const defs: CustomFieldDefinition[] = Array.isArray(defsData?.definitions)
        ? defsData.definitions
        : [];
      setCustomFields(mergeDefinitionsAndVehicleFields(defs, vehicle?.custom_fields));
      if (Array.isArray(catData?.fields)) {
        setCatalog(catData.fields);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, vehicle]);

  const suggestionNames = useMemo(() => {
    const names = new Set<string>(DEFAULT_FIELD_SUGGESTIONS);
    for (const item of catalog) {
      if (item.field_name) names.add(item.field_name);
    }
    return Array.from(names);
  }, [catalog]);

  if (!open) return null;

  const handleAddCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      {
        uid: makeUid(),
        definition_id: null,
        field_key: '',
        field_name: '',
        field_type: 'text',
        field_value: '',
        optionsText: '',
        register_globally: true,
        isGlobal: false,
        typeLockedByUser: false,
      },
    ]);
  };

  const handleCustomFieldNameChange = (uid: string, nextName: string) => {
    const matchedCatalog = catalog.find(
      (item) => item.field_name.trim().toLowerCase() === nextName.trim().toLowerCase()
    );
    setCustomFields((prev) =>
      prev.map((cf) => {
        if (cf.uid !== uid) return cf;
        if (matchedCatalog && !cf.typeLockedByUser && !cf.field_value) {
          return {
            ...cf,
            field_name: nextName,
            field_key: normalizeKeyClient(nextName),
            field_type: matchedCatalog.field_type,
            optionsText:
              matchedCatalog.options.length > 0
                ? matchedCatalog.options.join(', ')
                : cf.optionsText,
          };
        }
        return {
          ...cf,
          field_name: nextName,
          field_key: normalizeKeyClient(nextName),
        };
      })
    );
  };

  const handleCustomFieldTypeChange = (uid: string, nextType: CustomFieldType) => {
    setCustomFields((prev) =>
      prev.map((cf) => {
        if (cf.uid !== uid) return cf;
        let nextValue = cf.field_value;
        if (nextType === 'boolean' && nextValue !== 'true' && nextValue !== 'false') {
          nextValue = '';
        } else if (nextType === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(nextValue)) {
          nextValue = '';
        } else if (nextType === 'number' && nextValue !== '' && Number.isNaN(Number(nextValue))) {
          nextValue = '';
        }
        return {
          ...cf,
          field_type: nextType,
          field_value: nextValue,
          typeLockedByUser: true,
        };
      })
    );
  };

  const handleCustomFieldValueChange = (uid: string, nextValue: string) => {
    setCustomFields((prev) =>
      prev.map((cf) => (cf.uid === uid ? { ...cf, field_value: nextValue } : cf))
    );
  };

  const handleCustomFieldOptionsChange = (uid: string, nextOptionsText: string) => {
    setCustomFields((prev) =>
      prev.map((cf) => (cf.uid === uid ? { ...cf, optionsText: nextOptionsText } : cf))
    );
  };

  const handleToggleRegisterGlobally = (uid: string, checked: boolean) => {
    setCustomFields((prev) =>
      prev.map((cf) => (cf.uid === uid ? { ...cf, register_globally: checked } : cf))
    );
  };

  const handleRemoveCustomField = (uid: string) => {
    setCustomFields((prev) => prev.filter((cf) => cf.uid !== uid));
  };

  const renderValueControl = (cf: CustomFieldDraft) => {
    const selectOptions = parseOptionsText(cf.optionsText);
    if (cf.field_value && !selectOptions.includes(cf.field_value)) {
      selectOptions.push(cf.field_value);
    }

    if (cf.field_type === 'text') {
      return (
        <input
          type="text"
          value={cf.field_value}
          onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
          placeholder="Saisir la valeur..."
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'number') {
      return (
        <input
          type="number"
          step="any"
          value={cf.field_value}
          onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
          placeholder="ex : 85000"
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'date') {
      return (
        <input
          type="date"
          value={cf.field_value}
          onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'phone') {
      return (
        <input
          type="tel"
          value={cf.field_value}
          onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
          placeholder="ex : 0612345678"
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'boolean') {
      return (
        <select
          value={cf.field_value}
          onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
          className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">— Sélectionner —</option>
          <option value="true">Oui</option>
          <option value="false">Non</option>
        </select>
      );
    }
    return (
      <select
        value={cf.field_value}
        onChange={(e) => handleCustomFieldValueChange(cf.uid, e.target.value)}
        className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
      >
        <option value="">— Sélectionner —</option>
        {selectOptions.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const seenNames = new Set<string>();
    for (let i = 0; i < customFields.length; i++) {
      const name = customFields[i].field_name.trim();
      if (!name) {
        setError(
          `Veuillez saisir un nom pour chaque champ personnalisé ajouté (ligne ${i + 1}) ou le supprimer.`
        );
        return;
      }
      const key = normalizeKeyClient(name);
      if (seenNames.has(key)) {
        setError(`Le champ personnalisé « ${name} » apparaît en double sur ce véhicule.`);
        return;
      }
      seenNames.add(key);
    }

    setSubmitting(true);

    try {
      const url = vehicle ? `/api/vehicles/${vehicle.id}` : '/api/vehicles';
      const method = vehicle ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matricule,
          marque_modele: marqueModele,
          proprietaire,
          affectation,
          conducteur,
          telephone,
          derniere_visite: derniereVisite,
          prochaine_visite: prochaineVisite,
          notes,
          custom_fields: customFields.map((cf, index) => ({
            definition_id: cf.definition_id,
            field_name: cf.field_name.trim(),
            field_type: cf.field_type,
            field_value: cf.field_value,
            options: cf.field_type === 'select' ? parseOptionsText(cf.optionsText) : [],
            sort_order: index,
            register_globally: cf.register_globally,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erreur lors de l’enregistrement.');
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError('Impossible de joindre le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const globalFields = customFields.filter((cf) => cf.isGlobal);
  const adHocFields = customFields.filter((cf) => !cf.isGlobal);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-modal-title"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/90 sticky top-0 bg-white/95 backdrop-blur-xs z-10">
          <h2 id="vehicle-modal-title" className="text-lg font-semibold text-slate-900">
            {vehicle ? `Modifier le véhicule ${vehicle.matricule}` : 'Ajouter un véhicule'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Matricule du véhicule *
              </label>
              <input
                type="text"
                required
                value={matricule}
                onChange={(e) => setMatricule(e.target.value.toUpperCase())}
                placeholder="ex : 12345-A-26"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Marque et modèle *
              </label>
              <input
                type="text"
                required
                value={marqueModele}
                onChange={(e) => setMarqueModele(e.target.value)}
                placeholder="ex : Dacia Dokker Van"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Propriétaire / Société de leasing
              </label>
              <select
                value={proprietaire}
                onChange={(e) => setProprietaire(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Non renseigné</option>
                <option value="CHAABI LLD">CHAABI LLD</option>
                <option value="WAFA LLD">WAFA LLD</option>
                <option value="M-ROUGE">M-ROUGE</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Affectation du véhicule
              </label>
              <input
                type="text"
                value={affectation}
                onChange={(e) => setAffectation(e.target.value)}
                placeholder="ex : Agence Casablanca, Direction..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nom du conducteur *
              </label>
              <input
                type="text"
                required
                value={conducteur}
                onChange={(e) => setConducteur(e.target.value)}
                placeholder="ex : Karim Bennani"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Téléphone WhatsApp *
              </label>
              <input
                type="text"
                required
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
                placeholder="ex : 0612345678 ou +212612345678"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Dernière visite technique *
              </label>
              <input
                type="date"
                required
                value={derniereVisite}
                onChange={(e) => {
                  const val = e.target.value;
                  setDerniereVisite(val);
                  if (!vehicle && val && !prochaineVisite) {
                    const calc = calculateNextInspectionDate(val, 12);
                    if (calc) setProchaineVisite(calc);
                  }
                }}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Prochaine visite technique *
              </label>
              <input
                type="date"
                required
                value={prochaineVisite}
                onChange={(e) => setProchaineVisite(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {derniereVisite && (
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const calc = calculateNextInspectionDate(derniereVisite, 6);
                      if (calc) setProchaineVisite(calc);
                    }}
                    className="text-xs px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                  >
                    Validité 6 mois
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const calc = calculateNextInspectionDate(derniereVisite, 12);
                      if (calc) setProchaineVisite(calc);
                    }}
                    className="text-xs px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                  >
                    Validité 1 an
                  </button>
                </div>
              )}
            </div>
          </div>

          {derniereVisite && prochaineVisite && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              Échéance enregistrée :{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatDateFR(prochaineVisite)}
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Observations (optionnel)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Centre de contrôle, remarques..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Section Informations supplémentaires */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Informations supplémentaires
                </h3>
                <p className="text-xs text-slate-500">
                  Les champs enregistrés dans l’application apparaissent automatiquement ici pour chaque véhicule.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                    Paramètres
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter un champ personnalisé
                </button>
              </div>
            </div>

            <datalist id="custom-field-name-suggestions">
              {suggestionNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>

            {/* Standard app-wide custom fields */}
            {globalFields.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/70 border border-slate-200 rounded-xl p-3.5">
                {globalFields.map((cf) => (
                  <div key={cf.uid} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-slate-700 truncate">
                        {cf.field_name}{' '}
                        <span className="text-[11px] font-normal text-slate-400">
                          ({getCustomFieldTypeLabel(cf.field_type)})
                        </span>
                      </label>
                      {cf.field_value && (
                        <button
                          type="button"
                          onClick={() => handleCustomFieldValueChange(cf.uid, '')}
                          className="inline-flex items-center gap-0.5 text-[11px] text-slate-400 hover:text-slate-700"
                          title="Vider la valeur"
                        >
                          <Eraser className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {renderValueControl(cf)}
                  </div>
                ))}
              </div>
            )}

            {/* Newly added or vehicle-specific custom fields */}
            {adHocFields.length > 0 && (
              <div className="space-y-3">
                {adHocFields.map((cf, idx) => (
                  <div
                    key={cf.uid}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        Nouveau champ #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomField(cf.uid)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded-md"
                        aria-label={`Supprimer le champ ${cf.field_name || idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nom du champ *
                        </label>
                        <input
                          type="text"
                          list="custom-field-name-suggestions"
                          value={cf.field_name}
                          onChange={(e) =>
                            handleCustomFieldNameChange(cf.uid, e.target.value)
                          }
                          placeholder="ex : Assurance, Carte grise..."
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Type de donnée
                        </label>
                        <select
                          value={cf.field_type}
                          onChange={(e) =>
                            handleCustomFieldTypeChange(
                              cf.uid,
                              e.target.value as CustomFieldType
                            )
                          }
                          className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="text">Texte</option>
                          <option value="number">Nombre</option>
                          <option value="date">Date</option>
                          <option value="phone">Téléphone</option>
                          <option value="select">Liste déroulante</option>
                          <option value="boolean">Oui / Non</option>
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Valeur
                        </label>
                        {renderValueControl(cf)}
                      </div>
                    </div>

                    {cf.field_type === 'select' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Options de la liste déroulante (séparées par des virgules)
                        </label>
                        <input
                          type="text"
                          value={cf.optionsText}
                          onChange={(e) =>
                            handleCustomFieldOptionsChange(cf.uid, e.target.value)
                          }
                          placeholder="ex : Bon état, À réviser, Immobilisé"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={cf.register_globally}
                        onChange={(e) =>
                          handleToggleRegisterGlobally(cf.uid, e.target.checked)
                        }
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                      />
                      <span>
                        Intégrer ce champ au formulaire de tous les véhicules (modifiable dans Paramètres)
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            )}

            {customFields.length === 0 && (
              <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-300 rounded-lg px-4 py-3">
                Aucun champ supplémentaire configuré pour l’instant. Cliquez sur « + Ajouter un champ personnalisé » pour l’ajouter au formulaire de l’application (ou configurez-les dans Paramètres).
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting
                ? 'Enregistrement...'
                : vehicle
                  ? 'Enregistrer les modifications'
                  : 'Ajouter le véhicule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface DeleteConfirmModalProps {
  vehicle: Vehicle | null;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  deleting: boolean;
}

export function DeleteConfirmModal({
  vehicle,
  onCancel,
  onConfirm,
  deleting,
}: DeleteConfirmModalProps) {
  if (!vehicle) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
        <h3 className="text-base font-semibold text-slate-900">
          Supprimer le véhicule {vehicle.matricule} ?
        </h3>
        <p className="text-sm text-slate-600">
          Cette action supprimera la fiche de <strong>{vehicle.marque_modele}</strong>{' '}
          (conducteur : {vehicle.conducteur}) ainsi que ses rappels en attente.
        </p>
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60"
          >
            {deleting ? 'Suppression...' : 'Supprimer définitivement'}
          </button>
        </div>
      </div>
    </div>
  );
}
