import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CalendarCheck2,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  RefreshCw,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { ExcelImportModal } from './components/ExcelImportModal';
import { InspectionUpdateModal, type ModalStep } from './components/InspectionUpdateModal';
import { MrougeAvisModal } from './components/MrougeAvisModal';
import { RepairDetailDrawer } from './components/RepairDetailDrawer';
import { RepairWorkflowModal } from './components/RepairWorkflowModal';
import { Sidebar } from './components/Sidebar';
import { VehicleDetailDrawer } from './components/VehicleDetailDrawer';
import { DeleteConfirmModal, VehicleModal } from './components/VehicleModal';
import { useFirebase } from './contexts/FirebaseContext';
import { firebaseConfig } from './firebase';
import { isRunningStandalone } from './services/standaloneApi';
import type {
  AppSettings,
  CasablancaTime,
  DashboardStats,
  FleetNotification,
  NavSection,
  RepairNotification,
  RepairRequest,
  RepairStats,
  Vehicle,
  VehicleFormField,
} from './types';
import { playAlertChime, showDesktopNotification, unlockAudio } from './utils/audio';
import { formatDateFR, getTriggerLabel } from './utils/format';
import { DashboardView } from './views/DashboardView';
import { HistoryView } from './views/HistoryView';
import { PendingUpdatesView } from './views/PendingUpdatesView';
import { RepairFormView } from './views/RepairFormView';
import { RepairsActiveView } from './views/RepairsActiveView';
import { RepairsHistoryView } from './views/RepairsHistoryView';
import { SettingsView } from './views/SettingsView';
import { UpcomingVisitsView } from './views/UpcomingVisitsView';
import { VehiclesListView } from './views/VehiclesListView';

const DEFAULT_STATS: DashboardStats = {
  total: 0,
  dueWithin7Days: 0,
  dueWithin3Days: 0,
  dueArrived: 0,
  pendingUpdate: 0,
  upToDate: 0,
  recentlyUpdated: 0,
};

const DEFAULT_REPAIR_STATS: RepairStats = {
  total: 0,
  pendingBc: 0,
  bcReceived: 0,
  toSendWhatsapp: 0,
  oriented: 0,
  closed: 0,
  activeCount: 0,
};

