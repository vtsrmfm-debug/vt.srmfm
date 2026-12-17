import { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Vehicle, VehicleFormField } from '../types';
import {
  downloadExcelEndpoint,
  formatDateFR,
  getStatusDotBgClass,
  getStatusTextClass,
} from '../utils/format';

interface VehiclesListViewProps {
  vehicles: Vehicle[];
  formFields?: VehicleFormField[];
  onAdd: () => void;
  onConfigureFields?: () => void;
  onImportExcel: () => void;
  onEdit: (vehicle: Vehicle) => void;
  onDelete: (vehicle: Vehicle) => void;
  onSelectVehicle: (id: number) => void;
  onOpenInspectionModal: (vehicle: Vehicle) => void;
}

const FALLBACK_FIELDS: VehicleFormField[] = [
  {
    id: 1,
    field_key: '__sys_matricule',
    field_name: 'Immatriculation',
    field_type: 'text',
    options: [],
    sort_order: 0,
    is_system: true,
    system_field: 'matricule',
    is_required: true,
  },
  {
    id: 2,
    field_key: '__sys_marque_modele',
    field_name: 'Marque / Modèle',
    field_type: 'text',
    options: [],
    sort_order: 1,
    is_system: true,
    system_field: 'marque_modele',
  },
  {
    id: 3,
    field_key: '__sys_proprietaire',
    field_name: 'Prestataire',
    field_type: 'select',
    options: ['CHAABI LLD', 'WAFA LLD', 'SRM-FM (M-rouge)'],
    sort_order: 2,
    is_system: true,
    system_field: 'proprietaire',
  },
  {
    id: 4,
    field_key: '__sys_affectation',
    field_name: "Site / Agence d'affectation",
    field_type: 'text',
    options: [],
    sort_order: 3,
    is_system: true,
    system_field: 'affectation',
  },
  {
    id: 5,
    field_key: '__sys_conducteur',
    field_name: 'Conducteur',
    field_type: 'text',
    options: [],
    sort_order: 4,
    is_system: true,
    system_field: 'conducteur',
  },
  {
    id: 6,
    field_key: '__sys_telephone',
    field_name: 'Téléphone WhatsApp',
    field_type: 'phone',
    options: [],
    sort_order: 5,
    is_system: true,
    system_field: 'telephone',
  },
  {
    id: 7,
    field_key: '__sys_derniere_visite',
    field_name: 'Date de la Dérnière VT',
    field_type: 'date',
    options: [],
    sort_order: 6,
    is_system: true,
    system_field: 'derniere_visite',
  },
  {
    id: 8,
    field_key: '__sys_prochaine_visite',
    field_name: 'Date de la Prochaine VT',
    field_type: 'date',
    options: [],
    sort_order: 7,
    is_system: true,
    system_field: 'prochaine_visite',
  },
];

function getRawFieldValue(v: Vehicle, field: VehicleFormField): string {
  if (field.is_system && field.system_field) {
    return String(v[field.system_field] ?? '');
  }
  const matched = v.custom_fields?.find(
    (cf) => cf.definition_id === field.id || cf.field_key === field.field_key
  );
  return String(matched?.field_value ?? '');
}

function formatCellValue(v: Vehicle, field: VehicleFormField): string {
  const raw = getRawFieldValue(v, field).trim();
  if (!raw) return '—';
  if (field.field_type === 'date') return formatDateFR(raw);
  if (field.field_type === 'boolean') {
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === 'oui' || lower === '1') return 'Oui';
    if (lower === 'false' || lower === 'non' || lower === '0') return 'Non';
  }
  if (field.field_type === 'number') {
    const num = Number(raw);
    return Number.isFinite(num) ? num.toLocaleString('fr-FR') : raw;
  }
  return raw;
}

