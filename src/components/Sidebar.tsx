import {
  Bell,
  CalendarClock,
  ClockAlert,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Settings,
  Truck,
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
  };
  companyName: string;
  authUsername: string;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeSection,
  onSelect,
  counts,
  companyName,
  authUsername,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    urgent?: boolean;
  }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
    {
      id: 'vehicles',
      label: 'Liste des véhicules',
      icon: Truck,
      count: counts.vehicles,
    },
    { id: 'import', label: 'Importation Excel', icon: FileSpreadsheet },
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
    { id: 'settings', label: 'Paramètres', icon: Settings },
  ];

  const renderContent = () => (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-200 shrink-0">
        <div className="min-w-0">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 block truncate">
            FlotteContrôle
          </span>
          <span className="text-xs text-slate-500 block truncate">
            {companyName || 'Parc Automobile'}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-600"
          aria-label="Fermer le menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navigation principale">
        {navItems.map((item) => {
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
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 min-h-[42px] ${
                active
                  ? 'bg-slate-900 text-white font-medium'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 font-normal'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-white' : 'text-slate-500'
                  }`}
                />
                <span className="leading-snug">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`font-mono-tabular text-xs font-medium shrink-0 ${
                    active
                      ? 'text-slate-200'
                      : item.urgent
                        ? 'text-red-600'
                        : 'text-slate-500'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-slate-200 text-xs text-slate-500 space-y-3 shrink-0">
        <div className="px-1 space-y-0.5">
          <div className="font-medium text-slate-700">Planification active</div>
          <div>Rappels 09h00 et 15h00 · Africa/Casablanca</div>
        </div>
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 px-1">
          <span className="font-mono-tabular font-medium text-slate-700 truncate">
            {authUsername}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 h-screen sticky top-0">
        {renderContent()}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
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
