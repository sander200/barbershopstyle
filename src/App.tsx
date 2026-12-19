import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_CLINIC_SETTINGS,
  DEFAULT_PROFESSIONALS,
} from './data/defaults';
import {
  ensureClinicInitializedForAdmin,
  fetchActiveProfessionals,
  fetchClinicSettings,
  fetchStaffMember,
} from './services/clinicService';
import type { BarbershopProfile, ClinicSettings, Professional, StaffMember } from './types/clinic';
import { getRegisteredBarbershops, normalizeShopSlug } from './utils/crypto';
import {
  detectRegionByLocation,
  getLocalizedServices,
  parseRegionalConfig,
  regionToCurrency,
  regionToLanguage,
  resolveEffectiveRegion,
  tr,
  type AppLanguage,
} from './utils/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PatientPortal } from './components/PatientPortal';
import { ProfessionalLogin } from './components/ProfessionalLogin';
import { ProfessionalDashboard } from './components/ProfessionalDashboard';

// Lazy-loaded isolated Master Administrator App (/admin or standalone VITE_ADMIN_APP=true)
const AdminApp = lazy(() => import('./components/AdminApp'));

const STANDALONE_ADMIN_MODE = import.meta.env.VITE_ADMIN_APP === 'true';

type AppView = 'patient' | 'staff-login' | 'staff-dashboard' | 'admin';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

function isAdminRouteRequested(): boolean {
  if (STANDALONE_ADMIN_MODE) return true;
  const hash = window.location.hash.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  return (
    path === '/admin' ||
    path.startsWith('/admin/') ||
    hash === '#admin' ||
    hash.startsWith('#/admin')
  );
}

function isOperatorRouteRequested(): boolean {
  const hash = window.location.hash.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  return (
    hash === '#operador' ||
    hash === '#barbero' ||
    hash === '#medico' ||
    hash.startsWith('#/operador') ||
    hash.startsWith('#/barbero') ||
    hash.startsWith('#/medico') ||
    path === '/operador' ||
    path === '/barbero' ||
    path === '/medico'
  );
}

function loadClientShopSlugs(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function saveClientShopSlugs(storageKey: string, slugs: string[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(Array.from(new Set(slugs))));
  } catch {
    // Ignore storage quota errors
  }
}

