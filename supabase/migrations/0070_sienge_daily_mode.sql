-- Diário de Obra (2.4), 08/12/2026: MODO DA MÃO DE OBRA POR OBRA. Até aqui o modo vinha só da conta do Sienge
-- (`SIENGE_DAILY_MODE`): na ATR a mão de obra vai por EMPRESA, como tipo de equipe (`crewTypeId`); na Dreamis
-- (Tauá), por FUNÇÃO, como insumo de mão de obra do orçamento da obra (`resourceId`). O Brizz, obra da ATR, lança
-- os diários à mão no Sienge por insumo ("Pessoal / Carpinteiro", "Pessoal / Servente I"), e o diário enviado pelo
-- Obra 360 saía só com "ATR" (as empreiteiras não têm tipo de equipe). Esta coluna deixa o administrador escolher o
-- modo da mão de obra de cada obra, em Configurações da obra, junto com o empreendimento do Sienge:
--
--   work_settings.sienge_daily_mode   'type' (por empresa, tipo de equipe), 'resource' (por função, insumo de mão de
--                                     obra do orçamento) ou NULO = o padrão da conta da obra, como era.
--
-- O equipamento continua pelo padrão da conta (tipo de equipamento na ATR, insumo na Dreamis): o orçamento das obras
-- da ATR não tem insumos de equipamento e o Sienge da Dreamis não tem tipos. As ligações função → insumo ficam em
-- `sienge_crew_links`, com a conta da obra (na ATR convivem com as ligações empresa → tipo de equipe; as chaves são
-- nomes normalizados e não se confundem na prática).
--
-- Só ACRESCENTA (coluna nula com check): vale com a versão no ar e com a nova. Pode ser rodada de novo.

alter table work_settings add column if not exists sienge_daily_mode text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'work_settings_sienge_daily_mode_check') then
    alter table work_settings add constraint work_settings_sienge_daily_mode_check check (sienge_daily_mode in ('type', 'resource'));
  end if;
end $$;

-- A coluna nova herda o grant da tabela; repetido para a migração valer sozinha num banco refeito.
grant select, insert, update, delete on work_settings to service_role;

notify pgrst, 'reload schema';
