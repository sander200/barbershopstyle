import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Bell,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Globe,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { STYLE_NOTE_PRESETS } from '../data/clinicalTemplates';
import {
  cancelAppointmentAtomic,
  confirmAppointmentDeposit,
  createProfessional,
  deleteProfessional,
  fetchAllProfessionals,
  markAppointmentNoShowAtomic,
  markAppointmentReminderSent,
  saveClinicSettings,
  seedSampleClinicAppointments,
  sendAppointmentReminderEmail,
  subscribeBlockedSlots,
  subscribeClinicAppointments,
  toggleProfessionalActive,
  updateAppointmentBarberRecord,
} from '../services/clinicService';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  isAppointmentPendingPayment,
  isAttendanceConfirmed,
  LIMITS,
  type Appointment,
  type AppointmentStatus,
  type BarberService,
  type BookedSlot,
  type ClinicSettings,
  type CurrencyCode,
  type Professional,
  type RegionCode,
  type RegionSettingMode,
  type RegionalShopConfig,
  type StaffMember,
} from '../types/clinic';
import {
  buildHalfHourSlots,
  buildReminderMessage,
  buildWhatsAppUrl,
  calculateDepositBreakdown,
  encodeProfessionalShopBio,
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getNextHalfHourSlot,
  getRegisteredBarbershops,
  getTodayIso,
  getUpcomingDates,
  isAppointmentWithinReminderWindow,
  normalizeShopSlug,
  parseProfessionalShopMeta,
  PERSISTED_HALF_HOUR_SLOTS,
} from '../utils/crypto';
import { exportAppointmentsToExcel } from '../utils/excelExport';
import {
  BILINGUAL_SERVICES,
  DEFAULT_PRICES_BRL,
  DEFAULT_PRICES_USD,
  encodeRegionalConfig,
  getDefaultPaymentInstructions,
  getRegionDisplayLabel,
  getStatusLabel,
  tr,
  type AppLanguage,
} from '../utils/i18n';
import {
  BlockScheduleModal,
  ManualAppointmentModal,
  RescheduleAppointmentModal,
  type ManualAppointmentPrefill,
} from './AgendaActionModals';
import { AvatarImage } from './AvatarImage';
import { ClinicalDocumentModal, type DocumentTemplateType } from './ClinicalDocumentModal';
import { BarbershopLogo } from './MedicareLogo';
import { PatientDirectoryTab } from './PatientDirectoryTab';
import { RevenueControlTab } from './RevenueControlTab';

const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

type DashboardTab =
  | 'dashboard'
  | 'agenda'
  | 'finanzas'
  | 'barberos'
  | 'pacientes'
  | 'configuracoes';
type AgendaStatusFilter = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled';

interface ProfessionalDashboardProps {
  user: User;
  staffMember: StaffMember;
  isAdmin: boolean;
  clinicSettings: ClinicSettings;
  services: BarberService[];
  regionalConfig: RegionalShopConfig;
  detectedRegion: RegionCode;
  region: RegionCode;
  currency: CurrencyCode;
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  onSettingsUpdated: (settings: ClinicSettings) => void;
  onProfessionalsUpdated: (professionals: Professional[]) => void;
  onBackToPatient: () => void;
  onSignOut: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function getSlotBucketMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + Math.floor(m / 30) * 30;
}

