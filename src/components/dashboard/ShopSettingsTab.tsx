import React from 'react';
import { Globe, RotateCcw } from 'lucide-react';
import {
  LIMITS,
  type ClinicSettings,
  type CurrencyCode,
  type RegionCode,
  type RegionSettingMode,
  type RegionalShopConfig,
} from '../../types/clinic';
import { calculateDepositBreakdown, formatCurrency } from '../../utils/crypto';
import {
  BILINGUAL_SERVICES,
  DEFAULT_PRICES_BRL,
  DEFAULT_PRICES_USD,
  getDefaultPaymentInstructions,
  getRegionDisplayLabel,
  tr,
  type AppLanguage,
} from '../../utils/i18n';

export interface ShopSettingsTabProps {
  isAdmin: boolean;
  isDemoMode: boolean;
  lang: AppLanguage;
  currency: CurrencyCode;
  detectedRegion: RegionCode;
  settingsForm: ClinicSettings;
  regionalDraft: RegionalShopConfig;
  priceEditorTab: RegionCode;
  savingSettings: boolean;
  seedingDemo: boolean;
  onChangeSettingsForm: React.Dispatch<React.SetStateAction<ClinicSettings>>;
  onChangeRegionalDraft: React.Dispatch<React.SetStateAction<RegionalShopConfig>>;
  onSelectRegionMode: (nextMode: RegionSettingMode) => void;
  onChangePriceEditorTab: (tab: RegionCode) => void;
  onUpdateServicePrice: (targetRegion: RegionCode, serviceId: string, raw: string) => void;
  onResetRegionalPrices: (targetRegion: RegionCode) => void;
  onSaveSettings: (e: React.FormEvent) => Promise<void>;
  onSeedDemo: () => Promise<void>;
}

