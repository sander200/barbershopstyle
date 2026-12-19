import React from 'react';
import { Plus, Scissors, Trash2, UserPlus } from 'lucide-react';
import {
  LIMITS,
  type BarbershopProfile,
  type ClinicSettings,
  type Professional,
  type RegionalShopConfig,
} from '../../types/clinic';
import { parseProfessionalShopMeta } from '../../utils/crypto';
import { tr, type AppLanguage } from '../../utils/i18n';
import { AvatarImage } from '../AvatarImage';

interface BarbersManagerTabProps {
  allProfessionals: Professional[];
  registeredShops: BarbershopProfile[];
  activeShop: BarbershopProfile;
  clinicSettings: ClinicSettings;
  regionalConfig: RegionalShopConfig;
  lang: AppLanguage;
  newProfShopName: string;
  newProfPixKey: string;
  newProfName: string;
  newProfSpecialty: string;
  newProfCrm: string;
  newProfBio: string;
  newProfDuration: number;
  creatingProf: boolean;
  deletingProfId: string | null;
  onChangeShopName: (val: string) => void;
  onChangePixKey: (val: string) => void;
  onChangeName: (val: string) => void;
  onChangeSpecialty: (val: string) => void;
  onChangeCrm: (val: string) => void;
  onChangeBio: (val: string) => void;
  onChangeDuration: (val: number) => void;
  onSubmitCreate: (e: React.FormEvent) => void;
  onToggleProf: (prof: Professional) => void;
  onDeleteProf: (prof: Professional) => void;
}

