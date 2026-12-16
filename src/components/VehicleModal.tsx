import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eraser,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomFieldCatalogItem,
  CustomFieldType,
  HiddenSystemField,
  SystemVehicleFieldName,
  Vehicle,
  VehicleFormField,
} from '../types';
import {
  calculateNextInspectionDate,
  formatDateFR,
  getCustomFieldTypeLabel,
} from '../utils/format';

interface VehicleModalProps {
  open: boolean;
  vehicle: Vehicle | null;
  initialMode?: 'entry' | 'configure';
  formFields?: VehicleFormField[];
  onClose: () => void;
  onSaved: () => void;
  onFormFieldsChanged?: () => void;
  onOpenSettings?: () => void;
}

interface AdHocFieldDraft {
  uid: string;
  definition_id: number | null;
  field_key: string;
  field_name: string;
  field_type: CustomFieldType;
  field_value: string;
  optionsText: string;
  register_globally: boolean;
  typeLockedByUser: boolean;
}

type SystemValuesState = Record<SystemVehicleFieldName, string>;

const EMPTY_SYSTEM_VALUES: SystemValuesState = {
  matricule: '',
  marque_modele: '',
  proprietaire: '',
  affectation: '',
  conducteur: '',
  telephone: '',
  derniere_visite: '',
  prochaine_visite: '',
  notes: '',
};

