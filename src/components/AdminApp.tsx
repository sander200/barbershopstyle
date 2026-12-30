import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAIL, DEFAULT_BARBERSHOP, DEFAULT_SHOP_ID } from '../data/defaults';
import {
  buildGmailComposeUrl,
  createAccessKey,
  createBarbershop,
  createProfessional,
  deleteBarbershop,
  deleteProfessional,
  deleteStaffMember,
  fetchAccessKeys,
  fetchAllBarbershops,
  fetchAllProfessionals,
  fetchStaffMembers,
  saveBarbershop,
  saveClinicSettings,
  sendPatientPasswordResetEmail,
  signInPatientWithEmail,
  subscribeAdminTokenRequests,
  toggleAccessKeyActive,
  toggleBarbershopActive,
  toggleProfessionalActive,
  toggleStaffMemberActive,
  updateTokenRequestStatus,
} from '../services/clinicService';
import {
  LIMITS,
  type AccessKeyRecord,
  type Barbershop,
  type ClinicSettings,
  type CurrencyCode,
  type Professional,
  type RegionCode,
  type RegionSettingMode,
  type RegionalShopConfig,
  type StaffMember,
  type StaffRole,
  type TokenPurpose,
  type TokenRequest,
} from '../types/clinic';
import { shouldPrioritizeEmailPasswordAuth } from '../utils/platform';
import {
  calculateDepositBreakdown,
  encodeProfessionalShopBio,
  formatCurrency,
  formatHashFingerprint,
  generateAccessKeyCode,
  generateAdminRecoveryToken,
  getRegisteredBarbershops,
  parseProfessionalShopMeta,
  PERSISTED_HALF_HOUR_SLOTS,
} from '../utils/crypto';
import {
  BILINGUAL_SERVICES,
  DEFAULT_PRICES_BRL,
  DEFAULT_PRICES_USD,
  encodeRegionalConfig,
  getDefaultPaymentInstructions,
  getRegionDisplayLabel,
  tr,
  type AppLanguage,
} from '../utils/i18n';
import { AvatarImage } from './AvatarImage';
import { BarbershopLogo } from './MedicareLogo';

type AdminTab = 'tokens' | 'staff' | 'barbers' | 'settings';

