import { useEffect, useState } from 'react';
import { Bell, Database, Download, RefreshCw, Save, Volume2 } from 'lucide-react';
import type { AppSettings, BackupEntry, CasablancaTime } from '../types';
import { apiFetch, downloadAuthenticatedFile } from '../utils/api';
import { formatBytes, formatDateTimeFR } from '../utils/format';

interface SettingsViewProps {
  settings: AppSettings;
  now: CasablancaTime | null;
  onSettingsUpdated: (updated: AppSettings) => void;
  onTestSound: () => void;
  onRunSchedulerNow: () => Promise<void>;
}

export function SettingsView({
  settings,
  now,
  onSettingsUpdated,
  onTestSound,
  onRunSchedulerNow,
}: SettingsViewProps) {
  const [companyName, setCompanyName] = useState(settings.company_name);
  const [countryCode, setCountryCode] = useState(settings.default_country_code);
  const [soundEnabled, setSoundEnabled] = useState(settings.sound_enabled === 'true');
  const [autoBackup, setAutoBackup] = useState(settings.auto_backup_enabled === 'true');
  const [updatedBadgeDays, setUpdatedBadgeDays] = useState(settings.updated_badge_days);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const loadBackups = () => {
    apiFetch('/api/backups')
      .then((res) => res.json())
      .then((data) => setBackups(data.backups || []))
      .catch(() => {});
  };

  useEffect(() => {
    setCompanyName(settings.company_name);
    setCountryCode(settings.default_country_code);
    setSoundEnabled(settings.sound_enabled === 'true');
    setAutoBackup(settings.auto_backup_enabled === 'true');
    setUpdatedBadgeDays(settings.updated_badge_days);
  }, [settings]);

  useEffect(() => {
    loadBackups();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim() || 'Parc Automobile',
          default_country_code: countryCode.replace(/\D/g, '') || '212',
          sound_enabled: soundEnabled ? 'true' : 'false',
          auto_backup_enabled: autoBackup ? 'true' : 'false',
          updated_badge_days: updatedBadgeDays || '7',
        }),
      });
      const data = await res.json();
      if (res.ok && data.settings) {
        onSettingsUpdated(data.settings);
        setSaveMessage('Paramètres enregistrés.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await apiFetch('/api/backups', { method: 'POST' });
      if (res.ok) {
        loadBackups();
      }
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  const handleCheckNow = async () => {
    setRunningCheck(true);
    try {
      await onRunSchedulerNow();
    } finally {
      setRunningCheck(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Paramètres</h1>
        <p className="text-xs text-slate-500 mt-1">
          Configuration du fuseau horaire, des alertes sonores, de WhatsApp et des sauvegardes de la base de données
        </p>
      </div>

      {/* General & Notification Settings */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Paramètres généraux et automatisation
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nom de l’entreprise / parc
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Indicatif pays WhatsApp par défaut
            </label>
            <input
              type="text"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              placeholder="212"
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-xs text-slate-500 mt-1">
              Utilisé pour convertir automatiquement les numéros locaux (ex : 06... → +2126...)
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Fuseau horaire du planificateur serveur
            </label>
            <input
              type="text"
              readOnly
              value="Africa/Casablanca"
              className="w-full px-3 py-2 text-sm font-mono-tabular bg-slate-50 text-slate-700 border border-slate-200 rounded-lg"
            />
            {now && (
              <p className="text-xs text-slate-500 mt-1">
                Heure serveur actuelle : <span className="font-mono-tabular">{formatDateTimeFR(now.iso)}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Durée d’affichage « Informations mises à jour » (jours)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={updatedBadgeDays}
              onChange={(e) => setUpdatedBadgeDays(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-100">
          <label className="flex items-center gap-3 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            <span>Activer l’alerte sonore automatique lors des rappels (09h00 et 15h00)</span>
          </label>

          <label className="flex items-center gap-3 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackup}
              onChange={(e) => setAutoBackup(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            <span>Sauvegarde automatique quotidienne de la base de données (23h55 Africa/Casablanca)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTestSound}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Volume2 className="w-4 h-4 text-slate-500" />
              Tester l’alerte sonore
            </button>

            {notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={handleRequestBrowserNotifications}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Bell className="w-4 h-4 text-slate-500" />
                {notifPermission === 'granted'
                  ? 'Notifications bureau autorisées'
                  : 'Autoriser les notifications bureau'}
              </button>
            )}

            <button
              type="button"
              disabled={runningCheck}
              onClick={handleCheckNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 text-slate-500 ${runningCheck ? 'animate-spin' : ''}`} />
              Vérifier les échéances maintenant
            </button>
          </div>

          <div className="flex items-center gap-3">
            {saveMessage && <span className="text-xs font-medium text-emerald-700">{saveMessage}</span>}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </div>
      </form>

      {/* Backups & Excel Export */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Sauvegardes de la base de données et exportation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stockage persistant SQLite avec historique des sauvegardes automatiques et manuelles
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile('/api/export-excel', 'visites_techniques.xlsx').catch(
                  () => {}
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-4 h-4 text-slate-500" />
              Exporter Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              {creatingBackup ? 'Sauvegarde...' : 'Créer une sauvegarde'}
            </button>
          </div>
        </div>

        {backups.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Aucune sauvegarde enregistrée pour l’instant. Cliquez sur « Créer une sauvegarde » ou attendez la sauvegarde automatique de 23h55.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Fichier</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Véhicules</th>
                  <th className="py-3 px-4">Taille</th>
                  <th className="py-3 px-4 text-right">Télécharger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono-tabular text-slate-600 whitespace-nowrap">
                      {formatDateTimeFR(b.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-900">{b.filename}</td>
                    <td className="py-3 px-4 text-slate-700">{b.backup_type}</td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-700">{b.vehicle_count}</td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-600">
                      {formatBytes(b.size_bytes)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/api/backups/${encodeURIComponent(b.filename)}/download`,
                            b.filename
                          ).catch(() => {})
                        }
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger (.db)
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