const DEFAULT_FIELD_SUGGESTIONS = [
  'SQL',
  'Type véhicule',
  'Année MEC',
  'Réf. Marché',
  'Dt_Déb_Loc',
  'D_Fin_Loc',
  'N° Carte',
  'PIN',
  "Date d'exp",
  'Carte grise',
  'Assurance',
  'Numéro de châssis',
  'Kilométrage',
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

function extractVehicleSystemValues(v: Vehicle | null): SystemValuesState {
  if (!v) return { ...EMPTY_SYSTEM_VALUES };
  return {
    matricule: v.matricule || '',
    marque_modele: v.marque_modele || '',
    proprietaire: v.proprietaire || '',
    affectation: v.affectation || '',
    conducteur: v.conducteur || '',
    telephone: v.telephone || '',
    derniere_visite: v.derniere_visite || '',
    prochaine_visite: v.prochaine_visite || '',
    notes: v.notes || '',
  };
}

function getFieldPlaceholder(field: VehicleFormField): string {
  switch (field.system_field) {
    case 'matricule':
      return 'ex : 12345-A-26';
    case 'marque_modele':
      return 'ex : Dacia Dokker Van';
    case 'affectation':
      return 'ex : Agence Casablanca, Siège...';
    case 'conducteur':
      return 'ex : Karim Bennani';
    case 'telephone':
      return 'ex : 0612345678';
    case 'notes':
      return 'Remarques, observations...';
    default:
      if (field.field_type === 'number') return 'ex : 125000';
      if (field.field_type === 'phone') return 'ex : 0612345678';
      return `Saisir ${field.field_name}...`;
  }
}

export function VehicleModal({
  open,
  vehicle,
  initialMode = 'entry',
  formFields: propFormFields,
  onClose,
  onSaved,
  onFormFieldsChanged,
  onOpenSettings,
}: VehicleModalProps) {
  const [mode, setMode] = useState<'entry' | 'configure'>(initialMode);
  const [formFields, setFormFields] = useState<VehicleFormField[]>(propFormFields ?? []);
  const [hiddenSystemFields, setHiddenSystemFields] = useState<HiddenSystemField[]>([]);
  const [schemaLoading, setSchemaLoading] = useState(false);

  // Entry mode state
  const [systemValues, setSystemValues] = useState<SystemValuesState>({ ...EMPTY_SYSTEM_VALUES });
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [adHocFields, setAdHocFields] = useState<AdHocFieldDraft[]>([]);
  const [catalog, setCatalog] = useState<CustomFieldCatalogItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Configure mode state
  const [configError, setConfigError] = useState<string | null>(null);
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [draggedFieldId, setDraggedFieldId] = useState<number | null>(null);
  const [dragOverFieldId, setDragOverFieldId] = useState<number | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<CustomFieldType>('text');
  const [editOptionsText, setEditOptionsText] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // Add new global field state
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptionsText, setNewFieldOptionsText] = useState('');
  const [newFieldInsertPos, setNewFieldInsertPos] = useState<string>('end');

  const syncAdHocAndValuesFromVehicle = (
    fields: VehicleFormField[],
    targetVehicle: Vehicle | null
  ) => {
    const existing = targetVehicle?.custom_fields || [];
    const globalKeySet = new Set(fields.filter((f) => !f.is_system).map((f) => f.field_key));
    const globalIdSet = new Set(fields.filter((f) => !f.is_system).map((f) => f.id));

    const nextCustomValues: Record<string, string> = {};
    const extras: AdHocFieldDraft[] = [];

    for (const vf of existing) {
      const matchedGlobal = fields.find(
        (f) => !f.is_system && (f.id === vf.definition_id || f.field_key === vf.field_key)
      );
      if (matchedGlobal) {
        nextCustomValues[matchedGlobal.field_key] = vf.field_value ?? '';
      } else if (!globalKeySet.has(vf.field_key) && !(vf.definition_id && globalIdSet.has(vf.definition_id))) {
        extras.push({
          uid: makeUid(),
          definition_id: vf.definition_id ?? null,
          field_key: vf.field_key,
          field_name: vf.field_name,
          field_type: vf.field_type,
          field_value: vf.field_value ?? '',
          optionsText: (vf.options || []).join(', '),
          register_globally: false,
          typeLockedByUser: true,
        });
      }
    }

    setCustomValues(nextCustomValues);
    setAdHocFields(extras);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setMode(initialMode);
    setError(null);
    setConfigError(null);
    setConfigNotice(null);
    setEditingFieldId(null);
    setConfirmReset(false);
    setSystemValues(extractVehicleSystemValues(vehicle));

    if (propFormFields && propFormFields.length > 0) {
      setFormFields(propFormFields);
      syncAdHocAndValuesFromVehicle(propFormFields, vehicle);
    }

    setSchemaLoading(true);
    Promise.all([
      fetch('/api/vehicle-form-fields')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch('/api/vehicle-custom-field-catalog')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([schemaData, catData]) => {
        if (cancelled) return;
        const loadedFields: VehicleFormField[] = Array.isArray(schemaData?.fields)
          ? schemaData.fields
          : propFormFields ?? [];
        setFormFields(loadedFields);
        setHiddenSystemFields(
          Array.isArray(schemaData?.hiddenSystemFields) ? schemaData.hiddenSystemFields : []
        );
        syncAdHocAndValuesFromVehicle(loadedFields, vehicle);
        if (Array.isArray(catData?.fields)) {
          setCatalog(catData.fields);
        }
      })
      .finally(() => {
        if (!cancelled) setSchemaLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vehicle, initialMode]);

  const suggestionNames = useMemo(() => {
    const names = new Set<string>(DEFAULT_FIELD_SUGGESTIONS);
    for (const item of catalog) {
      if (item.field_name) names.add(item.field_name);
    }
    return Array.from(names);
  }, [catalog]);

  if (!open) return null;

  const getFieldValue = (field: VehicleFormField): string => {
    if (field.is_system && field.system_field) {
      return systemValues[field.system_field] ?? '';
    }
    return customValues[field.field_key] ?? '';
  };

  const setFieldValue = (field: VehicleFormField, rawValue: string) => {
    if (field.is_system && field.system_field) {
      const sysKey = field.system_field;
      const val = sysKey === 'matricule' ? rawValue.toUpperCase() : rawValue;
      setSystemValues((prev) => {
        const next = { ...prev, [sysKey]: val };
        if (
          sysKey === 'derniere_visite' &&
          !vehicle &&
          val &&
          !prev.prochaine_visite
        ) {
          const calc = calculateNextInspectionDate(val, 12);
          if (calc) next.prochaine_visite = calc;
        }
        return next;
      });
    } else {
      setCustomValues((prev) => ({
        ...prev,
        [field.field_key]: rawValue,
      }));
    }
  };

  const renderFormFieldControl = (field: VehicleFormField) => {
    const value = getFieldValue(field);
    const placeholder = getFieldPlaceholder(field);

    if (field.system_field === 'notes' && field.field_type === 'text') {
      return (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => setFieldValue(field, e.target.value)}
          placeholder={placeholder}
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }

    if (field.field_type === 'select') {
      const selectOptions = [...(field.options || [])];
      if (value && !selectOptions.includes(value)) {
        selectOptions.push(value);
      }
      return (
        <select
          required={Boolean(field.is_required)}
          value={value}
          onChange={(e) => setFieldValue(field, e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">— Sélectionner —</option>
          {selectOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (field.field_type === 'boolean') {
      return (
        <select
          required={Boolean(field.is_required)}
          value={value}
          onChange={(e) => setFieldValue(field, e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">— Sélectionner —</option>
          <option value="true">Oui</option>
          <option value="false">Non</option>
        </select>
      );
    }

    if (field.field_type === 'date') {
      return (
        <div>
          <input
            type="date"
            required={Boolean(field.is_required)}
            value={value}
            onChange={(e) => setFieldValue(field, e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {field.system_field === 'prochaine_visite' && systemValues.derniere_visite && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <button
                type="button"
                onClick={() => {
                  const calc = calculateNextInspectionDate(systemValues.derniere_visite, 6);
                  if (calc) setFieldValue(field, calc);
                }}
                className="text-[11px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200"
              >
                +6 mois
              </button>
              <button
                type="button"
                onClick={() => {
                  const calc = calculateNextInspectionDate(systemValues.derniere_visite, 12);
                  if (calc) setFieldValue(field, calc);
                }}
                className="text-[11px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200"
              >
                +1 an
              </button>
            </div>
          )}
        </div>
      );
    }

    if (field.field_type === 'number') {
      return (
        <input
          type="number"
          step="any"
          required={Boolean(field.is_required)}
          value={value}
          onChange={(e) => setFieldValue(field, e.target.value)}
          placeholder={placeholder}
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }

    if (field.field_type === 'phone') {
      return (
        <input
          type="tel"
          required={Boolean(field.is_required)}
          value={value}
          onChange={(e) => setFieldValue(field, e.target.value)}
          placeholder={placeholder}
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }

    return (
      <input
        type="text"
        required={Boolean(field.is_required)}
        value={value}
        onChange={(e) => setFieldValue(field, e.target.value)}
        placeholder={placeholder}
        className={`w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
          field.system_field === 'matricule' ? 'font-mono-tabular uppercase font-semibold' : ''
        }`}
      />
    );
  };

  // Ad-hoc vehicle-only fields helpers
  const handleAddAdHocField = () => {
    setAdHocFields((prev) => [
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
        typeLockedByUser: false,
      },
    ]);
  };

  const handleAdHocNameChange = (uid: string, nextName: string) => {
    const matchedCatalog = catalog.find(
      (item) => item.field_name.trim().toLowerCase() === nextName.trim().toLowerCase()
    );
    setAdHocFields((prev) =>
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

  const handleAdHocTypeChange = (uid: string, nextType: CustomFieldType) => {
    setAdHocFields((prev) =>
      prev.map((cf) => {
        if (cf.uid !== uid) return cf;
        let nextValue = cf.field_value;
        if (nextType === 'boolean' && nextValue !== 'true' && nextValue !== 'false') nextValue = '';
        else if (nextType === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(nextValue)) nextValue = '';
        else if (nextType === 'number' && nextValue !== '' && Number.isNaN(Number(nextValue)))
          nextValue = '';
        return {
          ...cf,
          field_type: nextType,
          field_value: nextValue,
          typeLockedByUser: true,
        };
      })
    );
  };

  const renderAdHocValueControl = (cf: AdHocFieldDraft) => {
    const selectOptions = parseOptionsText(cf.optionsText);
    if (cf.field_value && !selectOptions.includes(cf.field_value)) {
      selectOptions.push(cf.field_value);
    }
    const updateVal = (val: string) =>
      setAdHocFields((prev) => prev.map((x) => (x.uid === cf.uid ? { ...x, field_value: val } : x)));

    if (cf.field_type === 'number') {
      return (
        <input
          type="number"
          step="any"
          value={cf.field_value}
          onChange={(e) => updateVal(e.target.value)}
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
          onChange={(e) => updateVal(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'phone') {
      return (
        <input
          type="tel"
          value={cf.field_value}
          onChange={(e) => updateVal(e.target.value)}
          placeholder="ex : 0612345678"
          className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      );
    }
    if (cf.field_type === 'boolean') {
      return (
        <select
          value={cf.field_value}
          onChange={(e) => updateVal(e.target.value)}
          className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">— Sélectionner —</option>
          <option value="true">Oui</option>
          <option value="false">Non</option>
        </select>
      );
    }
    if (cf.field_type === 'select') {
      return (
        <select
          value={cf.field_value}
          onChange={(e) => updateVal(e.target.value)}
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
    }
    return (
      <input
        type="text"
        value={cf.field_value}
        onChange={(e) => updateVal(e.target.value)}
        placeholder="Saisir la valeur..."
        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
      />
    );
  };

  // Configure mode API handlers
  const applySchemaResponse = (data: {
    fields?: VehicleFormField[];
    hiddenSystemFields?: HiddenSystemField[];
  }) => {
    if (Array.isArray(data.fields)) {
      setFormFields(data.fields);
    }
    if (Array.isArray(data.hiddenSystemFields)) {
      setHiddenSystemFields(data.hiddenSystemFields);
    }
    onFormFieldsChanged?.();
  };

  const persistReorder = async (reordered: VehicleFormField[]) => {
    setFormFields(reordered);
    setConfigError(null);
    try {
      const res = await fetch('/api/vehicle-form-fields/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: reordered.map((f) => f.id) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || "Impossible d'enregistrer le classement.");
        return;
      }
      applySchemaResponse(data);
    } catch {
      setConfigError("Erreur de connexion lors du classement.");
    }
  };

  const handleMoveField = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= formFields.length) return;
    const next = [...formFields];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    await persistReorder(next);
  };

  const handleDropField = async (targetFieldId: number) => {
    if (draggedFieldId === null || draggedFieldId === targetFieldId) {
      setDraggedFieldId(null);
      setDragOverFieldId(null);
      return;
    }
    const fromIdx = formFields.findIndex((f) => f.id === draggedFieldId);
    const toIdx = formFields.findIndex((f) => f.id === targetFieldId);
    setDraggedFieldId(null);
    setDragOverFieldId(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...formFields];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistReorder(next);
  };

  const startEditField = (f: VehicleFormField) => {
    setEditingFieldId(f.id);
    setEditName(f.field_name);
    setEditType(f.field_type);
    setEditOptionsText((f.options || []).join(', '));
    setConfigError(null);
    setConfigNotice(null);
  };

  const handleSaveFieldEdit = async (id: number) => {
    if (!editName.trim()) {
      setConfigError('Veuillez saisir le nom du champ.');
      return;
    }
    setSavingConfig(true);
    setConfigError(null);
    try {
      const res = await fetch(`/api/vehicle-form-fields/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field_name: editName.trim(),
          field_type: editType,
          options: editType === 'select' ? parseOptionsText(editOptionsText) : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || 'Erreur lors de la modification.');
        return;
      }
      setEditingFieldId(null);
      setConfigNotice('Champ mis à jour.');
      applySchemaResponse(data);
    } catch {
      setConfigError('Impossible de joindre le serveur.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDeleteFormField = async (f: VehicleFormField) => {
    if (f.is_required || f.field_key === '__sys_matricule') return;
    setSavingConfig(true);
    setConfigError(null);
    setConfigNotice(null);
    try {
      const res = await fetch(`/api/vehicle-form-fields/${f.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || 'Suppression impossible.');
        return;
      }
      if (editingFieldId === f.id) setEditingFieldId(null);
      setConfigNotice(`Champ « ${f.field_name} » supprimé du formulaire.`);
      applySchemaResponse(data);
    } catch {
      setConfigError('Impossible de joindre le serveur.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddGlobalField = async () => {
    if (!newFieldName.trim()) {
      setConfigError('Veuillez saisir le nom du nouveau champ.');
      return;
    }
    setSavingConfig(true);
    setConfigError(null);
    setConfigNotice(null);

    let insert_index: number | undefined = undefined;
    if (newFieldInsertPos === 'start') {
      insert_index = 0;
    } else if (newFieldInsertPos.startsWith('after:')) {
      const afterId = Number(newFieldInsertPos.slice(6));
      const idx = formFields.findIndex((f) => f.id === afterId);
      if (idx >= 0) insert_index = idx + 1;
    }

    try {
      const res = await fetch('/api/vehicle-form-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field_name: newFieldName.trim(),
          field_type: newFieldType,
          options: newFieldType === 'select' ? parseOptionsText(newFieldOptionsText) : [],
          insert_index,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || "Erreur lors de l'ajout du champ.");
        return;
      }
      setNewFieldName('');
      setNewFieldType('text');
      setNewFieldOptionsText('');
      setNewFieldInsertPos('end');
      setConfigNotice('Nouveau champ ajouté au formulaire.');
      applySchemaResponse(data);
    } catch {
      setConfigError('Impossible de joindre le serveur.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRestoreSystemField = async (fieldKey: string) => {
    setSavingConfig(true);
    setConfigError(null);
    setConfigNotice(null);
    try {
      const res = await fetch(`/api/vehicle-form-fields/restore/${encodeURIComponent(fieldKey)}`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || 'Impossible de restaurer ce champ.');
        return;
      }
      setConfigNotice('Champ restauré dans le formulaire.');
      applySchemaResponse(data);
    } catch {
      setConfigError('Impossible de joindre le serveur.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleResetDefaultSchema = async () => {
    setSavingConfig(true);
    setConfigError(null);
    setConfigNotice(null);
    try {
      const res = await fetch('/api/vehicle-form-fields/reset-default', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setConfigError(data.error || 'Réinitialisation impossible.');
        return;
      }
      setConfirmReset(false);
      setEditingFieldId(null);
      setConfigNotice('Ordre et champs par défaut réinitialisés.');
      applySchemaResponse(data);
    } catch {
      setConfigError('Impossible de joindre le serveur.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!systemValues.matricule.trim()) {
      setError("Veuillez renseigner l'immatriculation du véhicule.");
      return;
    }

    const seenKeys = new Set<string>(
      formFields.filter((f) => !f.is_system).map((f) => f.field_key)
    );
    for (let i = 0; i < adHocFields.length; i++) {
      const name = adHocFields[i].field_name.trim();
      if (!name) {
        setError(
          `Veuillez saisir un nom pour chaque champ spécifique ajouté (ligne ${i + 1}) ou le supprimer.`
        );
        return;
      }
      const key = normalizeKeyClient(name);
      if (seenKeys.has(key)) {
        setError(`Le champ « ${name} » existe déjà dans le formulaire.`);
        return;
      }
      seenKeys.add(key);
    }

    setSubmitting(true);

    const globalCustomPayload = formFields
      .filter((f) => !f.is_system)
      .map((f, index) => ({
        definition_id: f.id,
        field_name: f.field_name,
        field_type: f.field_type,
        field_value: customValues[f.field_key] ?? '',
        options: f.field_type === 'select' ? f.options : [],
        sort_order: index,
        register_globally: true,
      }));

    const adHocPayload = adHocFields.map((cf, index) => ({
      definition_id: cf.definition_id,
      field_name: cf.field_name.trim(),
      field_type: cf.field_type,
      field_value: cf.field_value,
      options: cf.field_type === 'select' ? parseOptionsText(cf.optionsText) : [],
      sort_order: globalCustomPayload.length + index,
      register_globally: cf.register_globally,
    }));

    try {
      const url = vehicle ? `/api/vehicles/${vehicle.id}` : '/api/vehicles';
      const method = vehicle ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matricule: systemValues.matricule,
          marque_modele: systemValues.marque_modele,
          proprietaire: systemValues.proprietaire,
          affectation: systemValues.affectation,
          conducteur: systemValues.conducteur,
          telephone: systemValues.telephone,
          derniere_visite: systemValues.derniere_visite,
          prochaine_visite: systemValues.prochaine_visite,
          notes: systemValues.notes,
          custom_fields: [...globalCustomPayload, ...adHocPayload],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erreur lors de l'enregistrement.");
        return;
      }
      onFormFieldsChanged?.();
      onSaved();
      onClose();
    } catch {
      setError('Impossible de joindre le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-modal-title"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Sticky modal header with Mode Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/90 bg-white/95 backdrop-blur-xs shrink-0">
          <div>
            <h2 id="vehicle-modal-title" className="text-lg font-semibold text-slate-900">
              {mode === 'configure'
                ? 'Configurer et classer les champs véhicule'
                : vehicle
                  ? `Modifier le véhicule ${vehicle.matricule}`
                  : 'Ajouter un véhicule'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'configure'
                ? 'Ajoutez, renommez, supprimez ou glissez-déposez les champs selon votre ordre exact.'
                : 'Saisissez les informations du véhicule selon votre grille personnalisée.'}
            </p>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setMode('entry')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'entry'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Saisie véhicule
              </button>
              <button
                type="button"
                onClick={() => setMode('configure')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'configure'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Classer / Modifier champs ({formFields.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {mode === 'entry' ? (
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl">
                {error}
              </div>
            )}

            {schemaLoading && formFields.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Chargement des champs du formulaire...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {formFields.map((field) => {
                  const val = getFieldValue(field);
                  const isWideNotes =
                    field.system_field === 'notes' && field.field_type === 'text';
                  return (
                    <div
                      key={field.id}
                      className={`p-3 rounded-xl border border-slate-200/80 bg-slate-50/40 space-y-1.5 ${
                        isWideNotes ? 'sm:col-span-2 lg:col-span-3' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-700 truncate">
                          {field.field_name}
                          {field.is_required && <span className="text-red-600 ml-1">*</span>}
                        </label>
                        {val && !field.is_required && (
                          <button
                            type="button"
                            onClick={() => setFieldValue(field, '')}
                            className="inline-flex items-center text-slate-400 hover:text-slate-700"
                            title="Vider"
                          >
                            <Eraser className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      {renderFormFieldControl(field)}
                    </div>
                  );
                })}
              </div>
            )}

            {systemValues.derniere_visite && systemValues.prochaine_visite && (
              <div className="text-xs text-slate-600 bg-blue-50/60 border border-blue-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Échéance visite technique enregistrée :{' '}
                  <span className="font-mono-tabular font-semibold text-slate-900">
                    {formatDateFR(systemValues.prochaine_visite)}
                  </span>
                </span>
                <span className="text-slate-500">
                  Les rappels WhatsApp automatiques suivent cette date.
                </span>
              </div>
            )}

            {/* Ad-hoc per-vehicle extra fields */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Champs additionnels rapides
                  </h3>
                  <p className="text-xs text-slate-500">
                    Utilisez « Classer / Modifier champs » en haut pour gérer les colonnes globales, ou ajoutez un champ ponctuel ci-dessous.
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
                    onClick={handleAddAdHocField}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un champ
                  </button>
                </div>
              </div>

              <datalist id="custom-field-name-suggestions">
                {suggestionNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>

              {adHocFields.length > 0 && (
                <div className="space-y-3">
                  {adHocFields.map((cf, idx) => (
                    <div
                      key={cf.uid}
                      className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          Champ ajouté #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAdHocFields((prev) => prev.filter((x) => x.uid !== cf.uid))
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded-md"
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
                            onChange={(e) => handleAdHocNameChange(cf.uid, e.target.value)}
                            placeholder="ex : Assurance, N° Châssis..."
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Type
                          </label>
                          <select
                            value={cf.field_type}
                            onChange={(e) =>
                              handleAdHocTypeChange(cf.uid, e.target.value as CustomFieldType)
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
                          {renderAdHocValueControl(cf)}
                        </div>
                      </div>

                      {cf.field_type === 'select' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Options (séparées par des virgules)
                          </label>
                          <input
                            type="text"
                            value={cf.optionsText}
                            onChange={(e) =>
                              setAdHocFields((prev) =>
                                prev.map((x) =>
                                  x.uid === cf.uid ? { ...x, optionsText: e.target.value } : x
                                )
                              )
                            }
                            placeholder="ex : Option 1, Option 2"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      )}

                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={cf.register_globally}
                          onChange={(e) =>
                            setAdHocFields((prev) =>
                              prev.map((x) =>
                                x.uid === cf.uid
                                  ? { ...x, register_globally: e.target.checked }
                                  : x
                              )
                            )
                          }
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                        />
                        <span>
                          Ajouter aussi ce champ au modèle global pour tous les véhicules
                        </span>
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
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
                className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {submitting
                  ? 'Enregistrement...'
                  : vehicle
                    ? 'Enregistrer les modifications'
                    : 'Ajouter le véhicule'}
              </button>
            </div>
          </form>
        ) : (
          /* CONFIGURE / REORDER FIELDS MODE */
          <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/50">
            {configError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl">
                {configError}
              </div>
            )}
            {configNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-xl flex items-center justify-between gap-2">
                <span>{configNotice}</span>
                <button
                  type="button"
                  onClick={() => setConfigNotice(null)}
                  className="text-xs text-emerald-700 hover:underline"
                >
                  Fermer
                </button>
              </div>
            )}

            {/* Add new global field bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600" />
                Ajouter un nouveau champ au formulaire
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Libellé du champ *
                  </label>
                  <input
                    type="text"
                    value={newFieldName}
                    onChange={(e) => setNewFieldName(e.target.value)}
                    placeholder="ex : Kilométrage, Carte grise, VIN..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Type de donnée
                  </label>
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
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
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Position d&apos;insertion
                  </label>
                  <select
                    value={newFieldInsertPos}
                    onChange={(e) => setNewFieldInsertPos(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="end">À la fin ({formFields.length + 1})</option>
                    <option value="start">Au début (1)</option>
                    {formFields.map((f, idx) => (
                      <option key={f.id} value={`after:${f.id}`}>
                        Après #{idx + 1} ({f.field_name})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 flex items-end">
                  <button
                    type="button"
                    disabled={savingConfig || !newFieldName.trim()}
                    onClick={handleAddGlobalField}
                    className="w-full px-3 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    Ajouter
                  </button>
                </div>
              </div>
              {newFieldType === 'select' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Options de la liste (séparées par des virgules)
                  </label>
                  <input
                    type="text"
                    value={newFieldOptionsText}
                    onChange={(e) => setNewFieldOptionsText(e.target.value)}
                    placeholder="ex : Diesel, Essence, Hybride, Électrique"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
            </div>

            {/* Active fields list with Drag & Drop + Up/Down + Edit + Delete */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Ordre des champs &amp; colonnes ({formFields.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Glissez-déposez les lignes ou utilisez les flèches pour classer le formulaire, le tableau et les exports Excel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmReset((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réinitialiser par défaut
                </button>
              </div>

              {confirmReset && (
                <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-amber-900">
                    Restaurer les 15 colonnes Excel d&apos;origine + 3 champs de suivi dans leur ordre par défaut ? Vos champs supplémentaires seront conservés à la suite.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2.5 py-1 bg-white border border-amber-300 rounded text-amber-900"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={handleResetDefaultSchema}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded"
                    >
                      Confirmer la réinitialisation
                    </button>
                  </div>
                </div>
              )}

              <div className="divide-y divide-slate-200">
                {formFields.map((field, index) => {
                  const isEditing = editingFieldId === field.id;
                  const isDragging = draggedFieldId === field.id;
                  const isDragOver = dragOverFieldId === field.id && draggedFieldId !== field.id;

                  return (
                    <div
                      key={field.id}
                      draggable={!isEditing}
                      onDragStart={() => setDraggedFieldId(field.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverFieldId !== field.id) setDragOverFieldId(field.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropField(field.id);
                      }}
                      onDragEnd={() => {
                        setDraggedFieldId(null);
                        setDragOverFieldId(null);
                      }}
                      className={`px-4 py-3 transition-colors ${
                        isDragging
                          ? 'opacity-50 bg-blue-50'
                          : isDragOver
                            ? 'bg-blue-50/70 border-t-2 border-t-blue-500'
                            : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <div className="sm:col-span-5">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Nom du champ
                              </label>
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Type de donnée
                              </label>
                              <select
                                value={editType}
                                onChange={(e) => setEditType(e.target.value as CustomFieldType)}
                                className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                <option value="text">Texte</option>
                                <option value="number">Nombre</option>
                                <option value="date">Date</option>
                                <option value="phone">Téléphone</option>
                                <option value="select">Liste déroulante</option>
                                <option value="boolean">Oui / Non</option>
                              </select>
                            </div>
                            <div className="sm:col-span-3 flex items-end justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingFieldId(null)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                              >
                                Annuler
                              </button>
                              <button
                                type="button"
                                disabled={savingConfig}
                                onClick={() => handleSaveFieldEdit(field.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Valider
                              </button>
                            </div>
                          </div>
                          {editType === 'select' && (
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Options (séparées par des virgules)
                              </label>
                              <input
                                type="text"
                                value={editOptionsText}
                                onChange={(e) => setEditOptionsText(e.target.value)}
                                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600"
                              title="Glisser-déposer pour réordonner"
                            >
                              <GripVertical className="w-4 h-4" />
                            </span>
                            <span className="inline-flex items-center justify-center w-6 h-6 text-[11px] font-mono-tabular font-semibold bg-slate-100 text-slate-700 rounded-md">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900">
                                  {field.field_name}
                                </span>
                                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                  {getCustomFieldTypeLabel(field.field_type)}
                                </span>
                                {field.is_required && (
                                  <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium border border-blue-200">
                                    <Lock className="w-3 h-3" />
                                    Obligatoire
                                  </span>
                                )}
                              </div>
                              {field.field_type === 'select' && field.options.length > 0 && (
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  Options : {field.options.join(', ')}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={index === 0 || savingConfig}
                              onClick={() => handleMoveField(index, -1)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-30"
                              title="Monter"
                            >
                              <ArrowUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={index === formFields.length - 1 || savingConfig}
                              onClick={() => handleMoveField(index, 1)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-30"
                              title="Descendre"
                            >
                              <ArrowDown className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={savingConfig}
                              onClick={() => startEditField(field)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            {!field.is_required && field.field_key !== '__sys_matricule' && (
                              <button
                                type="button"
                                disabled={savingConfig}
                                onClick={() => handleDeleteFormField(field)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Supprimer
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Restore hidden system fields */}
            {hiddenSystemFields.length > 0 && (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-4 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Champs standards masqués (cliquer pour réactiver)
                </h4>
                <div className="flex flex-wrap gap-2">
                  {hiddenSystemFields.map((hf) => (
                    <button
                      key={hf.field_key}
                      type="button"
                      disabled={savingConfig}
                      onClick={() => handleRestoreSystemField(hf.field_key)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {hf.field_name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setMode('entry')}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Revenir à la saisie véhicule
              </button>
            </div>
          </div>
        )}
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
          Cette action supprimera la fiche de{' '}
          <strong>{vehicle.marque_modele || vehicle.matricule}</strong>
          {vehicle.conducteur ? ` (conducteur : ${vehicle.conducteur})` : ''} ainsi que ses rappels en attente.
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
