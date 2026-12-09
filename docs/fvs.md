# FVS ligada ao Obra 360

A FVS (Fichas de Verificação de Serviço) é o sistema de qualidade das obras: fichas por serviço e local, NCs, painéis, Evolução e Auditoria PQT. Ela foi feita e é mantida pelo Thiago (AIRON Labs), roda no Hub de Engenharia, em `fvs.atrincorporadora.com.br`, e usa o mesmo login do Portal Inteligência.

## Decisão (30/11 e 01/12/2026)

- Em 30/11/2026 o Bruno Wissner pediu no grupo da SEPAT para "linkar o app de FVS com o Obra 360" (ele preenche os cronogramas da FVS com um agente pelo navegador). O usuário pediu ao Thiago, por e-mail ("FVS dentro do Obra 360, como módulo, para a Claudia enxergar tudo"), para trazer a FVS para dentro do Obra 360.
- Em 01/12/2026 o Thiago recomendou **não incorporar**: mover código e banco seria refazer o app, com risco no histórico, nas fotos, nas assinaturas, no preenchimento offline e nos painéis do aditivo 015. A FVS fica no banco do Hub de Engenharia; **nada foi migrado para o `takt-hub`**. Os dois sistemas se ligam pelos dados.
- O usuário concordou e pediu as três partes abaixo.

## O que foi entregue no Obra 360 (01/12/2026)

**Atualização de 01/12/2026, noite:** o Thiago trocou a chave (a antiga, que tinha ido por e-mail, não vale mais) e pôs a nova `FVS_OBRA360_TOKEN` direto no `.env` do servidor, na produção e na homologação, sem passar por e-mail. Ele também preencheu o código do Sienge nas seis obras da FVS (Atmos 32, Essenza 33, Mozine 34, Blentt 35, Brizz 40 e Bioma 44) e aceitou a regra das datas de liberação (seção "Próximas etapas"). Com isso a leitura pela Claudia foi juntada ao `main` e sai na **V1.12.1** (o número V1.6.1 previsto abaixo foi usado por outra publicação). Tauá e Sonatta seguem sem código até terem o empreendimento ligado no Obra 360, e continuam ligadas pela sigla e pelo nome.

**Situação em 01/12/2026 (tarde):** o item 2.6 do menu foi **publicado como V1.5.1**. A leitura pela Claudia (parte 1) está pronta e guardada no ramo `fvs-claudia` do GitHub. Ela **não foi publicada** porque o PUBLICAR.md proíbe publicar código que usa variável nova antes de ela estar no `.env` do servidor, e o Thiago ainda não confirmou a `FVS_OBRA360_TOKEN`. Quando ele confirmar, junte o ramo ao `main`, devolva à seção do manual (`src/modules/agente/manual/fvs.ts`) as partes "O que a Claudia lê da FVS" e "Quando a Claudia não consegue ler", que estão no ramo, e publique como V1.6.1 (funcionalidade nova).

### 1. A Claudia lê a FVS (`consultar_fvs`): juntada ao `main` na V1.12.1

Ferramenta da Claudia geral (só administradores), só leitura, pela consulta `fvs-consulta-obra360` que o Thiago publicou em 01/12/2026 (Edge Function no Supabase da FVS, `POST` com `Authorization: Bearer`).

- **Focos:** `resumo` (padrão: o painel da FVS e a auditoria PQT), `fichas`, `ncs`, `liberacoes` (o cronograma da FVS: local × serviço com a data de liberação), `evolucao` (mês a mês) e `pqt`.
- **Filtros:** `situacao` por foco (fichas: em_andamento, vencidas, sem_liberacao, aguardando, assinadas, todas; NCs: abertas, vencidas, graves, encerradas, canceladas, todas; liberações: pendentes, atrasadas, sem_liberacao, concluidas, todas), `busca` (local, serviço, empreiteiro, descrição), `de`/`ate` e `limite`.
- **"Todas" as obras:** uma linha por obra (painel e PQT, sem fichas); o detalhe é de uma obra por vez.
- **Ligação das obras** (`matchFvsWork`, em `src/domain/fvs.ts`): empreendimento do Sienge, depois sigla, depois nome sem acento. Desde a noite de 01/12/2026 a FVS tem o código do Sienge em Atmos, Essenza, Mozine, Blentt, Brizz e Bioma, e essas seis passam a ligar por ele (a Mozine deixa de depender do nome). Antes disso, sem código em nenhuma obra, a sigla ligou Atmos, Blentt, Brizz, Essenza e Tauá, e o nome ligou Mozine (MZN × MOZ), Bioma e Sonatta. Nova Sede e SEPAT não têm FVS. A obra da FVS sai sempre da obra do Obra 360 que a pessoa pode abrir; o modelo nunca escolhe o id da FVS.
- **Nomes que a consulta não traz:** o empreiteiro das NCs e do painel (só o id) vem das fichas; o local vira caminho pela árvore de locais ("PAV 02 › AP 201", sem a raiz única).
- **Motivos sem dado** (não são erro da ferramenta): chave ausente no servidor, obra sem correspondente na FVS, FVS fora (com o código de rastreio da FVS).
- **Leituras:** lista de obras da FVS em memória por 10 minutos; o resto só durante a pergunta, sem repetir a mesma consulta. Resumo do Blentt em ~1,1 s.

