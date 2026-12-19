import { describe, expect, it } from 'vitest';
import {
  buildHalfHourSlots,
  buildWhatsAppUrl,
  calculateDepositBreakdown,
  formatCurrency,
  formatSlotRangeLabel,
  getOccupiedSlotsForTime,
  getRequiredSlotsCount,
  isStartSlotAvailable,
  toWhatsappDigits,
} from '../utils/crypto';
import { BARBER_SERVICES } from '../data/defaults';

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

  it('ocupa 2 horarios consecutivos y formatea rango horario para combos', () => {
    expect(getOccupiedSlotsForTime('10:00', 1)).toEqual(['10:00']);
    expect(getOccupiedSlotsForTime('10:00', 2)).toEqual(['10:00', '10:30']);
    expect(getOccupiedSlotsForTime('14:30', 2)).toEqual(['14:30', '15:00']);
    expect(formatSlotRangeLabel('10:00', 2)).toBe('10:00 – 11:00');
  });

  it('impide reservar un combo si el primer o el segundo bloque está ocupado o si no existe bloque siguiente', () => {
    const reserved = ['10:30', '15:00'];
    // 10:00 needs 10:00 + 10:30 -> blocked because 10:30 is reserved
    expect(isStartSlotAvailable('10:00', 2, fullDaySlots, reserved)).toBe(false);
    // 10:00 for single-slot service is still available
    expect(isStartSlotAvailable('10:00', 1, fullDaySlots, reserved)).toBe(true);
    // 11:00 needs 11:00 + 11:30 -> both free
    expect(isStartSlotAvailable('11:00', 2, fullDaySlots, reserved)).toBe(true);
    // 20:00 is the last slot -> cannot fit a 2-slot combo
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