export function BarbersManagerTab({
  allProfessionals,
  registeredShops,
  activeShop,
  clinicSettings,
  regionalConfig,
  lang,
  newProfShopName,
  newProfPixKey,
  newProfName,
  newProfSpecialty,
  newProfCrm,
  newProfBio,
  newProfDuration,
  creatingProf,
  deletingProfId,
  onChangeShopName,
  onChangePixKey,
  onChangeName,
  onChangeSpecialty,
  onChangeCrm,
  onChangeBio,
  onChangeDuration,
  onSubmitCreate,
  onToggleProf,
  onDeleteProf,
}: BarbersManagerTabProps) {
  return (
    <div key="dash-barberos" className="space-y-5 tab-panel-enter">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F1D3A] inline-flex items-center gap-2">
              <Scissors className="w-4 h-4 text-[#C82333]" />
              {tr(
                lang,
                `Equipo de Barberos · ${activeShop.shopName}`,
                `Equipe de Barbeiros · ${activeShop.shopName}`,
              )}
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              {tr(
                lang,
                'Si tu barbería tiene solo 1 barbero activo, el cliente agenda directo sin selector. Con 2 o más barberos, aparece la elección de barbero con disponibilidad en tiempo real (aislado por shopId).',
                'Se sua barbearia tiver apenas 1 barbeiro ativo, o cliente agenda direto sem seletor. Com 2 ou mais barbeiros, surge a escolha de barbeiro com disponibilidade em tempo real (isolado por shopId).',
              )}
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#132B54] bg-[#EEF3FA] px-3 py-1.5 rounded-xl">
            {activeShop.shopId} · {allProfessionals.filter((p) => p.active).length}{' '}
            {tr(lang, 'barbero(s) activo(s)', 'barbeiro(s) ativo(s)')}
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
                <div
                  key={prof.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarImage
                      src={prof.avatarUrl}
                      alt={prof.name}
                      fallbackLabel={prof.name}
                      className="w-11 h-11 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F1D3A] truncate">{prof.name}</p>
                      <p className="text-xs text-slate-600 truncate">
                        {prof.specialty} · <span className="font-mono">{prof.crm}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        <strong className="text-[#132B54]">{meta.shopName}</strong> · PIX:{' '}
                        <span className="font-mono">{meta.pixKey}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleProf(prof)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                        prof.active
                          ? 'bg-emerald-50 text-emerald-800 hover:bg-red-50 hover:text-red-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                      }`}
                    >
                      {prof.active ? tr(lang, 'Activo', 'Ativo') : tr(lang, 'Inactivo', 'Inativo')}
                    </button>
                    <button
                      type="button"
                      disabled={deletingProfId === prof.id || allProfessionals.length <= 1}
                      onClick={() => onDeleteProf(prof)}
                      aria-label={tr(lang, 'Eliminar barbero', 'Remover barbeiro')}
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
            onSubmit={onSubmitCreate}
            className="lg:col-span-5 space-y-3.5 p-5 rounded-2xl bg-[#F6F8FC] border border-slate-200/90"
          >
            <h3 className="text-sm font-bold text-[#0F1D3A] inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#C82333]" />
              {tr(lang, 'Registrar nuevo barbero', 'Cadastrar novo barbeiro')}
            </h3>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {tr(lang, 'Nombre de la Barbería *', 'Nome da Barbearia *')}
              </label>
              <input
                type="text"
                required
                list="registered-barbershops-list"
                maxLength={LIMITS.clinicName}
                value={newProfShopName}
                onChange={(e) => onChangeShopName(e.target.value)}
                placeholder={activeShop.shopName}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
              />
              <datalist id="registered-barbershops-list">
                {registeredShops.map((shop) => (
                  <option key={shop.shopId} value={shop.shopName} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {tr(lang, 'Clave PIX para pago del 15%', 'Chave PIX para pagamento dos 15%')}
              </label>
              <input
                type="text"
                maxLength={80}
                value={newProfPixKey}
                onChange={(e) => onChangePixKey(e.target.value)}
                placeholder={activeShop.pixKey || regionalConfig.pixKey}
                className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                {tr(lang, 'Nombre del barbero *', 'Nome do barbeiro *')}
              </label>
              <input
                type="text"
                required
                maxLength={LIMITS.personName}
                value={newProfName}
                onChange={(e) => onChangeName(e.target.value)}
                placeholder={tr(lang, 'Ej.: Carlos Mendoza', 'Ex.: Lucas Ferreira')}
                className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Especialidad *', 'Especialidade *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.specialty}
                  value={newProfSpecialty}
                  onChange={(e) => onChangeSpecialty(e.target.value)}
                  placeholder={tr(lang, 'Fade, Barba', 'Degradê, Barba')}
                  className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {tr(lang, 'Silla / Estación', 'Cadeira / Estação')}
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.crm}
                  value={newProfCrm}
                  onChange={(e) => onChangeCrm(e.target.value)}
                  placeholder={lang === 'pt-BR' ? 'CADEIRA-02' : 'SILLA-02'}
                  className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <input
              type="text"
              maxLength={LIMITS.bio}
              value={newProfBio}
              onChange={(e) => onChangeBio(e.target.value)}
              placeholder={tr(
                lang,
                'Breve descripción del barbero (opcional)',
                'Breve descrição do barbeiro (opcional)',
              )}
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
            />

            <div className="flex items-center justify-between gap-3">
              <label className="text-xs text-slate-600">
                {tr(lang, 'Intervalo base (min):', 'Intervalo base (min):')}
              </label>
              <input
                type="number"
                min={15}
                max={120}
                value={newProfDuration}
                onChange={(e) => onChangeDuration(Number(e.target.value))}
                className="w-24 min-h-[40px] px-3 text-sm font-mono bg-white border border-slate-300 rounded-xl"
              />
            </div>

            <button
              type="submit"
              disabled={creatingProf}
              className="w-full min-h-[44px] rounded-xl bg-[#132B54] hover:bg-[#1B3B73] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#FF6B78]" />
              {creatingProf
                ? tr(lang, 'Registrando...', 'Cadastrando...')
                : tr(lang, 'Agregar barbero', 'Adicionar barbeiro')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