Arquivos: `src/domain/fvs.ts` (tipos, rótulos, ligação, caminho do local), `src/infrastructure/integrations/fvs/client.ts` (leitura com a chave), `src/application/use-cases/agent-fvs-report.ts` (spec, validação, texto), `src/application/use-cases/agent-global-tools.ts` e `src/infrastructure/agent/global-data.ts` (ligação), `src/infrastructure/agent/chat.ts` (prompt), `src/modules/agente/manual/fvs.ts` e `agente.ts` (manual). Testes: `tests/agent-fvs.test.ts` e `tests/agent-global-tools.test.ts`.

**Variável nova no servidor:** `FVS_OBRA360_TOKEN` (a chave que o Thiago gerou; dá leitura de todas as obras da FVS). Só no `.env` do servidor; nunca no repositório, no navegador ou em registro. Sem ela a Claudia responde que a consulta não está configurada.

### 2. Item "2.6 · FVS" no menu da obra: publicado (V1.5.1)

No fim do grupo **2 · Controles de obra**, abre `fvs.atrincorporadora.com.br` numa aba nova (`FVS_ITEM`, em `src/modules/layout/work-nav.tsx`). Não é aba do Obra 360: sem rota, sem cabeçalho, fora de `WORK_TABS` e da faixa do celular. Aparece para todos, porque a liberação por pessoa da FVS é do Portal. Quem usou a FVS há pouco naquele navegador entra direto; quem não usou passa pelo Portal.

### 3. Resposta ao Thiago

Rascunho no Gmail (não enviado até a publicação da V1.5.1): pede a variável `FVS_OBRA360_TOKEN` no servidor antes da publicação da parte 1 e propõe a regra das datas de liberação.

## Validação

- Leitura real (somente leitura) da consulta da FVS em 01/12/2026, com a chave em `.env.local` (fora do git): os formatos de todas as consultas foram conferidos com a resposta, não só com o documento (por exemplo: o status `preenchida` das fichas, a situação `no_prazo` das liberações, `fvs_abertas` = todas as fichas iniciadas). O relatório de cada foco foi gerado sobre os dados reais do Blentt e o resumo de "todas" sobre Atmos, Blentt, Mozine e Nova Sede.
- Testes de unidade e a sequência do CI (detalhe no commit).
- **Publicado em 01/12/2026, noite:** V1.12.1, commit `da6c289311a1` (a chave entrou na produção com essa publicação, como o Thiago indicou). Resposta enviada a ele, com o Wissner em cópia.
- **Não verificado:** a Claudia respondendo logada no servidor da ATR e o item do menu no navegador logado.

## Próximas etapas (não implementadas)

**Datas de liberação vindas do Obra 360.** Hoje as 479 datas vigentes (6 obras) são digitadas na tela de cronograma da FVS (`fonte = manual`), presas a locais e modelos de ficha da FVS, que são cadastros diferentes dos locais e serviços da Linha de Balanço. Para o Obra 360 mandar as datas, faltam:

1. **De-para:** cada local da LB com o `local_id` da FVS e cada serviço da LB com o `ficha_modelo_id`. O ponto de partida é a consulta `liberacoes` (todos os pares local × serviço da obra); os níveis foram digitados à mão ("APARTAMENTO"/"Apartamento", "BALANCIM"/"BALANCIN"), então precisa de quem conhece as duas pontas.
   **Planilha de partida gerada em 01/12/2026** ("De-para LB × FVS", .xlsx entregue ao usuário para subir no Drive): abas Leia-me, Locais (803 linhas: cada local da FVS com par, nas 6 obras), Serviços (104 modelos de ficha por obra), Comparação de datas (os 475 pares com data digitada × o bloco da LB) e Listas. Sugestões por regra de nome (pavimento pelo número, apartamento pelo andar, fachada pelo pano ou trecho, blocos e estacas no local da infraestrutura, serviço pelo código da ficha) com desempate pelos blocos que existem na LB; o término do bloco é calculado com o calendário da obra (`activityFinish`). Resultado: todos os locais com sugestão (as fachadas do Blentt com confiança baixa, porque a FVS numera os panos e a LB divide por orientação); 96 de 104 modelos com sugestão. Achado: as datas digitadas na FVS não acompanham a LB (diferença mediana de −1 dia no Atmos, 11 no Blentt e no Brizz, 27 no Essenza, 43 na Mozine). Falta a conferência pelo usuário e pelo Wissner.
