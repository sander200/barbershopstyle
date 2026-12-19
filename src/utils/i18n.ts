import {
  isAppointmentNoShow,
  type Appointment,
  type AppointmentStatus,
  type BarberService,
  type CurrencyCode,
  type RegionCode,
  type RegionSettingMode,
  type RegionalShopConfig,
} from '../types/clinic';

export type AppLanguage = 'pt-BR' | 'es-VE';

export const SERVICE_ORDER_IDS = [
  'svc_corte_clasico',
  'svc_barba_ritual',
  'svc_combo_corte_barba',
  'svc_combo_vip',
  'svc_corte_infantil',
  'svc_cejas_acabado',
] as const;

export const DEFAULT_PRICES_BRL: Record<string, number> = {
  svc_corte_clasico: 55,
  svc_barba_ritual: 40,
  svc_combo_corte_barba: 85,
  svc_combo_vip: 120,
  svc_corte_infantil: 40,
  svc_cejas_acabado: 25,
};

export const DEFAULT_PRICES_USD: Record<string, number> = {
  svc_corte_clasico: 20,
  svc_barba_ritual: 15,
  svc_combo_corte_barba: 32,
  svc_combo_vip: 45,
  svc_corte_infantil: 14,
  svc_cejas_acabado: 10,
};

interface BilingualServiceMeta {
  id: string;
  category: BarberService['category'];
  durationMin: number;
  namePt: string;
  nameEs: string;
  descPt: string;
  descEs: string;
}

export const BILINGUAL_SERVICES: BilingualServiceMeta[] = [
  {
    id: 'svc_corte_clasico',
    category: 'corte',
    durationMin: 40,
    namePt: 'Corte Clássico / Degradê',
    nameEs: 'Corte Clásico / Fade',
    descPt: 'Degradê de precisão ou tesoura, lavagem rápida e finalização com pomada matte.',
    descEs: 'Degradado de precisión o tijera, lavado rápido y peinado con pomada mate.',
  },
  {
    id: 'svc_barba_ritual',
    category: 'barba',
    durationMin: 30,
    namePt: 'Barba e Ritual Navalha',
    nameEs: 'Perfilado y Ritual de Barba',
    descPt: 'Alinhamento na navalha, toalha quente com óleos essenciais e balm hidratante.',
    descEs: 'Diseño con navaja, toalla caliente con aceites esenciales y bálsamo hidratante.',
  },
  {
    id: 'svc_combo_corte_barba',
    category: 'combo',
    durationMin: 60,
    namePt: 'Combo Corte + Barba',
    nameEs: 'Combo Corte + Barba',
    descPt: 'Nosso serviço mais pedido: corte sob medida mais ritual completo de barba.',
    descEs: 'Nuestro servicio más solicitado: corte a medida más perfilado completo de barba.',
  },
  {
    id: 'svc_combo_vip',
    category: 'combo',
    durationMin: 75,
    namePt: 'Combo VIP Signature',
    nameEs: 'Combo VIP Signature',
    descPt: 'Corte + barba + toalha quente, máscara negra e massagem capilar relaxante.',
    descEs: 'Corte + barba + ritual de toalla caliente, mascarilla negra y masaje capilar.',
  },
  {
    id: 'svc_corte_infantil',
    category: 'corte',
    durationMin: 30,
    namePt: 'Corte Juvenil / Infantil',
    nameEs: 'Corte Juvenil / Infantil',
    descPt: 'Corte moderno ou clássico adaptado para crianças e jovens com acabamento limpo.',
    descEs: 'Corte moderno o clásico adaptado para niños y jóvenes con acabado limpio.',
  },
  {
    id: 'svc_cejas_acabado',
    category: 'acabado',
    durationMin: 20,
    namePt: 'Sobrancelha e Acabamento',
    nameEs: 'Cejas y Acabado a Navaja',
    descPt: 'Limpeza de contornos, pezinho e alinhamento natural de sobrancelhas na navalha.',
    descEs: 'Limpieza de contornos, patillas y diseño natural de cejas a navaja.',
  },
];

const BRAZIL_TIMEZONES = new Set([
  'America/Sao_Paulo',
  'America/Fortaleza',
  'America/Recife',
  'America/Belem',
  'America/Manaus',
  'America/Bahia',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Porto_Velho',
  'America/Boa_Vista',
  'America/Rio_Branco',
  'America/Maceio',
  'America/Araguaina',
  'America/Santarem',
  'America/Noronha',
  'America/Eirunepe',
  'Brazil/East',
  'Brazil/West',
  'Brazil/Acre',
  'Brazil/DeNoronha',
]);

