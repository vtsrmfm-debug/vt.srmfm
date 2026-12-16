import {
  Archive,
  Bell,
  CalendarClock,
  ClipboardList,
  ClockAlert,
  LayoutDashboard,
  Settings,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSection } from '../types';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  counts: {
    vehicles: number;
    upcoming: number;
    pendingUpdate: number;
    unreadNotifications: number;
    activeRepairs: number;
    closedRepairs: number;
    unreadRepairNotifications: number;
  };
  companyName: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
  count?: number;
  urgent?: boolean;
  nested?: boolean;
}

interface NavGroupConfig {
  title: string;
  items: NavItemConfig[];
}

export function Sidebar({
  activeSection,
  onSelect,
  counts,
  companyName,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navGroups: NavGroupConfig[] = [
    {
      title: 'Pilotage',
      items: [
        { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
        {
          id: 'vehicles',
          label: 'Liste des véhicules',
          icon: Truck,
          count: counts.vehicles,
        },
      ],
    },
    {
      title: 'Maintenance & Réparations',
      items: [
        {
          id: 'repairs',
          label: 'Demande de réparation / entretien',
          icon: Wrench,
        },
        {
          id: 'repairs_active',
          label: 'Liste des demandes de réparation / entretien en cours',
          icon: ClipboardList,
          count:
            counts.unreadRepairNotifications > 0
              ? counts.unreadRepairNotifications
              : counts.activeRepairs,
          urgent: counts.unreadRepairNotifications > 0,
          nested: true,
        },
        {
          id: 'repairs_history',
          label: 'Historique des demandes clôturées',
          icon: Archive,
          count: counts.closedRepairs,
          nested: true,
        },
      ],
    },
    {
      title: 'Visites techniques',
      items: [
        {
          id: 'upcoming',
          label: 'Visites à effectuer',
          icon: CalendarClock,
          count: counts.upcoming,
        },
        {
          id: 'pending',
          label: 'Véhicules en attente de mise à jour',
          icon: ClockAlert,
          count: counts.pendingUpdate,
          urgent: counts.pendingUpdate > 0,
        },
        {
          id: 'history',
          label: 'Historique des notifications',
          icon: Bell,
          count: counts.unreadNotifications,
          urgent: counts.unreadNotifications > 0,
        },
      ],
    },
    {
      title: 'Système',
      items: [{ id: 'settings', label: 'Paramètres', icon: Settings }],
    },
  ];

  const renderContent = () => (
    <div className="flex h-full flex-col bg-[#0B1220] text-slate-200 border-r border-slate-800/80 select-none">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-800/90 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0 shadow-xs">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="w-4 h-4 text-white"
              aria-hidden="true"
            >
              <path
                d="M4 15.5V8.5C4 7.39543 4.89543 6.5 6 6.5H14.5L19.5 11.5V15.5M4 15.5H6M4 15.5C4 16.6046 4.89543 17.5 6 17.5C7.10457 17.5 8 16.6046 8 15.5M6 15.5H15.5M19.5 15.5H18M19.5 15.5C19.5 16.6046 18.6046 17.5 17.5 17.5C16.3954 17.5 15.5 16.6046 15.5 15.5M14.5 6.5V11.5H19.5"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <span className="font-display text-[15px] font-bold tracking-tight text-white block truncate">
              FlotteContrôle
            </span>
            <span className="text-[11px] text-slate-400 block truncate">
              {companyName || 'Parc Automobile'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-2 -mr-2 text-slate-400 hover:text-white rounded-md focus-visible:outline-2 focus-visible:outline-blue-500"
          aria-label="Fermer le menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 px-3 py-4 space-y-5 overflow-y-auto"
        aria-label="Navigation principale"
      >
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 ${
                      item.nested ? 'pl-6 text-[12.5px] min-h-[36px]' : 'text-[13.5px] min-h-[40px]'
                    } ${
                      active
                        ? 'bg-blue-600 text-white font-semibold shadow-xs'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-normal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-slate-400'
                        }`}
                      />
                      <span className="leading-snug">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          active
                            ? 'bg-blue-700/80 text-white'
                            : item.urgent
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer Schedule Block */}
      <div className="px-5 py-3.5 border-t border-slate-800/90 text-[11px] text-slate-400 space-y-1 shrink-0 bg-[#080D18]">
        <div className="font-semibold text-slate-200 flex items-center justify-between">
          <span>Planification active</span>
          <span className="font-mono-tabular text-emerald-400">09:00 · 10:30 · 15:00</span>
        </div>
        <div className="text-slate-500">Fuseau horaire · Africa/Casablanca</div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 h-screen sticky top-0">
        {renderContent()}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">
            {renderContent()}
          </aside>
        </div>
      )}
    </>
  );
}
