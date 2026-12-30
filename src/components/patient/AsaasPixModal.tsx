import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Appointment, CurrencyCode } from '../../types/clinic';
import {
  checkAsaasPaymentStatus,
  createAsaasDepositCharge,
  submitClientPaymentProof,
  type AsaasChargeResponse,
} from '../../services/clinicService';
import { extractServicePricing, formatCurrency } from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';
import { useEscapeKey } from '../../hooks/useEscapeKey';

export interface AsaasPixModalProps {
  appointment: Appointment;
  shopName: string;
  fallbackPixKey: string;
  lang: AppLanguage;
  currency: CurrencyCode;
  onClose: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AsaasPixModal({
  appointment,
  shopName,
  fallbackPixKey,
  lang,
  currency,
  onClose,
  onNotify,
}: AsaasPixModalProps) {
  useEscapeKey(true, onClose);

  const pricing = extractServicePricing(appointment, currency, shopName);
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [loadingCharge, setLoadingCharge] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [charge, setCharge] = useState<AsaasChargeResponse | null>(null);
  const [paidConfirmed, setPaidConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGeneratePix = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoadingCharge(true);
    try {
      const res = await createAsaasDepositCharge({
        appointmentId: appointment.id,
        protocol: appointment.protocol,
        shopName,
        serviceName: pricing.serviceName,
        customerName: appointment.patientName,
        customerEmail: appointment.patientEmail,
        customerPhone: appointment.patientWhatsapp,
        customerCpfCnpj: cpfCnpj,
        deposit15Brl: pricing.deposit15,
        dueDate: appointment.date,
      });

      if (!res.ok || !res.paymentId) {
        setErrorMsg(
          res.error ||
            tr(
              lang,
              'No fue posible generar el cobro PIX en Asaas ahora. Usa la clave PIX manual de la barbería.',
              'Não foi possível gerar a cobrança PIX no Asaas agora. Utilize a chave PIX direta da barbearia.',
            ),
        );
        return;
      }

      setCharge(res);

      // Attach ASAAS payment reference to the appointment automatically
      await submitClientPaymentProof(appointment, `ASAAS:${res.paymentId}`, 'PIX (Asaas)').catch(
        () => null,
      );

      onNotify(
        tr(
          lang,
          'QR Code PIX generado vía Asaas. Realiza el pago del 15% para confirmar tu cita.',
          'QR Code PIX gerado via Asaas. Efetue o pagamento dos 15% para confirmar seu horário.',
        ),
      );
    } finally {
      setLoadingCharge(false);
    }
  };

  const handleCopyPayload = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(label);
    } catch {
      onNotify(
        tr(lang, 'Copia el código manualmente.', 'Copie o código manualmente.'),
        'error',
      );
    }
  };

  const handleCheckStatus = async () => {
    if (!charge?.paymentId) return;
    setCheckingStatus(true);
    try {
      const st = await checkAsaasPaymentStatus(charge.paymentId);
      if (st.ok && st.paid) {
        setPaidConfirmed(true);
        onNotify(
          tr(
            lang,
            '¡Pago PIX del 15% confirmado en Asaas! El barbero ya puede validar tu cita.',
            'Pagamento PIX de 15% confirmado no Asaas! Sua reserva será validada pelo barbeiro.',
          ),
        );
      } else {
        onNotify(
          tr(
            lang,
            `Estado actual en Asaas: ${st.status || 'PENDING'}. Aguardando confirmación del banco.`,
            `Status atual no Asaas: ${st.status || 'PENDING'}. Aguardando compensação do PIX.`,
          ),
        );
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Pago PIX 15% vía Asaas', 'Pagamento PIX 15% via Asaas')}
      className="fixed inset-0 z-50 bg-[#0E2144]/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden my-auto">
        <div className="bg-[#132B54] text-white px-5 py-4 border-b-4 border-[#C82333] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-[#FF6B78]" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                {tr(lang, 'Cobro PIX 15% · Asaas', 'Cobrança PIX 15% · Asaas')}
              </h3>
              <p className="text-[11px] text-blue-200 font-mono truncate">
                {appointment.protocol} · {formatCurrency(pricing.deposit15, 'BRL')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Cerrar', 'Fechar')}
            className="min-h-[44px] min-w-[44px] rounded-xl text-blue-200 hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-[#F6F8FC] border border-slate-200/80 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600">{pricing.serviceName}</span>
              <span className="font-mono font-bold text-[#0F1D3A]">
                {formatCurrency(pricing.totalPrice, 'BRL')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-[#C82333]">
                {tr(lang, 'Reserva inmediata (15%)', 'Reserva imediata (15%)')}
              </span>
              <span className="font-mono font-bold text-[#C82333]">
                {formatCurrency(pricing.deposit15, 'BRL')}
              </span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>{tr(lang, 'Saldo en local (85%)', 'Restante no local (85%)')}</span>
              <span className="font-mono">{formatCurrency(pricing.balance85, 'BRL')}</span>
            </div>
          </div>

          {!charge ? (
            <form onSubmit={handleGeneratePix} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tr(lang, 'CPF o CNPJ del pagador (requerido por Asaas) *', 'CPF ou CNPJ do pagador (exigido pelo Asaas) *')}
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={18}
                  value={cpfCnpj}
                  onChange={(e) => setCpfCnpj(e.target.value)}
                  placeholder="000.000.000-00"
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333]"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {tr(
                    lang,
                    'Usado únicamente para emitir el QR Code PIX dinámico en Asaas.',
                    'Usado apenas para emitir o QR Code PIX dinâmico no gateway Asaas.',
                  )}
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#991B1B] space-y-2">
                  <p>{errorMsg}</p>
                  {fallbackPixKey && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyPayload(
                          fallbackPixKey,
                          tr(lang, 'Clave PIX manual copiada.', 'Chave PIX manual copiada.'),
                        )
                      }
                      className="min-h-[44px] px-3 rounded-lg bg-[#132B54] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {tr(lang, `Copiar PIX manual: ${fallbackPixKey}`, `Copiar PIX manual: ${fallbackPixKey}`)}
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loadingCharge}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#C82333] hover:bg-[#A61B29] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                {loadingCharge
                  ? tr(lang, 'Generando QR Code PIX...', 'Gerando QR Code PIX...')
                  : tr(lang, 'Generar QR Code PIX (Asaas)', 'Gerar QR Code PIX (Asaas)')}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {charge.environment === 'sandbox' && (
                <p className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-center">
                  {tr(lang, 'Ambiente Asaas Sandbox (pruebas)', 'Ambiente Asaas Sandbox (homologação)')}
                </p>
              )}

              {paidConfirmed ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <p className="text-sm font-bold text-emerald-900">
                    {tr(lang, '¡Pago PIX 15% recibido!', 'Pagamento PIX 15% confirmado!')}
                  </p>
                  <p className="text-xs text-emerald-800 font-mono">ID: {charge.paymentId}</p>
                </div>
              ) : (
                <>
                  {charge.pixQrCodeBase64 && (
                    <div className="flex justify-center p-3 bg-white border border-slate-200 rounded-xl">
                      <img
                        src={`data:image/png;base64,${charge.pixQrCodeBase64}`}
                        alt="QR Code PIX Asaas"
                        className="w-44 h-44 object-contain"
                      />
                    </div>
                  )}

                  {charge.pixCopyPaste && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-600">PIX Copia e Cola:</p>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 break-all max-h-20 overflow-y-auto">
                        {charge.pixCopyPaste}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyPayload(
                            charge.pixCopyPaste || '',
                            tr(lang, 'Código PIX Copia e Cola copiado.', 'Código PIX Copia e Cola copiado.'),
                          )
                        }
                        className="w-full min-h-[44px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Copy className="w-4 h-4" />
                        {tr(lang, 'Copiar código PIX', 'Copiar código PIX')}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={checkingStatus}
                      onClick={() => void handleCheckStatus()}
                      className="min-h-[44px] px-3 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                      {checkingStatus
                        ? tr(lang, 'Verificando...', 'Verificando...')
                        : tr(lang, 'Ya pagué · Verificar', 'Já paguei · Verificar')}
                    </button>
                    {charge.invoiceUrl && (
                      <a
                        href={charge.invoiceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#0F1D3A] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {tr(lang, 'Abrir fatura', 'Abrir fatura')}
                      </a>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5 pt-1 border-t border-slate-100">
            <ShieldCheck className="w-3.5 h-3.5 text-[#132B54]" />
            {tr(
              lang,
              'Procesado con seguridad por Asaas · Referencia vinculada a tu reserva.',
              'Processado com segurança via Asaas · Referência vinculada ao seu agendamento.',
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