2. **Regra de conflito** entre a data do Obra 360 e a digitada na FVS. Sugestão levada ao Thiago: depois que um par estiver ligado, a data do Obra 360 manda e a tela da FVS deixa de editar aquele par.
3. O Thiago abre o recebimento das datas do lado da FVS.

## Proposta de UX do campo e fim da terminalidade do Obra 360 (07/12/2026)

**Decisões do usuário (07/12/2026):** (1) a ordem do campo da FVS deve virar obra → local → o que fazer ali → ficha, em vez de começar pelo catálogo de 170 fichas; (2) a **terminalidade do Obra 360 (2.1) será desligada**, por repetir a Terminalização da FVS, e a FVS passa a ser a única lista de pendências, com a vistoria avulsa (apontamento) aberta à equipe de obra; (3) a proposta vai por e-mail ao Thiago (AIRON Labs), com o Bruno Wissner (Qualidade) em cópia.

**O que foi feito:** as telas da FVS foram conferidas ao vivo em 07/12/2026 (admin e campo, só leitura, nada gravado), junto com o manual da FVS na Central de Inteligência (16/11/2026), os e-mails do aditivo 015 e a resposta do Wissner sobre a PQT Rev.01. A proposta foi publicada como página privada, "FVS no campo: proposta de UX" (`https://claude.ai/artifact/QXajCxA5h8pdh5MY5QDGSP`), com: como está hoje (evidências), regras numeradas A (ordem do campo), B (ficha), C (FVS abertas), D (pendências), E (ajustes), F (levas e responsáveis) e G (decisões em aberto), e cinco telas de modelo com dados do Atmos. O usuário compartilhou a página e aprovou o envio: o **e-mail foi enviado ao Thiago em 07/12/2026**, com o Wissner em cópia (assunto "FVS: proposta de UX do campo e uma lista só de pendências"). Aguarda a estimativa por leva e as respostas de G1 a G4.

**Achados que sustentam a proposta:** Nova FVS começa no catálogo e o local nasce "Não informar"; a obra não é lembrada (toda tela abre em Amariles); FVS abertas com 190 em andamento numa lista só por hora; cronograma do Atmos com 188 pares sem liberação; "Novo apontamento" da Terminalização só para engenheiro/admin, sem empreiteiro, responsável ATR e tipo, foto opcional. No `takt-hub`, a terminalidade do Obra 360 tem 533 pendências e 724 fotos: Mozine 289 (201 abertas, última em 24/10), Essenza 242 (149 abertas, última em 02/12, uso ativo), Blentt 2.

**O que fica do lado do Obra 360 (não implementado):** exportar as pendências e fotos do 2.1 (JSON + fotos) para a importação na FVS; de-para dos locais do 2.1 → árvore da FVS com o Wissner; `consultar_fvs` ganhar o foco "apontamentos" quando o Thiago abrir na consulta; Dashboard geral, aba 0, PDF e Claudia passarem a ler as pendências pela FVS; desligar o 2.1 (menu, liberação `terminalidade`, modo de campo, PDF, quadros do dashboard, manual) só depois da migração. A Vistoria de segurança (3.1) continua no Obra 360: é outro processo (TSTs), apenas reaproveita componentes da terminalidade (fotos, roscas).

## NCs da FVS na semana do curto prazo (09/12/2026, proposta)

**Pedido do usuário (09/12/2026):** uma tabela das NCs abertas da FVS, por empreiteiro, na tela do curto prazo (1.3), para o planejador marcar NCs e colocá-las direto na semana como tarefas. Ele apontou duas barreiras: o cadastro de empreiteiros precisa ser um só, e falta a ligação das NCs e das resoluções entre os dois sistemas. Pediu para entender, apresentar e só então enviar o e-mail ao Thiago e ao Bruno Wissner.

**Levantamento (só leitura, 09/12/2026):**