/**
 * Automatically detects Brasil (PT-BR / R$) vs Venezuela (ES-VE / $) from browser timezone & locale.
 */
export function detectRegionByLocation(): RegionCode {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (BRAZIL_TIMEZONES.has(tz) || tz.startsWith('Brazil/')) {
      return 'BR';
    }
    if (tz === 'America/Caracas') {
      return 'VE';
    }
  } catch {
    // Fallback to navigator language
  }

  try {
    const langs =
      typeof navigator !== 'undefined'
        ? [...(navigator.languages || []), navigator.language].filter(Boolean)
        : [];
    for (const l of langs) {
      const lower = l.toLowerCase();
      if (lower.startsWith('pt')) return 'BR';
      if (lower.startsWith('es')) return 'VE';
    }
  } catch {
    // Default fallback
  }

  return 'VE';
}

export function regionToLanguage(region: RegionCode): AppLanguage {
  return region === 'BR' ? 'pt-BR' : 'es-VE';
}

export function regionToCurrency(region: RegionCode): CurrencyCode {
  return region === 'BR' ? 'BRL' : 'USD';
}

export const DEFAULT_PIX_KEY = 'pix@barbershopstyle.com';

export function createDefaultRegionalConfig(): RegionalShopConfig {
  return {
    mode: 'auto',
    pricesBRL: { ...DEFAULT_PRICES_BRL },
    pricesUSD: { ...DEFAULT_PRICES_USD },
    pixKey: DEFAULT_PIX_KEY,
  };
}

/**
 * Encodes regional mode + independent BRL & USD price lists + PIX key into <= 198 chars
 * so it persists inside Firestore clinicSettings.zoomMeetingUrl without modifying firestore.rules.
 */
export function encodeRegionalConfig(config: RegionalShopConfig): string {
  const mode: RegionSettingMode =
    config.mode === 'BR' || config.mode === 'VE' || config.mode === 'auto'
      ? config.mode
      : 'auto';

  const fmtNum = (val: number, fallback: number): string => {
    const n = Number(val);
    const safe = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : fallback;
    return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
  };

  const brlList = SERVICE_ORDER_IDS.map((id) =>
    fmtNum(config.pricesBRL[id], DEFAULT_PRICES_BRL[id]),
  ).join(',');
  const usdList = SERVICE_ORDER_IDS.map((id) =>
    fmtNum(config.pricesUSD[id], DEFAULT_PRICES_USD[id]),
  ).join(',');
  const cleanPix = (config.pixKey || '')
    .replace(/[|\r\n]/g, '')
    .trim()
    .slice(0, 72);

  const suffix = cleanPix ? `|PIX:${cleanPix}` : '';
  return `REG|${mode}|BRL:${brlList}|USD:${usdList}${suffix}`.slice(0, 198);
}

/**
 * Parses regional configuration (mode, BRL/USD prices, and PIX key) from clinicSettings.zoomMeetingUrl.
 */
export function parseRegionalConfig(raw?: string): RegionalShopConfig {
  const base = createDefaultRegionalConfig();
  if (!raw || !raw.startsWith('REG|')) {
    return base;
  }

  const parts = raw.split('|');
  const rawMode = parts[1];
  if (rawMode === 'BR' || rawMode === 'VE' || rawMode === 'auto') {
    base.mode = rawMode;
  }

  for (const seg of parts.slice(2)) {
    if (seg.startsWith('BRL:')) {
      const nums = seg.slice(4).split(',');
      SERVICE_ORDER_IDS.forEach((id, i) => {
        const parsed = Number(nums[i]);
        if (Number.isFinite(parsed) && parsed > 0) {
          base.pricesBRL[id] = Math.round(parsed * 100) / 100;
        }
      });
    } else if (seg.startsWith('USD:')) {
      const nums = seg.slice(4).split(',');
      SERVICE_ORDER_IDS.forEach((id, i) => {
        const parsed = Number(nums[i]);
        if (Number.isFinite(parsed) && parsed > 0) {
          base.pricesUSD[id] = Math.round(parsed * 100) / 100;
        }
      });
    } else if (seg.startsWith('PIX:')) {
      base.pixKey = seg.slice(4).trim();
    }
  }

  return base;
}

