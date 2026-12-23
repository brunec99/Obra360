-- Índices do planejamento (22/12/2026), da auditoria de desempenho pedida pelo usuário ("analise como deixar tudo
-- mais rápido"). As leituras recortadas do snapshot filtram por estas colunas, e nenhuma delas tinha índice:
--
--   plan_tasks (plan_id)                    tarefas de um cronograma do médio prazo (recorte do plano, da 0027 em diante)
--   plan_dependencies (successor_id)        vínculos pela sucessora (a chave única já cobre a busca pela predecessora)
--   weekly_commitments (work_id, week_start) compromissos do curto prazo de uma obra, por semana
--   terminality_photos (work_id)            fotos da terminalidade de uma obra (a 0028 só indexou por pendência)
--
-- Com o volume de hoje (cerca de 24 mil compromissos) o ganho é pequeno; servem para as leituras por obra não
-- degradarem com o crescimento. Só ACRESCENTA, vale com a versão no ar e com a nova, e pode ser rodada de novo.
-- Nenhuma tabela `lob_*` (que a FVS lê direto do banco) é tocada. Sem `concurrently`: as migrações rodam numa
-- transação, e nas tabelas deste tamanho a criação leva milissegundos.

create index if not exists plan_tasks_plan_id_idx on plan_tasks (plan_id);
create index if not exists plan_dependencies_successor_id_idx on plan_dependencies (successor_id);
create index if not exists weekly_commitments_work_week_idx on weekly_commitments (work_id, week_start);
create index if not exists terminality_photos_work_id_idx on terminality_photos (work_id);
