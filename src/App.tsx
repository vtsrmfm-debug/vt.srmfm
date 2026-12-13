import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CalendarCheck2, Menu, MessageCircle, Volume2, X } from 'lucide-react';
import { InspectionUpdateModal, type ModalStep } from './components/InspectionUpdateModal';
import { LoginPage } from './components/LoginPage';
import { Sidebar } from './components/Sidebar';
import { VehicleDetailDrawer } from './components/VehicleDetailDrawer';
import { DeleteConfirmModal, VehicleModal } from './components/VehicleModal';
import type {
  AppSettings,
  CasablancaTime,
  DashboardStats,
  FleetNotification,
  NavSection,
  Vehicle,
} from './types';
import { apiFetch, getAuthToken, setAuthToken, setOnUnauthorized } from './utils/api';
import { playAlertChime, showDesktopNotification, unlockAudio } from './utils/audio';
import { formatDateFR, getTriggerLabel } from './utils/format';
import { DashboardView } from './views/DashboardView';
import { ExcelImportView } from './views/ExcelImportView';
import { HistoryView } from './views/HistoryView';
import { PendingUpdatesView } from './views/PendingUpdatesView';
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

const DEFAULT_SETTINGS: AppSettings = {
  timezone: 'Africa/Casablanca',
  default_country_code: '212',
  sound_enabled: 'true',
  auto_backup_enabled: 'true',
  company_name: 'Parc Automobile',
  updated_badge_days: '7',
};

