import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { NavigationHistoryProvider, useNavigationHistory } from './context/NavigationHistoryContext.js';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext.js';
import { CitizenProvider, useCitizen } from './context/CitizenContext.js';
import { MunicipalProvider, useMunicipal } from './context/MunicipalContext.js';
import { HealthcareProvider, useHealthcare } from './context/HealthcareContext.js';
import { DisasterProvider, useDisaster } from './context/DisasterContext.js';
import { AiAdvisorProvider } from './context/AiAdvisorContext.js';
import { HeatAdvisorWidget } from './components/ai/HeatAdvisorWidget.js';
import { TopHeader } from './components/TopHeader.js';
import { CitizenSidebar } from './components/CitizenSidebar.js';
import { WorkerSidebar } from './components/WorkerSidebar.js';
import { MunicipalSidebar } from './components/MunicipalSidebar.js';
import { HealthcareSidebar } from './components/HealthcareSidebar.js';
import { DisasterSidebar } from './components/DisasterSidebar.js';
import { AlertDrawer } from './components/AlertDrawer.js';
import { IntelligenceBootScreen } from './components/IntelligenceBootScreen.js';
import { CitizenPage } from './types.js';
import { MunicipalNavPage } from './types/municipal.js';
import { HealthcareNavPage } from './types/healthcare.js';
import { DisasterNavPage } from './types/disaster.js';

// Login & User Selection Pages
import { LoginPage } from './pages/LoginPage.js';
import { OnboardingPage } from './pages/OnboardingPage.js';
import { UserSelectionPage } from './pages/UserSelectionPage.js';
import { ErrorBoundary } from './components/common/ErrorBoundary.js';

