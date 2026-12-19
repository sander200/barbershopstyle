import {
  Ban,
  CalendarDays,
  FileSpreadsheet,
  LayoutDashboard,
  Menu,
  Plus,
  Scissors,
  Settings,
  Store,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type { Appointment, CurrencyCode } from '../../types/clinic';
import { extractServicePricing, formatCurrency, formatDatePtBr } from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';
import { useEscapeKey } from '../../hooks/useEscapeKey';

export type DashboardTab =
  | 'dashboard'
  | 'agenda'
  | 'finanzas'
  | 'barberos'
  | 'pacientes'
  | 'configuracoes';

interface DashboardMobileShellProps {
  activeTab: DashboardTab;
  isAdmin: boolean;
  lang: AppLanguage;
  currency: CurrencyCode;
  showMobileMoreMenu: boolean;
  showAlertsDrawer: boolean;
  pendingPaymentQueue: Appointment[];
  onSelectTab: (tab: DashboardTab) => void;
  onToggleMoreMenu: (open: boolean) => void;
  onToggleAlertsDrawer: (open: boolean) => void;
  onOpenManualBooking: () => void;
  onOpenBlockModal: () => void;
  onExportExcel: () => void;
  onBackToPatient: () => void;
  onValidateDeposit15: (appt: Appointment) => void;
  onInspectAppointment: (apptId: string) => void;
}

export function DashboardMobileShell({
  activeTab,
  isAdmin,
  lang,
  currency,
  showMobileMoreMenu,
  showAlertsDrawer,
  pendingPaymentQueue,
  onSelectTab,
  onToggleMoreMenu,
  onToggleAlertsDrawer,
  onOpenManualBooking,
  onOpenBlockModal,
  onExportExcel,
  onBackToPatient,
  onValidateDeposit15,
  onInspectAppointment,
}: DashboardMobileShellProps) {
  useEscapeKey(showMobileMoreMenu, () => onToggleMoreMenu(false));
  useEscapeKey(showAlertsDrawer, () => onToggleAlertsDrawer(false));

  return (
    <>
      {/* Mobile Bottom Navigation Bar (safe-area aware for Capacitor Android/iOS) */}
      <nav
        aria-label={tr(lang, 'Menú inferior de barbería', 'Menu inferior da barbearia')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#132B54] text-blue-100 border-t border-white/15 safe-bottom"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {[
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
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onToggleMoreMenu(false);
                  onSelectTab(item.id);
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
            onClick={() => onToggleMoreMenu(!showMobileMoreMenu)}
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
          onClick={() => onToggleMoreMenu(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 pb-8 safe-bottom space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-200 mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F1D3A]">
                {tr(lang, 'Acciones Rápidas', 'Ações Rápidas')}
              </h3>
              <button
                type="button"
                onClick={() => onToggleMoreMenu(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onToggleMoreMenu(false);
                  onOpenManualBooking();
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
                  onToggleMoreMenu(false);
                  onSelectTab('pacientes');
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
                    onToggleMoreMenu(false);
                    onSelectTab('barberos');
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
                  onToggleMoreMenu(false);
                  onOpenBlockModal();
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
                  onToggleMoreMenu(false);
                  onExportExcel();
                }}
                className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
                <span className="text-xs font-bold text-emerald-950">Exportar Excel</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMoreMenu(false);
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

      {/* Alerts Drawer (Pending 15% Payments) */}
      {showAlertsDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Centro de alertas', 'Central de alertas')}
          className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex justify-end"
          onClick={() => onToggleAlertsDrawer(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full flex flex-col overflow-hidden shadow-xl safe-top safe-bottom"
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
                onClick={() => onToggleAlertsDrawer(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto overscroll-contain flex-1">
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
                            onValidateDeposit15(appt);
                            onToggleAlertsDrawer(false);
                          }}
                          className="flex-1 min-h-[34px] rounded-lg bg-[#15803D] text-white font-semibold cursor-pointer"
                        >
                          Validar 15%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onInspectAppointment(appt.id);
                            onToggleAlertsDrawer(false);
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
    </>
  );
}
