-- Justificativa da reabertura dos apontamentos de segurança (aba 3.1), pedido da equipe de SST em 09/12/2026:
-- "Quando reabrir o apontamento incluir a justificativa da reabertura e comunicar ao TST via email".
--
-- Só acrescenta colunas que aceitam nulo ou têm valor padrão: a versão no ar continua gravando os apontamentos
-- sem elas (o update dela não cita as colunas novas, que ficam como estão). Guarda a última reabertura (quando,
-- quem e por quê) e quantas vezes o apontamento foi reaberto; finalizar de novo não apaga a justificativa.
alter table safety_items add column if not exists reopen_count integer not null default 0;
alter table safety_items add column if not exists reopened_at timestamptz;
alter table safety_items add column if not exists reopened_by text;
alter table safety_items add column if not exists reopen_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'safety_items_reopen_count_check') then
    alter table safety_items add constraint safety_items_reopen_count_check check (reopen_count >= 0);
  end if;
end $$;