function MedicareApp() {
  const [view, setView] = useState<AppView>(() => {
    if (isAdminRouteRequested()) return 'admin';
    if (isOperatorRouteRequested()) return 'staff-login';
    return 'patient';
  });
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [staffMember, setStaffMember] = useState<StaffMember | null>(null);

  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(DEFAULT_CLINIC_SETTINGS);
  const [professionals, setProfessionals] = useState<Professional[]>(DEFAULT_PROFESSIONALS);
  const [clinicInitialized, setClinicInitialized] = useState(false);

  // Automatic location detection (BR -> PT-BR / R$, VE -> ES-VE / $) + manual PT/ES override
  const detectedRegion = useMemo(() => detectRegionByLocation(), []);
  const regionalConfig = useMemo(
    () => parseRegionalConfig(clinicSettings.zoomMeetingUrl),
    [clinicSettings.zoomMeetingUrl],
  );
  const effectiveRegion = useMemo(
    () => resolveEffectiveRegion(regionalConfig, detectedRegion),
    [regionalConfig, detectedRegion],
  );
  const currency = useMemo(() => regionToCurrency(effectiveRegion), [effectiveRegion]);
  const [manualLang, setManualLang] = useState<AppLanguage | null>(null);
  const lang: AppLanguage = manualLang || regionToLanguage(effectiveRegion);

  // Multi-barbershop tenant separation & client adherence state
  const registeredShops = useMemo<BarbershopProfile[]>(
    () => getRegisteredBarbershops(professionals, clinicSettings, regionalConfig),
    [professionals, clinicSettings, regionalConfig],
  );

  const primaryShopSlug = registeredShops[0]?.slug || normalizeShopSlug(clinicSettings.clinicName);
  const [activeShopSlug, setActiveShopSlug] = useState<string>(() => {
    try {
      return window.localStorage.getItem('barbershopstyle_active_shop') || '';
    } catch {
      return '';
    }
  });

  const membershipKey = `barbershopstyle_client_shops_${user?.uid || 'guest'}`;
  const [clientMemberShopSlugs, setClientMemberShopSlugs] = useState<string[]>(() =>
    loadClientShopSlugs('barbershopstyle_client_shops_guest'),
  );

  useEffect(() => {
    const loaded = loadClientShopSlugs(membershipKey);
    const guestLoaded = user ? loadClientShopSlugs('barbershopstyle_client_shops_guest') : [];
    const merged = Array.from(new Set([...loaded, ...guestLoaded]));
    setClientMemberShopSlugs(merged);
  }, [membershipKey, user?.uid]);

  const activeShop = useMemo<BarbershopProfile>(() => {
    const matched = registeredShops.find((s) => s.slug === activeShopSlug);
    if (matched) return matched;
    return (
      registeredShops[0] || {
        shopName: clinicSettings.clinicName || 'Barbershopstyle',
        slug: primaryShopSlug,
        pixKey: regionalConfig.pixKey,
        barbers: professionals,
      }
    );
  }, [registeredShops, activeShopSlug, clinicSettings.clinicName, primaryShopSlug, regionalConfig.pixKey, professionals]);

  const handleConfirmShopAdherence = useCallback(
    (shopSlug: string) => {
      const next = Array.from(new Set([...clientMemberShopSlugs, shopSlug]));
      setClientMemberShopSlugs(next);
      saveClientShopSlugs(membershipKey, next);
      setActiveShopSlug(shopSlug);
      try {
        window.localStorage.setItem('barbershopstyle_active_shop', shopSlug);
      } catch {
        // Ignore storage error
      }
    },
    [clientMemberShopSlugs, membershipKey],
  );

  const handleJoinShopByName = useCallback(
    (rawShopName: string) => {
      const trimmed = rawShopName.trim();
      if (!trimmed) return;
      const slug = normalizeShopSlug(trimmed);
      const matched = registeredShops.find(
        (s) => s.slug === slug || s.shopName.toLowerCase() === trimmed.toLowerCase(),
      );
      const targetSlug = matched ? matched.slug : primaryShopSlug;
      handleConfirmShopAdherence(targetSlug);
    },
    [registeredShops, primaryShopSlug, handleConfirmShopAdherence],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const localizedServices = useMemo(
    () => getLocalizedServices(lang, currency, regionalConfig),
    [lang, currency, regionalConfig],
  );

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4500);
  }, []);

  const refreshPublicCatalog = useCallback(async () => {
    try {
      const [settings, profs] = await Promise.all([
        fetchClinicSettings(),
        fetchActiveProfessionals(),
      ]);
      if (settings) {
        setClinicSettings(settings);
        setClinicInitialized(true);
      }
      if (profs.length > 0) {
        setProfessionals(profs);
      }
    } catch {
      // Fallback to default catalog before initial setup
    }
  }, []);

  useEffect(() => {
    void refreshPublicCatalog();
  }, [refreshPublicCatalog]);

  useEffect(() => {
    const handleRouteChange = () => {
      if (isAdminRouteRequested()) {
        setView('admin');
        return;
      }
      if (isOperatorRouteRequested()) {
        if (user && staffMember && staffMember.active) {
          setView('staff-dashboard');
        } else {
          setView('staff-login');
        }
        return;
      }
      if (!STANDALONE_ADMIN_MODE && (view === 'staff-login' || view === 'admin')) {
        setView('patient');
      }
    };
    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('popstate', handleRouteChange);
    return () => {
      window.removeEventListener('hashchange', handleRouteChange);
      window.removeEventListener('popstate', handleRouteChange);
    };
  }, [user, staffMember, view]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        setStaffMember(null);
        setView((prev) => {
          if (STANDALONE_ADMIN_MODE || prev === 'admin') return 'admin';
          return prev === 'staff-dashboard' ? 'staff-login' : prev;
        });
        return;
      }

      try {
        const updated = await ensureClinicInitializedForAdmin(firebaseUser);
        if (updated) {
          void refreshPublicCatalog();
        }
        const member = await fetchStaffMember(firebaseUser.uid);
        setStaffMember(member);
        if (member && member.active && !isAdminRouteRequested()) {
          setView((prev) => (prev === 'staff-login' || isOperatorRouteRequested() ? 'staff-dashboard' : prev));
        }
      } catch {
        setStaffMember(null);
      }
    });
    return unsub;
  }, [refreshPublicCatalog]);

  const handleSignInWithGoogle = useCallback(async (): Promise<User | null> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        notify(
          tr(
            lang,
            'No fue posible autenticar con Google. Inténtalo nuevamente.',
            'Não foi possível autenticar com o Google. Tente novamente.',
          ),
          'error',
        );
      }
      return null;
    }
  }, [notify, lang]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    setStaffMember(null);
    if (STANDALONE_ADMIN_MODE) {
      setView('admin');
    } else {
      if (window.location.hash || window.location.pathname.toLowerCase().startsWith('/admin')) {
        window.history.replaceState(null, '', '/');
      }
      setView('patient');
    }
    notify(tr(lang, 'Sesión cerrada con seguridad.', 'Sessão encerrada com segurança.'));
  }, [notify, lang]);

  const handleOpenStaffPortal = () => {
    if (user && staffMember && staffMember.active) {
      setView('staff-dashboard');
      return;
    }
    if (!user || (user.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL)) {
      setView('staff-login');
    }
  };

  const handleStaffAuthenticated = (member: StaffMember) => {
    setStaffMember(member);
    setClinicInitialized(true);
    void refreshPublicCatalog();
    setView('staff-dashboard');
    notify(tr(lang, `Bienvenido(a), ${member.displayName}.`, `Bem-vindo(a), ${member.displayName}.`));
  };

  const handleReturnToPatient = () => {
    if (STANDALONE_ADMIN_MODE) return;
    if (window.location.hash || window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    setView('patient');
  };

  const handleSettingsUpdated = (updated: ClinicSettings) => {
    const prevRegion = resolveEffectiveRegion(
      parseRegionalConfig(clinicSettings.zoomMeetingUrl),
      detectedRegion,
    );
    const nextRegion = resolveEffectiveRegion(
      parseRegionalConfig(updated.zoomMeetingUrl),
      detectedRegion,
    );
    setClinicSettings(updated);
    if (prevRegion !== nextRegion) {
      setManualLang(null);
    }
  };

  const isMasterAdmin = Boolean(
    user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL,
  );

  const isAdmin = Boolean(
    isMasterAdmin || (user?.emailVerified && staffMember?.role === 'admin'),
  );

  const canOpenDoctorArea = Boolean(
    user?.emailVerified &&
      (staffMember?.active || user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL),
  );

  return (
    <>
      {(STANDALONE_ADMIN_MODE || view === 'admin') && (
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#0E2144] text-white flex items-center justify-center p-6">
              <div className="text-center space-y-2">
                <div className="w-8 h-8 border-2 border-[#C82333] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs font-semibold text-blue-100">
                  {tr(lang, 'Cargando módulo Administrador...', 'Carregando módulo Administrador...')}
                </p>
              </div>
            </div>
          }
        >
          <AdminApp
            user={user}
            authReady={authReady}
            standaloneAdminMode={STANDALONE_ADMIN_MODE}
            clinicSettings={clinicSettings}
            regionalConfig={regionalConfig}
            detectedRegion={detectedRegion}
            region={effectiveRegion}
            lang={lang}
            onChangeLang={setManualLang}
            onSignInGoogle={handleSignInWithGoogle}
            onSignOut={handleSignOut}
            onSettingsUpdated={handleSettingsUpdated}
            onProfessionalsUpdated={(updated) => setProfessionals(updated)}
            onExitAdmin={handleReturnToPatient}
            onNotify={notify}
          />
        </Suspense>
      )}

      {!STANDALONE_ADMIN_MODE && view === 'patient' && (
        <PatientPortal
          user={user}
          authReady={authReady}
          canOpenDoctorArea={canOpenDoctorArea}
          clinicSettings={clinicSettings}
          registeredShops={registeredShops}
          activeShop={activeShop}
          clientMemberShopSlugs={clientMemberShopSlugs}
          pixKey={activeShop.pixKey || regionalConfig.pixKey}
          professionals={activeShop.barbers.length > 0 ? activeShop.barbers : professionals}
          services={localizedServices}
          lang={lang}
          region={effectiveRegion}
          currency={currency}
          onChangeLang={setManualLang}
          onConfirmShopAdherence={handleConfirmShopAdherence}
          onJoinShopByName={handleJoinShopByName}
          onSignInGoogle={handleSignInWithGoogle}
          onSignOut={handleSignOut}
          onOpenDoctorArea={handleOpenStaffPortal}
          onNotify={notify}
        />
      )}

      {!STANDALONE_ADMIN_MODE && view === 'staff-login' && (
        <ProfessionalLogin
          user={user}
          clinicSettings={clinicSettings}
          clinicInitialized={clinicInitialized}
          lang={lang}
          onChangeLang={setManualLang}
          onSignIn={handleSignInWithGoogle}
          onAuthenticatedStaff={handleStaffAuthenticated}
          onBackToPatient={handleReturnToPatient}
        />
      )}

      {!STANDALONE_ADMIN_MODE &&
        view === 'staff-dashboard' &&
        user &&
        staffMember &&
        staffMember.active && (
          <ProfessionalDashboard
            user={user}
            staffMember={staffMember}
            isAdmin={isAdmin}
            clinicSettings={clinicSettings}
            services={localizedServices}
            regionalConfig={regionalConfig}
            detectedRegion={detectedRegion}
            region={effectiveRegion}
            currency={currency}
            lang={lang}
            onChangeLang={setManualLang}
            onSettingsUpdated={handleSettingsUpdated}
            onProfessionalsUpdated={(updated) => setProfessionals(updated)}
            onBackToPatient={handleReturnToPatient}
            onSignOut={handleSignOut}
            onNotify={notify}
          />
        )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-50 sm:max-w-sm bg-[#132B54] text-white px-4 py-3 rounded-xl shadow-lg border border-blue-400/30 flex items-center gap-3 text-sm"
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#FF6B78] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={tr(lang, 'Cerrar aviso', 'Fechar aviso')}
            className="text-slate-300 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MedicareApp />
    </ErrorBoundary>
  );
}