- Curto prazo: `WeeklyCommitment` tem `supplier` (texto livre), `teamId` e `localId` opcionais; a linha nasce por `create_commitment`. Não há campo de origem externa.
- Consulta da FVS (manual FVS-CONSULTA-OBRA360.md de 01/12 e resposta real conferida em 01/12): a `ncs` traz `empreiteiro_resolucao_id`, mas o empreiteiro da NC só sai pela ficha (`empreiteiro_id`/`empreiteiro_nome` em `fichas`); não existe consulta de empreiteiros. O portal do SST devolve razão social e CNPJ (`sst_empresas`, `sst_colaboradores_obra`).
- A `FVS_OBRA360_TOKEN` do `.env.local` local responde 401 (o Thiago trocou a chave em 01/12 e a nova fica só no servidor): não dá para ler NCs da FVS desta máquina. Os números da FVS não entraram na proposta.
- Obra 360 (takt-hub, últimas 8 semanas desde 12/10): 819 equipes em 10 obras. O campo Empresa está ligado ao cadastro da obra (fora dele: Essenza 12, Mozine 5, Tauá 3 nomes); o campo Equipe fica vazio em Brizz, Essenza, Tauá e Nova Sede. Conclusão: a ligação com a FVS deve ser pelo empreiteiro, com a equipe opcional.

**Proposta** (página "NCs da FVS na semana do curto prazo", https://claude.ai/artifact/LsfgmJRZCTcNV6VKVxoHhC, compartilhada pelo usuário em 09/12/2026; regras numeradas A1–A8, B1–B6, C1–C6, consulta D, etapas E e decisões Q1–Q5):

- **A · Tela:** botão "NCs da FVS" na barra do curto prazo abre um painel à direita (como a janela da Claudia), agrupado por empreiteiro (abertas, graves, vencidas, já na semana), com filtros e busca. Marcar NCs e "Levar para a semana N" (a semana analisada) cria uma linha por NC: Atividade "NC 12 · descrição (PAV 05 › AP 503)", Empresa na grafia do cadastro da obra, Equipe se o empreiteiro tiver mais de uma, Local da LB quando houver de-para. A NC levada mostra "na semana N" e não repete na mesma semana; NC sem empreiteiro fica num grupo à parte e não pode ser levada. Quem cria linhas no curto prazo usa; a chave da FVS segue só no servidor.
- **B · Ligação NC × tarefa:** coluna nova `fvs_nc_id` (e obra da FVS) em `weekly_commitments`; situação lida da consulta `ncs` a cada abertura da planilha (resolvida/concessão sugerem Sim; cancelada avisa). O Obra 360 não encerra NC (foto do depois e assinatura são da FVS). Não com causa fica no PPC. Etapa seguinte: o Obra 360 publica uma consulta só de leitura (`ncs_programadas`: nc, semana, início, fim, Sim/Não, causa) para a FVS mostrar "programada para a semana N". Apontamentos (D7 da proposta de 07/12) entram no mesmo painel.
- **C · Cadastro único:** CNPJ como chave; o portal do empreiteiro (SST, Hub) como mestre; FVS e Obra 360 guardam id do Hub e CNPJ. No Obra 360, entidade "empreiteiro" por obra, equipes apontando para ela, campo Empresa escolhendo do cadastro, tela "Ligar ao portal" e de-para inicial por nome (mesma regra `sameCompany` do histograma, 30/11). Empreiteiro novo entra pelo portal.
- **D · Pedidos ao Thiago:** na `ncs`, `empreiteiro_id`, `empreiteiro_nome`, `empreiteiro_cnpj`, `empreiteiro_hub_id` (ficha e resolução), `ficha_codigo`, `servico` e filtro `status`; consulta nova `empreiteiros` por obra; `empreiteiro_id` do Hub na `sst_empresas`; depois o foco `apontamentos` e a leitura da `ncs_programadas`.
- **E · Etapas:** (1) painel, "Levar para a semana", `fvs_nc_id` e leitura da situação, com empreiteiro ligado por nome e aviso quando não casar: não depende da FVS; (2) cadastro único e campos novos da consulta; (3) FVS mostra a programação e apontamentos entram.

**E-mail:** enviado em 09/12/2026 como resposta na conversa "FVS: proposta de UX do campo e uma lista só de pendências" (Thiago no Para, Wissner em cópia), com o link da página e os pedidos a cada um. Sem devolução.

**Nada implementado.** Pendências: resposta do Thiago (a FVS já usa a tabela de empreiteiros do portal? estimativa dos campos e consultas) e do Wissner (Q2: só status "aberta" entra; Q3: uma linha por NC; empreiteiro em toda NC; de-para por obra). Ao codar a etapa 1: migração para `fvs_nc_id`, painel em `src/modules/curto-prazo/`, leitura no servidor pela `createFvsReader`, PDF, manual da Claudia e dashboards no mesmo trabalho.
