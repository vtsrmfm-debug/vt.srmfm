import {
  ArrowRight,
  CalendarCheck2,
  Download,
  MessageCircle,
  Plus,
  Volume2,
  Wrench,
} from 'lucide-react';
import type {
  DashboardStats,
  FleetNotification,
  NavSection,
  RepairStats,
  Vehicle,
} from '../types';
import {
  formatDateFR,
  getStatusDotBgClass,
  getStatusTextClass,
  getTriggerLabel,
} from '../utils/format';

interface DashboardViewProps {
  stats: DashboardStats;
  repairStats: RepairStats;
  vehicles: Vehicle[];
  pendingNotifications: FleetNotification[];
  onNavigate: (section: NavSection) => void;
  onAddVehicle: () => void;
  onImportExcel: () => void;
  onCreateRepair: () => void;
  onSelectVehicle: (id: number) => void;
  onOpenInspectionModal: (
    vehicle: Vehicle,
    notification?: FleetNotification,
    step?: 'question' | 'form_oui' | 'relance_non'
  ) => void;
  onNotificationWhatsAppClick: (notificationId: number) => void;
  onTestSound: () => void;
}

export function DashboardView({
  stats,
  repairStats,
  vehicles,
  pendingNotifications,
  onNavigate,
  onAddVehicle,
  onImportExcel,
  onCreateRepair,
  onSelectVehicle,
  onOpenInspectionModal,
  onNotificationWhatsAppClick,
  onTestSound,
}: DashboardViewProps) {
  const urgentVehicles = vehicles
    .filter((v) => v.daysRemaining <= 7)
    .slice(0, 8);

  const kpiCards = [
    {
      label: 'Total des véhicules',
      value: stats.total,
      accentText: 'text-slate-900',
      target: 'vehicles' as NavSection,
    },
    {
      label: 'Visites dans les 7 jours',
      value: stats.dueWithin7Days,
      accentText: 'text-amber-700',
      target: 'upcoming' as NavSection,
    },
    {
      label: 'Visites dans les 3 jours',
      value: stats.dueWithin3Days,
      accentText: 'text-amber-700',
      target: 'upcoming' as NavSection,
    },
    {
      label: 'Visites arrivées à échéance',
      value: stats.dueArrived,
      accentText: 'text-red-700',
      target: 'pending' as NavSection,
    },
    {
      label: 'En attente de mise à jour',
      value: stats.pendingUpdate,
      accentText: 'text-red-700',
      target: 'pending' as NavSection,
    },
    {
      label: 'Informations à jour',
      value: stats.upToDate,
      accentText: 'text-emerald-700',
      target: 'vehicles' as NavSection,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header action strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Tableau de bord des visites techniques
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-emerald-600" />
              Vert : À jour
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-amber-600" />
              Orange : Dans 7 jours
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-red-600" />
              Rouge : Échéance / En attente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-blue-600" />
              Bleu : Informations mises à jour
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onTestSound}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4 text-slate-500" />
            Tester l’alerte sonore
          </button>
          <button
            type="button"
            onClick={onImportExcel}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-slate-600" />
            Importer Excel
          </button>
          <button
            type="button"
            onClick={onAddVehicle}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Ajouter un véhicule
          </button>
        </div>
      </div>

      {/* 6 KPI Grid */}
      <section aria-label="Indicateurs du parc" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="text-xs font-medium text-slate-500">{card.label}</div>
            <div className={`font-mono-tabular text-3xl font-bold mt-2 ${card.accentText}`}>
              {card.value}
            </div>
          </button>
        ))}
      </section>

      {/* Compact Repair & Maintenance Indicators */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Demandes de réparation et d’entretien
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCreateRepair}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouvelle demande
            </button>
            <button
              type="button"
              onClick={() => onNavigate('repairs_active')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
            >
              Gérer les demandes
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              label: 'Demandes en attente (BC)',
              value: repairStats.pendingBc,
              color: 'text-amber-700',
              target: 'repairs_active' as NavSection,
            },
            {
              label: 'Bons de commande reçus',
              value: repairStats.bcReceived,
              color: 'text-blue-700',
              target: 'repairs_active' as NavSection,
            },
            {
              label: 'À transmettre aux conducteurs',
              value: repairStats.toSendWhatsapp,
              color: 'text-orange-700',
              target: 'repairs_active' as NavSection,
            },
            {
              label: 'Demandes clôturées',
              value: repairStats.closed,
              color: 'text-emerald-700',
              target: 'repairs_history' as NavSection,
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigate(item.target)}
              className="text-left bg-slate-50 border border-slate-200 rounded-lg p-3.5 hover:border-slate-300 transition-colors"
            >
              <div className="text-xs text-slate-600">{item.label}</div>
              <div className={`font-mono-tabular text-2xl font-bold mt-1 ${item.color}`}>
                {item.value}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Active notification requiring action (one at a time in strict chronological order) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Rappels actifs et actions requises ({pendingNotifications.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {pendingNotifications.length > 1
                ? `Traitement séquentiel · notification 1 sur ${pendingNotifications.length} (échéance la plus proche en priorité)`
                : 'Notifications de suivi des visites techniques'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
          >
            Tout l’historique
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {pendingNotifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Aucun rappel en attente pour le moment. Les prochaines alertes s’afficheront ici automatiquement selon le calendrier.
          </div>
        ) : (
          (() => {
            const n = pendingNotifications[0];
            const matchedVehicle = vehicles.find((v) => v.id === n.vehicle_id);
            const fallbackVehicle: Vehicle | undefined = matchedVehicle;
            const isPostDue = n.trigger_type === 'J_PLUS_1';
            return (
              <div
                key={n.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                {isPostDue ? (
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-red-700">
                        Mise à jour des informations du véhicule
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono-tabular text-slate-500">
                        Échéance : {formatDateFR(n.target_due_date)}
                      </span>
                      {pendingNotifications.length > 1 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono-tabular text-slate-500">
                            1 / {pendingNotifications.length}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      Bonjour, les informations relatives à la visite technique du véhicule{' '}
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {n.matricule}
                      </span>{' '}
                      (conducteur : {n.conducteur}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 font-mono-tabular">
                        {n.matricule}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{n.conducteur}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 font-medium">
                        {getTriggerLabel(n.trigger_type)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        Échéance : {formatDateFR(n.target_due_date)}
                      </span>
                      {pendingNotifications.length > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            1 / {pendingNotifications.length}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-slate-800">{n.motif}</p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isPostDue && fallbackVehicle ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenInspectionModal(fallbackVehicle, n, 'form_oui')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                      >
                        <CalendarCheck2 className="w-3.5 h-3.5" />
                        OUI
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInspectionModal(fallbackVehicle, n, 'relance_non')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                      >
                        NON
                      </button>
                    </>
                  ) : (
                    <a
                      href={n.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onNotificationWhatsAppClick(n.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Envoyer sur WhatsApp
                    </a>
                  )}
                </div>
              </div>
            );
          })()
        )}
      </section>

      {/* Next deadlines table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Prochaines échéances et retards
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Véhicules dont la visite technique intervient sous 7 jours ou est dépassée
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('vehicles')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
          >
            Voir tous les véhicules
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {vehicles.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Aucun véhicule enregistré dans le parc automobile.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onImportExcel}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" />
                Importer un fichier Excel
              </button>
              <button
                type="button"
                onClick={onAddVehicle}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Ajouter manuellement
              </button>
            </div>
          </div>
        ) : urgentVehicles.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Tous les véhicules du parc sont à jour pour les 7 prochains jours.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Matricule</th>
                  <th className="py-3 px-4">Véhicule</th>
                  <th className="py-3 px-4">Conducteur</th>
                  <th className="py-3 px-4">Prochaine visite</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {urgentVehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectVehicle(v.id)}
                        className="hover:text-blue-700 hover:underline"
                      >
                        {v.matricule}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{v.marque_modele}</td>
                    <td className="py-3 px-4 text-slate-700">{v.conducteur}</td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-900 whitespace-nowrap">
                      {formatDateFR(v.prochaine_visite)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <span className={`w-2 h-2 rounded-xs ${getStatusDotBgClass(v.color)}`} />
                        <span className={getStatusTextClass(v.color)}>{v.statusLabel}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {v.daysRemaining < 0 ? (
                          <button
                            type="button"
                            onClick={() => onOpenInspectionModal(v)}
                            className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md"
                          >
                            Mettre à jour
                          </button>
                        ) : (
                          <a
                            href={v.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            WhatsApp
                          </a>
                        )}
                      </div>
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
