import type { BarberService, Barbershop, ClinicSettings, Professional } from '../types/clinic';

export const DEFAULT_SHOP_ID = 'default';

export const HERO_BARBERSHOP_IMAGE =
  '/src/assets/images/barbershop_hero_studio_1797706712591.jpg';

export const BOOTSTRAP_ADMIN_EMAIL = 'beisander2@gmail.com';

export const BARBER_SERVICES: BarberService[] = [
  {
    id: 'svc_corte_clasico',
    name: 'Corte Clásico / Fade',
    category: 'corte',
    description: 'Degradado de precisión o tijera, lavado rápido y peinado con pomada mate.',
    durationMin: 40,
    price: 20,
  },
  {
    id: 'svc_barba_ritual',
    name: 'Perfilado y Ritual de Barba',
    category: 'barba',
    description: 'Diseño con navaja, toalla caliente con aceites esenciales y bálsamo hidratante.',
    durationMin: 30,
    price: 15,
  },
  {
    id: 'svc_combo_corte_barba',
    name: 'Combo Corte + Barba',
    category: 'combo',
    description: 'Nuestro servicio más solicitado: corte a medida más perfilado completo de barba.',
    durationMin: 60,
    price: 32,
  },
  {
    id: 'svc_combo_vip',
    name: 'Combo VIP Signature',
    category: 'combo',
    description: 'Corte + barba + ritual de toalla caliente, mascarilla negra y masaje capilar.',
    durationMin: 75,
    price: 45,
  },
  {
    id: 'svc_corte_infantil',
    name: 'Corte Juvenil / Infantil',
    category: 'corte',
    description: 'Corte moderno o clásico adaptado para niños y jóvenes con acabado limpio.',
    durationMin: 30,
    price: 14,
  },
  {
    id: 'svc_cejas_acabado',
    name: 'Cejas y Acabado a Navaja',
    category: 'acabado',
    description: 'Limpieza de contornos, patillas y diseño natural de cejas a navaja.',
    durationMin: 20,
    price: 10,
  },
];

export const PAYMENT_METHODS = [
  'Transferencia bancaria',
  'Pago Móvil / PIX',
  'Zelle / Efectivo digital',
  'Tarjeta / Enlace de pago',
];

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  clinicName: 'Barbershopstyle',
  tagline:
    'Barbería de autor con reserva online inmediata. Confirma tu silla con el 15% de reserva y abona el 85% restante en el local.',
  address: 'Av. Central 840 — Local 4, Planta Baja',
  city: 'Atención Presencial con Reserva',
  openingHours: 'Lun a Sáb, 09:00 a 20:00',
  receptionWhatsapp: '+55 11 98450-2210',
  whatsappDefaultMessage:
    '¡Hola! Quisiera confirmar mi reserva en Barbershopstyle y enviar el comprobante del 15%.',
  telemedicineInstructions:
    'Para confirmar tu cita realiza el pago del 15% de reserva vía Transferencia, Pago Móvil o Zelle y envía tu comprobante por WhatsApp. El 85% restante se abona directamente en la barbería.',
  zoomMeetingUrl: '',
};

const DEFAULT_HALF_HOUR_BARBER_HOURS = [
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

export const DEFAULT_BARBERSHOP: Barbershop = {
  shopId: DEFAULT_SHOP_ID,
  name: DEFAULT_CLINIC_SETTINGS.clinicName,
  slug: 'barbershopstyle',
  tagline: DEFAULT_CLINIC_SETTINGS.tagline,
  address: DEFAULT_CLINIC_SETTINGS.address,
  city: DEFAULT_CLINIC_SETTINGS.city,
  openingHours: DEFAULT_CLINIC_SETTINGS.openingHours,
  receptionWhatsapp: DEFAULT_CLINIC_SETTINGS.receptionWhatsapp,
  whatsappDefaultMessage: DEFAULT_CLINIC_SETTINGS.whatsappDefaultMessage,
  paymentInstructions: DEFAULT_CLINIC_SETTINGS.telemedicineInstructions,
  pixKey: 'pix@barbershopstyle.com',
  regionMode: 'auto',
  pricesBRL: {
    svc_corte_clasico: 55,
    svc_barba_ritual: 40,
    svc_combo_corte_barba: 85,
    svc_combo_vip: 120,
    svc_corte_infantil: 40,
    svc_cejas_acabado: 25,
  },
  pricesUSD: {
    svc_corte_clasico: 20,
    svc_barba_ritual: 15,
    svc_combo_corte_barba: 32,
    svc_combo_vip: 45,
    svc_corte_infantil: 14,
    svc_cejas_acabado: 10,
  },
  active: true,
};

export const DEFAULT_PROFESSIONALS: Professional[] = [
  {
    id: 'prof_mateo_vargas',
    shopId: DEFAULT_SHOP_ID,
    name: 'Mateo Vargas',
    specialty: 'Master Barber · Fade & Tijera',
    crm: 'SILLA-01',
    bio: 'Especialista en fades limpios, cortes estructurados a tijera y asesoría de imagen masculina con más de 9 años de experiencia.',
    avatarUrl: '/src/assets/images/barber_avatar_mateo_1797706711174.jpg',
    telemedicineEnabled: false,
    consultationDurationMin: 30,
    availableHours: DEFAULT_HALF_HOUR_BARBER_HOURS,
    active: true,
  },
  {
    id: 'prof_diego_morales',
    shopId: DEFAULT_SHOP_ID,
    name: 'Diego Morales',
    specialty: 'Fade Moderno & Texturizado',
    crm: 'SILLA-02',
    bio: 'Experto en skin fade, crop texturizado, diseño de líneas y acabados de precisión con máquina y navaja.',
    avatarUrl: '/src/assets/images/barber_avatar_diego_1797706712164.jpg',
    telemedicineEnabled: false,
    consultationDurationMin: 30,
    availableHours: DEFAULT_HALF_HOUR_BARBER_HOURS,
    active: true,
  },
  {
    id: 'prof_lucas_herrera',
    shopId: DEFAULT_SHOP_ID,
    name: 'Lucas Herrera',
    specialty: 'Barba Clásica & Ritual Navaja',
    crm: 'SILLA-03',
    bio: 'Maestro en afeitado tradicional con toalla caliente, perfilado de barba larga y cortes ejecutivos clásicos.',
    avatarUrl: '/src/assets/images/barber_avatar_lucas_1797706711743.jpg',
    telemedicineEnabled: false,
    consultationDurationMin: 30,
    availableHours: DEFAULT_HALF_HOUR_BARBER_HOURS,
    active: true,
  },
];
