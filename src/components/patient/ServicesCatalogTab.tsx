import { ArrowRight } from 'lucide-react';
import type { BarberService, CurrencyCode } from '../../types/clinic';
import { calculateDepositBreakdown, formatCurrency } from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';

interface ServicesCatalogTabProps {
  services: BarberService[];
  serviceCategory: 'all' | BarberService['category'];
  serviceCategories: readonly { readonly id: 'all' | BarberService['category']; readonly label: string }[];
  currency: CurrencyCode;
  lang: AppLanguage;
  onSelectCategory: (category: 'all' | BarberService['category']) => void;
  onBookService: (serviceId: string) => void;
}

export function ServicesCatalogTab({
  services,
  serviceCategory,
  serviceCategories,
  currency,
  lang,
  onSelectCategory,
  onBookService,
}: ServicesCatalogTabProps) {
  const filteredServices =
    serviceCategory === 'all'
      ? services
      : services.filter((s) => s.category === serviceCategory);

  return (
    <div key="tab-servicios" className="space-y-6 tab-panel-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#132B54]">
            {tr(lang, 'Carta de Servicios', 'Tabela de Serviços')}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {tr(
              lang,
              'Selecciona un servicio para ver su desglose del 15% de confirmación y reservar tu horario.',
              'Selecione um serviço para ver o cálculo de 15% de confirmação e agendar seu horário.',
            )}
          </p>
        </div>
        <div
          role="tablist"
          aria-label={tr(lang, 'Categorías de servicios', 'Categorias de serviços')}
          className="flex items-center gap-1.5 p-1.5 bg-[#EEF3FA] border border-slate-200/80 rounded-2xl overflow-x-auto no-scrollbar max-w-full"
        >
          {serviceCategories.map((cat) => {
            const catCount =
              cat.id === 'all'
                ? services.length
                : services.filter((s) => s.category === cat.id).length;
            const active = serviceCategory === cat.id;
            return (
              <button
                key={cat.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#132B54] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#132B54] hover:bg-white/80'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-[#FF858F]' : 'text-slate-400'
                  }`}
                >
                  {catCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredServices.map((svc) => {
          const br = calculateDepositBreakdown(svc.price);
          return (
            <div
              key={svc.id}
              className="bg-white border border-slate-200/90 hover:border-[#132B54]/30 rounded-2xl p-6 flex flex-col justify-between gap-5 bs-card-interactive"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-bold text-[#0F1D3A]">{svc.name}</h2>
                  <span className="text-lg font-bold font-mono tabular-nums text-[#0F1D3A] shrink-0">
                    {formatCurrency(br.totalPrice, currency)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-mono">
                  {tr(lang, 'Duración estimada:', 'Duração estimada:')} {svc.durationMin} min
                </p>
                <p className="text-sm text-slate-600 leading-relaxed pt-1">{svc.description}</p>
              </div>

              <div className="space-y-3 pt-4 border-t border-slate-100">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-red-50/70 border border-red-200/70">
                    <span className="block text-[11px] text-[#991B1B]">
                      {tr(lang, 'Reserva (15%)', 'Reserva (15%)')}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#C82333] text-sm">
                      {formatCurrency(br.deposit15, currency)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="block text-[11px] text-slate-500">
                      {tr(lang, 'En local (85%)', 'No local (85%)')}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#0F1D3A] text-sm">
                      {formatCurrency(br.balance85, currency)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onBookService(svc.id)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#132B54] hover:bg-[#1B3B73] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {tr(lang, 'Reservar este servicio', 'Agendar este serviço')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
