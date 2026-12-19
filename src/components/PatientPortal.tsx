import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Globe,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  MessageCircle,
  Printer,
  Scissors,
  ShieldCheck,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import { DEFAULT_CLINIC_SETTINGS, HERO_BARBERSHOP_IMAGE } from '../data/defaults';
import {
  cancelAppointmentAtomic,
  confirmClientAttendance1h,
  createAppointmentAtomic,
  fetchReservedSlotsForDate,
  submitClientPaymentProof,
  subscribePatientAppointments,
} from '../services/clinicService';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  isAppointmentPendingPayment,
  isAttendanceConfirmed,
  LIMITS,
  type Appointment,
  type BarberService,
  type BarbershopProfile,
  type ClinicSettings,
  type CurrencyCode,
  type Professional,
  type RegionCode,
} from '../types/clinic';
import {
  buildHalfHourSlots,
  buildPatientConfirmationMessage,
  buildWhatsAppUrl,
  calculateDepositBreakdown,
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getMinutesUntilAppointment,
  getOccupiedSlotsForTime,
  getRequiredSlotsCount,
  getUpcomingDates,
  isAppointmentWithinReminderWindow,
  isStartSlotAvailable,
} from '../utils/crypto';
import {
  getDefaultPaymentInstructions,
  getPaymentMethodsForRegion,
  getRegionDisplayLabel,
  getStatusLabel,
  tr,
  type AppLanguage,
} from '../utils/i18n';
import { AvatarImage } from './AvatarImage';
import { ClinicalDocumentModal } from './ClinicalDocumentModal';
import { BarbershopLogo } from './MedicareLogo';
import { PatientAuthModal } from './PatientAuthModal';

type ClientTab = 'inicio' | 'servicios' | 'agendar' | 'painel';

interface PatientPortalProps {
  user: User | null;
  authReady: boolean;
  canOpenDoctorArea: boolean;
  clinicSettings: ClinicSettings;
  registeredShops: BarbershopProfile[];
  activeShop: BarbershopProfile;
  clientMemberShopSlugs: string[];
  pixKey: string;
  professionals: Professional[];
  services: BarberService[];
  lang: AppLanguage;
  region: RegionCode;
  currency: CurrencyCode;
  onChangeLang: (lang: AppLanguage) => void;
  onConfirmShopAdherence: (shopSlug: string) => void;
  onJoinShopByName: (shopName: string) => void;
  onSignInGoogle: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  onOpenDoctorArea: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function PatientPortal({
  user,
  authReady,
  canOpenDoctorArea,
  clinicSettings,
  registeredShops,
  activeShop,
  clientMemberShopSlugs,
  pixKey,
  professionals,
  services,
  lang,
  region,
  currency,
  onChangeLang,
  onConfirmShopAdherence,
  onJoinShopByName,
  onSignInGoogle,
  onSignOut,
  onOpenDoctorArea,
  onNotify,
}: PatientPortalProps) {
  const [activeTab, setActiveTab] = useState<ClientTab>('inicio');
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'reset' | null>(null);
  const [serviceCategory, setServiceCategory] = useState<'all' | BarberService['category']>('all');
  const [pendingAdherenceShop, setPendingAdherenceShop] = useState<BarbershopProfile | null>(null);
  const [showShopSwitcherModal, setShowShopSwitcherModal] = useState(false);
  const [customShopInput, setCustomShopInput] = useState('');
  const [confirmingAttendanceId, setConfirmingAttendanceId] = useState<string | null>(null);
  const [barberReservedMap, setBarberReservedMap] = useState<Record<string, string[]>>({});

  const paymentMethods = useMemo(
    () => getPaymentMethodsForRegion(region, lang),
    [region, lang],
  );

  // Booking wizard state
  const upcomingDates = useMemo(() => getUpcomingDates(14, lang), [lang]);
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    services[2]?.id || services[0]?.id || 'svc_combo_corte_barba',
  );
  const [selectedProfId, setSelectedProfId] = useState<string>(professionals[0]?.id || '');
  const [selectedDate, setSelectedDate] = useState<string>(upcomingDates[0]?.iso || '');
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [reservedSlots, setReservedSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Client contact & payment proof state
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>(() => paymentMethods[0] || '');
  const [paymentReference, setPaymentReference] = useState('');
  const [clientNotes, setClientNotes] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [createdAppointment, setCreatedAppointment] = useState<Appointment | null>(null);

  // Client appointments stream
  const [myAppointments, setMyAppointments] = useState<Appointment[]>([]);
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const [proofModalAppt, setProofModalAppt] = useState<Appointment | null>(null);
  const [proofRefDraft, setProofRefDraft] = useState('');
  const [proofMethodDraft, setProofMethodDraft] = useState(() => paymentMethods[0] || '');
  const [savingProof, setSavingProof] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [documentAppointment, setDocumentAppointment] = useState<Appointment | null>(null);

  useEffect(() => {
    if (paymentMethods.length > 0 && !paymentMethods.includes(paymentMethod)) {
      setPaymentMethod(paymentMethods[0]);
    }
    if (paymentMethods.length > 0 && !paymentMethods.includes(proofMethodDraft)) {
      setProofMethodDraft(paymentMethods[0]);
    }
  }, [paymentMethods, paymentMethod, proofMethodDraft]);

  const serviceCategories = useMemo(
    () =>
      [
        { id: 'all', label: tr(lang, 'Todos', 'Todos') },
        { id: 'corte', label: tr(lang, 'Cortes', 'Cortes') },
        { id: 'barba', label: 'Barba' },
        { id: 'combo', label: 'Combos' },
        { id: 'acabado', label: tr(lang, 'Acabados', 'Acabamentos') },
      ] as const,
    [lang],
  );

  const activeBarbers = useMemo(
    () => professionals.filter((p) => p.active),
    [professionals],
  );
  const hasMultipleBarbers = activeBarbers.length > 1;

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || services[0],
    [services, selectedServiceId],
  );

  const requiredSlots = useMemo(() => getRequiredSlotsCount(selectedService), [selectedService]);

  const selectedPricing = useMemo(
    () => calculateDepositBreakdown(selectedService?.price || 0),
    [selectedService?.price],
  );

  const selectedProf = useMemo(
    () => activeBarbers.find((p) => p.id === selectedProfId) || activeBarbers[0],
    [activeBarbers, selectedProfId],
  );

  const availableSlots = useMemo(
    () => buildHalfHourSlots(clinicSettings.openingHours),
    [clinicSettings.openingHours],
  );

  const filteredServices = useMemo(
    () =>
      serviceCategory === 'all'
        ? services
        : services.filter((s) => s.category === serviceCategory),
    [services, serviceCategory],
  );

  const paymentInstructions = useMemo(() => {
    const raw = (clinicSettings.telemedicineInstructions || '').trim();
    const isStockDefault =
      !raw || raw === DEFAULT_CLINIC_SETTINGS.telemedicineInstructions.trim();
    return isStockDefault ? getDefaultPaymentInstructions(region, lang) : raw;
  }, [clinicSettings.telemedicineInstructions, region, lang]);

  useEffect(() => {
    if (activeBarbers.length > 0 && !activeBarbers.some((p) => p.id === selectedProfId)) {
      setSelectedProfId(activeBarbers[0].id);
      setSelectedTime('');
    }
  }, [activeBarbers, selectedProfId]);

