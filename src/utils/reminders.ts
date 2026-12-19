import {
  isAttendanceConfirmed,
  type Appointment,
  type CurrencyCode,
} from '../types/clinic';
import {
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getMinutesUntilAppointment,
  isAppointmentWithinReminderWindow,
} from './crypto';
import { tr, type AppLanguage } from './i18n';
import {
  cancelNativeReminder1h,
  requestReminderNotificationPermission,
  scheduleNativeReminder1h,
} from './platform';

const AUTO_REMINDED_STORAGE_KEY = 'barbershopstyle_auto_reminded_1h_v1';

function readAutoRemindedSet(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(AUTO_REMINDED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function markLocallyAutoReminded(appointmentId: string): void {
  try {
    const set = readAutoRemindedSet();
    set.add(appointmentId);
    window.sessionStorage.setItem(AUTO_REMINDED_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-80)));
  } catch {
    // Ignore storage error
  }
}

export function isEligibleForAutomated1hReminder(appointment: Appointment): boolean {
  if (appointment.status !== 'in_progress') return false;
  if (isAttendanceConfirmed(appointment)) return false;
  return isAppointmentWithinReminderWindow(appointment.date, appointment.time);
}

export function isEligibleForAutomaticEmailDispatch(appointment: Appointment): boolean {
  if (!isEligibleForAutomated1hReminder(appointment)) return false;
  if (appointment.reminderSentAt) return false;
  if (!appointment.patientEmail || !appointment.patientEmail.includes('@')) return false;
  const mins = getMinutesUntilAppointment(appointment.date, appointment.time);
  return mins >= 0 && mins <= 65;
}

export function build1hNotificationCopy(
  appointment: Appointment,
  shopName: string,
  lang: AppLanguage,
  fallbackCurrency: CurrencyCode,
): { title: string; body: string } {
  const pricing = extractServicePricing(appointment, fallbackCurrency, shopName);
  const slotLabel = formatSlotRangeLabel(appointment.time, pricing.slotsRequired);
  const depositLabel = formatCurrency(pricing.deposit15, pricing.currency);
  const mins = getMinutesUntilAppointment(appointment.date, appointment.time);

  const title = tr(
    lang,
    `⏰ ${shopName} · Tu cita es en ${Math.max(1, Math.min(60, mins))} min`,
    `⏰ ${shopName} · Seu horário é em ${Math.max(1, Math.min(60, mins))} min`,
  );
  const body = tr(
    lang,
    `${pricing.serviceName} con ${appointment.professionalName} (${formatDatePtBr(appointment.date)} ${slotLabel}). Confirma tu asistencia ahora para no perder el 15% abonado (${depositLabel}).`,
    `${pricing.serviceName} com ${appointment.professionalName} (${formatDatePtBr(appointment.date)} ${slotLabel}). Confirme sua presença agora para não perder os 15% pagos (${depositLabel}).`,
  );
  return { title, body };
}

/**
 * Synchronizes local 1-hour-before notifications (Android Capacitor LocalNotifications + Web Notification API)
 * for all confirmed upcoming client appointments, and cancels notifications for confirmed/cancelled/completed ones.
 */
export async function syncClient1hReminders(params: {
  appointments: Appointment[];
  shopName: string;
  lang: AppLanguage;
  currency: CurrencyCode;
}): Promise<{ scheduledCount: number }> {
  let scheduledCount = 0;
  const alreadyAlerted = readAutoRemindedSet();

  for (const appt of params.appointments) {
    if (appt.status !== 'in_progress' || isAttendanceConfirmed(appt)) {
      await cancelNativeReminder1h(appt.id);
      continue;
    }

    const mins = getMinutesUntilAppointment(appt.date, appt.time);
    if (mins < -15 || mins > 72 * 60) {
      continue;
    }

    const { title, body } = build1hNotificationCopy(
      appt,
      params.shopName,
      params.lang,
      params.currency,
    );

    const inWindowNow = mins <= 65;
    if (inWindowNow && alreadyAlerted.has(appt.id)) {
      continue;
    }

    const ok = await scheduleNativeReminder1h({
      appointmentId: appt.id,
      protocol: appt.protocol,
      dateIso: appt.date,
      timeHm: appt.time,
      title,
      body,
    });
    if (ok) {
      scheduledCount += 1;
      if (inWindowNow) {
        markLocallyAutoReminded(appt.id);
      }
    }
  }

  return { scheduledCount };
}

export { requestReminderNotificationPermission };
