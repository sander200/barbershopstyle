import { describe, expect, it } from 'vitest';
import {
  buildHalfHourSlots,
  buildServiceTriagePayload,
  buildWhatsAppUrl,
  calculateDepositBreakdown,
  extractServicePricing,
  formatCurrency,
  formatSlotRangeLabel,
  getOccupiedSlotsForTime,
  getRegisteredBarbershops,
  getRequiredSlotsCount,
  isStartSlotAvailable,
  makeSlotDocId,
  toWhatsappDigits,
} from '../utils/crypto';
import { sanitizeExcelText } from '../utils/excelExport';
import {
  createDefaultRegionalConfig,
  encodeRegionalConfig,
  parseRegionalConfig,
  resolveEffectiveRegion,
} from '../utils/i18n';
import {
  isEligibleForAutomated1hReminder,
  isEligibleForAutomaticEmailDispatch,
} from '../utils/reminders';
import {
  BARBER_SERVICES,
  DEFAULT_BARBERSHOP,
  DEFAULT_CLINIC_SETTINGS,
  DEFAULT_PROFESSIONALS,
} from '../data/defaults';
import {
  EMPTY_TRIAGE,
  getAttendanceConfirmedAt,
  isAppointmentNoShow,
  isAttendanceConfirmed,
  type Appointment,
  type Barbershop,
} from '../types/clinic';

function makeSampleAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'appt_test_1',
    shopId: 'default',
    protocol: 'BRB-2026-ABCDE',
    patientUid: 'user_1',
    patientName: 'Carlos Silva',
    patientEmail: 'carlos@example.com',
    patientWhatsapp: '+55 11 98765-4321',
    patientBirthDate: '',
    professionalId: 'prof_mateo_vargas',
    professionalName: 'Mateo Vargas',
    specialty: 'Combo Corte + Barba',
    date: '2026-12-30',
    time: '10:00',
    modality: 'presencial',
    status: 'in_progress',
    triageCompleted: true,
    triage: EMPTY_TRIAGE,
    clinicalNotes: '',
    prescriptionSummary: '',
    whatsappSessionStartedAt: '',
    ...overrides,
  };
}

describe('Barbershopstyle — Cálculo 15% / 85% (BRL y USD)', () => {
  it('calcula exactamente 15% de reserva y 85% restante en local', () => {
    const res = calculateDepositBreakdown(100);
    expect(res.totalPrice).toBe(100);
    expect(res.deposit15).toBe(15);
    expect(res.balance85).toBe(85);
    expect(res.deposit15 + res.balance85).toBe(res.totalPrice);
  });

  it('mantiene suma exacta sin pérdida por redondeo en valores reales BR (R$) y VE ($)', () => {
    const samplePrices = [10, 14, 15, 20, 25, 32, 40, 45, 55, 85, 120, 33.33, 79.9];
    for (const price of samplePrices) {
      const { totalPrice, deposit15, balance85 } = calculateDepositBreakdown(price);
      expect(Math.round((deposit15 + balance85) * 100) / 100).toBe(totalPrice);
      expect(deposit15).toBe(Math.round(totalPrice * 0.15 * 100) / 100);
    }
  });

  it('maneja valores negativos o inválidos sin producir NaN', () => {
    const neg = calculateDepositBreakdown(-50);
    expect(neg).toEqual({ totalPrice: 0, deposit15: 0, balance85: 0 });
    const nan = calculateDepositBreakdown(Number.NaN);
    expect(nan).toEqual({ totalPrice: 0, deposit15: 0, balance85: 0 });
  });

  it('formatea monedas BRL (R$) y USD ($) correctamente', () => {
    expect(formatCurrency(85, 'BRL')).toMatch(/^R\$\s?85,00$/);
    expect(formatCurrency(32, 'USD')).toBe('$32.00');
  });

  it('codifica y extrae metadatos 15%/85%, moneda, bloques y referencia sin pérdida', () => {
    const combo = BARBER_SERVICES.find((s) => s.id === 'svc_combo_vip')!;
    const triage = buildServiceTriagePayload({
      service: { ...combo, price: 120 },
      currency: 'BRL',
      shopName: 'Barbería Norte',
      paymentMethod: 'PIX',
      paymentReference: 'PIX-998877',
      clientNotes: 'Toalla caliente',
    });
    const appt = makeSampleAppointment({
      shopId: 'shop_norte',
      triage,
    });
    const extracted = extractServicePricing(appt, 'USD');
    expect(extracted.serviceId).toBe('svc_combo_vip');
    expect(extracted.currency).toBe('BRL');
    expect(extracted.slotsRequired).toBe(2);
    expect(extracted.totalPrice).toBe(120);
    expect(extracted.deposit15).toBe(18);
    expect(extracted.balance85).toBe(102);
    expect(extracted.paymentMethod).toBe('PIX');
    expect(extracted.paymentReference).toBe('PIX-998877');
    expect(extracted.shopName).toBe('Barbería Norte');
    expect(extracted.shopId).toBe('shop_norte');
  });
});