  useEffect(() => {
    if (user) {
      if (user.displayName) setClientName((prev) => prev || user.displayName || '');
      if (user.email) setClientEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  useEffect(() => {
    if (!selectedDate || activeBarbers.length === 0) return;
    if (!user) {
      setReservedSlots([]);
      setBarberReservedMap({});
      return;
    }
    let active = true;
    setLoadingSlots(true);
    Promise.all(
      activeBarbers.map(async (b) => {
        try {
          const taken = await fetchReservedSlotsForDate(b.id, selectedDate);
          return [b.id, taken] as const;
        } catch {
          return [b.id, [] as string[]] as const;
        }
      }),
    )
      .then((entries) => {
        if (!active) return;
        const map: Record<string, string[]> = {};
        for (const [id, list] of entries) {
          map[id] = list;
        }
        setBarberReservedMap(map);
        const currentTaken = selectedProf ? map[selectedProf.id] || [] : [];
        setReservedSlots(currentTaken);
        if (
          selectedTime &&
          !isStartSlotAvailable(selectedTime, requiredSlots, availableSlots, currentTaken)
        ) {
          setSelectedTime('');
        }
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [activeBarbers, selectedProf?.id, selectedDate, user?.uid, requiredSlots, availableSlots]);

  const handleRequestSelectShop = (shop: BarbershopProfile) => {
    setShowShopSwitcherModal(false);
    if (shop.slug === activeShop.slug) return;
    if (clientMemberShopSlugs.includes(shop.slug)) {
      onConfirmShopAdherence(shop.slug);
      onNotify(
        tr(lang, `Cambiaste a ${shop.shopName}.`, `Alterado para ${shop.shopName}.`),
      );
    } else {
      setPendingAdherenceShop(shop);
    }
  };

  const handleCopyPix = async () => {
    if (!pixKey) return;
    try {
      await navigator.clipboard.writeText(pixKey);
      onNotify(
        tr(lang, `Clave PIX copiada: ${pixKey}`, `Chave PIX copiada: ${pixKey}`),
      );
    } catch {
      onNotify(
        tr(lang, 'Copia la clave PIX manualmente.', 'Copie a chave PIX manualmente.'),
        'error',
      );
    }
  };

  const handleConfirmAttendance = async (appt: Appointment) => {
    setConfirmingAttendanceId(appt.id);
    try {
      await confirmClientAttendance1h(appt);
      onNotify(
        tr(
          lang,
          `Asistencia confirmada para tu cita ${appt.protocol}. ¡Te esperamos!`,
          `Presença confirmada para seu horário ${appt.protocol}. Esperamos você!`,
        ),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible confirmar la asistencia ahora.',
          'Não foi possível confirmar a presença agora.',
        ),
        'error',
      );
    } finally {
      setConfirmingAttendanceId(null);
    }
  };

  useEffect(() => {
    if (!authReady || !user) {
      setMyAppointments([]);
      return;
    }
    setLoadingAppointments(true);
    const unsub = subscribePatientAppointments(
      user.uid,
      (items) => {
        setMyAppointments(items);
        setLoadingAppointments(false);
      },
      () => {
        setLoadingAppointments(false);
      },
    );
    return unsub;
  }, [authReady, user?.uid]);

  const upcomingAppointments = useMemo(
    () =>
      myAppointments
        .filter((a) => a.status !== 'cancelled' && a.status !== 'completed')
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
    [myAppointments],
  );

  // Appointments requiring 1-hour client attendance confirmation
  const remindersNeedingConfirm = useMemo(
    () =>
      upcomingAppointments.filter(
        (a) =>
          a.status === 'in_progress' &&
          !isAttendanceConfirmed(a) &&
          (isAppointmentWithinReminderWindow(a.date, a.time) || Boolean(a.reminderSentAt)),
      ),
    [upcomingAppointments],
  );

  const showBarberGateLink = !user || canOpenDoctorArea;

  const handleContinueBooking = (serviceId?: string, profId?: string) => {
    if (serviceId) setSelectedServiceId(serviceId);
    if (profId) {
      setSelectedProfId(profId);
      setSelectedTime('');
    }
    setCreatedAppointment(null);
    setActiveTab('agendar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProf || !selectedService) return;

    if (!user) {
      setAuthModalMode('login');
      onNotify(
        tr(
          lang,
          'Inicia sesión o crea tu cuenta para reservar tu cita.',
          'Entre ou crie sua conta para agendar seu horário.',
        ),
      );
      return;
    }

    if (!selectedDate || !selectedTime) {
      onNotify(
        tr(
          lang,
          'Selecciona una fecha y un horario disponibles.',
          'Selecione uma data e um horário disponíveis.',
        ),
        'error',
      );
      return;
    }
    if (clientName.trim().length < 2 || clientWhatsapp.replace(/\D/g, '').length < 8) {
      onNotify(
        tr(
          lang,
          'Ingresa tu nombre completo y un número de WhatsApp válido.',
          'Informe seu nome completo e um número de WhatsApp válido.',
        ),
        'error',
      );
      return;
    }
    if (!acceptedPolicy) {
      onNotify(
        tr(
          lang,
          'Confirma que conoces la reserva del 15% y el saldo del 85% en el local.',
          'Confirme que está ciente da reserva de 15% e do saldo de 85% na barbearia.',
        ),
        'error',
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await createAppointmentAtomic({
        patientUid: user.uid,
        patientName: clientName,
        patientEmail: clientEmail || user.email || '',
        patientWhatsapp: clientWhatsapp,
        professional: selectedProf,
        service: selectedService,
        currency,
        shopName: activeShop.shopName,
        date: selectedDate,
        time: selectedTime,
        paymentMethod,
        paymentReference,
        clientNotes,
      });

      const occupied = getOccupiedSlotsForTime(selectedTime, requiredSlots);
      setCreatedAppointment(created);
      setReservedSlots((prev) => Array.from(new Set([...prev, ...occupied])));
      setBarberReservedMap((prev) => ({
        ...prev,
        [selectedProf.id]: Array.from(new Set([...(prev[selectedProf.id] || []), ...occupied])),
      }));
      setSelectedTime('');
      setPaymentReference('');
      setClientNotes('');
      onNotify(
        tr(
          lang,
          `Reserva ${created.protocol} registrada como Pendiente de pago (15%). Envía tu comprobante para confirmar.`,
          `Reserva ${created.protocol} registrada como Pendente de pagamento (15%). Envie seu comprovante para confirmar.`,
        ),
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : tr(lang, 'No fue posible completar la reserva.', 'Não foi possível concluir a reserva.'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proofModalAppt) return;
    if (proofRefDraft.trim().length < 3) {
      onNotify(
        tr(
          lang,
          'Ingresa el número de referencia o comprobante del pago del 15%.',
          'Informe o código ou referência do comprovante de 15%.',
        ),
        'error',
      );
      return;
    }
    setSavingProof(true);
    try {
      await submitClientPaymentProof(proofModalAppt, proofRefDraft, proofMethodDraft);
      setProofModalAppt(null);
      setProofRefDraft('');
      onNotify(
        tr(
          lang,
          'Comprobante registrado. El barbero lo validará para confirmar tu cita.',
          'Comprovante registrado. O barbeiro validará para confirmar seu horário.',
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible registrar el comprobante.', 'Não foi possível registrar o comprovante.'),
        'error',
      );
    } finally {
      setSavingProof(false);
    }
  };

  const handleCancelAppointment = async (appt: Appointment) => {
    setCancellingId(appt.id);
    try {
      await cancelAppointmentAtomic(appt);
      setConfirmCancelId(null);
      onNotify(
        tr(lang, `Reserva ${appt.protocol} cancelada.`, `Reserva ${appt.protocol} cancelada.`),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible cancelar la reserva.', 'Não foi possível cancelar a reserva.'),
        'error',
      );
    } finally {
      setCancellingId(null);
    }
  };

  const userFirstName = (user?.displayName || user?.email?.split('@')[0] || 'Cliente').split(
    ' ',
  )[0];
  const userInitials = userFirstName.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-[#F6F8FC] text-[#0F1D3A] flex flex-col pb-20 md:pb-0">
      {/* Top Bar with Official Barber-Pole Hairline Stripe */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-15 md:h-[68px] flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('inicio')}
            className="cursor-pointer flex items-center whitespace-nowrap shrink-0"
          >
            <BarbershopLogo />
          </button>

          {/* Comfortable Dynamic Tab Rail */}
          <nav
            role="tablist"
            aria-label={tr(
              lang,
              'Navegación del portal de clientes',
              'Navegação do portal de clientes',
            )}
            className="hidden md:flex items-center gap-1.5 p-1 rounded-2xl bg-[#EEF3FA]/80 border border-slate-200/80"
          >
            {(
              [
                { id: 'inicio' as const, label: tr(lang, 'Inicio', 'Início'), icon: Home },
                { id: 'servicios' as const, label: tr(lang, 'Servicios', 'Serviços'), icon: Scissors },
                { id: 'agendar' as const, label: tr(lang, 'Reservar', 'Agendar'), icon: Calendar },
                {
                  id: 'painel' as const,
                  label: tr(lang, 'Mis Citas', 'Meus Horários'),
                  icon: CalendarCheck,
                  count: myAppointments.filter((a) => a.status !== 'cancelled').length,
                },
              ]
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#132B54] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF6B78]' : 'text-slate-400'}`}
                  />
                  <span>{item.label}</span>
                  {'count' in item && typeof item.count === 'number' && item.count > 0 && (
                    <span
                      className={`text-[11px] font-mono font-bold tabular-nums ${
                        active ? 'text-blue-200' : 'text-[#C82333]'
                      }`}
                    >
                      ({item.count})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {/* Compact PT / ES Language Switch */}
            <div
              role="group"
              aria-label={tr(lang, 'Seleccionar idioma', 'Selecionar idioma')}
              className="inline-flex p-0.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] font-bold"
            >
              <button
                type="button"
                onClick={() => onChangeLang('pt-BR')}
                className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                  lang === 'pt-BR' ? 'bg-[#132B54] text-white' : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                PT
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('es-VE')}
                className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                  lang === 'es-VE' ? 'bg-[#132B54] text-white' : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                ES
              </button>
            </div>

            {canOpenDoctorArea && (
              <button
                type="button"
                onClick={onOpenDoctorArea}
                className="min-h-[40px] px-3 text-xs font-semibold text-[#0F1D3A] bg-red-50 hover:bg-red-100 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr(lang, 'Panel Barbero', 'Painel Barbeiro')}
              </button>
            )}

            {user ? (
              <button
                type="button"
                onClick={() => setActiveTab('painel')}
                className="min-h-[40px] pl-1.5 pr-3 py-1 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="w-7 h-7 rounded-lg bg-[#C82333] text-white flex items-center justify-center text-xs font-bold">
                  {userInitials}
                </span>
                <span className="hidden sm:inline max-w-[110px] truncate">{userFirstName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalMode('login')}
                className="min-h-[40px] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#132B54] hover:bg-[#1B3B73] rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr(lang, 'Mi Cuenta', 'Minha Conta')}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Active Barbershop Tenant Bar */}
      <div className="bg-[#132B54] text-white border-b border-[#0E2144]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-3.5 h-3.5 text-[#FF6B78] shrink-0" />
            <span className="text-blue-200">{tr(lang, 'Barbería:', 'Barbearia:')}</span>
            <strong className="font-bold text-white truncate">{activeShop.shopName}</strong>
            {pixKey && (
              <button
                type="button"
                onClick={() => void handleCopyPix()}
                className="hidden sm:inline-flex items-center gap-1 ml-2 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-mono text-blue-100 cursor-pointer"
                title={tr(lang, 'Copiar clave PIX', 'Copiar chave PIX')}
              >
                <span>PIX: {pixKey}</span>
                <Copy className="w-3 h-3 text-[#FF6B78]" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowShopSwitcherModal(true)}
            className="text-[11px] font-semibold text-blue-100 hover:text-white underline underline-offset-2 whitespace-nowrap cursor-pointer"
          >
            {registeredShops.length > 1
              ? tr(
                  lang,
                  `Cambiar de barbería (${registeredShops.length})`,
                  `Trocar de barbearia (${registeredShops.length})`,
                )
              : tr(lang, 'Indicar otra barbería', 'Informar outra barbearia')}
          </button>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6">
        {/* 1-Hour Advance Attendance Confirmation Alert Banner */}
        {remindersNeedingConfirm.length > 0 && (
          <div
            role="alert"
            className="rounded-2xl bg-red-50 border-2 border-[#C82333] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
          >
            {(() => {
              const nextAppt = remindersNeedingConfirm[0];
              const pr = extractServicePricing(nextAppt, currency, activeShop.shopName);
              const mins = getMinutesUntilAppointment(nextAppt.date, nextAppt.time);
              return (
                <>
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[#C82333] text-white flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5" />
                    </span>
                    <div className="space-y-0.5 text-xs">
                      <p className="font-bold text-sm text-[#991B1B]">
                        {tr(
                          lang,
                          'Recordatorio 1 hora antes · Confirma tu asistencia',
                          'Lembrete 1 hora antes · Confirme sua presença',
                        )}
                      </p>
                      <p className="text-[#0F1D3A] font-medium">
                        {pr.serviceName} · {formatDatePtBr(nextAppt.date)}{' '}
                        <strong className="font-mono">
                          {formatSlotRangeLabel(nextAppt.time, pr.slotsRequired)}
                        </strong>
                        {mins > 0 && mins <= 75
                          ? tr(lang, ` (en ~${mins} min)`, ` (em ~${mins} min)`)
                          : ''}
                      </p>
                      <p className="text-red-800/90">
                        {tr(
                          lang,
                          'Recuerda: la no comparecencia al horario marcado pierde el valor del 15% pagado.',
                          'Lembre-se: o não comparecimento ao horário marcado perde o valor de 15% pago.',
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={confirmingAttendanceId === nextAppt.id}
                    onClick={() => void handleConfirmAttendance(nextAppt)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {confirmingAttendanceId === nextAppt.id
                      ? tr(lang, 'Confirmando...', 'Confirmando...')
                      : tr(lang, 'Confirmar asistencia ahora', 'Confirmar presença agora')}
                  </button>
                </>
              );
            })()}
          </div>
        )}

        {/* ==================== TAB 1: INICIO ==================== */}
        {activeTab === 'inicio' && (
          <div key="tab-inicio" className="space-y-8 tab-panel-enter">
            {/* Hero Split: Editorial Studio Showcase + Live 15% Quick Booking Card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <section className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col justify-between">
                <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between gap-6">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                    <div className="sm:col-span-7 space-y-3.5">
                      <p className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span>{tr(lang, 'Portal de Clientes', 'Portal de Clientes')}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-[#C82333]">
                          <Globe className="w-3.5 h-3.5" />
                          {getRegionDisplayLabel(region, lang)}
                        </span>
                      </p>
                      <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#0F1D3A] leading-tight text-balance">
                        {tr(
                          lang,
                          'Tu corte y barba reservados al instante, sin filas',
                          'Seu corte e barba agendados na hora, sem filas',
                        )}
                      </h1>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {tr(
                          lang,
                          'Elige tu servicio, barbero y horario. Confirmas tu silla con solo el ',
                          'Escolha seu serviço, barbeiro e horário. Você garante sua cadeira com apenas ',
                        )}
                        <strong className="text-[#0F1D3A]">
                          {tr(lang, '15% de reserva', '15% de reserva')}
                        </strong>
                        {tr(lang, ' y abonas el ', ' e paga os ')}
                        <strong className="text-[#0F1D3A]">
                          {tr(lang, '85% restante', '85% restantes')}
                        </strong>
                        {tr(lang, ' en la barbería.', ' na barbearia.')}
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleContinueBooking()}
                          className="min-h-[46px] px-5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer active:scale-[0.98]"
                        >
                          {tr(lang, 'Reservar mi cita', 'Agendar meu horário')}
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('servicios')}
                          className="min-h-[46px] px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#132B54] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {tr(lang, 'Ver carta de servicios', 'Ver tabela de serviços')}
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-5">
                      <div className="aspect-[4/3] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                        <img
                          src={HERO_BARBERSHOP_IMAGE}
                          alt={tr(
                            lang,
                            'Interior de Barbershopstyle con sillas de cuero y espejos de bronce',
                            'Interior da Barbershopstyle com cadeiras de couro e espelhos de bronze',
                          )}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Clean Editorial Steps Strip (Zero Pills) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-slate-100">
                    <div>
                      <p className="text-xs font-bold text-[#0F1D3A]">
                        {tr(lang, '01. Elige servicio y silla', '01. Escolha serviço e cadeira')}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'Corte, barba o combo con duración y precio exacto.',
                          'Corte, barba ou combo com duração e valor exatos.',
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#C82333]">
                        {tr(lang, '02. Confirma con 15%', '02. Confirme com 15%')}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'Envía tu comprobante por WhatsApp para validar la reserva.',
                          'Envie o comprovante pelo WhatsApp para validar seu horário.',
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#0F1D3A]">
                        {tr(lang, '03. Paga 85% en local', '03. Pague 85% no local')}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'Al terminar tu servicio abonas solo el saldo restante.',
                          'Ao finalizar o atendimento, pague apenas o saldo restante.',
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* Right Interactive Quick Booking Card with Real-Time 15%/85% Math */}
              <section className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-[#0F1D3A]">
                      {tr(lang, 'Reserva Rápida', 'Agendamento Rápido')}
                    </h2>
                    <span className="text-xs text-slate-500 font-medium">
                      {tr(lang, '1 Servicio · 2 Horario · 3 15%', '1 Serviço · 2 Horário · 3 15%')}
                    </span>
                  </div>

                  {/* Service Selector */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="quick-service-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {tr(lang, 'Servicio', 'Serviço')}
                    </label>
                    <select
                      id="quick-service-select"
                      value={selectedService?.id || ''}
                      onChange={(e) => setSelectedServiceId(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 text-sm font-medium border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
                    >
                      {services.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {svc.name} · {svc.durationMin} min · {formatCurrency(svc.price, currency)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Conditional Barber Selector (hidden if barbershop has only 1 active barber) */}
                  {hasMultipleBarbers && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700">
                        {tr(lang, 'Elige tu barbero (disponibilidad)', 'Escolha seu barbeiro (disponibilidade)')}
                      </p>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {activeBarbers.map((prof) => {
                          const active = selectedProf?.id === prof.id;
                          const profTaken = barberReservedMap[prof.id] || [];
                          const freeCount = availableSlots.filter((s) =>
                            isStartSlotAvailable(s, requiredSlots, availableSlots, profTaken),
                          ).length;
                          return (
                            <button
                              key={prof.id}
                              type="button"
                              onClick={() => {
                                setSelectedProfId(prof.id);
                                setSelectedTime('');
                              }}
                              className={`min-w-[185px] p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors shrink-0 cursor-pointer ${
                                active
                                  ? 'border-[#C82333] bg-red-50/60'
                                  : 'border-slate-200 hover:border-slate-300 bg-white'
                              }`}
                            >
                              <AvatarImage
                                src={prof.avatarUrl}
                                alt={prof.name}
                                fallbackLabel={prof.name}
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#0F1D3A] truncate">
                                  {prof.name}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate font-mono">
                                  {freeCount} {tr(lang, 'libres', 'livres')}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Date Scroller */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        {tr(lang, 'Fecha y horario', 'Data e horário')}
                      </p>
                      {requiredSlots === 2 && (
                        <span className="text-[11px] font-semibold text-[#C82333]">
                          {tr(lang, 'Combo = 2 bloques (60 min)', 'Combo = 2 blocos (60 min)')}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {upcomingDates.slice(0, 7).map((d) => {
                        const active = selectedDate === d.iso;
                        return (
                          <button
                            key={d.iso}
                            type="button"
                            onClick={() => {
                              setSelectedDate(d.iso);
                              setSelectedTime('');
                            }}
                            className={`min-w-[54px] min-h-[54px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center transition-colors shrink-0 cursor-pointer ${
                              active
                                ? 'bg-[#132B54] border-[#132B54] text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-[#C82333]'
                            }`}
                          >
                            <span className="text-[10px] font-medium opacity-80">{d.weekday}</span>
                            <span className="text-sm font-bold font-mono tabular-nums">
                              {d.dayNum}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 pt-1 max-h-[188px] overflow-y-auto pr-1">
                      {availableSlots.map((slot) => {
                        const canBook = isStartSlotAvailable(
                          slot,
                          requiredSlots,
                          availableSlots,
                          reservedSlots,
                        );
                        const active = selectedTime === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={!canBook}
                            onClick={() => setSelectedTime(slot)}
                            className={`min-h-[38px] rounded-xl text-xs font-mono font-semibold tabular-nums border transition-colors cursor-pointer ${
                              !canBook
                                ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                                : active
                                  ? 'bg-[#C82333] text-white border-[#C82333]'
                                  : 'bg-white text-[#132B54] border-slate-200 hover:border-[#C82333]'
                            }`}
                          >
                            {slot}
                          </button>
                        );
                      })}
                    </div>
                    {selectedTime && requiredSlots === 2 && (
                      <p className="text-[11px] font-mono text-[#132B54] font-semibold">
                        {tr(lang, 'Bloque reservado:', 'Bloco reservado:')}{' '}
                        {formatSlotRangeLabel(selectedTime, 2)}
                      </p>
                    )}
                  </div>

                  {/* Live 15% / 85% Calculation Strip */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>
                        {tr(lang, 'Valor total', 'Valor total')} ({selectedService?.durationMin} min)
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#0F1D3A]">
                        {formatCurrency(selectedPricing.totalPrice, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-bold text-[#C82333]">
                      <span>
                        {tr(lang, 'Cuota de confirmación (15%)', 'Taxa de confirmação (15%)')}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(selectedPricing.deposit15, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700 pt-1 border-t border-slate-200/80">
                      <span>
                        {tr(lang, 'Saldo restante en local (85%)', 'Saldo restante no local (85%)')}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#0F1D3A]">
                        {formatCurrency(selectedPricing.balance85, currency)}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleContinueBooking()}
                  className="w-full min-h-[48px] px-5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98]"
                >
                  {tr(lang, 'Continuar reserva', 'Continuar agendamento')} ·{' '}
                  {formatCurrency(selectedPricing.deposit15, currency)} (15%)
                  <ArrowRight className="w-4 h-4" />
                </button>
              </section>
            </div>

            {/* Featured Services Menu */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#0F1D3A]">
                    {tr(lang, 'Servicios y Tarifas', 'Serviços e Valores')}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tr(
                      lang,
                      'Todos los servicios se reservan con el 15% y el 85% restante se paga en la barbería.',
                      'Todos os serviços são reservados com 15% e os 85% restantes são pagos na barbearia.',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('servicios')}
                  className="text-xs font-semibold text-[#C82333] hover:underline whitespace-nowrap cursor-pointer"
                >
                  {tr(lang, 'Ver todos →', 'Ver todos →')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {services.map((svc) => {
                  const breakdown = calculateDepositBreakdown(svc.price);
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => handleContinueBooking(svc.id)}
                      className="p-5 rounded-2xl bg-white border border-slate-200/90 hover:border-[#C82333] text-left flex flex-col justify-between gap-4 transition-colors cursor-pointer active:scale-[0.99]"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-sm font-bold text-[#0F1D3A]">{svc.name}</h3>
                          <span className="text-base font-bold font-mono tabular-nums text-[#0F1D3A] shrink-0">
                            {formatCurrency(breakdown.totalPrice, currency)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 leading-relaxed">{svc.description}</p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-slate-500">{svc.durationMin} min</span>
                        <span className="font-semibold text-[#C82333]">
                          15%: {formatCurrency(breakdown.deposit15, currency)} ·{' '}
                          {tr(lang, 'Local', 'Local')}:{' '}
                          {formatCurrency(breakdown.balance85, currency)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Barbers Team Strip (only displayed when barbershop has >1 active barber) */}
            {hasMultipleBarbers && (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-[#0F1D3A]">
                    {tr(lang, 'Nuestros Barberos', 'Nossos Barbeiros')}
                  </h2>
                  <span className="text-xs text-slate-500">{clinicSettings.address}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activeBarbers.map((prof) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => handleContinueBooking(undefined, prof.id)}
                      className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-[#C82333] text-left flex items-center gap-3.5 transition-colors cursor-pointer active:scale-[0.99]"
                    >
                      <AvatarImage
                        src={prof.avatarUrl}
                        alt={prof.name}
                        fallbackLabel={prof.name}
                        className="w-14 h-14 rounded-2xl object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#0F1D3A] truncate">{prof.name}</p>
                        <p className="text-xs text-[#C82333] font-medium truncate">
                          {prof.specialty}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1 font-mono truncate">
                          {prof.crm} · {availableSlots.length}{' '}
                          {tr(lang, 'horarios/día (c/ 30 min)', 'horários/dia (30 min)')}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ==================== TAB 2: SERVICIOS ==================== */}
        {activeTab === 'servicios' && (
          <div key="tab-servicios" className="space-y-6 tab-panel-enter">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-[#132B54]">
                  {tr(lang, 'Carta de Servicios', 'Tabela de Serviços')}
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  {tr(
                    lang,
                    'Selecciona un servicio para ver su desglose del 15% de confirmación y reservar tu horario.',
                    'Selecione um serviço para ver o cálculo de 15% de confirmação e agendar seu horário.',
                  )}
                </p>
              </div>
              <div
                role="tablist"
                aria-label={tr(lang, 'Categorías de servicios', 'Categorias de serviços')}
                className="flex items-center gap-1.5 p-1.5 bg-[#EEF3FA] border border-slate-200/80 rounded-2xl overflow-x-auto no-scrollbar max-w-full"
              >
                {serviceCategories.map((cat) => {
                  const catCount =
                    cat.id === 'all'
                      ? services.length
                      : services.filter((s) => s.category === cat.id).length;
                  const active = serviceCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => setServiceCategory(cat.id)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-[#132B54] text-white shadow-xs'
                          : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active ? 'text-[#FF858F]' : 'text-slate-400'
                        }`}
                      >
                        {catCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredServices.map((svc) => {
                const br = calculateDepositBreakdown(svc.price);
                return (
                  <div
                    key={svc.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="text-base font-bold text-[#0F1D3A]">{svc.name}</h2>
                        <span className="text-lg font-bold font-mono tabular-nums text-[#0F1D3A] shrink-0">
                          {formatCurrency(br.totalPrice, currency)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-mono">
                        {tr(lang, 'Duración estimada:', 'Duração estimada:')} {svc.durationMin} min
                      </p>
                      <p className="text-sm text-slate-600 leading-relaxed pt-1">
                        {svc.description}
                      </p>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-100">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-red-50/70 border border-red-200/70">
                          <span className="block text-[11px] text-[#991B1B]">
                            {tr(lang, 'Reserva (15%)', 'Reserva (15%)')}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#C82333] text-sm">
                            {formatCurrency(br.deposit15, currency)}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                          <span className="block text-[11px] text-slate-500">
                            {tr(lang, 'En local (85%)', 'No local (85%)')}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#0F1D3A] text-sm">
                            {formatCurrency(br.balance85, currency)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleContinueBooking(svc.id)}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {tr(lang, 'Reservar este servicio', 'Agendar este serviço')}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: RESERVAR (15% DEPOSIT FLOW) ==================== */}
        {activeTab === 'agendar' && (
          <div key="tab-agendar" className="max-w-4xl mx-auto tab-panel-enter">
            {createdAppointment ? (
              (() => {
                const createdPricing = extractServicePricing(createdAppointment, currency);
                const cur = createdPricing.currency;
                return (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="w-11 h-11 rounded-2xl bg-red-50 text-[#C82333] flex items-center justify-center shrink-0">
                          <Clock className="w-6 h-6" />
                        </span>
                        <div>
                          <h2 className="text-xl font-bold text-[#0F1D3A]">
                            {tr(lang, 'Reserva registrada', 'Reserva registrada')} ·{' '}
                            {getStatusLabel(createdAppointment.status, lang)}
                          </h2>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            {tr(
                              lang,
                              `Código ${createdAppointment.protocol} · Tu cita pasará a Confirmada cuando el barbero valide el pago del 15%.`,
                              `Código ${createdAppointment.protocol} · Seu horário passará para Confirmada quando o barbeiro validar o sinal de 15%.`,
                            )}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <p className="text-[11px] text-slate-500">
                          {tr(lang, 'Servicio', 'Serviço')}
                        </p>
                        <p className="text-sm font-bold text-[#0F1D3A] truncate mt-0.5">
                          {createdPricing.serviceName}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <p className="text-[11px] text-slate-500">
                          {tr(lang, 'Barbero', 'Barbeiro')}
                        </p>
                        <p className="text-sm font-bold text-[#0F1D3A] truncate mt-0.5">
                          {createdAppointment.professionalName}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <p className="text-[11px] text-slate-500">
                          {tr(lang, 'Fecha y hora', 'Data e hora')}
                        </p>
                        <p className="text-sm font-bold font-mono tabular-nums text-[#0F1D3A] mt-0.5">
                          {formatDatePtBr(createdAppointment.date)} ·{' '}
                          {formatSlotRangeLabel(createdAppointment.time, createdPricing.slotsRequired)}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-red-50 border border-red-200">
                        <p className="text-[11px] text-[#991B1B]">
                          {tr(lang, 'Reserva 15% / Local 85%', 'Reserva 15% / Local 85%')}
                        </p>
                        <p className="text-sm font-bold font-mono tabular-nums text-[#C82333] mt-0.5">
                          {formatCurrency(createdPricing.deposit15, cur)} /{' '}
                          {formatCurrency(createdPricing.balance85, cur)}
                        </p>
                      </div>
                    </div>

                    {pixKey && (
                      <div className="p-4 rounded-xl bg-[#EEF3FA] border border-blue-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs">
                          <span className="font-bold text-[#132B54] block">
                            {tr(lang, 'Clave PIX para pagar tu reserva (15%)', 'Chave PIX para pagar sua reserva (15%)')}
                          </span>
                          <code className="font-mono text-sm font-bold text-[#0F1D3A] select-all">
                            {pixKey}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyPix()}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {tr(lang, 'Copiar PIX', 'Copiar PIX')}
                        </button>
                      </div>
                    )}

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1">
                      <p className="font-bold text-[#0F1D3A]">
                        {tr(
                          lang,
                          'Instrucciones para confirmar el 15%',
                          'Instruções para confirmar os 15%',
                        )}
                      </p>
                      <p>{paymentInstructions}</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <a
                        href={buildWhatsAppUrl(
                          clinicSettings.receptionWhatsapp,
                          buildPatientConfirmationMessage(
                            createdAppointment,
                            clinicSettings.clinicName,
                            lang,
                            cur,
                          ),
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[48px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {tr(
                          lang,
                          'Enviar comprobante (15%) por WhatsApp',
                          'Enviar comprovante (15%) no WhatsApp',
                        )}
                      </a>
                      <button
                        type="button"
                        onClick={() => setDocumentAppointment(createdAppointment)}
                        className="min-h-[48px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        {tr(lang, 'Comprobante PDF', 'Comprovante PDF')}
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => setCreatedAppointment(null)}
                        className="text-xs font-semibold text-slate-600 hover:text-[#0F1D3A] cursor-pointer"
                      >
                        {tr(lang, 'Hacer otra reserva', 'Fazer outro agendamento')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('painel')}
                        className="text-xs font-semibold text-[#C82333] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Ir a Mis Citas →', 'Ir para Meus Horários →')}
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <form
                onSubmit={handleConfirmBooking}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-6"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-[#0F1D3A]">
                      {tr(lang, 'Reservar Cita en Barbería', 'Agendar Horário na Barbearia')}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tr(
                        lang,
                        'Selecciona tu servicio, barbero y horario. El sistema calcula automáticamente el 15% de confirmación.',
                        'Escolha serviço, barbeiro e horário. O sistema calcula automaticamente os 15% de confirmação.',
                      )}
                    </p>
                  </div>
                  {!user && (
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('login')}
                      className="min-h-[40px] px-3.5 rounded-xl bg-red-50 text-[#C82333] text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      {tr(lang, 'Ingresar', 'Entrar')}
                    </button>
                  )}
                </div>

                {/* Service & Conditional Barber Selector */}
                <div className={`grid grid-cols-1 ${hasMultipleBarbers ? 'md:grid-cols-2' : ''} gap-4`}>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {tr(lang, 'Servicio (duración y precio) *', 'Serviço (duração e valor) *')}
                    </label>
                    <select
                      value={selectedService?.id || ''}
                      onChange={(e) => {
                        setSelectedServiceId(e.target.value);
                        setSelectedTime('');
                      }}
                      className="w-full min-h-[46px] px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
                    >
                      {services.map((svc) => {
                        const sCount = getRequiredSlotsCount(svc);
                        return (
                          <option key={svc.id} value={svc.id}>
                            {svc.name} ({svc.durationMin} min{sCount === 2 ? ' · 2×30m' : ''}) —{' '}
                            {formatCurrency(svc.price, currency)}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {hasMultipleBarbers && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {tr(lang, 'Barbero profesional *', 'Barbeiro profissional *')}
                      </label>
                      <select
                        value={selectedProf?.id || ''}
                        onChange={(e) => {
                          setSelectedProfId(e.target.value);
                          setSelectedTime('');
                        }}
                        className="w-full min-h-[46px] px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
                      >
                        {activeBarbers.map((p) => {
                          const pTaken = barberReservedMap[p.id] || [];
                          const free = availableSlots.filter((s) =>
                            isStartSlotAvailable(s, requiredSlots, availableSlots, pTaken),
                          ).length;
                          return (
                            <option key={p.id} value={p.id}>
                              {p.name} — {free} {tr(lang, 'horarios libres', 'horários livres')} ({p.crm})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>

                {/* Date & Time Grid */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {tr(
                        lang,
                        'Selecciona fecha y horario disponible *',
                        'Selecione data e horário disponível *',
                      )}
                      {requiredSlots === 2 && (
                        <span className="ml-2 text-[#C82333]">
                          · {tr(lang, 'Los combos bloquean 2 horarios seguidos de 30 min', 'Combos bloqueiam 2 horários seguidos de 30 min')}
                        </span>
                      )}
                    </span>
                    {loadingSlots && (
                      <span className="text-[11px] text-slate-400">
                        {tr(lang, 'Verificando horarios...', 'Verificando horários...')}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {upcomingDates.map((d) => {
                      const active = selectedDate === d.iso;
                      return (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => {
                            setSelectedDate(d.iso);
                            setSelectedTime('');
                          }}
                          className={`min-w-[60px] min-h-[58px] px-2.5 rounded-xl border flex flex-col items-center justify-center shrink-0 cursor-pointer ${
                            active
                              ? 'bg-[#132B54] border-[#132B54] text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-[#C82333]'
                          }`}
                        >
                          <span className="text-[10px] opacity-80">{d.weekday}</span>
                          <span className="text-sm font-bold font-mono tabular-nums">
                            {d.dayNum}
                          </span>
                          <span className="text-[10px] opacity-75">{d.monthShort}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {availableSlots.map((slot) => {
                      const canBook = isStartSlotAvailable(
                        slot,
                        requiredSlots,
                        availableSlots,
                        reservedSlots,
                      );
                      const active = selectedTime === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!canBook}
                          onClick={() => setSelectedTime(slot)}
                          className={`min-h-[44px] rounded-xl text-xs font-mono font-semibold tabular-nums border cursor-pointer ${
                            !canBook
                              ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                              : active
                                ? 'bg-[#C82333] text-white border-[#C82333]'
                                : 'bg-white text-[#132B54] border-slate-200 hover:border-[#C82333]'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                  {selectedTime && requiredSlots === 2 && (
                    <p className="text-xs font-mono font-semibold text-[#132B54]">
                      {tr(lang, 'Horario reservado (2 bloques):', 'Horário reservado (2 blocos):')}{' '}
                      {formatSlotRangeLabel(selectedTime, 2)}
                    </p>
                  )}
                </div>

                {/* Transparent 15% Confirmation & 85% Balance Breakdown + PIX Key */}
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#0F1D3A]">
                      <CreditCard className="w-4 h-4 text-[#C82333]" />
                      <span>
                        {tr(lang, 'Resumen de pago de tu reserva', 'Resumo de pagamento da reserva')}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-500">
                      {getRegionDisplayLabel(region, lang)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                      <span className="block text-[11px] text-slate-500">
                        {tr(lang, 'Valor total servicio', 'Valor total do serviço')}
                      </span>
                      <span className="text-lg font-bold font-mono tabular-nums text-[#0F1D3A]">
                        {formatCurrency(selectedPricing.totalPrice, currency)}
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        {selectedService?.name} · {selectedService?.durationMin} min
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-red-50 border border-red-200">
                      <span className="block text-[11px] font-semibold text-[#991B1B]">
                        {tr(lang, 'Tasa de confirmación (15%)', 'Taxa de confirmação (15%)')}
                      </span>
                      <span className="text-lg font-bold font-mono tabular-nums text-[#C82333]">
                        {formatCurrency(selectedPricing.deposit15, currency)}
                      </span>
                      <span className="block text-[11px] text-[#A61B29] mt-0.5">
                        {tr(
                          lang,
                          'Se abona para confirmar tu silla',
                          'Valor para garantir seu horário',
                        )}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                      <span className="block text-[11px] text-slate-500">
                        {tr(lang, 'Restante en el local (85%)', 'Restante no local (85%)')}
                      </span>
                      <span className="text-lg font-bold font-mono tabular-nums text-[#0F1D3A]">
                        {formatCurrency(selectedPricing.balance85, currency)}
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'A pagar al finalizar tu atención',
                          'Pago ao finalizar seu atendimento',
                        )}
                      </span>
                    </div>
                  </div>

                  {pixKey && (
                    <div className="p-3.5 rounded-xl bg-[#EEF3FA] border border-blue-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs">
                        <span className="font-bold text-[#132B54] block">
                          {tr(lang, 'Clave PIX para el pago de reserva (15%):', 'Chave PIX para pagamento do agendamento (15%):')}
                        </span>
                        <code className="font-mono font-bold text-[#0F1D3A] text-sm select-all">
                          {pixKey}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyPix()}
                        className="min-h-[36px] px-3 rounded-lg bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {tr(lang, 'Copiar PIX', 'Copiar PIX')}
                      </button>
                    </div>
                  )}

                  <p className="text-xs text-slate-600 leading-relaxed">{paymentInstructions}</p>
                </div>

                {/* Client Contact & Optional Payment Reference */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(lang, 'Nombre completo *', 'Nome completo *')}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={LIMITS.personName}
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder={tr(lang, 'Tu nombre', 'Seu nome')}
                      className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp *
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={LIMITS.whatsapp}
                      value={clientWhatsapp}
                      onChange={(e) => setClientWhatsapp(e.target.value)}
                      placeholder={region === 'BR' ? '+55 11 99999-0000' : '+58 412 555-0190'}
                      className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(lang, 'Método de pago del 15%', 'Forma de pagamento dos 15%')}
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
                    >
                      {paymentMethods.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(
                        lang,
                        'Referencia de pago / comprobante (opcional)',
                        'Referência do comprovante (opcional)',
                      )}
                    </label>
                    <input
                      type="text"
                      maxLength={LIMITS.medications}
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder={
                        region === 'BR'
                          ? 'Ex.: PIX #492810 (ou envie depois no WhatsApp)'
                          : 'Ej.: Ref #492810 (o envíalo luego por WhatsApp)'
                      }
                      className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(
                        lang,
                        'Preferencia de corte o barba (opcional)',
                        'Preferência de corte ou barba (opcional)',
                      )}
                    </label>
                    <input
                      type="text"
                      maxLength={LIMITS.additionalNotes}
                      value={clientNotes}
                      onChange={(e) => setClientNotes(e.target.value)}
                      placeholder={tr(
                        lang,
                        'Ej.: Fade medio con navaja, mantener largo arriba...',
                        'Ex.: Degradê médio navalhado, manter volume em cima...',
                      )}
                      className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedPolicy}
                    onChange={(e) => setAcceptedPolicy(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#C82333]"
                  />
                  <span>
                    {tr(lang, 'Entiendo que la cita se crea en estado ', 'Entendo que a reserva nasce como ')}
                    <strong className="text-[#0F1D3A]">
                      {getStatusLabel('scheduled', lang)}
                    </strong>
                    {tr(lang, ' y pasa a ', ' e passa para ')}
                    <strong className="text-[#0F1D3A]">Confirmada</strong>
                    {tr(
                      lang,
                      ` cuando el barbero valida el 15% (${formatCurrency(selectedPricing.deposit15, currency)}). Deberé confirmar asistencia al recordatorio 1 hora antes; la no comparecencia implica la pérdida del valor del 15% pagado.`,
                      ` quando o barbeiro valida os 15% (${formatCurrency(selectedPricing.deposit15, currency)}). Deverei confirmar presença no lembrete 1 hora antes; o não comparecimento implica perda do valor de 15% pago.`,
                    )}
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] px-5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Scissors className="w-4 h-4 text-[#FF6B78]" />
                  {submitting
                    ? tr(lang, 'Registrando reserva...', 'Registrando reserva...')
                    : tr(
                        lang,
                        `Reservar cita · Confirmación 15% (${formatCurrency(selectedPricing.deposit15, currency)})`,
                        `Agendar horário · Confirmação 15% (${formatCurrency(selectedPricing.deposit15, currency)})`,
                      )}
                </button>
              </form>
            )}
          </div>
        )}

        {/* ==================== TAB 4: MIS CITAS (PANEL DEL CLIENTE) ==================== */}
        {activeTab === 'painel' && (
          <div key="tab-painel" className="space-y-6 tab-panel-enter">
            {!user ? (
              <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
                <UserIcon className="w-10 h-10 text-slate-400 mx-auto" />
                <h2 className="text-lg font-bold text-[#0F1D3A]">
                  {tr(lang, 'Inicia sesión para ver tus citas', 'Entre para ver seus agendamentos')}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {tr(
                    lang,
                    'Consulta el estado de tus reservas, registra comprobantes del 15% y descarga tu comprobante en PDF.',
                    'Acompanhe o status das suas reservas, informe comprovantes dos 15% e baixe seu comprovante em PDF.',
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="min-h-[46px] px-6 rounded-xl bg-[#132B54] text-white text-sm font-semibold cursor-pointer"
                >
                  {tr(lang, 'Ingresar a Mi Cuenta', 'Entrar na Minha Conta')}
                </button>
              </div>
            ) : (
              <>
                <div className="bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <span className="w-12 h-12 rounded-2xl bg-[#132B54] text-[#FF6B78] font-bold text-base flex items-center justify-center">
                      {userInitials}
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-[#0F1D3A]">
                        {user.displayName || userFirstName}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {user.email} · {upcomingAppointments.length}{' '}
                        {upcomingAppointments.length === 1
                          ? tr(lang, 'cita activa', 'horário ativo')
                          : tr(lang, 'citas activas', 'horários ativos')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleContinueBooking()}
                      className="min-h-[40px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold cursor-pointer"
                    >
                      {tr(lang, 'Nueva reserva', 'Novo agendamento')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      {tr(lang, 'Salir', 'Sair')}
                    </button>
                  </div>
                </div>

                {loadingAppointments ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                    {tr(lang, 'Cargando tus reservas...', 'Carregando seus agendamentos...')}
                  </div>
                ) : myAppointments.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                    <Calendar className="w-9 h-9 text-slate-300 mx-auto" />
                    <p className="text-sm font-semibold text-[#0F1D3A]">
                      {tr(
                        lang,
                        'Aún no tienes reservas registradas',
                        'Você ainda não possui agendamentos',
                      )}
                    </p>
                    <p className="text-xs text-slate-500">
                      {tr(
                        lang,
                        'Elige tu corte, barba o combo favorito y reserva tu silla en segundos.',
                        'Escolha seu corte, barba ou combo favorito e agende em segundos.',
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleContinueBooking()}
                      className="min-h-[44px] px-5 rounded-xl bg-[#132B54] text-white text-xs font-semibold cursor-pointer"
                    >
                      {tr(lang, 'Reservar mi primera cita', 'Agendar meu primeiro horário')}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {myAppointments.map((appt) => {
                      const pricing = extractServicePricing(appt, currency, activeShop.shopName);
                      const cur = pricing.currency;
                      const pending = isAppointmentPendingPayment(appt.status);
                      const confirmed = isAppointmentConfirmed(appt.status);
                      const noShow = isAppointmentNoShow(appt);
                      const attendanceOk = isAttendanceConfirmed(appt);
                      const slotRange = formatSlotRangeLabel(appt.time, pricing.slotsRequired);

                      return (
                        <div
                          key={appt.id}
                          className="bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="text-xs font-mono text-slate-500 tabular-nums">
                                  {appt.protocol} · {formatDatePtBr(appt.date)} · {slotRange}
                                </p>
                                <h3 className="text-base font-bold text-[#0F1D3A] mt-0.5">
                                  {pricing.serviceName}
                                </h3>
                                <p className="text-xs text-slate-600">
                                  {pricing.shopName ? `${pricing.shopName} · ` : ''}
                                  {tr(lang, 'Barbero', 'Barbeiro')}: {appt.professionalName} ·{' '}
                                  {pricing.durationMin} min
                                </p>
                              </div>
                              <span
                                className={`text-xs font-bold whitespace-nowrap ${
                                  noShow
                                    ? 'text-[#C82333]'
                                    : confirmed
                                      ? 'text-emerald-700'
                                      : appt.status === 'cancelled'
                                        ? 'text-red-700'
                                        : 'text-[#C82333]'
                                }`}
                              >
                                {getStatusLabel(appt.status, lang, appt)}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                              <div>
                                <span className="block text-[10px] text-slate-500">Total</span>
                                <span className="font-mono font-bold tabular-nums text-[#0F1D3A]">
                                  {formatCurrency(pricing.totalPrice, cur)}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-[#991B1B]">
                                  {tr(lang, 'Reserva 15%', 'Reserva 15%')}
                                </span>
                                <span className="font-mono font-bold tabular-nums text-[#C82333]">
                                  {formatCurrency(pricing.deposit15, cur)}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-500">Local 85%</span>
                                <span className="font-mono font-bold tabular-nums text-[#0F1D3A]">
                                  {formatCurrency(pricing.balance85, cur)}
                                </span>
                              </div>
                            </div>

                            {pending && appt.triageCompleted && pricing.paymentReference && (
                              <p className="text-xs text-[#991B1B] bg-red-50 border border-red-200/80 rounded-lg px-3 py-2">
                                {tr(
                                  lang,
                                  `Comprobante enviado (${pricing.paymentReference}) · En espera de validación del barbero.`,
                                  `Comprovante enviado (${pricing.paymentReference}) · Aguardando validação do barbeiro.`,
                                )}
                              </p>
                            )}

                            {noShow && (
                              <p className="text-xs text-[#991B1B] bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-[#C82333] shrink-0" />
                                <span>
                                  {tr(
                                    lang,
                                    `No comparecencia registrada · Valor de 15% (${formatCurrency(pricing.deposit15, cur)}) retenido por agendamiento incumplido.`,
                                    `Não comparecimento registrado · Valor de 15% (${formatCurrency(pricing.deposit15, cur)}) retido por agendamento abandonado.`,
                                  )}
                                </span>
                              </p>
                            )}

                            {confirmed && attendanceOk && (
                              <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200/80 rounded-lg px-3 py-2 flex items-center gap-1.5 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span>
                                  {tr(
                                    lang,
                                    'Asistencia confirmada · ¡Te esperamos puntualmente!',
                                    'Presença confirmada · Esperamos você no horário!',
                                  )}
                                </span>
                              </p>
                            )}

                            {confirmed && appt.diagnosis && !attendanceOk && (
                              <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200/80 rounded-lg px-3 py-2 flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <span>{appt.diagnosis}</span>
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                            {appt.status === 'in_progress' && !attendanceOk && (
                              <button
                                type="button"
                                disabled={confirmingAttendanceId === appt.id}
                                onClick={() => void handleConfirmAttendance(appt)}
                                className="min-h-[38px] px-3 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Bell className="w-3.5 h-3.5 text-[#FF6B78]" />
                                {confirmingAttendanceId === appt.id
                                  ? tr(lang, 'Confirmando...', 'Confirmando...')
                                  : tr(lang, 'Confirmar asistencia', 'Confirmar presença')}
                              </button>
                            )}

                            {pending && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProofModalAppt(appt);
                                  setProofRefDraft(pricing.paymentReference || '');
                                  setProofMethodDraft(pricing.paymentMethod || paymentMethods[0]);
                                }}
                                className="min-h-[38px] px-3 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                {pricing.paymentReference
                                  ? tr(lang, 'Actualizar comprobante', 'Atualizar comprovante')
                                  : tr(lang, 'Registrar comprobante 15%', 'Informar comprovante 15%')}
                              </button>
                            )}

                            {appt.status !== 'cancelled' && (
                              <a
                                href={buildWhatsAppUrl(
                                  clinicSettings.receptionWhatsapp,
                                  buildPatientConfirmationMessage(
                                    appt,
                                    clinicSettings.clinicName,
                                    lang,
                                    cur,
                                  ),
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[38px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                WhatsApp
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => setDocumentAppointment(appt)}
                              className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              PDF
                            </button>

                            {appt.status !== 'cancelled' && appt.status !== 'completed' && (
                              confirmCancelId === appt.id ? (
                                <button
                                  type="button"
                                  disabled={cancellingId === appt.id}
                                  onClick={() => void handleCancelAppointment(appt)}
                                  className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {cancellingId === appt.id
                                    ? tr(lang, 'Cancelando...', 'Cancelando...')
                                    : tr(lang, 'Confirmar cancelar', 'Confirmar cancelamento')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelId(appt.id)}
                                  className="min-h-[38px] px-3 rounded-xl text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer ml-auto"
                                >
                                  {tr(lang, 'Cancelar', 'Cancelar')}
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      {/* Clean Quiet Footer */}
      <footer className="border-t border-slate-200/80 bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#0F1D3A]">{clinicSettings.clinicName}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {clinicSettings.address}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-600">
              {getRegionDisplayLabel(region, lang)}
            </span>
          </div>

          {showBarberGateLink && (
            <button
              type="button"
              onClick={onOpenDoctorArea}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F1D3A] cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#C82333]" />
              {canOpenDoctorArea
                ? tr(lang, 'Panel de Barbero / Administrador', 'Painel de Barbeiro / Administrador')
                : tr(
                    lang,
                    'Acceso Barbero / Administrador (Token SHA-256)',
                    'Acesso Barbeiro / Administrador (Token SHA-256)',
                  )}
            </button>
          )}
        </div>
      </footer>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label={tr(lang, 'Navegación inferior cliente', 'Navegação inferior cliente')}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/98 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_16px_rgba(19,43,84,0.06)]"
      >
        <div className="grid grid-cols-4 h-16 px-1.5">
          {(
            [
              { id: 'inicio' as const, label: tr(lang, 'Inicio', 'Início'), icon: Home },
              { id: 'servicios' as const, label: tr(lang, 'Servicios', 'Serviços'), icon: Scissors },
              { id: 'agendar' as const, label: tr(lang, 'Reservar', 'Agendar'), icon: Calendar },
              {
                id: 'painel' as const,
                label: tr(lang, 'Mis Citas', 'Horários'),
                icon: CalendarCheck,
              },
            ]
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative min-h-[48px] my-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer ${
                  active
                    ? 'bg-[#EEF3FA] text-[#132B54]'
                    : 'text-slate-500 hover:text-[#132B54]'
                }`}
              >
                {active && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[3px] rounded-full bg-[#C82333]"
                    aria-hidden="true"
                  />
                )}
                <Icon className={`w-5 h-5 ${active ? 'text-[#C82333]' : ''}`} />
                <span className="text-[10px] font-semibold leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Register 15% Payment Proof Modal */}
      {proofModalAppt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(
            lang,
            'Registrar comprobante de pago del 15%',
            'Informar comprovante de pagamento de 15%',
          )}
          className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F1D3A]">
                  {tr(lang, 'Registrar Comprobante (15%)', 'Informar Comprovante (15%)')}
                </h3>
                <p className="text-xs text-slate-500 font-mono">{proofModalAppt.protocol}</p>
              </div>
              <button
                type="button"
                onClick={() => setProofModalAppt(null)}
                aria-label={tr(lang, 'Cerrar', 'Fechar')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitProof} className="p-5 space-y-4">
              {(() => {
                const pr = extractServicePricing(proofModalAppt, currency);
                const cur = pr.currency;
                return (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs space-y-1">
                    <p className="font-bold text-[#0F1D3A]">{pr.serviceName}</p>
                    <p className="text-[#991B1B]">
                      {tr(lang, 'Cuota de confirmación (15%):', 'Taxa de confirmação (15%):')}{' '}
                      <strong className="font-mono">{formatCurrency(pr.deposit15, cur)}</strong> ·{' '}
                      {tr(lang, 'Restante en local (85%):', 'Restante no local (85%):')}{' '}
                      <strong className="font-mono">{formatCurrency(pr.balance85, cur)}</strong>
                    </p>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Método utilizado', 'Forma utilizada')}
                </label>
                <select
                  value={proofMethodDraft}
                  onChange={(e) => setProofMethodDraft(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(
                    lang,
                    'Número de referencia / comprobante *',
                    'Código de referência / comprovante *',
                  )}
                </label>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.medications}
                  value={proofRefDraft}
                  onChange={(e) => setProofRefDraft(e.target.value)}
                  placeholder={region === 'BR' ? 'Ex.: PIX #998241' : 'Ej.: Transferencia #998241'}
                  className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>

              <button
                type="submit"
                disabled={savingProof}
                className="w-full min-h-[46px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-[#FF6B78]" />
                {savingProof
                  ? tr(lang, 'Guardando...', 'Salvando...')
                  : tr(
                      lang,
                      'Enviar comprobante para validación',
                      'Enviar comprovante para validação',
                    )}
              </button>
            </form>
          </div>
        </div>
      )}

      {authModalMode && (
        <PatientAuthModal
          initialMode={authModalMode}
          lang={lang}
          defaultShopName={activeShop.shopName}
          registeredShops={registeredShops}
          onShopSelected={onJoinShopByName}
          onClose={() => setAuthModalMode(null)}
          onGoogleSignIn={onSignInGoogle}
          onSuccess={(msg) => {
            if (msg) onNotify(msg);
          }}
          onNotify={onNotify}
          onOpenProfessionalGate={!user ? onOpenDoctorArea : undefined}
        />
      )}

      {/* Multi-Barbershop Selector Modal */}
      {showShopSwitcherModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Seleccionar barbería', 'Selecionar barbearia')}
          className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowShopSwitcherModal(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-[#C82333]" />
                <h3 className="text-base font-bold text-[#132B54]">
                  {tr(lang, 'Elige tu Barbería', 'Escolha sua Barbearia')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowShopSwitcherModal(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {tr(
                  lang,
                  'Cada barbería mantiene su propia agenda, barberos y clave PIX. Al visitar otra barbería registrada deberás confirmar tu adhesión como cliente.',
                  'Cada barbearia mantém sua própria agenda, barbeiros e chave PIX. Ao visitar outra barbearia cadastrada você deverá confirmar sua adesão como cliente.',
                )}
              </p>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {registeredShops.map((shop) => {
                  const isCurrent = shop.slug === activeShop.slug;
                  const isMember = clientMemberShopSlugs.includes(shop.slug);
                  return (
                    <button
                      key={shop.slug}
                      type="button"
                      onClick={() => handleRequestSelectShop(shop)}
                      className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[#EEF3FA] border-[#132B54]'
                          : 'bg-white border-slate-200 hover:border-[#C82333]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F1D3A] truncate">
                          {shop.shopName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {shop.barbers.length}{' '}
                          {shop.barbers.length === 1
                            ? tr(lang, 'barbero', 'barbeiro')
                            : tr(lang, 'barberos', 'barbeiros')}
                          {shop.pixKey ? ` · PIX: ${shop.pixKey}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          isCurrent
                            ? 'text-[#132B54]'
                            : isMember
                              ? 'text-emerald-700'
                              : 'text-[#C82333]'
                        }`}
                      >
                        {isCurrent
                          ? tr(lang, 'Actual', 'Atual')
                          : isMember
                            ? tr(lang, 'Adherido', 'Aderido')
                            : tr(lang, 'Adherirme →', 'Aderir →')}
                      </span>
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customShopInput.trim()) return;
                  const matched = registeredShops.find(
                    (s) =>
                      s.shopName.toLowerCase() === customShopInput.trim().toLowerCase(),
                  );
                  if (matched) {
                    handleRequestSelectShop(matched);
                  } else {
                    onNotify(
                      tr(
                        lang,
                        `No encontramos "${customShopInput.trim()}". Selecciona una barbería de la lista.`,
                        `Não encontramos "${customShopInput.trim()}". Selecione uma barbearia da lista.`,
                      ),
                      'error',
                    );
                  }
                  setCustomShopInput('');
                }}
                className="pt-3 border-t border-slate-100 flex gap-2"
              >
                <input
                  type="text"
                  value={customShopInput}
                  onChange={(e) => setCustomShopInput(e.target.value)}
                  placeholder={tr(lang, 'Buscar nombre de barbería...', 'Buscar nome da barbearia...')}
                  className="flex-1 min-h-[42px] px-3 text-xs border border-slate-300 rounded-xl"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-xl bg-[#132B54] text-white text-xs font-semibold cursor-pointer"
                >
                  {tr(lang, 'Buscar', 'Buscar')}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Client Adherence Confirmation Modal (when switching to another barbershop) */}
      {pendingAdherenceShop && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Confirmar adhesión como cliente', 'Confirmar adesão como cliente')}
          className="fixed inset-0 z-50 bg-[#0B1730]/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xl">
            <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-2xl bg-[#EEF3FA] text-[#132B54] flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5 text-[#C82333]" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#132B54]">
                    {tr(lang, 'Confirmar adhesión como cliente', 'Confirmar adesão como cliente')}
                  </h3>
                  <p className="text-xs text-slate-500">{pendingAdherenceShop.shopName}</p>
                </div>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {tr(
                  lang,
                  `Estás ingresando a otra barbería que utiliza Barbershopstyle (${pendingAdherenceShop.shopName}). Confirma tu adhesión como cliente para ver su equipo de barberos, horarios disponibles y clave PIX de pago.`,
                  `Você está entrando em outra barbearia que utiliza Barbershopstyle (${pendingAdherenceShop.shopName}). Confirme sua adesão como cliente para acessar os barbeiros, horários disponíveis e a chave PIX de pagamento.`,
                )}
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingAdherenceShop(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  {tr(lang, 'Cancelar', 'Cancelar')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onConfirmShopAdherence(pendingAdherenceShop.slug);
                    onNotify(
                      tr(
                        lang,
                        `Adhesión confirmada en ${pendingAdherenceShop.shopName}.`,
                        `Adesão confirmada na ${pendingAdherenceShop.shopName}.`,
                      ),
                    );
                    setPendingAdherenceShop(null);
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {tr(lang, 'Confirmar adhesión', 'Confirmar adesão')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {documentAppointment && (
        <ClinicalDocumentModal
          appointment={documentAppointment}
          clinicSettings={clinicSettings}
          pixKey={pixKey}
          lang={lang}
          currency={currency}
          onClose={() => setDocumentAppointment(null)}
        />
      )}
    </div>
  );
}
