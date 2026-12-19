import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Store,
  UserPlus,
  X,
} from 'lucide-react';
import {
  registerPatientWithEmail,
  sendPatientPasswordResetEmail,
  signInPatientWithEmail,
} from '../services/clinicService';
import { generateSecurePassword } from '../utils/crypto';
import { tr, type AppLanguage } from '../utils/i18n';
import { shouldPrioritizeEmailPasswordAuth } from '../utils/platform';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { BarbershopLogo } from './MedicareLogo';

import type { BarbershopProfile } from '../types/clinic';

type AuthMode = 'login' | 'register' | 'reset';

interface PatientAuthModalProps {
  initialMode?: AuthMode;
  lang?: AppLanguage;
  defaultShopName?: string;
  registeredShops?: BarbershopProfile[];
  onShopSelected?: (shopName: string) => void;
  onClose: () => void;
  onGoogleSignIn: () => Promise<User | null>;
  onSuccess: (message?: string) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  onOpenProfessionalGate?: () => void;
}

export function PatientAuthModal({
  initialMode = 'login',
  lang = 'es-VE',
  defaultShopName = 'Barbershopstyle',
  registeredShops = [],
  onShopSelected,
  onClose,
  onGoogleSignIn,
  onSuccess,
  onNotify,
  onOpenProfessionalGate,
}: PatientAuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [selectedShopName, setSelectedShopName] = useState(defaultShopName);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState(() => generateSecurePassword(16));
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preferEmailPassword = shouldPrioritizeEmailPasswordAuth();
  useEscapeKey(true, onClose);

  const handleCopySecurePassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      onNotify(tr(lang, 'Contraseña segura copiada.', 'Senha segura copiada.'));
    } catch {
      onNotify(
        tr(
          lang,
          'Selecciona y copia la contraseña manualmente.',
          'Selecione e copie a senha manualmente.',
        ),
        'error',
      );
    }
  };

  const handleGenerateForSignup = () => {
    const next = generateSecurePassword(16);
    setPassword(next);
    setShowPassword(true);
    onNotify(tr(lang, 'Contraseña segura generada.', 'Senha segura gerada.'));
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      const signed = await onGoogleSignIn();
      if (signed) {
        if (selectedShopName.trim() && onShopSelected) {
          onShopSelected(selectedShopName.trim());
        }
        onSuccess(tr(lang, 'Acceso confirmado.', 'Acesso confirmado.'));
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        const res = await signInPatientWithEmail(email, password);
        if (!res.success) {
          setError(
            res.message ||
              tr(lang, 'No fue posible iniciar sesión.', 'Não foi possível entrar na conta.'),
          );
          return;
        }
        onSuccess(tr(lang, 'Bienvenido(a) de nuevo.', 'Bem-vindo(a) de volta.'));
        onClose();
        return;
      }

      if (mode === 'register') {
        if (fullName.trim().length < 2) {
          setError(tr(lang, 'Ingresa tu nombre completo.', 'Informe seu nome completo.'));
          return;
        }
        if (selectedShopName.trim().length < 2) {
          setError(
            tr(
              lang,
              'Indica el nombre de la barbería a la que te registras.',
              'Informe o nome da barbearia em que está se cadastrando.',
            ),
          );
          return;
        }
        if (password.length < 6) {
          setError(
            tr(
              lang,
              'Usa una contraseña de al menos 6 caracteres o genera una contraseña segura.',
              'Use uma senha com pelo menos 6 caracteres ou gere uma senha segura.',
            ),
          );
          return;
        }
        const res = await registerPatientWithEmail(fullName, email, password);
        if (!res.success) {
          setError(
            res.message ||
              tr(lang, 'No fue posible crear la cuenta.', 'Não foi possível criar a conta.'),
          );
          return;
        }
        if (onShopSelected) {
          onShopSelected(selectedShopName.trim());
        }
        onSuccess(res.message || tr(lang, 'Cuenta creada con éxito.', 'Conta criada com sucesso.'));
        onClose();
        return;
      }

      const freshPwd = generateSecurePassword(16);
      setGeneratedPassword(freshPwd);
      const res = await sendPatientPasswordResetEmail(email);
      if (!res.success) {
        setError(
          res.message ||
            tr(
              lang,
              'No fue posible enviar el correo de restablecimiento.',
              'Não foi possível enviar o e-mail de redefinição.',
            ),
        );
        return;
      }
      setResetSentTo(email.trim().toLowerCase());
      onNotify(
        tr(
          lang,
          `Enlace de restablecimiento enviado a ${email.trim().toLowerCase()}.`,
          `Link de redefinição enviado para ${email.trim().toLowerCase()}.`,
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Cuenta de Cliente', 'Conta de Cliente')}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>

        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <BarbershopLogo />
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#0F1D3A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 safe-bottom overflow-y-auto overscroll-contain space-y-5">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'login', label: tr(lang, 'Ingresar', 'Entrar') },
                { id: 'register', label: tr(lang, 'Crear cuenta', 'Criar conta') },
                { id: 'reset', label: tr(lang, 'Restablecer', 'Redefinir') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                  setResetSentTo(null);
                }}
                className={`min-h-[40px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === tab.id
                    ? 'bg-white text-[#0F1D3A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F1D3A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
            >
              {error}
            </div>
          )}

          {mode !== 'reset' && !preferEmailPassword && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogle()}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-[#0F1D3A] flex items-center justify-center gap-2.5 transition-colors cursor-pointer active:scale-[0.99]"
              >
                <ShieldCheck className="w-4 h-4 text-[#C82333]" />
                {tr(lang, 'Continuar con Google', 'Continuar com Google')}
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="flex-1 h-px bg-slate-200" />
                <span>
                  {tr(lang, 'o con correo y contraseña', 'ou com e-mail e senha')}
                </span>
                <span className="flex-1 h-px bg-slate-200" />
              </div>
            </>
          )}

          {mode !== 'reset' && preferEmailPassword && (
            <div className="p-3 rounded-xl bg-[#EEF3FA] border border-blue-200/70 text-[11px] text-[#132B54] font-medium">
              {tr(
                lang,
                'Modo App Android: usa Correo y Contraseña para acceso directo y estable.',
                'Modo App Android: use E-mail e Senha para acesso direto e estável.',
              )}
            </div>
          )}

          {mode === 'reset' && resetSentTo ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2">
                <div className="flex items-center gap-2 text-[#C82333] font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {tr(lang, 'Correo de restablecimiento enviado', 'E-mail de redefinição enviado')}
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {tr(lang, 'Abre el enlace enviado a', 'Abra o link enviado para')}{' '}
                  <strong className="font-mono">{resetSentTo}</strong>{' '}
                  {tr(
                    lang,
                    'y usa la contraseña segura generada por el sistema:',
                    'e utilize a senha segura gerada pelo sistema:',
                  )}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    {tr(lang, 'Contraseña segura generada', 'Senha segura gerada')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setGeneratedPassword(generateSecurePassword(16))}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#C82333] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {tr(lang, 'Generar otra', 'Gerar outra')}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2.5 rounded-lg bg-white border border-slate-200 font-mono text-sm font-bold text-[#0F1D3A] select-all truncate">
                    {generatedPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopySecurePassword(generatedPassword)}
                    className="min-h-[44px] px-3.5 rounded-lg bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    {tr(lang, 'Copiar', 'Copiar')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setResetSentTo(null);
                  setMode('login');
                }}
                className="w-full min-h-[46px] rounded-xl bg-[#132B54] text-white text-sm font-semibold cursor-pointer"
              >
                {tr(lang, 'Volver a Ingresar', 'Voltar para Entrar')}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {tr(lang, 'Nombre completo', 'Nome completo')}
                    </label>
                    <div className="relative">
                      <UserPlus className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={tr(lang, 'Tu nombre completo', 'Seu nome completo')}
                        className="w-full min-h-[46px] pl-10 pr-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {tr(lang, 'Nombre de tu barbería *', 'Nome da sua barbearia *')}
                    </label>
                    <div className="relative">
                      <Store className="w-4 h-4 text-[#C82333] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        required
                        list="registered-barbershops-list"
                        value={selectedShopName}
                        onChange={(e) => setSelectedShopName(e.target.value)}
                        placeholder={tr(
                          lang,
                          'Escribe o elige el nombre de la barbería',
                          'Digite ou escolha o nome da barbearia',
                        )}
                        className="w-full min-h-[46px] pl-10 pr-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                      />
                      <datalist id="registered-barbershops-list">
                        {registeredShops.map((shop) => (
                          <option key={shop.slug} value={shop.shopName} />
                        ))}
                      </datalist>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {tr(
                        lang,
                        'Si luego reservas en otra barbería de la red, te pediremos confirmar tu adhesión.',
                        'Se depois agendar em outra barbearia da rede, pediremos confirmação de adesão.',
                      )}
                    </p>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {tr(lang, 'Correo electrónico del cliente', 'E-mail do cliente')}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={tr(lang, 'cliente@correo.com', 'cliente@email.com')}
                    className="w-full min-h-[46px] pl-10 pr-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      {tr(lang, 'Contraseña', 'Senha')}
                    </label>
                    {mode === 'register' ? (
                      <button
                        type="button"
                        onClick={handleGenerateForSignup}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#C82333] hover:underline cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {tr(lang, 'Generar contraseña segura', 'Gerar senha segura')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError(null);
                        }}
                        className="text-xs font-medium text-[#C82333] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Olvidé mi contraseña', 'Esqueci minha senha')}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[46px] pl-10 pr-12 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C82333]/25 focus:border-[#C82333]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={
                        showPassword
                          ? tr(lang, 'Ocultar contraseña', 'Ocultar senha')
                          : tr(lang, 'Mostrar contraseña', 'Mostrar senha')
                      }
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'reset' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {tr(lang, 'Contraseña segura sugerida', 'Senha segura sugerida')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGeneratedPassword(generateSecurePassword(16))}
                      className="text-[#C82333] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {tr(lang, 'Nueva', 'Nova')}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-[#0F1D3A] truncate">
                      {generatedPassword}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopySecurePassword(generatedPassword)}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-200 hover:bg-slate-300 text-[#0F1D3A] text-xs font-semibold cursor-pointer"
                    >
                      {tr(lang, 'Copiar', 'Copiar')}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer active:scale-[0.99]"
              >
                {loading
                  ? tr(lang, 'Procesando...', 'Processando...')
                  : mode === 'login'
                    ? tr(lang, 'Ingresar a mi cuenta', 'Entrar na minha conta')
                    : mode === 'register'
                      ? tr(lang, 'Crear cuenta de cliente', 'Criar conta de cliente')
                      : tr(
                          lang,
                          'Enviar restablecimiento a mi correo',
                          'Enviar redefinição para meu e-mail',
                        )}
              </button>
            </form>
          )}

          {onOpenProfessionalGate && (
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                {tr(lang, '¿Eres barbero o administrador?', 'É barbeiro ou administrador?')}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfessionalGate();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1D3A] hover:text-[#C82333] transition-colors whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {tr(lang, 'Acceso Barbero (Token)', 'Acesso Barbeiro (Token)')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