describe('Barbershopstyle — Horarios de 30 min y bloqueo de 2 bloques en Combos', () => {
  const fullDaySlots = buildHalfHourSlots('Lun a Sáb, 09:00 a 20:00');

  it('genera bloques exactos cada 30 min desde 09:00 hasta 20:00', () => {
    expect(fullDaySlots[0]).toBe('09:00');
    expect(fullDaySlots[1]).toBe('09:30');
    expect(fullDaySlots[fullDaySlots.length - 1]).toBe('20:00');
    expect(fullDaySlots.length).toBe(23);
  });

  it('asigna 2 bloques consecutivos de 30 min a combos y 1 bloque a servicios simples', () => {
    const corte = BARBER_SERVICES.find((s) => s.id === 'svc_corte_clasico')!;
    const barba = BARBER_SERVICES.find((s) => s.id === 'svc_barba_ritual')!;
    const combo = BARBER_SERVICES.find((s) => s.id === 'svc_combo_corte_barba')!;
    const vip = BARBER_SERVICES.find((s) => s.id === 'svc_combo_vip')!;

    expect(getRequiredSlotsCount(corte)).toBe(1);
    expect(getRequiredSlotsCount(barba)).toBe(1);
    expect(getRequiredSlotsCount(combo)).toBe(2);
    expect(getRequiredSlotsCount(vip)).toBe(2);
  });

  it('ocupa 2 horarios consecutivos, formatea rango y genera slotId compatible con firestore.rules', () => {
    expect(getOccupiedSlotsForTime('10:00', 1)).toEqual(['10:00']);
    expect(getOccupiedSlotsForTime('10:00', 2)).toEqual(['10:00', '10:30']);
    expect(getOccupiedSlotsForTime('14:30', 2)).toEqual(['14:30', '15:00']);
    expect(formatSlotRangeLabel('10:00', 2)).toBe('10:00 – 11:00');
    expect(makeSlotDocId('prof_1', '2026-12-30', '09:30')).toBe('prof_1_2026-12-30_09-30');
  });

  it('impide reservar un combo si el primer o el segundo bloque está ocupado o si no existe bloque siguiente', () => {
    const reserved = ['10:30', '15:00'];
    expect(isStartSlotAvailable('10:00', 2, fullDaySlots, reserved)).toBe(false);
    expect(isStartSlotAvailable('10:00', 1, fullDaySlots, reserved)).toBe(true);
    expect(isStartSlotAvailable('11:00', 2, fullDaySlots, reserved)).toBe(true);
    expect(isStartSlotAvailable('20:00', 2, fullDaySlots, reserved)).toBe(false);
  });
});

describe('Barbershopstyle — Normalización WhatsApp E.164 (BR +55 y VE +58)', () => {
  it('conserva números con prefijo internacional +55 y +58', () => {
    expect(toWhatsappDigits('+55 11 98450-2210', '55')).toBe('5511984502210');
    expect(toWhatsappDigits('+58 (412) 345-6789', '58')).toBe('584123456789');
  });

  it('normaliza números locales con cero inicial y agrega código de país por defecto', () => {
    expect(toWhatsappDigits('0414-890-1450', '58')).toBe('584148901450');
    expect(toWhatsappDigits('(11) 98765-4321', '55')).toBe('5511987654321');
    expect(toWhatsappDigits('0058 424 415 8020', '58')).toBe('584244158020');
  });

  it('construye enlaces wa.me válidos con mensaje codificado', () => {
    const url = buildWhatsAppUrl('0412 345-6789', 'Hola Barbershopstyle!', '58');
    expect(url).toBe('https://wa.me/584123456789?text=Hola%20Barbershopstyle!');
  });
});

describe('Barbershopstyle — Sanitización Anti-Fórmulas Excel (CSV/XLSX Injection)', () => {
  it('neutraliza prefijos peligrosos (=, +, -, @) anteponiendo apóstrofe', () => {
    expect(sanitizeExcelText('=HYPERLINK("http://evil.com","Click")')).toBe(
      '\'=HYPERLINK("http://evil.com","Click")',
    );
    expect(sanitizeExcelText('+55 11 98450-2210')).toBe("'+55 11 98450-2210");
    expect(sanitizeExcelText('-2+3+cmd|/C calc!A0')).toBe("'-2+3+cmd|/C calc!A0");
    expect(sanitizeExcelText('@SUM(1+1)*cmd|/C calc!A0')).toBe("'@SUM(1+1)*cmd|/C calc!A0");
  });

  it('aplana saltos de línea y preserva texto normal sin alterar', () => {
    expect(sanitizeExcelText('Corte\nClásico\r\nFade')).toBe('Corte Clásico Fade');
    expect(sanitizeExcelText('  Mateo Vargas  ')).toBe('Mateo Vargas');
    expect(sanitizeExcelText(undefined)).toBe('');
  });
});