export function ShopSettingsTab({
  isAdmin,
  isDemoMode,
  lang,
  currency,
  detectedRegion,
  settingsForm,
  regionalDraft,
  priceEditorTab,
  savingSettings,
  seedingDemo,
  onChangeSettingsForm,
  onChangeRegionalDraft,
  onSelectRegionMode,
  onChangePriceEditorTab,
  onUpdateServicePrice,
  onResetRegionalPrices,
  onSaveSettings,
  onSeedDemo,
}: ShopSettingsTabProps) {
  return (
    <div
      key="dash-config"
      className="max-w-4xl bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-7 space-y-6 tab-panel-enter"
    >
      <div>
        <h2 className="text-base font-bold text-[#0F1D3A]">
          {tr(
            lang,
            'Configuración de la Barbería, País y Precios (15%)',
            'Configurações da Barbearia, País e Preços (15%)',
          )}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          {tr(
            lang,
            'Define los datos del local, el país/moneda activa (Brasil en Reales o Venezuela en Dólares) y edita libremente los precios independientes de cada país.',
            'Defina os dados da barbearia, o país/moeda ativa (Brasil em Reais ou Venezuela em Dólares) e edite livremente os valores independentes de cada país.',
          )}
        </p>
      </div>

      <form onSubmit={(e) => void onSaveSettings(e)} className="space-y-6">
        {/* Shop Details */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tr(lang, 'Nombre de la barbería', 'Nome da barbearia')}
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                maxLength={LIMITS.clinicName}
                value={settingsForm.clinicName}
                onChange={(e) =>
                  onChangeSettingsForm((prev) => ({ ...prev, clinicName: e.target.value }))
                }
                className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tr(
                  lang,
                  'WhatsApp de reservas y comprobantes',
                  'WhatsApp de reservas e comprovantes',
                )}
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                maxLength={LIMITS.whatsapp}
                value={settingsForm.receptionWhatsapp}
                onChange={(e) =>
                  onChangeSettingsForm((prev) => ({
                    ...prev,
                    receptionWhatsapp: e.target.value,
                  }))
                }
                className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tr(lang, 'Dirección del local', 'Endereço da barbearia')}
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={LIMITS.address}
                value={settingsForm.address}
                onChange={(e) =>
                  onChangeSettingsForm((prev) => ({ ...prev, address: e.target.value }))
                }
                className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {tr(lang, 'Horario de atención', 'Horário de funcionamento')}
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={LIMITS.openingHours}
                value={settingsForm.openingHours}
                onChange={(e) =>
                  onChangeSettingsForm((prev) => ({ ...prev, openingHours: e.target.value }))
                }
                className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
              />
            </div>
          </div>

          {/* PIX Key for Booking 15% Payment */}
          <div className="p-4 rounded-xl bg-[#EEF3FA] border border-[#132B54]/15 space-y-2">
            <label className="block text-xs font-bold text-[#132B54]">
              {tr(
                lang,
                'Clave PIX para pago de agendamiento (15%)',
                'Chave PIX para pagamento do agendamento (15%)',
              )}
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              maxLength={80}
              value={regionalDraft.pixKey}
              onChange={(e) =>
                onChangeRegionalDraft((prev) => ({ ...prev, pixKey: e.target.value }))
              }
              placeholder="pagos@barbershopstyle.com"
              className="w-full min-h-[44px] px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl disabled:bg-slate-50"
            />
            <p className="text-[11px] text-slate-600">
              {tr(
                lang,
                'Se muestra al cliente con botón de copiar rápido durante la reserva y en las notificaciones de WhatsApp.',
                'Exibida ao cliente com botão de cópia rápida no agendamento e nas mensagens de WhatsApp.',
              )}
            </p>
          </div>
        </div>

        {/* COUNTRY, CURRENCY & INDEPENDENT EDITABLE PRICING */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#C82333]" />
                {tr(
                  lang,
                  'País, Moneda y Precios Independientes',
                  'País, Moeda e Preços Independentes',
                )}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {tr(
                  lang,
                  'Por defecto se ajusta automáticamente según la ubicación del usuario, o puedes fijar Brasil (R$) o Venezuela ($).',
                  'Por padrão ajusta-se automaticamente pela localização do usuário, ou você pode fixar Brasil (R$) ou Venezuela ($).',
                )}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
              {tr(lang, 'Ubicación detectada:', 'Localização detectada:')}{' '}
              <strong>{getRegionDisplayLabel(detectedRegion, lang)}</strong>
            </span>
          </div>

          {/* Region Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  mode: 'auto' as const,
                  title: tr(lang, 'Automático (ubicación)', 'Automático (localização)'),
                  sub: tr(
                    lang,
                    'Predeterminado · Detecta BR o VE',
                    'Padrão · Detecta BR ou VE',
                  ),
                },
                {
                  mode: 'BR' as const,
                  title: 'Brasil · Reais (R$)',
                  sub: tr(
                    lang,
                    'Portugués (BR) · Valores en R$',
                    'Português (BR) · Valores em R$',
                  ),
                },
                {
                  mode: 'VE' as const,
                  title: 'Venezuela · Dólares ($)',
                  sub: tr(
                    lang,
                    'Español (VE) · Valores en USD $',
                    'Espanhol (VE) · Valores em USD $',
                  ),
                },
              ] as const
            ).map((opt) => {
              const active = regionalDraft.mode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => onSelectRegionMode(opt.mode)}
                  className={`min-h-[44px] p-3.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                    active
                      ? 'bg-[#132B54] border-[#132B54] text-white'
                      : 'bg-white border-slate-200 hover:border-[#C82333] text-[#0F1D3A]'
                  }`}
                >
                  <p className="text-xs font-bold">{opt.title}</p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      active ? 'text-blue-200' : 'text-slate-500'
                    }`}
                  >
                    {opt.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Independent Editable Price Tables (BR in Reais vs VE in Dollars) */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                className="inline-flex p-1 bg-[#EEF3FA] border border-slate-200/80 rounded-xl gap-1"
              >
                <button
                  role="tab"
                  aria-selected={priceEditorTab === 'BR'}
                  type="button"
                  onClick={() => onChangePriceEditorTab('BR')}
                  className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                    priceEditorTab === 'BR'
                      ? 'bg-[#132B54] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                  }`}
                >
                  {tr(lang, 'Precios Brasil (R$)', 'Preços Brasil (R$)')}
                </button>
                <button
                  role="tab"
                  aria-selected={priceEditorTab === 'VE'}
                  type="button"
                  onClick={() => onChangePriceEditorTab('VE')}
                  className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                    priceEditorTab === 'VE'
                      ? 'bg-[#132B54] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                  }`}
                >
                  {tr(lang, 'Precios Venezuela ($)', 'Preços Venezuela ($)')}
                </button>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onResetRegionalPrices(priceEditorTab)}
                  className="min-h-[44px] px-2 text-[11px] font-semibold text-slate-600 hover:text-[#C82333] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tr(lang, 'Restaurar sugeridos', 'Restaurar sugeridos')}
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {BILINGUAL_SERVICES.map((svc) => {
                const editCurrency: CurrencyCode = priceEditorTab === 'BR' ? 'BRL' : 'USD';
                const currentVal =
                  priceEditorTab === 'BR'
                    ? regionalDraft.pricesBRL[svc.id] ?? DEFAULT_PRICES_BRL[svc.id]
                    : regionalDraft.pricesUSD[svc.id] ?? DEFAULT_PRICES_USD[svc.id];
                const br = calculateDepositBreakdown(currentVal);
                const svcLabel = priceEditorTab === 'BR' ? svc.namePt : svc.nameEs;

                return (
                  <div
                    key={svc.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F1D3A]">{svcLabel}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {svc.durationMin} min · 15%:{' '}
                        <strong className="text-[#C82333]">
                          {formatCurrency(br.deposit15, editCurrency)}
                        </strong>{' '}
                        · Local 85%: {formatCurrency(br.balance85, editCurrency)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-slate-500">
                        {editCurrency === 'BRL' ? 'R$' : '$'}
                      </span>
                      <input
                        type="number"
                        step="0.50"
                        min="1"
                        max="9999"
                        disabled={!isAdmin}
                        aria-label={`${svcLabel} (${editCurrency})`}
                        value={currentVal}
                        onChange={(e) =>
                          onUpdateServicePrice(priceEditorTab, svc.id, e.target.value)
                        }
                        className="w-28 min-h-[44px] px-3 text-sm font-mono font-bold text-right border border-slate-300 rounded-xl focus:outline-none focus:border-[#C82333] disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Payment instructions */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs font-semibold text-slate-700">
              {tr(
                lang,
                'Instrucciones de pago del 15% de confirmación',
                'Instruções de pagamento dos 15% de confirmação',
              )}
            </label>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const targetReg: RegionCode =
                    regionalDraft.mode === 'auto' ? detectedRegion : regionalDraft.mode;
                  const targetLang: AppLanguage = targetReg === 'BR' ? 'pt-BR' : 'es-VE';
                  onChangeSettingsForm((prev) => ({
                    ...prev,
                    telemedicineInstructions: getDefaultPaymentInstructions(
                      targetReg,
                      targetLang,
                    ),
                  }));
                }}
                className="min-h-[44px] px-2 text-[11px] font-semibold text-[#C82333] hover:underline cursor-pointer"
              >
                {tr(lang, 'Usar texto sugerido del país', 'Usar texto sugerido do país')}
              </button>
            )}
          </div>
          <textarea
            rows={3}
            disabled={!isAdmin}
            maxLength={LIMITS.telemedicineInstructions}
            value={settingsForm.telemedicineInstructions}
            onChange={(e) =>
              onChangeSettingsForm((prev) => ({
                ...prev,
                telemedicineInstructions: e.target.value,
              }))
            }
            placeholder={tr(
              lang,
              'Indica datos bancarios, Pago Móvil, Zelle, PIX o enlace para abonar el 15%...',
              'Informe chave PIX, dados bancários ou link para pagamento dos 15%...',
            )}
            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl disabled:bg-slate-50"
          />
        </div>

        {isAdmin && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[46px] px-5 rounded-xl bg-[#C82333] hover:bg-[#A61B29] text-white text-sm font-semibold cursor-pointer"
            >
              {savingSettings
                ? tr(lang, 'Guardando...', 'Salvando...')
                : tr(lang, 'Guardar configuración y precios', 'Salvar configurações e preços')}
            </button>
            {isDemoMode && (
              <button
                type="button"
                disabled={seedingDemo}
                onClick={() => void onSeedDemo()}
                className="min-h-[44px] px-2 text-xs font-semibold text-slate-600 hover:text-[#0F1D3A] underline cursor-pointer"
              >
                {seedingDemo
                  ? tr(lang, 'Cargando...', 'Carregando...')
                  : tr(
                      lang,
                      `[DEMO] Cargar 3 citas de ejemplo (${currency})`,
                      `[DEMO] Carregar 3 agendamentos de exemplo (${currency})`,
                    )}
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
