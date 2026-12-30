import type ExcelJS from 'exceljs';
import {
  isAppointmentConfirmed,
  isAppointmentNoShow,
  isAppointmentPendingPayment,
  isAttendanceConfirmed,
  type Appointment,
  type AppointmentStatus,
  type CurrencyCode,
} from '../types/clinic';
import {
  extractServicePricing,
  formatDatePtBr,
  formatSlotRangeLabel,
  getTodayIso,
} from './crypto';
import { getStatusLabel, tr, type AppLanguage } from './i18n';
import { saveOrShareBinaryFile } from './platform';

const BRAND = {
  obsidian: 'FF132B54',
  graphite: 'FF1D3E78',
  amber: 'FFC82333',
  gold: 'FFE11D48',
  goldSoftText: 'FFDBEAFE',
  zebra: 'FFF6F8FC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  borderSoft: 'FFE2E8F0',
  inkText: 'FF0F1D3A',
  mutedText: 'FF64748B',
};

const STATUS_STYLE: Record<AppointmentStatus, { bg: string; fg: string }> = {
  scheduled: { bg: 'FFFEF3C7', fg: 'FF92400E' },
  triage_completed: { bg: 'FFFEE2E2', fg: 'FFC82333' },
  in_progress: { bg: 'FFDCFCE7', fg: 'FF166534' },
  completed: { bg: 'FFDBEAFE', fg: 'FF132B54' },
  cancelled: { bg: 'FFF1F5F9', fg: 'FF64748B' },
};

export function sanitizeExcelText(raw: string | undefined): string {
  const clean = (raw || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return '';
  if (/^[=+\-@\t\r]/.test(clean)) {
    return `'${clean}`;
  }
  return clean;
}

function thinBorder(color = BRAND.border): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin', color: { argb: color } },
    left: { style: 'thin', color: { argb: color } },
    bottom: { style: 'thin', color: { argb: color } },
    right: { style: 'thin', color: { argb: color } },
  };
}