export default function App() {
  const [authUser, setAuthUser] = useState<string | null>(null);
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

  // Modals & Drawers
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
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
          apiFetch(`/api/notifications/${n.id}/action`, {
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

  const handleLogout = useCallback(() => {
    apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setAuthUser(null);
    setVehicles([]);
    setPendingNotifications([]);
    setStats(DEFAULT_STATS);
    setDetailVehicleId(null);
    setInspectionModalState((prev) => ({ ...prev, open: false }));
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setAuthUser(null);
      setVehicles([]);
      setPendingNotifications([]);
      setStats(DEFAULT_STATS);
    });
    return () => setOnUnauthorized(null);
  }, []);

  const fetchDashboard = useCallback(async (): Promise<FleetNotification[]> => {
    if (!getAuthToken()) return [];
    try {
      const res = await apiFetch('/api/dashboard');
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
      setHistoryRefreshKey((k) => k + 1);
      await triggerSoundForUnplayed(pending);
      return pending;
    } catch {
      return [];
    } finally {
      setLoading(false);
    }
  }, [triggerSoundForUnplayed]);

  useEffect(() => {
    if (authUser) {
      fetchDashboard();
    }
  }, [authUser, fetchDashboard]);

  // Real-time Server-Sent Events subscription for 09:00 / 15:00 server scheduler triggers
  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;
    let es: EventSource | null = null;

    (async () => {
      try {
        const res = await apiFetch('/api/auth/sse-ticket', { method: 'POST' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { ticket?: string };
        if (!data.ticket || cancelled) return;

        es = new EventSource(`/api/events?ticket=${encodeURIComponent(data.ticket)}`);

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

        es.addEventListener('vehicle_updated', () => {
          fetchDashboard();
        });

        es.addEventListener('vehicles_imported', () => {
          fetchDashboard();
        });
      } catch {
        // Ignore transient SSE ticket errors
      }
    })();

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [authUser, fetchDashboard]);

  const handleUnlockAndTestSound = async () => {
    await unlockAudio();
    const ok = await playAlertChime(true);
    if (ok) {
      setAudioNeedsUnlock(false);
      await triggerSoundForUnplayed(pendingNotifications);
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
    await apiFetch(`/api/notifications/${notificationId}/action`, {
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
      const res = await apiFetch(`/api/vehicles/${deletingVehicle.id}`, {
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
    await apiFetch('/api/scheduler/run', { method: 'POST' });
    await fetchDashboard();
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
    }),
    [stats.total, stats.pendingUpdate, vehicles, pendingNotifications.length]
  );

  const topActiveNotification = pendingNotifications[0] ?? null;

  const sectionLabels: Record<NavSection, string> = {
    dashboard: 'Tableau de bord',
    vehicles: 'Liste des véhicules',
    import: 'Importation Excel',
    upcoming: 'Visites à effectuer',
    pending: 'Véhicules en attente de mise à jour',
    history: 'Historique des notifications',
    settings: 'Paramètres',
  };

  if (!authUser) {
    return (
      <LoginPage
        onLoginSuccess={(token, username) => {
          setAuthToken(token);
          setLoading(true);
          setAuthUser(username);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        counts={sidebarCounts}
        companyName={settings.company_name}
        authUsername={authUser}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-600 truncate">
              <span className="text-slate-400 hidden sm:inline">FlotteContrôle / </span>
              <span className="text-slate-900">{sectionLabels[activeSection]}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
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
            {now && (
              <div className="hidden sm:block text-xs font-mono-tabular text-slate-500 whitespace-nowrap">
                {formatDateFR(now.dateStr)} · {now.timeStr} (Casablanca)
              </div>
            )}
          </div>
        </header>

        {/* Persistent alert banner if active notification exists */}
        {topActiveNotification && !dismissedBanner && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-3.5">
            <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <BellRing className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                {topActiveNotification.trigger_type === 'J_PLUS_1' ? (
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-semibold text-amber-950">
                      Mise à jour des informations du véhicule
                      {pendingNotifications.length > 1 && (
                        <span className="font-normal text-amber-800">
                          {' '}
                          · 1 sur {pendingNotifications.length} en attente
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-amber-950 leading-relaxed">
                      Bonjour, les informations relatives à la visite technique du véhicule{' '}
                      <span className="font-mono-tabular font-semibold">
                        {topActiveNotification.matricule}
                      </span>{' '}
                      (conducteur : {topActiveNotification.conducteur}) nécessitent une mise à jour.{' '}
                      Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                    </p>
                  </div>
                ) : (
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-amber-900">
                      {getTriggerLabel(topActiveNotification.trigger_type)} ·{' '}
                      <span className="font-mono-tabular">{topActiveNotification.matricule}</span> ·{' '}
                      {topActiveNotification.conducteur}
                      {pendingNotifications.length > 1 && (
                        <span className="font-normal text-amber-800">
                          {' '}
                          · 1 sur {pendingNotifications.length} en attente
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Envoyer sur WhatsApp
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setDismissedBanner(true)}
                  className="p-1.5 text-amber-700 hover:text-amber-950 rounded"
                  aria-label="Masquer la bannière"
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
            <div className="space-y-4 animate-pulse">
              <div className="h-8 w-64 bg-slate-200 rounded" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="h-28 bg-slate-200 rounded-xl" />
                <div className="h-28 bg-slate-200 rounded-xl" />
                <div className="h-28 bg-slate-200 rounded-xl" />
              </div>
              <div className="h-64 bg-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardView
                  stats={stats}
                  vehicles={vehicles}
                  pendingNotifications={pendingNotifications}
                  onNavigate={setActiveSection}
                  onAddVehicle={() => {
                    setEditingVehicle(null);
                    setVehicleModalOpen(true);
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
                  onAdd={() => {
                    setEditingVehicle(null);
                    setVehicleModalOpen(true);
                  }}
                  onEdit={(v) => {
                    setEditingVehicle(v);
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

              {activeSection === 'import' && (
                <ExcelImportView onImported={fetchDashboard} />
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
                  onSettingsUpdated={(updated) => setSettings(updated)}
                  onTestSound={handleUnlockAndTestSound}
                  onRunSchedulerNow={handleRunSchedulerNow}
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
        onClose={() => setVehicleModalOpen(false)}
        onSaved={fetchDashboard}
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
        onClose={() => setDetailVehicleId(null)}
        onEdit={(v) => {
          setDetailVehicleId(null);
          setEditingVehicle(v);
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
    </div>
  );
}