export function ProfessionalDashboard({
  user,
  staffMember,
  isAdmin,
  clinicSettings,
  services,
  regionalConfig,
  detectedRegion,
  region,
  currency,
  lang,
  onChangeLang,
  onSettingsUpdated,
  onProfessionalsUpdated,
  onBackToPatient,
  onSignOut,
  onNotify,
}: ProfessionalDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('dashboard');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingAppointments, setLoadingAppointments] = useState(true);

  // Filters & calendar state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AgendaStatusFilter>('all');
  const [barberFilter, setBarberFilter] = useState<string>('all');
  const [calendarScope, setCalendarScope] = useState<'dia' | 'todas'>('todas');
  const weekDays = useMemo(() => getUpcomingDates(7, lang), [lang]);
  const calendarSlots = useMemo(
    () => buildHalfHourSlots(clinicSettings.openingHours),
    [clinicSettings.openingHours],
  );
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => getTodayIso());

  // Selected appointment drawer
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [validationNoteDraft, setValidationNoteDraft] = useState('');
  const [barberNotesDraft, setBarberNotesDraft] = useState('');
  const [settlementDraft, setSettlementDraft] = useState('');
  const [savingRecord, setSavingRecord] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [sendingEmailReminder, setSendingEmailReminder] = useState(false);
  const [fallbackReminderGmailUrl, setFallbackReminderGmailUrl] = useState<string | null>(null);
  const [confirmCancelSelected, setConfirmCancelSelected] = useState(false);
  const [confirmNoShowSelected, setConfirmNoShowSelected] = useState(false);
  const [markingNoShow, setMarkingNoShow] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [documentState, setDocumentState] = useState<{
    appointment: Appointment;
    template: DocumentTemplateType;
  } | null>(null);

  // Modals & drawers
  const [manualModalPrefill, setManualModalPrefill] = useState<ManualAppointmentPrefill | null>(
    null,
  );
  const [showManualModal, setShowManualModal] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState(false);
  const [showMobileMoreMenu, setShowMobileMoreMenu] = useState(false);

  // Team, blocked slots & settings (ZERO admin token data in operator panel)
  const [allProfessionals, setAllProfessionals] = useState<Professional[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<BookedSlot[]>([]);
  const [selectedShopSlug, setSelectedShopSlug] = useState<string>('all');

  // New barber form (with multi-barbershop tenant & PIX key support)
  const [newProfShopName, setNewProfShopName] = useState(clinicSettings.clinicName);
  const [newProfPixKey, setNewProfPixKey] = useState(regionalConfig.pixKey);
  const [newProfName, setNewProfName] = useState('');
  const [newProfSpecialty, setNewProfSpecialty] = useState('');
  const [newProfCrm, setNewProfCrm] = useState('');
  const [newProfDuration, setNewProfDuration] = useState(30);
  const [newProfBio, setNewProfBio] = useState('');
  const [creatingProf, setCreatingProf] = useState(false);
  const [deletingProfId, setDeletingProfId] = useState<string | null>(null);

  // Settings + Independent Regional Pricing Draft (Brasil R$ & Venezuela $)
  const [settingsForm, setSettingsForm] = useState<ClinicSettings>(clinicSettings);
  const [regionalDraft, setRegionalDraft] = useState<RegionalShopConfig>(regionalConfig);
  const [priceEditorTab, setPriceEditorTab] = useState<RegionCode>(region);
  const [savingSettings, setSavingSettings] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  useEffect(() => {
    setSettingsForm(clinicSettings);
    setNewProfShopName((prev) => prev || clinicSettings.clinicName);
  }, [clinicSettings]);

  useEffect(() => {
    setRegionalDraft(regionalConfig);
    setNewProfPixKey((prev) => prev || regionalConfig.pixKey);
  }, [regionalConfig]);

  useEffect(() => {
    setLoadingAppointments(true);
    const unsub = subscribeClinicAppointments(
      (items) => {
        setAppointments(items);
        setLoadingAppointments(false);
      },
      () => {
        setLoadingAppointments(false);
      },
    );
    return unsub;
  }, []);

  const loadManagementData = async () => {
    try {
      const profs = await fetchAllProfessionals();
      setAllProfessionals(profs);
      onProfessionalsUpdated(profs.filter((p) => p.active));
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible cargar la lista de barberos.',
          'Não foi possível carregar a lista de barbeiros.',
        ),
        'error',
      );
    }
  };

  useEffect(() => {
    void loadManagementData();
  }, []);

  // Strict UI guard: non-admins cannot open Barber Manager
  useEffect(() => {
    if (!isAdmin && activeTab === 'barberos') {
      setActiveTab('dashboard');
    }
  }, [isAdmin, activeTab]);

  useEffect(() => {
    const unsub = subscribeBlockedSlots(
      (slots) => setBlockedSlots(slots),
      () => setBlockedSlots([]),
    );
    return unsub;
  }, []);

  // Multi-barbershop tenant separation
  const registeredShops = useMemo(
    () => getRegisteredBarbershops(allProfessionals, clinicSettings, regionalConfig),
    [allProfessionals, clinicSettings, regionalConfig],
  );

  const activeShopObj = useMemo(() => {
    if (selectedShopSlug === 'all') return null;
    return registeredShops.find((s) => s.slug === selectedShopSlug) || null;
  }, [registeredShops, selectedShopSlug]);

  const activeShopLabel = activeShopObj?.shopName || clinicSettings.clinicName;
  const activeShopPixKey = activeShopObj?.pixKey || regionalConfig.pixKey;

  const scopedProfessionals = useMemo(() => {
    if (selectedShopSlug === 'all') return allProfessionals;
    return allProfessionals.filter((p) => {
      const meta = parseProfessionalShopMeta(p, clinicSettings.clinicName, regionalConfig.pixKey);
      return normalizeShopSlug(meta.shopName) === selectedShopSlug;
    });
  }, [allProfessionals, selectedShopSlug, clinicSettings.clinicName, regionalConfig.pixKey]);

  const scopedAppointments = useMemo(() => {
    if (selectedShopSlug === 'all') return appointments;
    const profIds = new Set(scopedProfessionals.map((p) => p.id));
    return appointments.filter((a) => {
      const pricing = extractServicePricing(a, currency);
      if (pricing.shopName && normalizeShopSlug(pricing.shopName) === selectedShopSlug) {
        return true;
      }
      return profIds.has(a.professionalId);
    });
  }, [appointments, selectedShopSlug, scopedProfessionals, currency]);

  const selectedAppointment = useMemo(
    () => scopedAppointments.find((a) => a.id === selectedId) || appointments.find((a) => a.id === selectedId) || null,
    [scopedAppointments, appointments, selectedId],
  );

  useEffect(() => {
    if (selectedAppointment) {
      setValidationNoteDraft(selectedAppointment.diagnosis || '');
      setBarberNotesDraft(selectedAppointment.clinicalNotes || '');
      setSettlementDraft(selectedAppointment.prescriptionSummary || '');
      setConfirmCancelSelected(false);
      setConfirmNoShowSelected(false);
      setFallbackReminderGmailUrl(null);
    }
  }, [selectedAppointment?.id]);

  // Core 15% / 85% + No-Show Abandoned financial & operational dashboard KPIs
  const metrics = useMemo(() => {
    const today = getTodayIso();
    let collectedDeposit15 = 0;
    let pendingDeposit15 = 0;
    let pendingBalance85 = 0;
    let confirmedBalance85 = 0;
    let abandonedDeposit15 = 0;
    let abandonedCount = 0;
    let pendingCount = 0;
    let confirmedCount = 0;
    let completedCount = 0;
    let cancelledCount = 0;
    let todayCount = 0;

    for (const appt of scopedAppointments) {
      const pricing = extractServicePricing(appt, currency);

      if (appt.status === 'cancelled') {
        cancelledCount += 1;
        if (isAppointmentNoShow(appt)) {
          abandonedCount += 1;
          abandonedDeposit15 += pricing.deposit15;
        }
        continue;
      }

      if (appt.date === today) {
        todayCount += 1;
      }

      if (isAppointmentConfirmed(appt.status)) {
        confirmedCount += 1;
        collectedDeposit15 += pricing.deposit15;
        if (appt.status === 'completed') {
          completedCount += 1;
        } else {
          confirmedBalance85 += pricing.balance85;
        }
      } else if (isAppointmentPendingPayment(appt.status)) {
        pendingCount += 1;
        pendingDeposit15 += pricing.deposit15;
      }

      if (appt.status !== 'completed') {
        pendingBalance85 += pricing.balance85;
      }
    }

    const total = scopedAppointments.length;
    return {
      total,
      todayCount,
      collectedDeposit15: Math.round(collectedDeposit15 * 100) / 100,
      pendingDeposit15: Math.round(pendingDeposit15 * 100) / 100,
      pendingBalance85: Math.round(pendingBalance85 * 100) / 100,
      confirmedBalance85: Math.round(confirmedBalance85 * 100) / 100,
      abandonedDeposit15: Math.round(abandonedDeposit15 * 100) / 100,
      abandonedCount,
      pendingCount,
      confirmedCount,
      completedCount,
      cancelledCount,
    };
  }, [scopedAppointments, currency]);

  const upcomingReminders1h = useMemo(
    () =>
      scopedAppointments.filter(
        (a) =>
          a.status === 'in_progress' &&
          !isAttendanceConfirmed(a) &&
          isAppointmentWithinReminderWindow(a.date, a.time),
      ),
    [scopedAppointments],
  );

  const pendingPaymentQueue = useMemo(
    () =>
      scopedAppointments
        .filter((a) => isAppointmentPendingPayment(a.status))
        .sort((a, b) => {
          const aHasRef = Boolean(a.triage?.medications?.trim());
          const bHasRef = Boolean(b.triage?.medications?.trim());
          if (aHasRef !== bHasRef) return aHasRef ? -1 : 1;
          return `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
        }),
    [scopedAppointments],
  );

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedAppointments.filter((a) => {
      if (statusFilter === 'pending' && !isAppointmentPendingPayment(a.status)) return false;
      if (statusFilter === 'confirmed' && !isAppointmentConfirmed(a.status)) return false;
      if (statusFilter === 'completed' && a.status !== 'completed') return false;
      if (statusFilter === 'cancelled' && a.status !== 'cancelled') return false;
      if (barberFilter !== 'all' && a.professionalId !== barberFilter) return false;
      if (calendarScope === 'dia' && a.date !== selectedDayIso) return false;
      if (q) {
        const pricing = extractServicePricing(a, currency);
        const hay =
          `${a.patientName} ${a.protocol} ${a.professionalName} ${pricing.serviceName} ${a.patientWhatsapp} ${pricing.paymentReference}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedAppointments, searchQuery, statusFilter, barberFilter, calendarScope, selectedDayIso, currency]);

  const totalAlertsCount = pendingPaymentQueue.length + upcomingReminders1h.length;

  const tabTitles: Record<DashboardTab, string> = {
    dashboard: 'Dashboard · Barbershopstyle',
    agenda: tr(lang, 'Agenda y Validación 15%', 'Agenda e Validação 15%'),
    finanzas: tr(lang, 'Control Administrativo de Ingresos', 'Controle Administrativo de Receitas'),
    barberos: tr(lang, 'Barberos y Barberías', 'Barbeiros e Barbearias'),
    pacientes: tr(lang, 'Directorio de Clientes', 'Diretório de Clientes'),
    configuracoes: tr(lang, 'Configuración', 'Configurações'),
  };

  // 1-click barber validation of the 15% confirmation payment -> transitions to Confirmada
  const handleValidateDeposit15 = async (appt: Appointment, customNote?: string) => {
    setConfirmingId(appt.id);
    try {
      const pricing = extractServicePricing(appt, currency);
      const cur = pricing.currency;
      const refSuffix = pricing.paymentReference ? ` · Ref. ${pricing.paymentReference}` : '';
      const note =
        customNote?.trim() ||
        tr(
          lang,
          `Pago 15% (${formatCurrency(pricing.deposit15, cur)}) validado${refSuffix}`,
          `Pagamento 15% (${formatCurrency(pricing.deposit15, cur)}) validado${refSuffix}`,
        );
      await confirmAppointmentDeposit(appt, note, cur);
      if (selectedAppointment?.id === appt.id) {
        setValidationNoteDraft(note);
      }
      onNotify(
        tr(
          lang,
          `Cita ${appt.protocol} Confirmada · Reserva 15% (${formatCurrency(pricing.deposit15, cur)}) validada.`,
          `Reserva ${appt.protocol} Confirmada · Sinal 15% (${formatCurrency(pricing.deposit15, cur)}) validado.`,
        ),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible validar el pago del 15%.',
          'Não foi possível validar o pagamento dos 15%.',
        ),
        'error',
      );
    } finally {
      setConfirmingId(null);
    }
  };

  const handleSaveBarberProgress = async (nextStatus?: AppointmentStatus) => {
    if (!selectedAppointment) return;
    const targetStatus = nextStatus || selectedAppointment.status;
    const pricing = extractServicePricing(selectedAppointment, currency);
    const cur = pricing.currency;
    const nextSettlement =
      nextStatus === 'completed' && !settlementDraft.trim()
        ? tr(
            lang,
            `Servicio completado · Saldo 85% (${formatCurrency(pricing.balance85, cur)}) cobrado en local.`,
            `Serviço concluído · Saldo 85% (${formatCurrency(pricing.balance85, cur)}) recebido no local.`,
          )
        : settlementDraft;

    setSavingRecord(true);
    try {
      await updateAppointmentBarberRecord(selectedAppointment.id, {
        status: targetStatus,
        paymentValidationNote: validationNoteDraft,
        barberNotes: barberNotesDraft,
        settlementNote: nextSettlement,
        whatsappSessionStartedAt: selectedAppointment.whatsappSessionStartedAt || '',
      });
      if (nextStatus === 'completed') {
        setSettlementDraft(nextSettlement);
      }
      onNotify(
        nextStatus === 'completed'
          ? tr(
              lang,
              `Servicio completado y saldo 85% (${formatCurrency(pricing.balance85, cur)}) liquidado.`,
              `Serviço concluído e saldo de 85% (${formatCurrency(pricing.balance85, cur)}) recebido.`,
            )
          : tr(lang, 'Notas de barbero y estado guardados.', 'Notas do barbeiro e status salvos.'),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible guardar los cambios de la cita.',
          'Não foi possível salvar as alterações da reserva.',
        ),
        'error',
      );
    } finally {
      setSavingRecord(false);
    }
  };

  const handleSendEmailReminder = async (appt: Appointment) => {
    if (!appt.patientEmail || appt.patientEmail.endsWith('@barbershop.local')) {
      onNotify(
        tr(
          lang,
          'Este cliente no tiene correo electrónico registrado. Usa WhatsApp.',
          'Este cliente não possui e-mail cadastrado. Use o WhatsApp.',
        ),
        'error',
      );
      return;
    }
    setSendingEmailReminder(true);
    setFallbackReminderGmailUrl(null);
    try {
      const res = await sendAppointmentReminderEmail({
        appointment: appt,
        shopName: clinicSettings.clinicName,
        dateLabel: formatDatePtBr(appt.date),
        lang,
        fallbackCurrency: currency,
      });
      if (res.delivered) {
        onNotify(
          tr(
            lang,
            `Recordatorio enviado por correo a ${appt.patientEmail}.`,
            `Lembrete enviado por e-mail para ${appt.patientEmail}.`,
          ),
        );
      } else {
        setFallbackReminderGmailUrl(res.gmailUrl);
        if (appt.status !== 'completed' && appt.status !== 'cancelled') {
          await markAppointmentReminderSent(appt.id).catch(() => null);
        }
        onNotify(
          tr(
            lang,
            'Pulsa "Abrir en Gmail Web" para enviar el recordatorio por correo.',
            'Clique em "Abrir no Gmail Web" para enviar o lembrete por e-mail.',
          ),
        );
      }
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible enviar el recordatorio por correo.',
          'Não foi possível enviar o lembrete por e-mail.',
        ),
        'error',
      );
    } finally {
      setSendingEmailReminder(false);
    }
  };

  const handleMarkWhatsappReminderSent = async (appt: Appointment) => {
    if (appt.status === 'completed' || appt.status === 'cancelled') return;
    await markAppointmentReminderSent(appt.id).catch(() => null);
    onNotify(
      tr(
        lang,
        `Mensaje WhatsApp registrado para ${appt.patientName}.`,
        `Mensagem WhatsApp registrada para ${appt.patientName}.`,
      ),
    );
  };

  const handleCancelSelected = async () => {
    if (!selectedAppointment) return;
    setSavingRecord(true);
    try {
      await cancelAppointmentAtomic(selectedAppointment);
      setConfirmCancelSelected(false);
      onNotify(
        tr(
          lang,
          `Reserva ${selectedAppointment.protocol} cancelada y horario(s) liberado(s).`,
          `Reserva ${selectedAppointment.protocol} cancelada e horário(s) liberado(s).`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible cancelar la cita.', 'Não foi possível cancelar a reserva.'),
        'error',
      );
    } finally {
      setSavingRecord(false);
    }
  };

  const handleMarkNoShowSelected = async () => {
    if (!selectedAppointment) return;
    const pricing = extractServicePricing(selectedAppointment, currency);
    setMarkingNoShow(true);
    try {
      await markAppointmentNoShowAtomic(selectedAppointment, pricing.currency, lang);
      setConfirmNoShowSelected(false);
      onNotify(
        tr(
          lang,
          `No comparecencia registrada · 15% (${formatCurrency(pricing.deposit15, pricing.currency)}) retenido como valor pago de agendamiento abandonado.`,
          `Não comparecimento registrado · 15% (${formatCurrency(pricing.deposit15, pricing.currency)}) retido como valor pago de agendamento abandonado.`,
        ),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible registrar la inasistencia.',
          'Não foi possível registrar o não comparecimento.',
        ),
        'error',
      );
    } finally {
      setMarkingNoShow(false);
    }
  };

  const handleCreateProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newProfName.trim().length < 2 || newProfSpecialty.trim().length < 2) {
      onNotify(
        tr(
          lang,
          'Completa nombre, especialidad y nombre de la barbería.',
          'Preencha nome, especialidade e nome da barbearia.',
        ),
        'error',
      );
      return;
    }
    setCreatingProf(true);
    try {
      const targetShopName = newProfShopName.trim() || clinicSettings.clinicName;
      const targetPix = newProfPixKey.trim() || regionalConfig.pixKey;
      const rawBio =
        newProfBio.trim() ||
        tr(
          lang,
          `Barbero especializado en ${newProfSpecialty.trim()}.`,
          `Barbeiro especialista em ${newProfSpecialty.trim()}.`,
        );
      const created = await createProfessional({
        name: newProfName.trim(),
        specialty: newProfSpecialty.trim(),
        crm:
          newProfCrm.trim() ||
          `${lang === 'pt-BR' ? 'CADEIRA' : 'SILLA'}-0${allProfessionals.length + 1}`,
        bio: encodeProfessionalShopBio(rawBio, targetShopName, targetPix),
        avatarUrl: '',
        telemedicineEnabled: false,
        consultationDurationMin: newProfDuration,
        availableHours: PERSISTED_HALF_HOUR_SLOTS,
        active: true,
      });
      const updated = [...allProfessionals, created];
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
      setNewProfName('');
      setNewProfSpecialty('');
      setNewProfCrm('');
      setNewProfBio('');
      onNotify(
        tr(
          lang,
          `${created.name} agregado a ${targetShopName}.`,
          `${created.name} adicionado à ${targetShopName}.`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'Error al registrar el barbero.', 'Erro ao cadastrar o barbeiro.'),
        'error',
      );
    } finally {
      setCreatingProf(false);
    }
  };

  const handleToggleProf = async (prof: Professional) => {
    try {
      const next = !prof.active;
      await toggleProfessionalActive(prof, next);
      const updated = allProfessionals.map((p) =>
        p.id === prof.id ? { ...p, active: next } : p,
      );
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
      onNotify(
        `${prof.name} ${
          next ? tr(lang, 'activado', 'ativado') : tr(lang, 'desactivado', 'desativado')
        }.`,
      );
    } catch {
      onNotify(
        tr(
          lang,
          'Error al actualizar el estado del barbero.',
          'Erro ao atualizar o status do barbeiro.',
        ),
        'error',
      );
    }
  };

  const handleDeleteProf = async (prof: Professional) => {
    if (allProfessionals.length <= 1) {
      onNotify(
        tr(
          lang,
          'Debe permanecer al menos 1 barbero registrado en el sistema.',
          'Deve permanecer ao menos 1 barbeiro cadastrado no sistema.',
        ),
        'error',
      );
      return;
    }
    setDeletingProfId(prof.id);
    try {
      await deleteProfessional(prof.id);
      const updated = allProfessionals.filter((p) => p.id !== prof.id);
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
      onNotify(
        tr(
          lang,
          `Barbero ${prof.name} eliminado del equipo.`,
          `Barbeiro ${prof.name} removido da equipe.`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible eliminar el barbero.', 'Não foi possível remover o barbeiro.'),
        'error',
      );
    } finally {
      setDeletingProfId(null);
    }
  };



  const handleSelectRegionMode = (nextMode: RegionSettingMode) => {
    setRegionalDraft((prev) => ({ ...prev, mode: nextMode }));
    if (nextMode === 'BR') {
      setPriceEditorTab('BR');
    } else if (nextMode === 'VE') {
      setPriceEditorTab('VE');
    } else {
      setPriceEditorTab(detectedRegion);
    }
  };

  const handleUpdateServicePrice = (targetRegion: RegionCode, serviceId: string, raw: string) => {
    const num = Number(raw);
    const safe = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
    setRegionalDraft((prev) => ({
      ...prev,
      pricesBRL:
        targetRegion === 'BR' ? { ...prev.pricesBRL, [serviceId]: safe } : prev.pricesBRL,
      pricesUSD:
        targetRegion === 'VE' ? { ...prev.pricesUSD, [serviceId]: safe } : prev.pricesUSD,
    }));
  };

  const handleResetRegionalPrices = (targetRegion: RegionCode) => {
    setRegionalDraft((prev) => ({
      ...prev,
      pricesBRL: targetRegion === 'BR' ? { ...DEFAULT_PRICES_BRL } : prev.pricesBRL,
      pricesUSD: targetRegion === 'VE' ? { ...DEFAULT_PRICES_USD } : prev.pricesUSD,
    }));
    onNotify(
      targetRegion === 'BR'
        ? tr(
            lang,
            'Valores sugeridos en Reales (R$) restaurados. Pulsa Guardar para aplicar.',
            'Valores sugeridos em Reais (R$) restaurados. Clique em Salvar para aplicar.',
          )
        : tr(
            lang,
            'Valores sugeridos en Dólares ($) restaurados. Pulsa Guardar para aplicar.',
            'Valores sugeridos em Dólares ($) restaurados. Clique em Salvar para aplicar.',
          ),
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const encodedRegional = encodeRegionalConfig(regionalDraft);
      const payload: ClinicSettings = {
        ...settingsForm,
        zoomMeetingUrl: encodedRegional,
      };
      await saveClinicSettings(payload);
      onSettingsUpdated(payload);
      onNotify(
        tr(
          lang,
          'Configuración, país y precios de Barbershopstyle guardados.',
          'Configurações, país e preços da Barbershopstyle salvos.',
        ),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible guardar la configuración.',
          'Não foi possível salvar as configurações.',
        ),
        'error',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeedingDemo(true);
    try {
      const created = await seedSampleClinicAppointments(
        user,
        allProfessionals.filter((p) => p.active),
        services,
        currency,
      );
      onNotify(
        created > 0
          ? tr(
              lang,
              `${created} reservas de ejemplo agregadas en ${currency} (pendientes 15% y confirmadas).`,
              `${created} agendamentos de exemplo adicionados em ${currency} (pendentes 15% e confirmados).`,
            )
          : tr(
              lang,
              'Los horarios de demostración ya están ocupados.',
              'Os horários de demonstração já estão ocupados.',
            ),
      );
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible cargar las reservas de ejemplo.',
          'Não foi possível carregar os agendamentos de exemplo.',
        ),
        'error',
      );
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleExportExcel = async () => {
    if (scopedAppointments.length === 0) {
      onNotify(
        tr(
          lang,
          'No hay reservas disponibles para exportar.',
          'Não há agendamentos disponíveis para exportar.',
        ),
        'error',
      );
      return;
    }
    setExportingExcel(true);
    try {
      await exportAppointmentsToExcel(scopedAppointments, activeShopLabel, lang, currency);
      onNotify(
        tr(
          lang,
          `Reporte Excel (.xlsx) estilizado exportado con Control de Ingresos y Resumen Ejecutivo (${scopedAppointments.length} registros · ${currency}).`,
          `Relatório Excel (.xlsx) estilizado exportado com Controle de Receitas e Resumo Executivo (${scopedAppointments.length} registros · ${currency}).`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible generar el archivo Excel.', 'Não foi possível gerar o arquivo Excel.'),
        'error',
      );
    } finally {
      setExportingExcel(false);
    }
  };

  const isSelectedTerminal =
    selectedAppointment &&
    !isAdmin &&
    (selectedAppointment.status === 'completed' || selectedAppointment.status === 'cancelled');

  // Strict 3-area separation: ZERO admin token issuance or staff approvals inside the Operator panel
  const navItems: {
    id: DashboardTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      shortLabel: tr(lang, 'Inicio', 'Início'),
      icon: LayoutDashboard,
    },
    {
      id: 'agenda',
      label: tr(lang, 'Agenda y Pagos', 'Agenda e Pagamentos'),
      shortLabel: 'Agenda',
      icon: CalendarDays,
      count: metrics.pendingCount > 0 ? metrics.pendingCount : undefined,
    },
    {
      id: 'finanzas',
      label: tr(lang, 'Ingresos', 'Financeiro'),
      shortLabel: tr(lang, 'Ingresos', 'Finanças'),
      icon: TrendingUp,
    },
    ...(isAdmin
      ? [
          {
            id: 'barberos' as const,
            label: tr(lang, 'Barberos', 'Barbeiros'),
            shortLabel: tr(lang, 'Barberos', 'Barbeiros'),
            icon: Scissors,
            count: scopedProfessionals.filter((p) => p.active).length || undefined,
          },
        ]
      : []),
    { id: 'pacientes', label: 'Clientes', shortLabel: 'Clientes', icon: Users },
    {
      id: 'configuracoes',
      label: tr(lang, 'Configuración', 'Configurações'),
      shortLabel: 'Config',
      icon: Settings,
    },
  ];

  const selectedPricing = selectedAppointment
    ? extractServicePricing(selectedAppointment, currency)
    : null;

  const styleNotePresets = useMemo(
    () =>
      lang === 'pt-BR'
        ? [
            'Degradê médio navalhado',
            'Barba com toalha quente e óleo',
            'Acabamento a tesoura no topo',
            'Finalizado com pomada matte',
          ]
        : STYLE_NOTE_PRESETS,
    [lang],
  );

  return (
    <div className="min-h-screen bg-[#F6F8FC] text-[#0F1D3A] flex flex-col lg:flex-row pb-20 lg:pb-0">
      {/* Desktop Official Barber Navy Sidebar */}
      <aside className="hidden lg:flex w-64 bg-[#132B54] text-white flex-col shrink-0 border-r border-[#0E2144]">
        <div className="h-[3px] w-full barber-pole-stripe shrink-0" aria-hidden="true" />
        <div className="h-16 px-5 flex items-center border-b border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="cursor-pointer"
          >
            <BarbershopLogo inverted />
          </button>
        </div>

        {/* Authenticated Barber / Admin Profile */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#C82333] text-white font-bold text-sm flex items-center justify-center shrink-0 ring-2 ring-white/20">
            {staffMember.displayName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">{staffMember.displayName}</p>
            <p className="text-xs text-blue-200/80 truncate">
              {isAdmin
                ? tr(lang, 'Responsable de Barbería', 'Responsável da Barbearia')
                : tr(lang, 'Barbero / Operador', 'Barbeiro / Operador')}
            </p>
          </div>
        </div>

        <nav
          aria-label={tr(lang, 'Navegación del panel de barbería', 'Navegação do painel da barbearia')}
          className="p-3 space-y-1.5 flex-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#C82333] text-white shadow-sm'
                    : 'text-blue-100/85 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`text-xs font-mono font-bold tabular-nums ${
                      active ? 'text-white' : 'text-blue-200'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Security & Native Excel Export Tile */}
        <div className="p-4 m-3 rounded-2xl bg-[#0E2144] border border-white/12 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#FF6B78] shrink-0" />
              <span>{tr(lang, 'Panel Barbero', 'Painel Barbeiro')}</span>
            </span>
            <span className="font-mono text-[11px] text-blue-200">
              {region} · {currency === 'BRL' ? 'R$' : '$'}
            </span>
          </div>
          <p className="text-[11px] text-blue-200/75 leading-relaxed">
            {tr(
              lang,
              'Control de cuotas del 15%, saldo 85% en local y reporte Excel ejecutivo.',
              'Controle de reservas de 15%, saldo 85% no local e relatório Excel executivo.',
            )}
          </p>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="w-full min-h-[40px] py-2 px-3 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {tr(lang, 'Exportar Excel (.XLSX)', 'Exportar Excel (.XLSX)')}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Barber-Pole Hairline */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/90 shrink-0">
          <div className="h-[3px] w-full barber-pole-stripe lg:hidden" aria-hidden="true" />
          <div className="h-14 lg:h-16 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden">
                <BarbershopLogo compact />
              </div>
              <h1 className="text-sm sm:text-base font-bold text-[#132B54] truncate">
                {tabTitles[activeTab]}
              </h1>
            </div>

            <div className="hidden md:block relative w-64 xl:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeTab === 'dashboard' && e.target.value.trim()) {
                    setActiveTab('agenda');
                  }
                }}
                placeholder={tr(
                  lang,
                  'Buscar cliente, código o servicio...',
                  'Buscar cliente, código ou serviço...',
                )}
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F8FC] border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#132B54]"
              />
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Compact PT / ES Switch */}
              <div
                role="group"
                aria-label="Idioma"
                className="inline-flex p-0.5 rounded-xl bg-[#EEF3FA] border border-slate-200 text-[11px] font-bold"
              >
                <button
                  type="button"
                  onClick={() => onChangeLang('pt-BR')}
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                    lang === 'pt-BR' ? 'bg-[#132B54] text-white' : 'text-slate-600 hover:text-[#132B54]'
                  }`}
                >
                  PT
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('es-VE')}
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                    lang === 'es-VE' ? 'bg-[#132B54] text-white' : 'text-slate-600 hover:text-[#132B54]'
                  }`}
                >
                  ES
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setManualModalPrefill(null);
                  setShowManualModal(true);
                }}
                className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-semibold text-white bg-[#C82333] hover:bg-[#A61B29] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {tr(lang, 'Nueva Reserva', 'Nova Reserva')}
              </button>

              <button
                type="button"
                onClick={() => setShowAlertsDrawer(true)}
                aria-label={tr(
                  lang,
                  'Pagos pendientes por validar',
                  'Pagamentos pendentes de validação',
                )}
                className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-[#132B54] bg-[#EEF3FA] hover:bg-blue-100/80 transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {totalAlertsCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C82333] text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                    {totalAlertsCount > 9 ? '9+' : totalAlertsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onBackToPatient}
                className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 px-3 text-xs font-semibold text-[#132B54] bg-[#EEF3FA] hover:bg-blue-100/80 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                {tr(lang, 'Portal Clientes', 'Portal Clientes')}
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">{tr(lang, 'Salir', 'Sair')}</span>
              </button>
            </div>
          </div>

          {/* Comfortable Dynamic Workspace Tab Strip */}
          <div className="px-4 sm:px-6 py-2 bg-[#F6F8FC]/85 border-t border-slate-200/70">
            <div
              role="tablist"
              aria-label={tr(lang, 'Secciones rápidas del panel', 'Seções rápidas do painel')}
              className="flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#132B54] text-white shadow-xs'
                        : 'bg-white text-slate-600 border border-slate-200/90 hover:border-[#132B54]/40 hover:text-[#132B54]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#FF6B78]' : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                    {item.count !== undefined && (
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
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {/* ==================== TAB 1: DASHBOARD ==================== */}
          {activeTab === 'dashboard' && (
            <div key="dash-overview" className="space-y-5 tab-panel-enter">
              {/* Official Barber Navy Hero Banner */}
              <section className="rounded-2xl bg-gradient-to-r from-[#0E2144] via-[#132B54] to-[#1D3E78] text-white p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5 border border-[#0E2144]">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                      {tr(lang, `Hola, ${staffMember.displayName}`, `Olá, ${staffMember.displayName}`)}
                    </h2>
                    {registeredShops.length > 1 && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/15">
                        <Store className="w-3.5 h-3.5 text-[#FF6B78]" />
                        <select
                          aria-label={tr(lang, 'Filtrar barbería', 'Filtrar barbearia')}
                          value={selectedShopSlug}
                          onChange={(e) => {
                            setSelectedShopSlug(e.target.value);
                            setBarberFilter('all');
                          }}
                          className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
                        >
                          <option value="all" className="text-[#0F1D3A]">
                            {tr(lang, `Todas las barberías (${registeredShops.length})`, `Todas as barbearias (${registeredShops.length})`)}
                          </option>
                          {registeredShops.map((shop) => (
                            <option key={shop.slug} value={shop.slug} className="text-[#0F1D3A]">
                              {shop.shopName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300">
                    {activeShopLabel} ·{' '}
                    {tr(
                      lang,
                      'Confirmación 15%, combos de 2 horarios (60 min) y control administrativo de ingresos',
                      'Confirmação 15%, combos de 2 horários (60 min) e controle administrativo de receitas',
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1.5 text-xs text-blue-200/90">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Globe className="w-3.5 h-3.5" />
                      {getRegionDisplayLabel(region, lang)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {tr(lang, 'Citas hoy:', 'Hoje:')}{' '}
                      <strong className="font-mono">{metrics.todayCount}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      PIX: {activeShopPixKey}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setManualModalPrefill(null);
                      setShowManualModal(true);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-white text-[#0F1D3A] hover:bg-slate-100 text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#C82333]" />
                    {tr(lang, 'Nueva Reserva', 'Nova Reserva')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBlockModal(true)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    {tr(lang, 'Bloquear Horarios', 'Bloquear Horários')}
                  </button>
                  <button
                    type="button"
                    disabled={exportingExcel}
                    onClick={() => void handleExportExcel()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    {exportingExcel ? tr(lang, 'Generando...', 'Gerando...') : 'Excel (.xlsx)'}
                  </button>
                </div>
              </section>

              {/* 1-Hour Advance Reminder Alert Banner for Staff */}
              {upcomingReminders1h.length > 0 && (
                <section className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <Bell className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-amber-950">
                        {tr(
                          lang,
                          `${upcomingReminders1h.length} cita(s) en la próxima hora esperando confirmación del cliente`,
                          `${upcomingReminders1h.length} agendamento(s) na próxima hora aguardando confirmação do cliente`,
                        )}
                      </p>
                      <p className="text-xs text-amber-800 mt-0.5">
                        {tr(
                          lang,
                          'Envía recordatorio de 1 hora por WhatsApp o Correo. Si no comparece, el 15% queda retenido como agendamiento abandonado.',
                          'Envie lembrete de 1 hora por WhatsApp ou E-mail. Em caso de não comparecimento, os 15% ficam retidos como agendamento abandonado.',
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {upcomingReminders1h.slice(0, 2).map((remAppt) => {
                      const remPricing = extractServicePricing(remAppt, currency);
                      return (
                        <a
                          key={remAppt.id}
                          href={buildWhatsAppUrl(
                            remAppt.patientWhatsapp,
                            buildReminderMessage(
                              remAppt,
                              activeShopLabel,
                              lang,
                              remPricing.currency,
                              activeShopPixKey,
                            ),
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void handleMarkWhatsappReminderSent(remAppt)}
                          className="min-h-[38px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          {remAppt.time} · {remAppt.patientName.split(' ')[0]}
                        </a>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 4 REQUIRED FINANCIAL & APPOINTMENT KPIs */}
              <section
                aria-label={tr(
                  lang,
                  'Resumen financiero y de citas',
                  'Resumo financeiro e de agendamentos',
                )}
                className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4"
              >
                {/* KPI 1: Total recaudado (15%) */}
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('confirmed');
                    setCalendarScope('todas');
                    setActiveTab('agenda');
                  }}
                  className="bg-white border border-slate-200/90 hover:border-emerald-500 rounded-2xl p-5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {tr(lang, 'Total recaudado (15%)', 'Total arrecadado (15%)')}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                      {formatCurrency(metrics.collectedDeposit15, currency)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                      {tr(lang, 'Por validar:', 'A validar:')}{' '}
                      {formatCurrency(metrics.pendingDeposit15, currency)}
                    </p>
                  </div>
                  <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </span>
                </button>

                {/* KPI 2: Saldo por cobrar en local (85%) */}
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setCalendarScope('todas');
                    setActiveTab('agenda');
                  }}
                  className="bg-white border border-slate-200/90 hover:border-[#132B54] rounded-2xl p-5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {tr(
                        lang,
                        'Saldo por cobrar en local (85%)',
                        'Saldo a receber no local (85%)',
                      )}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1D3A] mt-1">
                      {formatCurrency(metrics.pendingBalance85, currency)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                      {tr(lang, 'De confirmadas:', 'De confirmadas:')}{' '}
                      {formatCurrency(metrics.confirmedBalance85, currency)}
                    </p>
                  </div>
                  <span className="w-10 h-10 rounded-xl bg-slate-100 text-[#0F1D3A] flex items-center justify-center shrink-0">
                    <Wallet className="w-5 h-5" />
                  </span>
                </button>

                {/* KPI 3: Citas pendientes */}
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('pending');
                    setCalendarScope('todas');
                    setActiveTab('agenda');
                  }}
                  className="bg-white border border-slate-200/90 hover:border-[#C82333] rounded-2xl p-5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {tr(lang, 'Citas pendientes', 'Agendamentos pendentes')}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-[#C82333] mt-1">
                      {String(metrics.pendingCount).padStart(2, '0')}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {getStatusLabel('scheduled', lang)}
                    </p>
                  </div>
                  <span className="w-10 h-10 rounded-xl bg-red-50 text-[#C82333] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </span>
                </button>

                {/* KPI 4: Citas confirmadas */}
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('confirmed');
                    setCalendarScope('todas');
                    setActiveTab('agenda');
                  }}
                  className="bg-white border border-slate-200/90 hover:border-emerald-600 rounded-2xl p-5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      {tr(lang, 'Citas confirmadas', 'Agendamentos confirmados')}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1D3A] mt-1">
                      {String(metrics.confirmedCount).padStart(2, '0')}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {metrics.completedCount}{' '}
                      {tr(lang, 'completada(s) en silla', 'concluída(s) na cadeira')}
                    </p>
                  </div>
                  <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <BadgeCheck className="w-5 h-5" />
                  </span>
                </button>
              </section>

              {/* Middle Split: Schedule Grid + Pending 15% Validation Queue */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Daily Hourly Schedule Grid */}
                <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                      <CalendarDays className="w-4 h-4 text-[#C82333]" />
                      {tr(lang, 'Agenda por Horario', 'Agenda por Horário')}
                    </h3>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                      {weekDays.slice(0, 5).map((d) => (
                        <button
                          key={d.iso}
                          type="button"
                          onClick={() => setSelectedDayIso(d.iso)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap cursor-pointer ${
                            selectedDayIso === d.iso
                              ? 'bg-[#132B54] text-white'
                              : 'text-slate-600 hover:text-[#0F1D3A]'
                          }`}
                        >
                          {d.weekday} {d.dayNum}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden max-h-[540px] overflow-y-auto">
                    {calendarSlots.map((hour) => {
                      const slotMinutes = getSlotBucketMinutes(hour);
                      const matching = scopedAppointments.filter(
                        (a) =>
                          a.date === selectedDayIso &&
                          getSlotBucketMinutes(a.time) === slotMinutes &&
                          a.status !== 'cancelled',
                      );
                      const comboContinuations = scopedAppointments.filter((a) => {
                        if (a.date !== selectedDayIso || a.status === 'cancelled') return false;
                        const pr = extractServicePricing(a, currency);
                        if (pr.slotsRequired < 2) return false;
                        const nextSlot = getNextHalfHourSlot(a.time);
                        return nextSlot ? getSlotBucketMinutes(nextSlot) === slotMinutes : false;
                      });
                      const blocked = blockedSlots.filter(
                        (b) =>
                          b.date === selectedDayIso &&
                          getSlotBucketMinutes(b.time) === slotMinutes,
                      );
                      return (
                        <div
                          key={hour}
                          className="grid grid-cols-12 items-center min-h-[46px] px-3 py-1.5 gap-3 hover:bg-slate-50/70"
                        >
                          <span className="col-span-3 sm:col-span-2 text-xs font-mono font-semibold text-slate-500 tabular-nums">
                            {hour}
                          </span>
                          <div className="col-span-9 sm:col-span-10 flex flex-wrap items-center gap-2">
                            {matching.map((appt) => {
                              const confirmed = isAppointmentConfirmed(appt.status);
                              const pricing = extractServicePricing(appt, currency);
                              const attended1h = isAttendanceConfirmed(appt);
                              return (
                                <button
                                  key={appt.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(appt.id);
                                    setActiveTab('agenda');
                                  }}
                                  className={`px-3 py-2 rounded-xl text-left text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                                    confirmed
                                      ? 'bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                                      : 'bg-red-50 text-[#7F1D1D] hover:bg-red-100'
                                  }`}
                                >
                                  {confirmed ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  ) : (
                                    <Clock className="w-3.5 h-3.5 text-[#C82333] shrink-0" />
                                  )}
                                  <span className="truncate max-w-[130px]">
                                    {appt.patientName}
                                  </span>
                                  <span className="font-mono text-[11px] opacity-80">
                                    {formatSlotRangeLabel(appt.time, pricing.slotsRequired)} ·{' '}
                                    {formatCurrency(pricing.deposit15, pricing.currency)}
                                  </span>
                                  {pricing.slotsRequired === 2 && (
                                    <span className="font-mono text-[10px] font-bold text-[#132B54]">
                                      2×30m
                                    </span>
                                  )}
                                  {attended1h && (
                                    <span className="text-[10px] font-bold text-emerald-700">
                                      1h ✓
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                            {comboContinuations.map((appt) => (
                              <button
                                key={`${appt.id}-cont`}
                                type="button"
                                onClick={() => {
                                  setSelectedId(appt.id);
                                  setActiveTab('agenda');
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-[#EEF3FA] border border-[#132B54]/20 text-[#132B54] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <span>
                                  ↳ {tr(lang, 'Combo (2º bloque)', 'Combo (2º bloco)')} ·{' '}
                                  {appt.patientName}
                                </span>
                              </button>
                            ))}
                            {blocked.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => setShowBlockModal(true)}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span className="truncate max-w-[160px]">
                                  {b.blockReason || tr(lang, 'Bloqueado', 'Bloqueado')} ({b.time})
                                </span>
                              </button>
                            ))}
                            {matching.length === 0 &&
                              comboContinuations.length === 0 &&
                              blocked.length === 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualModalPrefill({ date: selectedDayIso, time: hour });
                                    setShowManualModal(true);
                                  }}
                                  className="text-xs text-slate-400 hover:text-[#C82333] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  {tr(lang, 'Disponible', 'Disponível')}
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Pending 15% Validation Queue */}
                <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F1D3A]">
                        {tr(
                          lang,
                          `Validar Pagos del 15% (${pendingPaymentQueue.length})`,
                          `Validar Pagamentos de 15% (${pendingPaymentQueue.length})`,
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'Confirma el comprobante para pasar la cita a Confirmada',
                          'Confirme o comprovante para passar a reserva para Confirmada',
                        )}
                      </p>
                    </div>
                  </div>

                  {loadingAppointments ? (
                    <p className="p-6 text-xs text-slate-500">
                      {tr(lang, 'Cargando reservas...', 'Carregando agendamentos...')}
                    </p>
                  ) : pendingPaymentQueue.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                      <p className="text-sm font-semibold text-[#0F1D3A]">
                        {tr(
                          lang,
                          'Sin pagos pendientes por validar',
                          'Sem pagamentos pendentes de validação',
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {tr(
                          lang,
                          'Todas las reservas activas tienen su 15% confirmado.',
                          'Todas as reservas ativas estão com os 15% confirmados.',
                        )}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                      {pendingPaymentQueue.slice(0, 6).map((appt) => {
                        const pricing = extractServicePricing(appt, currency);
                        const cur = pricing.currency;
                        return (
                          <div key={appt.id} className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-mono text-slate-500 tabular-nums">
                                  {formatDatePtBr(appt.date)} · {appt.time} · {appt.protocol}
                                </p>
                                <p className="text-sm font-bold text-[#0F1D3A] truncate mt-0.5">
                                  {appt.patientName}
                                </p>
                                <p className="text-xs text-slate-600 truncate">
                                  {pricing.serviceName} · {appt.professionalName}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-[11px] text-slate-500 block">
                                  {tr(lang, 'Reserva 15%', 'Reserva 15%')}
                                </span>
                                <span className="font-mono text-sm font-bold text-[#C82333] tabular-nums">
                                  {formatCurrency(pricing.deposit15, cur)}
                                </span>
                              </div>
                            </div>

                            {pricing.paymentReference ? (
                              <div className="px-3 py-2 rounded-xl bg-red-50/80 border border-red-200/80 text-xs flex items-center justify-between gap-2">
                                <span className="text-[#7F1D1D] font-medium truncate">
                                  {tr(lang, 'Comprobante:', 'Comprovante:')}{' '}
                                  <strong className="font-mono">{pricing.paymentReference}</strong>
                                </span>
                                {pricing.paymentMethod && (
                                  <span className="text-[11px] text-[#A61B29] shrink-0">
                                    {pricing.paymentMethod}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500">
                                {tr(
                                  lang,
                                  'El cliente aún no adjunta referencia · Puedes validar si recibiste el pago por WhatsApp.',
                                  'Cliente ainda não informou referência · Você pode validar se recebeu o comprovante no WhatsApp.',
                                )}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={confirmingId === appt.id}
                                onClick={() => void handleValidateDeposit15(appt)}
                                className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {confirmingId === appt.id
                                  ? tr(lang, 'Confirmando...', 'Confirmando...')
                                  : tr(lang, 'Validar 15% y Confirmar', 'Validar 15% e Confirmar')}
                              </button>
                              <a
                                href={buildWhatsAppUrl(
                                  appt.patientWhatsapp,
                                  buildReminderMessage(
                                    appt,
                                    activeShopLabel,
                                    lang,
                                    cur,
                                    activeShopPixKey,
                                  ),
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-[#15803D]" />
                                WhatsApp
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedId(appt.id);
                                  setActiveTab('agenda');
                                }}
                                className="min-h-[38px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                              >
                                {tr(lang, 'Detalle', 'Detalhe')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* ==================== TAB 2: AGENDA Y VALIDACIÓN 15% ==================== */}
          {activeTab === 'agenda' && (
            <div key="dash-agenda" className="space-y-4 tab-panel-enter">
              {/* Filter Bar */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label={tr(lang, 'Filtros de estado', 'Filtros de status')}
                  className="flex items-center gap-1.5 p-1 bg-[#EEF3FA] border border-slate-200/80 rounded-2xl overflow-x-auto no-scrollbar max-w-full"
                >
                  {(
                    [
                      { id: 'all', label: tr(lang, `Todas (${scopedAppointments.length})`, `Todas (${scopedAppointments.length})`) },
                      { id: 'pending', label: tr(lang, `Pendientes 15% (${metrics.pendingCount})`, `Pendentes 15% (${metrics.pendingCount})`) },
                      { id: 'confirmed', label: `Confirmadas (${metrics.confirmedCount})` },
                      { id: 'completed', label: tr(lang, `Completadas (${metrics.completedCount})`, `Concluídas (${metrics.completedCount})`) },
                      { id: 'cancelled', label: `Canceladas (${metrics.cancelledCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      role="tab"
                      aria-selected={statusFilter === f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === f.id
                          ? 'bg-[#132B54] text-white shadow-xs'
                          : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {scopedProfessionals.length > 1 && (
                    <select
                      value={barberFilter}
                      onChange={(e) => setBarberFilter(e.target.value)}
                      aria-label={tr(lang, 'Filtrar por barbero', 'Filtrar por barbeiro')}
                      className="min-h-[36px] px-3 text-xs border border-slate-200 rounded-xl bg-white"
                    >
                      <option value="all">
                        {tr(lang, 'Todos los barberos', 'Todos os barbeiros')}
                      </option>
                      {scopedProfessionals.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setCalendarScope((prev) => (prev === 'dia' ? 'todas' : 'dia'))
                    }
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                      calendarScope === 'dia'
                        ? 'bg-red-50 border-red-300 text-[#991B1B]'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {calendarScope === 'dia'
                      ? `${tr(lang, 'Solo', 'Somente')} ${formatDatePtBr(selectedDayIso)}`
                      : tr(lang, 'Todas las fechas', 'Todas as datas')}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowBlockModal(true)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Bloquear
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportExcel()}
                    className="min-h-[36px] px-3 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Excel
                  </button>
                </div>
              </div>

              {/* Appointments Table + Right Inspector */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div
                  className={`${
                    selectedAppointment ? 'xl:col-span-7' : 'xl:col-span-12'
                  } bg-white border border-slate-200/90 rounded-2xl overflow-hidden`}
                >
                  {loadingAppointments ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                      {tr(lang, 'Cargando agenda de barbería...', 'Carregando agenda da barbearia...')}
                    </div>
                  ) : filteredAppointments.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <Scissors className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="text-sm font-semibold text-[#0F1D3A]">
                        {tr(lang, 'No hay citas en este filtro.', 'Nenhum agendamento neste filtro.')}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter('all');
                          setBarberFilter('all');
                          setCalendarScope('todas');
                          setSearchQuery('');
                        }}
                        className="text-xs font-semibold text-[#C82333] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Restablecer filtros', 'Limpar filtros')}
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {filteredAppointments.map((appt) => {
                        const pricing = extractServicePricing(appt, currency);
                        const cur = pricing.currency;
                        const isPending = isAppointmentPendingPayment(appt.status);
                        const isConfirmed = isAppointmentConfirmed(appt.status);
                        const isNoShow = isAppointmentNoShow(appt);
                        const attended1h = isAttendanceConfirmed(appt);
                        const in1hWindow =
                          appt.status === 'in_progress' &&
                          !attended1h &&
                          isAppointmentWithinReminderWindow(appt.date, appt.time);
                        const isSelected = selectedAppointment?.id === appt.id;
                        return (
                          <div
                            key={appt.id}
                            onClick={() => setSelectedId(appt.id)}
                            className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors cursor-pointer ${
                              isSelected ? 'bg-[#EEF3FA]/70' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-[#0F1D3A] tabular-nums">
                                  {formatDatePtBr(appt.date)} ·{' '}
                                  {formatSlotRangeLabel(appt.time, pricing.slotsRequired)}
                                </span>
                                {pricing.slotsRequired === 2 && (
                                  <span className="font-mono text-[11px] font-bold text-[#132B54]">
                                    · 2×30m
                                  </span>
                                )}
                                <span className="font-mono text-slate-400">{appt.protocol}</span>
                                <span
                                  className={`font-semibold ${
                                    isNoShow
                                      ? 'text-amber-700'
                                      : appt.status === 'cancelled'
                                        ? 'text-red-600'
                                        : isConfirmed
                                          ? 'text-emerald-700'
                                          : 'text-[#C82333]'
                                  }`}
                                >
                                  · {getStatusLabel(appt.status, lang, appt)}
                                </span>
                                {attended1h && (
                                  <span className="text-[11px] font-bold text-emerald-700">
                                    · {tr(lang, 'Asistencia 1h ✓', 'Presença 1h ✓')}
                                  </span>
                                )}
                                {in1hWindow && (
                                  <span className="text-[11px] font-bold text-amber-700">
                                    · {tr(lang, 'Recordatorio 1h', 'Lembrete 1h')}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-bold text-[#0F1D3A] truncate">
                                {appt.patientName}{' '}
                                <span className="font-normal text-slate-500">
                                  — {pricing.serviceName} ({pricing.durationMin} min)
                                </span>
                              </p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {appt.professionalName} · Total{' '}
                                {formatCurrency(pricing.totalPrice, cur)} ·{' '}
                                <strong className="text-[#C82333]">
                                  15%: {formatCurrency(pricing.deposit15, cur)}
                                </strong>{' '}
                                · Local 85%: {formatCurrency(pricing.balance85, cur)}
                              </p>
                            </div>

                            <div
                              className="flex flex-wrap items-center gap-2 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {isPending && (
                                <button
                                  type="button"
                                  disabled={confirmingId === appt.id}
                                  onClick={() => void handleValidateDeposit15(appt)}
                                  className="min-h-[36px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {confirmingId === appt.id
                                    ? tr(lang, 'Validando...', 'Validando...')
                                    : tr(lang, 'Validar 15%', 'Validar 15%')}
                                </button>
                              )}
                              <a
                                href={buildWhatsAppUrl(
                                  appt.patientWhatsapp,
                                  buildReminderMessage(
                                    appt,
                                    activeShopLabel,
                                    lang,
                                    cur,
                                    activeShopPixKey,
                                  ),
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => void handleMarkWhatsappReminderSent(appt)}
                                className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-[#15803D]" />
                                WhatsApp
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Appointment Payment & Barber Inspector */}
                {selectedAppointment && selectedPricing && (
                  <div className="fixed inset-0 z-50 bg-[#0B1730]/55 backdrop-blur-xs flex items-end xl:static xl:z-auto xl:bg-transparent xl:backdrop-blur-none xl:block xl:col-span-5">
                    <div className="w-full bg-white rounded-t-3xl xl:rounded-2xl border border-slate-200 overflow-hidden max-h-[90vh] xl:max-h-none flex flex-col">
                      <div className="xl:hidden pt-3 pb-1 flex justify-center">
                        <div className="w-10 h-1.5 rounded-full bg-slate-200" />
                      </div>
                      <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {selectedAppointment.protocol} ·{' '}
                            {formatDatePtBr(selectedAppointment.date)} ·{' '}
                            {formatSlotRangeLabel(
                              selectedAppointment.time,
                              selectedPricing.slotsRequired,
                            )}
                          </p>
                          <h3 className="text-base font-bold text-[#0F1D3A] truncate mt-0.5">
                            {selectedAppointment.patientName}
                          </h3>
                          <p className="text-xs text-slate-500 font-mono truncate">
                            {selectedAppointment.patientWhatsapp}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedId(null)}
                          aria-label={tr(lang, 'Cerrar detalle', 'Fechar detalhes')}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="p-5 space-y-5 overflow-y-auto">
                        {/* Service & 15% / 85% Breakdown Card */}
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-[#0F1D3A]">
                                {selectedPricing.serviceName}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {selectedPricing.durationMin} min
                                {selectedPricing.slotsRequired === 2
                                  ? tr(lang, ' (2 bloques × 30 min)', ' (2 blocos × 30 min)')
                                  : ''}{' '}
                                · {tr(lang, 'Barbero', 'Barbeiro')}:{' '}
                                {selectedAppointment.professionalName}
                              </p>
                            </div>
                            <span
                              className={`text-xs font-bold text-right ${
                                isAppointmentNoShow(selectedAppointment)
                                  ? 'text-amber-700'
                                  : isAppointmentConfirmed(selectedAppointment.status)
                                    ? 'text-emerald-700'
                                    : selectedAppointment.status === 'cancelled'
                                      ? 'text-red-600'
                                      : 'text-[#C82333]'
                              }`}
                            >
                              {getStatusLabel(selectedAppointment.status, lang, selectedAppointment)}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-xs">
                            <div>
                              <span className="text-slate-500 block">Total</span>
                              <strong className="font-mono text-sm text-[#0F1D3A] tabular-nums">
                                {formatCurrency(
                                  selectedPricing.totalPrice,
                                  selectedPricing.currency,
                                )}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#C82333] font-semibold block">
                                Reserva 15%
                              </span>
                              <strong className="font-mono text-sm text-[#C82333] tabular-nums">
                                {formatCurrency(
                                  selectedPricing.deposit15,
                                  selectedPricing.currency,
                                )}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">
                                {tr(lang, 'En local 85%', 'No local 85%')}
                              </span>
                              <strong className="font-mono text-sm text-[#0F1D3A] tabular-nums">
                                {formatCurrency(
                                  selectedPricing.balance85,
                                  selectedPricing.currency,
                                )}
                              </strong>
                            </div>
                          </div>

                          {(selectedPricing.paymentReference || selectedPricing.paymentMethod) && (
                            <div className="pt-2 border-t border-slate-200/80 text-xs space-y-0.5">
                              {selectedPricing.paymentMethod && (
                                <p className="text-slate-600">
                                  {tr(lang, 'Método reportado:', 'Forma informada:')}{' '}
                                  <strong className="text-[#0F1D3A]">
                                    {selectedPricing.paymentMethod}
                                  </strong>
                                </p>
                              )}
                              {selectedPricing.paymentReference && (
                                <p className="text-slate-600">
                                  {tr(lang, 'Comprobante / Ref.:', 'Comprovante / Ref.:')}{' '}
                                  <strong className="font-mono text-[#0F1D3A]">
                                    {selectedPricing.paymentReference}
                                  </strong>
                                </p>
                              )}
                            </div>
                          )}

                          {selectedAppointment.triage.additionalNotes && (
                            <p className="pt-2 border-t border-slate-200/80 text-xs text-slate-700">
                              <strong className="text-[#0F1D3A]">
                                {tr(lang, 'Nota del cliente:', 'Nota do cliente:')}
                              </strong>{' '}
                              {selectedAppointment.triage.additionalNotes}
                            </p>
                          )}
                        </div>

                        {/* Primary 15% Validation CTA when Pending */}
                        {isAppointmentPendingPayment(selectedAppointment.status) && (
                          <button
                            type="button"
                            disabled={confirmingId === selectedAppointment.id}
                            onClick={() =>
                              void handleValidateDeposit15(
                                selectedAppointment,
                                validationNoteDraft,
                              )
                            }
                            className="w-full min-h-[46px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {confirmingId === selectedAppointment.id
                              ? tr(lang, 'Confirmando pago...', 'Confirmando pagamento...')
                              : tr(
                                  lang,
                                  `Validar pago 15% (${formatCurrency(selectedPricing.deposit15, selectedPricing.currency)}) y Confirmar`,
                                  `Validar sinal 15% (${formatCurrency(selectedPricing.deposit15, selectedPricing.currency)}) e Confirmar`,
                                )}
                          </button>
                        )}

                        {/* 1-Hour Attendance Status / No-Show Notice */}
                        {selectedAppointment.status === 'in_progress' && (
                          <div
                            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 border ${
                              isAttendanceConfirmed(selectedAppointment)
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-amber-50 border-amber-200 text-amber-900'
                            }`}
                          >
                            <span className="font-semibold">
                              {isAttendanceConfirmed(selectedAppointment)
                                ? tr(
                                    lang,
                                    'Asistencia confirmada por el cliente (recordatorio 1h)',
                                    'Presença confirmada pelo cliente (lembrete 1h)',
                                  )
                                : tr(
                                    lang,
                                    'Recordatorio 1h: esperando confirmación de asistencia del cliente',
                                    'Lembrete 1h: aguardando confirmação de presença do cliente',
                                  )}
                            </span>
                            {isAttendanceConfirmed(selectedAppointment) ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                            ) : (
                              <Bell className="w-4 h-4 text-amber-700 shrink-0" />
                            )}
                          </div>
                        )}

                        {isAppointmentNoShow(selectedAppointment) && (
                          <div className="rounded-xl px-3.5 py-2.5 text-xs bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                            <span>
                              <strong>
                                {tr(
                                  lang,
                                  'Valor pago de agendamiento abandonado:',
                                  'Valor pago de agendamento abandonado:',
                                )}
                              </strong>{' '}
                              {formatCurrency(selectedPricing.deposit15, selectedPricing.currency)}{' '}
                              {tr(
                                lang,
                                'retenido en caja por no comparecencia.',
                                'retido em caixa por não comparecimento.',
                              )}
                            </span>
                          </div>
                        )}

                        {/* Quick Actions */}
                        <div className="grid grid-cols-2 gap-2">
                          <a
                            href={buildWhatsAppUrl(
                              selectedAppointment.patientWhatsapp,
                              buildReminderMessage(
                                selectedAppointment,
                                activeShopLabel,
                                lang,
                                selectedPricing.currency,
                                activeShopPixKey,
                              ),
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              void handleMarkWhatsappReminderSent(selectedAppointment)
                            }
                            className="min-h-[40px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            {tr(lang, 'Enviar WhatsApp', 'Enviar WhatsApp')}
                          </a>
                          <button
                            type="button"
                            disabled={sendingEmailReminder}
                            onClick={() => void handleSendEmailReminder(selectedAppointment)}
                            className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {sendingEmailReminder
                              ? tr(lang, 'Enviando...', 'Enviando...')
                              : tr(lang, 'Recordar Correo', 'Lembrar E-mail')}
                          </button>
                          {!isSelectedTerminal && (
                            <button
                              type="button"
                              onClick={() => setRescheduleTarget(selectedAppointment)}
                              className="min-h-[40px] px-3 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200/80 text-[#991B1B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <CalendarClock className="w-3.5 h-3.5" />
                              {tr(lang, 'Reprogramar', 'Remarcar')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setDocumentState({
                                appointment: {
                                  ...selectedAppointment,
                                  diagnosis: validationNoteDraft,
                                  clinicalNotes: barberNotesDraft,
                                  prescriptionSummary: settlementDraft,
                                },
                                template: 'comprobante_reserva',
                              })
                            }
                            className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            {tr(lang, 'Comprobante PDF', 'Comprovante PDF')}
                          </button>
                        </div>

                        {fallbackReminderGmailUrl && (
                          <a
                            href={fallbackReminderGmailUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {tr(lang, 'Abrir recordatorio en Gmail Web', 'Abrir lembrete no Gmail Web')}
                          </a>
                        )}

                        {/* Barber Notes & Settlement Editor */}
                        <div className="space-y-3 pt-2 border-t border-slate-100">
                          {!isSelectedTerminal && (
                            <div className="space-y-1.5">
                              <span className="text-[11px] font-bold text-[#0F1D3A]">
                                {tr(lang, 'Notas rápidas de estación', 'Notas rápidas da cadeira')}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {styleNotePresets.map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() =>
                                      setBarberNotesDraft((prev) =>
                                        prev.trim() ? `${prev.trim()} · ${preset}` : preset,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-[#C82333] text-[11px] font-medium text-slate-700 cursor-pointer"
                                  >
                                    + {preset}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {tr(
                                lang,
                                'Nota de validación del pago (15%)',
                                'Nota de validação do sinal (15%)',
                              )}
                            </label>
                            <input
                              type="text"
                              disabled={Boolean(isSelectedTerminal)}
                              maxLength={LIMITS.diagnosis}
                              value={validationNoteDraft}
                              onChange={(e) => setValidationNoteDraft(e.target.value)}
                              placeholder={tr(
                                lang,
                                'Ej.: Transferencia 15% validada en cuenta',
                                'Ex.: PIX 15% validado em conta',
                              )}
                              className="w-full min-h-[40px] px-3 text-xs border border-slate-300 rounded-xl disabled:bg-slate-50"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {tr(
                                lang,
                                'Notas de corte / estilo del barbero',
                                'Anotações de corte / estilo do barbeiro',
                              )}
                            </label>
                            <textarea
                              rows={2}
                              disabled={Boolean(isSelectedTerminal)}
                              maxLength={LIMITS.clinicalNotes}
                              value={barberNotesDraft}
                              onChange={(e) => setBarberNotesDraft(e.target.value)}
                              placeholder={tr(
                                lang,
                                'Peine utilizado, acabado de barba, productos...',
                                'Pente utilizado, acabamento de barba, produtos...',
                              )}
                              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl disabled:bg-slate-50"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {tr(lang, 'Cierre de caja en local (85%)', 'Fechamento no local (85%)')}
                            </label>
                            <input
                              type="text"
                              disabled={Boolean(isSelectedTerminal)}
                              maxLength={LIMITS.prescriptionSummary}
                              value={settlementDraft}
                              onChange={(e) => setSettlementDraft(e.target.value)}
                              placeholder={tr(
                                lang,
                                `Ej.: 85% (${formatCurrency(selectedPricing.balance85, selectedPricing.currency)}) cobrado en efectivo/tarjeta`,
                                `Ex.: 85% (${formatCurrency(selectedPricing.balance85, selectedPricing.currency)}) recebido no cartão/dinheiro`,
                              )}
                              className="w-full min-h-[40px] px-3 text-xs border border-slate-300 rounded-xl disabled:bg-slate-50"
                            />
                          </div>

                          {!isSelectedTerminal && (
                            <div className="space-y-2.5 pt-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={savingRecord}
                                    onClick={() => void handleSaveBarberProgress()}
                                    className="min-h-[40px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    {tr(lang, 'Guardar', 'Salvar')}
                                  </button>
                                  {selectedAppointment.status !== 'completed' &&
                                    selectedAppointment.status !== 'cancelled' && (
                                      <button
                                        type="button"
                                        disabled={savingRecord}
                                        onClick={() => void handleSaveBarberProgress('completed')}
                                        className="min-h-[40px] px-3.5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold cursor-pointer"
                                      >
                                        {tr(lang, 'Completar (85% cobrado)', 'Concluir (85% pago)')}
                                      </button>
                                    )}
                                </div>

                                {selectedAppointment.status !== 'cancelled' &&
                                  (confirmCancelSelected ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleCancelSelected()}
                                      className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      {tr(lang, 'Confirmar cancelación', 'Confirmar cancelamento')}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelSelected(true)}
                                      className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                                    >
                                      {tr(lang, 'Cancelar cita', 'Cancelar reserva')}
                                    </button>
                                  ))}
                              </div>

                              {/* No-Show Forfeiture Action: retains 15% as Valor pago de agendamiento abandonado */}
                              {selectedAppointment.status === 'in_progress' && (
                                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] text-amber-800">
                                    {tr(
                                      lang,
                                      '¿Cliente no compareció? Retiene el 15% en Ingresos.',
                                      'Cliente não compareceu? Retém os 15% no Financeiro.',
                                    )}
                                  </span>
                                  {confirmNoShowSelected ? (
                                    <button
                                      type="button"
                                      disabled={markingNoShow}
                                      onClick={() => void handleMarkNoShowSelected()}
                                      className="min-h-[36px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      {markingNoShow
                                        ? tr(lang, 'Registrando...', 'Registrando...')
                                        : tr(
                                            lang,
                                            `Confirmar No Asistió (Retener ${formatCurrency(selectedPricing.deposit15, selectedPricing.currency)})`,
                                            `Confirmar Falta (Reter ${formatCurrency(selectedPricing.deposit15, selectedPricing.currency)})`,
                                          )}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmNoShowSelected(true)}
                                      className="min-h-[36px] px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                                      {tr(
                                        lang,
                                        'No asistió · Retener 15%',
                                        'Não compareceu · Reter 15%',
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 3: CONTROL ADMINISTRATIVO DE INGRESOS ==================== */}
          {activeTab === 'finanzas' && (
            <div key="dash-finanzas" className="tab-panel-enter">
              <RevenueControlTab
                appointments={scopedAppointments}
                shopName={activeShopLabel}
                lang={lang}
                currency={currency}
                exportingExcel={exportingExcel}
                onExportExcel={() => void handleExportExcel()}
              />
            </div>
          )}

          {/* ==================== TAB 4: GESTIÓN DE BARBEROS Y BARBERÍAS ==================== */}
          {activeTab === 'barberos' && isAdmin && (
            <div key="dash-barberos" className="space-y-5 tab-panel-enter">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                      <Scissors className="w-4 h-4 text-[#C82333]" />
                      {tr(
                        lang,
                        'Gestión de Barberos y Separación por Barbería',
                        'Gestão de Barbeiros e Separação por Barbearia',
                      )}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                      {tr(
                        lang,
                        'Si una barbería tiene solo 1 barbero activo, el cliente agenda directo sin selector de barbero. Al agregar 2 o más barberos en la misma barbería, aparece automáticamente la opción de elegir barbero con disponibilidad en tiempo real.',
                        'Se uma barbearia tiver apenas 1 barbeiro ativo, o cliente agenda direto sem seletor. Ao adicionar 2 ou mais barbeiros na mesma barbearia, surge automaticamente a escolha de barbeiro com disponibilidade em tempo real.',
                      )}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#132B54] bg-[#EEF3FA] px-3 py-1.5 rounded-xl">
                    {registeredShops.length}{' '}
                    {tr(lang, 'barbería(s)', 'barbearia(s)')} ·{' '}
                    {allProfessionals.filter((p) => p.active).length}{' '}
                    {tr(lang, 'barbero(s) activo(s)', 'barbeiro(s) ativo(s)')}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Barbers Directory */}
                  <div className="lg:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                    {allProfessionals.map((prof) => {
                      const meta = parseProfessionalShopMeta(
                        prof,
                        clinicSettings.clinicName,
                        regionalConfig.pixKey,
                      );
                      return (
                        <div
                          key={prof.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <AvatarImage
                              src={prof.avatarUrl}
                              alt={prof.name}
                              fallbackLabel={prof.name}
                              className="w-11 h-11 rounded-xl object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#0F1D3A] truncate">
                                {prof.name}
                              </p>
                              <p className="text-xs text-slate-600 truncate">
                                {prof.specialty} · <span className="font-mono">{prof.crm}</span>
                              </p>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                <strong className="text-[#132B54]">{meta.shopName}</strong> · PIX:{' '}
                                <span className="font-mono">{meta.pixKey}</span>
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleProf(prof)}
                              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                                prof.active
                                  ? 'bg-emerald-50 text-emerald-800 hover:bg-red-50 hover:text-red-700'
                                  : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                              }`}
                            >
                              {prof.active
                                ? tr(lang, 'Activo', 'Ativo')
                                : tr(lang, 'Inactivo', 'Inativo')}
                            </button>
                            <button
                              type="button"
                              disabled={deletingProfId === prof.id || allProfessionals.length <= 1}
                              onClick={() => void handleDeleteProf(prof)}
                              aria-label={tr(lang, 'Eliminar barbero', 'Remover barbeiro')}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add New Barber Form with Shop Name + PIX */}
                  <form
                    onSubmit={handleCreateProfessional}
                    className="lg:col-span-5 space-y-3.5 p-5 rounded-2xl bg-[#F6F8FC] border border-slate-200/90"
                  >
                    <h3 className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#C82333]" />
                      {tr(lang, 'Registrar nuevo barbero', 'Cadastrar novo barbeiro')}
                    </h3>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Nombre de la Barbería *', 'Nome da Barbearia *')}
                      </label>
                      <input
                        type="text"
                        required
                        list="registered-barbershops-list"
                        maxLength={LIMITS.clinicName}
                        value={newProfShopName}
                        onChange={(e) => setNewProfShopName(e.target.value)}
                        placeholder={clinicSettings.clinicName}
                        className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                      />
                      <datalist id="registered-barbershops-list">
                        {registeredShops.map((shop) => (
                          <option key={shop.slug} value={shop.shopName} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Clave PIX para pago del 15%', 'Chave PIX para pagamento dos 15%')}
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={newProfPixKey}
                        onChange={(e) => setNewProfPixKey(e.target.value)}
                        placeholder={regionalConfig.pixKey}
                        className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Nombre del barbero *', 'Nome do barbeiro *')}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={LIMITS.personName}
                        value={newProfName}
                        onChange={(e) => setNewProfName(e.target.value)}
                        placeholder={tr(lang, 'Ej.: Carlos Mendoza', 'Ex.: Lucas Ferreira')}
                        className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {tr(lang, 'Especialidad *', 'Especialidade *')}
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={LIMITS.specialty}
                          value={newProfSpecialty}
                          onChange={(e) => setNewProfSpecialty(e.target.value)}
                          placeholder={tr(lang, 'Fade, Barba', 'Degradê, Barba')}
                          className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {tr(lang, 'Silla / Estación', 'Cadeira / Estação')}
                        </label>
                        <input
                          type="text"
                          maxLength={LIMITS.crm}
                          value={newProfCrm}
                          onChange={(e) => setNewProfCrm(e.target.value)}
                          placeholder={lang === 'pt-BR' ? 'CADEIRA-02' : 'SILLA-02'}
                          className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                        />
                      </div>
                    </div>

                    <input
                      type="text"
                      maxLength={LIMITS.bio}
                      value={newProfBio}
                      onChange={(e) => setNewProfBio(e.target.value)}
                      placeholder={tr(
                        lang,
                        'Breve descripción del barbero (opcional)',
                        'Breve descrição do barbeiro (opcional)',
                      )}
                      className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                    />

                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs text-slate-600">
                        {tr(lang, 'Intervalo base (min):', 'Intervalo base (min):')}
                      </label>
                      <input
                        type="number"
                        min={15}
                        max={120}
                        value={newProfDuration}
                        onChange={(e) => setNewProfDuration(Number(e.target.value))}
                        className="w-24 min-h-[40px] px-3 text-sm font-mono bg-white border border-slate-300 rounded-xl"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={creatingProf}
                      className="w-full min-h-[44px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#FF6B78]" />
                      {creatingProf
                        ? tr(lang, 'Registrando...', 'Cadastrando...')
                        : tr(lang, 'Agregar barbero', 'Adicionar barbeiro')}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 5: DIRECTORIO DE CLIENTES ==================== */}
          {activeTab === 'pacientes' && (
            <div key="dash-clientes" className="tab-panel-enter">
              <PatientDirectoryTab
                appointments={scopedAppointments}
                clinicSettings={clinicSettings}
                lang={lang}
                currency={currency}
                onOpenInAgenda={(apptId) => {
                  setSelectedId(apptId);
                  setActiveTab('agenda');
                }}
                onOpenDocument={(appt, tpl) =>
                  setDocumentState({ appointment: appt, template: tpl || 'comprobante_reserva' })
                }
                onScheduleFollowUp={(prefill) => {
                  setManualModalPrefill(prefill);
                  setShowManualModal(true);
                }}
              />
            </div>
          )}



          {/* ==================== TAB 4: CONFIGURACIÓN ==================== */}
          {activeTab === 'configuracoes' && (
            <div
              key="dash-config"
              className="max-w-4xl bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-7 space-y-6 tab-panel-enter"
            >
              <div>
                <h2 className="text-base font-bold text-[#0F1D3A]">
                  {tr(
                    lang,
                    'Configuración de la Barbería, País y Precios (15%)',
                    'Configurações da Barbearia, País e Preços (15%)',
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tr(
                    lang,
                    'Define los datos del local, el país/moneda activa (Brasil en Reales o Venezuela en Dólares) y edita libremente los precios independientes de cada país.',
                    'Defina os dados da barbearia, o país/moeda ativa (Brasil em Reais ou Venezuela em Dólares) e edite livremente os valores independentes de cada país.',
                  )}
                </p>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-6">
                {/* Shop Details */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Nombre de la barbería', 'Nome da barbearia')}
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!isAdmin}
                        maxLength={LIMITS.clinicName}
                        value={settingsForm.clinicName}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, clinicName: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {tr(
                          lang,
                          'WhatsApp de reservas y comprobantes',
                          'WhatsApp de reservas e comprovantes',
                        )}
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!isAdmin}
                        maxLength={LIMITS.whatsapp}
                        value={settingsForm.receptionWhatsapp}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            receptionWhatsapp: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Dirección del local', 'Endereço da barbearia')}
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        maxLength={LIMITS.address}
                        value={settingsForm.address}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, address: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {tr(lang, 'Horario de atención', 'Horário de funcionamento')}
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        maxLength={LIMITS.openingHours}
                        value={settingsForm.openingHours}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, openingHours: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  {/* PIX Key for Booking 15% Payment */}
                  <div className="p-4 rounded-xl bg-[#EEF3FA] border border-[#132B54]/15 space-y-2">
                    <label className="block text-xs font-bold text-[#132B54]">
                      {tr(
                        lang,
                        'Clave PIX para pago de agendamiento (15%)',
                        'Chave PIX para pagamento do agendamento (15%)',
                      )}
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      maxLength={80}
                      value={regionalDraft.pixKey}
                      onChange={(e) =>
                        setRegionalDraft((prev) => ({ ...prev, pixKey: e.target.value }))
                      }
                      placeholder="pagos@barbershopstyle.com"
                      className="w-full min-h-[44px] px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl disabled:bg-slate-50"
                    />
                    <p className="text-[11px] text-slate-600">
                      {tr(
                        lang,
                        'Se muestra al cliente con botón de copiar rápido durante la reserva y en las notificaciones de WhatsApp.',
                        'Exibida ao cliente com botão de cópia rápida no agendamento e nas mensagens de WhatsApp.',
                      )}
                    </p>
                  </div>
                </div>

                {/* COUNTRY, CURRENCY & INDEPENDENT EDITABLE PRICING */}
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#C82333]" />
                        {tr(
                          lang,
                          'País, Moneda y Precios Independientes',
                          'País, Moeda e Preços Independentes',
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tr(
                          lang,
                          'Por defecto se ajusta automáticamente según la ubicación del usuario, o puedes fijar Brasil (R$) o Venezuela ($).',
                          'Por padrão ajusta-se automaticamente pela localização do usuário, ou você pode fixar Brasil (R$) ou Venezuela ($).',
                        )}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                      {tr(lang, 'Ubicación detectada:', 'Localização detectada:')}{' '}
                      <strong>{getRegionDisplayLabel(detectedRegion, lang)}</strong>
                    </span>
                  </div>

                  {/* Region Mode Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          mode: 'auto' as const,
                          title: tr(lang, 'Automático (ubicación)', 'Automático (localização)'),
                          sub: tr(
                            lang,
                            `Predeterminado · Detecta BR o VE`,
                            `Padrão · Detecta BR ou VE`,
                          ),
                        },
                        {
                          mode: 'BR' as const,
                          title: 'Brasil · Reais (R$)',
                          sub: tr(
                            lang,
                            'Portugués (BR) · Valores en R$',
                            'Português (BR) · Valores em R$',
                          ),
                        },
                        {
                          mode: 'VE' as const,
                          title: 'Venezuela · Dólares ($)',
                          sub: tr(
                            lang,
                            'Español (VE) · Valores en USD $',
                            'Espanhol (VE) · Valores em USD $',
                          ),
                        },
                      ] as const
                    ).map((opt) => {
                      const active = regionalDraft.mode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => handleSelectRegionMode(opt.mode)}
                          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                            active
                              ? 'bg-[#132B54] border-[#132B54] text-white'
                              : 'bg-white border-slate-200 hover:border-[#C82333] text-[#0F1D3A]'
                          }`}
                        >
                          <p className="text-xs font-bold">{opt.title}</p>
                          <p
                            className={`text-[11px] mt-0.5 ${
                              active ? 'text-blue-200' : 'text-slate-500'
                            }`}
                          >
                            {opt.sub}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Independent Editable Price Tables (BR in Reais vs VE in Dollars) */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                      <div
                        role="tablist"
                        className="inline-flex p-1 bg-[#EEF3FA] border border-slate-200/80 rounded-xl gap-1"
                      >
                        <button
                          role="tab"
                          aria-selected={priceEditorTab === 'BR'}
                          type="button"
                          onClick={() => setPriceEditorTab('BR')}
                          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                            priceEditorTab === 'BR'
                              ? 'bg-[#132B54] text-white shadow-xs'
                              : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                          }`}
                        >
                          {tr(lang, 'Precios Brasil (R$)', 'Preços Brasil (R$)')}
                        </button>
                        <button
                          role="tab"
                          aria-selected={priceEditorTab === 'VE'}
                          type="button"
                          onClick={() => setPriceEditorTab('VE')}
                          className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                            priceEditorTab === 'VE'
                              ? 'bg-[#132B54] text-white shadow-xs'
                              : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                          }`}
                        >
                          {tr(lang, 'Precios Venezuela ($)', 'Preços Venezuela ($)')}
                        </button>
                      </div>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleResetRegionalPrices(priceEditorTab)}
                          className="text-[11px] font-semibold text-slate-600 hover:text-[#C82333] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {tr(lang, 'Restaurar sugeridos', 'Restaurar sugeridos')}
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-100">
                      {BILINGUAL_SERVICES.map((svc) => {
                        const editCurrency: CurrencyCode = priceEditorTab === 'BR' ? 'BRL' : 'USD';
                        const currentVal =
                          priceEditorTab === 'BR'
                            ? regionalDraft.pricesBRL[svc.id] ?? DEFAULT_PRICES_BRL[svc.id]
                            : regionalDraft.pricesUSD[svc.id] ?? DEFAULT_PRICES_USD[svc.id];
                        const br = calculateDepositBreakdown(currentVal);
                        const svcLabel = priceEditorTab === 'BR' ? svc.namePt : svc.nameEs;

                        return (
                          <div
                            key={svc.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0F1D3A]">{svcLabel}</p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                {svc.durationMin} min · 15%:{' '}
                                <strong className="text-[#C82333]">
                                  {formatCurrency(br.deposit15, editCurrency)}
                                </strong>{' '}
                                · Local 85%: {formatCurrency(br.balance85, editCurrency)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-mono font-bold text-slate-500">
                                {editCurrency === 'BRL' ? 'R$' : '$'}
                              </span>
                              <input
                                type="number"
                                step="0.50"
                                min="1"
                                max="9999"
                                disabled={!isAdmin}
                                aria-label={`${svcLabel} (${editCurrency})`}
                                value={currentVal}
                                onChange={(e) =>
                                  handleUpdateServicePrice(priceEditorTab, svc.id, e.target.value)
                                }
                                className="w-28 min-h-[40px] px-3 text-sm font-mono font-bold text-right border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333] disabled:bg-slate-50"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Payment instructions */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      {tr(
                        lang,
                        'Instrucciones de pago del 15% de confirmación',
                        'Instruções de pagamento dos 15% de confirmação',
                      )}
                    </label>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetReg: RegionCode =
                            regionalDraft.mode === 'auto' ? detectedRegion : regionalDraft.mode;
                          const targetLang: AppLanguage = targetReg === 'BR' ? 'pt-BR' : 'es-VE';
                          setSettingsForm((prev) => ({
                            ...prev,
                            telemedicineInstructions: getDefaultPaymentInstructions(
                              targetReg,
                              targetLang,
                            ),
                          }));
                        }}
                        className="text-[11px] font-semibold text-[#C82333] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Usar texto sugerido del país', 'Usar texto sugerido do país')}
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    disabled={!isAdmin}
                    maxLength={LIMITS.telemedicineInstructions}
                    value={settingsForm.telemedicineInstructions}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        telemedicineInstructions: e.target.value,
                      }))
                    }
                    placeholder={tr(
                      lang,
                      'Indica datos bancarios, Pago Móvil, Zelle, PIX o enlace para abonar el 15%...',
                      'Informe chave PIX, dados bancários ou link para pagamento dos 15%...',
                    )}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
                  />
                </div>

                {isAdmin && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="min-h-[46px] px-5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-sm font-semibold cursor-pointer"
                    >
                      {savingSettings
                        ? tr(lang, 'Guardando...', 'Salvando...')
                        : tr(lang, 'Guardar configuración y precios', 'Salvar configurações e preços')}
                    </button>
                    {IS_DEMO_MODE && (
                      <button
                        type="button"
                        disabled={seedingDemo}
                        onClick={() => void handleSeedDemo()}
                        className="text-xs font-semibold text-slate-600 hover:text-[#0F1D3A] underline cursor-pointer"
                      >
                        {seedingDemo
                          ? tr(lang, 'Cargando...', 'Carregando...')
                          : tr(
                              lang,
                              `[DEMO] Cargar 3 citas de ejemplo (${currency})`,
                              `[DEMO] Carregar 3 agendamentos de exemplo (${currency})`,
                            )}
                      </button>
                    )}
                  </div>
                )}
              </form>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label={tr(lang, 'Menú inferior de barbería', 'Menu inferior da barbearia')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#132B54] text-blue-100 border-t border-white/15"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {(
            [
              {
                id: 'dashboard' as const,
                shortLabel: tr(lang, 'Inicio', 'Início'),
                icon: LayoutDashboard,
              },
              { id: 'agenda' as const, shortLabel: 'Agenda', icon: CalendarDays },
              {
                id: 'finanzas' as const,
                shortLabel: tr(lang, 'Ingresos', 'Finanças'),
                icon: TrendingUp,
              },
              { id: 'configuracoes' as const, shortLabel: 'Config', icon: Settings },
            ]
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  setActiveTab(item.id);
                }}
                className={`relative min-h-[48px] my-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer ${
                  active ? 'bg-white/12 text-white' : 'text-blue-200/75 hover:text-white'
                }`}
              >
                {active && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[3px] rounded-full bg-[#C82333]"
                    aria-hidden="true"
                  />
                )}
                <Icon className={`w-5 h-5 ${active ? 'text-[#FF6B78]' : ''}`} />
                <span className="text-[10px] font-semibold tracking-tight leading-none">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMobileMoreMenu((prev) => !prev)}
            className={`min-h-[48px] my-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer ${
              showMobileMoreMenu ? 'bg-white/12 text-white' : 'text-blue-200/75 hover:text-white'
            }`}
          >
            <Menu className={`w-5 h-5 ${showMobileMoreMenu ? 'text-[#FF6B78]' : ''}`} />
            <span className="text-[10px] font-semibold tracking-tight leading-none">
              {tr(lang, 'Más', 'Mais')}
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "Más" Drawer */}
      {showMobileMoreMenu && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Acciones rápidas', 'Ações rápidas')}
          className="lg:hidden fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end"
          onClick={() => setShowMobileMoreMenu(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 pb-8 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-200 mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F1D3A]">
                {tr(lang, 'Acciones Rápidas', 'Ações Rápidas')}
              </h3>
              <button
                type="button"
                onClick={() => setShowMobileMoreMenu(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  setManualModalPrefill(null);
                  setShowManualModal(true);
                }}
                className="p-3.5 rounded-2xl bg-red-50 border border-red-200/80 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <Plus className="w-5 h-5 text-[#C82333] shrink-0" />
                <span className="text-xs font-bold text-[#0F1D3A]">
                  {tr(lang, 'Nueva Reserva', 'Nova Reserva')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  setActiveTab('pacientes');
                }}
                className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <Users className="w-5 h-5 text-[#132B54] shrink-0" />
                <span className="text-xs font-bold text-[#0F1D3A]">Clientes</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMoreMenu(false);
                    setActiveTab('barberos');
                  }}
                  className="p-3.5 rounded-2xl bg-[#EEF3FA] border border-[#132B54]/15 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Scissors className="w-5 h-5 text-[#132B54] shrink-0" />
                  <span className="text-xs font-bold text-[#0F1D3A]">
                    {tr(lang, 'Barberos', 'Barbeiros')}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  setShowBlockModal(true);
                }}
                className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <Ban className="w-5 h-5 text-[#0F1D3A] shrink-0" />
                <span className="text-xs font-bold text-[#0F1D3A]">
                  {tr(lang, 'Bloquear Horas', 'Bloquear Horas')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  void handleExportExcel();
                }}
                className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
                <span className="text-xs font-bold text-emerald-950">Exportar Excel</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreMenu(false);
                  onBackToPatient();
                }}
                className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <Store className="w-5 h-5 text-[#C82333] shrink-0" />
                <span className="text-xs font-bold text-[#0F1D3A]">Portal Clientes</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alerts Drawer (Pending 15% Payments & Token Requests) */}
      {showAlertsDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Centro de alertas', 'Central de alertas')}
          className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex justify-end"
          onClick={() => setShowAlertsDrawer(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#0F1D3A]">
                  {tr(lang, 'Alertas de Cobro (15%)', 'Alertas de Pagamento (15%)')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr(
                    lang,
                    `${pendingPaymentQueue.length} cita(s) esperando validación de depósito`,
                    `${pendingPaymentQueue.length} reserva(s) aguardando validação do sinal`,
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAlertsDrawer(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              {pendingPaymentQueue.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  {tr(
                    lang,
                    'Todo al día. No hay depósitos del 15% pendientes.',
                    'Tudo em dia. Não há sinais de 15% pendentes.',
                  )}
                </p>
              ) : (
                pendingPaymentQueue.map((appt) => {
                  const p = extractServicePricing(appt, currency);
                  return (
                    <div
                      key={appt.id}
                      className="p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-[#0F1D3A]">{appt.patientName}</strong>
                        <span className="font-mono font-bold text-[#C82333]">
                          {formatCurrency(p.deposit15, p.currency)}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        {p.serviceName} · {formatDatePtBr(appt.date)} {appt.time}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void handleValidateDeposit15(appt);
                            setShowAlertsDrawer(false);
                          }}
                          className="flex-1 min-h-[34px] rounded-lg bg-[#15803D] text-white font-semibold cursor-pointer"
                        >
                          Validar 15%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(appt.id);
                            setActiveTab('agenda');
                            setShowAlertsDrawer(false);
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-slate-100 text-[#0F1D3A] font-semibold cursor-pointer"
                        >
                          Ver
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showManualModal && (
        <ManualAppointmentModal
          professionals={scopedProfessionals}
          services={services}
          openingHours={clinicSettings.openingHours}
          shopName={activeShopLabel}
          lang={lang}
          region={region}
          currency={currency}
          defaultDate={selectedDayIso}
          prefill={manualModalPrefill}
          onClose={() => {
            setShowManualModal(false);
            setManualModalPrefill(null);
          }}
          onCreated={(created) => {
            setSelectedId(created.id);
            setActiveTab('agenda');
          }}
          onNotify={onNotify}
        />
      )}

      {rescheduleTarget && (
        <RescheduleAppointmentModal
          appointment={rescheduleTarget}
          professional={
            allProfessionals.find((p) => p.id === rescheduleTarget.professionalId) || null
          }
          clinicSettings={clinicSettings}
          lang={lang}
          currency={currency}
          onClose={() => setRescheduleTarget(null)}
          onRescheduled={() => {}}
          onNotify={onNotify}
        />
      )}

      {showBlockModal && (
        <BlockScheduleModal
          staffUid={user.uid}
          professionals={scopedProfessionals}
          blockedSlots={blockedSlots}
          openingHours={clinicSettings.openingHours}
          lang={lang}
          onClose={() => setShowBlockModal(false)}
          onNotify={onNotify}
        />
      )}

      {documentState && (
        <ClinicalDocumentModal
          appointment={documentState.appointment}
          clinicSettings={clinicSettings}
          pixKey={activeShopPixKey}
          lang={lang}
          currency={currency}
          defaultTemplate={documentState.template}
          onClose={() => setDocumentState(null)}
        />
      )}
    </div>
  );
}
