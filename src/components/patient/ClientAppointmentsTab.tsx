import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  CreditCard,
  LogOut,
  MessageCircle,
  Printer,
  QrCode,
  User as UserIcon,
} from 'lucide-react';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  isAppointmentPendingPayment,
  isAttendanceConfirmed,
  type Appointment,
  type BarbershopProfile,
  type ClinicSettings,
  type CurrencyCode,
  type RegionCode,
} from '../../types/clinic';
import {
  buildPatientConfirmationMessage,
  buildWhatsAppUrl,
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
} from '../../utils/crypto';
import { getStatusLabel, tr, type AppLanguage } from '../../utils/i18n';

export interface ClientAppointmentsTabProps {
  user: User | null;
  userInitials: string;
  userFirstName: string;
  myAppointments: Appointment[];
  upcomingAppointments: Appointment[];
  loadingAppointments: boolean;
  activeShop: BarbershopProfile;
  clinicSettings: ClinicSettings;
  paymentMethods: string[];
  lang: AppLanguage;
  region: RegionCode;
  currency: CurrencyCode;
  confirmingAttendanceId: string | null;
  confirmCancelId: string | null;
  cancellingId: string | null;
  onOpenLogin: () => void;
  onNewBooking: () => void;
  onSignOut: () => Promise<void>;
  onConfirmAttendance: (appt: Appointment) => Promise<void>;
  onOpenProofModal: (appt: Appointment, currentRef: string, currentMethod: string) => void;
  onOpenAsaasPix?: (appt: Appointment) => void;
  onOpenDocument: (appt: Appointment) => void;
  onRequestCancel: (appointmentId: string) => void;
  onConfirmCancel: (appt: Appointment) => Promise<void>;
}

export function ClientAppointmentsTab({
  user,
  userInitials,
  userFirstName,
  myAppointments,
  upcomingAppointments,
  loadingAppointments,
  activeShop,
  clinicSettings,
  paymentMethods,
  lang,
  region,
  currency,
  confirmingAttendanceId,
  confirmCancelId,
  cancellingId,
  onOpenLogin,
  onNewBooking,
  onSignOut,
  onConfirmAttendance,
  onOpenProofModal,
  onOpenAsaasPix,
  onOpenDocument,
  onRequestCancel,
  onConfirmCancel,
}: ClientAppointmentsTabProps) {
  const countryCode = region === 'BR' ? '55' : '58';

  return (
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
            onClick={onOpenLogin}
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
                onClick={onNewBooking}
                className="min-h-[44px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold cursor-pointer"
              >
                {tr(lang, 'Nueva reserva', 'Novo agendamento')}
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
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
                onClick={onNewBooking}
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
                          onClick={() => void onConfirmAttendance(appt)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Bell className="w-3.5 h-3.5 text-[#FF6B78]" />
                          {confirmingAttendanceId === appt.id
                            ? tr(lang, 'Confirmando...', 'Confirmando...')
                            : tr(lang, 'Confirmar asistencia', 'Confirmar presença')}
                        </button>
                      )}

                      {pending && cur === 'BRL' && onOpenAsaasPix && (
                        <button
                          type="button"
                          onClick={() => onOpenAsaasPix(appt)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5 text-[#FF6B78]" />
                          {tr(lang, 'Pagar 15% PIX (Asaas)', 'Pagar 15% PIX (Asaas)')}
                        </button>
                      )}

                      {pending && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenProofModal(
                              appt,
                              pricing.paymentReference || '',
                              pricing.paymentMethod || paymentMethods[0],
                            )
                          }
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                            countryCode,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenDocument(appt)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        PDF
                      </button>

                      {appt.status !== 'cancelled' && appt.status !== 'completed' && (
                        confirmCancelId === appt.id ? (
                          <button
                            type="button"
                            disabled={cancellingId === appt.id}
                            onClick={() => void onConfirmCancel(appt)}
                            className="min-h-[44px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {cancellingId === appt.id
                              ? tr(lang, 'Cancelando...', 'Cancelando...')
                              : tr(lang, 'Confirmar cancelar', 'Confirmar cancelamento')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onRequestCancel(appt.id)}
                            className="min-h-[44px] px-3.5 rounded-xl text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer ml-auto"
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
  );
}
