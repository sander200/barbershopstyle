import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Send,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAIL } from '../data/defaults';
import {
  buildGmailComposeUrl,
  redeemProfessionalRecoveryToken,
  sendPatientPasswordResetEmail,
  signInPatientWithEmail,
  submitTokenRequest,
  verifyProfessionalEmailAndKey,
  type SubmitTokenRequestResult,
} from '../services/clinicService';
import type { BarbershopProfile, ClinicSettings, StaffMember, TokenPurpose } from '../types/clinic';
import { formatHashFingerprint, sha256Hex } from '../utils/crypto';
import { tr, type AppLanguage } from '../utils/i18n';
import { shouldPrioritizeEmailPasswordAuth } from '../utils/platform';
import { BarbershopLogo } from './MedicareLogo';

type StaffGateMode = 'login' | 'token-reset' | 'request-token';

interface ProfessionalLoginProps {
  user: User | null;
  clinicSettings: ClinicSettings;
  registeredShops?: BarbershopProfile[];
  clinicInitialized: boolean;
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  onSignIn: () => Promise<User | null>;
  onAuthenticatedStaff: (member: StaffMember) => void;
  onBackToPatient: () => void;
}

export function ProfessionalLogin({
  user,
  clinicSettings,
  registeredShops = [],
  clinicInitialized,
  lang,
  onChangeLang,
  onSignIn,
  onAuthenticatedStaff,
  onBackToPatient,
}: ProfessionalLoginProps) {
  const preferNativeEmailAuth = shouldPrioritizeEmailPasswordAuth();
  const [mode, setMode] = useState<StaffGateMode>('login');
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [useEmailPasswordAuth, setUseEmailPasswordAuth] = useState(preferNativeEmailAuth);
  const [selectedShopId, setSelectedShopId] = useState<string>(registeredShops[0]?.shopId || 'default');
  const [accessKey, setAccessKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hashPreview, setHashPreview] = useState<string>('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  // Token request to Master Admin (beisander2@gmail.com)
  const [reqName, setReqName] = useState(user?.displayName || '');
  const [reqPurpose, setReqPurpose] = useState<TokenPurpose>('recovery');
  const [reqNote, setReqNote] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqResult, setReqResult] = useState<SubmitTokenRequestResult | null>(null);
  const [copiedRequest, setCopiedRequest] = useState(false);

  const handleKeyChange = async (value: string) => {
    setAccessKey(value);
    const trimmed = value.trim();
    if (trimmed.length >= 4) {
      const hex = await sha256Hex(trimmed);
      setHashPreview(formatHashFingerprint(hex));
    } else {
      setHashPreview('');
    }
  };

  const tokenRequestSubject = useMemo(
    () =>
      reqPurpose === 'recovery'
        ? tr(
            lang,
            `[Barbershopstyle] Solicitud de Token de Restablecimiento SHA-256 — ${email.trim() || 'Barbero'}`,
            `[Barbershopstyle] Solicitação de Token de Redefinição SHA-256 — ${email.trim() || 'Barbeiro'}`,
          )
        : tr(
            lang,
            `[Barbershopstyle] Solicitud de Token de Acceso Barbero SHA-256 — ${email.trim() || 'Barbero'}`,
            `[Barbershopstyle] Solicitação de Token de Acesso Barbeiro SHA-256 — ${email.trim() || 'Barbeiro'}`,
          ),
    [reqPurpose, email, lang],
  );

  const tokenRequestText = useMemo(() => {
    const tipo =
      reqPurpose === 'recovery'
        ? tr(
            lang,
            'Restablecimiento de acceso (Token SHA-256)',
            'Redefinição de acesso (Token SHA-256)',
          )
        : tr(
            lang,
            'Nuevo acceso de Barbero / Administrador (Token SHA-256)',
            'Novo acesso de Barbeiro / Administrador (Token SHA-256)',
          );
    return [
      `${tr(lang, 'Solicitud de Clave Token', 'Solicitação de Chave Token')} — ${clinicSettings.clinicName}`,
      `${tr(lang, 'Para: Administrador Master', 'Para: Administrador Master')} (${BOOTSTRAP_ADMIN_EMAIL})`,
      `${tr(lang, 'Tipo', 'Tipo')}: ${tipo}`,
      `${tr(lang, 'Barbero / Staff', 'Barbeiro / Equipe')}: ${reqName.trim() || tr(lang, '(Por completar)', '(A preencher)')}`,
      `${tr(lang, 'Correo profesional', 'E-mail profissional')}: ${email.trim().toLowerCase() || tr(lang, '(Por completar)', '(A preencher)')}`,
      reqNote.trim() ? `${tr(lang, 'Detalle', 'Detalhe')}: ${reqNote.trim()}` : '',
      `${tr(lang, 'Fecha', 'Data')}: ${new Date().toLocaleString(lang === 'pt-BR' ? 'pt-BR' : 'es-ES')}`,
      '',
      tr(
        lang,
        'Por favor emitir la clave token SHA-256 desde el App Administrador (/admin).',
        'Por favor emitir a chave token SHA-256 pelo App Administrador (/admin).',
      ),
    ]
      .filter(Boolean)
      .join('\n');
  }, [clinicSettings.clinicName, reqPurpose, reqName, email, reqNote, lang]);

  const gmailComposeUrl = useMemo(
    () => buildGmailComposeUrl(BOOTSTRAP_ADMIN_EMAIL, tokenRequestSubject, tokenRequestText),
    [tokenRequestSubject, tokenRequestText],
  );

  const handleCopyTokenRequest = async () => {
    try {
      await navigator.clipboard.writeText(tokenRequestText);
      setCopiedRequest(true);
      window.setTimeout(() => setCopiedRequest(false), 3000);
    } catch {
      setError(
        tr(
          lang,
          'No fue posible copiar el texto automáticamente.',
          'Não foi possível copiar o texto automaticamente.',
        ),
      );
    }
  };

  const handleSendTokenRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (reqName.trim().length < 2) {
      setError(tr(lang, 'Ingresa tu nombre completo.', 'Informe seu nome completo.'));
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError(
        tr(lang, 'Ingresa un correo profesional válido.', 'Informe um e-mail profissional válido.'),
      );
      return;
    }

    setSubmittingReq(true);
    try {
      let currentUser = user;
      if (!currentUser) {
        currentUser = await onSignIn();
      }

      const selectedShop = registeredShops.find((s) => s.shopId === selectedShopId);
      const result = await submitTokenRequest({
        user: currentUser,
        requesterName: reqName,
        requesterEmail: email,
        purpose: reqPurpose,
        note: reqNote,
        clinicName: selectedShop?.shopName || clinicSettings.clinicName,
        shopId: selectedShop?.shopId || 'default',
        shopName: selectedShop?.shopName || clinicSettings.clinicName,
      });

      setReqResult(result);
    } catch {
      setError(
        tr(
          lang,
          'No fue posible enviar la solicitud. Usa el botón de Gmail Web abajo.',
          'Não foi possível enviar a solicitação. Use o botão do Gmail Web abaixo.',
        ),
      );
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetNotice(null);

    if (!email.trim() || !email.includes('@')) {
      setError(
        tr(
          lang,
          'Ingresa un correo electrónico autorizado válido.',
          'Informe um e-mail autorizado válido.',
        ),
      );
      return;
    }
    if (accessKey.trim().length < 4) {
      setError(
        tr(
          lang,
          'Ingresa la clave token emitida por el administrador.',
          'Informe a chave token emitida pelo administrador.',
        ),
      );
      return;
    }

    setLoading(true);
    try {
      let currentUser = user;
      if (!currentUser || currentUser.email?.toLowerCase() !== email.trim().toLowerCase()) {
        if (useEmailPasswordAuth) {
          if (password.trim().length < 6) {
            setError(
              tr(
                lang,
                'Ingresa tu contraseña (mínimo 6 caracteres) o usa Acceso con Google.',
                'Informe sua senha (mínimo 6 caracteres) ou use Acesso com Google.',
              ),
            );
            setLoading(false);
            return;
          }
          const authRes = await signInPatientWithEmail(email.trim(), password);
          if (!authRes.success || !authRes.user) {
            setError(
              authRes.message ||
                tr(
                  lang,
                  'No fue posible iniciar sesión con correo y contraseña.',
                  'Não foi possível entrar com e-mail e senha.',
                ),
            );
            setLoading(false);
            return;
          }
          currentUser = authRes.user;
        } else {
          currentUser = await onSignIn();
        }
        if (!currentUser) {
          setError(tr(lang, 'Autenticación cancelada.', 'Autenticação cancelada.'));
          setLoading(false);
          return;
        }
      }

      if (mode === 'token-reset') {
        const res = await redeemProfessionalRecoveryToken(currentUser, email, accessKey);
        if (!res.success || !res.member) {
          setError(
            res.error ||
              tr(lang, 'Token SHA-256 inválido o no autorizado.', 'Token SHA-256 inválido ou não autorizado.'),
          );
          setLoading(false);
          return;
        }
        await sendPatientPasswordResetEmail(email).catch(() => null);
        setResetNotice(
          tr(
            lang,
            `Acceso restablecido vía Hash SHA-256 (${formatHashFingerprint(res.hashHex || '')}).`,
            `Acesso redefinido via Hash SHA-256 (${formatHashFingerprint(res.hashHex || '')}).`,
          ),
        );
        onAuthenticatedStaff(res.member);
        return;
      }

      const result = await verifyProfessionalEmailAndKey(currentUser, email, accessKey);
      if (!result.success || !result.member) {
        setError(
          result.error ||
            tr(
              lang,
              'Acceso denegado. Solo barberos y administradores autorizados pueden ingresar.',
              'Acesso negado. Apenas barbeiros e administradores autorizados podem entrar.',
            ),
        );
        setLoading(false);
        return;
      }

      onAuthenticatedStaff(result.member);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(
              lang,
              'Error al validar el acceso profesional. Inténtalo nuevamente.',
              'Erro ao validar o acesso profissional. Tente novamente.',
            ),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] flex flex-col safe-bottom">
      <header className="bg-[#132B54] text-white safe-top">
        <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
          <BarbershopLogo inverted />
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label={tr(lang, 'Idioma', 'Idioma')}
              className="inline-flex p-0.5 rounded-lg bg-white/10 text-[11px] font-bold"
            >
              <button
                type="button"
                onClick={() => onChangeLang('pt-BR')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  lang === 'pt-BR' ? 'bg-[#C82333] text-white' : 'text-blue-200 hover:text-white'
                }`}
              >
                PT
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('es-VE')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  lang === 'es-VE' ? 'bg-[#C82333] text-white' : 'text-blue-200 hover:text-white'
                }`}
              >
                ES
              </button>
            </div>
            <button
              type="button"
              onClick={onBackToPatient}
              className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-blue-100 hover:text-white rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {tr(lang, 'Volver al portal de clientes', 'Voltar ao portal de clientes')}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Left Security Column */}
          <div className="lg:col-span-5 bg-gradient-to-br from-[#0E2144] via-[#132B54] to-[#1D3E78] text-white p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#FF6B78]">
                <Lock className="w-4 h-4" />
                {clinicSettings.clinicName}
              </div>
              <h1 className="text-2xl font-bold tracking-tight leading-snug">
                {tr(lang, 'Panel de Barbero / Administrador', 'Painel de Barbeiro / Administrador')}
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                {tr(
                  lang,
                  'Área restringida protegida por verificación de identidad y clave token cifrada (Hash SHA-256) emitida por el Administrador Master.',
                  'Área restrita protegida por verificação de identidade e chave token criptografada (Hash SHA-256) emitida pelo Administrador Master.',
                )}
              </p>

              <div className="grid grid-cols-2 lg:grid-cols-1 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-white/8 border border-white/12">
                  <ShieldCheck className="w-4 h-4 text-[#FF6B78] mb-1.5" />
                  <p className="text-xs font-semibold text-white">
                    {tr(lang, 'Aislamiento total', 'Isolamento total')}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {tr(
                      lang,
                      'Los clientes del portal no pueden acceder a la caja ni agenda interna.',
                      'Os clientes do portal não podem acessar o caixa nem a agenda interna.',
                    )}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white/8 border border-white/12">
                  <KeyRound className="w-4 h-4 text-[#FF6B78] mb-1.5" />
                  <p className="text-xs font-semibold text-white">
                    {tr(lang, 'Token por Hash SHA-256', 'Token por Hash SHA-256')}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {tr(
                      lang,
                      `Solicitudes dirigidas al ADM (${BOOTSTRAP_ADMIN_EMAIL}).`,
                      `Solicitações enviadas ao ADM (${BOOTSTRAP_ADMIN_EMAIL}).`,
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/12 flex items-center gap-2 text-xs text-slate-300">
              <ShieldAlert className="w-4 h-4 text-[#FF6B78] shrink-0" />
              <span>
                {tr(
                  lang,
                  'Las claves se validan exclusivamente mediante hash SHA-256.',
                  'As chaves são validadas exclusivamente por hash SHA-256.',
                )}
              </span>
            </div>
          </div>

          {/* Right Form Column */}
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
            {/* 3-Tab Mode Switch */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setResetNotice(null);
                }}
                className={`min-h-[42px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                {tr(lang, 'Ingresar', 'Entrar')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('token-reset');
                  setError(null);
                  setResetNotice(null);
                }}
                className={`min-h-[42px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'token-reset'
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                {tr(lang, 'Restablecer', 'Redefinir')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('request-token');
                  setError(null);
                  setResetNotice(null);
                  setReqResult(null);
                }}
                className={`min-h-[42px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'request-token'
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                {tr(lang, 'Solicitar Token', 'Solicitar Token')}
              </button>
            </div>

            {mode === 'request-token' ? (
              <form onSubmit={handleSendTokenRequest} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-[#0F1D3A]">
                    {tr(lang, 'Solicitar clave token al ADM', 'Solicitar chave token ao ADM')}
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    {tr(
                      lang,
                      'Se registra en tiempo real en el buzón Master y se dirige a',
                      'Registrada em tempo real na caixa Master e direcionada a',
                    )}{' '}
                    <strong className="font-mono text-[#0F1D3A]">{BOOTSTRAP_ADMIN_EMAIL}</strong>.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    {error}
                  </div>
                )}

                {reqResult ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2 text-xs text-[#7F1D1D]">
                      <div className="flex items-center gap-2 font-bold text-sm text-[#0F1D3A]">
                        <CheckCircle2 className="w-4 h-4 text-[#C82333] shrink-0" />
                        {reqResult.emailDelivered
                          ? tr(
                              lang,
                              'Solicitud enviada al correo y al panel Master',
                              'Solicitação enviada por e-mail e ao painel Master',
                            )
                          : reqResult.savedInAdminPanel
                            ? tr(
                                lang,
                                'Solicitud recibida en el panel Master',
                                'Solicitação recebida no painel Master',
                              )
                            : tr(
                                lang,
                                'Solicitud preparada para envío por Gmail',
                                'Solicitação preparada para envio via Gmail',
                              )}
                      </div>
                      <p className="leading-relaxed">
                        {reqResult.emailDelivered ? (
                          <>
                            {tr(
                              lang,
                              'Enviamos el correo automático a',
                              'Enviamos o e-mail automático para',
                            )}{' '}
                            <strong className="font-mono">{reqResult.targetAdminEmail}</strong>{' '}
                            {tr(
                              lang,
                              'y la solicitud ya aparece en tiempo real en el acceso Master.',
                              'e a solicitação já aparece em tempo real no acesso Master.',
                            )}
                          </>
                        ) : reqResult.savedInAdminPanel ? (
                          <>
                            {tr(
                              lang,
                              'Tu solicitud ya llegó en tiempo real al buzón del gestor',
                              'Sua solicitação chegou em tempo real à caixa do gestor',
                            )}{' '}
                            (<strong className="font-mono">{reqResult.targetAdminEmail}</strong>){' '}
                            {tr(
                              lang,
                              'dentro del panel Master. Para enviar también copia directa a su Gmail, pulsa el botón de abajo:',
                              'dentro do painel Master. Para enviar também cópia direta ao Gmail dele, clique abaixo:',
                            )}
                          </>
                        ) : (
                          <>
                            {tr(
                              lang,
                              'Pulsa Enviar por Gmail Web para enviar la solicitud directamente a',
                              'Clique em Enviar pelo Gmail Web para enviar diretamente a',
                            )}{' '}
                            <strong className="font-mono">{reqResult.targetAdminEmail}</strong>.
                          </>
                        )}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <a
                        href={gmailComposeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[46px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Mail className="w-4 h-4 shrink-0" />
                        {tr(lang, 'Enviar por Gmail Web', 'Enviar pelo Gmail Web')}
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyTokenRequest()}
                        className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-4 h-4 shrink-0" />
                        {copiedRequest
                          ? tr(lang, 'Solicitud copiada', 'Solicitação copiada')
                          : tr(lang, 'Copiar solicitud', 'Copiar solicitação')}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setReqResult(null);
                        setMode('login');
                      }}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {tr(lang, 'Ya tengo mi token → Ingresar', 'Já tenho meu token → Entrar')}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setReqPurpose('recovery')}
                        className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                          reqPurpose === 'recovery'
                            ? 'bg-[#132B54] text-white'
                            : 'text-slate-600 hover:text-[#0F1D3A]'
                        }`}
                      >
                        {tr(lang, 'Restablecimiento', 'Redefinição')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReqPurpose('access')}
                        className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                          reqPurpose === 'access'
                            ? 'bg-[#C82333] text-white'
                            : 'text-slate-600 hover:text-[#0F1D3A]'
                        }`}
                      >
                        {tr(lang, 'Acceso inicial', 'Acesso inicial')}
                      </button>
                    </div>

                    {registeredShops.length > 0 && (
                      <div>
                        <label
                          htmlFor="req-shop-select"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          {tr(lang, 'Barbería asignada', 'Barbearia vinculada')}
                        </label>
                        <select
                          id="req-shop-select"
                          value={selectedShopId}
                          onChange={(e) => setSelectedShopId(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                        >
                          {registeredShops.map((shop) => (
                            <option key={shop.shopId} value={shop.shopId}>
                              {shop.shopName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="req-prof-name"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        {tr(
                          lang,
                          'Nombre del barbero / administrador *',
                          'Nome do barbeiro / administrador *',
                        )}
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="req-prof-name"
                          type="text"
                          required
                          value={reqName}
                          onChange={(e) => setReqName(e.target.value)}
                          placeholder={tr(lang, 'Nombre y Apellido', 'Nome e Sobrenome')}
                          className="w-full min-h-[46px] pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="req-prof-email"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        {tr(lang, 'Correo del equipo *', 'E-mail da equipe *')}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="req-prof-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={tr(lang, 'barbero@dominio.com', 'barbeiro@dominio.com')}
                          className="w-full min-h-[46px] pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="req-prof-note"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        {tr(lang, 'Estación o motivo (opcional)', 'Cadeira ou motivo (opcional)')}
                      </label>
                      <input
                        id="req-prof-note"
                        type="text"
                        value={reqNote}
                        onChange={(e) => setReqNote(e.target.value)}
                        placeholder={tr(
                          lang,
                          'Ej.: Silla 02 · Nuevo dispositivo',
                          'Ex.: Cadeira 02 · Novo dispositivo',
                        )}
                        className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submittingReq}
                      className="w-full min-h-[48px] px-4 text-sm font-semibold text-white bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      {submittingReq
                        ? tr(lang, 'Enviando solicitud al ADM...', 'Enviando solicitação ao ADM...')
                        : tr(
                            lang,
                            `Enviar solicitud a ${BOOTSTRAP_ADMIN_EMAIL}`,
                            `Enviar solicitação para ${BOOTSTRAP_ADMIN_EMAIL}`,
                          )}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <a
                        href={gmailComposeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[#0F1D3A] hover:text-[#C82333]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {tr(lang, 'Abrir directamente en Gmail Web', 'Abrir direto no Gmail Web')}
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyTokenRequest()}
                        className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-[#0F1D3A] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedRequest
                          ? tr(lang, 'Copiado', 'Copiado')
                          : tr(lang, 'Copiar texto', 'Copiar texto')}
                      </button>
                    </div>
                  </>
                )}
              </form>
            ) : (
              <>
                <div>
                  <h2 className="text-lg font-bold text-[#0F1D3A]">
                    {mode === 'login'
                      ? tr(lang, 'Validar correo y clave token', 'Validar e-mail e chave token')
                      : tr(
                          lang,
                          'Restablecer acceso con token del ADM',
                          'Redefinir acesso com token do ADM',
                        )}
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    {mode === 'login'
                      ? tr(
                          lang,
                          'Ingresa tu correo autorizado y la clave token emitida para el equipo.',
                          'Informe seu e-mail autorizado e a chave token emitida para a equipe.',
                        )
                      : tr(
                          lang,
                          'Pega la nueva clave token emitida por el administrador (validada por hash SHA-256).',
                          'Cole a nova chave token emitida pelo administrador (validada via hash SHA-256).',
                        )}
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    {error}
                  </div>
                )}

                {resetNotice && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{resetNotice}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="staff-email"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      {tr(lang, 'Correo autorizado', 'E-mail autorizado')}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staff-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={tr(lang, 'barbero@dominio.com', 'barbeiro@dominio.com')}
                        className="w-full min-h-[46px] pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                      />
                    </div>
                  </div>

                  {/* Auth method toggle: Google (Web) or Email + Password (Android APK / WebView) */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      {preferNativeEmailAuth
                        ? tr(lang, 'App Android (Correo+Clave):', 'App Android (E-mail+Senha):')
                        : tr(lang, 'Método de identidad:', 'Método de identidade:')}
                    </span>
                    <div className="inline-flex p-0.5 rounded-lg bg-slate-100">
                      {!preferNativeEmailAuth && (
                        <button
                          type="button"
                          onClick={() => setUseEmailPasswordAuth(false)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            !useEmailPasswordAuth
                              ? 'bg-white text-[#132B54] shadow-xs'
                              : 'text-slate-500 hover:text-[#132B54]'
                          }`}
                        >
                          Google
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setUseEmailPasswordAuth(true)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          useEmailPasswordAuth
                            ? 'bg-white text-[#132B54] shadow-xs'
                            : 'text-slate-500 hover:text-[#132B54]'
                        }`}
                      >
                        {tr(lang, 'Correo y Contraseña', 'E-mail e Senha')}
                      </button>
                    </div>
                  </div>

                  {useEmailPasswordAuth && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="staff-password"
                          className="text-xs font-medium text-slate-700"
                        >
                          {tr(lang, 'Contraseña de tu cuenta', 'Senha da sua conta')}
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!email.trim() || !email.includes('@')) {
                              setError(
                                tr(
                                  lang,
                                  'Escribe tu correo primero para enviar el enlace de contraseña.',
                                  'Informe seu e-mail primeiro para enviar o link de senha.',
                                ),
                              );
                              return;
                            }
                            try {
                              await sendPatientPasswordResetEmail(email.trim());
                              setResetNotice(
                                tr(
                                  lang,
                                  `Enlace de creación/redefinición enviado a ${email.trim()}.`,
                                  `Link de criação/redefinição enviado para ${email.trim()}.`,
                                ),
                              );
                            } catch {
                              setError(
                                tr(
                                  lang,
                                  'No fue posible enviar el enlace de contraseña.',
                                  'Não foi possível enviar o link de senha.',
                                ),
                              );
                            }
                          }}
                          className="text-[11px] font-semibold text-[#C82333] hover:underline cursor-pointer"
                        >
                          {tr(lang, 'Crear / redefinir contraseña', 'Criar / redefinir senha')}
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="staff-password"
                          type="password"
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[46px] pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="staff-key" className="text-xs font-medium text-slate-700">
                        {mode === 'login'
                          ? tr(lang, 'Clave token de acceso', 'Chave token de acesso')
                          : tr(
                              lang,
                              'Clave token de restablecimiento (ADM)',
                              'Chave token de redefinição (ADM)',
                            )}
                      </label>
                      {hashPreview && (
                        <span className="text-[11px] font-mono text-slate-400">
                          SHA-256: {hashPreview}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staff-key"
                        type={showKey ? 'text' : 'password'}
                        required
                        value={accessKey}
                        onChange={(e) => void handleKeyChange(e.target.value)}
                        placeholder={
                          mode === 'login'
                            ? tr(lang, 'Ej.: BRB-XXXX-XXXX', 'Ex.: BRB-XXXX-XXXX')
                            : tr(lang, 'Ej.: TOK-XXXX-XXXX-XXXX', 'Ex.: TOK-XXXX-XXXX-XXXX')
                        }
                        className="w-full min-h-[46px] pl-10 pr-12 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={
                          showKey
                            ? tr(lang, 'Ocultar clave', 'Ocultar chave')
                            : tr(lang, 'Mostrar clave', 'Mostrar chave')
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-[#0F1D3A] cursor-pointer"
                      >
                        {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-5 text-sm font-semibold text-white bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 rounded-xl transition-colors cursor-pointer active:scale-[0.99]"
                  >
                    {loading
                      ? tr(lang, 'Verificando hash SHA-256...', 'Verificando hash SHA-256...')
                      : mode === 'login'
                        ? tr(
                            lang,
                            'Validar y abrir panel de barbería',
                            'Validar e abrir painel da barbearia',
                          )
                        : tr(
                            lang,
                            'Validar token SHA-256 y restablecer acceso',
                            'Validar token SHA-256 e redefinir acesso',
                          )}
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {tr(lang, '¿Necesitas una nueva clave token?', 'Precisa de uma nova chave token?')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('request-token');
                      setError(null);
                      setReqResult(null);
                    }}
                    className="font-semibold text-[#C82333] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {tr(lang, `Solicitar a ${BOOTSTRAP_ADMIN_EMAIL} →`, `Solicitar para ${BOOTSTRAP_ADMIN_EMAIL} →`)}
                  </button>
                </div>

                {!clinicInitialized && (
                  <p className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 leading-relaxed">
                    {tr(
                      lang,
                      '¿Eres el Administrador Master? Inicia sesión en /admin para inicializar la barbería y emitir tokens SHA-256.',
                      'É o Administrador Master? Acesse /admin para inicializar a barbearia e emitir tokens SHA-256.',
                    )}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
