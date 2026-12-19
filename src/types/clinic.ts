import type { Timestamp } from 'firebase/firestore';

export type Modality = 'presencial' | 'telemedicina';

export type AppointmentStatus =
  | 'scheduled'
  | 'triage_completed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type StaffRole = 'doctor' | 'admin';
export type TokenPurpose = 'access' | 'recovery';
export type RegionCode = 'BR' | 'VE';
export type RegionSettingMode = 'auto' | 'BR' | 'VE';
export type CurrencyCode = 'BRL' | 'USD';

export interface RegionalShopConfig {
  mode: RegionSettingMode;
  pricesBRL: Record<string, number>;
  pricesUSD: Record<string, number>;
  pixKey: string;
}

export interface Barbershop {
  shopId: string;
  name: string;
  slug: string;
  tagline: string;
  address: string;
  city: string;
  openingHours: string;
  receptionWhatsapp: string;
  whatsappDefaultMessage: string;
  paymentInstructions: string;
  pixKey: string;
  regionMode: RegionSettingMode;
  pricesBRL: Record<string, number>;
  pricesUSD: Record<string, number>;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BarbershopProfile {
  shopId: string;
  shopName: string;
  slug: string;
  tagline: string;
  address: string;
  city: string;
  openingHours: string;
  receptionWhatsapp: string;
  whatsappDefaultMessage: string;
  paymentInstructions: string;
  pixKey: string;
  regionMode: RegionSettingMode;
  pricesBRL: Record<string, number>;
  pricesUSD: Record<string, number>;
  active: boolean;
  barbers: Professional[];
}

export interface ClientProfile {
  uid: string;
  preferredShopId: string;
  adheredShopIds: string[];
  updatedAt?: Timestamp;
}

export const DEPOSIT_PERCENTAGE = 0.15;
export const BALANCE_PERCENTAGE = 0.85;

export interface BarberService {
  id: string;
  name: string;
  category: 'corte' | 'barba' | 'combo' | 'acabado';
  description: string;
  durationMin: number;
  price: number;
}

export interface ServicePaymentBreakdown {
  serviceId: string;
  serviceName: string;
  durationMin: number;
  slotsRequired: 1 | 2;
  totalPrice: number;
  deposit15: number;
  balance85: number;
  currency: CurrencyCode;
  paymentReference: string;
  paymentMethod: string;
  shopName: string;
  shopId: string;
}

export const LIMITS = {
  clinicName: 100,
  tagline: 180,
  address: 180,
  city: 80,
  openingHours: 120,
  whatsapp: 20,
  whatsappMsg: 300,
  telemedicineInstructions: 500,
  personName: 100,
  specialty: 80,
  crm: 30,
  bio: 400,
  avatarUrl: 300,
  maxHours: 16,
  email: 120,
  chiefComplaint: 500,
  symptomDuration: 80,
  allergies: 300,
  medications: 300,
  comorbidities: 300,
  bloodPressure: 30,
  temperature: 20,
  additionalNotes: 600,
  diagnosis: 300,
  clinicalNotes: 2000,
  prescriptionSummary: 1000,
  blockReason: 120,
  keyLabel: 80,
  zoomUrl: 200,
} as const;

export const REGEX = {
  whatsapp: /^[0-9+()\-\s]+$/,
  dateIso: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  timeHm: /^[0-9]{2}:[0-9]{2}$/,
  docId: /^[a-zA-Z0-9_-]+$/,
  protocol: /^[A-Z0-9-]+$/,
} as const;

export interface ClinicSettings {
  clinicName: string;
  tagline: string;
  address: string;
  city: string;
  openingHours: string;
  receptionWhatsapp: string;
  whatsappDefaultMessage: string;
  /** Stores payment/deposit instructions for the 15% confirmation fee (keeps Firestore schema intact) */
  telemedicineInstructions: string;
  zoomMeetingUrl?: string;
  updatedAt?: Timestamp;
}

export interface Professional {
  id: string;
  shopId?: string;
  name: string;
  specialty: string;
  /** Barber chair / license code (e.g. SILLA-01) */
  crm: string;
  bio: string;
  avatarUrl: string;
  telemedicineEnabled: boolean;
  consultationDurationMin: number;
  availableHours: string[];
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AccessKeyRecord {
  id: string;
  label: string;
  keyHint: string;
  allowedEmail: string;
  role: StaffRole;
  tokenPurpose?: TokenPurpose;
  professionalId: string;
  shopId?: string;
  active: boolean;
  singleUse?: boolean;
  expiresAt?: Timestamp;
  usedByUid?: string;
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StaffMember {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  professionalId: string;
  shopId?: string;
  accessKeyHash: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BookedSlot {
  id: string;
  shopId?: string;
  professionalId: string;
  date: string;
  time: string;
  patientUid: string;
  appointmentId: string;
  status: 'reserved' | 'cancelled' | 'blocked';
  blockReason?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/**
 * Persists Barbershopstyle service metadata, 15% deposit / 85% balance breakdown,
 * payment proof reference, and client style notes while keeping firestore.rules 100% intact.
 */
export interface TriageData {
  chiefComplaint: string;
  symptomDuration: string;
  painLevel: number;
  allergies: string;
  medications: string;
  comorbidities: string;
  bloodPressure: string;
  temperature: string;
  additionalNotes: string;
  consentAccepted: boolean;
}

export interface Appointment {
  id: string;
  shopId?: string;
  protocol: string;
  patientUid: string;
  patientName: string;
  patientEmail: string;
  patientWhatsapp: string;
  patientBirthDate: string;
  professionalId: string;
  professionalName: string;
  /** Selected service name (e.g., Corte Clásico, Combo Corte + Barba) */
  specialty: string;
  date: string;
  time: string;
  modality: Modality;
  status: AppointmentStatus;
  triageCompleted: boolean;
  triage: TriageData;
  /** Barber payment validation note / reference */
  diagnosis?: string;
  /** Barber style & chair notes */
  clinicalNotes: string;
  /** Final payment settlement note (85% in-shop) */
  prescriptionSummary: string;
  whatsappSessionStartedAt: string;
  reminderSentAt?: string;
  zoomMeetingUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TokenRequestStatus = 'pending' | 'issued' | 'dismissed';

export interface TokenRequest {
  id: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  purpose: TokenPurpose;
  note: string;
  shopId?: string;
  shopName?: string;
  targetAdminEmail: string;
  status: TokenRequestStatus;
  emailDelivered: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const EMPTY_TRIAGE: TriageData = {
  chiefComplaint: '',
  symptomDuration: '',
  painLevel: 0,
  allergies: '',
  medications: '',
  comorbidities: '',
  bloodPressure: '',
  temperature: '',
  additionalNotes: '',
  consentAccepted: true,
};

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Pendiente de pago (15%)',
  triage_completed: 'Pendiente de pago (15%)',
  in_progress: 'Confirmada',
  completed: 'Completada',
  cancelled: 'Cancelada',
};

export const MODALITY_LABELS: Record<Modality, string> = {
  presencial: 'En barbería',
  telemedicina: 'En barbería',
};

export function isAppointmentPendingPayment(status: AppointmentStatus): boolean {
  return status === 'scheduled' || status === 'triage_completed';
}

export function isAppointmentConfirmed(status: AppointmentStatus): boolean {
  return status === 'in_progress' || status === 'completed';
}

export function isAppointmentNoShow(appointment: Pick<Appointment, 'status' | 'diagnosis'>): boolean {
  return (
    appointment.status === 'cancelled' &&
    Boolean(appointment.diagnosis && appointment.diagnosis.includes('[NO_SHOW]'))
  );
}

export function isAttendanceConfirmed(
  appointment: Pick<Appointment, 'whatsappSessionStartedAt'>,
): boolean {
  return Boolean(
    appointment.whatsappSessionStartedAt &&
      appointment.whatsappSessionStartedAt.startsWith('CONFIRMED|'),
  );
}

export function getAttendanceConfirmedAt(
  appointment: Pick<Appointment, 'whatsappSessionStartedAt'>,
): string {
  if (!isAttendanceConfirmed(appointment)) return '';
  return appointment.whatsappSessionStartedAt.slice('CONFIRMED|'.length);
}
