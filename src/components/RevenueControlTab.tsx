import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  DollarSign,
  Download,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  type Appointment,
  type CurrencyCode,
} from '../types/clinic';
import {
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatSlotRangeLabel,
  getTodayIso,
} from '../utils/crypto';
import { tr, type AppLanguage } from '../utils/i18n';

type RevenuePeriod = 'daily' | 'weekly' | 'monthly' | 'all';

interface RevenueControlTabProps {
  appointments: Appointment[];
  shopName: string;
  lang: AppLanguage;
  currency: CurrencyCode;
  exportingExcel: boolean;
  onExportExcel: () => void;
}

interface PeriodBucket {
  key: string;
  label: string;
  totalBookings: number;
  confirmedDeposit15: number;
  completedBalance85: number;
  abandonedDeposit15: number;
  abandonedCount: number;
  totalCollected: number;
}

function getIsoWeekKey(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getWeekBounds(refIso: string): { start: string; end: string } {
  const parts = refIso.split('-').map(Number);
  const base =
    parts.length === 3 && !parts.some((n) => !Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0)
      : new Date();
  const day = base.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(base);
  mon.setDate(base.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(mon), end: fmt(sun) };
}

function formatMonthLabel(monthKey: string, lang: AppLanguage): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  const dt = new Date(y, m - 1, 15);
  const label = dt.toLocaleDateString(lang === 'pt-BR' ? 'pt-BR' : 'es-ES', {
    month: 'long',
    year: 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function RevenueControlTab({
  appointments,
  shopName,
  lang,
  currency,
  exportingExcel,
  onExportExcel,
}: RevenueControlTabProps) {
  const todayIso = getTodayIso();
  const [period, setPeriod] = useState<RevenuePeriod>('monthly');
  const [selectedDay, setSelectedDay] = useState(todayIso);
  const [selectedMonth, setSelectedMonth] = useState(todayIso.slice(0, 7));

  const weekBounds = useMemo(() => getWeekBounds(selectedDay), [selectedDay]);

  const filteredAppointments = useMemo(() => {
    if (period === 'all') return appointments;
    if (period === 'daily') {
      return appointments.filter((a) => a.date === selectedDay);
    }
    if (period === 'weekly') {
      return appointments.filter((a) => a.date >= weekBounds.start && a.date <= weekBounds.end);
    }
    return appointments.filter((a) => a.date.startsWith(selectedMonth));
  }, [appointments, period, selectedDay, selectedMonth, weekBounds]);

  const metrics = useMemo(() => {
    let confirmedDeposit15 = 0;
    let completedBalance85 = 0;
    let pendingBalance85 = 0;
    let abandonedDeposit15 = 0;
    let abandonedCount = 0;
    let confirmedCount = 0;
    let completedCount = 0;

    for (const appt of filteredAppointments) {
      const pricing = extractServicePricing(appt, currency, shopName);
      if (isAppointmentNoShow(appt)) {
        abandonedCount += 1;
        abandonedDeposit15 += pricing.deposit15;
        continue;
      }
      if (appt.status === 'cancelled') continue;

      if (isAppointmentConfirmed(appt.status)) {
        confirmedCount += 1;
        confirmedDeposit15 += pricing.deposit15;
      }
      if (appt.status === 'completed') {
        completedCount += 1;
        completedBalance85 += pricing.balance85;
      } else {
        pendingBalance85 += pricing.balance85;
      }
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const totalCashCollected = round2(confirmedDeposit15 + completedBalance85 + abandonedDeposit15);

    return {
      confirmedDeposit15: round2(confirmedDeposit15),
      completedBalance85: round2(completedBalance85),
      pendingBalance85: round2(pendingBalance85),
      abandonedDeposit15: round2(abandonedDeposit15),
      abandonedCount,
      confirmedCount,
      completedCount,
      totalCashCollected,
    };
  }, [filteredAppointments, currency, shopName]);

  const periodBuckets = useMemo(() => {
    const map = new Map<string, PeriodBucket>();
    const mode = period === 'monthly' || period === 'all' ? 'month' : period === 'weekly' ? 'day' : 'day';

    const source = period === 'daily' ? appointments : filteredAppointments;
    for (const appt of source) {
      const pricing = extractServicePricing(appt, currency, shopName);
      const isNoShow = isAppointmentNoShow(appt);
      if (appt.status === 'cancelled' && !isNoShow) continue;

      const key =
        period === 'all'
          ? appt.date.slice(0, 7)
          : period === 'monthly'
            ? getIsoWeekKey(appt.date)
            : mode === 'day'
              ? appt.date
              : appt.date.slice(0, 7);

      const label =
        period === 'all'
          ? formatMonthLabel(key, lang)
          : period === 'monthly'
            ? tr(lang, `Semana ${key.split('-W')[1]} · ${key.split('-W')[0]}`, `Semana ${key.split('-W')[1]} · ${key.split('-W')[0]}`)
            : formatDatePtBr(key);

      const existing = map.get(key) || {
        key,
        label,
        totalBookings: 0,
        confirmedDeposit15: 0,
        completedBalance85: 0,
        abandonedDeposit15: 0,
        abandonedCount: 0,
        totalCollected: 0,
      };

      existing.totalBookings += 1;
      if (isNoShow) {
        existing.abandonedCount += 1;
        existing.abandonedDeposit15 += pricing.deposit15;
      } else {
        if (isAppointmentConfirmed(appt.status)) {
          existing.confirmedDeposit15 += pricing.deposit15;
        }
        if (appt.status === 'completed') {
          existing.completedBalance85 += pricing.balance85;
        }
      }
      existing.totalCollected =
        Math.round(
          (existing.confirmedDeposit15 +
            existing.completedBalance85 +
            existing.abandonedDeposit15) *
            100,
        ) / 100;

      map.set(key, existing);
    }

    return Array.from(map.values())
      .sort((a, b) => b.key.localeCompare(a.key))
      .slice(0, 14);
  }, [appointments, filteredAppointments, period, currency, shopName, lang]);

  const abandonedBookings = useMemo(
    () =>
      filteredAppointments
        .filter((a) => isAppointmentNoShow(a))
        .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)),
    [filteredAppointments],
  );

  const periodLabel =
    period === 'daily'
      ? `${tr(lang, 'Día', 'Dia')} ${formatDatePtBr(selectedDay)}`
      : period === 'weekly'
        ? `${formatDatePtBr(weekBounds.start)} – ${formatDatePtBr(weekBounds.end)}`
        : period === 'monthly'
          ? formatMonthLabel(selectedMonth, lang)
          : tr(lang, 'Historial completo', 'Histórico completo');

  return (
    <div className="space-y-6 tab-panel-enter">
      {/* Header & Period Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-semibold text-[#C82333]">
            {tr(lang, 'CONTROL ADMINISTRATIVO DE INGRESOS', 'CONTROLE ADMINISTRATIVO DE RECEITAS')}
          </p>
          <h2 className="text-xl font-bold text-[#132B54] tracking-tight mt-0.5">
            {shopName} · {periodLabel}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {tr(
              lang,
              'Seguimiento diario, semanal y mensual de reservas 15%, liquidaciones 85% y retenciones por agendamiento abandonado.',
              'Acompanhamento diário, semanal e mensal de sinais de 15%, saldos de 85% e retenções por agendamento abandonado.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
            {(
              [
                { id: 'daily', label: tr(lang, 'Diario', 'Diário') },
                { id: 'weekly', label: tr(lang, 'Semanal', 'Semanal') },
                { id: 'monthly', label: tr(lang, 'Mensual', 'Mensal') },
                { id: 'all', label: tr(lang, 'Total', 'Total') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  period === tab.id
                    ? 'bg-[#132B54] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#132B54]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(period === 'daily' || period === 'weekly') && (
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              className="min-h-[42px] px-3 text-xs font-mono border border-slate-300 rounded-xl bg-white text-[#0F1D3A]"
            />
          )}

          {period === 'monthly' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[42px] px-3 text-xs font-mono border border-slate-300 rounded-xl bg-white text-[#0F1D3A]"
            />
          )}

          <button
            type="button"
            disabled={exportingExcel}
            onClick={onExportExcel}
            className="min-h-[42px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#FF6B78]" />
            {exportingExcel
              ? tr(lang, 'Generando Excel...', 'Gerando Excel...')
              : tr(lang, 'Exportar Excel (.XLSX)', 'Exportar Excel (.XLSX)')}
          </button>
        </div>
      </div>

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#132B54] text-white rounded-2xl p-5 border border-[#1E3F7A] space-y-2">
          <div className="flex items-center justify-between text-blue-200 text-xs font-medium">
            <span>{tr(lang, 'Total ingresado en caja', 'Total recebido em caixa')}</span>
            <TrendingUp className="w-4 h-4 text-[#FF6B78]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums">
            {formatCurrency(metrics.totalCashCollected, currency)}
          </p>
          <p className="text-[11px] text-blue-200/90">
            {tr(
              lang,
              '15% confirmado + 85% completado + 15% retenido',
              '15% confirmado + 85% concluído + 15% retido',
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/90 space-y-2">
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium">
            <span>{tr(lang, 'Reservas 15% validadas', 'Reservas 15% validadas')}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCurrency(metrics.confirmedDeposit15, currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            {metrics.confirmedCount}{' '}
            {tr(lang, 'cita(s) confirmada(s)', 'agendamento(s) confirmado(s)')}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/90 space-y-2">
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium">
            <span>{tr(lang, 'Saldo 85% cobrado en local', 'Saldo 85% pago na barbearia')}</span>
            <Wallet className="w-4 h-4 text-[#132B54]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#132B54]">
            {formatCurrency(metrics.completedBalance85, currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            {tr(lang, 'Por cobrar:', 'A receber:')}{' '}
            <strong className="font-mono text-slate-700">
              {formatCurrency(metrics.pendingBalance85, currency)}
            </strong>
          </p>
        </div>

        <div className="bg-red-50/75 rounded-2xl p-5 border border-red-200 space-y-2">
          <div className="flex items-center justify-between text-[#991B1B] text-xs font-semibold">
            <span>
              {tr(
                lang,
                'Valor pago de agendamiento abandonado',
                'Valor pago de agendamento abandonado',
              )}
            </span>
            <AlertTriangle className="w-4 h-4 text-[#C82333] shrink-0" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#C82333]">
            {formatCurrency(metrics.abandonedDeposit15, currency)}
          </p>
          <p className="text-[11px] text-red-900/80">
            {metrics.abandonedCount}{' '}
            {tr(
              lang,
              'inasistencia(s) · 15% retenido por incumplimiento',
              'falta(s) · 15% retido por não comparecimento',
            )}
          </p>
        </div>
      </div>

      {/* Period Breakdown Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#C82333]" />
            <h3 className="text-sm font-bold text-[#132B54]">
              {period === 'all'
                ? tr(lang, 'Evolución mensual de ingresos', 'Evolução mensal de receitas')
                : period === 'monthly'
                  ? tr(lang, 'Desglose semanal del mes', 'Detalhamento semanal do mês')
                  : tr(lang, 'Desglose diario de ingresos', 'Detalhamento diário de receitas')}
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {periodBuckets.length} {tr(lang, 'período(s)', 'período(s)')}
          </span>
        </div>

        {periodBuckets.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {tr(
              lang,
              'No hay movimientos registrados para este período.',
              'Não há movimentações registradas para este período.',
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">
                    {tr(lang, 'Período', 'Período')}
                  </th>
                  <th className="py-3 px-4 font-semibold text-center">
                    {tr(lang, 'Citas', 'Agend.')}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right">
                    {tr(lang, 'Reservas 15%', 'Reservas 15%')}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right">
                    {tr(lang, 'Local 85%', 'Local 85%')}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right text-[#C82333]">
                    {tr(lang, 'Agend. abandonado (15%)', 'Agend. abandonado (15%)')}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right text-[#132B54]">
                    {tr(lang, 'Total en caja', 'Total em caixa')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodBuckets.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-medium text-[#0F1D3A] whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs text-slate-600 tabular-nums">
                      {row.totalBookings}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-emerald-700 font-semibold tabular-nums">
                      {formatCurrency(row.confirmedDeposit15, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[#132B54] font-semibold tabular-nums">
                      {formatCurrency(row.completedBalance85, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[#C82333] font-semibold tabular-nums">
                      {formatCurrency(row.abandonedDeposit15, currency)}
                      {row.abandonedCount > 0 && (
                        <span className="ml-1 text-[10px] text-red-700/80">
                          ({row.abandonedCount})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm font-bold text-[#132B54] tabular-nums">
                      {formatCurrency(row.totalCollected, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Explicit Ledger: Valor pago de agendamiento abandonado */}
      <div className="bg-white rounded-2xl border border-red-200/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-red-100 bg-red-50/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#C82333]" />
            <h3 className="text-sm font-bold text-[#991B1B]">
              {tr(
                lang,
                'Registro: Valor pago de agendamiento abandonado (No-Show)',
                'Registro: Valor pago de agendamento abandonado (Falta)',
              )}
            </h3>
          </div>
          <span className="text-xs font-mono font-bold text-[#C82333] tabular-nums">
            {formatCurrency(metrics.abandonedDeposit15, currency)}
          </span>
        </div>

        {abandonedBookings.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            {tr(
              lang,
              'No hay citas incumplidas en este período. Cuando un cliente confirmado no asista a su horario, usa "No asistió · Retener 15%" desde la Agenda para contabilizar aquí el valor retenido.',
              'Não há agendamentos abandonados neste período. Quando um cliente confirmado não comparecer, use "Não compareceu · Reter 15%" na Agenda para registrar aqui o valor retido.',
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {abandonedBookings.map((appt) => {
              const p = extractServicePricing(appt, currency, shopName);
              return (
                <div
                  key={appt.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-bold text-[#0F1D3A]">
                      {appt.patientName}{' '}
                      <span className="font-mono font-normal text-slate-500">
                        · {appt.protocol}
                      </span>
                    </p>
                    <p className="text-slate-600 mt-0.5">
                      {formatDatePtBr(appt.date)} ·{' '}
                      <span className="font-mono">
                        {formatSlotRangeLabel(appt.time, p.slotsRequired)}
                      </span>{' '}
                      · {p.serviceName} · {appt.professionalName}
                    </p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <span className="inline-block font-mono font-bold text-sm text-[#C82333] tabular-nums">
                      + {formatCurrency(p.deposit15, p.currency)}
                    </span>
                    <p className="text-[11px] text-red-700 font-medium">
                      {tr(
                        lang,
                        'Valor pago de agendamiento abandonado',
                        'Valor pago de agendamento abandonado',
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
