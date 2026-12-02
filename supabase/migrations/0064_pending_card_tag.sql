-- Quadro de Restrições (aba 1.4), 01/12/2026: etiqueta obrigatória em toda restrição (pedido do usuário:
-- "crie a tag mat, mo, sst e método. permita filtrar por tags"). Uma etiqueta por card:
--   mat     material (compra, entrega, especificação);
--   mo      mão de obra (contratação, equipe, empreiteiro);
--   sst     segurança do trabalho;
--   metodo  método (projeto, definição técnica, sequência, procedimento).
--
-- A obrigação fica na aplicação (`planPendingCommand`: `create_card` sem etiqueta é recusado, `update_card`
-- troca mas não tira). A coluna aceita nulo de propósito: os cards criados antes desta migração não têm
-- etiqueta e não há como deduzir a certa; eles aparecem como "Sem etiqueta" até alguém escolher no card.
--
-- Só acrescenta uma coluna a `pending_cards` (0043): o código anterior grava sem ela e continua
-- funcionando, por isso esta migração vai ao banco ANTES da publicação. Fica fora do snapshot e do
-- commit_planning; não reescreve commit_planning e pode ser rodada de novo. O grant da 0043 vale para a
-- coluna nova.
alter table pending_cards add column if not exists tag text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pending_cards_tag_check') then
    alter table pending_cards
      add constraint pending_cards_tag_check check (tag is null or tag in ('mat', 'mo', 'sst', 'metodo'));
  end if;
end $$;

-- O filtro do quadro roda na tela, mas a contagem por etiqueta dos dashboards lê a obra inteira.
create index if not exists pending_cards_work_tag_idx on pending_cards (work_id, tag);
