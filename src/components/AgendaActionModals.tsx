import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  Plus,
  Scissors,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { BLOCK_REASON_PRESETS } from '../data/clinicalTemplates';
import {
  blockScheduleSlots,
  buildGmailComposeUrl,
  createAppointmentAtomic,
  fetchReservedSlotsForDate,
  rescheduleAppointmentAtomic,
  unblockScheduleSlot,
} from '../services/clinicService';
import {
  LIMITS,
  type Appointment,
  type BarberService,
  type BookedSlot,
  type ClinicSettings,
  type CurrencyCode,
  type Professional,
  type RegionCode,
} from '../types/clinic';
import {
  buildHalfHourSlots,
  buildReminderMessage,
  buildWhatsAppUrl,
  calculateDepositBreakdown,
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getOccupiedSlotsForTime,
  getRequiredSlotsCount,
  getTodayIso,
  getUpcomingDates,
  isStartSlotAvailable,
} from '../utils/crypto';
import { getPaymentMethodsForRegion, tr, type AppLanguage } from '../utils/i18n';

export interface ManualAppointmentPrefill {
  patientName?: string;
  patientEmail?: string;
  patientWhatsapp?: string;
  professionalId?: string;
  serviceId?: string;
  date?: string;
  time?: string;
}

interface ManualAppointmentModalProps {
  professionals: Professional[];
  services: BarberService[];
  openingHours?: string;
  shopId?: string;
  shopName?: string;
  lang: AppLanguage;
  region: RegionCode;
  currency: CurrencyCode;
  defaultDate?: string;
  prefill?: ManualAppointmentPrefill | null;
  onClose: () => void;
  onCreated: (appointment: Appointment) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function ManualAppointmentModal({
  professionals,
  services,
  openingHours,
  shopId,
  shopName,
  lang,
  region,
  currency,
  defaultDate,
  prefill,
  onClose,
  onCreated,
  onNotify,
}: ManualAppointmentModalProps) {
  const activeProfs = useMemo(
    () => professionals.filter((p) => p.active),
    [professionals],
  );
  const paymentMethods = useMemo(
    () => getPaymentMethodsForRegion(region, lang),
    [region, lang],
  );

  const [profId, setProfId] = useState(
    () => prefill?.professionalId || activeProfs[0]?.id || '',
  );
  const [serviceId, setServiceId] = useState(
    () => prefill?.serviceId || services[2]?.id || services[0]?.id || '',
  );
  const [date, setDate] = useState(() => prefill?.date || defaultDate || getTodayIso());
  const [time, setTime] = useState(() => prefill?.time || '');
  const [patientName, setPatientName] = useState(prefill?.patientName || '');
  const [patientEmail, setPatientEmail] = useState(prefill?.patientEmail || '');
  const [patientWhatsapp, setPatientWhatsapp] = useState(prefill?.patientWhatsapp || '');
  const [paymentMethod, setPaymentMethod] = useState(() => paymentMethods[0] || '');
  const [paymentReference, setPaymentReference] = useState('');
  const [clientNotes, setClientNotes] = useState('');
  const [unavailableSlots, setUnavailableSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (paymentMethods.length > 0 && !paymentMethods.includes(paymentMethod)) {
      setPaymentMethod(paymentMethods[0]);
    }
  }, [paymentMethods, paymentMethod]);

  const selectedProf = useMemo(
    () => activeProfs.find((p) => p.id === profId) || activeProfs[0] || null,
    [activeProfs, profId],
  );

  const availableSlots = useMemo(() => buildHalfHourSlots(openingHours), [openingHours]);

  const selectedService = useMemo(
    () => services.find((s) => s.id === serviceId) || services[0],
    [services, serviceId],
  );

  const requiredSlots = useMemo(() => getRequiredSlotsCount(selectedService), [selectedService]);

  const breakdown = useMemo(
    () => calculateDepositBreakdown(selectedService?.price || 0),
    [selectedService?.price],
  );

