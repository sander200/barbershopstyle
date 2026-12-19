import { BARBER_SERVICES, DEFAULT_SHOP_ID } from '../data/defaults';
import type {
  Appointment,
  BarberService,
  Barbershop,
  BarbershopProfile,
  ClinicSettings,
  Professional,
  RegionalShopConfig,
  ServicePaymentBreakdown,
  TriageData,
} from '../types/clinic';
import { DEPOSIT_PERCENTAGE, LIMITS, STATUS_LABELS } from '../types/clinic';

export async function sha256Hex(raw: string): Promise<string> {
  const normalized = raw.trim().toUpperCase();
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function maskAccessKey(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (clean.length <= 6) {
    return `${clean.slice(0, 2)}••••`;
  }
  return `${clean.slice(0, 4)}-••••-${clean.slice(-4)}`;
}

export function generateProtocol(): string {
  const year = new Date().getFullYear();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const values = new Uint32Array(5);
  crypto.getRandomValues(values);
  for (let i = 0; i < 5; i += 1) {
    suffix += chars[values[i] % chars.length];
  }
  return `BRB-${year}-${suffix}`;
}

export function generateAccessKeyCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint32Array(8);
  crypto.getRandomValues(values);
  let partA = '';
  let partB = '';
  for (let i = 0; i < 4; i += 1) {
    partA += chars[values[i] % chars.length];
    partB += chars[values[i + 4] % chars.length];
  }
  return `BRB-${partA}-${partB}`;
}

export function generateAdminRecoveryToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint32Array(12);
  crypto.getRandomValues(values);
  const seg = (offset: number) =>
    Array.from({ length: 4 }, (_, i) => chars[values[offset + i] % chars.length]).join('');
  return `TOK-${seg(0)}-${seg(4)}-${seg(8)}`;
}

