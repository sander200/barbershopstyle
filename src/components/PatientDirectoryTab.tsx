import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  MessageCircle,
  Printer,
  Scissors,
  Search,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { buildGmailComposeUrl } from '../services/clinicService';
import {
  isAppointmentConfirmed,
  isAppointmentPendingPayment,
  type Appointment,
  type ClinicSettings,
  type CurrencyCode,
} from '../types/clinic';
import {
  buildWhatsAppUrl,
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
} from '../utils/crypto';
import { getStatusLabel, tr, type AppLanguage } from '../utils/i18n';
import type { ManualAppointmentPrefill } from './AgendaActionModals';
import type { DocumentTemplateType } from './ClinicalDocumentModal';

interface AggregatedClient {
  key: string;
  name: string;
  email: string;
  whatsapp: string;
  visits: Appointment[];
  lastVisitDate: string;
  confirmedCount: number;
  pendingCount: number;
  totalDepositPaid15: number;
  pendingBalance85: number;
  favoriteService: string;
  styleNotes: string[];
}

interface PatientDirectoryTabProps {
  appointments: Appointment[];
  clinicSettings: ClinicSettings;
  lang: AppLanguage;
  currency: CurrencyCode;
  onOpenInAgenda: (appointmentId: string) => void;
  onOpenDocument: (appointment: Appointment, template?: DocumentTemplateType) => void;
  onScheduleFollowUp: (prefill: ManualAppointmentPrefill) => void;
}

