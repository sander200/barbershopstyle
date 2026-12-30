import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

export function resolveApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return '';
}

export function resolvePublicAppOrigin(): string {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return window.location.origin.replace(/\/+$/, '');
    }
    if (import.meta.env.DEV) {
      return window.location.origin.replace(/\/+$/, '');
    }
  }
  return '';
}

async function buildApiHeaders(user?: User | null): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const targetUser = user || auth.currentUser;
  if (targetUser) {
    try {
      const token = await targetUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without token if unavailable
    }
  }
  return headers;
}
import {
  BARBER_SERVICES,
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_BARBERSHOP,
  DEFAULT_CLINIC_SETTINGS,
  DEFAULT_PROFESSIONALS,
  DEFAULT_SHOP_ID,
} from '../data/defaults';
import {
  LIMITS,
  type AccessKeyRecord,
  type Appointment,
  type AppointmentStatus,
  type BarberService,
  type Barbershop,
  type BookedSlot,
  type ClientProfile,
  type ClinicSettings,
  type Modality,
  type Professional,
  type RegionSettingMode,
  type StaffMember,
  type StaffRole,
  type TokenPurpose,
  type TokenRequest,
  type TokenRequestStatus,
} from '../types/clinic';
import {
  buildServiceTriagePayload,
  extractServicePricing,
  formatCurrency,
  formatSlotRangeLabel,
  generateProtocol,
  getOccupiedSlotsForTime,
  getRequiredSlotsCount,
  getTodayIso,
  makeSlotDocId,
  maskAccessKey,
  normalizeShopSlug,
  PERSISTED_HALF_HOUR_SLOTS,
  sanitizeText,
  sanitizeTriage,
  sanitizeWhatsappDisplay,
  sha256Hex,
} from '../utils/crypto';
import {
  DEFAULT_PRICES_BRL,
  DEFAULT_PRICES_USD,
  encodeRegionalConfig,
  SERVICE_ORDER_IDS,
} from '../utils/i18n';

function sanitizePriceTable(
  raw: Record<string, number> | undefined,
  fallback: Record<string, number>,
  maxAllowed: number,
): Record<string, number> {
  const clean: Record<string, number> = {};
  for (const id of SERVICE_ORDER_IDS) {
    const val = Number(raw?.[id]);
    clean[id] =
      Number.isFinite(val) && val > 0 && val <= maxAllowed
        ? Math.round(val * 100) / 100
        : fallback[id];
  }
  return clean;
}

export async function fetchActiveBarbershops(): Promise<Barbershop[]> {
  const path = 'barbershops';
  try {
    const q = query(collection(db, path), where('active', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Barbershop),
      shopId: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAllBarbershops(): Promise<Barbershop[]> {
  const path = 'barbershops';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Barbershop),
      shopId: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchBarbershopById(shopId: string): Promise<Barbershop | null> {
  const safeId = sanitizeText(shopId || DEFAULT_SHOP_ID, 128);
  const path = `barbershops/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'barbershops', safeId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Barbershop), shopId: snap.id };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createBarbershop(
  input: Omit<Barbershop, 'shopId' | 'slug' | 'createdAt' | 'updatedAt'> & { shopId?: string },
): Promise<Barbershop> {
  const slug = normalizeShopSlug(input.name);
  const shopId =
    input.shopId?.trim() ||
    `shop_${slug.replace(/-/g, '_').slice(0, 32)}_${Date.now().toString(36)}`;
  const path = `barbershops/${shopId}`;
  const regionMode: RegionSettingMode =
    input.regionMode === 'BR' || input.regionMode === 'VE' || input.regionMode === 'auto'
      ? input.regionMode
      : 'auto';

  const payload = {
    shopId,
    name: sanitizeText(input.name, LIMITS.clinicName),
    slug: slug.slice(0, 80),
    tagline: sanitizeText(input.tagline || DEFAULT_BARBERSHOP.tagline, LIMITS.tagline),
    address: sanitizeText(input.address || DEFAULT_BARBERSHOP.address, LIMITS.address),
    city: sanitizeText(input.city || DEFAULT_BARBERSHOP.city, LIMITS.city),
    openingHours: sanitizeText(input.openingHours || DEFAULT_BARBERSHOP.openingHours, LIMITS.openingHours),
    receptionWhatsapp: sanitizeWhatsappDisplay(
      input.receptionWhatsapp || DEFAULT_BARBERSHOP.receptionWhatsapp,
    ),
    whatsappDefaultMessage: sanitizeText(
      input.whatsappDefaultMessage || DEFAULT_BARBERSHOP.whatsappDefaultMessage,
      LIMITS.whatsappMsg,
    ),
    paymentInstructions: sanitizeText(
      input.paymentInstructions || DEFAULT_BARBERSHOP.paymentInstructions,
      LIMITS.telemedicineInstructions,
    ),
    pixKey: sanitizeText(input.pixKey || '', 120),
    regionMode,
    pricesBRL: sanitizePriceTable(input.pricesBRL, DEFAULT_PRICES_BRL, 100000),
    pricesUSD: sanitizePriceTable(input.pricesUSD, DEFAULT_PRICES_USD, 10000),
    active: input.active !== false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'barbershops', shopId), payload);
    return {
      ...payload,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveBarbershop(
  shop: Barbershop,
  options?: { allowActiveUpdate?: boolean },
): Promise<void> {
  const safeId = sanitizeText(shop.shopId || DEFAULT_SHOP_ID, 128);
  const path = `barbershops/${safeId}`;
  const regionMode: RegionSettingMode =
    shop.regionMode === 'BR' || shop.regionMode === 'VE' || shop.regionMode === 'auto'
      ? shop.regionMode
      : 'auto';

  const cleanPricesBRL = sanitizePriceTable(shop.pricesBRL, DEFAULT_PRICES_BRL, 100000);
  const cleanPricesUSD = sanitizePriceTable(shop.pricesUSD, DEFAULT_PRICES_USD, 10000);
  const cleanName = sanitizeText(shop.name, LIMITS.clinicName);
  const cleanPix = sanitizeText(shop.pixKey || '', 120);

  const updates: Record<string, unknown> = {
    name: cleanName,
    slug: normalizeShopSlug(shop.slug || cleanName).slice(0, 80),
    tagline: sanitizeText(shop.tagline, LIMITS.tagline),
    address: sanitizeText(shop.address, LIMITS.address),
    city: sanitizeText(shop.city, LIMITS.city),
    openingHours: sanitizeText(shop.openingHours, LIMITS.openingHours),
    receptionWhatsapp: sanitizeWhatsappDisplay(shop.receptionWhatsapp),
    whatsappDefaultMessage: sanitizeText(shop.whatsappDefaultMessage, LIMITS.whatsappMsg),
    paymentInstructions: sanitizeText(shop.paymentInstructions, LIMITS.telemedicineInstructions),
    pixKey: cleanPix,
    regionMode,
    pricesBRL: cleanPricesBRL,
    pricesUSD: cleanPricesUSD,
    updatedAt: serverTimestamp(),
  };

  if (options?.allowActiveUpdate) {
    updates.active = Boolean(shop.active);
  }

  try {
    const ref = doc(db, 'barbershops', safeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, updates);
    } else {
      await setDoc(ref, {
        shopId: safeId,
        active: true,
        ...updates,
        createdAt: serverTimestamp(),
      });
    }

    // Keep legacy clinicSettings/default synchronized when updating the default barbershop
    if (safeId === DEFAULT_SHOP_ID) {
      await saveClinicSettings({
        clinicName: cleanName,
        tagline: String(updates.tagline),
        address: String(updates.address),
        city: String(updates.city),
        openingHours: String(updates.openingHours),
        receptionWhatsapp: String(updates.receptionWhatsapp),
        whatsappDefaultMessage: String(updates.whatsappDefaultMessage),
        telemedicineInstructions: String(updates.paymentInstructions),
        zoomMeetingUrl: encodeRegionalConfig({
          mode: regionMode,
          pricesBRL: cleanPricesBRL,
          pricesUSD: cleanPricesUSD,
          pixKey: cleanPix,
        }),
      }).catch(() => null);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleBarbershopActive(shopId: string, active: boolean): Promise<void> {
  const path = `barbershops/${shopId}`;
  try {
    await updateDoc(doc(db, 'barbershops', shopId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBarbershop(shopId: string): Promise<void> {
  if (shopId === DEFAULT_SHOP_ID) return;
  const path = `barbershops/${shopId}`;
  try {
    await deleteDoc(doc(db, 'barbershops', shopId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchClientProfile(uid: string): Promise<ClientProfile | null> {
  const path = `clientProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'clientProfiles', uid));
    if (!snap.exists()) return null;
    return snap.data() as ClientProfile;
  } catch {
    return null;
  }
}