export function generateSecurePassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!?';
  const all = upper + lower + digits + symbols;
  const targetLen = Math.max(12, Math.min(24, length));
  const randoms = new Uint32Array(targetLen * 2);
  crypto.getRandomValues(randoms);

  const chars: string[] = [
    upper[randoms[0] % upper.length],
    lower[randoms[1] % lower.length],
    digits[randoms[2] % digits.length],
    symbols[randoms[3] % symbols.length],
  ];

  for (let i = 4; i < targetLen; i += 1) {
    chars.push(all[randoms[i] % all.length]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randoms[targetLen + i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function formatHashFingerprint(hash: string): string {
  if (hash.length <= 20) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`;
}

/**
 * Exact 15% confirmation fee and 85% in-shop remaining balance calculation.
 */
export function calculateDepositBreakdown(totalPrice: number): {
  totalPrice: number;
  deposit15: number;
  balance85: number;
} {
  const safeTotal = Math.round(Math.max(0, Number(totalPrice) || 0) * 100) / 100;
  const deposit15 = Math.round(safeTotal * DEPOSIT_PERCENTAGE * 100) / 100;
  const balance85 = Math.round((safeTotal - deposit15) * 100) / 100;
  return { totalPrice: safeTotal, deposit15, balance85 };
}

export function formatCurrency(amount: number, currency: 'BRL' | 'USD' = 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'BRL') {
    const formatted = safe.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `R$ ${formatted}`;
  }
  return `$${safe.toFixed(2)}`;
}

export function getRequiredSlotsCount(
  service?: Pick<BarberService, 'category' | 'durationMin' | 'id' | 'name'> | null,
): 1 | 2 {
  if (!service) return 1;
  if (
    service.category === 'combo' ||
    service.durationMin >= 60 ||
    service.id.includes('combo') ||
    service.name.toLowerCase().includes('combo')
  ) {
    return 2;
  }
  return 1;
}

export function getNextHalfHourSlot(time: string): string {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const totalMin = h * 60 + m + 30;
  const nextH = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
  const nextM = String(totalMin % 60).padStart(2, '0');
  return `${nextH}:${nextM}`;
}

export function getOccupiedSlotsForTime(startTime: string, slotsCount: 1 | 2): string[] {
  if (slotsCount === 2) {
    return [startTime, getNextHalfHourSlot(startTime)];
  }
  return [startTime];
}

export function isStartSlotAvailable(
  startTime: string,
  slotsCount: 1 | 2,
  allSlots: string[],
  reservedSlots: string[],
): boolean {
  if (reservedSlots.includes(startTime)) return false;
  if (slotsCount === 1) return true;
  const nextSlot = getNextHalfHourSlot(startTime);
  if (!allSlots.includes(nextSlot)) return false;
  return !reservedSlots.includes(nextSlot);
}

export function formatSlotRangeLabel(startTime: string, slotsCount: 1 | 2): string {
  if (slotsCount !== 2) return startTime;
  const endTime = getNextHalfHourSlot(getNextHalfHourSlot(startTime));
  return `${startTime} – ${endTime}`;
}

export function normalizeShopSlug(shopName: string): string {
  return (shopName || 'barbershopstyle')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'barbershopstyle';
}

const SHOP_TAG_REGEX = /^\[SHOP:([^|\]]+)(?:\|PIX:([^\]]*))?\]\s*/;

export function encodeProfessionalShopBio(
  bio: string,
  shopName: string,
  pixKey?: string,
): string {
  const cleanShop = (shopName || 'Barbershopstyle')
    .replace(/[[\]|\r\n]/g, '')
    .trim()
    .slice(0, 60);
  const cleanPix = (pixKey || '')
    .replace(/[[\]|\r\n]/g, '')
    .trim()
    .slice(0, 64);
  const strippedBio = (bio || '').replace(SHOP_TAG_REGEX, '').trim();
  const header = cleanPix ? `[SHOP:${cleanShop}|PIX:${cleanPix}] ` : `[SHOP:${cleanShop}] `;
  return `${header}${strippedBio}`.slice(0, LIMITS.bio);
}

export function parseProfessionalShopMeta(
  prof: Pick<Professional, 'bio'>,
  defaultShopName: string,
  defaultPixKey = '',
): { shopName: string; pixKey: string; cleanBio: string } {
  const raw = prof.bio || '';
  const match = raw.match(SHOP_TAG_REGEX);
  if (!match) {
    return {
      shopName: (defaultShopName || 'Barbershopstyle').trim(),
      pixKey: defaultPixKey.trim(),
      cleanBio: raw.trim(),
    };
  }
  const shopName = match[1]?.trim() || defaultShopName || 'Barbershopstyle';
  const pixKey = match[2]?.trim() || defaultPixKey.trim();
  const cleanBio = raw.slice(match[0].length).trim();
  return { shopName, pixKey, cleanBio };
}

export function barbershopToRegionalConfig(
  shop: Pick<BarbershopProfile, 'regionMode' | 'pricesBRL' | 'pricesUSD' | 'pixKey'>,
): RegionalShopConfig {
  return {
    mode: shop.regionMode || 'auto',
    pricesBRL: { ...shop.pricesBRL },
    pricesUSD: { ...shop.pricesUSD },
    pixKey: shop.pixKey || '',
  };
}

export function barbershopToClinicSettings(
  shop: BarbershopProfile,
  fallback: ClinicSettings,
): ClinicSettings {
  return {
    clinicName: shop.shopName || fallback.clinicName,
    tagline: shop.tagline || fallback.tagline,
    address: shop.address || fallback.address,
    city: shop.city || fallback.city,
    openingHours: shop.openingHours || fallback.openingHours,
    receptionWhatsapp: shop.receptionWhatsapp || fallback.receptionWhatsapp,
    whatsappDefaultMessage: shop.whatsappDefaultMessage || fallback.whatsappDefaultMessage,
    telemedicineInstructions: shop.paymentInstructions || fallback.telemedicineInstructions,
    zoomMeetingUrl: fallback.zoomMeetingUrl,
  };
}

export function getRegisteredBarbershops(
  professionals: Professional[],
  clinicSettings: ClinicSettings,
  regionalConfig: RegionalShopConfig,
  firestoreShops: Barbershop[] = [],
): BarbershopProfile[] {
  const defaultShopName = (clinicSettings.clinicName || 'Barbershopstyle').trim();
  const defaultPix = (regionalConfig.pixKey || '').trim();
  const mapById = new Map<string, BarbershopProfile>();
  const idBySlug = new Map<string, string>();

  // 1. Seed from real Firestore `barbershops/{shopId}` tenant documents first
  for (const shop of firestoreShops) {
    if (shop.active === false) continue;
    const shopId = shop.shopId || DEFAULT_SHOP_ID;
    const slug = shop.slug || normalizeShopSlug(shop.name);
    const profile: BarbershopProfile = {
      shopId,
      shopName: shop.name || defaultShopName,
      slug,
      tagline: shop.tagline || clinicSettings.tagline,
      address: shop.address || clinicSettings.address,
      city: shop.city || clinicSettings.city,
      openingHours: shop.openingHours || clinicSettings.openingHours,
      receptionWhatsapp: shop.receptionWhatsapp || clinicSettings.receptionWhatsapp,
      whatsappDefaultMessage: shop.whatsappDefaultMessage || clinicSettings.whatsappDefaultMessage,
      paymentInstructions: shop.paymentInstructions || clinicSettings.telemedicineInstructions,
      pixKey: (shop.pixKey || defaultPix).trim(),
      regionMode: shop.regionMode || regionalConfig.mode,
      pricesBRL: { ...regionalConfig.pricesBRL, ...(shop.pricesBRL || {}) },
      pricesUSD: { ...regionalConfig.pricesUSD, ...(shop.pricesUSD || {}) },
      active: true,
      barbers: [],
    };
    mapById.set(shopId, profile);
    idBySlug.set(slug, shopId);
  }

  // Ensure primary default shop always exists as fallback
  if (mapById.size === 0) {
    const primarySlug = normalizeShopSlug(defaultShopName);
    mapById.set(DEFAULT_SHOP_ID, {
      shopId: DEFAULT_SHOP_ID,
      shopName: defaultShopName,
      slug: primarySlug,
      tagline: clinicSettings.tagline,
      address: clinicSettings.address,
      city: clinicSettings.city,
      openingHours: clinicSettings.openingHours,
      receptionWhatsapp: clinicSettings.receptionWhatsapp,
      whatsappDefaultMessage: clinicSettings.whatsappDefaultMessage,
      paymentInstructions: clinicSettings.telemedicineInstructions,
      pixKey: defaultPix,
      regionMode: regionalConfig.mode,
      pricesBRL: { ...regionalConfig.pricesBRL },
      pricesUSD: { ...regionalConfig.pricesUSD },
      active: true,
      barbers: [],
    });
    idBySlug.set(primarySlug, DEFAULT_SHOP_ID);
  }

  // 2. Attach professionals strictly by `prof.shopId` (with graceful legacy `[SHOP:...]` fallback)
  for (const prof of professionals) {
    const explicitShopId = prof.shopId?.trim();
    if (explicitShopId && mapById.has(explicitShopId)) {
      mapById.get(explicitShopId)!.barbers.push(prof);
      continue;
    }

    const meta = parseProfessionalShopMeta(prof, defaultShopName, defaultPix);
    const metaSlug = normalizeShopSlug(meta.shopName);
    const resolvedId = explicitShopId || idBySlug.get(metaSlug) || DEFAULT_SHOP_ID;

    const existing = mapById.get(resolvedId);
    if (existing) {
      existing.barbers.push(prof);
      if (!existing.pixKey && meta.pixKey) {
        existing.pixKey = meta.pixKey;
      }
    } else {
      mapById.set(resolvedId, {
        shopId: resolvedId,
        shopName: meta.shopName,
        slug: metaSlug,
        tagline: clinicSettings.tagline,
        address: clinicSettings.address,
        city: clinicSettings.city,
        openingHours: clinicSettings.openingHours,
        receptionWhatsapp: clinicSettings.receptionWhatsapp,
        whatsappDefaultMessage: clinicSettings.whatsappDefaultMessage,
        paymentInstructions: clinicSettings.telemedicineInstructions,
        pixKey: meta.pixKey || defaultPix,
        regionMode: regionalConfig.mode,
        pricesBRL: { ...regionalConfig.pricesBRL },
        pricesUSD: { ...regionalConfig.pricesUSD },
        active: true,
        barbers: [prof],
      });
      idBySlug.set(metaSlug, resolvedId);
    }
  }

  return Array.from(mapById.values());
}

export function getMinutesUntilAppointment(dateIso: string, timeHm: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !/^\d{2}:\d{2}$/.test(timeHm)) {
    return Number.POSITIVE_INFINITY;
  }
  const target = new Date(`${dateIso}T${timeHm}:00`);
  if (Number.isNaN(target.getTime())) return Number.POSITIVE_INFINITY;
  return Math.round((target.getTime() - Date.now()) / 60000);
}

export function isAppointmentWithinReminderWindow(dateIso: string, timeHm: string): boolean {
  const mins = getMinutesUntilAppointment(dateIso, timeHm);
  return mins >= -15 && mins <= 75;
}

export function encodeServiceMetadata(
  service: BarberService,
  currency: 'BRL' | 'USD' = 'USD',
  shopName = '',
): string {
  const slots = getRequiredSlotsCount(service);
  const cleanShop = shopName.replace(/[|\r\n]/g, '').trim().slice(0, 60);
  return `SVC|${service.id}|${service.name}|${service.price.toFixed(2)}|${service.durationMin}|${currency}|${slots}|${cleanShop}`;
}

export function buildServiceTriagePayload(params: {
  service: BarberService;
  currency?: 'BRL' | 'USD';
  shopName?: string;
  paymentReference?: string;
  paymentMethod?: string;
  clientNotes?: string;
}): TriageData {
  const currency = params.currency || 'USD';
  const slots = getRequiredSlotsCount(params.service);
  const { totalPrice, deposit15 } = calculateDepositBreakdown(params.service.price);
  return {
    chiefComplaint: sanitizeText(
      `${params.service.name} (${params.service.durationMin} min${slots === 2 ? ' · 2×30 min' : ''})`,
      LIMITS.chiefComplaint,
    ),
    symptomDuration: sanitizeText(
      slots === 2 ? `${params.service.durationMin} min (2 bloques)` : `${params.service.durationMin} min`,
      LIMITS.symptomDuration,
    ),
    painLevel: slots,
    allergies: sanitizeText(
      encodeServiceMetadata(params.service, currency, params.shopName || ''),
      LIMITS.allergies,
    ),
    medications: sanitizeText(params.paymentReference || '', LIMITS.medications),
    comorbidities: sanitizeText(params.paymentMethod || '', LIMITS.comorbidities),
    bloodPressure: totalPrice.toFixed(2),
    temperature: deposit15.toFixed(2),
    additionalNotes: sanitizeText(params.clientNotes || '', LIMITS.additionalNotes),
    consentAccepted: true,
  };
}

export function extractServicePricing(
  appointment: Appointment,
  fallbackCurrency: 'BRL' | 'USD' = 'USD',
  fallbackShopName = '',
): ServicePaymentBreakdown {
  const rawMeta = appointment.triage?.allergies || '';
  if (rawMeta.startsWith('SVC|')) {
    const parts = rawMeta.split('|');
    const serviceId = parts[1] || 'svc_custom';
    const serviceName = parts[2] || appointment.specialty || 'Servicio de Barbería';
    const parsedPrice = Number(parts[3]);
    const parsedDuration = Number(parts[4]) || 30;
    const parsedCurrency: 'BRL' | 'USD' =
      parts[5] === 'BRL' || parts[5] === 'USD' ? parts[5] : fallbackCurrency;
    const explicitSlots = Number(parts[6]);
    const slotsRequired: 1 | 2 =
      explicitSlots === 2 ||
      parsedDuration >= 60 ||
      serviceId.includes('combo') ||
      serviceName.toLowerCase().includes('combo')
        ? 2
        : 1;
    const parsedShop = (parts[7] || '').trim() || fallbackShopName;
    const { totalPrice, deposit15, balance85 } = calculateDepositBreakdown(
      Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 20,
    );
    return {
      serviceId,
      serviceName,
      durationMin: parsedDuration,
      slotsRequired,
      totalPrice,
      deposit15,
      balance85,
      currency: parsedCurrency,
      paymentReference: appointment.triage?.medications || '',
      paymentMethod: appointment.triage?.comorbidities || '',
      shopName: parsedShop,
      shopId: appointment.shopId || DEFAULT_SHOP_ID,
    };
  }

  // Fallback for legacy/manual appointments
  const matched = BARBER_SERVICES.find(
    (s) => s.name.toLowerCase() === (appointment.specialty || '').toLowerCase(),
  );
  const priceFromField = Number(appointment.triage?.bloodPressure);
  const resolvedPrice =
    Number.isFinite(priceFromField) && priceFromField > 0
      ? priceFromField
      : matched?.price || BARBER_SERVICES[0].price;

  const { totalPrice, deposit15, balance85 } = calculateDepositBreakdown(resolvedPrice);
  const durationMatch = (appointment.triage?.symptomDuration || '').match(/\d+/);
  const durationMin = durationMatch
    ? Number(durationMatch[0])
    : matched?.durationMin || 30;
  const slotsRequired: 1 | 2 =
    appointment.triage?.painLevel === 2 ||
    durationMin >= 60 ||
    (matched?.category === 'combo') ||
    (appointment.specialty || '').toLowerCase().includes('combo')
      ? 2
      : 1;

  return {
    serviceId: matched?.id || 'svc_corte_clasico',
    serviceName: matched?.name || appointment.specialty || BARBER_SERVICES[0].name,
    durationMin,
    slotsRequired,
    totalPrice,
    deposit15,
    balance85,
    currency: fallbackCurrency,
    paymentReference: appointment.triage?.medications || '',
    paymentMethod: appointment.triage?.comorbidities || '',
    shopName: fallbackShopName,
    shopId: appointment.shopId || DEFAULT_SHOP_ID,
  };
}

export function makeSlotDocId(professionalId: string, date: string, time: string): string {
  const cleanTime = time.replace(':', '-');
  return `${professionalId}_${date}_${cleanTime}`;
}

export function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function sanitizeWhatsappDisplay(value: string): string {
  const cleaned = value.replace(/[^0-9+()\-\s]/g, '').trim();
  return cleaned.slice(0, LIMITS.whatsapp);
}

export function toWhatsappDigits(
  phone: string,
  defaultCountryCode: '55' | '58' = '55',
): string {
  const raw = (phone || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  // Strip international 00 prefix if present
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Already has E.164 country code for Brazil (55) or Venezuela (58) or explicit + prefix
  if (raw.startsWith('+') && digits.length >= 11) {
    return digits;
  }
  if ((digits.startsWith('55') || digits.startsWith('58')) && digits.length >= 12) {
    return digits;
  }
  // Strip domestic trunk leading zero (e.g., 0414... in VE or 011... in BR)
  if (digits.startsWith('0') && digits.length >= 10) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 || digits.length === 11) {
    return `${defaultCountryCode}${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(
  phone: string,
  message: string,
  defaultCountryCode: '55' | '58' = '55',
): string {
  const digits = toWhatsappDigits(phone, defaultCountryCode);
  const encoded = encodeURIComponent(message);
  return digits
    ? `https://wa.me/${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function sanitizeZoomUrl(raw: string | undefined): string {
  const clean = (raw || '').trim().slice(0, LIMITS.zoomUrl);
  if (!clean) return '';
  const candidate = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().slice(0, LIMITS.zoomUrl);
  } catch {
    return '';
  }
}

/**
 * Bilingual WhatsApp template sent by the Client to the Barbershop to submit their 15% deposit receipt.
 */
export function buildPatientConfirmationMessage(
  appointment: Appointment,
  shopName: string,
  lang: 'pt-BR' | 'es-VE' = 'es-VE',
  fallbackCurrency: 'BRL' | 'USD' = 'USD',
): string {
  const pricing = extractServicePricing(appointment, fallbackCurrency);
  const cur = pricing.currency;

  if (lang === 'pt-BR') {
    const refLine = pricing.paymentReference
      ? `Comprovante / Referência: ${pricing.paymentReference}`
      : 'Segue em anexo o comprovante de 15% para confirmar meu horário.';
    return [
      `Olá ${shopName}! Acabei de agendar meu horário:`,
      `• Código: ${appointment.protocol}`,
      `• Cliente: ${appointment.patientName}`,
      `• Serviço: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 horários de 30 min' : ''})`,
      `• Barbeiro: ${appointment.professionalName}`,
      `• Data e horário: ${formatDatePtBr(appointment.date)} às ${formatSlotRangeLabel(appointment.time, pricing.slotsRequired)}`,
      `• Valor total: ${formatCurrency(pricing.totalPrice, cur)}`,
      `• Reserva de 15%: ${formatCurrency(pricing.deposit15, cur)}`,
      `• Saldo restante (85%) no local: ${formatCurrency(pricing.balance85, cur)}`,
      refLine,
      'Obs.: Ciente de que o não comparecimento ao horário marcado implica perda do valor pago pela reserva.',
    ].join('\n');
  }

  const refLine = pricing.paymentReference
    ? `Comprobante / Referencia: ${pricing.paymentReference}`
    : 'Adjunto comprobante del 15% para confirmar mi silla.';

  return [
    `¡Hola ${shopName}! Acabo de reservar mi cita:`,
    `• Código: ${appointment.protocol}`,
    `• Cliente: ${appointment.patientName}`,
    `• Servicio: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 bloques de 30 min' : ''})`,
    `• Barbero: ${appointment.professionalName}`,
    `• Fecha y horario: ${formatDatePtBr(appointment.date)} a las ${formatSlotRangeLabel(appointment.time, pricing.slotsRequired)}`,
    `• Valor total: ${formatCurrency(pricing.totalPrice, cur)}`,
    `• Reserva del 15%: ${formatCurrency(pricing.deposit15, cur)}`,
    `• Saldo restante (85%) en local: ${formatCurrency(pricing.balance85, cur)}`,
    refLine,
    'Nota: Entiendo que la no comparecencia al horario marcado implica la pérdida del valor del 15% pagado.',
  ].join('\n');
}

/**
 * Bilingual WhatsApp template sent by the Barber to confirm payment or send 1-hour attendance reminder.
 */
export function buildReminderMessage(
  appointment: Appointment,
  shopName: string,
  lang: 'pt-BR' | 'es-VE' = 'es-VE',
  fallbackCurrency: 'BRL' | 'USD' = 'USD',
  pixKey = '',
): string {
  const pricing = extractServicePricing(appointment, fallbackCurrency);
  const cur = pricing.currency;
  const isConfirmed = appointment.status === 'in_progress' || appointment.status === 'completed';
  const slotLabel = formatSlotRangeLabel(appointment.time, pricing.slotsRequired);

  if (lang === 'pt-BR') {
    const statusLine = isConfirmed
      ? `✅ Status: Confirmada (reserva de 15% de ${formatCurrency(pricing.deposit15, cur)} validada)`
      : `⏳ Status: Pendente de pagamento (15%) — Reserva: ${formatCurrency(pricing.deposit15, cur)}`;
    return [
      `Olá, ${appointment.patientName}! Lembrete da ${shopName} (1 hora antes do seu horário):`,
      `• Serviço: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 blocos de 30 min' : ''})`,
      `• Barbeiro: ${appointment.professionalName}`,
      `• Data e horário: ${formatDatePtBr(appointment.date)} às ${slotLabel}`,
      `• Código da reserva: ${appointment.protocol}`,
      statusLine,
      !isConfirmed && pixKey ? `• Chave PIX para reserva (15%): ${pixKey}` : '',
      `• Valor total: ${formatCurrency(pricing.totalPrice, cur)}`,
      `• Saldo restante (85%) a pagar no local: ${formatCurrency(pricing.balance85, cur)}`,
      isConfirmed
        ? '⏰ Por favor, confirme sua presença respondendo esta mensagem ou no aplicativo. Atenção: o não comparecimento ao horário marcado implica perda do valor de 15% pago (agendamento abandonado).'
        : 'Envie o comprovante dos 15% por aqui para confirmarmos seu horário.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const statusLine = isConfirmed
    ? `✅ Estado: Confirmada (reserva del 15% por ${formatCurrency(pricing.deposit15, cur)} validada)`
    : `⏳ Estado: ${STATUS_LABELS[appointment.status]} — Reserva del 15%: ${formatCurrency(pricing.deposit15, cur)}`;

  return [
    `¡Hola, ${appointment.patientName}! Recordatorio de ${shopName} (1 hora antes de tu cita):`,
    `• Servicio: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 bloques de 30 min' : ''})`,
    `• Barbero: ${appointment.professionalName}`,
    `• Fecha y horario: ${formatDatePtBr(appointment.date)} a las ${slotLabel}`,
    `• Código de reserva: ${appointment.protocol}`,
    statusLine,
    !isConfirmed && pixKey ? `• Clave PIX / Pago (15%): ${pixKey}` : '',
    `• Total del servicio: ${formatCurrency(pricing.totalPrice, cur)}`,
    `• Saldo restante (85%) a pagar en el local: ${formatCurrency(pricing.balance85, cur)}`,
    isConfirmed
      ? '⏰ Por favor, confirma tu asistencia respondiendo este mensaje o desde la aplicación. Importante: la no comparecencia al horario marcado implica la pérdida del valor del 15% pagado (agendamiento incumplido).'
      : 'Envíanos el comprobante del 15% por este medio para confirmar tu horario.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function sanitizeTriage(triage: TriageData): TriageData {
  return {
    chiefComplaint: sanitizeText(triage.chiefComplaint, LIMITS.chiefComplaint),
    symptomDuration: sanitizeText(triage.symptomDuration, LIMITS.symptomDuration),
    painLevel: Math.max(0, Math.min(10, Math.round(Number(triage.painLevel) || 0))),
    allergies: sanitizeText(triage.allergies, LIMITS.allergies),
    medications: sanitizeText(triage.medications, LIMITS.medications),
    comorbidities: sanitizeText(triage.comorbidities, LIMITS.comorbidities),
    bloodPressure: sanitizeText(triage.bloodPressure, LIMITS.bloodPressure),
    temperature: sanitizeText(triage.temperature, LIMITS.temperature),
    additionalNotes: sanitizeText(triage.additionalNotes, LIMITS.additionalNotes),
    consentAccepted: Boolean(triage.consentAccepted),
  };
}

export function getUpcomingDates(
  count = 14,
  lang: 'pt-BR' | 'es-VE' = 'es-VE',
): { iso: string; weekday: string; dayNum: string; monthShort: string }[] {
  const result: { iso: string; weekday: string; dayNum: string; monthShort: string }[] = [];
  const locale = lang === 'pt-BR' ? 'pt-BR' : 'es-ES';
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);

  while (result.length < count) {
    const dayOfWeek = cursor.getDay();
    if (dayOfWeek !== 0) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, '0');
      const d = String(cursor.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${d}`;
      const weekday = cursor
        .toLocaleDateString(locale, { weekday: 'short' })
        .replace('.', '');
      const monthShort = cursor
        .toLocaleDateString(locale, { month: 'short' })
        .replace('.', '');
      result.push({
        iso,
        weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
        dayNum: d,
        monthShort: monthShort.charAt(0).toUpperCase() + monthShort.slice(1),
      });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

export function formatDatePtBr(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Full 30-minute daily schedule from 09:00 to 20:00 (09:00, 09:30, 10:00, ...).
 */
export const HALF_HOUR_SLOTS_DEFAULT: string[] = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '12:30',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
  '18:00',
  '18:30',
  '19:00',
  '19:30',
  '20:00',
];

/**
 * 16 slots in 30-minute increments for persisting inside `professionals.availableHours`
 * while staying strictly within Firestore's 16-item rule limit.
 */
export const PERSISTED_HALF_HOUR_SLOTS: string[] = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '12:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
];

/**
 * Generates 30-minute appointment slots (e.g. 09:00, 09:30, 10:00...) based on
 * the configured shop `openingHours` string (e.g. "Lun a Sáb, 09:00 a 20:00"),
 * defaulting to 09:00–20:00 every 30 minutes.
 */
export function buildHalfHourSlots(openingHours?: string): string[] {
  let startMin = 9 * 60; // 09:00
  let endMin = 20 * 60; // 20:00

  if (openingHours) {
    const matches = openingHours.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g);
    if (matches && matches.length >= 2) {
      const toMinutes = (hhmm: string) => {
        const [h, m] = hhmm.split(':').map(Number);
        return h * 60 + m;
      };
      const parsedStart = toMinutes(matches[0]);
      const parsedEnd = toMinutes(matches[matches.length - 1]);
      if (parsedEnd > parsedStart && parsedEnd - parsedStart <= 16 * 60) {
        startMin = Math.floor(parsedStart / 30) * 30;
        endMin = Math.floor(parsedEnd / 30) * 30;
      }
    }
  }

  const slots: string[] = [];
  for (let m = startMin; m <= endMin; m += 30) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots.length > 0 ? slots : HALF_HOUR_SLOTS_DEFAULT;
}

