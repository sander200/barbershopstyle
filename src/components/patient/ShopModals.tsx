import React from 'react';
import { CheckCircle2, ShieldCheck, Store, X } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import {
  LIMITS,
  type Appointment,
  type BarbershopProfile,
  type CurrencyCode,
  type RegionCode,
} from '../../types/clinic';
import { extractServicePricing, formatCurrency } from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';

interface PaymentProofModalProps {
  appointment: Appointment;
  currency: CurrencyCode;
  region: RegionCode;
  lang: AppLanguage;
  paymentMethods: string[];
  proofMethodDraft: string;
  proofRefDraft: string;
  savingProof: boolean;
  onChangeMethod: (val: string) => void;
  onChangeRef: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function PaymentProofModal({
  appointment,
  currency,
  region,
  lang,
  paymentMethods,
  proofMethodDraft,
  proofRefDraft,
  savingProof,
  onChangeMethod,
  onChangeRef,
  onSubmit,
  onClose,
}: PaymentProofModalProps) {
  const pr = extractServicePricing(appointment, currency);
  const cur = pr.currency;
  useEscapeKey(true, onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(
        lang,
        'Registrar comprobante de pago del 15%',
        'Informar comprovante de pagamento de 15%',
      )}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden safe-bottom">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0F1D3A]">
              {tr(lang, 'Registrar Comprobante (15%)', 'Informar Comprovante (15%)')}
            </h3>
            <p className="text-xs text-slate-500 font-mono">{appointment.protocol}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={onSubmit} className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs space-y-1">
            <p className="font-bold text-[#0F1D3A]">{pr.serviceName}</p>
            <p className="text-[#991B1B]">
              {tr(lang, 'Cuota de confirmación (15%):', 'Taxa de confirmação (15%):')}{' '}
              <strong className="font-mono">{formatCurrency(pr.deposit15, cur)}</strong> ·{' '}
              {tr(lang, 'Restante en local (85%):', 'Restante no local (85%):')}{' '}
              <strong className="font-mono">{formatCurrency(pr.balance85, cur)}</strong>
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr(lang, 'Método utilizado', 'Forma utilizada')}
            </label>
            <select
              value={proofMethodDraft}
              onChange={(e) => onChangeMethod(e.target.value)}
              className="w-full min-h-[44px] px-3 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr(
                lang,
                'Número de referencia / comprobante *',
                'Código de referência / comprovante *',
              )}
            </label>
            <input
              type="text"
              required
              maxLength={LIMITS.medications}
              value={proofRefDraft}
              onChange={(e) => onChangeRef(e.target.value)}
              placeholder={region === 'BR' ? 'Ex.: PIX #998241' : 'Ej.: Transferencia #998241'}
              className="w-full min-h-[44px] px-3 text-sm font-mono border border-slate-300 rounded-xl"
            />
          </div>

          <button
            type="submit"
            disabled={savingProof}
            className="w-full min-h-[46px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#FF6B78]" />
            {savingProof
              ? tr(lang, 'Guardando...', 'Salvando...')
              : tr(
                  lang,
                  'Enviar comprobante para validación',
                  'Enviar comprovante para validação',
                )}
          </button>
        </form>
      </div>
    </div>
  );
}

interface ShopSwitcherModalProps {
  registeredShops: BarbershopProfile[];
  activeShop: BarbershopProfile;
  clientMemberShopSlugs: string[];
  customShopInput: string;
  lang: AppLanguage;
  onChangeCustomInput: (val: string) => void;
  onSelectShop: (shop: BarbershopProfile) => void;
  onNotifyNotFound: (query: string) => void;
  onClose: () => void;
}

