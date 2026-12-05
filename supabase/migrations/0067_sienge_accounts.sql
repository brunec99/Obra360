-- Contas do Sienge (05/12/2026). O Tauá vive no Sienge da Dreamis, outra base do Sienge (subdomínio `dreamis`), com
-- outro usuário de API e outros códigos: o empreendimento 1 da Dreamis não é o empreendimento 1 da ATR, e o insumo 2
-- da Dreamis (Pedreiro) não é o insumo 2 da ATR. Esta migração põe a conta em tudo que guarda código do Sienge:
--
--   work_settings.sienge_account   de qual Sienge é a obra ('atr' para todas as que já existiam);
--   daily_reports.sienge_account   em qual Sienge o diário foi enviado (a exclusão pela reabertura usa esta, não a da
--                                  obra, que pode ter mudado depois do envio);
--   profiles.sienge_user_codes     o login de cada pessoa nos Sienges que não são o da ATR ({"dreamis": "ALICE.TAKT"});
--                                  o da ATR continua em `sienge_user_code` (0059);
--   sienge_crew_links              a conta da ligação. Na ATR a ligação é empresa → tipo de equipe; na Dreamis, que
--                                  manda mão de obra por insumo, é função → insumo de mão de obra (`company_key` guarda
--                                  a função normalizada e `crew_type_id`, o código do insumo); a conta entra na chave
--                                  na 0068;
--   stock_items                    a conta do insumo do Sienge; (conta, insumo) e (conta, código do orçamento) passam
--                                  a ser as únicas na 0068. O nome continua único na empresa inteira.
--
-- Tudo nasce 'atr': nada muda para as obras que já existiam. Pode ser rodada de novo.
--
-- Só ACRESCENTA (colunas com padrão e checks), para valer com a versão no ar e com a nova (PUBLICAR.md): é aplicada
-- antes de publicar. A troca das chaves (a conta entrando na chave de `sienge_crew_links` e nas únicas do estoque) é
-- a 0068, aplicada depois que a versão nova estiver no ar: a versão anterior grava o estoque pela única de uma coluna.

alter table work_settings add column if not exists sienge_account text not null default 'atr';
alter table daily_reports add column if not exists sienge_account text not null default 'atr';
alter table profiles add column if not exists sienge_user_codes jsonb not null default '{}'::jsonb;
alter table sienge_crew_links add column if not exists sienge_account text not null default 'atr';
alter table stock_items add column if not exists sienge_account text not null default 'atr';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'work_settings_sienge_account_check') then
    alter table work_settings add constraint work_settings_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_reports_sienge_account_check') then
    alter table daily_reports add constraint daily_reports_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sienge_crew_links_sienge_account_check') then
    alter table sienge_crew_links add constraint sienge_crew_links_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_items_sienge_account_check') then
    alter table stock_items add constraint stock_items_sienge_account_check check (sienge_account in ('atr', 'dreamis'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_sienge_user_codes_object') then
    alter table profiles add constraint profiles_sienge_user_codes_object check (jsonb_typeof(sienge_user_codes) = 'object');
  end if;
end $$;

-- As colunas novas herdam o grant das tabelas; ele é repetido para a migração valer sozinha num banco refeito.
grant select, insert, update, delete on work_settings, daily_reports, sienge_crew_links, stock_items to service_role;
grant select, update on profiles to service_role;

notify pgrst, 'reload schema';
