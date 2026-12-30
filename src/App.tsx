import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_BARBERSHOP,
  DEFAULT_CLINIC_SETTINGS,
  DEFAULT_PROFESSIONALS,
  DEFAULT_SHOP_ID,
} from './data/defaults';
import {
  ensureClinicInitializedForAdmin,
  fetchActiveBarbershops,
  fetchActiveProfessionals,
  fetchClientProfile,
  fetchClinicSettings,
  fetchStaffMember,
  saveClientProfile,
} from './services/clinicService';
import type {
  Barbershop,
  BarbershopProfile,
  ClinicSettings,
  Professional,
  StaffMember,
} from './types/clinic';
import {
  barbershopToClinicSettings,
  barbershopToRegionalConfig,
  getRegisteredBarbershops,
  normalizeShopSlug,
} from './utils/crypto';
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
import { initNativeMobileShell, isNativePlatform } from './utils/platform';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PatientPortal } from './components/PatientPortal';
import { ProfessionalLogin } from './components/ProfessionalLogin';
import { ProfessionalDashboard } from './components/ProfessionalDashboard';

// Lazy-loaded isolated Master Administrator App (/admin or standalone VITE_ADMIN_APP=true)
const AdminApp = lazy(() => import('./components/AdminApp'));

const STANDALONE_ADMIN_MODE = import.meta.env.VITE_ADMIN_APP === 'true';
const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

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

function getConfirmParamFromLocation(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('confirm')?.trim();
    return id && /^[a-zA-Z0-9_-]{4,128}$/.test(id) ? id : null;
  } catch {
    return null;
  }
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