export async function saveClientProfile(
  uid: string,
  preferredShopId: string,
  adheredShopIds: string[],
): Promise<void> {
  const cleanIds = Array.from(
    new Set(
      adheredShopIds
        .map((id) => sanitizeText(id, 128))
        .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id)),
    ),
  ).slice(0, 30);
  const safePreferred = /^[a-zA-Z0-9_-]+$/.test(preferredShopId)
    ? preferredShopId
    : DEFAULT_SHOP_ID;

  try {
    await setDoc(doc(db, 'clientProfiles', uid), {
      uid,
      preferredShopId: safePreferred,
      adheredShopIds: cleanIds.includes(safePreferred)
        ? cleanIds
        : [...cleanIds.slice(0, 29), safePreferred],
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback to localStorage
  }
}

export async function fetchClinicSettings(): Promise<ClinicSettings | null> {
  const path = 'clinicSettings/default';
  try {
    const snap = await getDoc(doc(db, 'clinicSettings', 'default'));
    if (!snap.exists()) return null;
    return snap.data() as ClinicSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveClinicSettings(settings: ClinicSettings): Promise<void> {
  const path = 'clinicSettings/default';
  const payload = {
    clinicName: sanitizeText(settings.clinicName, LIMITS.clinicName),
    tagline: sanitizeText(settings.tagline, LIMITS.tagline),
    address: sanitizeText(settings.address, LIMITS.address),
    city: sanitizeText(settings.city, LIMITS.city),
    openingHours: sanitizeText(settings.openingHours, LIMITS.openingHours),
    receptionWhatsapp: sanitizeWhatsappDisplay(settings.receptionWhatsapp),
    whatsappDefaultMessage: sanitizeText(settings.whatsappDefaultMessage, LIMITS.whatsappMsg),
    telemedicineInstructions: sanitizeText(
      settings.telemedicineInstructions,
      LIMITS.telemedicineInstructions,
    ),
    zoomMeetingUrl: sanitizeText(settings.zoomMeetingUrl || '', LIMITS.zoomUrl),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'clinicSettings', 'default'), payload, { merge: false });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchActiveProfessionals(shopId?: string): Promise<Professional[]> {
  const path = 'professionals';
  try {
    const q = shopId
      ? query(
          collection(db, path),
          where('active', '==', true),
          where('shopId', '==', shopId),
          limit(30),
        )
      : query(collection(db, path), where('active', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      shopId: DEFAULT_SHOP_ID,
      ...(d.data() as Omit<Professional, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAllProfessionals(shopId?: string): Promise<Professional[]> {
  const path = 'professionals';
  try {
    const q =
      shopId && shopId !== '*'
        ? query(collection(db, path), where('shopId', '==', shopId), limit(50))
        : query(collection(db, path), limit(80));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      shopId: DEFAULT_SHOP_ID,
      ...(d.data() as Omit<Professional, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createProfessional(
  input: Omit<Professional, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<Professional> {
  const slugBase = input.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
  const id = `prof_${slugBase || 'barber'}_${Date.now().toString(36)}`;
  const path = `professionals/${id}`;

  const cleanHours = input.availableHours
    .map((h) => h.trim())
    .filter((h) => /^[0-9]{2}:[0-9]{2}$/.test(h))
    .slice(0, LIMITS.maxHours);

  const safeHours = cleanHours.length > 0 ? cleanHours : PERSISTED_HALF_HOUR_SLOTS;
  const shopId = sanitizeText(input.shopId || DEFAULT_SHOP_ID, 128) || DEFAULT_SHOP_ID;

  const payload = {
    shopId,
    name: sanitizeText(input.name, LIMITS.personName),
    specialty: sanitizeText(input.specialty, LIMITS.specialty),
    crm: sanitizeText(input.crm || 'SILLA-04', LIMITS.crm),
    bio: sanitizeText(input.bio, LIMITS.bio),
    avatarUrl: sanitizeText(input.avatarUrl, LIMITS.avatarUrl),
    telemedicineEnabled: false,
    consultationDurationMin: Math.max(
      15,
      Math.min(120, Math.round(input.consultationDurationMin || 30)),
    ),
    availableHours: safeHours,
    active: Boolean(input.active),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'professionals', id), payload);
    return { id, ...input, shopId, telemedicineEnabled: false, availableHours: safeHours };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleProfessionalActive(
  professional: Professional,
  active: boolean,
): Promise<void> {
  const path = `professionals/${professional.id}`;
  try {
    await updateDoc(doc(db, 'professionals', professional.id), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProfessional(professionalId: string): Promise<void> {
  const path = `professionals/${professionalId}`;
  try {
    await deleteDoc(doc(db, 'professionals', professionalId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Initializes Barbershopstyle settings, default barbers, and Master Admin staff profile
 * strictly when invoked by the verified Master Admin (zero hardcoded keys in frontend).
 */
export async function ensureClinicInitializedForAdmin(user: User): Promise<boolean> {
  if (!user.emailVerified || user.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL) {
    return false;
  }

  const settingsRef = doc(db, 'clinicSettings', 'default');
  const defaultShopRef = doc(db, 'barbershops', DEFAULT_SHOP_ID);
  const masterStaffRef = doc(db, 'staffMembers', user.uid);
  try {
    const [existingSettings, existingDefaultShop, existingMaster] = await Promise.all([
      getDoc(settingsRef),
      getDoc(defaultShopRef),
      getDoc(masterStaffRef),
    ]);
    if (existingSettings.exists() && existingDefaultShop.exists() && existingMaster.exists()) {
      return false;
    }

    const batch = writeBatch(db);
    if (!existingSettings.exists()) {
      batch.set(settingsRef, {
        ...DEFAULT_CLINIC_SETTINGS,
        updatedAt: serverTimestamp(),
      });

      if (IS_DEMO_MODE) {
        for (const prof of DEFAULT_PROFESSIONALS) {
          const { id, ...rest } = prof;
          batch.set(doc(db, 'professionals', id), {
            ...rest,
            shopId: rest.shopId || DEFAULT_SHOP_ID,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    if (!existingDefaultShop.exists()) {
      const baseSettings = existingSettings.exists()
        ? (existingSettings.data() as ClinicSettings)
        : DEFAULT_CLINIC_SETTINGS;
      batch.set(defaultShopRef, {
        ...DEFAULT_BARBERSHOP,
        shopId: DEFAULT_SHOP_ID,
        name: sanitizeText(baseSettings.clinicName || DEFAULT_BARBERSHOP.name, LIMITS.clinicName),
        slug: normalizeShopSlug(baseSettings.clinicName || DEFAULT_BARBERSHOP.name).slice(0, 80),
        tagline: sanitizeText(baseSettings.tagline || DEFAULT_BARBERSHOP.tagline, LIMITS.tagline),
        address: sanitizeText(baseSettings.address || DEFAULT_BARBERSHOP.address, LIMITS.address),
        city: sanitizeText(baseSettings.city || DEFAULT_BARBERSHOP.city, LIMITS.city),
        openingHours: sanitizeText(
          baseSettings.openingHours || DEFAULT_BARBERSHOP.openingHours,
          LIMITS.openingHours,
        ),
        receptionWhatsapp: sanitizeWhatsappDisplay(
          baseSettings.receptionWhatsapp || DEFAULT_BARBERSHOP.receptionWhatsapp,
        ),
        whatsappDefaultMessage: sanitizeText(
          baseSettings.whatsappDefaultMessage || DEFAULT_BARBERSHOP.whatsappDefaultMessage,
          LIMITS.whatsappMsg,
        ),
        paymentInstructions: sanitizeText(
          baseSettings.telemedicineInstructions || DEFAULT_BARBERSHOP.paymentInstructions,
          LIMITS.telemedicineInstructions,
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!existingMaster.exists()) {
      const randomMasterHash = await sha256Hex(`MASTER-${user.uid}-${Date.now()}`);
      batch.set(masterStaffRef, {
        uid: user.uid,
        email: BOOTSTRAP_ADMIN_EMAIL,
        displayName: sanitizeText(user.displayName || 'Administrador Master', LIMITS.personName),
        role: 'admin',
        professionalId: '',
        shopId: DEFAULT_SHOP_ID,
        accessKeyHash: randomMasterHash,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'clinicSettings/default');
  }
}

export async function fetchStaffMember(uid: string): Promise<StaffMember | null> {
  const path = `staffMembers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'staffMembers', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as StaffMember;
    return data.active ? data : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export interface ProfessionalLoginResult {
  success: boolean;
  member?: StaffMember;
  error?: string;
}

/**
 * Validates barber/admin email + access key against hashed Firestore accessKeys (SHA-256)
 * and registers/retrieves the verified StaffMember record.
 */
export async function verifyProfessionalEmailAndKey(
  user: User,
  enteredEmail: string,
  enteredKey: string,
): Promise<ProfessionalLoginResult> {
  const normalizedEntered = enteredEmail.trim().toLowerCase();
  const normalizedUserEmail = (user.email || '').trim().toLowerCase();

  if (!user.emailVerified || !normalizedUserEmail) {
    return {
      success: false,
      error: 'Tu cuenta debe tener un correo verificado para acceder al panel de barbería.',
    };
  }

  if (normalizedEntered !== normalizedUserEmail) {
    return {
      success: false,
      error: `El correo ingresado (${normalizedEntered}) no coincide con la cuenta autenticada (${normalizedUserEmail}).`,
    };
  }

  const trimmedKey = enteredKey.trim();
  if (trimmedKey.length < 4) {
    return {
      success: false,
      error: 'Ingresa una clave token válida emitida por el administrador.',
    };
  }

  const isBootstrappedOwner = normalizedUserEmail === BOOTSTRAP_ADMIN_EMAIL;
  if (isBootstrappedOwner) {
    await ensureClinicInitializedForAdmin(user);
  }

  const keyHash = await sha256Hex(trimmedKey);

  let keyData: AccessKeyRecord | null = null;
  try {
    const keySnap = await getDoc(doc(db, 'accessKeys', keyHash));
    if (keySnap.exists()) {
      keyData = { id: keySnap.id, ...(keySnap.data() as Omit<AccessKeyRecord, 'id'>) };
    }
  } catch {
    keyData = null;
  }

  if (!keyData || !keyData.active) {
    return {
      success: false,
      error: 'Clave token inválida, revocada o no autorizada para este correo.',
    };
  }

  if (keyData.expiresAt && keyData.expiresAt.toMillis() <= Date.now()) {
    return {
      success: false,
      error: 'Esta clave token SHA-256 ha expirado. Solicita una nueva al Administrador.',
    };
  }

  if (keyData.allowedEmail !== '*' && keyData.allowedEmail.toLowerCase() !== normalizedUserEmail) {
    return {
      success: false,
      error: 'Esta clave token está vinculada a otro correo profesional.',
    };
  }

  const staffRef = doc(db, 'staffMembers', user.uid);
  const staffPath = `staffMembers/${user.uid}`;

  try {
    const existingStaff = await getDoc(staffRef);
    if (existingStaff.exists()) {
      const staff = existingStaff.data() as StaffMember;
      if (!staff.active) {
        return {
          success: false,
          error: 'Tu acceso profesional fue desactivado por la administración.',
        };
      }
      if (keyData.singleUse) {
        await updateDoc(doc(db, 'accessKeys', keyHash), {
          active: false,
          usedByUid: user.uid,
          updatedAt: serverTimestamp(),
        }).catch(() => null);
      }
      return { success: true, member: staff };
    }

    const assignedRole: StaffRole = isBootstrappedOwner
      ? 'admin'
      : keyData.role === 'admin'
        ? 'admin'
        : 'doctor';
    const assignedShopId = sanitizeText(keyData.shopId || DEFAULT_SHOP_ID, 128) || DEFAULT_SHOP_ID;
    const newStaff: Omit<StaffMember, 'createdAt' | 'updatedAt'> = {
      uid: user.uid,
      email: normalizedUserEmail,
      displayName: sanitizeText(
        user.displayName || normalizedUserEmail.split('@')[0],
        LIMITS.personName,
      ),
      role: assignedRole,
      professionalId: keyData.professionalId || '',
      shopId: assignedShopId,
      accessKeyHash: keyHash,
      active: true,
    };

    const batch = writeBatch(db);
    batch.set(staffRef, {
      ...newStaff,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (keyData.singleUse) {
      batch.update(doc(db, 'accessKeys', keyHash), {
        active: false,
        usedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    return { success: true, member: newStaff as StaffMember };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, staffPath);
  }
}

export async function fetchAccessKeys(): Promise<AccessKeyRecord[]> {
  const path = 'accessKeys';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AccessKeyRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface AuthActionResult {
  success: boolean;
  user?: User;
  message?: string;
  needsConsoleProvider?: boolean;
}

function mapAuthError(err: unknown): { message: string; needsConsoleProvider?: boolean } {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return {
        message:
          'El método Correo y Contraseña aún debe activarse en Firebase Console (Authentication → Sign-in method). Mientras tanto, puedes ingresar con Google.',
        needsConsoleProvider: true,
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        message: 'Correo o contraseña incorrectos. Verifica tus datos o restablece tu contraseña.',
      };
    case 'auth/email-already-in-use':
      return {
        message: 'Este correo ya tiene una cuenta registrada. Inicia sesión o restablece tu contraseña.',
      };
    case 'auth/weak-password':
      return { message: 'La contraseña debe tener al menos 6 caracteres.' };
    case 'auth/invalid-email':
      return { message: 'Ingresa una dirección de correo electrónico válida.' };
    case 'auth/too-many-requests':
      return { message: 'Demasiados intentos recientes. Espera unos minutos e inténtalo de nuevo.' };
    default:
      return { message: 'No fue posible completar la autenticación. Inténtalo de nuevo.' };
  }
}

export async function signInPatientWithEmail(
  email: string,
  password: string,
): Promise<AuthActionResult> {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    return { success: true, user: cred.user };
  } catch (err) {
    const mapped = mapAuthError(err);
    return {
      success: false,
      message: mapped.message,
      needsConsoleProvider: mapped.needsConsoleProvider,
    };
  }
}

export async function registerPatientWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthActionResult> {
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    const cleanName = sanitizeText(name, LIMITS.personName);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email is best-effort
    }
    return {
      success: true,
      user: cred.user,
      message: 'Cuenta creada con éxito. Enviamos una confirmación a tu correo electrónico.',
    };
  } catch (err) {
    const mapped = mapAuthError(err);
    return {
      success: false,
      message: mapped.message,
      needsConsoleProvider: mapped.needsConsoleProvider,
    };
  }
}

export async function sendPatientPasswordResetEmail(email: string): Promise<AuthActionResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      success: false,
      message: 'Ingresa un correo electrónico válido para el restablecimiento.',
    };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      success: true,
      message: `Enviamos el correo de restablecimiento a ${cleanEmail}. Copia la contraseña segura generada por el sistema para definir tu nueva clave.`,
    };
  } catch (err) {
    const mapped = mapAuthError(err);
    return {
      success: false,
      message: mapped.message,
      needsConsoleProvider: mapped.needsConsoleProvider,
    };
  }
}

export async function redeemProfessionalRecoveryToken(
  user: User,
  enteredEmail: string,
  rawToken: string,
): Promise<ProfessionalLoginResult & { hashHex?: string }> {
  const normalizedEntered = enteredEmail.trim().toLowerCase();
  const normalizedUserEmail = (user.email || '').trim().toLowerCase();

  if (!user.emailVerified || !normalizedUserEmail) {
    return {
      success: false,
      error: 'La cuenta autenticada debe tener el correo verificado para validar el token SHA-256.',
    };
  }
  if (normalizedEntered !== normalizedUserEmail) {
    return {
      success: false,
      error: `El correo ingresado (${normalizedEntered}) no coincide con la cuenta autenticada (${normalizedUserEmail}).`,
    };
  }
  if (rawToken.trim().length < 6) {
    return {
      success: false,
      error: 'Ingresa la clave token completa generada por el administrador de la aplicación.',
    };
  }

  const keyHash = await sha256Hex(rawToken);
  let keyData: AccessKeyRecord | null = null;
  try {
    const keySnap = await getDoc(doc(db, 'accessKeys', keyHash));
    if (keySnap.exists()) {
      keyData = { id: keySnap.id, ...(keySnap.data() as Omit<AccessKeyRecord, 'id'>) };
    }
  } catch {
    keyData = null;
  }

  if (!keyData || !keyData.active) {
    return {
      success: false,
      error: 'Token inválido, revocado o no encontrado en el registro SHA-256 del administrador.',
    };
  }

  if (keyData.expiresAt && keyData.expiresAt.toMillis() <= Date.now()) {
    return {
      success: false,
      error: 'Este token SHA-256 ha expirado. Solicita uno nuevo al Administrador.',
    };
  }

  if (keyData.allowedEmail !== '*' && keyData.allowedEmail.toLowerCase() !== normalizedUserEmail) {
    return {
      success: false,
      error: 'Este token fue emitido por el administrador para otro correo profesional.',
    };
  }

  const staffRef = doc(db, 'staffMembers', user.uid);
  const staffPath = `staffMembers/${user.uid}`;
  try {
    const existingStaff = await getDoc(staffRef);
    if (existingStaff.exists()) {
      const current = existingStaff.data() as StaffMember;
      if (!current.active) {
        return {
          success: false,
          error: 'Tu acceso profesional fue desactivado por la administración.',
        };
      }
      const batch = writeBatch(db);
      batch.update(staffRef, {
        accessKeyHash: keyHash,
        updatedAt: serverTimestamp(),
      });
      if (keyData.singleUse) {
        batch.update(doc(db, 'accessKeys', keyHash), {
          active: false,
          usedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return {
        success: true,
        member: { ...current, accessKeyHash: keyHash, active: true },
        hashHex: keyHash,
      };
    }

    const isBootstrappedOwner = normalizedUserEmail === BOOTSTRAP_ADMIN_EMAIL;
    const assignedRole: StaffRole = isBootstrappedOwner
      ? 'admin'
      : keyData.role === 'admin'
        ? 'admin'
        : 'doctor';
    const assignedShopId = sanitizeText(keyData.shopId || DEFAULT_SHOP_ID, 128) || DEFAULT_SHOP_ID;
    const newStaff: Omit<StaffMember, 'createdAt' | 'updatedAt'> = {
      uid: user.uid,
      email: normalizedUserEmail,
      displayName: sanitizeText(
        user.displayName || normalizedUserEmail.split('@')[0],
        LIMITS.personName,
      ),
      role: assignedRole,
      professionalId: keyData.professionalId || '',
      shopId: assignedShopId,
      accessKeyHash: keyHash,
      active: true,
    };

    const batch = writeBatch(db);
    batch.set(staffRef, {
      ...newStaff,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (keyData.singleUse) {
      batch.update(doc(db, 'accessKeys', keyHash), {
        active: false,
        usedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { success: true, member: newStaff as StaffMember, hashHex: keyHash };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, staffPath);
  }
}

export async function createAccessKey(params: {
  rawKey: string;
  label: string;
  allowedEmail: string;
  role: StaffRole;
  tokenPurpose?: TokenPurpose;
  professionalId: string;
  shopId?: string;
  singleUse?: boolean;
  expiresInHours?: number | null;
  createdByUid: string;
}): Promise<AccessKeyRecord> {
  const hash = await sha256Hex(params.rawKey);
  const path = `accessKeys/${hash}`;
  const cleanEmail = sanitizeText(params.allowedEmail.trim().toLowerCase(), LIMITS.email);
  const purpose: TokenPurpose = params.tokenPurpose || 'access';
  const singleUse = Boolean(params.singleUse);
  const shopId = sanitizeText(params.shopId || DEFAULT_SHOP_ID, 128) || DEFAULT_SHOP_ID;
  const expiresAtTs =
    params.expiresInHours && params.expiresInHours > 0
      ? Timestamp.fromMillis(Date.now() + params.expiresInHours * 60 * 60 * 1000)
      : undefined;

  const record: Record<string, unknown> = {
    label: sanitizeText(params.label, LIMITS.keyLabel),
    keyHint: maskAccessKey(params.rawKey),
    allowedEmail: cleanEmail,
    role: params.role,
    tokenPurpose: purpose,
    professionalId: sanitizeText(params.professionalId, 128),
    shopId,
    active: true,
    singleUse,
    createdByUid: params.createdByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (expiresAtTs) {
    record.expiresAt = expiresAtTs;
  }

  try {
    await setDoc(doc(db, 'accessKeys', hash), record);
    return {
      id: hash,
      label: String(record.label),
      keyHint: String(record.keyHint),
      allowedEmail: cleanEmail,
      role: params.role,
      tokenPurpose: purpose,
      professionalId: String(record.professionalId),
      shopId,
      active: true,
      singleUse,
      expiresAt: expiresAtTs,
      createdByUid: params.createdByUid,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleAccessKeyActive(keyId: string, active: boolean): Promise<void> {
  const path = `accessKeys/${keyId}`;
  try {
    await updateDoc(doc(db, 'accessKeys', keyId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchStaffMembers(): Promise<StaffMember[]> {
  const path = 'staffMembers';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffMember);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleStaffMemberActive(uid: string, active: boolean): Promise<void> {
  const path = `staffMembers/${uid}`;
  try {
    await updateDoc(doc(db, 'staffMembers', uid), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStaffMember(uid: string): Promise<void> {
  const path = `staffMembers/${uid}`;
  try {
    await deleteDoc(doc(db, 'staffMembers', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchReservedSlotsForDate(
  professionalId: string,
  date: string,
): Promise<string[]> {
  const path = 'bookedSlots';
  try {
    const q = query(
      collection(db, path),
      where('professionalId', '==', professionalId),
      where('date', '==', date),
      where('status', 'in', ['reserved', 'blocked']),
      limit(48),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => (d.data() as BookedSlot).time);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeBlockedSlots(
  onData: (slots: BookedSlot[]) => void,
  onError?: (err: unknown) => void,
  shopId?: string,
): Unsubscribe {
  const path = 'bookedSlots';
  const q =
    shopId && shopId !== '*'
      ? query(
          collection(db, path),
          where('shopId', '==', shopId),
          where('status', '==', 'blocked'),
          limit(120),
        )
      : query(collection(db, path), where('status', '==', 'blocked'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          shopId: DEFAULT_SHOP_ID,
          ...(d.data() as Omit<BookedSlot, 'id'>),
        }))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    },
  );
}

export async function blockScheduleSlots(params: {
  staffUid: string;
  professionalId: string;
  shopId?: string;
  dates: string[];
  times: string[];
  reason: string;
}): Promise<{ blockedCount: number; skippedReserved: number }> {
  const cleanReason = sanitizeText(params.reason || 'Horario bloqueado', LIMITS.blockReason);
  const shopId = sanitizeText(params.shopId || DEFAULT_SHOP_ID, 128) || DEFAULT_SHOP_ID;
  let blockedCount = 0;
  let skippedReserved = 0;

  const candidates: { date: string; time: string; slotId: string }[] = [];
  for (const date of params.dates.slice(0, 14)) {
    for (const time of params.times.slice(0, 32)) {
      candidates.push({
        date,
        time,
        slotId: makeSlotDocId(params.professionalId, date, time),
      });
    }
  }

  const batch = writeBatch(db);
  for (const c of candidates) {
    const slotRef = doc(db, 'bookedSlots', c.slotId);
    let existingSlot: BookedSlot | null = null;
    try {
      const snap = await getDoc(slotRef);
      if (snap.exists()) {
        existingSlot = snap.data() as BookedSlot;
        if (existingSlot.status === 'reserved') {
          skippedReserved += 1;
          continue;
        }
      }
    } catch {
      // Proceed if not found
    }

    if (existingSlot) {
      batch.update(slotRef, {
        status: 'blocked' as const,
        blockReason: cleanReason,
        patientUid: params.staffUid,
        appointmentId: 'blocked',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(slotRef, {
        shopId,
        professionalId: params.professionalId,
        date: c.date,
        time: c.time,
        patientUid: params.staffUid,
        appointmentId: 'blocked',
        status: 'blocked' as const,
        blockReason: cleanReason,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    blockedCount += 1;
  }

  if (blockedCount > 0) {
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'bookedSlots');
    }
  }

  return { blockedCount, skippedReserved };
}

export async function unblockScheduleSlot(slotId: string): Promise<void> {
  const path = `bookedSlots/${slotId}`;
  try {
    await deleteDoc(doc(db, 'bookedSlots', slotId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface CreateBarberBookingInput {
  patientUid: string;
  patientName: string;
  patientEmail: string;
  patientWhatsapp: string;
  professional: Professional;
  service: BarberService;
  currency?: 'BRL' | 'USD';
  shopId?: string;
  shopName?: string;
  date: string;
  time: string;
  paymentMethod?: string;
  paymentReference?: string;
  clientNotes?: string;
}

/**
 * Atomically creates a new barbershop appointment + reserved slot(s) inside a Firestore transaction.
 * Combos automatically lock TWO consecutive 30-minute intervals in `bookedSlots`.
 * Every new appointment starts in `scheduled` / `triage_completed` ("Pendiente de pago (15%)")
 * until the barber validates the 15% confirmation payment from their dashboard.
 */
export async function createAppointmentAtomic(
  input: CreateBarberBookingInput,
): Promise<Appointment> {
  const slotsRequired = getRequiredSlotsCount(input.service);
  const occupiedTimes = getOccupiedSlotsForTime(input.time, slotsRequired);

  const appointmentId = `appt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const protocol = generateProtocol();

  const serviceTriage = buildServiceTriagePayload({
    service: input.service,
    currency: input.currency || 'USD',
    shopName: input.shopName,
    paymentMethod: input.paymentMethod,
    paymentReference: input.paymentReference,
    clientNotes: input.clientNotes,
  });

  // Always starts as Pendiente de pago (15%) ('scheduled' or 'triage_completed' if reference attached)
  const hasRef = Boolean(input.paymentReference && input.paymentReference.trim().length >= 3);
  const status: AppointmentStatus = hasRef ? 'triage_completed' : 'scheduled';
  const shopId =
    sanitizeText(input.professional.shopId || input.shopId || DEFAULT_SHOP_ID, 128) ||
    DEFAULT_SHOP_ID;

  const appointmentDoc = {
    shopId,
    protocol,
    patientUid: input.patientUid,
    patientName: sanitizeText(input.patientName, LIMITS.personName),
    patientEmail: sanitizeText(input.patientEmail.toLowerCase(), LIMITS.email),
    patientWhatsapp: sanitizeWhatsappDisplay(input.patientWhatsapp),
    patientBirthDate: '',
    professionalId: input.professional.id,
    professionalName: sanitizeText(input.professional.name, LIMITS.personName),
    specialty: sanitizeText(input.service.name, LIMITS.specialty),
    date: input.date,
    time: input.time,
    modality: 'presencial' as Modality,
    status,
    triageCompleted: hasRef,
    triage: serviceTriage,
    clinicalNotes: '',
    prescriptionSummary: '',
    whatsappSessionStartedAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const slotChecks: Array<{
        slotTime: string;
        slotRef: ReturnType<typeof doc>;
        exists: boolean;
      }> = [];

      // Read all required slots first (Firestore transactions require all reads before writes)
      for (const slotTime of occupiedTimes) {
        const slotId = makeSlotDocId(input.professional.id, input.date, slotTime);
        const slotRef = doc(db, 'bookedSlots', slotId);
        const slotSnap = await tx.get(slotRef);
        if (slotSnap.exists()) {
          const existingStatus = (slotSnap.data() as BookedSlot).status;
          if (existingStatus === 'reserved' || existingStatus === 'blocked') {
            throw new Error(
              existingStatus === 'blocked'
                ? `SLOT_BLOCKED|${slotTime}`
                : `SLOT_TAKEN|${slotTime}`,
            );
          }
        }
        slotChecks.push({ slotTime, slotRef, exists: slotSnap.exists() });
      }

      tx.set(doc(db, 'appointments', appointmentId), appointmentDoc);
      for (const check of slotChecks) {
        if (check.exists) {
          tx.update(check.slotRef, {
            shopId,
            patientUid: input.patientUid,
            appointmentId,
            status: 'reserved' as const,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(check.slotRef, {
            shopId,
            professionalId: input.professional.id,
            date: input.date,
            time: check.slotTime,
            patientUid: input.patientUid,
            appointmentId,
            status: 'reserved' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    return {
      id: appointmentId,
      ...appointmentDoc,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('SLOT_TAKEN|') || err.message.startsWith('SLOT_BLOCKED|'))) {
      const [code, slotTime] = err.message.split('|');
      throw new Error(
        code === 'SLOT_BLOCKED'
          ? slotsRequired === 2
            ? `El combo requiere 2 horarios seguidos (${occupiedTimes.join(' y ')}), pero ${slotTime} está bloqueado. Elige otro inicio.`
            : 'Este horario está bloqueado por el barbero. Elige otro horario disponible.'
          : slotsRequired === 2
            ? `El combo requiere 2 horarios seguidos (${occupiedTimes.join(' y ')}), pero ${slotTime} ya fue reservado. Elige otro inicio.`
            : 'Este horario acaba de ser reservado por otro cliente. Elige otro horario disponible.',
      );
    }
    handleFirestoreError(err, OperationType.CREATE, `appointments/${appointmentId}`);
  }
}

/**
 * Allows the client to submit their 15% confirmation payment reference / receipt code
 * without altering pricing or self-confirming the appointment (barber must still validate).
 */
export async function submitClientPaymentProof(
  appointment: Appointment,
  paymentReference: string,
  paymentMethod: string,
): Promise<void> {
  const path = `appointments/${appointment.id}`;
  const pricing = extractServicePricing(appointment);
  const nextTriage = sanitizeTriage({
    ...appointment.triage,
    chiefComplaint:
      appointment.triage.chiefComplaint && appointment.triage.chiefComplaint.length >= 3
        ? appointment.triage.chiefComplaint
        : `${pricing.serviceName} (${pricing.durationMin} min)`,
    medications: sanitizeText(paymentReference, LIMITS.medications),
    comorbidities: sanitizeText(paymentMethod, LIMITS.comorbidities),
    consentAccepted: true,
  });

  try {
    await updateDoc(doc(db, 'appointments', appointment.id), {
      triage: nextTriage,
      triageCompleted: true,
      status: 'triage_completed',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Barber validates the 15% confirmation deposit/receipt -> transitions appointment to Confirmada ('in_progress').
 */
export async function confirmAppointmentDeposit(
  appointment: Appointment,
  validationNote?: string,
  fallbackCurrency: 'BRL' | 'USD' = 'USD',
): Promise<void> {
  const path = `appointments/${appointment.id}`;
  const pricing = extractServicePricing(appointment, fallbackCurrency);
  const noteText = sanitizeText(
    validationNote?.trim() ||
      `15% (${formatCurrency(pricing.deposit15, pricing.currency)}) validado · ${new Date().toLocaleDateString(pricing.currency === 'BRL' ? 'pt-BR' : 'es-ES')}`,
    LIMITS.diagnosis,
  );
  try {
    await updateDoc(doc(db, 'appointments', appointment.id), {
      status: 'in_progress',
      diagnosis: noteText,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelAppointmentAtomic(appointment: Appointment): Promise<void> {
  const path = `appointments/${appointment.id}`;
  const pricing = extractServicePricing(appointment);
  const occupiedTimes = getOccupiedSlotsForTime(appointment.time, pricing.slotsRequired);
  try {
    await runTransaction(db, async (tx) => {
      const existingSlotRefs: ReturnType<typeof doc>[] = [];
      for (const slotTime of occupiedTimes) {
        const slotId = makeSlotDocId(appointment.professionalId, appointment.date, slotTime);
        const slotRef = doc(db, 'bookedSlots', slotId);
        const snap = await tx.get(slotRef);
        if (snap.exists() && (snap.data() as BookedSlot).appointmentId === appointment.id) {
          existingSlotRefs.push(slotRef);
        }
      }
      tx.update(doc(db, 'appointments', appointment.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      for (const ref of existingSlotRefs) {
        tx.delete(ref);
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Marks a confirmed booking as No-Show / Abandoned: the client forfeits the paid 15% reservation fee,
 * which is explicitly tracked in Administrative Revenue Control as "Valor pago de agendamiento abandonado".
 */
export async function markAppointmentNoShowAtomic(
  appointment: Appointment,
  fallbackCurrency: 'BRL' | 'USD' = 'USD',
  lang: 'pt-BR' | 'es-VE' = 'es-VE',
): Promise<void> {
  const path = `appointments/${appointment.id}`;
  const pricing = extractServicePricing(appointment, fallbackCurrency);
  const occupiedTimes = getOccupiedSlotsForTime(appointment.time, pricing.slotsRequired);
  const retainedLabel = formatCurrency(pricing.deposit15, pricing.currency);
  const diagnosisNote = sanitizeText(
    lang === 'pt-BR'
      ? `[NO_SHOW] Valor pago de agendamento abandonado (${retainedLabel} retido por não comparecimento)`
      : `[NO_SHOW] Valor pago de agendamiento abandonado (${retainedLabel} retenido por no comparecencia)`,
    LIMITS.diagnosis,
  );
  const settlementNote = sanitizeText(
    lang === 'pt-BR'
      ? `Agendamento abandonado · 15% (${retainedLabel}) retido em caixa`
      : `Agendamiento incumplido · 15% (${retainedLabel}) retenido en caja`,
    LIMITS.prescriptionSummary,
  );

  try {
    await runTransaction(db, async (tx) => {
      const existingSlotRefs: ReturnType<typeof doc>[] = [];
      for (const slotTime of occupiedTimes) {
        const slotId = makeSlotDocId(appointment.professionalId, appointment.date, slotTime);
        const slotRef = doc(db, 'bookedSlots', slotId);
        const snap = await tx.get(slotRef);
        if (snap.exists() && (snap.data() as BookedSlot).appointmentId === appointment.id) {
          existingSlotRefs.push(slotRef);
        }
      }
      tx.update(doc(db, 'appointments', appointment.id), {
        status: 'cancelled',
        diagnosis: diagnosisNote,
        prescriptionSummary: settlementNote,
        updatedAt: serverTimestamp(),
      });
      for (const ref of existingSlotRefs) {
        tx.delete(ref);
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Client confirms attendance (triggered from the 1-hour reminder banner or "Mis Citas").
 */
export async function confirmClientAttendance1h(appointment: Appointment): Promise<string> {
  const path = `appointments/${appointment.id}`;
  const stamp = `CONFIRMED|${new Date().toISOString()}`.slice(0, 40);
  try {
    await updateDoc(doc(db, 'appointments', appointment.id), {
      whatsappSessionStartedAt: stamp,
      updatedAt: serverTimestamp(),
    });
    return stamp;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rescheduleAppointmentAtomic(params: {
  appointment: Appointment;
  newDate: string;
  newTime: string;
}): Promise<void> {
  const { appointment, newDate, newTime } = params;
  const pricing = extractServicePricing(appointment);
  const oldTimes = getOccupiedSlotsForTime(appointment.time, pricing.slotsRequired);
  const newTimes = getOccupiedSlotsForTime(newTime, pricing.slotsRequired);

  const oldSlotIds = oldTimes.map((t) =>
    makeSlotDocId(appointment.professionalId, appointment.date, t),
  );
  const newSlotIds = newTimes.map((t) => makeSlotDocId(appointment.professionalId, newDate, t));
  const shopId = appointment.shopId || DEFAULT_SHOP_ID;

  try {
    await runTransaction(db, async (tx) => {
      const oldRefsToDelete: ReturnType<typeof doc>[] = [];
      for (const oldId of oldSlotIds) {
        if (newSlotIds.includes(oldId)) continue;
        const oldRef = doc(db, 'bookedSlots', oldId);
        const snap = await tx.get(oldRef);
        if (snap.exists() && (snap.data() as BookedSlot).appointmentId === appointment.id) {
          oldRefsToDelete.push(oldRef);
        }
      }

      const newSlotActions: Array<{
        slotRef: ReturnType<typeof doc>;
        time: string;
        exists: boolean;
      }> = [];
      for (let i = 0; i < newSlotIds.length; i += 1) {
        const slotId = newSlotIds[i];
        if (oldSlotIds.includes(slotId)) continue;
        const newSlotRef = doc(db, 'bookedSlots', slotId);
        const snap = await tx.get(newSlotRef);
        if (snap.exists()) {
          const st = (snap.data() as BookedSlot).status;
          if (st === 'reserved' || st === 'blocked') {
            throw new Error(
              st === 'blocked' ? `SLOT_BLOCKED|${newTimes[i]}` : `SLOT_TAKEN|${newTimes[i]}`,
            );
          }
        }
        newSlotActions.push({ slotRef: newSlotRef, time: newTimes[i], exists: snap.exists() });
      }

      tx.update(doc(db, 'appointments', appointment.id), {
        date: newDate,
        time: newTime,
        modality: 'presencial' as Modality,
        updatedAt: serverTimestamp(),
      });
      for (const ref of oldRefsToDelete) {
        tx.delete(ref);
      }
      for (const action of newSlotActions) {
        if (action.exists) {
          tx.update(action.slotRef, {
            shopId,
            patientUid: appointment.patientUid,
            appointmentId: appointment.id,
            status: 'reserved' as const,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(action.slotRef, {
            shopId,
            professionalId: appointment.professionalId,
            date: newDate,
            time: action.time,
            patientUid: appointment.patientUid,
            appointmentId: appointment.id,
            status: 'reserved' as const,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('SLOT_TAKEN|') || err.message.startsWith('SLOT_BLOCKED|'))) {
      const [code, timeLabel] = err.message.split('|');
      throw new Error(
        code === 'SLOT_BLOCKED'
          ? `El horario ${timeLabel} está bloqueado. Selecciona otro disponible.`
          : `El horario ${timeLabel} ya está reservado. Selecciona otro disponible.`,
      );
    }
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointment.id}`);
  }
}

export async function updateAppointmentBarberRecord(
  appointmentId: string,
  updates: {
    status: AppointmentStatus;
    paymentValidationNote?: string;
    barberNotes: string;
    settlementNote: string;
    whatsappSessionStartedAt: string;
    reminderSentAt?: string;
  },
): Promise<void> {
  const path = `appointments/${appointmentId}`;
  const payload: Record<string, unknown> = {
    status: updates.status,
    clinicalNotes: sanitizeText(updates.barberNotes, LIMITS.clinicalNotes),
    prescriptionSummary: sanitizeText(updates.settlementNote, LIMITS.prescriptionSummary),
    whatsappSessionStartedAt: sanitizeText(updates.whatsappSessionStartedAt, 40),
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.paymentValidationNote === 'string') {
    payload.diagnosis = sanitizeText(updates.paymentValidationNote, LIMITS.diagnosis);
  }
  if (typeof updates.reminderSentAt === 'string') {
    payload.reminderSentAt = sanitizeText(updates.reminderSentAt, 40);
  }
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markAppointmentReminderSent(appointmentId: string): Promise<string> {
  const iso = new Date().toISOString();
  const path = `appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      reminderSentAt: iso,
      updatedAt: serverTimestamp(),
    });
    return iso;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendAppointmentReminderEmail(params: {
  appointment: Appointment;
  shopName: string;
  dateLabel: string;
  customNote?: string;
  lang?: 'pt-BR' | 'es-VE';
  fallbackCurrency?: 'BRL' | 'USD';
}): Promise<{ delivered: boolean; provider: string; gmailUrl: string }> {
  const {
    appointment,
    shopName,
    dateLabel,
    customNote,
    lang = 'es-VE',
    fallbackCurrency = 'USD',
  } = params;
  const pricing = extractServicePricing(appointment, fallbackCurrency);
  const cur = pricing.currency;
  const isPt = lang === 'pt-BR';
  const slotRange = formatSlotRangeLabel(appointment.time, pricing.slotsRequired);
  const subject = isPt
    ? `[${shopName}] Lembrete 1h antes · Confirme sua presença (${dateLabel} ${appointment.time})`
    : `[${shopName}] Recordatorio 1h antes · Confirma tu asistencia (${dateLabel} ${appointment.time})`;
  const body = isPt
    ? [
        `Olá ${appointment.patientName},`,
        '',
        `Falta cerca de 1 hora para sua reserva na ${shopName}. Por favor, confirme sua presença:`,
        `• Serviço: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 blocos de 30 min' : ''})`,
        `• Barbeiro: ${appointment.professionalName}`,
        `• Data e horário: ${dateLabel} às ${slotRange}`,
        `• Código da reserva: ${appointment.protocol}`,
        `• Total: ${formatCurrency(pricing.totalPrice, cur)}`,
        `• Reserva de 15%: ${formatCurrency(pricing.deposit15, cur)}`,
        `• Saldo restante (85%) no local: ${formatCurrency(pricing.balance85, cur)}`,
        customNote?.trim() ? `\nObservações:\n${customNote.trim()}` : '',
        '',
        'Importante: o não comparecimento ao horário marcado implica a perda do valor de 15% pago pela reserva (agendamento abandonado).',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `Hola ${appointment.patientName},`,
        '',
        `Falta aproximadamente 1 hora para tu reserva en ${shopName}. Por favor, confirma tu asistencia:`,
        `• Servicio: ${pricing.serviceName} (${pricing.durationMin} min${pricing.slotsRequired === 2 ? ' · 2 bloques de 30 min' : ''})`,
        `• Barbero: ${appointment.professionalName}`,
        `• Fecha y horario: ${dateLabel} a las ${slotRange}`,
        `• Código de reserva: ${appointment.protocol}`,
        `• Total: ${formatCurrency(pricing.totalPrice, cur)}`,
        `• Reserva del 15%: ${formatCurrency(pricing.deposit15, cur)}`,
        `• Saldo restante (85%) en local: ${formatCurrency(pricing.balance85, cur)}`,
        customNote?.trim() ? `\nNotas:\n${customNote.trim()}` : '',
        '',
        'Importante: la no comparecencia al horario marcado implica la pérdida del valor del 15% pagado por reserva (agendamiento incumplido).',
      ]
        .filter(Boolean)
        .join('\n');

  const publicOrigin = resolvePublicAppOrigin();
  const confirmUrl = publicOrigin
    ? `${publicOrigin}/?confirm=${encodeURIComponent(appointment.id)}&protocol=${encodeURIComponent(appointment.protocol)}`
    : '';

  const gmailUrl = buildGmailComposeUrl(
    appointment.patientEmail,
    subject,
    confirmUrl ? `${body}\n\n${isPt ? 'Confirmar presença online' : 'Confirmar asistencia online'}: ${confirmUrl}` : body,
  );

  let delivered = false;
  let provider = 'none';
  try {
    const headers = await buildApiHeaders();
    const apiBase = resolveApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/send-appointment-reminder`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        appointmentId: appointment.id,
        patientName: appointment.patientName,
        patientEmail: appointment.patientEmail,
        professionalName: appointment.professionalName,
        serviceName: `${pricing.serviceName} (${pricing.durationMin} min)`,
        deposit15: formatCurrency(pricing.deposit15, cur),
        balance85: formatCurrency(pricing.balance85, cur),
        totalPrice: formatCurrency(pricing.totalPrice, cur),
        dateLabel,
        time: slotRange,
        protocol: appointment.protocol,
        clinicName: shopName,
        customNote: customNote || '',
        lang,
        confirmUrl,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { delivered?: boolean; provider?: string };
      delivered = Boolean(data.delivered);
      provider = data.provider || 'none';
    }
  } catch {
    delivered = false;
  }

  if (delivered && appointment.status !== 'completed' && appointment.status !== 'cancelled') {
    await markAppointmentReminderSent(appointment.id).catch(() => null);
  }

  return { delivered, provider, gmailUrl };
}

export function subscribePatientAppointments(
  patientUid: string,
  onData: (appointments: Appointment[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = 'appointments';
  const q = query(collection(db, path), where('patientUid', '==', patientUid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
        .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    },
  );
}

export function subscribeClinicAppointments(
  onData: (appointments: Appointment[]) => void,
  onError?: (err: unknown) => void,
  shopId?: string,
): Unsubscribe {
  const path = 'appointments';
  const q =
    shopId && shopId !== '*'
      ? query(collection(db, path), where('shopId', '==', shopId), limit(120))
      : query(collection(db, path), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          shopId: DEFAULT_SHOP_ID,
          ...(d.data() as Omit<Appointment, 'id'>),
        }))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    },
  );
}

/**
 * Explicitly user-triggered demo seeding for barbershop admin to preview populated schedule & 15% metrics.
 */
export async function seedSampleClinicAppointments(
  adminUser: User,
  professionals: Professional[],
  servicesCatalog: BarberService[] = BARBER_SERVICES,
  currency: 'BRL' | 'USD' = 'USD',
): Promise<number> {
  if (professionals.length === 0) return 0;
  const today = getTodayIso();
  const profA = professionals[0];
  const profB = professionals[1] || professionals[0];
  const profC = professionals[2] || professionals[0];
  const isBr = currency === 'BRL';

  const samples: { input: CreateBarberBookingInput; autoConfirm?: boolean }[] = [
    {
      input: {
        patientUid: adminUser.uid,
        patientName: isBr ? 'Gabriel Oliveira' : 'Sebastián Rojas',
        patientEmail: adminUser.email || 'cliente1@ejemplo.com',
        patientWhatsapp: isBr ? '+55 11 98765-4321' : '+58 412 345-6789',
        professional: profA,
        service: servicesCatalog[2] || BARBER_SERVICES[2],
        currency,
        date: today,
        time: '09:30',
        paymentMethod: isBr ? 'PIX' : 'Zelle',
        paymentReference: 'REF-884120',
        clientNotes: isBr
          ? 'Degradê médio na tesoura, barba alinhada natural.'
          : 'Fade medio con tijera arriba, barba perfilada natural.',
      },
      autoConfirm: true,
    },
    {
      input: {
        patientUid: adminUser.uid,
        patientName: isBr ? 'Rafael Santos' : 'Andrés Castillo',
        patientEmail: adminUser.email || 'cliente2@ejemplo.com',
        patientWhatsapp: isBr ? '+55 11 97654-3210' : '+58 414 890-1450',
        professional: profB,
        service: servicesCatalog[3] || BARBER_SERVICES[3],
        currency,
        date: today,
        time: '11:00',
        paymentMethod: isBr ? 'PIX' : 'Pago Móvil',
        paymentReference: 'PM-553019',
        clientNotes: isBr
          ? 'Toalha quente e acabamento clássico na navalha.'
          : 'Toalla caliente y acabado clásico a navaja.',
      },
      autoConfirm: false,
    },
    {
      input: {
        patientUid: adminUser.uid,
        patientName: isBr ? 'Thiago Costa' : 'Martín Delgado',
        patientEmail: adminUser.email || 'cliente3@ejemplo.com',
        patientWhatsapp: isBr ? '+55 11 96543-2109' : '+58 424 415-8020',
        professional: profC,
        service: servicesCatalog[0] || BARBER_SERVICES[0],
        currency,
        date: today,
        time: '14:30',
        paymentMethod: isBr ? 'Transferência bancária (TED)' : 'Transferencia bancaria',
        paymentReference: '',
        clientNotes: isBr
          ? 'Corte executivo com risca lateral esquerda.'
          : 'Corte ejecutivo con raya lateral izquierda.',
      },
      autoConfirm: false,
    },
  ];

  let createdCount = 0;
  for (const sample of samples) {
    try {
      const created = await createAppointmentAtomic(sample.input);
      if (sample.autoConfirm) {
        await confirmAppointmentDeposit(created, '15% validado · REF-884120', currency);
      }
      createdCount += 1;
    } catch {
      // Skip if slot already taken
    }
  }
  return createdCount;
}

export function buildGmailComposeUrl(to: string, subject: string, body: string): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export interface SubmitTokenRequestResult {
  savedInAdminPanel: boolean;
  emailDelivered: boolean;
  emailProvider?: string;
  targetAdminEmail: string;
  requestId?: string;
  error?: string;
}

/**
 * Dispatches a barber/admin token request to the server email endpoint (beisander2@gmail.com)
 * AND persists it in Firestore `tokenRequests` (when signed in) so it arrives in real time
 * in the Master Admin's SHA-256 Tokens inbox.
 */
export async function submitTokenRequest(params: {
  user: User | null;
  requesterName: string;
  requesterEmail: string;
  purpose: TokenPurpose;
  note: string;
  clinicName: string;
  shopId?: string;
  shopName?: string;
}): Promise<SubmitTokenRequestResult> {
  const cleanName = sanitizeText(params.requesterName, LIMITS.personName);
  const effectiveEmail =
    params.user?.email?.trim().toLowerCase() || params.requesterEmail.trim().toLowerCase();
  const cleanEmail = sanitizeText(effectiveEmail, LIMITS.email);
  const cleanNote = sanitizeText(params.note, 300);
  const cleanShopId = sanitizeText(params.shopId || '', 128);
  const cleanShopName = sanitizeText(params.shopName || params.clinicName, LIMITS.clinicName);

  let emailDelivered = false;
  let emailProvider = 'none';

  try {
    const headers = await buildApiHeaders(params.user);
    const apiBase = resolveApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/send-token-request`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requesterName: cleanName,
        requesterEmail: cleanEmail,
        purpose: params.purpose,
        note: cleanNote,
        clinicName: params.clinicName,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { delivered?: boolean; provider?: string };
      emailDelivered = Boolean(data.delivered);
      emailProvider = data.provider || 'none';
    }
  } catch {
    emailDelivered = false;
  }

  let savedInAdminPanel = false;
  let requestId: string | undefined;
  if (params.user) {
    requestId = `tokreq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await setDoc(doc(db, 'tokenRequests', requestId), {
        requesterUid: params.user.uid,
        requesterName: cleanName,
        requesterEmail: cleanEmail,
        purpose: params.purpose,
        note: cleanNote,
        ...(cleanShopId ? { shopId: cleanShopId } : {}),
        ...(cleanShopName ? { shopName: cleanShopName } : {}),
        targetAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
        status: 'pending' as TokenRequestStatus,
        emailDelivered,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      savedInAdminPanel = true;
    } catch {
      savedInAdminPanel = false;
    }
  }

  return {
    savedInAdminPanel,
    emailDelivered,
    emailProvider,
    targetAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
    requestId,
  };
}

export function subscribeAdminTokenRequests(
  onData: (requests: TokenRequest[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = 'tokenRequests';
  const q = query(collection(db, path), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<TokenRequest, 'id'>) }))
        .sort((a, b) => {
          if (a.status !== b.status) {
            if (a.status === 'pending') return -1;
            if (b.status === 'pending') return 1;
          }
          const aSec = a.createdAt?.seconds || 0;
          const bSec = b.createdAt?.seconds || 0;
          return bSec - aSec;
        });
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    },
  );
}

export async function updateTokenRequestStatus(
  requestId: string,
  status: TokenRequestStatus,
): Promise<void> {
  const path = `tokenRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'tokenRequests', requestId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export interface AsaasChargeResponse {
  ok: boolean;
  code?: string;
  error?: string;
  environment?: 'sandbox' | 'production' | 'none';
  paymentId?: string;
  status?: string;
  value?: number;
  dueDate?: string;
  invoiceUrl?: string;
  pixCopyPaste?: string;
  pixQrCodeBase64?: string;
  pixExpirationDate?: string;
}

export async function createAsaasDepositCharge(params: {
  appointmentId: string;
  protocol: string;
  shopName: string;
  serviceName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  customerCpfCnpj: string;
  deposit15Brl: number;
  dueDate?: string;
}): Promise<AsaasChargeResponse> {
  try {
    const headers = await buildApiHeaders();
    const apiBase = resolveApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/payments/asaas/create-deposit`, {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => null)) as AsaasChargeResponse | null;
    if (!data) {
      return { ok: false, code: 'INVALID_RESPONSE', error: 'Resposta inválida do servidor.' };
    }
    return data;
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Não foi possível conectar ao serviço de cobrança Asaas.',
    };
  }
}

export async function checkAsaasPaymentStatus(paymentId: string): Promise<{
  ok: boolean;
  status?: string;
  paid?: boolean;
  invoiceUrl?: string;
}> {
  try {
    const headers = await buildApiHeaders();
    const apiBase = resolveApiBaseUrl();
    const resp = await fetch(
      `${apiBase}/api/payments/asaas/status/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers,
      },
    );
    const data = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      status?: string;
      paid?: boolean;
      invoiceUrl?: string;
    } | null;
    return {
      ok: Boolean(data?.ok),
      status: data?.status,
      paid: Boolean(data?.paid),
      invoiceUrl: data?.invoiceUrl,
    };
  } catch {
    return { ok: false };
  }
}