// Lazy-loaded Workspace Pages (reduces initial bundle size across 4 dashboards)
const CitizenHomePage = lazy(() => import('./pages/CitizenHomePage.js').then((m) => ({ default: m.CitizenHomePage })));
const WorkerDashboardPage = lazy(() => import('./pages/worker/WorkerDashboardPage.js').then((m) => ({ default: m.WorkerDashboardPage })));
const MyHeatRiskPage = lazy(() => import('./pages/MyHeatRiskPage.js').then((m) => ({ default: m.MyHeatRiskPage })));
const HeatwaveForecastPage = lazy(() => import('./pages/HeatwaveForecastPage.js').then((m) => ({ default: m.HeatwaveForecastPage })));
const ThermalStressPage = lazy(() => import('./pages/ThermalStressPage.js').then((m) => ({ default: m.ThermalStressPage })));
const HeatRiskMapPage = lazy(() => import('./pages/HeatRiskMapPage.js').then((m) => ({ default: m.HeatRiskMapPage })));
const EarlyWarningHeatwavePage = lazy(() => import('./pages/EarlyWarningHeatwavePage.js').then((m) => ({ default: m.EarlyWarningHeatwavePage })));
const NearbyHealthcarePage = lazy(() => import('./pages/NearbyHealthcarePage.js').then((m) => ({ default: m.NearbyHealthcarePage })));
const SafeRoutePage = lazy(() => import('./pages/SafeRoutePage.js').then((m) => ({ default: m.SafeRoutePage })));
const ProtectionPage = lazy(() => import('./pages/ProtectionPage.js').then((m) => ({ default: m.ProtectionPage })));
const AdaptiveResponsePage = lazy(() => import('./pages/AdaptiveResponsePage.js').then((m) => ({ default: m.AdaptiveResponsePage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage.js').then((m) => ({ default: m.AlertsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })));

// Municipal Pages
const MunicipalCommandCenterPage = lazy(() => import('./pages/municipal/MunicipalCommandCenterPage.js').then((m) => ({ default: m.MunicipalCommandCenterPage })));
const WardRiskMapPage = lazy(() => import('./pages/municipal/WardRiskMapPage.js').then((m) => ({ default: m.WardRiskMapPage })));
const RecommendedActionsPage = lazy(() => import('./pages/municipal/RecommendedActionsPage.js').then((m) => ({ default: m.RecommendedActionsPage })));
const MunicipalAlertsPage = lazy(() => import('./pages/municipal/MunicipalAlertsPage.js').then((m) => ({ default: m.MunicipalAlertsPage })));
const MunicipalSettingsPage = lazy(() => import('./pages/municipal/MunicipalSettingsPage.js').then((m) => ({ default: m.MunicipalSettingsPage })));

// Healthcare Workspace Pages (consolidated 10 -> 7)
const HealthCommandCenterPage = lazy(() => import('./pages/healthcare/HealthCommandCenterPage.js').then((m) => ({ default: m.HealthCommandCenterPage })));
const HealthForecastPage = lazy(() => import('./pages/healthcare/HealthForecastPage.js').then((m) => ({ default: m.HealthForecastPage })));
const HighRiskAreasPage = lazy(() => import('./pages/healthcare/HighRiskAreasPage.js').then((m) => ({ default: m.HighRiskAreasPage })));
const FacilityReadinessPage = lazy(() => import('./pages/healthcare/FacilityReadinessPage.js').then((m) => ({ default: m.FacilityReadinessPage })));
const FacilityProfilePage = lazy(() => import('./pages/healthcare/FacilityProfilePage.js').then((m) => ({ default: m.FacilityProfilePage })));
const HealthAlertsPage = lazy(() => import('./pages/healthcare/HealthAlertsPage.js').then((m) => ({ default: m.HealthAlertsPage })));
const HealthcareSettingsPage = lazy(() => import('./pages/healthcare/HealthcareSettingsPage.js').then((m) => ({ default: m.HealthcareSettingsPage })));

// Disaster Management Authority Pages (consolidated 8 -> 6)
const EmergencyCommandPage = lazy(() => import('./pages/disaster/EmergencyCommandPage.js').then((m) => ({ default: m.EmergencyCommandPage })));
const HeatSituationPage = lazy(() => import('./pages/disaster/HeatSituationPage.js').then((m) => ({ default: m.HeatSituationPage })));
const DisasterHighRiskAreasPage = lazy(() => import('./pages/disaster/DisasterHighRiskAreasPage.js').then((m) => ({ default: m.DisasterHighRiskAreasPage })));
const AlertsEscalationPage = lazy(() => import('./pages/disaster/AlertsEscalationPage.js').then((m) => ({ default: m.AlertsEscalationPage })));
const ResponseTrackingPage = lazy(() => import('./pages/disaster/ResponseTrackingPage.js').then((m) => ({ default: m.ResponseTrackingPage })));
const DisasterSettingsPage = lazy(() => import('./pages/disaster/DisasterSettingsPage.js').then((m) => ({ default: m.DisasterSettingsPage })));

const PageLoader: React.FC = () => (
  <div className="flex items-center justify-center min-h-[320px] text-slate-500 text-xs gap-2">
    <span className="w-5 h-5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
    <span className="font-semibold">Loading view...</span>
  </div>
);

// Route coordinator component mounted ONCE at App root to keep URL and state in sync without re-render loops
const RouteCoordinator: React.FC = () => {
  const { workspace, setWorkspace } = useWorkspace();
  const { activePage, setActivePage } = useCitizen();
  const { activeMunicipalPage, setActiveMunicipalPage } = useMunicipal();
  const { activeHealthcarePage, setActiveHealthcarePage } = useHealthcare();
  const { activeDisasterPage, setActiveDisasterPage } = useDisaster();
  const { recordNavigation } = useNavigationHistory();
  const { user, isAuthenticated, isJudgePreview, isLoading } = useAuth();

  const workspaceRef = useRef(workspace);
  const activePageRef = useRef(activePage);
  const activeMunicipalPageRef = useRef(activeMunicipalPage);
  const activeHealthcarePageRef = useRef(activeHealthcarePage);
  const activeDisasterPageRef = useRef(activeDisasterPage);
  const userRef = useRef(user);
  const isAuthenticatedRef = useRef(isAuthenticated);
  const isJudgePreviewRef = useRef(isJudgePreview);
  const isLoadingRef = useRef(isLoading);
  const isUpdatingHashRef = useRef(false);
  const isPopstateRef = useRef(false);

  useEffect(() => {
    workspaceRef.current = workspace;
    activePageRef.current = activePage;
    activeMunicipalPageRef.current = activeMunicipalPage;
    activeHealthcarePageRef.current = activeHealthcarePage;
    activeDisasterPageRef.current = activeDisasterPage;
    userRef.current = user;
    isAuthenticatedRef.current = isAuthenticated;
    isJudgePreviewRef.current = isJudgePreview;
    isLoadingRef.current = isLoading;
  }, [workspace, activePage, activeMunicipalPage, activeHealthcarePage, activeDisasterPage, user, isAuthenticated, isJudgePreview, isLoading]);

  // Direct automatic routing based on verified authentication state
  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated) {
      if (workspace !== 'login') {
        setWorkspace('login');
      }
      return;
    }

    if (user) {
      if (user.approval_status === 'pending') {
        if (workspace !== 'login') {
          setWorkspace('login');
        }
        return;
      }

      if (!user.onboarding_completed) {
        if (workspace !== 'onboarding') {
          setWorkspace('onboarding');
        }
        return;
      }

      // If user is authenticated and onboarding is completed, but currently on login or onboarding,
      // route directly to their authorized dashboard!
      if (workspace === 'login' || workspace === 'onboarding') {
        if (user.role === 'disaster_management') {
          setWorkspace('disaster');
          setActiveDisasterPage('command');
        } else if (user.role === 'municipal') {
          setWorkspace('municipal');
          setActiveMunicipalPage('command-center');
        } else if (user.role === 'healthcare') {
          setWorkspace('healthcare');
          setActiveHealthcarePage('command-center');
        } else if (user.role === 'worker') {
          setWorkspace('worker');
        } else {
          setWorkspace('citizen');
          setActivePage('home');
        }
      }
    }
  }, [
    isLoading,
    isAuthenticated,
    user,
    workspace,
    setWorkspace,
    setActivePage,
    setActiveMunicipalPage,
    setActiveHealthcarePage,
    setActiveDisasterPage,
  ]);

  // Sync state to URL hash
  useEffect(() => {
    if (isLoading) return;

    if (
      typeof window !== 'undefined' &&
      (window.location.hash.includes('access_token') ||
        window.location.hash.includes('error') ||
        window.location.search.includes('code=') ||
        window.location.search.includes('error='))
    ) {
      return;
    }

    let targetHash = '#login';
    if (!isAuthenticated || workspace === 'login') {
      targetHash = '#login';
    } else if (workspace === 'onboarding') {
      targetHash = '#onboarding';
    } else if (workspace === 'portal') {
      targetHash = '#select';
    } else if (workspace === 'disaster') {
      targetHash = `#disaster/${activeDisasterPage}`;
    } else if (workspace === 'healthcare') {
      targetHash = `#healthcare/${activeHealthcarePage}`;
    } else if (workspace === 'municipal') {
      targetHash = `#municipality/${activeMunicipalPage}`;
    } else if (workspace === 'worker') {
      targetHash = '#worker';
    } else if (workspace === 'citizen') {
      targetHash = `#citizen/${activePage}`;
    }

    if (window.location.hash !== targetHash) {
      if (isPopstateRef.current) {
        isPopstateRef.current = false;
        return;
      }

      isUpdatingHashRef.current = true;
      recordNavigation(targetHash);
      setTimeout(() => {
        isUpdatingHashRef.current = false;
      }, 50);
    }
  }, [isLoading, isAuthenticated, workspace, activePage, activeMunicipalPage, activeHealthcarePage, activeDisasterPage, recordNavigation]);

  // Listen for browser back/forward or manual hash change
  useEffect(() => {
    const handleHashChange = () => {
      if (isUpdatingHashRef.current) return;
      isPopstateRef.current = true;

      const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      const pathname = window.location.pathname.replace(/^\//, '').toLowerCase();
      const target = hash || pathname;

      if (target.startsWith('login')) {
        if (workspaceRef.current !== 'login') {
          setWorkspace('login');
        }
        return;
      }

      if (target.startsWith('onboarding')) {
        if (workspaceRef.current !== 'onboarding') {
          setWorkspace('onboarding');
        }
        return;
      }

      if (target.startsWith('select') || target.startsWith('portal')) {
        if (workspaceRef.current !== 'portal') {
          setWorkspace('portal');
        }
        return;
      }

      const currentUser = userRef.current;
      const isAuth = isAuthenticatedRef.current;

      if (target === '') {
        if (!isAuth) {
          if (workspaceRef.current !== 'login') setWorkspace('login');
        } else if (currentUser && !currentUser.onboarding_completed) {
          if (workspaceRef.current !== 'onboarding') setWorkspace('onboarding');
        } else if (currentUser) {
          if (currentUser.role === 'disaster_management') setWorkspace('disaster');
          else if (currentUser.role === 'municipal') setWorkspace('municipal');
          else if (currentUser.role === 'healthcare') setWorkspace('healthcare');
          else if (currentUser.role === 'worker') setWorkspace('worker');
          else setWorkspace('citizen');
        }
        return;
      }

      // Route Protection & Role Security Verification — never briefly enter a dashboard workspace while unauthenticated/loading
      if (!isAuth) {
        if (!isLoadingRef.current) {
          setWorkspace('login');
          if (typeof window !== 'undefined' && window.location.hash !== '#login') {
            window.history.replaceState(null, '', '#login');
          }
        }
        return;
      }

      if (currentUser && !currentUser.onboarding_completed) {
        setWorkspace('onboarding');
        return;
      }

      if (target.startsWith('disaster')) {
        if (currentUser && !isJudgePreviewRef.current && currentUser.role !== 'disaster_management') {
          // Block non-disaster users and redirect to their authorized role workspace
          if (currentUser.role === 'municipal') setWorkspace('municipal');
          else if (currentUser.role === 'healthcare') setWorkspace('healthcare');
          else if (currentUser.role === 'worker') setWorkspace('worker');
          else setWorkspace('citizen');
          return;
        }

        if (workspaceRef.current !== 'disaster') {
          setWorkspace('disaster');
        }
        const sub = target.split('/')[1] || 'command';
        const validDisasterPages: Record<string, DisasterNavPage> = {
          command: 'command',
          'command-center': 'command',
          'emergency-command': 'command',
          home: 'command',
          'heat-situation': 'heat-situation',
          situation: 'heat-situation',
          'high-risk-areas': 'high-risk-areas',
          'risk-areas': 'high-risk-areas',
          'health-impact': 'health-impact',
          impact: 'health-impact',
          'protection-shortfall': 'protection-shortfall',
          shortfall: 'protection-shortfall',
          'alerts-escalation': 'alerts-escalation',
          alerts: 'alerts-escalation',
          escalation: 'alerts-escalation',
          'response-tracking': 'response-tracking',
          response: 'response-tracking',
          tracking: 'response-tracking',
          settings: 'settings',
        };
        const resolved = validDisasterPages[sub] || 'command';
        if (activeDisasterPageRef.current !== resolved) {
          setActiveDisasterPage(resolved);
        }
      } else if (target.startsWith('healthcare')) {
        if (currentUser && !isJudgePreviewRef.current && currentUser.role !== 'healthcare') {
          // Block non-healthcare users and redirect to their authorized role workspace
          if (currentUser.role === 'municipal') setWorkspace('municipal');
          else if (currentUser.role === 'disaster_management') setWorkspace('disaster');
          else if (currentUser.role === 'worker') setWorkspace('worker');
          else setWorkspace('citizen');
          return;
        }

        if (workspaceRef.current !== 'healthcare') {
          setWorkspace('healthcare');
        }
        const sub = target.split('/')[1] || 'command-center';
        const validHealthcarePages: Record<string, HealthcareNavPage> = {
          home: 'command-center',
          'command-center': 'command-center',
          forecast: 'forecast',
          'health-forecast': 'forecast',
          trend: 'risk-trend',
          'risk-trend': 'risk-trend',
          areas: 'risk-areas',
          'risk-areas': 'risk-areas',
          'high-risk-areas': 'risk-areas',
          vulnerability: 'vulnerability',
          vulnerable: 'vulnerability',
          readiness: 'facility-readiness',
          'facility-readiness': 'facility-readiness',
          profile: 'facility-profile',
          'facility-profile': 'facility-profile',
          'facility-data': 'facility-profile',
          'edit-facility': 'facility-profile',
          demand: 'demand-capacity',
          'demand-capacity': 'demand-capacity',
          capacity: 'demand-capacity',
          alerts: 'alerts',
          'health-alerts': 'alerts',
          settings: 'settings',
        };
        const resolved = validHealthcarePages[sub] || 'command-center';
        if (activeHealthcarePageRef.current !== resolved) {
          setActiveHealthcarePage(resolved);
        }
      } else if (target.startsWith('municipality') || target.startsWith('municipal')) {
        if (currentUser && !isJudgePreviewRef.current && currentUser.role !== 'municipal') {
          // Block non-municipal users and redirect to their authorized role workspace
          if (currentUser.role === 'healthcare') setWorkspace('healthcare');
          else if (currentUser.role === 'disaster_management') setWorkspace('disaster');
          else if (currentUser.role === 'worker') setWorkspace('worker');
          else setWorkspace('citizen');
          return;
        }

        if (workspaceRef.current !== 'municipal') {
          setWorkspace('municipal');
        }
        const sub = target.split('/')[1] || 'command-center';
        const validMunicipalPages: Record<string, MunicipalNavPage> = {
          home: 'command-center',
          'command-center': 'command-center',
          'ward-risk': 'ward-risk-map',
          'ward-risk-map': 'ward-risk-map',
          'protection-gap': 'protection-gap',
          actions: 'recommended-actions',
          'recommended-actions': 'recommended-actions',
          alerts: 'municipal-alerts',
          'municipal-alerts': 'municipal-alerts',
          settings: 'settings',
        };
        const resolved = validMunicipalPages[sub] || 'command-center';
        if (activeMunicipalPageRef.current !== resolved) {
          setActiveMunicipalPage(resolved);
        }
      } else if (target.startsWith('worker')) {
        if (currentUser && !isJudgePreviewRef.current && currentUser.role !== 'worker') {
          if (currentUser.role === 'municipal') setWorkspace('municipal');
          else if (currentUser.role === 'healthcare') setWorkspace('healthcare');
          else if (currentUser.role === 'disaster_management') setWorkspace('disaster');
          else setWorkspace('citizen');
          return;
        }

        if (workspaceRef.current !== 'worker') {
          setWorkspace('worker');
        }
        const workerSub = target.split('/')[1];
        const validWorkerSections = new Set(['shift-planner', 'hydration', 'ppe-shelters', 'alerts']);
        if (workerSub && validWorkerSections.has(workerSub)) {
          setTimeout(() => {
            const el = document.getElementById(`worker-${workerSub}`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
        }
      } else if (target.startsWith('citizen')) {
        if (workspaceRef.current !== 'citizen') {
          setWorkspace('citizen');
        }
        const sub = (target.split('/')[1] || 'home') as CitizenPage;
        const validCitizenPages: CitizenPage[] = [
          'home',
          'risk',
          'future',
          'heatwave',
          'thermal',
          'map',
          'protection',
          'adaptive',
          'healthcare',
          'route',
          'alerts',
          'settings',
        ];
        if (validCitizenPages.includes(sub) && activePageRef.current !== sub) {
          setActivePage(sub);
        }
      }
    };

    window.addEventListener('popstate', handleHashChange);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('popstate', handleHashChange);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [setWorkspace, setActivePage, setActiveMunicipalPage, setActiveHealthcarePage, setActiveDisasterPage]);

  return null;
};

const MainContent: React.FC = () => {
  const { workspace, setWorkspace } = useWorkspace();
  const { activePage, setActivePage, location } = useCitizen();
  const { activeMunicipalPage, setActiveMunicipalPage } = useMunicipal();
  const { activeHealthcarePage, setActiveHealthcarePage } = useHealthcare();
  const { activeDisasterPage, setActiveDisasterPage } = useDisaster();
  const { recordNavigation } = useNavigationHistory();
  const { isLoading, isInitializing, isAuthenticated, isJudgePreview, demoLogin, logout, user } = useAuth();

  const [isIntelligenceBooted, setIsIntelligenceBooted] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('thermashield_booted') === 'true';
    } catch {
      return false;
    }
  });

  // Only show full-screen session check during initial mount — never unmount LoginPage
  // during form actions (sign in / register / OTP / reset), which wipes alert messages.
  if (isInitializing && !user) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-white font-sans">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-orange-500 via-amber-500 to-red-600 flex items-center justify-center text-white shadow-xl shadow-orange-500/25">
            <span className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold tracking-tight text-white">
              ThermaShield<span className="text-orange-400">360</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">Verifying security session...</p>
          </div>
        </div>
      </div>
    );
  }

  // 0. Login Page
  if (workspace === 'login') {
    return <LoginPage />;
  }

  // 0.5 Role Onboarding Page
  if (workspace === 'onboarding') {
    return <OnboardingPage />;
  }

  // 1. User Selection & Workspace Selector
  if (workspace === 'portal') {
    return <UserSelectionPage />;
  }

  // 2. Intelligence Engine Boot / Live Readiness Verification
  const isDashboardWorkspace =
    workspace === 'citizen' ||
    workspace === 'worker' ||
    workspace === 'municipal' ||
    workspace === 'healthcare' ||
    workspace === 'disaster';

  // FE-FLASH-1: Never flash an empty dashboard shell before the auth-redirect effect runs.
  if (!isAuthenticated && isDashboardWorkspace) {
    return <LoginPage />;
  }

  if (isAuthenticated && !isLoading && isDashboardWorkspace && !isIntelligenceBooted) {
    return (
      <IntelligenceBootScreen
        lat={location.lat !== 0 ? location.lat : undefined}
        lng={location.lng !== 0 ? location.lng : undefined}
        onReady={() => {
          try {
            sessionStorage.setItem('thermashield_booted', 'true');
          } catch {
            // ignore
          }
          setIsIntelligenceBooted(true);
        }}
        onContinueDegraded={() => {
          try {
            sessionStorage.setItem('thermashield_booted', 'true');
          } catch {
            // ignore
          }
          setIsIntelligenceBooted(true);
        }}
      />
    );
  }

  const renderCitizenPage = () => {
    switch (activePage) {
      case 'home':
        return <CitizenHomePage />;
      case 'risk':
        return <MyHeatRiskPage />;
      case 'future':
        return <EarlyWarningHeatwavePage />;
      case 'heatwave':
        return <HeatwaveForecastPage />;
      case 'thermal':
        return <ThermalStressPage />;
      case 'map':
        return <HeatRiskMapPage />;
      case 'protection':
        return <ProtectionPage />;
      case 'adaptive':
        return <AdaptiveResponsePage />;
      case 'healthcare':
        return <NearbyHealthcarePage />;
      case 'route':
        return <SafeRoutePage />;
      case 'alerts':
        return <AlertsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <CitizenHomePage />;
    }
  };

  const renderMunicipalPage = () => {
    switch (activeMunicipalPage) {
      case 'command-center':
        return <MunicipalCommandCenterPage />;
      case 'ward-risk-map':
        return <WardRiskMapPage initialView="map" />;
      case 'protection-gap':
        return <WardRiskMapPage initialView="gap" />;
      case 'recommended-actions':
        return <RecommendedActionsPage />;
      case 'municipal-alerts':
        return <MunicipalAlertsPage />;
      case 'settings':
        return <MunicipalSettingsPage />;
      default:
        return <MunicipalCommandCenterPage />;
    }
  };

  const renderHealthcarePage = () => {
    switch (activeHealthcarePage) {
      case 'command-center':
        return <HealthCommandCenterPage />;
      case 'forecast':
        return <HealthForecastPage initialSection="forecast" />;
      case 'risk-trend':
        return <HealthForecastPage initialSection="trend" />;
      case 'risk-areas':
        return <HighRiskAreasPage initialSection="areas" />;
      case 'vulnerability':
        return <HighRiskAreasPage initialSection="vulnerability" />;
      case 'facility-readiness':
        return <FacilityReadinessPage initialSection="readiness" />;
      case 'demand-capacity':
        return <FacilityReadinessPage initialSection="demand" />;
      case 'facility-profile':
        return <FacilityProfilePage />;
      case 'alerts':
        return <HealthAlertsPage />;
      case 'settings':
        return <HealthcareSettingsPage />;
      default:
        return <HealthCommandCenterPage />;
    }
  };

  const renderDisasterPage = () => {
    switch (activeDisasterPage) {
      case 'command':
        return <EmergencyCommandPage />;
      case 'heat-situation':
        return <HeatSituationPage initialSection="situation" />;
      case 'health-impact':
        return <HeatSituationPage initialSection="impact" />;
      case 'protection-shortfall':
        return <HeatSituationPage initialSection="shortfall" />;
      case 'high-risk-areas':
        return <DisasterHighRiskAreasPage />;
      case 'alerts-escalation':
        return <AlertsEscalationPage />;
      case 'response-tracking':
        return <ResponseTrackingPage />;
      case 'settings':
        return <DisasterSettingsPage />;
      default:
        return <EmergencyCommandPage />;
    }
  };

  const isDisaster = workspace === 'disaster';
  const isMunicipal = workspace === 'municipal';
  const isHealthcare = workspace === 'healthcare';
  const isWorker = workspace === 'worker';

  const handleJudgeRoleSwitch = async (
    targetRole: 'citizen' | 'worker' | 'healthcare' | 'municipal' | 'disaster_management'
  ) => {
    const ok = await demoLogin(targetRole);
    if (!ok) return;
    if (targetRole === 'disaster_management') {
      setActiveDisasterPage('command');
      recordNavigation('#disaster/command');
      setWorkspace('disaster');
    } else if (targetRole === 'municipal') {
      setActiveMunicipalPage('command-center');
      recordNavigation('#municipality/command-center');
      setWorkspace('municipal');
    } else if (targetRole === 'healthcare') {
      setActiveHealthcarePage('command-center');
      recordNavigation('#healthcare/command-center');
      setWorkspace('healthcare');
    } else if (targetRole === 'worker') {
      recordNavigation('#worker');
      setWorkspace('worker');
    } else {
      setActivePage('home');
      recordNavigation('#citizen/home');
      setWorkspace('citizen');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-slate-900 flex flex-col font-sans overflow-x-hidden selection:bg-orange-500/20 selection:text-orange-950">
      {/* Compact Read-Only Judge Preview Strip (normal flow above sticky header — never overlaps content) */}
      {isJudgePreview && isDashboardWorkspace && (
        <div className="bg-slate-900 text-white border-b border-amber-500/40 px-3 sm:px-6 py-2 text-xs">
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-amber-300">
              Judge Preview · Viewing live real data (read-only — saving/admin actions require an approved login)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { role: 'citizen', label: 'Citizen', ws: 'citizen' },
                  { role: 'worker', label: 'Worker', ws: 'worker' },
                  { role: 'healthcare', label: 'Healthcare', ws: 'healthcare' },
                  { role: 'municipal', label: 'Municipal', ws: 'municipal' },
                  { role: 'disaster_management', label: 'Disaster EOC', ws: 'disaster' },
                ] as const
              ).map((item) => {
                const active = workspace === item.ws;
                return (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => void handleJudgeRoleSwitch(item.role)}
                    className={`px-2 py-1 rounded-lg font-bold text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 hover:bg-white/20 text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  recordNavigation('#select');
                  setWorkspace('portal');
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold text-[11px] transition-colors cursor-pointer"
              >
                Switch Role
              </button>
              <button
                type="button"
                onClick={() => {
                  void logout();
                }}
                className="px-2.5 py-1 rounded-lg bg-red-600/90 hover:bg-red-600 text-white font-bold text-[11px] transition-colors cursor-pointer"
              >
                Exit Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Header */}
      <TopHeader />

      {/* Main Layout: Sidebar + Page Container */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto pb-16 md:pb-0">
        {isDisaster ? (
          <DisasterSidebar />
        ) : isMunicipal ? (
          <MunicipalSidebar />
        ) : isHealthcare ? (
          <HealthcareSidebar />
        ) : isWorker ? (
          <WorkerSidebar />
        ) : (
          <CitizenSidebar />
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 mx-auto w-full max-w-7xl">
          <Suspense fallback={<PageLoader />}>
            {isDisaster ? (
              renderDisasterPage()
            ) : isMunicipal ? (
              renderMunicipalPage()
            ) : isHealthcare ? (
              renderHealthcarePage()
            ) : isWorker ? (
              <WorkerDashboardPage />
            ) : (
              renderCitizenPage()
            )}
          </Suspense>
        </main>
      </div>

      {/* Alert Slide-Over Drawer for Citizen Mode only */}
      {workspace === 'citizen' && <AlertDrawer />}

      {/* Draggable Global AI Heat Advisor (all 5 dashboard roles; excluded from login/onboarding/portal) */}
      {isDashboardWorkspace && <HeatAdvisorWidget />}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <NavigationHistoryProvider>
        <WorkspaceProvider>
          <CitizenProvider>
            <MunicipalProvider>
              <HealthcareProvider>
                <DisasterProvider>
                  <AiAdvisorProvider>
                    <RouteCoordinator />
                    <ErrorBoundary scope="this dashboard">
                      <MainContent />
                    </ErrorBoundary>
                  </AiAdvisorProvider>
                </DisasterProvider>
              </HealthcareProvider>
            </MunicipalProvider>
          </CitizenProvider>
        </WorkspaceProvider>
      </NavigationHistoryProvider>
    </AuthProvider>
  );
}