export function ShopSwitcherModal({
  registeredShops,
  activeShop,
  clientMemberShopSlugs,
  customShopInput,
  lang,
  onChangeCustomInput,
  onSelectShop,
  onNotifyNotFound,
  onClose,
}: ShopSwitcherModalProps) {
  useEscapeKey(true, onClose);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Seleccionar barbería', 'Selecionar barbearia')}
      className="fixed inset-0 z-50 bg-[#0B1730]/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#C82333]" />
            <h3 className="text-base font-bold text-[#132B54]">
              {tr(lang, 'Elige tu Barbería', 'Escolha sua Barbearia')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            {tr(
              lang,
              'Cada barbería mantiene su propia agenda, barberos, precios BR/VE y clave PIX. Al visitar otra barbería registrada deberás confirmar tu adhesión como cliente.',
              'Cada barbearia mantém sua própria agenda, barbeiros, preços BR/VE e chave PIX. Ao visitar outra barbearia cadastrada você deverá confirmar sua adesão como cliente.',
            )}
          </p>

          <div className="space-y-2 max-h-60 overflow-y-auto overscroll-contain">
            {registeredShops.map((shop) => {
              const isCurrent = shop.shopId === activeShop.shopId;
              const isMember = clientMemberShopSlugs.includes(shop.slug);
              return (
                <button
                  key={shop.shopId}
                  type="button"
                  onClick={() => onSelectShop(shop)}
                  className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#EEF3FA] border-[#132B54]'
                      : 'bg-white border-slate-200 hover:border-[#C82333]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F1D3A] truncate">{shop.shopName}</p>
                    <p className="text-[11px] text-slate-500">
                      {shop.barbers.length}{' '}
                      {shop.barbers.length === 1
                        ? tr(lang, 'barbero', 'barbeiro')
                        : tr(lang, 'barberos', 'barbeiros')}
                      {shop.pixKey ? ` · PIX: ${shop.pixKey}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold shrink-0 ${
                      isCurrent
                        ? 'text-[#132B54]'
                        : isMember
                          ? 'text-emerald-700'
                          : 'text-[#C82333]'
                    }`}
                  >
                    {isCurrent
                      ? tr(lang, 'Actual', 'Atual')
                      : isMember
                        ? tr(lang, 'Adherido', 'Aderido')
                        : tr(lang, 'Adherirme →', 'Aderir →')}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customShopInput.trim()) return;
              const matched = registeredShops.find(
                (s) => s.shopName.toLowerCase() === customShopInput.trim().toLowerCase(),
              );
              if (matched) {
                onSelectShop(matched);
              } else {
                onNotifyNotFound(customShopInput.trim());
              }
              onChangeCustomInput('');
            }}
            className="pt-3 border-t border-slate-100 flex gap-2"
          >
            <input
              type="text"
              value={customShopInput}
              onChange={(e) => onChangeCustomInput(e.target.value)}
              placeholder={tr(lang, 'Buscar nombre de barbería...', 'Buscar nome da barbearia...')}
              className="flex-1 min-h-[42px] px-3 text-xs border border-slate-300 rounded-xl"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-[#132B54] text-white text-xs font-semibold cursor-pointer"
            >
              {tr(lang, 'Buscar', 'Buscar')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

interface PendingAdherenceModalProps {
  shop: BarbershopProfile;
  lang: AppLanguage;
  onCancel: () => void;
  onConfirm: (shop: BarbershopProfile) => void;
}

export function PendingAdherenceModal({
  shop,
  lang,
  onCancel,
  onConfirm,
}: PendingAdherenceModalProps) {
  useEscapeKey(true, onCancel);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Confirmar adhesión como cliente', 'Confirmar adesão como cliente')}
      className="fixed inset-0 z-50 bg-[#0B1730]/65 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xl">
        <div className="h-[3px] w-full barber-pole-stripe" aria-hidden="true" />
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[#EEF3FA] text-[#132B54] flex items-center justify-center shrink-0">
              <Store className="w-5 h-5 text-[#C82333]" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#132B54]">
                {tr(lang, 'Confirmar adhesión como cliente', 'Confirmar adesão como cliente')}
              </h3>
              <p className="text-xs text-slate-500">{shop.shopName}</p>
            </div>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {tr(
              lang,
              `Estás ingresando a otra barbería que utiliza Barbershopstyle (${shop.shopName}). Confirma tu adhesión como cliente para ver su equipo de barberos, horarios disponibles y clave PIX de pago.`,
              `Você está entrando em outra barbearia que utiliza Barbershopstyle (${shop.shopName}). Confirme sua adesão como cliente para acessar os barbeiros, horários disponíveis e a chave PIX de pagamento.`,
            )}
          </p>
          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              {tr(lang, 'Cancelar', 'Cancelar')}
            </button>
            <button
              type="button"
              onClick={() => onConfirm(shop)}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {tr(lang, 'Confirmar adhesión', 'Confirmar adesão')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