export function VehiclesListView({
  vehicles,
  formFields,
  onAdd,
  onConfigureFields,
  onImportExcel,
  onEdit,
  onDelete,
  onSelectVehicle,
  onOpenInspectionModal,
}: VehiclesListViewProps) {
  const [searchMatricule, setSearchMatricule] = useState('');
  const [selectedDriver, setSelectedDriver] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');

  const columns = useMemo(
    () => (formFields && formFields.length > 0 ? formFields : FALLBACK_FIELDS),
    [formFields]
  );

  const drivers = useMemo(() => {
    const unique = Array.from(
      new Set(vehicles.map((v) => v.conducteur?.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'fr'));
    return unique;
  }, [vehicles]);

  const filteredVehicles = useMemo(() => {
    const q = searchMatricule.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (q) {
        const haystack = [
          v.matricule,
          v.marque_modele,
          v.proprietaire,
          v.affectation,
          v.conducteur,
          v.telephone,
          v.notes,
          ...(v.custom_fields || []).map((cf) => cf.field_value),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (selectedDriver !== 'ALL' && v.conducteur !== selectedDriver) {
        return false;
      }
      if (selectedStatus !== 'ALL') {
        if (selectedStatus === 'UP_TO_DATE' && v.color !== 'green' && v.color !== 'blue') {
          return false;
        }
        if (selectedStatus === 'DUE_7' && v.color !== 'orange') {
          return false;
        }
        if (selectedStatus === 'DUE_EXPIRED' && v.color !== 'red') {
          return false;
        }
        if (selectedStatus === 'UPDATED' && v.statusCode !== 'UPDATED') {
          return false;
        }
      }
      return true;
    });
  }, [vehicles, searchMatricule, selectedDriver, selectedStatus]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Liste des véhicules
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-mono-tabular">
            {filteredVehicles.length} véhicule(s) affiché(s) sur {vehicles.length} · {columns.length} colonne(s) configurée(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onConfigureFields && (
            <button
              type="button"
              onClick={onConfigureFields}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Configurer les champs
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void downloadExcelEndpoint(
                '/api/export-template',
                'modele_import_vehicules.xlsx'
              );
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-slate-500" />
            Modèle Excel
          </button>
          <button
            type="button"
            onClick={onImportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-slate-600" />
            Importer Excel
          </button>
          <button
            type="button"
            onClick={() => {
              void downloadExcelEndpoint(
                '/api/export-excel',
                'visites_techniques.xlsx'
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-slate-600" />
            Exporter en Excel
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Ajouter un véhicule
          </button>
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchMatricule}
            onChange={(e) => setSearchMatricule(e.target.value)}
            placeholder="Rechercher (immatriculation, modèle, SQL, prestataire, carte, conducteur...)"
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50/70 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {drivers.length > 0 && (
            <select
              value={selectedDriver}
              onChange={(e) => setSelectedDriver(e.target.value)}
              aria-label="Filtrer par conducteur"
              className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-slate-50/70 text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">Tous les conducteurs</option>
              {drivers.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/60">
            {[
              { id: 'ALL', label: 'Tous' },
              { id: 'UP_TO_DATE', label: 'À jour' },
              { id: 'DUE_7', label: 'Sous 7 j' },
              { id: 'DUE_EXPIRED', label: 'À échéance' },
              { id: 'UPDATED', label: 'Mis à jour' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatus(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedStatus === tab.id
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Dynamic Table matching configured field order */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {filteredVehicles.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {vehicles.length === 0
                ? 'Aucun véhicule dans la base de données.'
                : 'Aucun véhicule ne correspond aux critères de recherche.'}
            </p>
            {vehicles.length === 0 && (
              <button
                type="button"
                onClick={onAdd}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Ajouter un premier véhicule
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {columns.map((col) => (
                    <th key={col.id} className="py-3 px-3.5 whitespace-nowrap">
                      {col.field_name}
                    </th>
                  ))}
                  <th className="py-3 px-3.5 whitespace-nowrap">Statut VT</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap sticky right-0 bg-slate-50/95 border-l border-slate-200/80">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-xs sm:text-sm">
                {filteredVehicles.map((v) => (
                  <tr key={v.id} className="group hover:bg-slate-50/80">
                    {columns.map((col) => {
                      if (col.system_field === 'matricule') {
                        return (
                          <td key={col.id} className="py-3 px-3.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSelectVehicle(v.id)}
                              className="font-mono-tabular text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2 py-1 rounded-md"
                            >
                              {v.matricule}
                            </button>
                          </td>
                        );
                      }

                      const formatted = formatCellValue(v, col);
                      const isEmpty = formatted === '—';
                      const isMono =
                        col.field_type === 'date' ||
                        col.field_type === 'number' ||
                        col.field_type === 'phone';
                      const isPrimaryDate = col.system_field === 'prochaine_visite';

                      return (
                        <td
                          key={col.id}
                          className={`py-3 px-3.5 whitespace-nowrap max-w-[220px] truncate text-xs ${
                            isEmpty
                              ? 'text-slate-400'
                              : isPrimaryDate
                                ? 'font-semibold text-slate-900'
                                : 'text-slate-700'
                          } ${isMono && !isEmpty ? 'font-mono-tabular' : ''}`}
                          title={!isEmpty ? formatted : undefined}
                        >
                          {formatted}
                        </td>
                      );
                    })}

                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <span className={`w-2 h-2 rounded-xs ${getStatusDotBgClass(v.color)}`} />
                        <span className={getStatusTextClass(v.color)}>{v.statusLabel}</span>
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 border-l border-slate-200/80">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectVehicle(v.id)}
                          title="Fiche détaillée"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                          aria-label={`Fiche détaillée de ${v.matricule}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <a
                          href={v.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Envoyer sur WhatsApp"
                          className="p-1.5 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-md"
                          aria-label={`WhatsApp pour ${v.matricule}`}
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenInspectionModal(v)}
                          title="Mettre à jour les dates de visite"
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50/70 hover:bg-blue-100 rounded-md"
                        >
                          MAJ dates
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(v)}
                          title="Modifier"
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                          aria-label={`Modifier ${v.matricule}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(v)}
                          title="Supprimer"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                          aria-label={`Supprimer ${v.matricule}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