const DEFAULT_SETTINGS: AppSettings = {
  timezone: 'Africa/Casablanca',
  default_country_code: '212',
  sound_enabled: 'true',
  auto_backup_enabled: 'true',
  company_name: 'Parc Automobile',
  updated_badge_days: '7',
  wafa_lld_emails: '[]',
  chaabi_lld_emails: '[]',
  chaabi_recipients_json: '{"to":[],"cc":[],"bcc":[]}',
  wafa_recipients_json: '{"to":[],"cc":[],"bcc":[]}',
  mrouge_recipients_json: '{"to":[],"cc":[],"bcc":[]}',
  repair_reminder_time: '10:30',
  repair_storage_subfolder: 'bons-commande',
  app_public_url: '',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<CasablancaTime | null>(null);
  const [stats, setStats] = useState<DashboardStats>(DEFAULT_STATS);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [pendingNotifications, setPendingNotifications] = useState<FleetNotification[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Audio unlock state when browser blocks autoplay before user interaction
  const [audioNeedsUnlock, setAudioNeedsUnlock] = useState(false);
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [dismissedRepairBanner, setDismissedRepairBanner] = useState(false);
  const [dismissedFirebaseBanner, setDismissedFirebaseBanner] = useState(false);

  const {
    user: firebaseUser,
    authReady,
    signingIn,
    syncStatus,
    syncError,
    signInWithGoogle,
    signOutUser,
    triggerPushSync,
    forceFullSync,
    onRemoteDataApplied,
  } = useFirebase();

  // Repair requests state
  const [repairRequests, setRepairRequests] = useState<RepairRequest[]>([]);
  const [repairStats, setRepairStats] = useState<RepairStats>(DEFAULT_REPAIR_STATS);
  const [pendingRepairNotifications, setPendingRepairNotifications] = useState<RepairNotification[]>([]);
  const [editingRepair, setEditingRepair] = useState<RepairRequest | null>(null);
  const [detailRepairId, setDetailRepairId] = useState<number | null>(null);
  const [avisModalRequest, setAvisModalRequest] = useState<RepairRequest | null>(null);
  const [workflowModalRequest, setWorkflowModalRequest] = useState<RepairRequest | null>(null);

  // Modals & Drawers
  const [formFields, setFormFields] = useState<VehicleFormField[]>([]);
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [vehicleModalMode, setVehicleModalMode] = useState<'entry' | 'configure'>('entry');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState<Vehicle | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [detailVehicleId, setDetailVehicleId] = useState<number | null>(null);

  const [inspectionModalState, setInspectionModalState] = useState<{
    open: boolean;
    vehicle: Pick<
      Vehicle,
      'id' | 'matricule' | 'marque_modele' | 'conducteur' | 'telephone' | 'prochaine_visite'
    > | null;
    notification: FleetNotification | null;
    initialStep: ModalStep;
    queueMode: boolean;
  }>({
    open: false,
    vehicle: null,
    notification: null,
    initialStep: 'question',
    queueMode: false,
  });

  const vehiclesRef = useRef<Vehicle[]>([]);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = settings.sound_enabled === 'true';

  const triggerSoundForUnplayed = useCallback(async (notifs: FleetNotification[]) => {
    const unplayed = notifs.filter((n) => n.sound_played === 0);
    if (unplayed.length === 0) return;
    if (!soundEnabledRef.current) return;

    const hasUrgent = unplayed.some(
      (n) => n.trigger_type === 'JOUR_J' || n.trigger_type === 'J_PLUS_1'
    );
    const played = await playAlertChime(hasUrgent);
    if (played) {
      setAudioNeedsUnlock(false);
      await Promise.all(
        unplayed.map((n) =>
          fetch(`/api/notifications/${n.id}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sound_played' }),
          }).catch(() => {})
        )
      );
    } else {
      setAudioNeedsUnlock(true);
    }
  }, []);

  const triggerSoundForUnplayedRepairs = useCallback(async (notifs: RepairNotification[]) => {
    const unplayed = notifs.filter((n) => n.sound_played === 0);
    if (unplayed.length === 0) return;
    if (!soundEnabledRef.current) return;

    const played = await playAlertChime(true);
    if (played) {
      setAudioNeedsUnlock(false);
      await Promise.all(
        unplayed.map((n) =>
          fetch(`/api/repairs/notifications/${n.id}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sound_played' }),
          }).catch(() => {})
        )
      );
    } else {
      setAudioNeedsUnlock(true);
    }
  }, []);

  const fetchRepairs = useCallback(async () => {
    try {
      const res = await fetch('/api/repairs');
      if (!res.ok) return;
      const data = await res.json();
      setRepairRequests(data.requests || []);
      setRepairStats(data.stats || DEFAULT_REPAIR_STATS);
      const pendingRepairs: RepairNotification[] = data.pendingNotifications || [];
      setPendingRepairNotifications(pendingRepairs);
      await triggerSoundForUnplayedRepairs(pendingRepairs);
    } catch {
      // ignore
    }
  }, [triggerSoundForUnplayedRepairs]);

  const fetchDashboard = useCallback(async (): Promise<FleetNotification[]> => {
    try {
      const res = await fetch('/api/dashboard');
      if (!res.ok) return [];
      const data = await res.json();
      setNow(data.now);
      setStats(data.stats || DEFAULT_STATS);
      const nextVehicles: Vehicle[] = data.vehicles || [];
      vehiclesRef.current = nextVehicles;
      setVehicles(nextVehicles);
      const pending: FleetNotification[] = data.pendingNotifications || [];
      setPendingNotifications(pending);
      if (data.settings) setSettings(data.settings);
      if (data.repairStats) setRepairStats(data.repairStats);
      if (data.pendingRepairNotifications) {
        setPendingRepairNotifications(data.pendingRepairNotifications);
      }
      setHistoryRefreshKey((k) => k + 1);
      await triggerSoundForUnplayed(pending);
      return pending;
    } catch {
      return [];
    } finally {
      setLoading(false);
    }
  }, [triggerSoundForUnplayed]);

  const fetchFormFields = useCallback(async () => {
    try {
      const res = await fetch('/api/vehicle-form-fields');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.fields)) {
        setFormFields(data.fields);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
    fetchRepairs();
    fetchFormFields();
  }, [fetchDashboard, fetchRepairs, fetchFormFields]);

  useEffect(() => {
    return onRemoteDataApplied(() => {
      setDismissedBanner(false);
      setDismissedRepairBanner(false);
      void fetchDashboard();
      void fetchRepairs();
      void fetchFormFields();
    });
  }, [onRemoteDataApplied, fetchDashboard, fetchRepairs, fetchFormFields]);

  // Real-time Server-Sent Events subscription for 09:00 / 10:30 / 15:00 server scheduler triggers
  useEffect(() => {
    const es = new EventSource('/api/events');

    const parseEventSource = (event: Event): string | undefined => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { source?: string };
        return parsed?.source;
      } catch {
        return undefined;
      }
    };

    es.addEventListener('notifications_created', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          notifications?: FleetNotification[];
        };
        const createdList = payload.notifications || [];
        if (createdList.length > 0) {
          setDismissedBanner(false);
          for (const n of createdList) {
            showDesktopNotification(`Visite technique · ${n.matricule}`, n.motif);
          }
          fetchDashboard();
        }
      } catch {
        fetchDashboard();
      }
    });

    es.addEventListener('repair_notifications_created', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          notifications?: RepairNotification[];
        };
        const createdList = payload.notifications || [];
        if (createdList.length > 0) {
          setDismissedRepairBanner(false);
          for (const n of createdList) {
            showDesktopNotification(`Réparation · ${n.matricule}`, n.message);
          }
          fetchRepairs();
        }
      } catch {
        fetchRepairs();
      }
    });

    es.addEventListener('repairs_updated', (event) => {
      fetchRepairs();
      if (parseEventSource(event) !== 'firebase_sync') {
        triggerPushSync();
      }
    });

    es.addEventListener('vehicle_updated', (event) => {
      fetchDashboard();
      fetchFormFields();
      if (parseEventSource(event) !== 'firebase_sync') {
        triggerPushSync();
      }
    });

    es.addEventListener('vehicles_imported', (event) => {
      fetchDashboard();
      fetchFormFields();
      if (parseEventSource(event) !== 'firebase_sync') {
        triggerPushSync();
      }
    });

    es.addEventListener('sync_needed', () => {
      fetchFormFields();
      triggerPushSync();
    });

    return () => {
      es.close();
    };
  }, [fetchDashboard, fetchRepairs, fetchFormFields, triggerPushSync]);

  // Client-side 60s scheduler sweep when running in Vercel/Standalone mode (no Node/SSE backend)
  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (!isRunningStandalone()) return;
      try {
        const [vehRes, repRes] = await Promise.all([
          fetch('/api/scheduler/run', { method: 'POST' }),
          fetch('/api/repairs/scheduler/run', { method: 'POST' }),
        ]);
        if (vehRes.ok) {
          const vehData = (await vehRes.json()) as { created?: FleetNotification[] };
          const created = vehData.created || [];
          if (created.length > 0) {
            setDismissedBanner(false);
            for (const n of created) {
              showDesktopNotification(`Visite technique · ${n.matricule}`, n.motif);
            }
            void fetchDashboard();
          }
        }
        if (repRes.ok) {
          const repData = (await repRes.json()) as { created?: RepairNotification[] };
          const created = repData.created || [];
          if (created.length > 0) {
            setDismissedRepairBanner(false);
            for (const n of created) {
              showDesktopNotification(`Réparation · ${n.matricule}`, n.message);
            }
            void fetchRepairs();
          }
        }
      } catch {
        // ignore standalone sweep errors
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [fetchDashboard, fetchRepairs]);

  const handleUnlockAndTestSound = async () => {
    await unlockAudio();
    const ok = await playAlertChime(true);
    if (ok) {
      setAudioNeedsUnlock(false);
      await triggerSoundForUnplayed(pendingNotifications);
      await triggerSoundForUnplayedRepairs(pendingRepairNotifications);
    }
  };

  const advanceToNotification = useCallback((nextNotif: FleetNotification) => {
    const matched = vehiclesRef.current.find((item) => item.id === nextNotif.vehicle_id);
    const targetVehicle = matched ?? {
      id: nextNotif.vehicle_id,
      matricule: nextNotif.matricule,
      marque_modele: '',
      conducteur: nextNotif.conducteur,
      telephone: nextNotif.telephone,
      prochaine_visite: nextNotif.target_due_date,
    };
    setInspectionModalState({
      open: true,
      vehicle: targetVehicle,
      notification: nextNotif,
      initialStep: nextNotif.trigger_type === 'J_PLUS_1' ? 'question' : 'reminder_whatsapp',
      queueMode: true,
    });
  }, []);

  const handleNotificationAction = async (
    notificationId: number,
    action: 'whatsapp_sent' | 'dismiss',
    fromQueue = false
  ) => {
    await fetch(`/api/notifications/${notificationId}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const remaining = await fetchDashboard();
    if (fromQueue && action === 'whatsapp_sent') {
      if (remaining.length > 0) {
        advanceToNotification(remaining[0]);
      } else {
        setInspectionModalState({
          open: true,
          vehicle: null,
          notification: null,
          initialStep: 'completed',
          queueMode: true,
        });
      }
    }
  };

  const handleDeleteVehicle = async () => {
    if (!deletingVehicle) return;
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/vehicles/${deletingVehicle.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (detailVehicleId === deletingVehicle.id) {
          setDetailVehicleId(null);
        }
        setDeletingVehicle(null);
        fetchDashboard();
      }
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleRunSchedulerNow = async () => {
    await fetch('/api/scheduler/run', { method: 'POST' });
    await fetchDashboard();
  };

  const handleRunRepairSchedulerNow = async () => {
    await fetch('/api/repairs/scheduler/run', { method: 'POST' });
    await fetchRepairs();
  };

  const handleAnswerNonDirect = async (vehicle: Vehicle) => {
    const matchingNotif = pendingNotifications.find(
      (n) => n.vehicle_id === vehicle.id && n.trigger_type === 'J_PLUS_1'
    );
    setInspectionModalState({
      open: true,
      vehicle,
      notification: matchingNotif ?? null,
      initialStep: 'relance_non',
      queueMode: Boolean(matchingNotif),
    });
  };

  const todayYMD = now?.dateStr || new Date().toISOString().slice(0, 10);

  const sidebarCounts = useMemo(
    () => ({
      vehicles: stats.total,
      upcoming: vehicles.filter((v) => v.daysRemaining >= 0 && v.daysRemaining <= 7).length,
      pendingUpdate: stats.pendingUpdate,
      unreadNotifications: pendingNotifications.length,
      activeRepairs: repairStats.activeCount,
      closedRepairs: repairStats.closed,
      unreadRepairNotifications: pendingRepairNotifications.length,
    }),
    [
      stats.total,
      stats.pendingUpdate,
      vehicles,
      pendingNotifications.length,
      repairStats.activeCount,
      repairStats.closed,
      pendingRepairNotifications.length,
    ]
  );

  const topActiveNotification = pendingNotifications[0] ?? null;
  const topRepairNotification = pendingRepairNotifications[0] ?? null;

  const sectionLabels: Record<NavSection, string> = {
    dashboard: 'Tableau de bord',
    vehicles: 'Liste des véhicules',
    repairs: 'Demande de réparation / entretien',
    repairs_active: 'Liste des demandes de réparation / entretien en cours',
    repairs_history: 'Historique des demandes clôturées',
    upcoming: 'Visites à effectuer',
    pending: 'Véhicules en attente de mise à jour',
    history: 'Historique des notifications',
    settings: 'Paramètres',
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelect={(section) => {
          if (section === 'repairs') {
            setEditingRepair(null);
          }
          setActiveSection(section);
        }}
        counts={sidebarCounts}
        companyName={settings.company_name}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200/90 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline font-medium">FlotteContrôle</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {sectionLabels[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {audioNeedsUnlock && (
              <button
                type="button"
                onClick={handleUnlockAndTestSound}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Activer le son des alertes
              </button>
            )}

            {authReady && !firebaseUser && (
              <button
                type="button"
                onClick={signInWithGoogle}
                disabled={signingIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                {signingIn ? 'Connexion...' : 'Connecter Firebase'}
              </button>
            )}

            {authReady && firebaseUser && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                {syncStatus === 'offline' || syncStatus === 'error' ? (
                  <CloudOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                ) : (
                  <Cloud
                    className={`w-3.5 h-3.5 shrink-0 ${
                      syncStatus === 'syncing' ? 'text-blue-600 animate-pulse' : 'text-emerald-600'
                    }`}
                  />
                )}
                <span className="hidden md:inline text-xs font-medium text-slate-700 max-w-[160px] truncate">
                  {syncStatus === 'syncing'
                    ? 'Synchronisation...'
                    : syncStatus === 'offline'
                      ? 'Hors ligne'
                      : syncStatus === 'error'
                        ? 'Erreur sync'
                        : firebaseUser.email || 'Synchronisé'}
                </span>
                <button
                  type="button"
                  onClick={() => void forceFullSync()}
                  disabled={syncStatus === 'syncing'}
                  title="Synchroniser maintenant avec Firebase"
                  className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 disabled:opacity-50 rounded"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  title="Se déconnecter de Firebase"
                  className="p-1 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {now && (
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-200/90 rounded-lg text-xs font-mono-tabular text-slate-600 whitespace-nowrap">
                <span>{formatDateFR(now.dateStr)}</span>
                <span className="text-slate-300">·</span>
                <span className="font-semibold text-slate-800">{now.timeStr}</span>
              </div>
            )}
          </div>
        </header>

        {/* Firebase sign-in / sync status strip */}
        {authReady && !firebaseUser && !dismissedFirebaseBanner && (
          <div className="bg-[#0F172A] text-white px-4 sm:px-8 py-2.5 border-b border-slate-800">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-[13px] text-slate-200">
                <Cloud className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Connectez votre compte Google pour synchroniser vos véhicules, réparations et paramètres sur Firebase entre tous vos appareils.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  disabled={signingIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 rounded-lg"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {signingIn ? 'Connexion...' : 'Se connecter avec Google'}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedFirebaseBanner(true)}
                  className="p-1 text-slate-400 hover:text-white rounded"
                  aria-label="Masquer le message Firebase"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {syncError && (
          <div className="bg-red-50 border-b border-red-200 px-4 sm:px-8 py-2.5">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
              <span className="font-medium">Synchronisation Firebase : {syncError}</span>
              <div className="flex items-center gap-3 shrink-0">
                {syncError.includes('Domaine non autorisé') && (
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline hover:text-red-950"
                  >
                    Autoriser dans Firebase Console
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void forceFullSync()}
                  className="font-semibold underline hover:text-red-950 shrink-0"
                >
                  Réessayer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Persistent alert banner if active notification exists */}
        {topActiveNotification && !dismissedBanner && (
          <div className="bg-amber-50/90 border-b border-amber-200/90 px-4 sm:px-8 py-3.5">
            <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                  <BellRing className="w-4 h-4" />
                </div>
                {topActiveNotification.trigger_type === 'J_PLUS_1' ? (
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-semibold text-amber-950">
                      Mise à jour des informations du véhicule
                      {pendingNotifications.length > 1 && (
                        <span className="font-normal text-amber-800 font-mono-tabular">
                          {' '}
                          · 1 / {pendingNotifications.length} en attente
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-amber-950 leading-relaxed">
                      Bonjour, les informations relatives à la visite technique du véhicule{' '}
                      <span className="font-mono-tabular font-semibold bg-amber-100/80 px-1.5 py-0.5 rounded">
                        {topActiveNotification.matricule}
                      </span>{' '}
                      (conducteur : {topActiveNotification.conducteur}) nécessitent une mise à jour.{' '}
                      Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                    </p>
                  </div>
                ) : (
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-amber-950">
                      {getTriggerLabel(topActiveNotification.trigger_type)} ·{' '}
                      <span className="font-mono-tabular">{topActiveNotification.matricule}</span> ·{' '}
                      {topActiveNotification.conducteur}
                      {pendingNotifications.length > 1 && (
                        <span className="font-normal text-amber-800 font-mono-tabular">
                          {' '}
                          · 1 / {pendingNotifications.length} en attente
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-amber-950">{topActiveNotification.motif}</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {topActiveNotification.trigger_type === 'J_PLUS_1' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const v = vehicles.find(
                          (item) => item.id === topActiveNotification.vehicle_id
                        );
                        if (v) {
                          setInspectionModalState({
                            open: true,
                            vehicle: v,
                            notification: topActiveNotification,
                            initialStep: 'form_oui',
                            queueMode: true,
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                    >
                      <CalendarCheck2 className="w-3.5 h-3.5" />
                      OUI
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const v = vehicles.find(
                          (item) => item.id === topActiveNotification.vehicle_id
                        );
                        if (v) {
                          setInspectionModalState({
                            open: true,
                            vehicle: v,
                            notification: topActiveNotification,
                            initialStep: 'relance_non',
                            queueMode: true,
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                    >
                      NON
                    </button>
                  </>
                ) : (
                  <a
                    href={topActiveNotification.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      handleNotificationAction(topActiveNotification.id, 'whatsapp_sent', true)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Envoyer sur WhatsApp
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setDismissedBanner(true)}
                  className="p-1.5 text-amber-700 hover:text-amber-950 hover:bg-amber-100 rounded-lg"
                  aria-label="Masquer la bannière"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Persistent repair reminder banner if active 10:30 repair notification exists */}
        {topRepairNotification && !dismissedRepairBanner && (
          <div className="bg-blue-50/90 border-b border-blue-200/90 px-4 sm:px-8 py-3">
            <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-1.5 rounded-lg bg-blue-100 text-blue-700 shrink-0 mt-0.5">
                  <Wrench className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-blue-950">
                    Suivi réparation ({topRepairNotification.scheduled_time}) ·{' '}
                    <span className="font-mono-tabular">{topRepairNotification.matricule}</span>
                    {pendingRepairNotifications.length > 1 && (
                      <span className="font-normal text-blue-800 font-mono-tabular">
                        {' '}
                        · 1 / {pendingRepairNotifications.length} rappel(s) réparation
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-blue-950">{topRepairNotification.message}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('repairs_active');
                    setDetailRepairId(topRepairNotification.repair_request_id);
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap"
                >
                  Accéder à la demande
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedRepairBanner(true)}
                  className="p-1.5 text-blue-700 hover:text-blue-950 hover:bg-blue-100 rounded-lg"
                  aria-label="Masquer le rappel réparation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-36 bg-slate-900/90 border border-slate-800 rounded-2xl" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
                <div className="h-32 bg-white border border-slate-200 rounded-xl" />
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="xl:col-span-4 h-56 bg-white border border-slate-200 rounded-xl" />
                <div className="xl:col-span-8 h-56 bg-white border border-slate-200 rounded-xl" />
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardView
                  stats={stats}
                  repairStats={repairStats}
                  vehicles={vehicles}
                  pendingNotifications={pendingNotifications}
                  onNavigate={setActiveSection}
                  onAddVehicle={() => {
                    setEditingVehicle(null);
                    setVehicleModalMode('entry');
                    setVehicleModalOpen(true);
                  }}
                  onImportExcel={() => {
                    setActiveSection('vehicles');
                    setImportModalOpen(true);
                  }}
                  onCreateRepair={() => {
                    setEditingRepair(null);
                    setActiveSection('repairs');
                  }}
                  onSelectVehicle={(id) => setDetailVehicleId(id)}
                  onOpenInspectionModal={(v, n, step) =>
                    setInspectionModalState({
                      open: true,
                      vehicle: v,
                      notification: n ?? null,
                      initialStep:
                        step ?? (n?.trigger_type === 'J_PLUS_1' ? 'question' : 'form_oui'),
                      queueMode: Boolean(n),
                    })
                  }
                  onNotificationWhatsAppClick={(id) =>
                    handleNotificationAction(id, 'whatsapp_sent', true)
                  }
                  onTestSound={handleUnlockAndTestSound}
                />
              )}

              {activeSection === 'vehicles' && (
                <VehiclesListView
                  vehicles={vehicles}
                  formFields={formFields}
                  onAdd={() => {
                    setEditingVehicle(null);
                    setVehicleModalMode('entry');
                    setVehicleModalOpen(true);
                  }}
                  onConfigureFields={() => {
                    setEditingVehicle(null);
                    setVehicleModalMode('configure');
                    setVehicleModalOpen(true);
                  }}
                  onImportExcel={() => setImportModalOpen(true)}
                  onEdit={(v) => {
                    setEditingVehicle(v);
                    setVehicleModalMode('entry');
                    setVehicleModalOpen(true);
                  }}
                  onDelete={(v) => setDeletingVehicle(v)}
                  onSelectVehicle={(id) => setDetailVehicleId(id)}
                  onOpenInspectionModal={(v) =>
                    setInspectionModalState({
                      open: true,
                      vehicle: v,
                      notification: null,
                      initialStep: v.daysRemaining < 0 ? 'question' : 'form_oui',
                      queueMode: false,
                    })
                  }
                />
              )}

              {activeSection === 'repairs' && (
                <RepairFormView
                  vehicles={vehicles}
                  editingRequest={editingRepair}
                  onRefreshRepairs={fetchRepairs}
                  onOpenMrougeAvis={(req) => setAvisModalRequest(req)}
                  onNavigateDashboard={() => setActiveSection('dashboard')}
                  onNavigateActiveList={() => setActiveSection('repairs_active')}
                  onOpenSettings={() => setActiveSection('settings')}
                  onClearEditing={() => setEditingRepair(null)}
                />
              )}

              {activeSection === 'repairs_active' && (
                <RepairsActiveView
                  requests={repairRequests}
                  pendingNotifications={pendingRepairNotifications}
                  onCreateNew={() => {
                    setEditingRepair(null);
                    setActiveSection('repairs');
                  }}
                  onCompleteProcedure={(req) => setWorkflowModalRequest(req)}
                  onOpenDetail={(id) => setDetailRepairId(id)}
                  onRefresh={fetchRepairs}
                />
              )}

              {activeSection === 'repairs_history' && (
                <RepairsHistoryView
                  requests={repairRequests}
                  onOpenDetail={(id) => setDetailRepairId(id)}
                />
              )}

              {activeSection === 'upcoming' && (
                <UpcomingVisitsView
                  vehicles={vehicles}
                  onSelectVehicle={(id) => setDetailVehicleId(id)}
                  onOpenInspectionModal={(v) =>
                    setInspectionModalState({
                      open: true,
                      vehicle: v,
                      notification: null,
                      initialStep: 'form_oui',
                      queueMode: false,
                    })
                  }
                />
              )}

              {activeSection === 'pending' && (
                <PendingUpdatesView
                  vehicles={vehicles}
                  onSelectVehicle={(id) => setDetailVehicleId(id)}
                  onAnswerOui={(v) => {
                    const matchingNotif =
                      pendingNotifications.find(
                        (n) => n.vehicle_id === v.id && n.trigger_type === 'J_PLUS_1'
                      ) ?? null;
                    setInspectionModalState({
                      open: true,
                      vehicle: v,
                      notification: matchingNotif,
                      initialStep: 'form_oui',
                      queueMode: Boolean(matchingNotif),
                    });
                  }}
                  onAnswerNon={handleAnswerNonDirect}
                />
              )}

              {activeSection === 'history' && (
                <HistoryView
                  vehicles={vehicles}
                  refreshKey={historyRefreshKey}
                  onOpenInspectionModal={(v, n, step) =>
                    setInspectionModalState({
                      open: true,
                      vehicle: v,
                      notification: n ?? null,
                      initialStep: step ?? 'question',
                      queueMode: n?.status === 'PENDING',
                    })
                  }
                  onNotificationWhatsAppClick={(id) =>
                    handleNotificationAction(id, 'whatsapp_sent', false)
                  }
                />
              )}

              {activeSection === 'settings' && (
                <SettingsView
                  settings={settings}
                  now={now}
                  onSettingsUpdated={(updated) => {
                    setSettings(updated);
                    fetchRepairs();
                    triggerPushSync();
                  }}
                  onCustomFieldsUpdated={() => {
                    fetchFormFields();
                    fetchDashboard();
                    triggerPushSync();
                  }}
                  onTestSound={handleUnlockAndTestSound}
                  onRunSchedulerNow={handleRunSchedulerNow}
                  onRunRepairSchedulerNow={handleRunRepairSchedulerNow}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <VehicleModal
        open={vehicleModalOpen}
        vehicle={editingVehicle}
        initialMode={vehicleModalMode}
        formFields={formFields}
        onClose={() => setVehicleModalOpen(false)}
        onSaved={() => {
          void fetchDashboard();
          void fetchFormFields();
          triggerPushSync();
        }}
        onFormFieldsChanged={() => {
          void fetchFormFields();
          void fetchDashboard();
          triggerPushSync();
        }}
        onOpenSettings={() => {
          setVehicleModalOpen(false);
          setActiveSection('settings');
        }}
      />

      <ExcelImportModal
        open={importModalOpen}
        formFields={formFields}
        onClose={() => setImportModalOpen(false)}
        onImported={() => {
          void fetchDashboard();
          void fetchFormFields();
        }}
      />

      <DeleteConfirmModal
        vehicle={deletingVehicle}
        onCancel={() => setDeletingVehicle(null)}
        onConfirm={handleDeleteVehicle}
        deleting={deletingBusy}
      />

      <InspectionUpdateModal
        open={inspectionModalState.open}
        vehicle={inspectionModalState.vehicle}
        notification={inspectionModalState.notification}
        initialStep={inspectionModalState.initialStep}
        queueMode={inspectionModalState.queueMode}
        pendingCount={pendingNotifications.length}
        todayYMD={todayYMD}
        onClose={() =>
          setInspectionModalState((prev) => ({ ...prev, open: false }))
        }
        onReturnToDashboard={() => {
          setInspectionModalState((prev) => ({ ...prev, open: false }));
          setActiveSection('dashboard');
        }}
        onCompleted={fetchDashboard}
        onAdvanceToNotification={advanceToNotification}
      />

      <VehicleDetailDrawer
        vehicleId={detailVehicleId}
        formFields={formFields}
        onClose={() => setDetailVehicleId(null)}
        onEdit={(v) => {
          setDetailVehicleId(null);
          setEditingVehicle(v);
          setVehicleModalMode('entry');
          setVehicleModalOpen(true);
        }}
        onOpenInspectionUpdate={(v) => {
          setDetailVehicleId(null);
          setInspectionModalState({
            open: true,
            vehicle: v,
            notification: null,
            initialStep: v.daysRemaining < 0 ? 'question' : 'form_oui',
            queueMode: false,
          });
        }}
      />

      <RepairDetailDrawer
        repairId={detailRepairId}
        onClose={() => setDetailRepairId(null)}
        onEdit={(req) => {
          setDetailRepairId(null);
          setEditingRepair(req);
          setActiveSection('repairs');
        }}
        onCompleteProcedure={(req) => setWorkflowModalRequest(req)}
        onOpenMrougeAvis={(req) => setAvisModalRequest(req)}
      />

      <MrougeAvisModal
        open={Boolean(avisModalRequest)}
        request={avisModalRequest}
        onClose={() => setAvisModalRequest(null)}
        onUpdated={async (updated) => {
          setAvisModalRequest(updated);
          if (workflowModalRequest?.id === updated.id) {
            setWorkflowModalRequest(updated);
          }
          await fetchRepairs();
        }}
      />

      <RepairWorkflowModal
        open={Boolean(workflowModalRequest)}
        request={workflowModalRequest}
        onClose={() => setWorkflowModalRequest(null)}
        onRefresh={fetchRepairs}
        onReturnToDashboard={() => setActiveSection('dashboard')}
        onOpenMrougeAvis={(req) => setAvisModalRequest(req)}
        onOpenSettings={() => setActiveSection('settings')}
      />
    </div>
  );
}