function excelMoneyFormat(currency: CurrencyCode): string {
  return currency === 'BRL' ? '"R$ "#,##0.00' : '"$"#,##0.00';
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

export async function exportAppointmentsToExcel(
  appointments: Appointment[],
  shopName = 'Barbershopstyle',
  lang: AppLanguage = 'es-VE',
  currency: CurrencyCode = 'USD',
): Promise<void> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Barbershopstyle';
  workbook.created = new Date();
  workbook.modified = new Date();

  const moneyFmt = excelMoneyFormat(currency);
  const currencyLabel = currency === 'BRL' ? 'BRL (R$)' : 'USD ($)';
  const totalCount = appointments.length;
  const activeAppointments = appointments.filter((a) => a.status !== 'cancelled');
  const noShowAppointments = appointments.filter((a) => isAppointmentNoShow(a));

  let collectedDeposit15 = 0;
  let completedBalance85 = 0;
  let pendingDeposit15 = 0;
  let pendingBalance85 = 0;
  let abandonedDeposit15 = 0;
  let activeGrossTotal = 0;
  let pendingCount = 0;
  let confirmedCount = 0;

  for (const a of noShowAppointments) {
    const p = extractServicePricing(a, currency, shopName);
    abandonedDeposit15 += p.deposit15;
  }

  for (const a of activeAppointments) {
    const p = extractServicePricing(a, currency, shopName);
    activeGrossTotal += p.totalPrice;
    if (isAppointmentConfirmed(a.status)) {
      confirmedCount += 1;
      collectedDeposit15 += p.deposit15;
    } else if (isAppointmentPendingPayment(a.status)) {
      pendingCount += 1;
      pendingDeposit15 += p.deposit15;
    }
    if (a.status === 'completed') {
      completedBalance85 += p.balance85;
    } else {
      pendingBalance85 += p.balance85;
    }
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  collectedDeposit15 = r2(collectedDeposit15);
  completedBalance85 = r2(completedBalance85);
  pendingDeposit15 = r2(pendingDeposit15);
  pendingBalance85 = r2(pendingBalance85);
  abandonedDeposit15 = r2(abandonedDeposit15);
  activeGrossTotal = r2(activeGrossTotal);
  const totalCashCollected = r2(collectedDeposit15 + completedBalance85 + abandonedDeposit15);

  const exportedAt = new Date().toLocaleString(lang === 'pt-BR' ? 'pt-BR' : 'es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // ===========================================================================
  // SHEET 1: AGENDA BARBERSHOPSTYLE (Styled Table + Financial KPI Strip)
  // ===========================================================================
  const sheet = workbook.addWorksheet('Agenda Barbershopstyle', {
    properties: { tabColor: { argb: BRAND.amber } },
    views: [{ state: 'frozen', ySplit: 8, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });

  const columns: { header: string; width: number; align?: ExcelJS.Alignment['horizontal'] }[] = [
    { header: tr(lang, 'Código', 'Código'), width: 17, align: 'center' },
    { header: tr(lang, 'Fecha', 'Data'), width: 13, align: 'center' },
    { header: tr(lang, 'Horario', 'Horário'), width: 16, align: 'center' },
    { header: tr(lang, 'Cliente', 'Cliente'), width: 23, align: 'left' },
    { header: 'WhatsApp', width: 18, align: 'center' },
    { header: tr(lang, 'Correo', 'E-mail'), width: 24, align: 'left' },
    { header: tr(lang, 'Barbero', 'Barbeiro'), width: 20, align: 'left' },
    { header: tr(lang, 'Servicio', 'Serviço'), width: 26, align: 'left' },
    { header: tr(lang, 'Bloques / Dur.', 'Blocos / Dur.'), width: 16, align: 'center' },
    { header: tr(lang, 'Valor Total', 'Valor Total'), width: 14, align: 'right' },
    { header: tr(lang, 'Reserva (15%)', 'Reserva (15%)'), width: 15, align: 'right' },
    { header: tr(lang, 'Saldo Local (85%)', 'Saldo Local (85%)'), width: 17, align: 'right' },
    { header: tr(lang, 'Estado de Pago', 'Status de Pagamento'), width: 26, align: 'center' },
    { header: tr(lang, 'Confirm. 1h', 'Confirm. 1h'), width: 15, align: 'center' },
    { header: tr(lang, 'Método / Ref. 15%', 'Método / Ref. 15%'), width: 22, align: 'left' },
    { header: tr(lang, 'Validación / Notas', 'Validação / Notas'), width: 30, align: 'left' },
  ];

  sheet.columns = columns.map((c) => ({ width: c.width }));

  // Row 1: Brand Title Banner
  sheet.mergeCells('A1:P1');
  sheet.getRow(1).height = 34;
  const titleCell = sheet.getCell('A1');
  titleCell.value = tr(
    lang,
    'BARBERSHOPSTYLE  |  AGENDA CORPORATIVA Y CONTROL DE RESERVAS (15% / 85%)',
    'BARBERSHOPSTYLE  |  AGENDA CORPORATIVA E CONTROLE DE RESERVAS (15% / 85%)',
  );
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: BRAND.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.obsidian } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Row 2: Subtitle Metadata Bar
  sheet.mergeCells('A2:P2');
  sheet.getRow(2).height = 22;
  const subCell = sheet.getCell('A2');
  subCell.value = tr(
    lang,
    `${sanitizeExcelText(shopName)}   •   Moneda: ${currencyLabel}   •   Exportado el ${exportedAt}   •   Total de citas: ${totalCount}`,
    `${sanitizeExcelText(shopName)}   •   Moeda: ${currencyLabel}   •   Exportado em ${exportedAt}   •   Total de agendamentos: ${totalCount}`,
  );
  subCell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.goldSoftText } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.graphite } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Row 3: Red Accent Bar
  sheet.mergeCells('A3:P3');
  sheet.getRow(3).height = 4;
  sheet.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amber } };

  // Row 4: Spacer
  sheet.getRow(4).height = 10;

  // Rows 5–6: 4 Financial & Operational KPI Cards
  sheet.getRow(5).height = 18;
  sheet.getRow(6).height = 26;

  const kpiCards: {
    rangeLabel: string;
    rangeVal: string;
    label: string;
    value: number;
    numFmt?: string;
    bg: string;
    accent: string;
    borderColor: string;
  }[] = [
    {
      rangeLabel: 'A5:D5',
      rangeVal: 'A6:D6',
      label: tr(lang, 'TOTAL EN CAJA (15% + 85% + RETENIDO)', 'TOTAL EM CAIXA (15% + 85% + RETIDO)'),
      value: totalCashCollected,
      numFmt: moneyFmt,
      bg: 'FFECFDF5',
      accent: 'FF15803D',
      borderColor: 'FFA7F3D0',
    },
    {
      rangeLabel: 'E5:H5',
      rangeVal: 'E6:H6',
      label: tr(lang, 'SALDO POR COBRAR EN LOCAL (85%)', 'SALDO A RECEBER NO LOCAL (85%)'),
      value: pendingBalance85,
      numFmt: moneyFmt,
      bg: 'FFF1F5F9',
      accent: BRAND.obsidian,
      borderColor: 'FFCBD5E1',
    },
    {
      rangeLabel: 'I5:L5',
      rangeVal: 'I6:L6',
      label: tr(
        lang,
        'VALOR PAGO AGEND. ABANDONADO (15%)',
        'VALOR PAGO AGEND. ABANDONADO (15%)',
      ),
      value: abandonedDeposit15,
      numFmt: moneyFmt,
      bg: 'FFFEF2F2',
      accent: BRAND.amber,
      borderColor: 'FFFECACA',
    },
    {
      rangeLabel: 'M5:P5',
      rangeVal: 'M6:P6',
      label: tr(lang, 'CITAS CONFIRMADAS', 'AGENDAMENTOS CONFIRMADOS'),
      value: confirmedCount,
      bg: 'FFEFF6FF',
      accent: BRAND.obsidian,
      borderColor: 'FFBFDBFE',
    },
  ];

  for (const card of kpiCards) {
    sheet.mergeCells(card.rangeLabel);
    sheet.mergeCells(card.rangeVal);

    const lblCell = sheet.getCell(card.rangeLabel.split(':')[0]);
    lblCell.value = card.label;
    lblCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: card.accent } };
    lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: card.bg } };
    lblCell.alignment = { vertical: 'bottom', horizontal: 'center' };
    lblCell.border = {
      top: { style: 'thin', color: { argb: card.borderColor } },
      left: { style: 'thin', color: { argb: card.borderColor } },
      right: { style: 'thin', color: { argb: card.borderColor } },
    };

    const valCell = sheet.getCell(card.rangeVal.split(':')[0]);
    valCell.value = card.value;
    if (card.numFmt) {
      valCell.numFmt = card.numFmt;
    }
    valCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: card.accent } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: card.bg } };
    valCell.alignment = { vertical: 'middle', horizontal: 'center' };
    valCell.border = {
      bottom: { style: 'medium', color: { argb: card.accent } },
      left: { style: 'thin', color: { argb: card.borderColor } },
      right: { style: 'thin', color: { argb: card.borderColor } },
    };
  }

  sheet.getRow(7).height = 10;

  // Row 8: Table Headers
  const headerRow = sheet.getRow(8);
  headerRow.height = 28;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: BRAND.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.obsidian } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col.align || 'left',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: BRAND.obsidian } },
      bottom: { style: 'medium', color: { argb: BRAND.amber } },
      left: { style: 'thin', color: { argb: BRAND.graphite } },
      right: { style: 'thin', color: { argb: BRAND.graphite } },
    };
  });

  sheet.autoFilter = {
    from: { row: 8, column: 1 },
    to: { row: Math.max(8, 8 + appointments.length), column: columns.length },
  };

  const sorted = [...appointments].sort((a, b) =>
    `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`),
  );

  // Data Rows
  sorted.forEach((appt, idx) => {
    const rowIndex = 9 + idx;
    const row = sheet.getRow(rowIndex);
    const isEven = idx % 2 === 1;
    const rowBg = isEven ? BRAND.zebra : BRAND.white;

    const pricing = extractServicePricing(appt, currency, shopName);
    const rowMoneyFmt = excelMoneyFormat(pricing.currency);
    const isNoShow = isAppointmentNoShow(appt);
    const attendanceOk = isAttendanceConfirmed(appt);
    const statusLabel = getStatusLabel(appt.status, lang, appt);
    const slotRange = formatSlotRangeLabel(appt.time, pricing.slotsRequired);
    const blocksLabel =
      pricing.slotsRequired === 2
        ? tr(lang, `2 bloques (${pricing.durationMin}m)`, `2 blocos (${pricing.durationMin}m)`)
        : `1 bloque (${pricing.durationMin}m)`;
    const confirm1hLabel = attendanceOk
      ? tr(lang, 'Confirmado ✓', 'Confirmado ✓')
      : appt.reminderSentAt
        ? tr(lang, 'Recordado 1h', 'Lembrado 1h')
        : tr(lang, 'Pendiente', 'Pendente');
    const paymentInfo = [pricing.paymentMethod, pricing.paymentReference]
      .filter(Boolean)
      .join(' · ');
    const notesText = [appt.diagnosis, appt.clinicalNotes, appt.triage?.additionalNotes]
      .filter(Boolean)
      .join(' | ');

    const rowValues: (string | number)[] = [
      sanitizeExcelText(appt.protocol),
      formatDatePtBr(appt.date),
      sanitizeExcelText(slotRange),
      sanitizeExcelText(appt.patientName),
      sanitizeExcelText(appt.patientWhatsapp),
      sanitizeExcelText(appt.patientEmail),
      sanitizeExcelText(appt.professionalName),
      sanitizeExcelText(pricing.serviceName),
      blocksLabel,
      pricing.totalPrice,
      pricing.deposit15,
      isNoShow ? 0 : pricing.balance85,
      statusLabel,
      confirm1hLabel,
      sanitizeExcelText(paymentInfo) || '—',
      sanitizeExcelText(notesText) || '—',
    ];

    row.height = notesText.length > 65 ? 38 : notesText.length > 35 ? 30 : 24;

    rowValues.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.font = {
        name: colIdx === 0 || (colIdx >= 9 && colIdx <= 11) ? 'Consolas' : 'Calibri',
        size: colIdx === 0 ? 9.5 : 10,
        bold: colIdx === 0 || colIdx === 3 || colIdx === 10,
        color: {
          argb:
            colIdx === 10
              ? BRAND.amber
              : colIdx === 0 || colIdx === 3
                ? BRAND.obsidian
                : BRAND.inkText,
        },
      };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: columns[colIdx].align || 'left',
        wrapText: true,
      };
      cell.border = thinBorder(BRAND.borderSoft);

      if (colIdx === 1 || colIdx === 2 || colIdx === 4) {
        cell.numFmt = '@';
      }
      if (colIdx >= 9 && colIdx <= 11) {
        cell.numFmt = rowMoneyFmt;
      }
    });

    // Status semantic badge (col 13)
    const stStyle = isNoShow
      ? { bg: 'FFFEE2E2', fg: 'FF991B1B' }
      : STATUS_STYLE[appt.status] || STATUS_STYLE.scheduled;
    const statusCell = row.getCell(13);
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: stStyle.bg } };
    statusCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: stStyle.fg } };

    // 1h Confirmation badge (col 14)
    const confCell = row.getCell(14);
    if (attendanceOk) {
      confCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      confCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF166534' } };
    } else if (appt.reminderSentAt) {
      confCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
      confCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.obsidian } };
    } else {
      confCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      confCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF92400E' } };
    }
  });

  // Footer Row
  const footerRowIdx = 10 + sorted.length;
  sheet.mergeCells(`A${footerRowIdx}:P${footerRowIdx}`);
  const footerCell = sheet.getCell(`A${footerRowIdx}`);
  sheet.getRow(footerRowIdx).height = 22;
  footerCell.value = tr(
    lang,
    `Reporte generado automáticamente por Barbershopstyle (${sanitizeExcelText(shopName)}) · Moneda: ${currencyLabel} · Combos bloquean 2 intervalos de 30 min.`,
    `Relatório gerado automaticamente por Barbershopstyle (${sanitizeExcelText(shopName)}) · Moeda: ${currencyLabel} · Combos bloqueiam 2 intervalos de 30 min.`,
  );
  footerCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: BRAND.mutedText } };
  footerCell.alignment = { vertical: 'middle', horizontal: 'left' };

  // ===========================================================================
  // SHEET 2: CONTROL DE INGRESOS (DIARIO / SEMANAL / MENSUAL + ABANDONADOS)
  // ===========================================================================
  const revSheet = workbook.addWorksheet(
    tr(lang, 'Control de Ingresos', 'Controle de Receitas'),
    {
      properties: { tabColor: { argb: 'FF15803D' } },
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    },
  );

  revSheet.columns = [
    { width: 26 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 24 },
    { width: 20 },
  ];

  revSheet.mergeCells('A1:F1');
  revSheet.getRow(1).height = 32;
  const rTitle = revSheet.getCell('A1');
  rTitle.value = tr(
    lang,
    'BARBERSHOPSTYLE  |  CONTROL ADMINISTRATIVO DE INGRESOS (DIARIO · SEMANAL · MENSUAL)',
    'BARBERSHOPSTYLE  |  CONTROLE ADMINISTRATIVO DE RECEITAS (DIÁRIO · SEMANAL · MENSAL)',
  );
  rTitle.font = { name: 'Calibri', size: 13.5, bold: true, color: { argb: BRAND.white } };
  rTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.obsidian } };
  rTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  revSheet.mergeCells('A2:F2');
  revSheet.getRow(2).height = 20;
  const rSub = revSheet.getCell('A2');
  rSub.value = tr(
    lang,
    `${sanitizeExcelText(shopName)}   •   Moneda: ${currencyLabel}   •   Incluye Valor pago de agendamiento abandonado (15% retenido)`,
    `${sanitizeExcelText(shopName)}   •   Moeda: ${currencyLabel}   •   Inclui Valor pago de agendamento abandonado (15% retido)`,
  );
  rSub.font = { name: 'Calibri', size: 10, color: { argb: BRAND.goldSoftText } };
  rSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.graphite } };
  rSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  revSheet.mergeCells('A3:F3');
  revSheet.getRow(3).height = 4;
  revSheet.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amber } };

  type RevAgg = {
    key: string;
    label: string;
    count: number;
    dep15: number;
    bal85: number;
    abandoned15: number;
    total: number;
  };

  const buildAgg = (getKey: (d: string) => string, getLabel: (k: string) => string): RevAgg[] => {
    const map = new Map<string, RevAgg>();
    for (const a of appointments) {
      const noShow = isAppointmentNoShow(a);
      if (a.status === 'cancelled' && !noShow) continue;
      const p = extractServicePricing(a, currency, shopName);
      const k = getKey(a.date);
      const row = map.get(k) || {
        key: k,
        label: getLabel(k),
        count: 0,
        dep15: 0,
        bal85: 0,
        abandoned15: 0,
        total: 0,
      };
      row.count += 1;
      if (noShow) {
        row.abandoned15 += p.deposit15;
      } else {
        if (isAppointmentConfirmed(a.status)) row.dep15 += p.deposit15;
        if (a.status === 'completed') row.bal85 += p.balance85;
      }
      row.total = r2(row.dep15 + row.bal85 + row.abandoned15);
      map.set(k, row);
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  };

  const writeRevTable = (startRow: number, sectionTitle: string, rows: RevAgg[]): number => {
    revSheet.mergeCells(`A${startRow}:F${startRow}`);
    revSheet.getRow(startRow).height = 24;
    const tCell = revSheet.getCell(`A${startRow}`);
    tCell.value = sectionTitle;
    tCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.obsidian } };
    tCell.alignment = { vertical: 'bottom', horizontal: 'left' };

    const hdrs = [
      tr(lang, 'Período', 'Período'),
      tr(lang, 'Citas', 'Agend.'),
      tr(lang, 'Reservas 15%', 'Reservas 15%'),
      tr(lang, 'Local 85% Cobrado', 'Local 85% Pago'),
      tr(lang, 'Agend. Abandonado (15%)', 'Agend. Abandonado (15%)'),
      tr(lang, 'Total en Caja', 'Total em Caixa'),
    ];
    const hdrRow = revSheet.getRow(startRow + 1);
    hdrRow.height = 24;
    hdrs.forEach((h, i) => {
      const c = hdrRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.white } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: i === 4 ? BRAND.amber : BRAND.obsidian },
      };
      c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : i === 1 ? 'center' : 'right' };
      c.border = thinBorder(BRAND.obsidian);
    });

    if (rows.length === 0) {
      const emptyR = revSheet.getRow(startRow + 2);
      emptyR.height = 22;
      revSheet.mergeCells(`A${startRow + 2}:F${startRow + 2}`);
      const ec = emptyR.getCell(1);
      ec.value = tr(lang, 'Sin registros en este período.', 'Sem registros neste período.');
      ec.font = { name: 'Calibri', size: 10, italic: true, color: { argb: BRAND.mutedText } };
      ec.alignment = { vertical: 'middle', horizontal: 'center' };
      return startRow + 4;
    }

    rows.forEach((item, idx) => {
      const r = revSheet.getRow(startRow + 2 + idx);
      r.height = 22;
      const bg = idx % 2 === 1 ? BRAND.zebra : BRAND.white;
      const vals: (string | number)[] = [
        item.label,
        item.count,
        r2(item.dep15),
        r2(item.bal85),
        r2(item.abandoned15),
        r2(item.total),
      ];
      vals.forEach((v, ci) => {
        const c = r.getCell(ci + 1);
        c.value = v;
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        c.font = {
          name: ci >= 2 ? 'Consolas' : 'Calibri',
          size: 10,
          bold: ci === 0 || ci === 5 || (ci === 4 && Number(v) > 0),
          color: {
            argb:
              ci === 4 && Number(v) > 0
                ? BRAND.amber
                : ci === 2
                  ? 'FF15803D'
                  : BRAND.obsidian,
          },
        };
        c.alignment = {
          vertical: 'middle',
          horizontal: ci === 0 ? 'left' : ci === 1 ? 'center' : 'right',
        };
        if (ci >= 2) c.numFmt = moneyFmt;
        c.border = thinBorder(BRAND.borderSoft);
      });
    });

    return startRow + 3 + rows.length;
  };

  const dailyRows = buildAgg((d) => d, (k) => formatDatePtBr(k)).slice(0, 15);
  const weeklyRows = buildAgg(
    (d) => getIsoWeekKey(d),
    (k) => `Semana ${k.split('-W')[1]} (${k.split('-W')[0]})`,
  );
  const monthlyRows = buildAgg((d) => d.slice(0, 7), (k) => k);

  let nextRevRow = writeRevTable(
    5,
    tr(lang, '1. Ingresos Diarios (Últimos 15 días con actividad)', '1. Receitas Diárias (Últimos 15 dias com atividade)'),
    dailyRows,
  );
  nextRevRow = writeRevTable(
    nextRevRow + 1,
    tr(lang, '2. Ingresos Semanales', '2. Receitas Semanais'),
    weeklyRows,
  );
  writeRevTable(
    nextRevRow + 1,
    tr(lang, '3. Ingresos Mensuales', '3. Receitas Mensais'),
    monthlyRows,
  );

  // ===========================================================================
  // SHEET 3: RESUMEN EJECUTIVO / RESUMO EXECUTIVO
  // ===========================================================================
  const summarySheet = workbook.addWorksheet(
    tr(lang, 'Resumen Ejecutivo', 'Resumo Executivo'),
    {
      properties: { tabColor: { argb: BRAND.obsidian } },
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    },
  );

  summarySheet.columns = [
    { width: 38 },
    { width: 30 },
    { width: 14 },
    { width: 18 },
    { width: 16 },
  ];

  summarySheet.mergeCells('A1:E1');
  summarySheet.getRow(1).height = 32;
  const sTitle = summarySheet.getCell('A1');
  sTitle.value = tr(
    lang,
    'BARBERSHOPSTYLE  |  RESUMEN EJECUTIVO Y FINANCIERO',
    'BARBERSHOPSTYLE  |  RESUMO EXECUTIVO E FINANCEIRO',
  );
  sTitle.font = { name: 'Calibri', size: 14, bold: true, color: { argb: BRAND.white } };
  sTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.obsidian } };
  sTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  summarySheet.mergeCells('A2:E2');
  summarySheet.getRow(2).height = 20;
  const sSub = summarySheet.getCell('A2');
  sSub.value = tr(
    lang,
    `${sanitizeExcelText(shopName)}   •   Moneda: ${currencyLabel}   •   Corte al ${exportedAt}`,
    `${sanitizeExcelText(shopName)}   •   Moeda: ${currencyLabel}   •   Atualizado em ${exportedAt}`,
  );
  sSub.font = { name: 'Calibri', size: 10, color: { argb: BRAND.goldSoftText } };
  sSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.graphite } };
  sSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  summarySheet.mergeCells('A3:E3');
  summarySheet.getRow(3).height = 4;
  summarySheet.getCell('A3').fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: BRAND.amber },
  };

  const addSectionHeader = (rowNum: number, title: string, headers: string[]) => {
    summarySheet.mergeCells(`A${rowNum}:E${rowNum}`);
    summarySheet.getRow(rowNum).height = 24;
    const secCell = summarySheet.getCell(`A${rowNum}`);
    secCell.value = title;
    secCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.obsidian } };
    secCell.alignment = { vertical: 'bottom', horizontal: 'left' };

    const hdrRow = summarySheet.getRow(rowNum + 1);
    hdrRow.height = 24;
    headers.forEach((h, i) => {
      const c = hdrRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.white } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amber } };
      c.alignment = {
        vertical: 'middle',
        horizontal: i <= 1 ? 'left' : 'center',
      };
      c.border = thinBorder(BRAND.obsidian);
    });
  };

  addSectionHeader(
    5,
    tr(
      lang,
      'Resumen Financiero de Reservas (15% / 85% / Abandonados)',
      'Resumo Financeiro de Reservas (15% / 85% / Abandonados)',
    ),
    [
      tr(lang, 'Concepto', 'Conceito'),
      tr(lang, 'Detalle', 'Detalhe'),
      tr(lang, 'Citas', 'Agend.'),
      tr(lang, `Monto (${currency})`, `Valor (${currency})`),
      tr(lang, 'Participación', 'Participação'),
    ],
  );

  const denominator = activeGrossTotal + abandonedDeposit15;
  const financeRows = [
    {
      label: tr(lang, 'Total recaudado (15% validado)', 'Total arrecadado (15% validado)'),
      desc: tr(lang, 'Reservas confirmadas y completadas', 'Reservas confirmadas e concluídas'),
      count: confirmedCount,
      amount: collectedDeposit15,
      pct: denominator > 0 ? collectedDeposit15 / denominator : 0,
      bg: 'FFECFDF5',
      fg: 'FF15803D',
    },
    {
      label: tr(lang, 'Saldo 85% cobrado en local', 'Saldo 85% pago na barbearia'),
      desc: tr(lang, 'Citas completadas y liquidadas', 'Agendamentos concluídos e quitados'),
      count: activeAppointments.filter((a) => a.status === 'completed').length,
      amount: completedBalance85,
      pct: denominator > 0 ? completedBalance85 / denominator : 0,
      bg: 'FFEFF6FF',
      fg: BRAND.obsidian,
    },
    {
      label: tr(
        lang,
        'Valor pago de agendamiento abandonado',
        'Valor pago de agendamento abandonado',
      ),
      desc: tr(
        lang,
        '15% retenido por no comparecencia (No-Show)',
        '15% retido por não comparecimento (Falta)',
      ),
      count: noShowAppointments.length,
      amount: abandonedDeposit15,
      pct: denominator > 0 ? abandonedDeposit15 / denominator : 0,
      bg: 'FFFEF2F2',
      fg: BRAND.amber,
    },
    {
      label: tr(lang, 'Pendiente por validar (15%)', 'Pendente de validação (15%)'),
      desc: tr(lang, 'Reservas en espera de comprobante', 'Reservas aguardando comprovante'),
      count: pendingCount,
      amount: pendingDeposit15,
      pct: denominator > 0 ? pendingDeposit15 / denominator : 0,
      bg: 'FFFFFBEB',
      fg: 'FF92400E',
    },
    {
      label: tr(lang, 'Saldo por cobrar en local (85%)', 'Saldo a receber no local (85%)'),
      desc: tr(
        lang,
        'Citas activas por liquidar en barbería',
        'Agendamentos ativos a receber na barbearia',
      ),
      count: activeAppointments.filter((a) => a.status !== 'completed').length,
      amount: pendingBalance85,
      pct: denominator > 0 ? pendingBalance85 / denominator : 0,
      bg: 'FFF1F5F9',
      fg: BRAND.obsidian,
    },
    {
      label: tr(lang, 'Total ingresado en caja (Neto)', 'Total recebido em caixa (Líquido)'),
      desc: tr(
        lang,
        '15% validado + 85% cobrado + 15% abandonado retenido',
        '15% validado + 85% recebido + 15% abandonado retido',
      ),
      count: confirmedCount + noShowAppointments.length,
      amount: totalCashCollected,
      pct: 1,
      bg: 'FFDBEAFE',
      fg: BRAND.obsidian,
    },
  ];

  financeRows.forEach((item, idx) => {
    const r = summarySheet.getRow(7 + idx);
    r.height = 23;

    const c1 = r.getCell(1);
    c1.value = item.label;
    c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: item.bg } };
    c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: item.fg } };
    c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c1.border = thinBorder(BRAND.borderSoft);

    const c2 = r.getCell(2);
    c2.value = item.desc;
    c2.font = { name: 'Calibri', size: 10, color: { argb: BRAND.inkText } };
    c2.alignment = { vertical: 'middle', horizontal: 'left' };
    c2.border = thinBorder(BRAND.borderSoft);

    const c3 = r.getCell(3);
    c3.value = item.count;
    c3.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.obsidian } };
    c3.alignment = { vertical: 'middle', horizontal: 'center' };
    c3.border = thinBorder(BRAND.borderSoft);

    const c4 = r.getCell(4);
    c4.value = item.amount;
    c4.numFmt = moneyFmt;
    c4.font = { name: 'Consolas', size: 10, bold: true, color: { argb: item.fg } };
    c4.alignment = { vertical: 'middle', horizontal: 'right' };
    c4.border = thinBorder(BRAND.borderSoft);

    const c5 = r.getCell(5);
    c5.value = item.pct;
    c5.numFmt = '0.0%';
    c5.font = { name: 'Calibri', size: 10, color: { argb: BRAND.inkText } };
    c5.alignment = { vertical: 'middle', horizontal: 'center' };
    c5.border = thinBorder(BRAND.borderSoft);
  });

  // Section 2: By Barber
  const barberStart = 15;
  addSectionHeader(
    barberStart,
    tr(lang, 'Resumen por Barbero', 'Resumo por Barbeiro'),
    [
      tr(lang, 'Barbero', 'Barbeiro'),
      tr(lang, 'Confirmadas / Completadas', 'Confirmadas / Concluídas'),
      tr(lang, 'Total Citas', 'Total Agend.'),
      tr(lang, 'Recaudado 15%', 'Arrecadado 15%'),
      tr(lang, 'Total Activo', 'Total Ativo'),
    ],
  );

  const barberMap = new Map<
    string,
    { name: string; confirmed: number; total: number; dep15: number; gross: number }
  >();
  for (const a of activeAppointments) {
    const p = extractServicePricing(a, currency, shopName);
    const key = a.professionalId || a.professionalName;
    const entry = barberMap.get(key) || {
      name: sanitizeExcelText(a.professionalName),
      confirmed: 0,
      total: 0,
      dep15: 0,
      gross: 0,
    };
    entry.total += 1;
    entry.gross += p.totalPrice;
    if (isAppointmentConfirmed(a.status)) {
      entry.confirmed += 1;
      entry.dep15 += p.deposit15;
    }
    barberMap.set(key, entry);
  }

  Array.from(barberMap.values())
    .sort((a, b) => b.gross - a.gross)
    .forEach((b, idx) => {
      const r = summarySheet.getRow(barberStart + 2 + idx);
      r.height = 22;
      const bg = idx % 2 === 1 ? BRAND.zebra : BRAND.white;

      const vals: (string | number)[] = [
        b.name,
        `${b.confirmed} confirmada(s)`,
        b.total,
        r2(b.dep15),
        r2(b.gross),
      ];
      vals.forEach((val, colIdx) => {
        const c = r.getCell(colIdx + 1);
        c.value = val;
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        c.font = {
          name: colIdx >= 3 ? 'Consolas' : 'Calibri',
          size: 10,
          bold: colIdx === 0 || colIdx === 2,
          color: { argb: colIdx === 3 ? 'FF15803D' : BRAND.obsidian },
        };
        c.alignment = {
          vertical: 'middle',
          horizontal: colIdx <= 1 ? 'left' : colIdx >= 3 ? 'right' : 'center',
        };
        if (colIdx >= 3) {
          c.numFmt = moneyFmt;
        }
        c.border = thinBorder(BRAND.borderSoft);
      });
    });

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `barbershopstyle-control-${currency.toLowerCase()}-${getTodayIso()}.xlsx`;
  await saveOrShareBinaryFile({
    filename,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    data: buffer as ArrayBuffer,
    shareTitle: tr(
      lang,
      'Reporte financiero Barbershopstyle (.xlsx)',
      'Relatório financeiro Barbershopstyle (.xlsx)',
    ),
    shareText: filename,
  });
}