export function resolveEffectiveRegion(
  config: RegionalShopConfig,
  detectedRegion: RegionCode,
): RegionCode {
  if (config.mode === 'BR') return 'BR';
  if (config.mode === 'VE') return 'VE';
  return detectedRegion;
}

export function getLocalizedServices(
  lang: AppLanguage,
  currency: CurrencyCode,
  config: RegionalShopConfig,
): BarberService[] {
  const isPt = lang === 'pt-BR';
  const priceTable = currency === 'BRL' ? config.pricesBRL : config.pricesUSD;
  const fallbackTable = currency === 'BRL' ? DEFAULT_PRICES_BRL : DEFAULT_PRICES_USD;

  return BILINGUAL_SERVICES.map((svc) => {
    const rawPrice = Number(priceTable[svc.id]);
    const price =
      Number.isFinite(rawPrice) && rawPrice > 0
        ? Math.round(rawPrice * 100) / 100
        : fallbackTable[svc.id];
    return {
      id: svc.id,
      name: isPt ? svc.namePt : svc.nameEs,
      category: svc.category,
      description: isPt ? svc.descPt : svc.descEs,
      durationMin: svc.durationMin,
      price,
    };
  });
}

export function getPaymentMethodsForRegion(region: RegionCode, lang: AppLanguage): string[] {
  if (region === 'BR') {
    return lang === 'pt-BR'
      ? ['PIX', 'Transferência bancária (TED)', 'Cartão de Crédito / Débito', 'Link de pagamento']
      : ['PIX (Brasil)', 'Transferencia bancaria (TED)', 'Tarjeta Crédito / Débito', 'Enlace de pago'];
  }
  return lang === 'pt-BR'
    ? ['Pago Móvil', 'Zelle', 'Transferência Bancária', 'Binance Pay / Dinheiro USD']
    : ['Pago Móvil', 'Zelle', 'Transferencia bancaria', 'Binance Pay / Efectivo USD'];
}

export function getDefaultPaymentInstructions(region: RegionCode, lang: AppLanguage): string {
  if (region === 'BR') {
    return lang === 'pt-BR'
      ? 'Para confirmar seu horário, faça o pagamento de 15% da reserva via PIX ou transferência e envie o comprovante pelo WhatsApp. Os 85% restantes são pagos na barbearia.'
      : 'Para confirmar tu cita en Brasil, realiza el pago del 15% vía PIX o transferencia y envía el comprobante por WhatsApp. El 85% restante se paga en la barbería.';
  }
  return lang === 'pt-BR'
    ? 'Para confirmar seu horário, faça o pagamento de 15% em dólares (Zelle, Pago Móvil ou transferência) e envie o comprovante pelo WhatsApp. Os 85% restantes são pagos na barbearia.'
    : 'Para confirmar tu cita realiza el pago del 15% de reserva vía Pago Móvil, Zelle o Transferencia y envía tu comprobante por WhatsApp. El 85% restante se abona directamente en la barbería.';
}

export function getStatusLabel(
  status: AppointmentStatus,
  lang: AppLanguage,
  appointment?: Pick<Appointment, 'status' | 'diagnosis'>,
): string {
  const isPt = lang === 'pt-BR';
  if (appointment && isAppointmentNoShow(appointment)) {
    return isPt
      ? 'Não compareceu · 15% retido'
      : 'Incumplido · 15% retenido';
  }
  switch (status) {
    case 'scheduled':
    case 'triage_completed':
      return isPt ? 'Pendente de pagamento (15%)' : 'Pendiente de pago (15%)';
    case 'in_progress':
      return 'Confirmada';
    case 'completed':
      return isPt ? 'Concluída' : 'Completada';
    case 'cancelled':
      return 'Cancelada';
  }
}

export function getRegionDisplayLabel(region: RegionCode, lang: AppLanguage): string {
  if (region === 'BR') {
    return lang === 'pt-BR' ? 'Brasil · Reais (R$)' : 'Brasil · Reales (R$)';
  }
  return lang === 'pt-BR' ? 'Venezuela · Dólares ($)' : 'Venezuela · Dólares ($)';
}

/**
 * Concise bilingual helper for inline UI strings.
 */
export function tr(lang: AppLanguage, es: string, pt: string): string {
  return lang === 'pt-BR' ? pt : es;
}