function BarbershopstyleApp() {
  const [view, setView] = useState<AppView>(() => {
    if (isAdminRouteRequested()) return 'admin';
    if (isOperatorRouteRequested()) return 'staff-login';
    return 'patient';
  });
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [staffMember, setStaffMember] = useState<StaffMember | null>(null);

  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(DEFAULT_CLINIC_SETTINGS);
  const [barbershops, setBarbershops] = useState<Barbershop[]>([DEFAULT_BARBERSHOP]);
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    IS_DEMO_MODE ? DEFAULT_PROFESSIONALS : [],
  );
  const [clinicInitialized, setClinicInitialized] = useState(false);
  const [pendingConfirmAppointmentId, setPendingConfirmAppointmentId] = useState<string | null>(() =>
    getConfirmParamFromLocation(),
  );

  // Automatic location detection (BR -> PT-BR / R$, VE -> ES-VE / $) + manual PT/ES override
  const detectedRegion = useMemo(() => detectRegionByLocation(), []);
  const legacyRegionalConfig = useMemo(
    () => parseRegionalConfig(clinicSettings.zoomMeetingUrl),
    [clinicSettings.zoomMeetingUrl],
  );

  // Real Multi-barbershop tenant list (from Firestore `barbershops/{shopId}` with legacy fallback)
  const registeredShops = useMemo<BarbershopProfile[]>(
    () => getRegisteredBarbershops(professionals, clinicSettings, legacyRegionalConfig, barbershops),
    [professionals, clinicSettings, legacyRegionalConfig, barbershops],
  );

  const primaryShop = registeredShops[0];
  const primaryShopSlug = primaryShop?.slug || normalizeShopSlug(clinicSettings.clinicName);
  const [activeShopKey, setActiveShopKey] = useState<string>(() => {
    try {
      return (
        window.localStorage.getItem('barbershopstyle_active_shop_id') ||
        window.localStorage.getItem('barbershopstyle_active_shop') ||
        ''
      );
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
  }, [membershipKey, user]);

  // Sync signed-in client's barbershop adherence from Firestore `clientProfiles/{uid}`
  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetchClientProfile(user.uid).then((profile) => {
      if (!active || !profile) return;
      const slugMap = new Map(registeredShops.map((s) => [s.shopId, s.slug]));
      const remoteEntries = (profile.adheredShopIds || []).flatMap((id) => {
        const slug = slugMap.get(id);
        return slug ? [id, slug] : [id];
      });
      if (remoteEntries.length > 0) {
        setClientMemberShopSlugs((prev) => {
          const next = Array.from(new Set([...prev, ...remoteEntries]));
          saveClientShopSlugs(membershipKey, next);
          return next;
        });
      }
      if (profile.preferredShopId) {
        setActiveShopKey((prev) => prev || profile.preferredShopId);
      }
    });
    return () => {
      active = false;
    };
  }, [user, registeredShops, membershipKey]);

  const activeShop = useMemo<BarbershopProfile>(() => {
    const matched = registeredShops.find(
      (s) => s.shopId === activeShopKey || s.slug === activeShopKey,
    );
    if (matched) return matched;
    return (
      registeredShops[0] || {
        shopId: DEFAULT_SHOP_ID,
        shopName: clinicSettings.clinicName || 'Barbershopstyle',
        slug: primaryShopSlug,
        tagline: clinicSettings.tagline,
        address: clinicSettings.address,
        city: clinicSettings.city,
        openingHours: clinicSettings.openingHours,
        receptionWhatsapp: clinicSettings.receptionWhatsapp,
        whatsappDefaultMessage: clinicSettings.whatsappDefaultMessage,
        paymentInstructions: clinicSettings.telemedicineInstructions,
        pixKey: legacyRegionalConfig.pixKey,
        regionMode: legacyRegionalConfig.mode,
        pricesBRL: legacyRegionalConfig.pricesBRL,
        pricesUSD: legacyRegionalConfig.pricesUSD,
        active: true,
        barbers: professionals,
      }
    );
  }, [
    registeredShops,
    activeShopKey,
    clinicSettings,
    primaryShopSlug,
    legacyRegionalConfig,
    professionals,
  ]);

  // Per-shop regional config & settings for the Client Portal
  const activeRegionalConfig = useMemo(
    () => barbershopToRegionalConfig(activeShop),
    [activeShop],
  );
  const activeShopClinicSettings = useMemo(
    () => barbershopToClinicSettings(activeShop, clinicSettings),
    [activeShop, clinicSettings],
  );

  // Tenant shop strictly assigned to the authenticated Staff/Barber in ProfessionalDashboard
  const staffShop = useMemo<BarbershopProfile>(() => {
    const assignedId = staffMember?.shopId || DEFAULT_SHOP_ID;
    return (
      registeredShops.find((s) => s.shopId === assignedId) ||
      registeredShops.find((s) => s.shopId === DEFAULT_SHOP_ID) ||
      activeShop
    );
  }, [registeredShops, staffMember?.shopId, activeShop]);

  const staffRegionalConfig = useMemo(() => barbershopToRegionalConfig(staffShop), [staffShop]);
  const staffClinicSettings = useMemo(
    () => barbershopToClinicSettings(staffShop, clinicSettings),
    [staffShop, clinicSettings],
  );

  const regionalConfigForView =
    view === 'staff-dashboard' ? staffRegionalConfig : activeRegionalConfig;
  const effectiveRegion = useMemo(
    () => resolveEffectiveRegion(regionalConfigForView, detectedRegion),
    [regionalConfigForView, detectedRegion],
  );
  const currency = useMemo(() => regionToCurrency(effectiveRegion), [effectiveRegion]);
  const [manualLang, setManualLang] = useState<AppLanguage | null>(null);
  const lang: AppLanguage = manualLang || regionToLanguage(effectiveRegion);

  const handleConfirmShopAdherence = useCallback(
    (shopSlugOrId: string) => {
      const matched = registeredShops.find(
        (s) => s.shopId === shopSlugOrId || s.slug === shopSlugOrId,
      );
      const targetShopId = matched?.shopId || shopSlugOrId;
      const targetSlug = matched?.slug || shopSlugOrId;
      const next = Array.from(new Set([...clientMemberShopSlugs, targetShopId, targetSlug]));
      setClientMemberShopSlugs(next);
      saveClientShopSlugs(membershipKey, next);
      setActiveShopKey(targetShopId);
      try {
        window.localStorage.setItem('barbershopstyle_active_shop_id', targetShopId);
        window.localStorage.setItem('barbershopstyle_active_shop', targetSlug);
      } catch {
        // Ignore storage error
      }
      if (user) {
        const shopIds = next
          .map((key) => registeredShops.find((s) => s.shopId === key || s.slug === key)?.shopId)
          .filter((id): id is string => Boolean(id));
        const preferredShopId = matched?.shopId || DEFAULT_SHOP_ID;
        void saveClientProfile(user.uid, preferredShopId, [...shopIds, preferredShopId]);
      }
    },
    [clientMemberShopSlugs, membershipKey, registeredShops, user],
  );

  const handleJoinShopByName = useCallback(
    (rawShopName: string) => {
      const trimmed = rawShopName.trim();
      if (!trimmed) return;
      const slug = normalizeShopSlug(trimmed);
      const matched = registeredShops.find(
        (s) =>
          s.slug === slug ||
          s.shopId === trimmed ||
          s.shopName.toLowerCase() === trimmed.toLowerCase(),
      );
      const targetKey = matched ? matched.shopId : primaryShop?.shopId || primaryShopSlug;
      handleConfirmShopAdherence(targetKey);
    },
    [registeredShops, primaryShop?.shopId, primaryShopSlug, handleConfirmShopAdherence],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Initialize Capacitor native mobile shell & 1-hour reminder tap handler
  useEffect(() => {
    void initNativeMobileShell(({ appointmentId }) => {
      if (appointmentId && !STANDALONE_ADMIN_MODE) {
        setPendingConfirmAppointmentId(appointmentId);
        setView('patient');
      }
    });
  }, []);

  const localizedServices = useMemo(
    () => getLocalizedServices(lang, currency, regionalConfigForView),
    [lang, currency, regionalConfigForView],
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
      const [settings, shops, profs] = await Promise.all([
        fetchClinicSettings().catch(() => null),
        fetchActiveBarbershops().catch(() => []),
        fetchActiveProfessionals().catch(() => []),
      ]);
      if (settings) {
        setClinicSettings(settings);
        setClinicInitialized(true);
      }
      if (shops.length > 0) {
        setBarbershops(shops);
        setClinicInitialized(true);
      }
      if (profs.length > 0 || !IS_DEMO_MODE) {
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
      const confirmId = getConfirmParamFromLocation();
      if (confirmId) {
        setPendingConfirmAppointmentId(confirmId);
      }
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
          setView((prev) =>
            prev === 'staff-login' || isOperatorRouteRequested() ? 'staff-dashboard' : prev,
          );
        }
      } catch {
        setStaffMember(null);
      }
    });
    return unsub;
  }, [refreshPublicCatalog]);

  const handleSignInWithGoogle = useCallback(async (): Promise<User | null> => {
    if (isNativePlatform()) {
      notify(
        tr(
          lang,
          'En Android APK te recomendamos iniciar sesión con Correo y Contraseña para mayor estabilidad.',
          'No APK Android, recomendamos entrar com E-mail e Senha para maior estabilidade.',
        ),
        'error',
      );
      return null;
    }
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        notify(
          tr(
            lang,
            'No fue posible autenticar con Google. Inténtalo nuevamente o usa Correo y Contraseña.',
            'Não foi possível autenticar com o Google. Tente novamente ou use E-mail e Senha.',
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
    setView('staff-login');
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
    void refreshPublicCatalog();
  };

  const handleBarbershopsUpdated = (updatedShops: Barbershop[]) => {
    setBarbershops(updatedShops);
    void refreshPublicCatalog();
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
            barbershops={barbershops}
            regionalConfig={legacyRegionalConfig}
            detectedRegion={detectedRegion}
            region={effectiveRegion}
            lang={lang}
            onChangeLang={setManualLang}
            onSignInGoogle={handleSignInWithGoogle}
            onSignOut={handleSignOut}
            onSettingsUpdated={handleSettingsUpdated}
            onBarbershopsUpdated={handleBarbershopsUpdated}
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
          clinicSettings={activeShopClinicSettings}
          registeredShops={registeredShops}
          activeShop={activeShop}
          clientMemberShopSlugs={clientMemberShopSlugs}
          pixKey={activeShop.pixKey || activeRegionalConfig.pixKey}
          professionals={activeShop.barbers}
          services={localizedServices}
          lang={lang}
          region={effectiveRegion}
          currency={currency}
          pendingConfirmAppointmentId={pendingConfirmAppointmentId}
          onClearPendingConfirm={() => {
            setPendingConfirmAppointmentId(null);
            if (window.location.search.includes('confirm=')) {
              window.history.replaceState(null, '', window.location.pathname + window.location.hash);
            }
          }}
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
          clinicSettings={activeShopClinicSettings}
          registeredShops={registeredShops}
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
            isMasterAdmin={isMasterAdmin}
            activeShop={staffShop}
            barbershops={barbershops}
            clinicSettings={staffClinicSettings}
            services={localizedServices}
            regionalConfig={staffRegionalConfig}
            detectedRegion={detectedRegion}
            region={effectiveRegion}
            currency={currency}
            lang={lang}
            onChangeLang={setManualLang}
            onSettingsUpdated={handleSettingsUpdated}
            onBarbershopSaved={() => void refreshPublicCatalog()}
            onProfessionalsUpdated={() => void refreshPublicCatalog()}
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
      <BarbershopstyleApp />
    </ErrorBoundary>
  );
}
