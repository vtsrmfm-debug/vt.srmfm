import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  ClockAlert,
  Download,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  Truck,
  Volume2,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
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

function AnimatedNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = value;
    prevRef.current = value;

    if (startVal === endVal) {
      setDisplay(endVal);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(endVal);
      return;
    }

    const duration = 420;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value]);

  return <span className="font-mono-tabular">{display}</span>;
}

function formatDaysLabel(daysRemaining: number): string {
  if (daysRemaining === 0) return "Aujourd'hui";
  if (daysRemaining > 0) return `Dans ${daysRemaining} j`;
  return `Retard ${Math.abs(daysRemaining)} j`;
}

function normalizeOwnerBucket(
  raw: string
): 'CHAABI LLD' | 'WAFA LLD' | 'SRM-FM (M-rouge)' | 'AUTRES' {
  const norm = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (norm.includes('CHAABI')) return 'CHAABI LLD';
  if (norm.includes('WAFA')) return 'WAFA LLD';
  if (norm.includes('ROUGE') || norm.includes('SRM')) return 'SRM-FM (M-rouge)';
  return 'AUTRES';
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
  const urgentVehicles = useMemo(
    () => vehicles.filter((v) => v.daysRemaining <= 7).slice(0, 8),
    [vehicles]
  );

  const fleetHealth = useMemo(() => {
    const total = Math.max(stats.total, 0);
    const compliant = Math.min(total, stats.upToDate + stats.recentlyUpdated);
    const soon = Math.min(
      Math.max(total - compliant, 0),
      stats.dueWithin7Days
    );
    const critical = Math.max(total - compliant - soon, 0);
    const compliancePct = total > 0 ? Math.round((compliant / total) * 100) : 100;

    return {
      total,
      compliant,
      soon,
      critical,
      compliancePct,
    };
  }, [stats]);

  const ownerBreakdown = useMemo(() => {
    const counts: Record<'CHAABI LLD' | 'WAFA LLD' | 'SRM-FM (M-rouge)' | 'AUTRES', number> = {
      'CHAABI LLD': 0,
      'WAFA LLD': 0,
      'SRM-FM (M-rouge)': 0,
      AUTRES: 0,
    };
    for (const v of vehicles) {
      counts[normalizeOwnerBucket(v.proprietaire)] += 1;
    }
    const total = Math.max(vehicles.length, 1);
    return [
      {
        key: 'CHAABI LLD',
        label: 'CHAABI LLD',
        count: counts['CHAABI LLD'],
        pct: Math.round((counts['CHAABI LLD'] / total) * 100),
        barClass: 'bg-blue-600',
        dotClass: 'bg-blue-600',
        textClass: 'text-blue-700',
        softBg: 'bg-blue-50',
      },
      {
        key: 'WAFA LLD',
        label: 'WAFA LLD',
        count: counts['WAFA LLD'],
        pct: Math.round((counts['WAFA LLD'] / total) * 100),
        barClass: 'bg-teal-600',
        dotClass: 'bg-teal-600',
        textClass: 'text-teal-700',
        softBg: 'bg-teal-50',
      },
      {
        key: 'SRM-FM (M-rouge)',
        label: 'SRM-FM (M-rouge)',
        count: counts['SRM-FM (M-rouge)'],
        pct: Math.round((counts['SRM-FM (M-rouge)'] / total) * 100),
        barClass: 'bg-rose-600',
        dotClass: 'bg-rose-600',
        textClass: 'text-rose-700',
        softBg: 'bg-rose-50',
      },
      ...(counts.AUTRES > 0
        ? [
            {
              key: 'AUTRES',
              label: 'Autres propriétaires',
              count: counts.AUTRES,
              pct: Math.round((counts.AUTRES / total) * 100),
              barClass: 'bg-slate-500',
              dotClass: 'bg-slate-500',
              textClass: 'text-slate-700',
              softBg: 'bg-slate-100',
            },
          ]
        : []),
    ];
  }, [vehicles]);

  const kpiCards = [
    {
      label: 'Total des véhicules',
      value: stats.total,
      subtitle: `${stats.recentlyUpdated} mis à jour récemment`,
      accentText: 'text-slate-900',
      topBar: 'from-blue-600 via-sky-500 to-cyan-500',
      progressBar: 'bg-blue-600',
      iconBg: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70',
      hoverBorder: 'hover:border-blue-300',
      icon: Truck,
      target: 'vehicles' as NavSection,
      share: stats.total > 0 ? 100 : 0,
    },
    {
      label: 'Visites dans les 7 jours',
      value: stats.dueWithin7Days,
      subtitle: 'Préparation des rappels conducteurs',
      accentText: 'text-amber-700',
      topBar: 'from-amber-400 via-amber-500 to-orange-500',
      progressBar: 'bg-amber-500',
      iconBg: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70',
      hoverBorder: 'hover:border-amber-300',
      icon: CalendarCheck2,
      target: 'upcoming' as NavSection,
      share: stats.total > 0 ? Math.round((stats.dueWithin7Days / stats.total) * 100) : 0,
    },
    {
      label: 'Visites dans les 3 jours',
      value: stats.dueWithin3Days,
      subtitle: 'Priorité haute avant échéance',
      accentText: 'text-orange-700',
      topBar: 'from-orange-500 via-amber-500 to-rose-500',
      progressBar: 'bg-orange-500',
      iconBg: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200/70',
      hoverBorder: 'hover:border-orange-300',
      icon: ClockAlert,
      target: 'upcoming' as NavSection,
      share: stats.total > 0 ? Math.round((stats.dueWithin3Days / stats.total) * 100) : 0,
    },
    {
      label: 'Visites arrivées à échéance',
      value: stats.dueArrived,
      subtitle: 'Contrôle technique immédiat requis',
      accentText: 'text-rose-700',
      topBar: 'from-rose-500 via-red-500 to-red-600',
      progressBar: 'bg-rose-600',
      iconBg: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70',
      hoverBorder: 'hover:border-rose-300',
      icon: AlertCircle,
      target: 'pending' as NavSection,
      share: stats.total > 0 ? Math.round((stats.dueArrived / stats.total) * 100) : 0,
    },
    {
      label: 'En attente de mise à jour',
      value: stats.pendingUpdate,
      subtitle: 'Confirmation de visite attendue',
      accentText: 'text-red-700',
      topBar: 'from-red-600 via-rose-500 to-orange-500',
      progressBar: 'bg-red-600',
      iconBg: 'bg-red-50 text-red-700 ring-1 ring-red-200/70',
      hoverBorder: 'hover:border-red-300',
      icon: BellRing,
      target: 'pending' as NavSection,
      share: stats.total > 0 ? Math.round((stats.pendingUpdate / stats.total) * 100) : 0,
    },
    {
      label: 'Informations à jour',
      value: stats.upToDate,
      subtitle: 'Parc conforme au calendrier',
      accentText: 'text-emerald-700',
      topBar: 'from-emerald-500 via-teal-500 to-cyan-500',
      progressBar: 'bg-emerald-600',
      iconBg: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
      hoverBorder: 'hover:border-emerald-300',
      icon: CheckCircle2,
      target: 'vehicles' as NavSection,
      share: stats.total > 0 ? Math.round((stats.upToDate / stats.total) * 100) : 0,
    },
  ];

  // Donut SVG geometry (r = 36, circumference = 2 * pi * 36 = 226.19)
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const totalForRing = Math.max(fleetHealth.total, 1);
  const compliantLen =
    fleetHealth.total > 0 ? (fleetHealth.compliant / totalForRing) * circumference : circumference;
  const soonLen =
    fleetHealth.total > 0 ? (fleetHealth.soon / totalForRing) * circumference : 0;
  const criticalLen =
    fleetHealth.total > 0 ? (fleetHealth.critical / totalForRing) * circumference : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-6">
        {/* Executive Fleet Command Hero Banner */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B1220] via-[#111C33] to-[#152847] text-white border border-slate-800/80"
        >
          {/* Subtle architectural grid lines & ambient radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-25"
            style={{
              backgroundImage:
                'radial-gradient(circle at 88% 18%, rgba(56, 189, 248, 0.28), transparent 42%), radial-gradient(circle at 12% 90%, rgba(16, 185, 129, 0.18), transparent 40%)',
            }}
          />

          <div className="relative p-6 sm:p-7 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-6 min-w-0">
              {/* Animated SVG Fleet Compliance Donut */}
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 92 92" aria-hidden="true">
                  <circle
                    cx="46"
                    cy="46"
                    r={radius}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.16)"
                    strokeWidth="9"
                  />
                  {/* Compliant Arc (Emerald) */}
                  {compliantLen > 0 && (
                    <motion.circle
                      cx="46"
                      cy="46"
                      r={radius}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="9"
                      strokeLinecap="butt"
                      strokeDasharray={`${compliantLen} ${circumference}`}
                      initial={{ strokeDashoffset: circumference }}
                      animate={{ strokeDashoffset: 0 }}
                      transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                  {/* Soon Arc (Amber) */}
                  {soonLen > 0 && (
                    <motion.circle
                      cx="46"
                      cy="46"
                      r={radius}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="9"
                      strokeLinecap="butt"
                      strokeDasharray={`${soonLen} ${circumference}`}
                      initial={{ strokeDashoffset: circumference }}
                      animate={{ strokeDashoffset: -compliantLen }}
                      transition={{ duration: 0.65, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                  {/* Critical Arc (Rose) */}
                  {criticalLen > 0 && (
                    <motion.circle
                      cx="46"
                      cy="46"
                      r={radius}
                      fill="none"
                      stroke="#F43F5E"
                      strokeWidth="9"
                      strokeLinecap="butt"
                      strokeDasharray={`${criticalLen} ${circumference}`}
                      initial={{ strokeDashoffset: circumference }}
                      animate={{ strokeDashoffset: -(compliantLen + soonLen) }}
                      transition={{ duration: 0.65, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono-tabular text-lg font-bold tracking-tight text-white">
                    {fleetHealth.compliancePct}%
                  </span>
                  <span className="text-[10px] font-medium text-slate-300">conforme</span>
                </div>
              </div>

              {/* Headline & unboxed legend */}
              <div className="min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-sky-300 font-medium">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Pilotage du parc automobile</span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-slate-300">
                    {stats.total} véhicules suivis
                  </span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-slate-300">
                    {repairStats.activeCount} réparations en cours
                  </span>
                </div>

                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-white text-balance">
                  Tableau de bord des visites techniques
                </h1>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" />
                    <span>À jour</span>
                    <span className="font-mono-tabular text-white font-semibold">
                      ({stats.upToDate})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
                    <span>Sous 7 jours</span>
                    <span className="font-mono-tabular text-white font-semibold">
                      ({stats.dueWithin7Days})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                    <span>Échéance / En attente</span>
                    <span className="font-mono-tabular text-white font-semibold">
                      ({stats.dueArrived + stats.pendingUpdate})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-sky-400" />
                    <span>Récemment mis à jour</span>
                    <span className="font-mono-tabular text-white font-semibold">
                      ({stats.recentlyUpdated})
                    </span>
                  </span>
                </div>
              </div>
            </div>

            {/* Action strip */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onTestSound}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/10 border border-white/15 rounded-lg hover:bg-white/18 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-4 h-4 text-sky-300" />
                Tester l’alerte sonore
              </button>
              <button
                type="button"
                onClick={onImportExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/10 border border-white/15 rounded-lg hover:bg-white/18 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4 text-emerald-300" />
                Importer Excel
              </button>
              <button
                type="button"
                onClick={onAddVehicle}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Ajouter un véhicule
              </button>
            </div>
          </div>
        </motion.section>

        {/* 6 Animated Colored KPI Cards */}
        <section
          aria-label="Indicateurs du parc"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4"
        >
          {kpiCards.map((card, index) => {
            const Icon = card.icon;
            return (
              <motion.button
                key={card.label}
                type="button"
                onClick={() => onNavigate(card.target)}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.26,
                  delay: index * 0.04,
                  ease: [0.16, 1, 0.3, 1],
                }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                className={`group relative overflow-hidden text-left bg-white border border-slate-200/90 ${card.hoverBorder} rounded-xl p-5 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600`}
              >
                {/* Top gradient color bar */}
                <div
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${card.topBar}`}
                />

                <div className="flex items-start justify-between gap-3 pt-0.5">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-slate-600 block">
                      {card.label}
                    </span>
                    <span className="text-[11px] text-slate-400 block mt-0.5 truncate">
                      {card.subtitle}
                    </span>
                  </div>
                  <span
                    className={`p-2.5 rounded-xl shrink-0 transition-transform duration-150 group-hover:scale-105 ${card.iconBg}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 mt-3.5">
                  <div className={`text-3xl font-bold tracking-tight ${card.accentText}`}>
                    <AnimatedNumber value={card.value} />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 group-hover:text-slate-700 transition-colors">
                    <span className="font-mono-tabular">{card.share}%</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </div>
                </div>

                {/* Animated proportional share track */}
                <div className="mt-3 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <motion.div
                    className={`h-full rounded-full origin-left ${card.progressBar}`}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: Math.max(card.share, card.value > 0 ? 4 : 0) / 100 }}
                    transition={{
                      duration: 0.55,
                      delay: 0.1 + index * 0.04,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                  />
                </div>
              </motion.button>
            );
          })}
        </section>

        {/* Fleet Ownership Mix + 3-Circuit Repair Overview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* Owner Distribution Card (4 cols) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="xl:col-span-4 bg-white border border-slate-200/90 rounded-xl overflow-hidden flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-lg bg-sky-50 text-sky-700 ring-1 ring-sky-200/70 shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-900 truncate">
                      Répartition par propriétaire
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      Circuits Chaabi LLD, Wafa LLD et M-Rouge
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('vehicles')}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0"
                >
                  Liste
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Multi-segment animated stacked bar */}
                <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5">
                  {ownerBreakdown.map((seg, i) =>
                    seg.count > 0 ? (
                      <motion.div
                        key={seg.key}
                        className={`h-full ${seg.barClass} origin-left`}
                        style={{ width: `${seg.pct}%` }}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.5,
                          delay: 0.2 + i * 0.06,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        title={`${seg.label}: ${seg.count} (${seg.pct}%)`}
                      />
                    ) : null
                  )}
                </div>

                {/* Owner rows */}
                <div className="divide-y divide-slate-100">
                  {ownerBreakdown.map((owner) => (
                    <button
                      key={owner.key}
                      type="button"
                      onClick={() => onNavigate('vehicles')}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${owner.dotClass}`} />
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {owner.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className={`text-xs font-bold font-mono-tabular ${owner.textClass}`}>
                          {owner.count}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-slate-400 w-9 text-right">
                          {owner.pct}%
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
              <span>Parc actif total</span>
              <span className="font-mono-tabular font-bold text-slate-900">
                {vehicles.length} véhicules
              </span>
            </div>
          </motion.section>

          {/* Repair & Maintenance Overview Band (8 cols) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="xl:col-span-8 bg-white border border-slate-200/90 rounded-xl overflow-hidden flex flex-col justify-between"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200/80">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-50 text-blue-700 ring-1 ring-blue-200/70">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Demandes de réparation et d’entretien
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chaabi LLD ({repairStats.chaabiActive ?? 0}) · Wafa LLD ({repairStats.wafaActive ?? 0}) · M-Rouge ({repairStats.mrougeActive ?? 0})
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={onCreateRepair}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg active:scale-[0.98] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nouvelle demande
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('repairs_active')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg active:scale-[0.98] whitespace-nowrap shrink-0"
                >
                  Gérer les demandes
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 flex-1">
              {[
                {
                  label: 'Demandes en attente (BC)',
                  value: repairStats.pendingBc,
                  color: 'text-amber-700',
                  iconBg: 'bg-amber-50 text-amber-700',
                  barClass: 'bg-amber-500',
                  icon: ClockAlert,
                  target: 'repairs_active' as NavSection,
                },
                {
                  label: 'Bons de commande reçus',
                  value: repairStats.bcReceived,
                  color: 'text-blue-700',
                  iconBg: 'bg-blue-50 text-blue-700',
                  barClass: 'bg-blue-600',
                  icon: CalendarCheck2,
                  target: 'repairs_active' as NavSection,
                },
                {
                  label: 'À transmettre aux conducteurs',
                  value: repairStats.toSendWhatsapp,
                  color: 'text-orange-700',
                  iconBg: 'bg-orange-50 text-orange-700',
                  barClass: 'bg-orange-500',
                  icon: Send,
                  target: 'repairs_active' as NavSection,
                },
                {
                  label: 'Demandes clôturées',
                  value: repairStats.closed,
                  color: 'text-emerald-700',
                  iconBg: 'bg-emerald-50 text-emerald-700',
                  barClass: 'bg-emerald-600',
                  icon: CheckCircle2,
                  target: 'repairs_history' as NavSection,
                },
              ].map((item, idx) => {
                const ItemIcon = item.icon;
                const repairTotal = Math.max(repairStats.total, 1);
                const pct = Math.round((item.value / repairTotal) * 100);
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onNavigate(item.target)}
                    className="group text-left px-5 py-5 hover:bg-slate-50/80 transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600 leading-snug">
                        {item.label}
                      </span>
                      <span
                        className={`p-1.5 rounded-lg shrink-0 transition-transform duration-150 group-hover:scale-105 ${item.iconBg}`}
                      >
                        <ItemIcon className="w-3.5 h-3.5" />
                      </span>
                    </div>

                    <div>
                      <div className={`text-2xl sm:text-3xl font-bold ${item.color}`}>
                        <AnimatedNumber value={item.value} />
                      </div>
                      <div className="mt-2.5 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <motion.div
                          className={`h-full rounded-full origin-left ${item.barClass}`}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: Math.max(pct, item.value > 0 ? 8 : 0) / 100 }}
                          transition={{
                            duration: 0.5,
                            delay: 0.25 + idx * 0.05,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-6 py-3 bg-slate-50/70 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>Total des demandes enregistrées : <strong className="font-mono-tabular text-slate-900">{repairStats.total}</strong></span>
              <span>Orientées prestataire : <strong className="font-mono-tabular text-slate-900">{repairStats.oriented}</strong></span>
            </div>
          </motion.section>
        </div>

        {/* Active notification requiring action (one at a time in strict chronological order) */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-lg ring-1 ${
                  pendingNotifications.length > 0
                    ? 'bg-amber-50 text-amber-700 ring-amber-200/80'
                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
                }`}
              >
                <BellRing className="w-4 h-4" />
              </div>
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
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0"
            >
              Tout l’historique
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {pendingNotifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 bg-emerald-50/25">
              Aucun rappel en attente pour le moment. Les prochaines alertes s’afficheront ici automatiquement selon le calendrier.
            </div>
          ) : (
            <AnimatePresence mode="wait">
              {(() => {
                const n = pendingNotifications[0];
                const matchedVehicle = vehicles.find((v) => v.id === n.vehicle_id);
                const fallbackVehicle: Vehicle | undefined = matchedVehicle;
                const isPostDue = n.trigger_type === 'J_PLUS_1';
                return (
                  <motion.div
                    key={n.id}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className={`p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                      isPostDue
                        ? 'bg-gradient-to-r from-rose-50/75 via-white to-amber-50/40'
                        : 'bg-gradient-to-r from-amber-50/75 via-white to-sky-50/40'
                    }`}
                  >
                    {isPostDue ? (
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-rose-700">
                            Mise à jour des informations du véhicule
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="font-mono-tabular text-slate-600">
                            Échéance : {formatDateFR(n.target_due_date)}
                          </span>
                          {pendingNotifications.length > 1 && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="font-mono-tabular text-slate-600">
                                1 / {pendingNotifications.length}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-sm text-slate-800 leading-relaxed">
                          Bonjour, les informations relatives à la visite technique du véhicule{' '}
                          <span className="font-mono-tabular font-semibold bg-rose-100/80 text-rose-950 px-1.5 py-0.5 rounded">
                            {n.matricule}
                          </span>{' '}
                          (conducteur : {n.conducteur}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="font-semibold text-slate-900 font-mono-tabular bg-amber-100/80 px-2 py-0.5 rounded">
                            {n.matricule}
                          </span>
                          <span className="font-medium text-slate-800">{n.conducteur}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 font-semibold">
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
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg active:scale-[0.98] whitespace-nowrap"
                          >
                            <CalendarCheck2 className="w-3.5 h-3.5" />
                            OUI
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInspectionModal(fallbackVehicle, n, 'relance_non')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg active:scale-[0.98] whitespace-nowrap"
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
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg active:scale-[0.98] whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Envoyer sur WhatsApp
                        </a>
                      )}
                    </div>
                  </motion.div>
                );
              })()}
            </AnimatePresence>
          )}
        </motion.section>

        {/* Next deadlines table */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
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
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0"
            >
              Voir tous les véhicules
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {vehicles.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Aucun véhicule enregistré dans le parc automobile.
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onImportExcel}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  Importer un fichier Excel
                </button>
                <button
                  type="button"
                  onClick={onAddVehicle}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                >
                  Ajouter manuellement
                </button>
              </div>
            </div>
          ) : urgentVehicles.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Tous les véhicules du parc sont à jour pour les 7 prochains jours.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Matricule</th>
                    <th className="py-3 px-4">Véhicule</th>
                    <th className="py-3 px-4">Conducteur</th>
                    <th className="py-3 px-4">Prochaine visite</th>
                    <th className="py-3 px-4">Délai</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-sm">
                  {urgentVehicles.map((v, rowIdx) => (
                    <motion.tr
                      key={v.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.2,
                        delay: 0.32 + rowIdx * 0.025,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="hover:bg-sky-50/40 transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectVehicle(v.id)}
                          className="font-mono-tabular text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2 py-1 rounded-md transition-colors"
                        >
                          {v.matricule}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-slate-700 text-xs sm:text-sm">
                        {v.marque_modele}
                      </td>
                      <td className="py-3 px-4 text-slate-800 font-medium text-xs sm:text-sm">
                        {v.conducteur}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs sm:text-sm text-slate-900 whitespace-nowrap">
                        {formatDateFR(v.prochaine_visite)}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold whitespace-nowrap">
                        <span className={getStatusTextClass(v.color)}>
                          {formatDaysLabel(v.daysRemaining)}
                        </span>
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
                              className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg active:scale-[0.98]"
                            >
                              Mettre à jour
                            </button>
                          ) : (
                            <a
                              href={v.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg active:scale-[0.98]"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </motion.section>
      </div>
    </MotionConfig>
  );
}