describe('Barbershopstyle — Multi-Tenant (shopId), No-Show, Regiones y Recordatorio 1h', () => {
  it('aisla barberos, clave PIX y tablas de precios estrictamente por shopId sin mezclar tiendas', () => {
    const shopB: Barbershop = {
      ...DEFAULT_BARBERSHOP,
      shopId: 'shop_caracas',
      name: 'Barbershop Caracas VIP',
      slug: 'barbershop-caracas-vip',
      pixKey: 'caracas@barbershop.ve',
      regionMode: 'VE',
      pricesUSD: { ...DEFAULT_BARBERSHOP.pricesUSD, svc_corte_clasico: 25 },
    };
    const shops = getRegisteredBarbershops(
      DEFAULT_PROFESSIONALS,
      DEFAULT_CLINIC_SETTINGS,
      createDefaultRegionalConfig(),
      [DEFAULT_BARBERSHOP, shopB],
    );
    const defaultProfile = shops.find((s) => s.shopId === 'default')!;
    const caracasProfile = shops.find((s) => s.shopId === 'shop_caracas')!;

    expect(defaultProfile.barbers).toHaveLength(3);
    expect(caracasProfile.barbers).toHaveLength(0);
    expect(caracasProfile.pixKey).toBe('caracas@barbershop.ve');
    expect(caracasProfile.pricesUSD.svc_corte_clasico).toBe(25);
  });

  it('detecta correctamente citas No-Show (15% retenido) y confirmación de asistencia 1h', () => {
    const noShowAppt = makeSampleAppointment({
      status: 'cancelled',
      diagnosis: '[NO_SHOW] Valor pago de agendamiento abandonado ($3.00 retenido)',
    });
    const normalCancel = makeSampleAppointment({ status: 'cancelled', diagnosis: '' });
    const confirmedAttendance = makeSampleAppointment({
      whatsappSessionStartedAt: 'CONFIRMED|2026-12-30T12:00:00.000Z',
    });

    expect(isAppointmentNoShow(noShowAppt)).toBe(true);
    expect(isAppointmentNoShow(normalCancel)).toBe(false);
    expect(isAttendanceConfirmed(confirmedAttendance)).toBe(true);
    expect(getAttendanceConfirmedAt(confirmedAttendance)).toBe('2026-12-30T12:00:00.000Z');
  });

  it('codifica y decodifica configuración regional BR/VE y respeta modo auto/fijo', () => {
    const cfg = createDefaultRegionalConfig();
    cfg.mode = 'BR';
    cfg.pricesBRL.svc_corte_clasico = 65;
    cfg.pricesUSD.svc_corte_clasico = 22;
    cfg.pixKey = 'chave@barbearia.br';

    const encoded = encodeRegionalConfig(cfg);
    expect(encoded.length).toBeLessThanOrEqual(198);
    const parsed = parseRegionalConfig(encoded);
    expect(parsed.mode).toBe('BR');
    expect(parsed.pricesBRL.svc_corte_clasico).toBe(65);
    expect(parsed.pricesUSD.svc_corte_clasico).toBe(22);
    expect(parsed.pixKey).toBe('chave@barbearia.br');
    expect(resolveEffectiveRegion(parsed, 'VE')).toBe('BR');
    expect(resolveEffectiveRegion({ ...parsed, mode: 'auto' }, 'VE')).toBe('VE');
  });

  it('evalúa ventana de recordatorio 1h antes solo para citas confirmadas y no confirmadas de asistencia', () => {
    const in45Min = new Date(Date.now() + 45 * 60 * 1000);
    const dateIso = `${in45Min.getFullYear()}-${String(in45Min.getMonth() + 1).padStart(2, '0')}-${String(in45Min.getDate()).padStart(2, '0')}`;
    const timeHm = `${String(in45Min.getHours()).padStart(2, '0')}:${String(in45Min.getMinutes()).padStart(2, '0')}`;

    const eligible = makeSampleAppointment({ status: 'in_progress', date: dateIso, time: timeHm });
    const pendingPayment = makeSampleAppointment({ status: 'scheduled', date: dateIso, time: timeHm });
    const alreadyConfirmed = makeSampleAppointment({
      status: 'in_progress',
      date: dateIso,
      time: timeHm,
      whatsappSessionStartedAt: 'CONFIRMED|2026-12-30T12:00:00.000Z',
    });
    const alreadyReminded = makeSampleAppointment({
      status: 'in_progress',
      date: dateIso,
      time: timeHm,
      reminderSentAt: new Date().toISOString(),
    });

    expect(isEligibleForAutomated1hReminder(eligible)).toBe(true);
    expect(isEligibleForAutomaticEmailDispatch(eligible)).toBe(true);
    expect(isEligibleForAutomated1hReminder(pendingPayment)).toBe(false);
    expect(isEligibleForAutomated1hReminder(alreadyConfirmed)).toBe(false);
    expect(isEligibleForAutomaticEmailDispatch(alreadyReminded)).toBe(false);
  });
});