  useEffect(() => {
    if (!selectedProf || !date) return;
    let cancelled = false;
    setLoadingSlots(true);
    fetchReservedSlotsForDate(selectedProf.id, date)
      .then((taken) => {
        if (!cancelled) {
          setUnavailableSlots(taken);
          if (time && !isStartSlotAvailable(time, requiredSlots, availableSlots, taken)) {
            setTime('');
          }
        }
      })
      .catch(() => {
        if (!cancelled) setUnavailableSlots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProf?.id, date, requiredSlots, availableSlots]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedProf || !selectedService) {
      setError(
        tr(
          lang,
          'No hay barberos activos configurados.',
          'Não há barbeiros ativos configurados.',
        ),
      );
      return;
    }
    if (patientName.trim().length < 2) {
      setError(
        tr(lang, 'Ingresa el nombre completo del cliente.', 'Informe o nome completo do cliente.'),
      );
      return;
    }
    if (patientWhatsapp.replace(/\D/g, '').length < 8) {
      setError(
        tr(lang, 'Ingresa un número de WhatsApp válido.', 'Informe um número de WhatsApp válido.'),
      );
      return;
    }
    if (!date || !time) {
      setError(
        tr(
          lang,
          'Selecciona una fecha y un horario disponible.',
          'Selecione uma data e um horário disponível.',
        ),
      );
      return;
    }

    setSaving(true);
    try {
      const normalizedEmail =
        patientEmail.trim().toLowerCase() ||
        `cliente.${patientWhatsapp.replace(/\D/g, '').slice(-6)}@barbershop.local`;
      const manualUid = `manual_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      const created = await createAppointmentAtomic({
        patientUid: manualUid,
        patientName: patientName.trim(),
        patientEmail: normalizedEmail,
        patientWhatsapp: patientWhatsapp.trim(),
        professional: selectedProf,
        service: selectedService,
        currency,
        shopId: selectedProf.shopId || shopId || 'default',
        shopName,
        date,
        time,
        paymentMethod,
        paymentReference: paymentReference.trim(),
        clientNotes: clientNotes.trim(),
      });

      onNotify(
        tr(
          lang,
          `Cita creada como Pendiente de pago (15%: ${formatCurrency(breakdown.deposit15, currency)}) · ${created.protocol}`,
          `Reserva criada como Pendente de pagamento (15%: ${formatCurrency(breakdown.deposit15, currency)}) · ${created.protocol}`,
        ),
      );
      onCreated(created);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(lang, 'No fue posible agendar la cita.', 'Não foi possível criar o agendamento.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Nueva reserva manual', 'Nova reserva manual')}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-red-50 text-[#C82333] flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#0F1D3A]">
                {tr(lang, 'Nueva Reserva Manual', 'Nova Reserva Manual')}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  lang,
                  'Nace como Pendiente de pago (15%) hasta validar el depósito',
                  'Nasce como Pendente de pagamento (15%) até validar o sinal',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          {/* Client details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(lang, 'Nombre del cliente *', 'Nome do cliente *')}
              </label>
              <input
                type="text"
                required
                maxLength={LIMITS.personName}
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder={tr(lang, 'Ej.: Carlos Mendoza', 'Ex.: Gabriel Oliveira')}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">WhatsApp *</label>
              <input
                type="tel"
                required
                maxLength={LIMITS.whatsapp}
                value={patientWhatsapp}
                onChange={(e) => setPatientWhatsapp(e.target.value)}
                placeholder={region === 'BR' ? '+55 11 99999-0000' : '+58 412 555-0190'}
                className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(
                  lang,
                  'Correo electrónico (opcional para recordatorios)',
                  'E-mail (opcional para lembretes)',
                )}
              </label>
              <input
                type="email"
                maxLength={LIMITS.email}
                value={patientEmail}
                onChange={(e) => setPatientEmail(e.target.value)}
                placeholder={tr(lang, 'cliente@correo.com', 'cliente@email.com')}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
              />
            </div>
          </div>

          {/* Service selection + Live 15%/85% breakdown */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-slate-700">
              {tr(lang, 'Servicio de barbería *', 'Serviço da barbearia *')}
            </label>
            <select
              value={selectedService?.id || ''}
              onChange={(e) => setServiceId(e.target.value)}
              className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
            >
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name} · {svc.durationMin} min · {formatCurrency(svc.price, currency)}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200/90 text-xs">
              <div>
                <span className="text-slate-500 block">
                  {tr(lang, 'Precio total', 'Preço total')}
                </span>
                <strong className="font-mono text-sm text-[#0F1D3A] tabular-nums">
                  {formatCurrency(breakdown.totalPrice, currency)}
                </strong>
              </div>
              <div>
                <span className="text-[#C82333] font-semibold block">
                  {tr(lang, 'Reserva (15%)', 'Reserva (15%)')}
                </span>
                <strong className="font-mono text-sm text-[#C82333] tabular-nums">
                  {formatCurrency(breakdown.deposit15, currency)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">
                  {tr(lang, 'En local (85%)', 'No local (85%)')}
                </span>
                <strong className="font-mono text-sm text-[#0F1D3A] tabular-nums">
                  {formatCurrency(breakdown.balance85, currency)}
                </strong>
              </div>
            </div>
          </div>

          {/* Barber & Date */}
          <div className={`grid grid-cols-1 ${activeProfs.length > 1 ? 'sm:grid-cols-2' : ''} gap-3`}>
            {activeProfs.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr(lang, 'Barbero *', 'Barbeiro *')}
                </label>
                <select
                  value={selectedProf?.id || ''}
                  onChange={(e) => setProfId(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#C82333]"
                >
                  {activeProfs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.crm})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(lang, 'Fecha *', 'Data *')}
              </label>
              <input
                type="date"
                required
                min={getTodayIso()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
              />
            </div>
          </div>

          {/* Available Times Grid */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">
                {tr(lang, 'Horario disponible *', 'Horário disponível *')}
                {requiredSlots === 2 && (
                  <span className="ml-1.5 text-[11px] font-semibold text-[#C82333]">
                    · {tr(lang, 'Combo ocupa 2 bloques de 30 min', 'Combo ocupa 2 blocos de 30 min')}
                  </span>
                )}
              </span>
              {loadingSlots && (
                <span className="text-slate-400">
                  {tr(lang, 'Verificando agenda...', 'Verificando agenda...')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2 max-h-[200px] overflow-y-auto pr-1">
              {availableSlots.map((slot) => {
                const canBook = isStartSlotAvailable(
                  slot,
                  requiredSlots,
                  availableSlots,
                  unavailableSlots,
                );
                const selected = time === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={!canBook}
                    onClick={() => setTime(slot)}
                    className={`min-h-[40px] rounded-xl font-mono text-xs font-semibold transition-colors ${
                      !canBook
                        ? 'bg-slate-100 text-slate-400 line-through cursor-not-allowed'
                        : selected
                          ? 'bg-[#132B54] text-white cursor-pointer'
                          : 'bg-white border border-slate-200 text-[#0F1D3A] hover:border-[#C82333] cursor-pointer'
                    }`}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
            {time && requiredSlots === 2 && (
              <p className="text-[11px] font-mono text-[#132B54] font-semibold">
                {tr(lang, 'Intervalo reservado:', 'Intervalo reservado:')}{' '}
                {formatSlotRangeLabel(time, 2)} (60 min)
              </p>
            )}
          </div>

          {/* Optional payment ref & style note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(lang, 'Método de reserva (15%)', 'Método da reserva (15%)')}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full min-h-[42px] px-3 text-xs border border-slate-300 rounded-xl bg-white"
              >
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(lang, 'Ref. de comprobante (opcional)', 'Ref. do comprovante (opcional)')}
              </label>
              <input
                type="text"
                maxLength={LIMITS.medications}
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder={region === 'BR' ? 'Ex.: PIX-204891' : 'Ej.: ZELLE-204891'}
                className="w-full min-h-[42px] px-3 text-xs font-mono border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {tr(lang, 'Nota de estilo (opcional)', 'Observação de estilo (opcional)')}
            </label>
            <input
              type="text"
              maxLength={LIMITS.additionalNotes}
              value={clientNotes}
              onChange={(e) => setClientNotes(e.target.value)}
              placeholder={tr(
                lang,
                'Ej.: Mid fade con degradado suave y barba perfilada',
                'Ex.: Degradê médio navalhado e barba alinhada',
              )}
              className="w-full min-h-[42px] px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              {tr(lang, 'Cancelar', 'Cancelar')}
            </button>
            <button
              type="submit"
              disabled={saving || !time}
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {saving
                ? tr(lang, 'Agendando...', 'Agendando...')
                : tr(lang, 'Registrar reserva', 'Registrar reserva')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface RescheduleAppointmentModalProps {
  appointment: Appointment;
  professional: Professional | null;
  clinicSettings: ClinicSettings;
  lang: AppLanguage;
  currency: CurrencyCode;
  onClose: () => void;
  onRescheduled: (updated: { date: string; time: string }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function RescheduleAppointmentModal({
  appointment,
  professional,
  clinicSettings,
  lang,
  currency,
  onClose,
  onRescheduled,
  onNotify,
}: RescheduleAppointmentModalProps) {
  const [newDate, setNewDate] = useState(appointment.date);
  const [newTime, setNewTime] = useState(appointment.time);
  const [unavailableSlots, setUnavailableSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const pricing = useMemo(
    () => extractServicePricing(appointment, currency),
    [appointment, currency],
  );
  const cur = pricing.currency;

  const availableHours = useMemo(
    () => buildHalfHourSlots(clinicSettings.openingHours),
    [clinicSettings.openingHours],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingSlots(true);
    const ownOccupied = getOccupiedSlotsForTime(appointment.time, pricing.slotsRequired);
    fetchReservedSlotsForDate(appointment.professionalId, newDate)
      .then((taken) => {
        if (!cancelled) {
          const filtered =
            newDate === appointment.date
              ? taken.filter((t) => !ownOccupied.includes(t))
              : taken;
          setUnavailableSlots(filtered);
        }
      })
      .catch(() => {
        if (!cancelled) setUnavailableSlots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appointment.professionalId, appointment.date, appointment.time, pricing.slotsRequired, newDate]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newDate || !newTime) {
      setError(
        tr(lang, 'Selecciona la nueva fecha y horario.', 'Selecione a nova data e horário.'),
      );
      return;
    }
    setSaving(true);
    try {
      await rescheduleAppointmentAtomic({
        appointment,
        newDate,
        newTime,
      });
      onRescheduled({ date: newDate, time: newTime });
      onNotify(
        tr(
          lang,
          `Cita reprogramada para el ${formatDatePtBr(newDate)} a las ${newTime}.`,
          `Reserva remarcada para ${formatDatePtBr(newDate)} às ${newTime}.`,
        ),
      );
      setDone(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(lang, 'No fue posible reprogramar la cita.', 'Não foi possível remarcar.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const updatedPreviewAppt: Appointment = {
    ...appointment,
    date: newDate,
    time: newTime,
  };

  const whatsappNoticeUrl = buildWhatsAppUrl(
    appointment.patientWhatsapp,
    (lang === 'pt-BR'
      ? `Olá ${appointment.patientName}! Seu agendamento na ${clinicSettings.clinicName} (${appointment.protocol}) foi remarcado.\n\n`
      : `¡Hola ${appointment.patientName}! Tu cita en ${clinicSettings.clinicName} (${appointment.protocol}) fue reprogramada.\n\n`) +
      buildReminderMessage(updatedPreviewAppt, clinicSettings.clinicName, lang, cur),
  );

  const gmailNoticeUrl = buildGmailComposeUrl(
    appointment.patientEmail,
    lang === 'pt-BR'
      ? `[${clinicSettings.clinicName}] Horário remarcado · ${formatDatePtBr(newDate)} ${newTime}`
      : `[${clinicSettings.clinicName}] Cita reprogramada · ${formatDatePtBr(newDate)} ${newTime}`,
    lang === 'pt-BR'
      ? `Olá ${appointment.patientName},\n\nSua reserva (${appointment.protocol}) foi remarcada:\n• Serviço: ${pricing.serviceName} (${pricing.durationMin} min)\n• Barbeiro: ${appointment.professionalName}\n• Nova data: ${formatDatePtBr(newDate)}\n• Novo horário: ${newTime}\n• Reserva (15%): ${formatCurrency(pricing.deposit15, cur)}\n• Saldo restante no local (85%): ${formatCurrency(pricing.balance85, cur)}\n\nAtenciosamente,\n${clinicSettings.clinicName}`
      : `Hola ${appointment.patientName},\n\nTu reserva (${appointment.protocol}) fue reprogramada:\n• Servicio: ${pricing.serviceName} (${pricing.durationMin} min)\n• Barbero: ${appointment.professionalName}\n• Nueva fecha: ${formatDatePtBr(newDate)}\n• Nuevo horario: ${newTime}\n• Reserva (15%): ${formatCurrency(pricing.deposit15, cur)}\n• Saldo restante en local (85%): ${formatCurrency(pricing.balance85, cur)}\n\nSaludos,\n${clinicSettings.clinicName}`,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Reprogramar cita', 'Remarcar agendamento')}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-red-50 text-[#C82333] flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#0F1D3A]">
                {tr(lang, 'Reprogramar Cita', 'Remarcar Horário')}
              </h3>
              <p className="text-xs text-slate-500">
                {appointment.patientName} · {appointment.protocol}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
              <p className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                {tr(lang, 'Horario actualizado con éxito', 'Horário atualizado com sucesso')}
              </p>
              <p className="text-xs text-emerald-900">
                {tr(lang, 'Nueva fecha:', 'Nova data:')}{' '}
                <strong className="font-mono">{formatDatePtBr(newDate)}</strong>{' '}
                {tr(lang, 'a las', 'às')} <strong className="font-mono">{newTime}</strong> ·{' '}
                {pricing.serviceName}.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={whatsappNoticeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                {tr(lang, 'Avisar por WhatsApp', 'Avisar no WhatsApp')}
              </a>
              <a
                href={gmailNoticeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                {tr(lang, 'Avisar por Correo', 'Avisar por E-mail')}
              </a>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#132B54] cursor-pointer"
            >
              {tr(lang, 'Listo', 'Concluir')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="p-5 space-y-4 overflow-y-auto">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {error}
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-[#C82333]" />
                {pricing.serviceName}
              </span>
              <strong className="font-mono text-[#0F1D3A] tabular-nums">
                {formatDatePtBr(appointment.date)} · {appointment.time}
              </strong>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr(lang, 'Nueva fecha *', 'Nova data *')}
              </label>
              <input
                type="date"
                required
                min={getTodayIso()}
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  {tr(lang, 'Nuevo horario *', 'Novo horário *')}
                </span>
                {loadingSlots && (
                  <span className="text-slate-400">
                    {tr(lang, 'Cargando...', 'Carregando...')}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 max-h-[200px] overflow-y-auto pr-1">
                {availableHours.map((slot) => {
                  const canBook = isStartSlotAvailable(
                    slot,
                    pricing.slotsRequired,
                    availableHours,
                    unavailableSlots,
                  );
                  const active = newTime === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={!canBook}
                      onClick={() => setNewTime(slot)}
                      className={`min-h-[40px] rounded-xl font-mono text-xs font-semibold ${
                        !canBook
                          ? 'bg-slate-100 text-slate-400 line-through cursor-not-allowed'
                          : active
                            ? 'bg-[#132B54] text-white cursor-pointer'
                            : 'bg-white border border-slate-200 text-[#0F1D3A] hover:border-[#C82333] cursor-pointer'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
              {newTime && pricing.slotsRequired === 2 && (
                <p className="text-[11px] font-mono text-[#C82333] font-semibold">
                  {tr(lang, 'Combo (2 bloques):', 'Combo (2 blocos):')}{' '}
                  {formatSlotRangeLabel(newTime, 2)}
                </p>
              )}
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tr(lang, 'Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={saving || !newTime}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {saving
                  ? tr(lang, 'Reprogramando...', 'Remarcando...')
                  : tr(lang, 'Guardar nuevo horario', 'Salvar novo horário')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface BlockScheduleModalProps {
  staffUid: string;
  shopId?: string;
  professionals: Professional[];
  blockedSlots: BookedSlot[];
  openingHours?: string;
  lang: AppLanguage;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function BlockScheduleModal({
  staffUid,
  shopId,
  professionals,
  blockedSlots,
  openingHours,
  lang,
  onClose,
  onNotify,
}: BlockScheduleModalProps) {
  const activeProfs = useMemo(
    () => professionals.filter((p) => p.active),
    [professionals],
  );
  const blockPresets = useMemo(
    () =>
      lang === 'pt-BR'
        ? [
            'Folga / Descanso',
            'Almoço / Intervalo',
            'Evento externo',
            'Manutenção da barbearia',
            'Férias / Recesso',
          ]
        : BLOCK_REASON_PRESETS,
    [lang],
  );

  const [profId, setProfId] = useState(() => activeProfs[0]?.id || '');
  const [mode, setMode] = useState<'hours' | 'vacation'>('hours');
  const [singleDate, setSingleDate] = useState(() => getTodayIso());
  const [rangeStart, setRangeStart] = useState(() => getTodayIso());
  const [rangeEnd, setRangeEnd] = useState(() => {
    const days = getUpcomingDates(4, lang);
    return days[days.length - 1]?.iso || getTodayIso();
  });
  const [selectedTimes, setSelectedTimes] = useState<string[]>([]);
  const [reason, setReason] = useState(() => blockPresets[0]);
  const [saving, setSaving] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const selectedProf = useMemo(
    () => activeProfs.find((p) => p.id === profId) || activeProfs[0] || null,
    [activeProfs, profId],
  );

  const profHours = useMemo(() => buildHalfHourSlots(openingHours), [openingHours]);

  const toggleTime = (t: string) => {
    setSelectedTimes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const expandDateRange = (startIso: string, endIso: string): string[] => {
    if (!startIso || !endIso || endIso < startIso) return [startIso].filter(Boolean);
    const result: string[] = [];
    const cur = new Date(`${startIso}T12:00:00`);
    const end = new Date(`${endIso}T12:00:00`);
    while (cur <= end && result.length < 14) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      result.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
    }
    return result;
  };

  const handleApplyBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProf) return;

    const dates = mode === 'vacation' ? expandDateRange(rangeStart, rangeEnd) : [singleDate];
    const times = mode === 'vacation' ? profHours : selectedTimes;

    if (times.length === 0) {
      onNotify(
        tr(
          lang,
          'Selecciona al menos un horario para bloquear.',
          'Selecione pelo menos um horário para bloquear.',
        ),
        'error',
      );
      return;
    }

    setSaving(true);
    try {
      const { blockedCount, skippedReserved } = await blockScheduleSlots({
        staffUid,
        professionalId: selectedProf.id,
        shopId: selectedProf.shopId || shopId || 'default',
        dates,
        times,
        reason,
      });
      if (blockedCount === 0) {
        onNotify(
          tr(
            lang,
            'Todos esos horarios ya tienen citas reservadas.',
            'Todos esses horários já possuem agendamentos.',
          ),
          'error',
        );
      } else {
        onNotify(
          skippedReserved > 0
            ? tr(
                lang,
                `${blockedCount} horarios bloqueados (${skippedReserved} citas existentes se conservaron).`,
                `${blockedCount} horários bloqueados (${skippedReserved} reservas existentes preservadas).`,
              )
            : tr(
                lang,
                `${blockedCount} ${blockedCount === 1 ? 'horario bloqueado' : 'horarios bloqueados'} correctamente.`,
                `${blockedCount} ${blockedCount === 1 ? 'horário bloqueado' : 'horários bloqueados'} com sucesso.`,
              ),
        );
        setSelectedTimes([]);
      }
    } catch {
      onNotify(
        tr(lang, 'No fue posible bloquear los horarios.', 'Não foi possível bloquear os horários.'),
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (slotId: string) => {
    setUnblockingId(slotId);
    try {
      await unblockScheduleSlot(slotId);
      onNotify(tr(lang, 'Horario liberado nuevamente.', 'Horário liberado novamente.'));
    } catch {
      onNotify(
        tr(lang, 'No fue posible liberar el horario.', 'Não foi possível liberar o horário.'),
        'error',
      );
    } finally {
      setUnblockingId(null);
    }
  };

  const profMap = useMemo(() => {
    const map = new Map<string, string>();
    professionals.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [professionals]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Bloquear horarios y descansos', 'Bloquear horários e folgas')}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-red-50 text-[#C82333] flex items-center justify-center">
              <Ban className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#0F1D3A]">
                {tr(lang, 'Bloquear Horarios y Descansos', 'Bloquear Horários e Folgas')}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  lang,
                  'Los horarios bloqueados se ocultan automáticamente a los clientes',
                  'Os horários bloqueados ficam ocultos automaticamente para os clientes',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          <form onSubmit={handleApplyBlock} className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setMode('hours')}
                className={`min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'hours' ? 'bg-white text-[#0F1D3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {tr(lang, 'Horarios puntuales', 'Horários avulsos')}
              </button>
              <button
                type="button"
                onClick={() => setMode('vacation')}
                className={`min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'vacation' ? 'bg-white text-[#0F1D3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                {tr(lang, 'Días libres / Vacaciones', 'Folgas / Férias')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr(lang, 'Barbero', 'Barbeiro')}
                </label>
                <select
                  value={selectedProf?.id || ''}
                  onChange={(e) => setProfId(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {activeProfs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.crm})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {tr(lang, 'Motivo', 'Motivo')}
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.blockReason}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={tr(lang, 'Ej.: Día libre, evento externo...', 'Ex.: Folga, evento externo...')}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {blockPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    reason === preset
                      ? 'bg-red-50 border-red-300 text-[#991B1B]'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            {mode === 'hours' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="date"
                    min={getTodayIso()}
                    value={singleDate}
                    onChange={(e) => setSingleDate(e.target.value)}
                    className="min-h-[42px] px-3 text-xs font-mono border border-slate-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTimes((prev) =>
                        prev.length === profHours.length ? [] : [...profHours],
                      )
                    }
                    className="text-xs font-semibold text-[#C82333] hover:underline cursor-pointer"
                  >
                    {selectedTimes.length === profHours.length
                      ? tr(lang, 'Limpiar selección', 'Limpar seleção')
                      : tr(lang, 'Seleccionar todo el día', 'Selecionar o dia todo')}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2 max-h-[200px] overflow-y-auto pr-1">
                  {profHours.map((slot) => {
                    const active = selectedTimes.includes(slot);
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => toggleTime(slot)}
                        className={`min-h-[40px] rounded-xl font-mono text-xs font-semibold border cursor-pointer ${
                          active
                            ? 'bg-[#C82333] border-[#C82333] text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-[#C82333]'
                        }`}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr(lang, 'Desde *', 'De *')}
                  </label>
                  <input
                    type="date"
                    required
                    min={getTodayIso()}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tr(lang, 'Hasta (máx. 14 días) *', 'Até (máx. 14 dias) *')}
                  </label>
                  <input
                    type="date"
                    required
                    min={rangeStart || getTodayIso()}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Ban className="w-4 h-4 text-[#FF6B78]" />
              {saving
                ? tr(lang, 'Bloqueando agenda...', 'Bloqueando agenda...')
                : mode === 'vacation'
                  ? tr(lang, 'Bloquear rango completo', 'Bloquear período completo')
                  : tr(
                      lang,
                      `Bloquear ${selectedTimes.length || ''} horario(s)`,
                      `Bloquear ${selectedTimes.length || ''} horário(s)`,
                    )}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <h4 className="text-xs font-bold text-[#0F1D3A]">
              {tr(lang, `Bloqueos activos (${blockedSlots.length})`, `Bloqueios ativos (${blockedSlots.length})`)}
            </h4>
            {blockedSlots.length === 0 ? (
              <p className="text-xs text-slate-500">
                {tr(
                  lang,
                  'No hay horarios bloqueados actualmente.',
                  'Não há horários bloqueados no momento.',
                )}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl max-h-56 overflow-y-auto">
                {blockedSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0F1D3A] truncate">
                        <span className="font-mono">
                          {formatDatePtBr(slot.date)} · {slot.time}
                        </span>{' '}
                        <span className="text-slate-500 font-normal">
                          ({profMap.get(slot.professionalId) || tr(lang, 'Barbero', 'Barbeiro')})
                        </span>
                      </p>
                      <p className="text-[11px] text-[#C82333] truncate">
                        {slot.blockReason || tr(lang, 'Horario bloqueado', 'Horário bloqueado')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={unblockingId === slot.id}
                      onClick={() => void handleUnblock(slot.id)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {tr(lang, 'Liberar', 'Liberar')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