export function PatientDirectoryTab({
  appointments,
  clinicSettings,
  lang,
  currency,
  onOpenInAgenda,
  onOpenDocument,
  onScheduleFollowUp,
}: PatientDirectoryTabProps) {
  const [queryText, setQueryText] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pending' | 'confirmed'>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const clients = useMemo<AggregatedClient[]>(() => {
    const map = new Map<string, AggregatedClient>();

    const sorted = [...appointments].sort((a, b) =>
      `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`),
    );

    for (const appt of sorted) {
      const phoneKey = appt.patientWhatsapp.replace(/\D/g, '').slice(-9);
      const emailKey = (appt.patientEmail || '').trim().toLowerCase();
      const nameKey = appt.patientName.trim().toLowerCase();
      const key = phoneKey.length >= 7 ? `ph_${phoneKey}` : `em_${emailKey}_${nameKey}`;

      const pricing = extractServicePricing(appt, currency);

      let record = map.get(key);
      if (!record) {
        record = {
          key,
          name: appt.patientName,
          email: appt.patientEmail,
          whatsapp: appt.patientWhatsapp,
          visits: [],
          lastVisitDate: appt.date,
          confirmedCount: 0,
          pendingCount: 0,
          totalDepositPaid15: 0,
          pendingBalance85: 0,
          favoriteService: pricing.serviceName,
          styleNotes: [],
        };
        map.set(key, record);
      }

      record.visits.push(appt);

      if (isAppointmentConfirmed(appt.status)) {
        record.confirmedCount += 1;
        record.totalDepositPaid15 =
          Math.round((record.totalDepositPaid15 + pricing.deposit15) * 100) / 100;
      } else if (isAppointmentPendingPayment(appt.status)) {
        record.pendingCount += 1;
      }

      if (appt.status !== 'cancelled' && appt.status !== 'completed') {
        record.pendingBalance85 =
          Math.round((record.pendingBalance85 + pricing.balance85) * 100) / 100;
      }

      const addNote = (raw: string | undefined) => {
        const clean = (raw || '').trim();
        if (!clean) return;
        if (!record!.styleNotes.some((x) => x.toLowerCase() === clean.toLowerCase())) {
          record!.styleNotes.push(clean);
        }
      };

      addNote(appt.triage?.additionalNotes);
      addNote(appt.clinicalNotes);
    }

    return Array.from(map.values()).sort((a, b) =>
      b.lastVisitDate.localeCompare(a.lastVisitDate),
    );
  }, [appointments, currency]);

  const filteredClients = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return clients.filter((c) => {
      if (filterMode === 'pending' && c.pendingCount === 0) return false;
      if (filterMode === 'confirmed' && c.confirmedCount === 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.whatsapp.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.favoriteService.toLowerCase().includes(q) ||
        c.styleNotes.some((n) => n.toLowerCase().includes(q))
      );
    });
  }, [clients, queryText, filterMode]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.key === selectedKey) || null,
    [clients, selectedKey],
  );

  return (
    <div className="space-y-5">
      {/* Search & Filter Header */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={tr(
              lang,
              'Buscar cliente por nombre, WhatsApp o servicio...',
              'Buscar cliente por nome, WhatsApp ou serviço...',
            )}
            className="w-full min-h-[42px] pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#C82333]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'all', label: tr(lang, `Todos (${clients.length})`, `Todos (${clients.length})`) },
                { id: 'pending', label: tr(lang, 'Pendiente 15%', 'Pendente 15%') },
                { id: 'confirmed', label: tr(lang, 'Confirmados', 'Confirmados') },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  filterMode === f.id
                    ? 'bg-[#132B54] text-white'
                    : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Directory Grid + Client History Sheet */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div
          className={`${
            selectedClient ? 'xl:col-span-5' : 'xl:col-span-12'
          } grid grid-cols-1 ${
            selectedClient ? 'md:grid-cols-1' : 'md:grid-cols-2 lg:grid-cols-3'
          } gap-3.5`}
        >
          {filteredClients.length === 0 ? (
            <div className="col-span-full bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-2">
              <UserRound className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                {tr(
                  lang,
                  'No se encontraron clientes en este filtro.',
                  'Nenhum cliente encontrado neste filtro.',
                )}
              </p>
              <p className="text-xs text-slate-500">
                {tr(
                  lang,
                  'Cada cliente que reserva desde el portal o recepción aparece automáticamente aquí.',
                  'Cada cliente que agenda pelo portal ou recepção aparece automaticamente aqui.',
                )}
              </p>
            </div>
          ) : (
            filteredClients.map((client) => {
              const isSelected = selectedClient?.key === client.key;
              return (
                <button
                  key={client.key}
                  type="button"
                  onClick={() => setSelectedKey(client.key)}
                  className={`bg-white border rounded-2xl p-4 text-left space-y-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#C82333] ring-2 ring-[#C82333]/15'
                      : 'border-slate-200/90 hover:border-[#C82333]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-slate-100 text-[#0F1D3A] font-bold text-xs flex items-center justify-center shrink-0">
                        {client.name
                          .split(' ')
                          .slice(0, 2)
                          .map((s) => s[0])
                          .join('')
                          .toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F1D3A] truncate">{client.name}</p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          {client.whatsapp}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono font-bold text-[#C82333] shrink-0 tabular-nums">
                      {client.visits.length}{' '}
                      {client.visits.length === 1
                        ? tr(lang, 'cita', 'visita')
                        : tr(lang, 'citas', 'visitas')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                    <span className="text-slate-600 truncate max-w-[60%]">
                      {client.favoriteService}
                    </span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      15%: {formatCurrency(client.totalDepositPaid15, currency)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    <span className="inline-flex items-center gap-1">
                      {client.pendingCount > 0 ? (
                        <span className="text-[#C82333] font-semibold">
                          {tr(
                            lang,
                            `${client.pendingCount} pendiente(s) de 15%`,
                            `${client.pendingCount} pendente(s) de 15%`,
                          )}
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-semibold">
                          {tr(lang, 'Al día', 'Em dia')}
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatDatePtBr(client.lastVisitDate)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Client Profile & Service History */}
        {selectedClient && (
          <div className="fixed inset-0 z-50 bg-[#0B1730]/55 backdrop-blur-xs flex items-end xl:static xl:z-auto xl:bg-transparent xl:backdrop-blur-none xl:block xl:col-span-7">
            <div className="w-full bg-white rounded-t-3xl xl:rounded-2xl border border-slate-200 max-h-[90vh] xl:max-h-none flex flex-col overflow-hidden">
              <div className="xl:hidden pt-3 pb-1 flex justify-center">
                <div className="w-10 h-1.5 rounded-full bg-slate-200" />
              </div>

              <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#C82333]">
                    {tr(lang, 'Ficha de Cliente', 'Ficha do Cliente')} ·{' '}
                    {selectedClient.visits.length}{' '}
                    {selectedClient.visits.length === 1 ? 'reserva' : 'reservas'}
                  </p>
                  <h3 className="text-lg font-bold text-[#0F1D3A] truncate">
                    {selectedClient.name}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {selectedClient.whatsapp}
                    {selectedClient.email && !selectedClient.email.endsWith('@barbershop.local')
                      ? ` · ${selectedClient.email}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedKey(null)}
                  aria-label={tr(lang, 'Cerrar ficha', 'Fechar ficha')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5 overflow-y-auto">
                {/* Action Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onScheduleFollowUp({
                        patientName: selectedClient.name,
                        patientEmail: selectedClient.email.endsWith('@barbershop.local')
                          ? ''
                          : selectedClient.email,
                        patientWhatsapp: selectedClient.whatsapp,
                      })
                    }
                    className="min-h-[42px] px-3 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CalendarPlus className="w-4 h-4" />
                    {tr(lang, 'Nueva reserva', 'Nova reserva')}
                  </button>
                  <a
                    href={buildWhatsAppUrl(
                      selectedClient.whatsapp,
                      lang === 'pt-BR'
                        ? `Olá ${selectedClient.name}! Falamos da ${clinicSettings.clinicName}. Gostaria de agendar seu próximo corte ou barba?`
                        : `¡Hola ${selectedClient.name}! Te escribimos desde ${clinicSettings.clinicName}. ¿Quieres reservar tu próximo corte o servicio de barba?`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    WhatsApp
                  </a>
                  <a
                    href={buildGmailComposeUrl(
                      selectedClient.email,
                      lang === 'pt-BR'
                        ? `[${clinicSettings.clinicName}] Esperamos você no seu próximo corte`
                        : `[${clinicSettings.clinicName}] Te esperamos en tu próximo corte`,
                      lang === 'pt-BR'
                        ? `Olá ${selectedClient.name},\n\nObrigado por visitar a ${clinicSettings.clinicName}. Quando quiser agendar seu próximo horário com reserva de 15%, estamos à disposição.\n\nAtenciosamente,\n${clinicSettings.clinicName}`
                        : `Hola ${selectedClient.name},\n\nGracias por visitarnos en ${clinicSettings.clinicName}. Cuando desees reservar tu próxima cita con reserva del 15%, estamos disponibles.\n\nSaludos,\n${clinicSettings.clinicName}`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Mail className="w-4 h-4" />
                    {tr(lang, 'Enviar correo', 'Enviar e-mail')}
                  </a>
                </div>

                {/* Client Financial & Style Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70 space-y-1">
                    <p className="font-bold text-emerald-900 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      {tr(lang, '15% validado', '15% validado')}
                    </p>
                    <p className="font-mono text-base font-bold text-emerald-800 tabular-nums">
                      {formatCurrency(selectedClient.totalDepositPaid15, currency)}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <p className="font-bold text-[#0F1D3A] inline-flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-[#C82333]" />
                      {tr(lang, 'Saldo en local (85%)', 'Saldo no local (85%)')}
                    </p>
                    <p className="font-mono text-base font-bold text-[#0F1D3A] tabular-nums">
                      {formatCurrency(selectedClient.pendingBalance85, currency)}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <p className="font-bold text-[#0F1D3A] inline-flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5 text-[#C82333]" />
                      {tr(lang, 'Preferencias de estilo', 'Preferências de estilo')}
                    </p>
                    <p className="text-slate-700 leading-relaxed line-clamp-2">
                      {selectedClient.styleNotes.length > 0
                        ? selectedClient.styleNotes.join(' · ')
                        : tr(lang, 'Sin notas registradas', 'Sem anotações registradas')}
                    </p>
                  </div>
                </div>

                {/* Chronological Service Timeline */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-[#0F1D3A]">
                    {tr(
                      lang,
                      `Historial de Servicios (${selectedClient.visits.length})`,
                      `Histórico de Serviços (${selectedClient.visits.length})`,
                    )}
                  </h4>
                  <div className="space-y-3">
                    {selectedClient.visits.map((visit) => {
                      const pricing = extractServicePricing(visit, currency);
                      const cur = pricing.currency;
                      const confirmed = isAppointmentConfirmed(visit.status);
                      return (
                        <div
                          key={visit.id}
                          className="p-4 rounded-xl border border-slate-200/90 bg-white space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-[#0F1D3A] tabular-nums">
                                {formatDatePtBr(visit.date)} · {visit.time}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="text-slate-600">{visit.professionalName}</span>
                            </div>
                            <span
                              className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                                confirmed ? 'text-emerald-700' : 'text-[#C82333]'
                              }`}
                            >
                              {confirmed ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                              {getStatusLabel(visit.status, lang)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 px-3 py-2 rounded-lg">
                            <span className="font-semibold text-[#0F1D3A]">
                              {pricing.serviceName} ({pricing.durationMin} min)
                            </span>
                            <span className="font-mono tabular-nums text-slate-700">
                              Total {formatCurrency(pricing.totalPrice, cur)} · 15%:{' '}
                              <strong className="text-[#C82333]">
                                {formatCurrency(pricing.deposit15, cur)}
                              </strong>{' '}
                              · 85%: <strong>{formatCurrency(pricing.balance85, cur)}</strong>
                            </span>
                          </div>

                          {visit.triage.additionalNotes && (
                            <p className="text-xs text-slate-700">
                              <span className="font-semibold text-[#0F1D3A]">
                                {tr(lang, 'Estilo solicitado:', 'Estilo solicitado:')}
                              </span>{' '}
                              {visit.triage.additionalNotes}
                            </p>
                          )}

                          {visit.clinicalNotes && (
                            <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg">
                              <span className="font-semibold text-[#0F1D3A] block mb-0.5">
                                {tr(lang, 'Notas del barbero:', 'Notas do barbeiro:')}
                              </span>
                              {visit.clinicalNotes}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => onOpenDocument(visit, 'comprobante_reserva')}
                              className="min-h-[34px] px-3 rounded-lg bg-red-50 hover:bg-red-100 text-[#C82333] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              {tr(lang, 'Comprobante PDF', 'Comprovante PDF')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenInAgenda(visit.id)}
                              className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {tr(lang, 'Gestionar en Agenda', 'Gerenciar na Agenda')}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
