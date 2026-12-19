import { Bell, BellRing, CheckCircle2 } from 'lucide-react';
import type { Appointment, CurrencyCode } from '../../types/clinic';
import {
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getMinutesUntilAppointment,
} from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';

interface ClientReminderBannerProps {
  appointments: Appointment[];
  shopName: string;
  currency: CurrencyCode;
  lang: AppLanguage;
  confirmingAttendanceId: string | null;
  notificationsEnabled: boolean;
  onEnableNotifications: () => void;
  onConfirmAttendance: (appt: Appointment) => void;
}

export function ClientReminderBanner({
  appointments,
  shopName,
  currency,
  lang,
  confirmingAttendanceId,
  notificationsEnabled,
  onEnableNotifications,
  onConfirmAttendance,
}: ClientReminderBannerProps) {
  if (appointments.length === 0) return null;

  const nextAppt = appointments[0];
  const pr = extractServicePricing(nextAppt, currency, shopName);
  const mins = getMinutesUntilAppointment(nextAppt.date, nextAppt.time);
  const depositLabel = formatCurrency(pr.deposit15, pr.currency);

  return (
    <div
      role="alert"
      className="rounded-2xl bg-red-50 border-2 border-[#C82333] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
    >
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
              `Recuerda: la no comparecencia al horario marcado implica la pérdida del 15% abonado (${depositLabel}).`,
              `Lembre-se: o não comparecimento ao horário marcado implica a perda dos 15% pagos (${depositLabel}).`,
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
        {!notificationsEnabled && (
          <button
            type="button"
            onClick={onEnableNotifications}
            className="min-h-[44px] px-3.5 rounded-xl border border-red-200 bg-white hover:bg-red-100/60 text-[#991B1B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5" />
            {tr(lang, 'Activar alertas', 'Ativar alertas')}
          </button>
        )}
        <button
          type="button"
          disabled={confirmingAttendanceId === nextAppt.id}
          onClick={() => onConfirmAttendance(nextAppt)}
          className="min-h-[44px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          {confirmingAttendanceId === nextAppt.id
            ? tr(lang, 'Confirmando...', 'Confirmando...')
            : tr(lang, 'Confirmar asistencia ahora', 'Confirmar presença agora')}
        </button>
      </div>
    </div>
  );
}