export interface AdminAppProps {
  user: User | null;
  authReady: boolean;
  standaloneAdminMode: boolean;
  clinicSettings: ClinicSettings;
  barbershops: Barbershop[];
  regionalConfig: RegionalShopConfig;
  detectedRegion: RegionCode;
  region: RegionCode;
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  onSignInGoogle: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  onSettingsUpdated: (settings: ClinicSettings) => void;
  onBarbershopsUpdated: (shops: Barbershop[]) => void;
  onProfessionalsUpdated: (professionals: Professional[]) => void;
  onExitAdmin: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export default function AdminApp({
  user,
  authReady,
  standaloneAdminMode,
  clinicSettings,
  barbershops,
  regionalConfig,
  detectedRegion,
  region,
  lang,
  onChangeLang,
  onSignInGoogle,
  onSignOut,
  onSettingsUpdated,
  onBarbershopsUpdated,
  onProfessionalsUpdated,
  onExitAdmin,
  onNotify,
}: AdminAppProps) {
  const preferEmailPassword = shouldPrioritizeEmailPasswordAuth();
  const isVerifiedMaster = Boolean(
    user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL,
  );

  // Email/Password sign-in state for Web & Android Admin APK (no pre-filled admin email)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('tokens');
  const [loadingData, setLoadingData] = useState(false);
  const [accessKeys, setAccessKeys] = useState<AccessKeyRecord[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [tokenRequests, setTokenRequests] = useState<TokenRequest[]>([]);
  const [allProfessionals, setAllProfessionals] = useState<Professional[]>([]);
  const [allShops, setAllShops] = useState<Barbershop[]>(barbershops);

  // SHA-256 Token issuance form
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyEmail, setNewKeyEmail] = useState('');
  const [newKeyShopId, setNewKeyShopId] = useState<string>(DEFAULT_SHOP_ID);
  const [newKeyRole, setNewKeyRole] = useState<StaffRole>('doctor');
  const [newKeyCode, setNewKeyCode] = useState(() => generateAccessKeyCode());
  const [newKeyPurpose, setNewKeyPurpose] = useState<TokenPurpose>('access');
  const [newKeyExpiresHours, setNewKeyExpiresHours] = useState<number>(168); // 7 days default
  const [newKeySingleUse, setNewKeySingleUse] = useState<boolean>(true);
  const [creatingKey, setCreatingKey] = useState(false);
  const [lastCreatedKey, setLastCreatedKey] = useState<{
    code: string;
    email: string;
    hash: string;
    purpose: TokenPurpose;
    singleUse: boolean;
    expiresHours: number;
  } | null>(null);

  // Multi-barbershop tenant creation form
  const [newShopName, setNewShopName] = useState('');
  const [newShopAddress, setNewShopAddress] = useState('');
  const [newShopHours, setNewShopHours] = useState('Lun a Sáb, 09:00 a 20:00');
  const [newShopWhatsapp, setNewShopWhatsapp] = useState('+55 11 98450-2210');
  const [newShopPixKey, setNewShopPixKey] = useState('');
  const [creatingShop, setCreatingShop] = useState(false);

  // Barber creation state
  const [newProfShopId, setNewProfShopId] = useState<string>(DEFAULT_SHOP_ID);
  const [newProfShopName, setNewProfShopName] = useState(clinicSettings.clinicName);
  const [newProfPixKey, setNewProfPixKey] = useState(regionalConfig.pixKey);
  const [newProfName, setNewProfName] = useState('');
  const [newProfSpecialty, setNewProfSpecialty] = useState('');
  const [newProfCrm, setNewProfCrm] = useState('');
  const [newProfDuration, setNewProfDuration] = useState(30);
  const [newProfBio, setNewProfBio] = useState('');
  const [creatingProf, setCreatingProf] = useState(false);
  const [deletingProfId, setDeletingProfId] = useState<string | null>(null);

  // Settings & pricing draft
  const [settingsForm, setSettingsForm] = useState<ClinicSettings>(clinicSettings);
  const [regionalDraft, setRegionalDraft] = useState<RegionalShopConfig>(regionalConfig);
  const [priceEditorTab, setPriceEditorTab] = useState<RegionCode>(region);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setSettingsForm(clinicSettings);
    setNewProfShopName((prev) => prev || clinicSettings.clinicName);
  }, [clinicSettings]);

  useEffect(() => {
    setRegionalDraft(regionalConfig);
    setNewProfPixKey((prev) => prev || regionalConfig.pixKey);
  }, [regionalConfig]);

  const loadAdminData = async () => {
    if (!isVerifiedMaster) return;
    setLoadingData(true);
    try {
      const [keys, staff, profs, shops] = await Promise.all([
        fetchAccessKeys(),
        fetchStaffMembers(),
        fetchAllProfessionals(),
        fetchAllBarbershops().catch(() => barbershops),
      ]);
      setAccessKeys(keys);
      setStaffMembers(staff);
      setAllProfessionals(profs);
      const effectiveShops = shops.length > 0 ? shops : [DEFAULT_BARBERSHOP];
      setAllShops(effectiveShops);
      onBarbershopsUpdated(effectiveShops.filter((s) => s.active !== false));
      onProfessionalsUpdated(profs.filter((p) => p.active));
    } catch {
      onNotify(
        tr(
          lang,
          'No fue posible cargar los datos del módulo Administrador.',
          'Não foi possível carregar os dados do módulo Administrador.',
        ),
        'error',
      );
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (!isVerifiedMaster) {
      setAccessKeys([]);
      setStaffMembers([]);
      setTokenRequests([]);
      setAllProfessionals([]);
      return;
    }
    void loadAdminData();
    const unsub = subscribeAdminTokenRequests(
      (items) => setTokenRequests(items),
      () => setTokenRequests([]),
    );
    return unsub;
  }, [isVerifiedMaster]);

  const pendingTokenRequests = useMemo(
    () => tokenRequests.filter((r) => r.status === 'pending'),
    [tokenRequests],
  );

  const registeredShops = useMemo(
    () => getRegisteredBarbershops(allProfessionals, clinicSettings, regionalConfig, allShops),
    [allProfessionals, clinicSettings, regionalConfig, allShops],
  );

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetSent(false);
    setAuthBusy(true);
    try {
      const res = await signInPatientWithEmail(loginEmail, loginPassword);
      if (!res.success) {
        setAuthError(
          res.message ||
            tr(lang, 'Credenciales inválidas.', 'Credenciais inválidas.'),
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetMasterPassword = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await sendPatientPasswordResetEmail(loginEmail);
      if (res.success) {
        setResetSent(true);
      } else {
        setAuthError(res.message || tr(lang, 'No fue posible enviar el enlace.', 'Não foi possível enviar o link.'));
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(label);
    } catch {
      onNotify(
        tr(lang, 'No fue posible copiar automáticamente.', 'Não foi possível copiar automaticamente.'),
        'error',
      );
    }
  };

  const handleCreateAccessKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isVerifiedMaster) return;
    const cleanEmail = newKeyEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify(
        tr(
          lang,
          'Debes vincular el token a un correo profesional específico (no se permiten tokens genéricos).',
          'Vincule o token a um e-mail profissional específico (tokens genéricos não são permitidos).',
        ),
        'error',
      );
      return;
    }
    if (newKeyLabel.trim().length < 2 || newKeyCode.trim().length < 6) {
      onNotify(
        tr(
          lang,
          'Ingresa una etiqueta y un token de al menos 6 caracteres.',
          'Informe um rótulo e um token com pelo menos 6 caracteres.',
        ),
        'error',
      );
      return;
    }

    setCreatingKey(true);
    try {
      const rawCode = newKeyCode.trim().toUpperCase();
      const created = await createAccessKey({
        rawKey: rawCode,
        label: newKeyLabel.trim(),
        allowedEmail: cleanEmail,
        role: newKeyRole,
        tokenPurpose: newKeyPurpose,
        professionalId: '',
        shopId: newKeyShopId || DEFAULT_SHOP_ID,
        singleUse: newKeySingleUse,
        expiresInHours: newKeyExpiresHours > 0 ? newKeyExpiresHours : null,
        createdByUid: user.uid,
      });
      setAccessKeys((prev) => [created, ...prev.filter((k) => k.id !== created.id)]);
      setLastCreatedKey({
        code: rawCode,
        email: cleanEmail,
        hash: created.id,
        purpose: newKeyPurpose,
        singleUse: newKeySingleUse,
        expiresHours: newKeyExpiresHours,
      });
      setNewKeyLabel('');
      setNewKeyEmail('');
      setNewKeyCode(
        newKeyPurpose === 'recovery' ? generateAdminRecoveryToken() : generateAccessKeyCode(),
      );
      onNotify(
        tr(
          lang,
          'Token SHA-256 emitido con vinculación de correo y expiración.',
          'Token SHA-256 emitido com vínculo de e-mail e validade.',
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible emitir el token SHA-256.', 'Não foi possível emitir o token SHA-256.'),
        'error',
      );
    } finally {
      setCreatingKey(false);
    }
  };

  const handleIssueTokenFromRequest = async (req: TokenRequest) => {
    if (!user || !isVerifiedMaster) return;
    setCreatingKey(true);
    try {
      const rawToken =
        req.purpose === 'recovery' ? generateAdminRecoveryToken() : generateAccessKeyCode();
      const created = await createAccessKey({
        rawKey: rawToken,
        label: `${
          req.purpose === 'recovery'
            ? tr(lang, 'Restablecimiento', 'Redefinição')
            : tr(lang, 'Acceso', 'Acesso')
        } · ${req.requesterName}`,
        allowedEmail: req.requesterEmail,
        role: 'doctor',
        tokenPurpose: req.purpose,
        professionalId: '',
        shopId: req.shopId || newKeyShopId || DEFAULT_SHOP_ID,
        singleUse: true,
        expiresInHours: 168,
        createdByUid: user.uid,
      });
      await updateTokenRequestStatus(req.id, 'issued');
      setAccessKeys((prev) => [created, ...prev.filter((k) => k.id !== created.id)]);
      setLastCreatedKey({
        code: rawToken,
        email: req.requesterEmail,
        hash: created.id,
        purpose: req.purpose,
        singleUse: true,
        expiresHours: 168,
      });
      onNotify(
        tr(
          lang,
          `Token SHA-256 de uso único (7 días) emitido para ${req.requesterEmail}.`,
          `Token SHA-256 de uso único (7 dias) emitido para ${req.requesterEmail}.`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible emitir el token.', 'Não foi possível emitir o token.'),
        'error',
      );
    } finally {
      setCreatingKey(false);
    }
  };

  const handleDismissTokenRequest = async (req: TokenRequest) => {
    try {
      await updateTokenRequestStatus(req.id, 'dismissed');
      onNotify(tr(lang, 'Solicitud archivada.', 'Solicitação arquivada.'));
    } catch {
      onNotify(
        tr(lang, 'No fue posible archivar la solicitud.', 'Não foi possível arquivar a solicitação.'),
        'error',
      );
    }
  };

  const handleToggleKey = async (keyRec: AccessKeyRecord) => {
    try {
      const next = !keyRec.active;
      await toggleAccessKeyActive(keyRec.id, next);
      setAccessKeys((prev) =>
        prev.map((k) => (k.id === keyRec.id ? { ...k, active: next } : k)),
      );
      onNotify(
        `Token ${keyRec.keyHint} ${
          next ? tr(lang, 'reactivado', 'reativado') : tr(lang, 'revocado', 'revogado')
        }.`,
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible actualizar el token.', 'Não foi possível atualizar o token.'),
        'error',
      );
    }
  };

  const handleIssueQuickResetToken = async (member: StaffMember) => {
    if (!user || !isVerifiedMaster) return;
    setCreatingKey(true);
    try {
      const rawToken = generateAdminRecoveryToken();
      const created = await createAccessKey({
        rawKey: rawToken,
        label: `${tr(lang, 'Reset', 'Redefinição')} · ${member.displayName}`,
        allowedEmail: member.email,
        role: member.role,
        tokenPurpose: 'recovery',
        professionalId: member.professionalId || '',
        shopId: member.shopId || DEFAULT_SHOP_ID,
        singleUse: true,
        expiresInHours: 48,
        createdByUid: user.uid,
      });
      setAccessKeys((prev) => [created, ...prev.filter((k) => k.id !== created.id)]);
      setLastCreatedKey({
        code: rawToken,
        email: member.email,
        hash: created.id,
        purpose: 'recovery',
        singleUse: true,
        expiresHours: 48,
      });
      setActiveTab('tokens');
      onNotify(
        tr(
          lang,
          `Token de restablecimiento (48h · uso único) generado para ${member.email}.`,
          `Token de redefinição (48h · uso único) gerado para ${member.email}.`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'Error al generar token de restablecimiento.', 'Erro ao gerar token de redefinição.'),
        'error',
      );
    } finally {
      setCreatingKey(false);
    }
  };

  const handleToggleStaffActive = async (member: StaffMember) => {
    if (member.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) return;
    try {
      const next = !member.active;
      await toggleStaffMemberActive(member.uid, next);
      setStaffMembers((prev) =>
        prev.map((m) => (m.uid === member.uid ? { ...m, active: next } : m)),
      );
      onNotify(
        next
          ? tr(lang, `Acceso de ${member.displayName} aprobado/reactivado.`, `Acesso de ${member.displayName} aprovado/reativado.`)
          : tr(lang, `Acceso de ${member.displayName} revocado.`, `Acesso de ${member.displayName} revogado.`),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible actualizar el estado del operador.', 'Não foi possível atualizar o status do operador.'),
        'error',
      );
    }
  };

  const handleDeleteStaff = async (member: StaffMember) => {
    if (member.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) return;
    try {
      await deleteStaffMember(member.uid);
      setStaffMembers((prev) => prev.filter((m) => m.uid !== member.uid));
      onNotify(
        tr(lang, `Cuenta profesional ${member.email} eliminada.`, `Conta profissional ${member.email} removida.`),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible eliminar la cuenta profesional.', 'Não foi possível remover a conta profissional.'),
        'error',
      );
    }
  };

  const handleCreateBarbershop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newShopName.trim().length < 2) {
      onNotify(
        tr(lang, 'Ingresa el nombre de la nueva barbería.', 'Informe o nome da nova barbearia.'),
        'error',
      );
      return;
    }
    setCreatingShop(true);
    try {
      const created = await createBarbershop({
        name: newShopName.trim(),
        tagline: clinicSettings.tagline,
        address: newShopAddress.trim() || clinicSettings.address,
        city: clinicSettings.city,
        openingHours: newShopHours.trim() || clinicSettings.openingHours,
        receptionWhatsapp: newShopWhatsapp.trim() || clinicSettings.receptionWhatsapp,
        whatsappDefaultMessage: clinicSettings.whatsappDefaultMessage,
        paymentInstructions: clinicSettings.telemedicineInstructions,
        pixKey: newShopPixKey.trim() || regionalDraft.pixKey,
        regionMode: regionalDraft.mode,
        pricesBRL: { ...regionalDraft.pricesBRL },
        pricesUSD: { ...regionalDraft.pricesUSD },
        active: true,
      });
      const updated = [...allShops, created];
      setAllShops(updated);
      onBarbershopsUpdated(updated.filter((s) => s.active !== false));
      setNewProfShopId(created.shopId);
      setNewProfShopName(created.name);
      setNewProfPixKey(created.pixKey);
      setNewKeyShopId(created.shopId);
      setNewShopName('');
      setNewShopAddress('');
      setNewShopPixKey('');
      onNotify(
        tr(
          lang,
          `Barbería "${created.name}" creada con aislamiento independiente (ID: ${created.shopId}).`,
          `Barbearia "${created.name}" criada com isolamento independente (ID: ${created.shopId}).`,
        ),
      );
    } catch {
      onNotify(
        tr(lang, 'No fue posible crear la barbería.', 'Não foi possível criar a barbearia.'),
        'error',
      );
    } finally {
      setCreatingShop(false);
    }
  };

  const handleToggleShop = async (shop: Barbershop) => {
    if (shop.shopId === DEFAULT_SHOP_ID) return;
    try {
      const next = !shop.active;
      await toggleBarbershopActive(shop.shopId, next);
      const updated = allShops.map((s) => (s.shopId === shop.shopId ? { ...s, active: next } : s));
      setAllShops(updated);
      onBarbershopsUpdated(updated.filter((s) => s.active !== false));
    } catch {
      onNotify(
        tr(lang, 'No fue posible actualizar la barbería.', 'Não foi possível atualizar a barbearia.'),
        'error',
      );
    }
  };

  const handleDeleteShop = async (shop: Barbershop) => {
    if (shop.shopId === DEFAULT_SHOP_ID) return;
    try {
      await deleteBarbershop(shop.shopId);
      const updated = allShops.filter((s) => s.shopId !== shop.shopId);
      setAllShops(updated);
      onBarbershopsUpdated(updated.filter((s) => s.active !== false));
      onNotify(tr(lang, `Barbería ${shop.name} eliminada.`, `Barbearia ${shop.name} removida.`));
    } catch {
      onNotify(
        tr(lang, 'No fue posible eliminar la barbería.', 'Não foi possível remover a barbearia.'),
        'error',
      );
    }
  };

  const handleCreateProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newProfName.trim().length < 2 || newProfSpecialty.trim().length < 2) {
      onNotify(
        tr(lang, 'Completa nombre y especialidad.', 'Preencha nome e especialidade.'),
        'error',
      );
      return;
    }
    setCreatingProf(true);
    try {
      const matchedShop = allShops.find((s) => s.shopId === newProfShopId);
      const targetShopId = matchedShop?.shopId || DEFAULT_SHOP_ID;
      const targetShopName = matchedShop?.name || newProfShopName.trim() || clinicSettings.clinicName;
      const targetPix = newProfPixKey.trim() || matchedShop?.pixKey || regionalConfig.pixKey;
      const rawBio =
        newProfBio.trim() ||
        tr(
          lang,
          `Barbero especializado en ${newProfSpecialty.trim()}.`,
          `Barbeiro especialista em ${newProfSpecialty.trim()}.`,
        );
      const created = await createProfessional({
        shopId: targetShopId,
        name: newProfName.trim(),
        specialty: newProfSpecialty.trim(),
        crm:
          newProfCrm.trim() ||
          `${lang === 'pt-BR' ? 'CADEIRA' : 'SILLA'}-0${allProfessionals.length + 1}`,
        bio: encodeProfessionalShopBio(rawBio, targetShopName, targetPix),
        avatarUrl: '',
        telemedicineEnabled: false,
        consultationDurationMin: newProfDuration,
        availableHours: PERSISTED_HALF_HOUR_SLOTS,
        active: true,
      });
      const updated = [...allProfessionals, created];
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
      setNewProfName('');
      setNewProfSpecialty('');
      setNewProfCrm('');
      setNewProfBio('');
      onNotify(tr(lang, `${created.name} agregado a ${targetShopName}.`, `${created.name} adicionado à ${targetShopName}.`));
    } catch {
      onNotify(tr(lang, 'Error al registrar barbero.', 'Erro ao cadastrar barbeiro.'), 'error');
    } finally {
      setCreatingProf(false);
    }
  };

  const handleToggleProf = async (prof: Professional) => {
    try {
      const next = !prof.active;
      await toggleProfessionalActive(prof, next);
      const updated = allProfessionals.map((p) =>
        p.id === prof.id ? { ...p, active: next } : p,
      );
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
    } catch {
      onNotify(tr(lang, 'No fue posible actualizar el barbero.', 'Não foi possível atualizar o barbeiro.'), 'error');
    }
  };

  const handleDeleteProf = async (prof: Professional) => {
    if (allProfessionals.length <= 1) return;
    setDeletingProfId(prof.id);
    try {
      await deleteProfessional(prof.id);
      const updated = allProfessionals.filter((p) => p.id !== prof.id);
      setAllProfessionals(updated);
      onProfessionalsUpdated(updated.filter((p) => p.active));
      onNotify(tr(lang, `${prof.name} eliminado.`, `${prof.name} removido.`));
    } catch {
      onNotify(tr(lang, 'No fue posible eliminar el barbero.', 'Não foi possível remover o barbeiro.'), 'error');
    } finally {
      setDeletingProfId(null);
    }
  };

  const handleSelectRegionMode = (nextMode: RegionSettingMode) => {
    setRegionalDraft((prev) => ({ ...prev, mode: nextMode }));
    setPriceEditorTab(nextMode === 'auto' ? detectedRegion : nextMode);
  };

  const handleUpdateServicePrice = (targetRegion: RegionCode, serviceId: string, raw: string) => {
    const num = Number(raw);
    const safe = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
    setRegionalDraft((prev) => ({
      ...prev,
      pricesBRL: targetRegion === 'BR' ? { ...prev.pricesBRL, [serviceId]: safe } : prev.pricesBRL,
      pricesUSD: targetRegion === 'VE' ? { ...prev.pricesUSD, [serviceId]: safe } : prev.pricesUSD,
    }));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const payload: ClinicSettings = {
        ...settingsForm,
        zoomMeetingUrl: encodeRegionalConfig(regionalDraft),
      };
      await saveClinicSettings(payload);
      await saveBarbershop(
        {
          ...(allShops.find((s) => s.shopId === DEFAULT_SHOP_ID) || DEFAULT_BARBERSHOP),
          shopId: DEFAULT_SHOP_ID,
          name: settingsForm.clinicName,
          tagline: settingsForm.tagline,
          address: settingsForm.address,
          city: settingsForm.city,
          openingHours: settingsForm.openingHours,
          receptionWhatsapp: settingsForm.receptionWhatsapp,
          whatsappDefaultMessage: settingsForm.whatsappDefaultMessage,
          paymentInstructions: settingsForm.telemedicineInstructions,
          pixKey: regionalDraft.pixKey,
          regionMode: regionalDraft.mode,
          pricesBRL: regionalDraft.pricesBRL,
          pricesUSD: regionalDraft.pricesUSD,
          active: true,
        },
        { allowActiveUpdate: true },
      ).catch(() => null);
      onSettingsUpdated(payload);
      onNotify(tr(lang, 'Configuración general guardada.', 'Configurações gerais salvas.'));
    } catch {
      onNotify(tr(lang, 'No fue posible guardar la configuración.', 'Não foi possível salvar as configurações.'), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  // ==================== GATE 1: AUTH LOADING ====================
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0E2144] text-white flex items-center justify-center p-6">
        <p className="text-sm font-medium text-blue-200">
          {tr(lang, 'Verificando sesión del Administrador...', 'Verificando sessão do Administrador...')}
        </p>
      </div>
    );
  }

  // ==================== GATE 2: NOT SIGNED IN ====================
  if (!user) {
    return (
      <div className="min-h-screen bg-[#0E2144] text-white flex flex-col safe-bottom">
        <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
        <header className="max-w-5xl w-full mx-auto px-4 sm:px-6 min-h-16 safe-top flex items-center justify-between">
          <BarbershopLogo inverted />
          <div className="flex items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-white/10 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => onChangeLang('pt-BR')}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  lang === 'pt-BR' ? 'bg-[#C82333] text-white' : 'text-blue-200'
                }`}
              >
                PT
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('es-VE')}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  lang === 'es-VE' ? 'bg-[#C82333] text-white' : 'text-blue-200'
                }`}
              >
                ES
              </button>
            </div>
            {!standaloneAdminMode && (
              <button
                type="button"
                onClick={onExitAdmin}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
              >
                {tr(lang, 'Volver al Portal', 'Voltar ao Portal')}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-[#0F1D3A] rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#132B54] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-[#FF6B78]" />
              </div>
              <div>
                <h1 className="text-base font-bold text-[#132B54]">
                  {tr(lang, 'Barbershopstyle · App Administrador', 'Barbershopstyle · App Administrador')}
                </h1>
                <p className="text-xs text-slate-500">
                  {tr(
                    lang,
                    `Módulo aislado exclusivo para ${BOOTSTRAP_ADMIN_EMAIL}`,
                    `Módulo isolado exclusivo para ${BOOTSTRAP_ADMIN_EMAIL}`,
                  )}
                </p>
              </div>
            </div>

            {authError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                {authError}
              </div>
            )}
            {resetSent && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                {tr(
                  lang,
                  'Enlace de restablecimiento enviado a tu correo.',
                  'Link de redefinição enviado ao seu e-mail.',
                )}
              </div>
            )}

            <form onSubmit={handleEmailSignIn} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Correo Master verificado', 'E-mail Master verificado')}
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Contraseña', 'Senha')}
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[46px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4 text-[#FF6B78]" />
                {authBusy
                  ? tr(lang, 'Verificando...', 'Verificando...')
                  : tr(lang, 'Ingresar con Correo y Contraseña', 'Entrar com E-mail e Senha')}
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleResetMasterPassword()}
                className="w-full text-xs font-semibold text-slate-500 hover:text-[#C82333] cursor-pointer"
              >
                {tr(lang, '¿Crear o restablecer contraseña?', 'Criar ou redefinir senha?')}
              </button>
            </form>

            {!preferEmailPassword && (
              <>
                <div className="relative py-1 flex items-center justify-center">
                  <div className="border-t border-slate-200 w-full" />
                  <span className="bg-white px-3 text-[11px] font-semibold text-slate-400 shrink-0">
                    {tr(lang, 'o Web', 'ou Web')}
                  </span>
                  <div className="border-t border-slate-200 w-full" />
                </div>

                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignInGoogle()}
                  className="w-full min-h-[46px] rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {tr(lang, 'Continuar con Google (Master)', 'Continuar com Google (Master)')}
                </button>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  // ==================== GATE 3: STRICT NON-MASTER BLOCK ====================
  if (!isVerifiedMaster) {
    return (
      <div className="min-h-screen bg-[#0E2144] text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white text-[#0F1D3A] rounded-2xl p-6 sm:p-7 space-y-4 shadow-2xl text-center">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#C82333] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#132B54]">
            {tr(lang, 'Acceso Administrativo Bloqueado', 'Acesso Administrativo Bloqueado')}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            {tr(
              lang,
              `Tu cuenta actual (${user.email || 'sin correo'}) no tiene autorización para el módulo Administrador. Esta extensión es exclusiva para la cuenta Master verificada.`,
              `Sua conta atual (${user.email || 'sem e-mail'}) não tem autorização para o módulo Administrador. Esta extensão é exclusiva para a conta Master verificada.`,
            )}
          </p>
          <div className="flex flex-wrap gap-2 justify-center pt-2">
            {!standaloneAdminMode && (
              <button
                type="button"
                onClick={onExitAdmin}
                className="min-h-[42px] px-4 rounded-xl bg-[#132B54] text-white text-xs font-bold cursor-pointer"
              >
                {tr(lang, 'Ir al Portal de Clientes', 'Ir para o Portal de Clientes')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {tr(lang, 'Cambiar cuenta', 'Trocar conta')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== AUTHORIZED MASTER ADMIN CONSOLE ====================
  const adminTabs: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    {
      id: 'tokens',
      label: tr(lang, 'Tokens SHA-256', 'Tokens SHA-256'),
      icon: KeyRound,
      count: pendingTokenRequests.length || undefined,
    },
    {
      id: 'staff',
      label: tr(lang, 'Equipo / Operadores', 'Equipe / Operadores'),
      icon: Users,
      count: staffMembers.length || undefined,
    },
    {
      id: 'barbers',
      label: tr(lang, 'Barberos y Locales', 'Barbeiros e Lojas'),
      icon: Scissors,
      count: allProfessionals.length || undefined,
    },
    {
      id: 'settings',
      label: tr(lang, 'Configuración General', 'Configurações Gerais'),
      icon: Settings,
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#F6F8FC] text-[#0F1D3A] flex flex-col safe-bottom">
      <a href="#admin-main" className="skip-link">
        {tr(lang, 'Saltar a consola administrativa', 'Pular para o console administrativo')}
      </a>
      <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
      <header className="sticky top-0 z-30 bg-[#132B54] text-white border-b border-white/10 safe-top">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BarbershopLogo inverted compact />
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">
                {tr(lang, 'App Administrador Master', 'App Administrador Master')}
              </p>
              <p className="text-[11px] text-blue-200 font-mono truncate">
                {BOOTSTRAP_ADMIN_EMAIL}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex p-0.5 rounded-lg bg-white/10 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => onChangeLang('pt-BR')}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  lang === 'pt-BR' ? 'bg-[#C82333] text-white' : 'text-blue-200'
                }`}
              >
                PT
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('es-VE')}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  lang === 'es-VE' ? 'bg-[#C82333] text-white' : 'text-blue-200'
                }`}
              >
                ES
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadAdminData()}
              aria-label={tr(lang, 'Actualizar', 'Atualizar')}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>

            {!standaloneAdminMode && (
              <button
                type="button"
                onClick={onExitAdmin}
                className="hidden sm:inline-flex min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold items-center gap-1.5 cursor-pointer"
              >
                <Store className="w-3.5 h-3.5 text-[#FF6B78]" />
                {tr(lang, 'Portal', 'Portal')}
              </button>
            )}

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[38px] px-3 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">{tr(lang, 'Salir', 'Sair')}</span>
            </button>
          </div>
        </div>

        {/* Dynamic Tab Strip */}
        <div className="bg-[#0E2144] border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {adminTabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#C82333] text-white'
                      : 'bg-white/8 text-blue-100 hover:bg-white/15'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span className="font-mono text-[11px] opacity-90">({t.count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main id="admin-main" className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* ==================== TAB 1: TOKENS SHA-256 & INBOX ==================== */}
        {activeTab === 'tokens' && (
          <div className="space-y-6 tab-panel-enter">
            {/* Real-Time Token Requests Inbox */}
            <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#132B54]">
                    {tr(
                      lang,
                      `Solicitudes de Token en Tiempo Real (${pendingTokenRequests.length} pendientes)`,
                      `Solicitações de Token em Tempo Real (${pendingTokenRequests.length} pendentes)`,
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {tr(
                      lang,
                      'Emite con un clic un token SHA-256 vinculado al correo del solicitante (uso único, válido 7 días).',
                      'Emita com um clique um token SHA-256 vinculado ao e-mail do solicitante (uso único, válido por 7 dias).',
                    )}
                  </p>
                </div>
              </div>

              {pendingTokenRequests.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  {tr(
                    lang,
                    'No hay solicitudes de token pendientes en este momento.',
                    'Não há solicitações de token pendentes no momento.',
                  )}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {pendingTokenRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-[#0F1D3A]">
                          {req.requesterName}{' '}
                          <span className="font-normal text-slate-500">
                            ·{' '}
                            {req.purpose === 'recovery'
                              ? tr(lang, 'Restablecimiento', 'Redefinição')
                              : tr(lang, 'Acceso inicial', 'Acesso inicial')}
                          </span>
                        </p>
                        <p className="font-mono text-slate-600 truncate">{req.requesterEmail}</p>
                        {req.note && <p className="text-slate-500">{req.note}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={creatingKey}
                          onClick={() => void handleIssueTokenFromRequest(req)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white font-semibold whitespace-nowrap cursor-pointer"
                        >
                          {tr(lang, 'Emitir Token SHA-256', 'Emitir Token SHA-256')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDismissTokenRequest(req)}
                          className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold cursor-pointer"
                        >
                          {tr(lang, 'Archivar', 'Arquivar')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Token Issuance Form + Active SHA-256 Hashes */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <form
                onSubmit={handleCreateAccessKey}
                className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4"
              >
                <h3 className="text-sm font-bold text-[#132B54] inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#C82333]" />
                  {tr(lang, 'Emitir Nuevo Token SHA-256', 'Emitir Novo Token SHA-256')}
                </h3>

                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setNewKeyPurpose('access');
                      setNewKeyCode(generateAccessKeyCode());
                    }}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      newKeyPurpose === 'access' ? 'bg-[#132B54] text-white' : 'text-slate-600'
                    }`}
                  >
                    {tr(lang, 'Acceso Inicial', 'Acesso Inicial')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewKeyPurpose('recovery');
                      setNewKeyCode(generateAdminRecoveryToken());
                    }}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      newKeyPurpose === 'recovery' ? 'bg-[#C82333] text-white' : 'text-slate-600'
                    }`}
                  >
                    {tr(lang, 'Restablecimiento', 'Redefinição')}
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr(lang, 'Etiqueta *', 'Rótulo *')}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={LIMITS.keyLabel}
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder={tr(lang, 'Ej.: Barbero Mateo · Silla 1', 'Ex.: Barbeiro Lucas · Cadeira 1')}
                    className="w-full min-h-[42px] px-3.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(lang, 'Barbería (aislamiento tenant) *', 'Barbearia (isolamento tenant) *')}
                    </label>
                    <select
                      value={newKeyShopId}
                      onChange={(e) => setNewKeyShopId(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl bg-white"
                    >
                      {allShops.map((shop) => (
                        <option key={shop.shopId} value={shop.shopId}>
                          {shop.name} ({shop.shopId})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tr(lang, 'Perfil autorizado *', 'Perfil autorizado *')}
                    </label>
                    <select
                      value={newKeyRole}
                      onChange={(e) => setNewKeyRole(e.target.value === 'admin' ? 'admin' : 'doctor')}
                      className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl bg-white"
                    >
                      <option value="doctor">
                        {tr(lang, 'Barbero / Operador', 'Barbeiro / Operador')}
                      </option>
                      <option value="admin">
                        {tr(lang, 'Responsable de Barbería (Admin tienda)', 'Responsável da Barbearia (Admin loja)')}
                      </option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {tr(lang, 'Correo profesional autorizado *', 'E-mail profissional autorizado *')}
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={LIMITS.email}
                    value={newKeyEmail}
                    onChange={(e) => setNewKeyEmail(e.target.value)}
                    placeholder="barbero@correo.com"
                    className="w-full min-h-[42px] px-3.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newKeyCode}
                    onChange={(e) => setNewKeyCode(e.target.value.toUpperCase())}
                    className="flex-1 min-h-[42px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setNewKeyCode(
                        newKeyPurpose === 'recovery'
                          ? generateAdminRecoveryToken()
                          : generateAccessKeyCode(),
                      )
                    }
                    className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#132B54] cursor-pointer"
                  >
                    {tr(lang, 'Generar', 'Gerar')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {tr(lang, 'Validez del token', 'Validade do token')}
                    </label>
                    <select
                      value={newKeyExpiresHours}
                      onChange={(e) => setNewKeyExpiresHours(Number(e.target.value))}
                      className="w-full min-h-[40px] px-3 text-xs border border-slate-300 rounded-xl bg-white"
                    >
                      <option value={24}>{tr(lang, '24 horas', '24 horas')}</option>
                      <option value={72}>{tr(lang, '3 días', '3 dias')}</option>
                      <option value={168}>{tr(lang, '7 días (recomendado)', '7 dias (recomendado)')}</option>
                      <option value={720}>{tr(lang, '30 días', '30 dias')}</option>
                      <option value={0}>{tr(lang, 'Sin vencimiento', 'Sem expiração')}</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 font-medium pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newKeySingleUse}
                      onChange={(e) => setNewKeySingleUse(e.target.checked)}
                      className="w-4 h-4 accent-[#C82333]"
                    />
                    <span>{tr(lang, 'Uso único (auto-revocar)', 'Uso único (auto-revogar)')}</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={creatingKey}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {creatingKey
                    ? tr(lang, 'Calculando SHA-256...', 'Calculando SHA-256...')
                    : tr(lang, 'Emitir Token SHA-256', 'Emitir Token SHA-256')}
                </button>

                {lastCreatedKey && (
                  <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2 text-xs">
                    <p className="font-bold text-[#132B54]">
                      {tr(lang, 'Token SHA-256 Emitido (copia ahora)', 'Token SHA-256 Emitido (copie agora)')}
                    </p>
                    <p className="font-mono text-sm font-bold text-[#C82333] select-all">
                      {lastCreatedKey.code}
                    </p>
                    <p className="font-mono text-[11px] text-slate-600">
                      Hash: {formatHashFingerprint(lastCreatedKey.hash)} ·{' '}
                      {lastCreatedKey.singleUse ? tr(lang, 'Uso único', 'Uso único') : tr(lang, 'Multiuso', 'Multiuso')}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void copyToClipboard(
                            `Token Barbershopstyle\nEmail: ${lastCreatedKey.email}\nToken: ${lastCreatedKey.code}\nHash SHA-256: ${formatHashFingerprint(lastCreatedKey.hash)}`,
                            tr(lang, 'Token copiado.', 'Token copiado.'),
                          )
                        }
                        className="min-h-[36px] px-3 rounded-lg bg-[#132B54] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copiar
                      </button>
                      <a
                        href={buildGmailComposeUrl(
                          lastCreatedKey.email,
                          'Barbershopstyle · Token SHA-256',
                          lang === 'pt-BR'
                            ? `Olá!\n\nSua chave token SHA-256 da Barbershopstyle:\nToken: ${lastCreatedKey.code}\nHash: ${formatHashFingerprint(lastCreatedKey.hash)}\n\nAcesse /#operador e valide com seu e-mail verificado.`
                            : `¡Hola!\n\nTu clave token SHA-256 de Barbershopstyle:\nToken: ${lastCreatedKey.code}\nHash: ${formatHashFingerprint(lastCreatedKey.hash)}\n\nIngresa en /#operador y valida con tu correo verificado.`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 rounded-lg bg-white border border-red-300 text-[#0F1D3A] font-semibold inline-flex items-center gap-1.5"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Gmail Web
                      </a>
                    </div>
                  </div>
                )}
              </form>

              <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#132B54]">
                    {tr(
                      lang,
                      `Hashes SHA-256 Registrados (${accessKeys.length})`,
                      `Hashes SHA-256 Registrados (${accessKeys.length})`,
                    )}
                  </h3>
                </div>
                {accessKeys.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500">
                    {tr(lang, 'Aún no hay tokens emitidos.', 'Ainda não há tokens emitidos.')}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
                    {accessKeys.map((k) => {
                      const expired = Boolean(k.expiresAt && k.expiresAt.toMillis() <= Date.now());
                      return (
                        <div
                          key={k.id}
                          className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-bold text-[#0F1D3A]">
                              {k.label}{' '}
                              <span className="font-normal text-slate-500">
                                · {k.tokenPurpose === 'recovery' ? 'Reset' : 'Acceso'}
                              </span>
                            </p>
                            <p className="font-mono text-[11px] text-slate-600 truncate">
                              {k.keyHint} · {k.allowedEmail} · {formatHashFingerprint(k.id)}
                            </p>
                            <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                              {k.singleUse && (
                                <span className="font-semibold text-[#132B54]">
                                  {tr(lang, 'Uso único', 'Uso único')}
                                </span>
                              )}
                              {k.expiresAt && (
                                <span className={expired ? 'text-red-600 font-semibold' : ''}>
                                  <Clock className="w-3 h-3 inline mr-0.5" />
                                  {expired ? tr(lang, 'Expirado', 'Expirado') : tr(lang, 'Expira', 'Expira')}:{' '}
                                  {k.expiresAt.toDate().toLocaleDateString(lang === 'pt-BR' ? 'pt-BR' : 'es-ES')}
                                </span>
                              )}
                              {!k.active && (
                                <span className="text-red-600 font-semibold">
                                  {k.usedByUid
                                    ? tr(lang, 'Consumido', 'Consumido')
                                    : tr(lang, 'Revocado', 'Revogado')}
                                </span>
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleKey(k)}
                            className={`min-h-[36px] px-3 rounded-xl font-semibold cursor-pointer ${
                              k.active
                                ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {k.active
                              ? tr(lang, 'Revocar', 'Revogar')
                              : tr(lang, 'Reactivar', 'Reativar')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* ==================== TAB 2: STAFF APPROVAL / REVOCATION ==================== */}
        {activeTab === 'staff' && (
          <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden tab-panel-enter">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h2 className="text-sm font-bold text-[#132B54]">
                {tr(
                  lang,
                  `Operadores / Profesionales Autorizados (${staffMembers.length})`,
                  `Operadores / Profissionais Autorizados (${staffMembers.length})`,
                )}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {tr(
                  lang,
                  'Aprueba, suspende o revoca cuentas de barberos en tiempo real.',
                  'Aprove, suspenda ou revogue contas de barbeiros em tempo real.',
                )}
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {staffMembers.map((member) => {
                const isMasterRow = member.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
                return (
                  <div
                    key={member.uid}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F1D3A] flex items-center gap-2">
                        <span>{member.displayName}</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            member.active ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          · {member.active ? tr(lang, 'Activo', 'Ativo') : tr(lang, 'Suspendido', 'Suspenso')}
                        </span>
                      </p>
                      <p className="font-mono text-slate-500 truncate">
                        {member.email} · {isMasterRow ? 'Master Admin' : member.role}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={creatingKey}
                        onClick={() => void handleIssueQuickResetToken(member)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#EEF3FA] hover:bg-blue-100 text-[#132B54] font-semibold cursor-pointer"
                      >
                        {tr(lang, 'Token Reset', 'Token Reset')}
                      </button>
                      {!isMasterRow && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleToggleStaffActive(member)}
                            className={`min-h-[36px] px-3 rounded-xl font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                              member.active
                                ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {member.active ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                {tr(lang, 'Suspender', 'Suspender')}
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                {tr(lang, 'Aprobar', 'Aprovar')}
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteStaff(member)}
                            aria-label={tr(lang, 'Revocar y eliminar', 'Revogar e remover')}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ==================== TAB 3: BARBERS & BARBERSHOPS ==================== */}
        {activeTab === 'barbers' && (
          <section className="space-y-6 tab-panel-enter">
            {/* Multi-Barbershop Tenant Management */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#132B54] inline-flex items-center gap-2">
                    <Store className="w-4 h-4 text-[#C82333]" />
                    {tr(
                      lang,
                      'Barberías Multi-Tenant en Firestore',
                      'Barbearias Multi-Tenant no Firestore',
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {tr(
                      lang,
                      'Cada barbería posee su propio shopId, PIX, dirección, horarios, precios BR/VE y citas aisladas.',
                      'Cada barbearia possui seu próprio shopId, PIX, endereço, horários, preços BR/VE e agendamentos isolados.',
                    )}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-[#132B54] bg-[#EEF3FA] px-3 py-1.5 rounded-xl">
                  {allShops.length} {tr(lang, 'tenant(s)', 'tenant(s)')}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                  {allShops.map((shop) => (
                    <div key={shop.shopId} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-[#0F1D3A] truncate">{shop.name}</p>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-mono text-slate-600">
                            {shop.shopId}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 truncate mt-0.5">
                          {shop.address} · {shop.openingHours}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          PIX: {shop.pixKey || '—'} · WhatsApp: {shop.receptionWhatsapp}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {shop.shopId !== DEFAULT_SHOP_ID ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleShop(shop)}
                              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                                shop.active
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {shop.active ? tr(lang, 'Activa', 'Ativa') : tr(lang, 'Pausada', 'Pausada')}
                            </button>
                            <button
                              type="button"
                              aria-label={tr(lang, `Eliminar barbería ${shop.name}`, `Remover barbearia ${shop.name}`)}
                              onClick={() => void handleDeleteShop(shop)}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-[#EEF3FA] text-[#132B54] text-[11px] font-semibold">
                            {tr(lang, 'Principal', 'Principal')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleCreateBarbershop}
                  className="lg:col-span-5 space-y-3 p-5 rounded-2xl bg-[#F6F8FC] border border-slate-200"
                >
                  <h3 className="text-sm font-bold text-[#132B54] inline-flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#C82333]" />
                    {tr(lang, 'Registrar Nueva Barbería', 'Cadastrar Nova Barbearia')}
                  </h3>
                  <input
                    type="text"
                    required
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    placeholder={tr(lang, 'Nombre de la barbería *', 'Nome da barbearia *')}
                    className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                  />
                  <input
                    type="text"
                    value={newShopAddress}
                    onChange={(e) => setNewShopAddress(e.target.value)}
                    placeholder={tr(lang, 'Dirección del local', 'Endereço da unidade')}
                    className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newShopHours}
                      onChange={(e) => setNewShopHours(e.target.value)}
                      placeholder="09:00 a 20:00"
                      className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={newShopWhatsapp}
                      onChange={(e) => setNewShopWhatsapp(e.target.value)}
                      placeholder="+55 11 98450-2210"
                      className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                  <input
                    type="text"
                    value={newShopPixKey}
                    onChange={(e) => setNewShopPixKey(e.target.value)}
                    placeholder={tr(lang, 'Clave PIX exclusiva', 'Chave PIX exclusiva')}
                    className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                  />
                  <button
                    type="submit"
                    disabled={creatingShop}
                    className="w-full min-h-[44px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {creatingShop
                      ? tr(lang, 'Creando...', 'Criando...')
                      : tr(lang, 'Crear Barbería Independiente', 'Criar Barbearia Independente')}
                  </button>
                </form>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#132B54]">
                {tr(lang, 'Barberos Asignados por Local', 'Barbeiros Vinculados por Unidade')}
              </h2>
              <span className="text-xs font-mono font-bold text-[#132B54] bg-[#EEF3FA] px-3 py-1.5 rounded-xl">
                {registeredShops.length} {tr(lang, 'barbería(s)', 'barbearia(s)')}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {allProfessionals.map((prof) => {
                  const meta = parseProfessionalShopMeta(
                    prof,
                    clinicSettings.clinicName,
                    regionalConfig.pixKey,
                  );
                  return (
                    <div key={prof.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarImage
                          src={prof.avatarUrl}
                          alt={prof.name}
                          fallbackLabel={prof.name}
                          className="w-10 h-10 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F1D3A] truncate">{prof.name}</p>
                          <p className="text-xs text-slate-600 truncate">
                            {prof.specialty} · {prof.crm}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            <strong className="text-[#132B54]">{meta.shopName}</strong> · PIX:{' '}
                            <span className="font-mono">{meta.pixKey}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleProf(prof)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                            prof.active
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {prof.active ? tr(lang, 'Activo', 'Ativo') : tr(lang, 'Inactivo', 'Inativo')}
                        </button>
                        <button
                          type="button"
                          disabled={deletingProfId === prof.id || allProfessionals.length <= 1}
                          onClick={() => void handleDeleteProf(prof)}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleCreateProfessional}
                className="lg:col-span-5 space-y-3 p-5 rounded-2xl bg-[#F6F8FC] border border-slate-200"
              >
                <h3 className="text-sm font-bold text-[#132B54] inline-flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#C82333]" />
                  {tr(lang, 'Agregar Barbero al Local', 'Adicionar Barbeiro à Unidade')}
                </h3>
                <select
                  value={newProfShopId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewProfShopId(id);
                    const found = allShops.find((s) => s.shopId === id);
                    if (found) {
                      setNewProfShopName(found.name);
                      setNewProfPixKey(found.pixKey);
                    }
                  }}
                  className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                >
                  {allShops.map((shop) => (
                    <option key={shop.shopId} value={shop.shopId}>
                      {shop.name} ({shop.shopId})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newProfPixKey}
                  onChange={(e) => setNewProfPixKey(e.target.value)}
                  placeholder={tr(lang, 'Clave PIX del local', 'Chave PIX da barbearia')}
                  className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={newProfName}
                  onChange={(e) => setNewProfName(e.target.value)}
                  placeholder={tr(lang, 'Nombre del barbero', 'Nome do barbeiro')}
                  className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={newProfSpecialty}
                    onChange={(e) => setNewProfSpecialty(e.target.value)}
                    placeholder={tr(lang, 'Especialidad', 'Especialidade')}
                    className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                  />
                  <input
                    type="text"
                    value={newProfCrm}
                    onChange={(e) => setNewProfCrm(e.target.value)}
                    placeholder="SILLA-02"
                    className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                  />
                </div>
                <input
                  type="text"
                  value={newProfBio}
                  onChange={(e) => setNewProfBio(e.target.value)}
                  placeholder={tr(lang, 'Descripción breve', 'Descrição breve')}
                  className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                />
                <button
                  type="submit"
                  disabled={creatingProf}
                  className="w-full min-h-[44px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#FF6B78]" />
                  {tr(lang, 'Registrar Barbero', 'Cadastrar Barbeiro')}
                </button>
              </form>
            </div>
            </div>
          </section>
        )}

        {/* ==================== TAB 4: GLOBAL SETTINGS & PRICING ==================== */}
        {activeTab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="max-w-4xl bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-7 space-y-5 tab-panel-enter"
          >
            <h2 className="text-base font-bold text-[#132B54]">
              {tr(lang, 'Configuración General, PIX y Tarifas', 'Configurações Gerais, PIX e Tarifas')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Nombre principal', 'Nome principal')}
                </label>
                <input
                  type="text"
                  required
                  value={settingsForm.clinicName}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, clinicName: e.target.value }))}
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  WhatsApp
                </label>
                <input
                  type="text"
                  required
                  value={settingsForm.receptionWhatsapp}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, receptionWhatsapp: e.target.value }))
                  }
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Clave PIX (15%)', 'Chave PIX (15%)')}
                </label>
                <input
                  type="text"
                  value={regionalDraft.pixKey}
                  onChange={(e) => setRegionalDraft((p) => ({ ...p, pixKey: e.target.value }))}
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Horario', 'Horário')}
                </label>
                <input
                  type="text"
                  value={settingsForm.openingHours}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, openingHours: e.target.value }))}
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#132B54] inline-flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-[#C82333]" />
                  {getRegionDisplayLabel(detectedRegion, lang)}
                </span>
                <div className="flex gap-1.5">
                  {(['auto', 'BR', 'VE'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectRegionMode(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        regionalDraft.mode === m
                          ? 'bg-[#132B54] text-white'
                          : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      {m === 'auto' ? 'Auto' : m === 'BR' ? 'Brasil (R$)' : 'Venezuela ($)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPriceEditorTab('BR')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      priceEditorTab === 'BR' ? 'bg-[#C82333] text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    Brasil (R$)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriceEditorTab('VE')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      priceEditorTab === 'VE' ? 'bg-[#C82333] text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    Venezuela ($)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRegionalDraft((prev) => ({
                      ...prev,
                      pricesBRL: priceEditorTab === 'BR' ? { ...DEFAULT_PRICES_BRL } : prev.pricesBRL,
                      pricesUSD: priceEditorTab === 'VE' ? { ...DEFAULT_PRICES_USD } : prev.pricesUSD,
                    }))
                  }
                  className="text-xs font-semibold text-slate-600 hover:text-[#C82333] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar
                </button>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                {BILINGUAL_SERVICES.map((svc) => {
                  const cur: CurrencyCode = priceEditorTab === 'BR' ? 'BRL' : 'USD';
                  const val =
                    priceEditorTab === 'BR'
                      ? regionalDraft.pricesBRL[svc.id] ?? DEFAULT_PRICES_BRL[svc.id]
                      : regionalDraft.pricesUSD[svc.id] ?? DEFAULT_PRICES_USD[svc.id];
                  const br = calculateDepositBreakdown(val);
                  return (
                    <div
                      key={svc.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#0F1D3A]">
                          {priceEditorTab === 'BR' ? svc.namePt : svc.nameEs}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          15%: {formatCurrency(br.deposit15, cur)} · 85%: {formatCurrency(br.balance85, cur)}
                        </p>
                      </div>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        value={val}
                        onChange={(e) => handleUpdateServicePrice(priceEditorTab, svc.id, e.target.value)}
                        className="w-24 min-h-[38px] px-2.5 font-mono font-bold text-right border border-slate-300 rounded-xl"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  {tr(lang, 'Instrucciones de pago (15%)', 'Instruções de pagamento (15%)')}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const reg: RegionCode =
                      regionalDraft.mode === 'auto' ? detectedRegion : regionalDraft.mode;
                    setSettingsForm((p) => ({
                      ...p,
                      telemedicineInstructions: getDefaultPaymentInstructions(
                        reg,
                        reg === 'BR' ? 'pt-BR' : 'es-VE',
                      ),
                    }));
                  }}
                  className="text-[11px] font-semibold text-[#C82333] hover:underline cursor-pointer"
                >
                  {tr(lang, 'Texto sugerido', 'Texto sugerido')}
                </button>
              </div>
              <textarea
                rows={3}
                value={settingsForm.telemedicineInstructions}
                onChange={(e) =>
                  setSettingsForm((p) => ({ ...p, telemedicineInstructions: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[46px] px-6 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-sm font-bold cursor-pointer"
            >
              {savingSettings
                ? tr(lang, 'Guardando...', 'Salvando...')
                : tr(lang, 'Guardar Configuración General', 'Salvar Configurações Gerais')}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
