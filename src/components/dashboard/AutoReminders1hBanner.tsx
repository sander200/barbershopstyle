import { BellRing, CheckCircle2, Mail, MessageCircle } from 'lucide-react';
import type { Appointment, CurrencyCode, RegionCode } from '../../types/clinic';
import {
  buildReminderMessage,
  buildWhatsAppUrl,
  extractServicePricing,
  formatSlotRangeLabel,
  getMinutesUntilAppointment,
} from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';

interface AutoReminders1hBannerProps {
  appointments: Appointment[];
  shopName: string;
  pixKey: string;
  region: RegionCode;
  currency: CurrencyCode;
  lang: AppLanguage;
  onMarkWhatsappSent: (appointmentId: string) => void;
  onSendEmailNow: (appt: Appointment) => void;
}

export function AutoReminders1hBanner({
  appointments,
  shopName,
  pixKey,
  region,
  currency,
  lang,
  onMarkWhatsappSent,
  onSendEmailNow,
}: AutoReminders1hBannerProps) {
  if (appointments.length === 0) return null;

  const countryCode = region === 'BR' ? '55' : '58';

  return (
    <section
      aria-label={tr(
        lang,
        'Recordatorios automáticos 1 hora antes',
        'Lembretes automáticos 1 hora antes',
      )}
      className="bg-amber-50/90 border border-amber-300 rounded-2xl p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#C82333] text-white flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#0F1D3A]">
              {tr(
                lang,
                `Recordatorio Automático 1h Antes (${appointments.length} pendiente(s) de confirmar)`,
                `Lembrete Automático 1h Antes (${appointments.length} aguardando confirmação)`,
              )}
            </h3>
            <p className="text-xs text-amber-900/80">
              {tr(
                lang,
                'Aviso automático por correo activado + acceso rápido de WhatsApp con política de pérdida del 15%.',
                'Envio automático por e-mail ativado + atalho rápido de WhatsApp com política de perda dos 15%.',
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {appointments.slice(0, 4).map((appt) => {
          const pricing = extractServicePricing(appt, currency, shopName);
          const mins = getMinutesUntilAppointment(appt.date, appt.time);
          const waMsg = buildReminderMessage(appt, shopName, lang, currency, pixKey);
          const waHref = buildWhatsAppUrl(appt.patientWhatsapp, waMsg, countryCode);

          return (
            <div
              key={appt.id}
              className="bg-white border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <strong className="text-[#0F1D3A] truncate">{appt.patientName}</strong>
                  <span className="font-mono text-[11px] font-bold text-[#C82333]">
                    {formatSlotRangeLabel(appt.time, pricing.slotsRequired)}
                  </span>
                  {mins > 0 && mins <= 75 && (
                    <span className="px-1.5 py-0.5 rounded bg-red-50 text-[#991B1B] font-mono text-[10px] font-semibold">
                      ~{mins} min
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 truncate">
                  {pricing.serviceName} · {appt.professionalName}
                </p>
                {appt.reminderSentAt && (
                  <p className="text-[10px] text-emerald-700 font-semibold inline-flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3 h-3" />
                    {tr(lang, 'Recordatorio enviado', 'Lembrete enviado')}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onMarkWhatsappSent(appt.id)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => onSendEmailNow(appt)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#132B54] hover:bg-[#1B3B73] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                  title={tr(lang, 'Enviar recordatorio por correo', 'Enviar lembrete por e-mail')}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
