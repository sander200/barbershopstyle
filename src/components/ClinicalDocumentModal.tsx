import { useEffect, useState } from 'react';
import { Download, Printer, Scissors, X } from 'lucide-react';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  isAttendanceConfirmed,
  type Appointment,
  type ClinicSettings,
  type CurrencyCode,
} from '../types/clinic';
import {
  extractServicePricing,
  formatCurrency,
  formatDatePtBr,
  formatHashFingerprint,
  formatSlotRangeLabel,
  sha256Hex,
} from '../utils/crypto';
import { getStatusLabel, parseRegionalConfig, tr, type AppLanguage } from '../utils/i18n';
import { saveOrShareBinaryFile } from '../utils/platform';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type DocumentTemplateType = 'comprobante_reserva';

interface ClinicalDocumentModalProps {
  appointment: Appointment;
  clinicSettings: ClinicSettings;
  pixKey?: string;
  lang?: AppLanguage;
  currency?: CurrencyCode;
  defaultTemplate?: DocumentTemplateType;
  allowEditSst?: boolean;
  onClose: () => void;
}

export function ClinicalDocumentModal({
  appointment,
  clinicSettings,
  pixKey,
  lang = 'es-VE',
  currency = 'USD',
  onClose,
}: ClinicalDocumentModalProps) {
  const [docCode] = useState(
    () => `REC-${new Date().getFullYear()}-${appointment.protocol.slice(-5)}`,
  );
  const [verificationHash, setVerificationHash] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  useEscapeKey(true, onClose);

  const pricing = extractServicePricing(appointment, currency);
  const cur = pricing.currency;
  const confirmed = isAppointmentConfirmed(appointment.status);
  const noShow = isAppointmentNoShow(appointment);
  const attendanceOk = isAttendanceConfirmed(appointment);
  const resolvedPix = pixKey || parseRegionalConfig(clinicSettings.zoomMeetingUrl).pixKey;
  const slotRange = formatSlotRangeLabel(appointment.time, pricing.slotsRequired);

  useEffect(() => {
    void sha256Hex(
      `${docCode}|${appointment.protocol}|${appointment.patientName}|${pricing.totalPrice}`,
    )
      .then((hex) => setVerificationHash(formatHashFingerprint(hex)))
      .catch(() => setVerificationHash(''));
  }, [docCode, appointment.protocol, appointment.patientName, pricing.totalPrice]);

  const issuedDateFormatted = new Date().toLocaleDateString(
    lang === 'pt-BR' ? 'pt-BR' : 'es-ES',
    {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    },
  );

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const margin = 16;
      const contentW = pageW - margin * 2;

      // Top Navy Header + Red Barber Accent Strip
      doc.setFillColor(19, 43, 84);
      doc.rect(0, 0, pageW, 34, 'F');
      doc.setFillColor(200, 35, 51);
      doc.rect(0, 34, pageW, 2.5, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text(clinicSettings.clinicName || 'Barbershopstyle', margin, 15);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(219, 234, 254);
      doc.text(
        tr(
          lang,
          'BARBERSHOPSTYLE · COMPROBANTE OFICIAL DE RESERVA (15% / 85%)',
          'BARBERSHOPSTYLE · COMPROVANTE OFICIAL DE RESERVA (15% / 85%)',
        ),
        margin,
        22,
      );
      doc.text(`${clinicSettings.address} · ${clinicSettings.openingHours}`, margin, 28);

      doc.setFont('courier', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(`N. ${docCode}`, pageW - margin, 15, { align: 'right' });
      doc.setFont('courier', 'normal');
      doc.setFontSize(9);
      doc.text(`${tr(lang, 'Código', 'Código')}: ${appointment.protocol}`, pageW - margin, 22, {
        align: 'right',
      });

      let y = 46;

      // Client & Appointment Details Box
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(246, 248, 252);
      doc.roundedRect(margin, y, contentW, 44, 2.5, 2.5, 'FD');

      const col2X = margin + contentW / 2 + 4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(tr(lang, 'CLIENTE', 'CLIENTE'), margin + 5, y + 7);
      doc.text(tr(lang, 'FECHA Y HORARIO', 'DATA E HORÁRIO'), col2X, y + 7);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 29, 58);
      doc.text(appointment.patientName, margin + 5, y + 13);
      doc.text(`${formatDatePtBr(appointment.date)} · ${slotRange}`, col2X, y + 13);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(appointment.patientWhatsapp || '—', margin + 5, y + 19);
      doc.text(
        `${tr(lang, 'Barbero', 'Barbeiro')}: ${appointment.professionalName}`,
        col2X,
        y + 19,
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(tr(lang, 'SERVICIO RESERVADO', 'SERVIÇO AGENDADO'), margin + 5, y + 29);
      doc.text(tr(lang, 'ESTADO DE PAGO', 'STATUS DE PAGAMENTO'), col2X, y + 29);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 29, 58);
      doc.text(pricing.serviceName, margin + 5, y + 35);
      doc.setTextColor(noShow ? 200 : confirmed ? 21 : 200, noShow ? 35 : confirmed ? 128 : 35, noShow ? 51 : confirmed ? 61 : 51);
      doc.text(getStatusLabel(appointment.status, lang, appointment), col2X, y + 35);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `${pricing.durationMin} min${pricing.slotsRequired === 2 ? tr(lang, ' · 2 bloques de 30 min', ' · 2 blocos de 30 min') : ''}`,
        margin + 5,
        y + 40.5,
      );
      if (pricing.paymentReference) {
        doc.text(`Ref.: ${pricing.paymentReference}`, col2X, y + 40.5);
      }

      y += 52;

      // PIX Key bar if available
      if (resolvedPix) {
        doc.setFillColor(238, 243, 250);
        doc.setDrawColor(191, 219, 254);
        doc.roundedRect(margin, y, contentW, 12, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(19, 43, 84);
        doc.text(
          tr(lang, 'Clave PIX (15%):', 'Chave PIX (15%):'),
          margin + 4,
          y + 7.5,
        );
        doc.setFont('courier', 'bold');
        doc.setTextColor(15, 29, 58);
        doc.text(resolvedPix, pageW - margin - 4, y + 7.5, { align: 'right' });
        y += 18;
      }

      // Financial Breakdown Table
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(19, 43, 84);
      doc.text(
        tr(
          lang,
          `Desglose financiero de la reserva (${cur})`,
          `Detalhamento financeiro da reserva (${cur})`,
        ),
        margin,
        y,
      );
      y += 5;

      const rows: { label: string; value: string; highlight?: boolean }[] = [
        {
          label: `${tr(lang, 'Valor total del servicio', 'Valor total do serviço')} (${pricing.serviceName})`,
          value: formatCurrency(pricing.totalPrice, cur),
        },
        {
          label: `${tr(lang, 'Cuota de confirmación (15%)', 'Taxa de confirmação (15%)')}${confirmed ? tr(lang, ' — Validada', ' — Validada') : tr(lang, ' — Por validar', ' — A validar')}`,
          value: formatCurrency(pricing.deposit15, cur),
          highlight: true,
        },
        {
          label: `${tr(lang, 'Saldo restante a pagar en el local (85%)', 'Saldo restante a pagar na barbearia (85%)')}${appointment.status === 'completed' ? tr(lang, ' — Cobrado', ' — Pago') : ''}`,
          value: formatCurrency(pricing.balance85, cur),
        },
      ];

      rows.forEach((row) => {
        doc.setDrawColor(203, 213, 225);
        if (row.highlight) {
          doc.setFillColor(254, 242, 242);
        } else {
          doc.setFillColor(255, 255, 255);
        }
        doc.rect(margin, y, contentW, 11, 'FD');
        doc.setFont('helvetica', row.highlight ? 'bold' : 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(15, 29, 58);
        doc.text(row.label, margin + 4, y + 7);
        doc.setFont('courier', 'bold');
        if (row.highlight) {
          doc.setTextColor(200, 35, 51);
        } else {
          doc.setTextColor(15, 29, 58);
        }
        doc.text(row.value, pageW - margin - 4, y + 7, { align: 'right' });
        y += 11;
      });

      y += 8;

      // Notes if any
      const extraLines: string[] = [];
      if (appointment.triage.additionalNotes) {
        extraLines.push(
          `${tr(lang, 'Preferencia de estilo', 'Preferência de estilo')}: ${appointment.triage.additionalNotes}`,
        );
      }
      if (appointment.diagnosis) {
        extraLines.push(
          `${tr(lang, 'Validación del barbero', 'Validação do barbeiro')}: ${appointment.diagnosis}`,
        );
      }
      if (appointment.clinicalNotes) {
        extraLines.push(
          `${tr(lang, 'Notas de estación', 'Notas da cadeira')}: ${appointment.clinicalNotes}`,
        );
      }
      if (attendanceOk) {
        extraLines.push(
          tr(lang, 'Asistencia confirmada (recordatorio 1h).', 'Presença confirmada (lembrete 1h).'),
        );
      }

      if (extraLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(51, 65, 85);
        for (const line of extraLines) {
          const wrapped = doc.splitTextToSize(line, contentW - 8);
          doc.text(wrapped, margin + 4, y);
          y += wrapped.length * 5 + 2;
        }
        y += 4;
      }

      // Policy Notice
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y, pageW - margin, y);
      y += 6;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      const policyText = tr(
        lang,
        'Política de asistencia: El cliente debe confirmar su asistencia al recibir el recordatorio 1 hora antes. La no comparecencia implica la pérdida del valor del 15% pagado por agendamiento incumplido.',
        'Política de comparecimento: O cliente deve confirmar sua presença ao receber o lembrete 1 hora antes. O não comparecimento implica a perda do valor de 15% pago pelo agendamento abandonado.',
      );
      const policyWrapped = doc.splitTextToSize(policyText, contentW);
      doc.text(policyWrapped, margin, y);
      y += policyWrapped.length * 4.5 + 8;

      // Footer
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(
        tr(lang, `Emitido el ${issuedDateFormatted}.`, `Emitido em ${issuedDateFormatted}.`),
        margin,
        y,
      );
      doc.text(`WhatsApp: ${clinicSettings.receptionWhatsapp}`, margin, y + 5);

      doc.setFont('courier', 'normal');
      doc.setFontSize(8);
      doc.text(clinicSettings.clinicName || 'Barbershopstyle', pageW - margin, y, {
        align: 'right',
      });
      if (verificationHash) {
        doc.text(
          `${tr(lang, 'Sello SHA-256:', 'Selo SHA-256:')} ${verificationHash}`,
          pageW - margin,
          y + 5,
          { align: 'right' },
        );
      }

      const pdfFilename = `comprobante-${appointment.protocol.toLowerCase()}.pdf`;
      const pdfBytes = doc.output('arraybuffer');
      await saveOrShareBinaryFile({
        filename: pdfFilename,
        mimeType: 'application/pdf',
        data: pdfBytes,
        shareTitle: tr(
          lang,
          `Comprobante ${appointment.protocol}`,
          `Comprovante ${appointment.protocol}`,
        ),
        shareText: `${clinicSettings.clinicName || 'Barbershopstyle'} · ${appointment.protocol}`,
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(
        lang,
        'Comprobante de reserva Barbershopstyle',
        'Comprovante de reserva Barbershopstyle',
      )}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[94vh] flex flex-col overflow-hidden">
        <div className="h-[3px] w-full barber-pole-stripe no-print shrink-0" aria-hidden="true" />
        <div className="no-print px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-2 text-sm font-bold text-[#132B54]">
            <Scissors className="w-4 h-4 text-[#C82333]" />
            <span>
              {tr(lang, 'Comprobante de Reserva · 15% / 85%', 'Comprovante de Reserva · 15% / 85%')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingPdf
                ? tr(lang, 'Generando PDF...', 'Gerando PDF...')
                : tr(lang, 'Descargar PDF', 'Baixar PDF')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#132B54] hover:bg-[#1B3B73] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              {tr(lang, 'Imprimir', 'Imprimir')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Cerrar comprobante', 'Fechar comprovante')}
              className="p-2 text-slate-500 hover:text-[#132B54] hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-8 overflow-y-auto bg-[#F6F8FC] flex-1">
          <article
            id="printable-clinical-document"
            className="bg-white border border-slate-300 rounded-lg max-w-2xl mx-auto p-6 sm:p-10 text-[#0F1D3A] shadow-xs space-y-6"
          >
            <div className="h-[4px] w-full barber-pole-stripe rounded-full" aria-hidden="true" />
            <div className="border-b-2 border-[#132B54] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-[#C82333] font-semibold">
                  {tr(
                    lang,
                    'BARBERSHOPSTYLE · COMPROBANTE DE RESERVA',
                    'BARBERSHOPSTYLE · COMPROVANTE DE RESERVA',
                  )}
                </p>
                <h2 className="text-xl font-bold tracking-tight text-[#132B54] mt-1">
                  {clinicSettings.clinicName}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {clinicSettings.address} · {clinicSettings.openingHours}
                </p>
              </div>
              <div className="sm:text-right font-mono text-xs text-slate-600 tabular-nums">
                <p className="font-semibold text-[#0F1D3A]">N.º {docCode}</p>
                <p>
                  {tr(lang, 'Código', 'Código')}: {appointment.protocol}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs border border-slate-300 p-4 rounded-lg">
              <div>
                <span className="text-slate-500 block">{tr(lang, 'Cliente', 'Cliente')}</span>
                <strong className="text-sm text-[#0F1D3A]">{appointment.patientName}</strong>
                <p className="text-slate-600 font-mono mt-0.5">{appointment.patientWhatsapp}</p>
              </div>
              <div>
                <span className="text-slate-500 block">
                  {tr(lang, 'Fecha y horario', 'Data e horário')}
                </span>
                <strong className="text-sm font-mono tabular-nums text-[#0F1D3A]">
                  {formatDatePtBr(appointment.date)} · {slotRange}
                </strong>
                <p className="text-slate-600 mt-0.5">
                  {tr(lang, 'Barbero', 'Barbeiro')}: {appointment.professionalName}
                </p>
              </div>
              <div>
                <span className="text-slate-500 block">
                  {tr(lang, 'Servicio reservado', 'Serviço agendado')}
                </span>
                <strong className="text-sm text-[#0F1D3A]">{pricing.serviceName}</strong>
                <p className="text-slate-600 font-mono mt-0.5">
                  {pricing.durationMin} min
                  {pricing.slotsRequired === 2
                    ? tr(lang, ' · 2 bloques de 30 min', ' · 2 blocos de 30 min')
                    : ''}
                </p>
              </div>
              <div>
                <span className="text-slate-500 block">
                  {tr(lang, 'Estado de pago', 'Status de pagamento')}
                </span>
                <strong
                  className={`text-sm ${
                    noShow
                      ? 'text-[#C82333]'
                      : confirmed
                        ? 'text-emerald-700'
                        : 'text-[#C82333]'
                  }`}
                >
                  {getStatusLabel(appointment.status, lang, appointment)}
                </strong>
                {attendanceOk && (
                  <p className="text-emerald-700 font-semibold mt-0.5">
                    {tr(lang, 'Asistencia confirmada (1h)', 'Presença confirmada (1h)')}
                  </p>
                )}
                {pricing.paymentReference && (
                  <p className="text-slate-600 font-mono mt-0.5">
                    Ref.: {pricing.paymentReference}
                  </p>
                )}
              </div>
            </div>

            {resolvedPix && (
              <div className="px-4 py-3 rounded-lg bg-[#EEF3FA] border border-blue-200 flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-[#132B54]">
                  {tr(lang, 'Clave PIX para pago de reserva (15%):', 'Chave PIX para pagamento da reserva (15%):')}
                </span>
                <strong className="font-mono text-[#0F1D3A]">{resolvedPix}</strong>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-slate-700 mb-2">
                {tr(
                  lang,
                  `Desglose financiero de la reserva (${cur})`,
                  `Detalhamento financeiro da reserva (${cur})`,
                )}
              </h3>
              <table className="w-full text-sm border border-slate-300 border-collapse">
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-2.5 px-4 text-slate-700">
                      {tr(lang, 'Valor total del servicio', 'Valor total do serviço')} (
                      {pricing.serviceName})
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatCurrency(pricing.totalPrice, cur)}
                    </td>
                  </tr>
                  <tr className="bg-red-50/60">
                    <td className="py-2.5 px-4 font-semibold text-[#0F1D3A]">
                      {tr(lang, 'Cuota de confirmación (15%)', 'Taxa de confirmação (15%)')}
                      {confirmed
                        ? tr(lang, ' — Validada', ' — Validada')
                        : tr(lang, ' — Por validar', ' — A validar')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-[#C82333]">
                      {formatCurrency(pricing.deposit15, cur)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-[#0F1D3A]">
                      {tr(
                        lang,
                        'Saldo restante a pagar en el local (85%)',
                        'Saldo restante a pagar na barbearia (85%)',
                      )}
                      {appointment.status === 'completed'
                        ? tr(lang, ' — Cobrado', ' — Pago')
                        : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-[#0F1D3A]">
                      {formatCurrency(pricing.balance85, cur)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {(appointment.triage.additionalNotes ||
              appointment.diagnosis ||
              appointment.clinicalNotes) && (
              <div className="space-y-2 text-xs border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                {appointment.triage.additionalNotes && (
                  <p>
                    <strong className="text-[#0F1D3A]">
                      {tr(lang, 'Preferencia de estilo:', 'Preferência de estilo:')}
                    </strong>{' '}
                    <span className="text-slate-700">{appointment.triage.additionalNotes}</span>
                  </p>
                )}
                {appointment.diagnosis && (
                  <p>
                    <strong className="text-[#0F1D3A]">
                      {tr(lang, 'Validación del barbero:', 'Validação do barbeiro:')}
                    </strong>{' '}
                    <span className="text-emerald-800 font-medium">{appointment.diagnosis}</span>
                  </p>
                )}
                {appointment.clinicalNotes && (
                  <p>
                    <strong className="text-[#0F1D3A]">
                      {tr(lang, 'Notas de estación:', 'Notas da cadeira:')}
                    </strong>{' '}
                    <span className="text-slate-700">{appointment.clinicalNotes}</span>
                  </p>
                )}
              </div>
            )}

            <p className="text-[11px] text-slate-600 border-t border-slate-200 pt-3 leading-relaxed">
              {tr(
                lang,
                'Política de asistencia: El cliente debe confirmar su asistencia al recibir el recordatorio 1 hora antes. La no comparecencia implica la pérdida del valor del 15% pagado por agendamiento incumplido.',
                'Política de comparecimento: O cliente deve confirmar sua presença ao receber o lembrete 1 hora antes. O não comparecimento implica a perda do valor de 15% pago pelo agendamento abandonado.',
              )}
            </p>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs text-slate-600">
              <div>
                <p>
                  {tr(
                    lang,
                    `Emitido el ${issuedDateFormatted}.`,
                    `Emitido em ${issuedDateFormatted}.`,
                  )}
                </p>
                <p className="font-mono mt-0.5">WhatsApp: {clinicSettings.receptionWhatsapp}</p>
              </div>
              <div className="sm:text-right font-mono text-[11px] text-slate-500">
                <p className="font-semibold text-[#0F1D3A]">{clinicSettings.clinicName}</p>
                {verificationHash && (
                  <p>
                    {tr(lang, 'Sello SHA-256:', 'Selo SHA-256:')} {verificationHash}
                  </p>
                )}
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
