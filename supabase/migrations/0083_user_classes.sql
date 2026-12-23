-- Classes de usuário (20/12/2026): modelo de 16 regras aprovado pelo usuário ("aprovado, pode implementar"). A
-- liberação de módulos deixa de ser pessoa a pessoa: o admin define, em Configurações, o que cada classe acessa e dá a
-- cada pessoa ao menos uma classe. O acesso é a soma das classes da pessoa; papel, obras e avisos por e-mail continuam
-- por pessoa.
--
--   user_classes          uma linha por classe: nome, descrição, módulos (seções e permissões, nunca avisos) e a
--                         posição da coluna na tela. Quem alterou por último e quando.
--   profiles.class_ids    as classes da pessoa (ids de user_classes). Vazia = sem classe.
--
-- `profiles.module_access` continua sendo a lista que o sistema inteiro lê (proxy, rotas, e-mails, agendadores): o
-- servidor a recalcula ao dar ou tirar classe e ao salvar uma classe (classes da pessoa + avisos marcados nela). Quem
-- ainda não tem classe fica com a lista de antes, o "acesso anterior", até o admin aplicar uma classe.
--
-- Fica FORA do snapshot e do commit_planning (que não conhece `class_ids` e não a altera), como a marca de TST da 0040.
-- Só ACRESCENTA: vale com a versão no ar (que não lê nada disto) e com a nova. No dia, ninguém ganha nem perde acesso:
-- as 8 classes abaixo saíram das liberações de 20/12/2026, e só quem bate EXATAMENTE com uma classe (ou com uma classe
-- somada a uma complementar de até 2 módulos) recebe a classe; o resto fica com o acesso anterior. Admin não precisa
-- de classe. Pode ser rodada de novo: não recria classe que já existe e só atribui classe a quem ainda não tem.
--
-- Mesmo contrato das demais: RLS ligada sem política e acesso só pelo servidor, com grant explícito (no takt-hub a
-- exposição automática de tabelas novas está desligada).

create table if not exists user_classes (
  id text primary key,
  name text not null,
  description text not null default '',
  modules text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);
create unique index if not exists user_classes_name_key on user_classes (lower(name));

alter table user_classes enable row level security;
grant select, insert, update, delete on user_classes to service_role;

alter table profiles add column if not exists class_ids text[] not null default '{}';

-- As classes sugeridas, na ordem das colunas da tela. Módulos na ordem do catálogo (src/application/module-access.ts).
insert into user_classes (id, name, description, modules, position) values
  ('engenharia-da-obra', 'Engenharia da obra', 'Engenheiros e estagiários da obra: prazo, custo, controles de obra, SST e apoio.',
    array['longo-prazo','vagoes','medio-prazo','curto-prazo','restricoes','custos','terminalidade','seguranca','histograma',
          'produtividade','diario','estoque','checklist','federacao','ifc','dividas','importar'], 1),
  ('coordenacao-de-obras', 'Coordenação de obras', 'Coordenação das obras: médio e curto prazo, custos, terminalidade, diário, estoque, SST e modelos.',
    array['medio-prazo','curto-prazo','custos','terminalidade','seguranca','diario','estoque','checklist','federacao','ifc'], 2),
  ('planejamento-corporativo', 'Planejamento corporativo', 'Planejamento da matriz: prazo, custos, produtividade, estoque, segurança e apoio.',
    array['longo-prazo','medio-prazo','curto-prazo','restricoes','custos','seguranca','produtividade','estoque','federacao','ifc',
          'dividas','importar'], 3),
  ('suprimentos', 'Suprimentos', 'Equipe de suprimentos: cronograma de suprimentos, prazo e estoque.',
    array['longo-prazo','vagoes','medio-prazo','curto-prazo','estoque','compras'], 4),
  ('administrativo-de-obra', 'Administrativo de obra', 'Administrativo e almoxarifado da obra: histograma, produtividade, diário e estoque.',
    array['histograma','produtividade','diario','estoque'], 5),
  ('seguranca-do-trabalho', 'Segurança do trabalho', 'Técnicos de segurança: vistoria de segurança e checklist de equipamentos.',
    array['seguranca','checklist'], 6),
  ('diretoria', 'Diretoria', 'Diretoria e consulta: prazo, Quadro de Restrições e terminalidade.',
    array['longo-prazo','medio-prazo','curto-prazo','restricoes','terminalidade'], 7),
  ('concluir-apontamentos', 'Concluir apontamentos', 'Complementar: finaliza apontamentos de segurança com a foto da correção, sem ser TST.',
    array['seguranca-concluir'], 8)
on conflict (id) do nothing;

-- Quem bate exatamente recebe a classe (regra 14). Os avisos por e-mail ficam de fora da comparação e continuam na
-- pessoa. Com mais de uma combinação possível, vale a de uma classe só e, depois, a de coluna mais à esquerda.
with notices(k) as (
  values ('presenca-aviso'), ('checklist-embargo'), ('estoque-divergencia'), ('diario-sem-ligacao-aviso')
),
people as (
  select p.id, array(select m from unnest(p.module_access) m where m not in (select k from notices)) as mods
  from profiles p
  where p.role <> 'admin' and cardinality(p.class_ids) = 0
),
combos as (
  select array[c.id] as ids, c.modules as mods, 1 as n, c.position as pos from user_classes c
  union all
  select array[a.id, b.id], a.modules || b.modules, 2, a.position * 1000 + b.position
  from user_classes a join user_classes b on a.id <> b.id and cardinality(b.modules) <= 2
),
matched as (
  select distinct on (people.id) people.id, combos.ids
  from people join combos on people.mods @> combos.mods and people.mods <@ combos.mods
  where cardinality(people.mods) > 0
  order by people.id, combos.n, combos.pos
)
update profiles set class_ids = matched.ids from matched where profiles.id = matched.id;
