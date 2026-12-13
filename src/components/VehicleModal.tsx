import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Vehicle } from '../types';
import { apiFetch } from '../utils/api';
import { calculateNextInspectionDate, formatDateFR } from '../utils/format';

interface VehicleModalProps {
  open: boolean;
  vehicle: Vehicle | null;
  onClose: () => void;
  onSaved: () => void;
}

export function VehicleModal({ open, vehicle, onClose, onSaved }: VehicleModalProps) {
  const [matricule, setMatricule] = useState('');
  const [marqueModele, setMarqueModele] = useState('');
  const [conducteur, setConducteur] = useState('');
  const [telephone, setTelephone] = useState('');
  const [derniereVisite, setDerniereVisite] = useState('');
  const [prochaineVisite, setProchaineVisite] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      if (vehicle) {
        setMatricule(vehicle.matricule);
        setMarqueModele(vehicle.marque_modele);
        setConducteur(vehicle.conducteur);
        setTelephone(vehicle.telephone);
        setDerniereVisite(vehicle.derniere_visite);
        setProchaineVisite(vehicle.prochaine_visite);
        setNotes(vehicle.notes || '');
      } else {
        setMatricule('');
        setMarqueModele('');
        setConducteur('');
        setTelephone('');
        setDerniereVisite('');
        setProchaineVisite('');
        setNotes('');
      }
    }
  }, [open, vehicle]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const url = vehicle ? `/api/vehicles/${vehicle.id}` : '/api/vehicles';
      const method = vehicle ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matricule,
          marque_modele: marqueModele,
          conducteur,
          telephone,
          derniere_visite: derniereVisite,
          prochaine_visite: prochaineVisite,
          notes,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-lg">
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
