import { useEffect, useState } from 'react';
import { CalendarCheck2, MessageCircle } from 'lucide-react';
import type { FleetNotification, HistoryLog, Vehicle } from '../types';
import { formatDateFR, formatDateTimeFR, getTriggerLabel } from '../utils/format';

interface HistoryViewProps {
  vehicles: Vehicle[];
  refreshKey: number;
  onOpenInspectionModal: (
    vehicle: Vehicle,
    notification?: FleetNotification,
    step?: 'question' | 'form_oui' | 'relance_non'
  ) => void;
  onNotificationWhatsAppClick: (notificationId: number) => void;
}

export function HistoryView({
  vehicles,
  refreshKey,
  onOpenInspectionModal,
  onNotificationWhatsAppClick,
}: HistoryViewProps) {
  const [tab, setTab] = useState<'notifications' | 'audit'>('notifications');
  const [notifications, setNotifications] = useState<FleetNotification[]>([]);
  const [history, setHistory] = useState<HistoryLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch('/api/notifications')
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setNotifications(data.notifications || []);
          setHistory(data.history || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const statusLabel = (status: FleetNotification['status'], action: string | null) => {
    if (status === 'RESOLVED') return action === 'OUI_MIS_A_JOUR' ? 'Dates mises à jour' : 'Traité';
    if (status === 'SUPERSEDED') return 'Cycle réinitialisé';
    if (status === 'WHATSAPP_SENT') return 'WhatsApp préparé / ouvert';
    return 'En attente d’action';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Historique des notifications
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Traçabilité complète des rappels, relances WhatsApp et mises à jour
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto border border-slate-200">
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'notifications'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rappels programmés ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'audit'
                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Journal des opérations ({history.length})
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Chargement de l’historique...</div>
        ) : tab === 'notifications' ? (
          notifications.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Aucune notification n’a encore été déclenchée.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Date & heure</th>
                    <th className="py-3 px-4">Matricule</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Motif</th>
                    <th className="py-3 px-4">Traitement</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {notifications.map((n) => {
                    const v = vehicles.find((item) => item.id === n.vehicle_id);
                    const isActive = n.status === 'PENDING' || n.status === 'WHATSAPP_SENT';
                    return (
                      <tr key={n.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                          {formatDateFR(n.trigger_date)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-mono-tabular text-xs font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                            {n.matricule}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {getTriggerLabel(n.trigger_type)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 max-w-md">
                          {n.motif}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <div
                            className={
                              n.status === 'PENDING'
                                ? 'text-red-700 font-semibold'
                                : n.status === 'WHATSAPP_SENT'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-emerald-700 font-semibold'
                            }
                          >
                            {statusLabel(n.status, n.resolved_action)}
                          </div>
                          {(n.user_choice || n.whatsapp_confirmed === 1 || n.resolved_at) && (
                            <div className="text-[11px] text-slate-500 mt-0.5 font-mono-tabular">
                              {n.user_choice ? `Choix : ${n.user_choice}` : ''}
                              {n.user_choice && n.whatsapp_confirmed === 1 ? ' · ' : ''}
                              {n.whatsapp_confirmed === 1 ? 'WhatsApp confirmé' : ''}
                              {n.dates_updated === 1 ? ' · Dates enregistrées' : ''}
                              {n.resolved_at ? ` · ${formatDateTimeFR(n.resolved_at)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {n.trigger_type === 'J_PLUS_1' ? (
                              isActive && v ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenInspectionModal(v, n, 'form_oui')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
                                  >
                                    <CalendarCheck2 className="w-3.5 h-3.5" />
                                    OUI
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenInspectionModal(v, n, 'relance_non')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md"
                                  >
                                    NON
                                  </button>
                                </>
                              ) : null
                            ) : (
                              <a
                                href={n.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => onNotificationWhatsAppClick(n.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                WhatsApp
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : history.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Aucune opération enregistrée dans le journal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Date & heure</th>
                  <th className="py-3 px-4">Matricule</th>
                  <th className="py-3 px-4">Événement</th>
                  <th className="py-3 px-4">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-sm">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTimeFR(h.created_at)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono-tabular text-xs font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                        {h.matricule}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap">
                      {h.event_type}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{h.description}</td>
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
