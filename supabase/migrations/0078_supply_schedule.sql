-- Cronograma de suprimentos (15/12/2026, modelo aprovado "Cronograma de suprimentos", decisões D1 a D9 como
-- recomendadas): a compra deixa de ser cadastrada à mão. Cada atividade do MACROFLUXO PADRÃO leva os seus insumos,
-- cada insumo tem o seu lead time, e a Linha de Balanço de cada obra dá a data. Substitui a central de compras da
-- 0071, cujas tabelas ficam no banco sem uso (nada é apagado). Oito tabelas:
--
--   standard_activities            cadastro ÚNICO das atividades padrão da ATR: código, nome, etapa da obra e ordem
--                                  (regra 2). Começa com as 67 atividades do de-para do Bioma com o Tauá (D1).
--   lob_service_standards          de-para POR OBRA: o serviço da Linha de Balanço (pelo nome normalizado, para
--                                  sobreviver à reimportação do Prevision, que recria os serviços) aponta para uma
--                                  atividade padrão; nula = "fora do padrão" (regra 3).
--   standard_activity_exclusions   "não se aplica nesta obra": a atividade sai do aviso da Linha de Balanço.
--   supply_items                   cadastro ÚNICO dos insumos: tipo (mat, eqp, mo), os dias de cada etapa do fluxo
--                                  interno (EAP, 1ª alçada, cotação, 2ª alçada, contrato), os dias do fornecedor
--                                  depois da assinatura e a fonte do número (regra 5), em DIAS ÚTEIS.
--   supply_item_overrides          dias do fornecedor próprios de uma obra (regra 6: esquadrias no Tauá).
--   standard_activity_items        insumos por atividade, para todas as obras (regra 7).
--   work_activity_item_exceptions  numa obra, acrescentar ('add') ou tirar ('remove') um insumo de uma atividade.
--   supply_contracts               a etapa registrada de uma contratação (obra × insumo × frente, regra 8), com o
--                                  responsável e a próxima ação (regra 11). Frente = etapa da obra quando o insumo
--                                  aparece em mais de uma (aço da infraestrutura × da superestrutura); vazia senão.
--
-- O serviço de um FLUXO de serviços ganha `standardActivityId` dentro do documento jsonb de `service_flows` (regra 4):
-- nenhuma coluna nova. A obra lançada por fluxo ligado nasce com o de-para feito.
--
-- Fica FORA do snapshot e do commit_planning, como as tabelas da 0038, da 0043 e da 0071. Só ACRESCENTA: vale com a
-- versão no ar (que não lê nada disto) e com a nova. Sem esta migração a aba Suprimentos responde "indisponível" e o
-- resto do sistema segue normal. Pode ser rodada de novo: o catálogo inicial entra com `on conflict do nothing` e
-- não desfaz o que alguém já editou.
--
-- Exclusão de obra: `on delete cascade` a partir de works, então o delete_work da 0037 leva o de-para, as exceções
-- e as contratações junto. Atividade padrão e insumo não se excluem pela tela: desativam (`active = false`).

create table if not exists standard_activities (
  id text primary key,
  code text not null default '' check (length(code) <= 12),
  name text not null check (length(trim(name)) > 0),
  stage text not null check (length(trim(stage)) > 0),
  order_index integer not null default 0,
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now()
);
create unique index if not exists standard_activities_name_idx on standard_activities (lower(name));

create table if not exists lob_service_standards (
  work_id text not null references works(id) on delete cascade,
  -- Nome do serviço sem acento, minúsculo e com espaços simples (`normalizeText` de src/domain/supply.ts).
  service_key text not null check (length(service_key) > 0),
  -- O nome como estava na gravação, para a tela e para o histórico.
  service_name text not null,
  -- Nula = "fora do padrão": o serviço não gera compra e sai da lista dos sem ligação.
  standard_activity_id text references standard_activities(id) on delete cascade,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (work_id, service_key)
);
create index if not exists lob_service_standards_activity_idx on lob_service_standards (standard_activity_id);

create table if not exists standard_activity_exclusions (
  work_id text not null references works(id) on delete cascade,
  standard_activity_id text not null references standard_activities(id) on delete cascade,
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (work_id, standard_activity_id)
);

