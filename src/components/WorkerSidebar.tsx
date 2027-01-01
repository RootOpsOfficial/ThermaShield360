import React from 'react';
import { useWorkspace } from '../context/WorkspaceContext.js';
import { useCitizen } from '../context/CitizenContext.js';
import { useAuth } from '../context/AuthContext.js';
import { useNavigationHistory } from '../context/NavigationHistoryContext.js';
import {
  HardHat,
  Compass,
  Settings,
  LogOut,
  ShieldCheck,
  Clock,
  Droplets,
  Shield,
  Bell,
} from 'lucide-react';

export const WorkerSidebar: React.FC = () => {
  const { workspace, setWorkspace } = useWorkspace();
  const { setActivePage } = useCitizen();
  const { user, logout } = useAuth();
  const { recordNavigation } = useNavigationHistory();

  const isExposureActive = workspace === 'worker';

  const handleOpenExposure = () => {
    recordNavigation('#worker');
    setWorkspace('worker');
  };

  const handleJumpToSection = (section: 'shift-planner' | 'hydration' | 'ppe-shelters' | 'alerts') => {
    recordNavigation(`#worker/${section}`);
    setWorkspace('worker');
    setTimeout(() => {
      const el = document.getElementById(`worker-${section}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleSwitchToCitizen = () => {
    setActivePage('home');
    recordNavigation('#citizen/home');
    setWorkspace('citizen');
  };

  const handleOpenSettings = () => {
    setActivePage('settings');
    setWorkspace('citizen');
    recordNavigation('#citizen/settings');
  };

  const handleSignOut = async () => {
    await logout();
    recordNavigation('#login');
    setWorkspace('login');
  };

  return (
    <>
      {/* Desktop / Tablet Sidebar */}
      <aside className="hidden md:flex flex-col w-64 shrink-0 bg-white/70 backdrop-blur-xl border-r border-black/5 p-4 min-h-[calc(100vh-61px)]">
        <div className="flex items-center justify-between px-3 pb-3 mb-2 border-b border-slate-100">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600">
              Outdoor Worker
            </div>
            <p className="text-[12px] font-bold text-slate-800">Exposure Workspace</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <HardHat className="w-4 h-4" />
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto">
          <button
            onClick={handleOpenExposure}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs font-semibold transition-all duration-150 cursor-pointer ${
              isExposureActive
                ? 'bg-[#1D1D1F] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            <HardHat className={`w-4 h-4 ${isExposureActive ? 'text-amber-400' : 'text-slate-500'}`} />
            <span>Overview / Exposure</span>
          </button>

          <button
            onClick={() => handleJumpToSection('shift-planner')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Clock className="w-4 h-4 text-slate-500" />
            <span>Shift Planner</span>
          </button>

          <button
            onClick={() => handleJumpToSection('hydration')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Droplets className="w-4 h-4 text-slate-500" />
            <span>Hydration &amp; Rest</span>
          </button>

          <button
            onClick={() => handleJumpToSection('ppe-shelters')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Shield className="w-4 h-4 text-slate-500" />
            <span>PPE &amp; Shelters Map</span>
          </button>

          <button
            onClick={() => handleJumpToSection('alerts')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-slate-500" />
            <span>Site Alerts &amp; Outlook</span>
          </button>

          <button
            onClick={handleSwitchToCitizen}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Compass className="w-4 h-4 text-slate-500" />
            <span>Switch to Full Citizen View</span>
          </button>

          <button
            onClick={handleOpenSettings}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 transition-all duration-150 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-500" />
            <span>Settings</span>
          </button>
        </nav>

        {/* Reference Notice Mini Card */}
        <div className="mt-3 p-3.5 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-100 text-xs">
          <div className="flex items-center gap-1.5 text-amber-900 font-bold mb-1">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Reference Guidance</span>
          </div>
          <p className="text-[11px] text-amber-900/80 leading-relaxed">
            General NIOSH/ISO 7243 reference only — not a site-specific occupational measurement or certified schedule.
          </p>
        </div>

        {/* Worker Account Summary & Sign Out */}
        <div className="mt-2.5 p-3 rounded-2xl bg-white border border-black/5 space-y-2.5">
          {user && (
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{user.name}</p>
              <p className="text-[10px] text-slate-500 truncate">
                {user.organization || user.department || user.city || 'Outdoor Worker Account'}
              </p>
            </div>
          )}
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold border border-black/5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-slate-500" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-black/5 px-2 py-1.5 flex items-center justify-around shadow-lg">
        <button
          onClick={handleOpenExposure}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-medium transition-colors ${
            isExposureActive ? 'text-amber-600 font-bold' : 'text-slate-500'
          }`}
        >
          <HardHat className="w-4 h-4" />
          <span className="mt-0.5">Exposure</span>
        </button>
        <button
          onClick={handleSwitchToCitizen}
          className="flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-medium text-slate-500 hover:text-slate-800 transition-colors"
        >
          <Compass className="w-4 h-4" />
          <span className="mt-0.5">Citizen</span>
        </button>
        <button
          onClick={handleOpenSettings}
          className="flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-medium text-slate-500 hover:text-slate-800 transition-colors"
        >
          <Settings className="w-4 h-4" />
          <span className="mt-0.5">Settings</span>
        </button>
        <button
          onClick={handleSignOut}
          className="flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-medium text-slate-500 hover:text-red-600 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span className="mt-0.5">Sign Out</span>
        </button>
      </div>
    </>
  );
};
