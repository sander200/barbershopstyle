import { Calendar, CalendarCheck, Home, Scissors } from 'lucide-react';
import { tr, type AppLanguage } from '../../utils/i18n';

export type ClientTab = 'inicio' | 'servicios' | 'agendar' | 'painel';

interface MobileBottomNavProps {
  activeTab: ClientTab;
  lang: AppLanguage;
  onSelectTab: (tab: ClientTab) => void;
}

export function MobileBottomNav({ activeTab, lang, onSelectTab }: MobileBottomNavProps) {
  const items = [
    { id: 'inicio' as const, label: tr(lang, 'Inicio', 'Início'), icon: Home },
    { id: 'servicios' as const, label: tr(lang, 'Servicios', 'Serviços'), icon: Scissors },
    { id: 'agendar' as const, label: tr(lang, 'Reservar', 'Agendar'), icon: Calendar },
    { id: 'painel' as const, label: tr(lang, 'Mis Citas', 'Horários'), icon: CalendarCheck },
  ];

  return (
    <nav
      aria-label={tr(lang, 'Navegación inferior cliente', 'Navegação inferior cliente')}
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/98 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_16px_rgba(19,43,84,0.06)] safe-bottom"
    >
      <div className="grid grid-cols-4 h-16 px-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative min-h-[48px] my-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer ${
                active
                  ? 'bg-[#EEF3FA] text-[#132B54]'
                  : 'text-slate-500 hover:text-[#132B54]'
              }`}
            >
              {active && (
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[3px] rounded-full bg-[#C82333]"
                  aria-hidden="true"
                />
              )}
              <Icon className={`w-5 h-5 ${active ? 'text-[#C82333]' : ''}`} />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