create table if not exists supply_items (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('mat', 'eqp', 'mo')),
  -- Fluxo interno, dias úteis de cada etapa. Padrão 15/5/15/3/5 = 43; crítico 20/7/25/5/7 = 64 (planilha de 15/12).
  eap_days integer not null default 15 check (eap_days between 0 and 999),
  approval1_days integer not null default 5 check (approval1_days between 0 and 999),
  quote_days integer not null default 15 check (quote_days between 0 and 999),
  approval2_days integer not null default 3 check (approval2_days between 0 and 999),
  contract_days integer not null default 5 check (contract_days between 0 and 999),
  -- Fornecedor: da assinatura à necessidade em obra, dias úteis. `supplier_confirmed` = o fornecedor confirmou.
  supplier_days integer not null default 0 check (supplier_days between 0 and 999),
  supplier_confirmed boolean not null default false,
  source text not null default '',
  active boolean not null default true,
  order_index integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now()
);
create unique index if not exists supply_items_name_idx on supply_items (lower(name));

create table if not exists supply_item_overrides (
  item_id text not null references supply_items(id) on delete cascade,
  work_id text not null references works(id) on delete cascade,
  supplier_days integer not null check (supplier_days between 0 and 999),
  source text not null default '',
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (item_id, work_id)
);
create index if not exists supply_item_overrides_work_idx on supply_item_overrides (work_id);

create table if not exists standard_activity_items (
  standard_activity_id text not null references standard_activities(id) on delete cascade,
  item_id text not null references supply_items(id) on delete cascade,
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (standard_activity_id, item_id)
);
create index if not exists standard_activity_items_item_idx on standard_activity_items (item_id);

create table if not exists work_activity_item_exceptions (
  work_id text not null references works(id) on delete cascade,
  standard_activity_id text not null references standard_activities(id) on delete cascade,
  item_id text not null references supply_items(id) on delete cascade,
  mode text not null check (mode in ('add', 'remove')),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (work_id, standard_activity_id, item_id)
);

create table if not exists supply_contracts (
  id text primary key,
  work_id text not null references works(id) on delete cascade,
  item_id text not null references supply_items(id) on delete cascade,
  front text not null default '',
  step text not null default 'nao_iniciada'
    check (step in ('nao_iniciada', 'eap', 'alcada1', 'cotacao', 'alcada2', 'contrato', 'contratada', 'entregue')),
  responsible text not null default '' check (length(responsible) <= 80),
  next_action text not null default '' check (length(next_action) <= 300),
  next_action_on date,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  unique (work_id, item_id, front)
);
create index if not exists supply_contracts_work_idx on supply_contracts (work_id);

-- Catálogo inicial (D1 e D4): as 67 atividades padrão do de-para de 15/12, os 25 insumos (os 8 pacotes cadastrados
-- pelo Suprimentos em 10/12 com as antecedências de lá; os demais pela referência anterior da planilha de 15/12) e
-- os insumos por atividade do modelo, que incluem as 6 ligações do Bioma de 10/12. O total de cada insumo é o fluxo
-- interno mais o fornecedor (grua: 64 + 203 = 267).
insert into standard_activities (id, code, name, stage, order_index, created_by, updated_by) values
  ('ap-contencao', 'CON', 'Contenção', 'Infraestrutura', 10, 'migracao-0078', 'migracao-0078'),
  ('ap-escavacao', 'ESC', 'Escavação', 'Infraestrutura', 20, 'migracao-0078', 'migracao-0078'),
  ('ap-estacas', 'FUN', 'Estacas', 'Infraestrutura', 30, 'migracao-0078', 'migracao-0078'),
  ('ap-blocos-de-fundacao', 'FUN', 'Blocos de fundação', 'Infraestrutura', 40, 'migracao-0078', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'EST', 'Estrutura de concreto', 'Superestrutura', 50, 'migracao-0078', 'migracao-0078'),
  ('ap-piso-de-concreto', 'EST', 'Piso de concreto', 'Superestrutura', 60, 'migracao-0078', 'migracao-0078'),
  ('ap-grua', 'EQP', 'Grua', 'Equipamentos', 70, 'migracao-0078', 'migracao-0078'),
  ('ap-elevador-cremalheira', 'EQP', 'Elevador cremalheira', 'Equipamentos', 80, 'migracao-0078', 'migracao-0078'),
  ('ap-montagem-de-balancins', 'EQP', 'Montagem de balancins', 'Equipamentos', 90, 'migracao-0078', 'migracao-0078'),
  ('ap-desmontagem-de-balancins', 'EQP', 'Desmontagem de balancins', 'Equipamentos', 100, 'migracao-0078', 'migracao-0078'),
  ('ap-preparacao-do-poco-do-elevador', 'EQP', 'Preparação do poço do elevador', 'Equipamentos', 110, 'migracao-0078', 'migracao-0078'),
  ('ap-elevador-definitivo', 'EQP', 'Elevador definitivo', 'Equipamentos', 120, 'migracao-0078', 'migracao-0078'),
  ('ap-liberacao-do-elevador', 'EQP', 'Liberação do elevador', 'Equipamentos', 130, 'migracao-0078', 'migracao-0078'),
  ('ap-alvenaria', 'ALV', 'Alvenaria', 'Vedações', 140, 'migracao-0078', 'migracao-0078'),
  ('ap-alvenaria-externa-e-muros', 'ALV', 'Alvenaria externa e muros', 'Vedações', 150, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-eletrica-em-alvenaria', 'ELE', 'Infra elétrica em alvenaria', 'Instalações', 160, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-hidraulica-em-alvenaria', 'HID', 'Infra hidráulica em alvenaria', 'Instalações', 170, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-de-climatizacao-em-alvenaria', 'CLI', 'Infra de climatização em alvenaria', 'Instalações', 180, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-eletrica-de-teto-subsolo', 'ELE', 'Infra elétrica de teto (subsolo)', 'Instalações', 190, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-hidraulica-de-teto-subsolo', 'HID', 'Infra hidráulica de teto (subsolo)', 'Instalações', 200, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-eletrica-em-drywall', 'ELE', 'Infra elétrica em drywall', 'Instalações', 210, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-hidraulica-em-drywall', 'HID', 'Infra hidráulica em drywall', 'Instalações', 220, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-de-climatizacao-em-drywall', 'CLI', 'Infra de climatização em drywall', 'Instalações', 230, 'migracao-0078', 'migracao-0078'),
  ('ap-enfiacao', 'ELE', 'Enfiação', 'Instalações', 240, 'migracao-0078', 'migracao-0078'),
  ('ap-prumada-hidraulica', 'HID', 'Prumada hidráulica', 'Instalações', 250, 'migracao-0078', 'migracao-0078'),
  ('ap-prumada-de-prevencao-de-incendio', 'HID', 'Prumada de prevenção de incêndio', 'Instalações', 260, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-da-prumada-eletrica', 'ELE', 'Infra da prumada elétrica', 'Instalações', 270, 'migracao-0078', 'migracao-0078'),
  ('ap-fiacao-da-prumada-eletrica', 'ELE', 'Fiação da prumada elétrica', 'Instalações', 280, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-de-gas', 'GAS', 'Infra de gás', 'Instalações', 290, 'migracao-0078', 'migracao-0078'),
  ('ap-instalacao-de-bombas', 'HID', 'Instalação de bombas', 'Instalações', 300, 'migracao-0078', 'migracao-0078'),
  ('ap-quadros-eletricos', 'ELE', 'Quadros elétricos', 'Instalações', 310, 'migracao-0078', 'migracao-0078'),
  ('ap-acabamentos-eletricos', 'ELE', 'Acabamentos elétricos', 'Instalações', 320, 'migracao-0078', 'migracao-0078'),
  ('ap-emboco-interno', 'REB', 'Emboço interno', 'Revestimentos internos', 330, 'migracao-0078', 'migracao-0078'),
  ('ap-contrapiso-convencional', 'CTP', 'Contrapiso convencional', 'Revestimentos internos', 340, 'migracao-0078', 'migracao-0078'),
  ('ap-contrapiso-autonivelante', 'CTP', 'Contrapiso autonivelante', 'Revestimentos internos', 350, 'migracao-0078', 'migracao-0078'),
  ('ap-estrutura-de-drywall', 'DWA', 'Estrutura de drywall', 'Revestimentos internos', 360, 'migracao-0078', 'migracao-0078'),
  ('ap-chapeamento-de-drywall', 'DWA', 'Chapeamento de drywall', 'Revestimentos internos', 370, 'migracao-0078', 'migracao-0078'),
  ('ap-forro-de-gesso-ou-drywall', 'FOR', 'Forro de gesso ou drywall', 'Revestimentos internos', 380, 'migracao-0078', 'migracao-0078'),
  ('ap-impermeabilizacao', 'IMP', 'Impermeabilização', 'Revestimentos internos', 390, 'migracao-0078', 'migracao-0078'),
  ('ap-revestimento-ceramico', 'REV', 'Revestimento cerâmico', 'Revestimentos internos', 400, 'migracao-0078', 'migracao-0078'),
  ('ap-piso-vinilico-ou-laminado', 'PIS', 'Piso vinílico ou laminado', 'Revestimentos internos', 410, 'migracao-0078', 'migracao-0078'),
  ('ap-massa-corrida-e-1-demao', 'PIN', 'Massa corrida e 1ª demão', 'Pintura', 420, 'migracao-0078', 'migracao-0078'),
  ('ap-pintura-final', 'PIN', 'Pintura final', 'Pintura', 430, 'migracao-0078', 'migracao-0078'),
  ('ap-textura-de-teto-e-parede-subsolo', 'PIN', 'Textura de teto e parede (subsolo)', 'Pintura', 440, 'migracao-0078', 'migracao-0078'),
  ('ap-piso-epoxi', 'PIN', 'Piso epóxi', 'Pintura', 450, 'migracao-0078', 'migracao-0078'),
  ('ap-esquadrias-de-aluminio', 'ESQ', 'Esquadrias de alumínio', 'Esquadrias, louças e marcenaria', 460, 'migracao-0078', 'migracao-0078'),
  ('ap-portas-de-madeira', 'ESQ', 'Portas de madeira', 'Esquadrias, louças e marcenaria', 470, 'migracao-0078', 'migracao-0078'),
  ('ap-tampos-e-cubas', 'MAR', 'Tampos e cubas', 'Esquadrias, louças e marcenaria', 480, 'migracao-0078', 'migracao-0078'),
  ('ap-soleiras', 'MAR', 'Soleiras', 'Esquadrias, louças e marcenaria', 490, 'migracao-0078', 'migracao-0078'),
  ('ap-loucas-e-metais', 'HID', 'Louças e metais', 'Esquadrias, louças e marcenaria', 500, 'migracao-0078', 'migracao-0078'),
  ('ap-marcenaria-e-marmoraria-das-areas-comuns', 'MOB', 'Marcenaria e marmoraria das áreas comuns', 'Esquadrias, louças e marcenaria', 510, 'migracao-0078', 'migracao-0078'),
  ('ap-serralheria', 'SER', 'Serralheria', 'Esquadrias, louças e marcenaria', 520, 'migracao-0078', 'migracao-0078'),
  ('ap-emboco-externo', 'FAC', 'Emboço externo', 'Fachada', 530, 'migracao-0078', 'migracao-0078'),
  ('ap-juntas-e-impermeabilizacao-da-fachada', 'FAC', 'Juntas e impermeabilização da fachada', 'Fachada', 540, 'migracao-0078', 'migracao-0078'),
  ('ap-revestimento-da-fachada', 'FAC', 'Revestimento da fachada', 'Fachada', 550, 'migracao-0078', 'migracao-0078'),
  ('ap-guarda-corpo-e-arremates', 'FAC', 'Guarda-corpo e arremates', 'Fachada', 560, 'migracao-0078', 'migracao-0078'),
  ('ap-revestimento-das-areas-externas', 'EXT', 'Revestimento das áreas externas', 'Áreas externas', 570, 'migracao-0078', 'migracao-0078'),
  ('ap-piso-elevado', 'EXT', 'Piso elevado', 'Áreas externas', 580, 'migracao-0078', 'migracao-0078'),
  ('ap-infra-externa', 'EXT', 'Infra externa', 'Áreas externas', 590, 'migracao-0078', 'migracao-0078'),
  ('ap-calcamento', 'EXT', 'Calçamento', 'Áreas externas', 600, 'migracao-0078', 'migracao-0078'),
  ('ap-paisagismo', 'PSG', 'Paisagismo', 'Áreas externas', 610, 'migracao-0078', 'migracao-0078'),
  ('ap-instalacoes-provisorias', 'CAN', 'Instalações provisórias', 'Canteiro', 620, 'migracao-0078', 'migracao-0078'),
  ('ap-limpeza-grossa', 'LIM', 'Limpeza grossa', 'Limpeza e entrega', 630, 'migracao-0078', 'migracao-0078'),
  ('ap-limpeza-fina', 'LIM', 'Limpeza fina', 'Limpeza e entrega', 640, 'migracao-0078', 'migracao-0078'),
  ('ap-retoques-finais', 'RET', 'Retoques finais', 'Limpeza e entrega', 650, 'migracao-0078', 'migracao-0078'),
  ('ap-finalizacao-dos-corredores', 'RET', 'Finalização dos corredores', 'Limpeza e entrega', 660, 'migracao-0078', 'migracao-0078'),
  ('ap-acabamento-dos-subsolos', 'ACA', 'Acabamento dos subsolos', 'Limpeza e entrega', 670, 'migracao-0078', 'migracao-0078')
on conflict (id) do nothing;

insert into supply_items (id, name, kind, eap_days, approval1_days, quote_days, approval2_days, contract_days, supplier_days, supplier_confirmed, source, order_index, created_by, updated_by) values
  ('in-grua', 'Grua', 'eqp', 20, 7, 25, 5, 7, 203, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 10, 'migracao-0078', 'migracao-0078'),
  ('in-crem', 'Elevador cremalheira', 'eqp', 20, 7, 25, 5, 7, 201, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 20, 'migracao-0078', 'migracao-0078'),
  ('in-elev', 'Elevadores definitivos', 'eqp', 20, 7, 25, 5, 7, 216, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 30, 'migracao-0078', 'migracao-0078'),
  ('in-balan', 'Balancim de fachada', 'eqp', 15, 5, 15, 3, 5, 86, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 180 dias corridos', 40, 'migracao-0078', 'migracao-0078'),
  ('in-esq', 'Esquadrias de alumínio', 'mat', 20, 7, 25, 5, 7, 216, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 50, 'migracao-0078', 'migracao-0078'),
  ('in-aco', 'Aço', 'mat', 15, 5, 15, 3, 5, 27, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 60, 'migracao-0078', 'migracao-0078'),
  ('in-conc', 'Concreto usinado', 'mat', 15, 5, 15, 3, 5, 27, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 70, 'migracao-0078', 'migracao-0078'),
  ('in-madeirite', 'Madeirite', 'mat', 15, 5, 15, 3, 5, 27, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 80, 'migracao-0078', 'migracao-0078'),
  ('in-madeira', 'Madeira (sarrafos e pontaletes)', 'mat', 15, 5, 15, 3, 5, 0, false, 'Sem referência: só o fluxo interno', 90, 'migracao-0078', 'migracao-0078'),
  ('in-escora', 'Escoramento metálico', 'eqp', 15, 5, 15, 3, 5, 86, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 180 dias corridos', 100, 'migracao-0078', 'migracao-0078'),
  ('in-prot', 'Cordoalhas e protensão', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 110, 'migracao-0078', 'migracao-0078'),
  ('in-tirante', 'Tirantes', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 120, 'migracao-0078', 'migracao-0078'),
  ('in-bloco', 'Blocos cerâmicos', 'mat', 15, 5, 15, 3, 5, 27, false, 'Cadastro do Suprimentos (Giovanna), 10/12/2026', 130, 'migracao-0078', 'migracao-0078'),
  ('in-argest', 'Argamassa estabilizada', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 140, 'migracao-0078', 'migracao-0078'),
  ('in-argcp', 'Argamassa de contrapiso', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 150, 'migracao-0078', 'migracao-0078'),
  ('in-dw', 'Drywall (perfis e chapas)', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 160, 'migracao-0078', 'migracao-0078'),
  ('in-imp', 'Impermeabilização', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 170, 'migracao-0078', 'migracao-0078'),
  ('in-cer', 'Revestimentos cerâmicos', 'mat', 15, 5, 15, 3, 5, 86, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 180 dias corridos', 180, 'migracao-0078', 'migracao-0078'),
  ('in-porta', 'Portas de madeira', 'mat', 15, 5, 15, 3, 5, 86, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 180 dias corridos', 190, 'migracao-0078', 'migracao-0078'),
  ('in-louca', 'Louças e metais', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 200, 'migracao-0078', 'migracao-0078'),
  ('in-pedra', 'Bancadas e pedras', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 210, 'migracao-0078', 'migracao-0078'),
  ('in-tinta', 'Tintas', 'mat', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 220, 'migracao-0078', 'migracao-0078'),
  ('in-moest', 'Mão de obra de estrutura', 'mo', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 230, 'migracao-0078', 'migracao-0078'),
  ('in-moalv', 'Mão de obra de alvenaria', 'mo', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 240, 'migracao-0078', 'migracao-0078'),
  ('in-estaca', 'Perfuração de estacas', 'mo', 15, 5, 15, 3, 5, 21, false, 'Planilha de prazos do Suprimentos, 15/12/2026: referência anterior de 90 dias corridos', 250, 'migracao-0078', 'migracao-0078')
on conflict (id) do nothing;

insert into standard_activity_items (standard_activity_id, item_id, created_by) values
  ('ap-contencao', 'in-aco', 'migracao-0078'),
  ('ap-contencao', 'in-conc', 'migracao-0078'),
  ('ap-contencao', 'in-tirante', 'migracao-0078'),
  ('ap-estacas', 'in-aco', 'migracao-0078'),
  ('ap-estacas', 'in-conc', 'migracao-0078'),
  ('ap-estacas', 'in-estaca', 'migracao-0078'),
  ('ap-blocos-de-fundacao', 'in-aco', 'migracao-0078'),
  ('ap-blocos-de-fundacao', 'in-conc', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-aco', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-conc', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-madeirite', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-madeira', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-escora', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-prot', 'migracao-0078'),
  ('ap-estrutura-de-concreto', 'in-moest', 'migracao-0078'),
  ('ap-piso-de-concreto', 'in-conc', 'migracao-0078'),
  ('ap-piso-de-concreto', 'in-aco', 'migracao-0078'),
  ('ap-grua', 'in-grua', 'migracao-0078'),
  ('ap-elevador-cremalheira', 'in-crem', 'migracao-0078'),
  ('ap-montagem-de-balancins', 'in-balan', 'migracao-0078'),
  ('ap-elevador-definitivo', 'in-elev', 'migracao-0078'),
  ('ap-alvenaria', 'in-bloco', 'migracao-0078'),
  ('ap-alvenaria', 'in-argest', 'migracao-0078'),
  ('ap-alvenaria', 'in-moalv', 'migracao-0078'),
  ('ap-emboco-interno', 'in-argest', 'migracao-0078'),
  ('ap-contrapiso-convencional', 'in-argcp', 'migracao-0078'),
  ('ap-estrutura-de-drywall', 'in-dw', 'migracao-0078'),
  ('ap-impermeabilizacao', 'in-imp', 'migracao-0078'),
  ('ap-revestimento-ceramico', 'in-cer', 'migracao-0078'),
  ('ap-massa-corrida-e-1-demao', 'in-tinta', 'migracao-0078'),
  ('ap-esquadrias-de-aluminio', 'in-esq', 'migracao-0078'),
  ('ap-portas-de-madeira', 'in-porta', 'migracao-0078'),
  ('ap-tampos-e-cubas', 'in-pedra', 'migracao-0078'),
  ('ap-loucas-e-metais', 'in-louca', 'migracao-0078')
on conflict do nothing;

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é explícito porque
-- no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table standard_activities enable row level security;
alter table lob_service_standards enable row level security;
alter table standard_activity_exclusions enable row level security;
alter table supply_items enable row level security;
alter table supply_item_overrides enable row level security;
alter table standard_activity_items enable row level security;
alter table work_activity_item_exceptions enable row level security;
alter table supply_contracts enable row level security;
grant select, insert, update, delete on
  standard_activities, lob_service_standards, standard_activity_exclusions, supply_items, supply_item_overrides,
  standard_activity_items, work_activity_item_exceptions, supply_contracts
to service_role;

comment on table standard_activities is 'Cronograma de suprimentos (0078): macrofluxo padrão da ATR, cadastro único.';
comment on table lob_service_standards is 'Cronograma de suprimentos (0078): de-para serviço da Linha de Balanço (nome normalizado) × atividade padrão, por obra; nula = fora do padrão.';
comment on table standard_activity_exclusions is 'Cronograma de suprimentos (0078): atividade padrão que não se aplica na obra.';
comment on table supply_items is 'Cronograma de suprimentos (0078): insumos (material, equipamento, mão de obra) com fluxo interno e fornecedor em dias úteis.';
comment on table supply_item_overrides is 'Cronograma de suprimentos (0078): dias do fornecedor próprios de uma obra.';
comment on table standard_activity_items is 'Cronograma de suprimentos (0078): insumos de cada atividade padrão, para todas as obras.';
comment on table work_activity_item_exceptions is 'Cronograma de suprimentos (0078): insumo acrescentado ou tirado de uma atividade numa obra.';
comment on table supply_contracts is 'Cronograma de suprimentos (0078): etapa registrada, responsável e próxima ação de uma contratação (obra × insumo × frente).';

notify pgrst, 'reload schema';
