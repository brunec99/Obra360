# Checklist de equipamentos (aba 9)

> **12/11/2026:** a aba 9 passou a ser a **3.2** e a tela logada deixou de ser aberta a todos: é liberada por pessoa (módulo `checklist`). O QR do operador não muda. O código do operador pelo QR foi publicado em `df1e428`. Ver [Menu numerado e liberações](menu-e-liberacoes-2026-11-12.md).

> **19/12/2026:** com o grupo 2 · Custo no menu, a SST virou o grupo 4 e a 3.2 passou a ser a **4.2**.

Entregue em 11/11/2026, a pedido do usuário ("vamos desenvolver um módulo de checklist diário, semanal e
mensal de equipamentos"; "checklist permita que o tst edite"). Fica no grupo **SST** do menu, abaixo da
vistoria de segurança.

**Situação:** código, testes e migração prontos e validados localmente (testes, tipos, lint, validação das
migrações e build). **A migração 0047 ainda não foi aplicada no Supabase**, a tela não foi exercitada num
navegador e nenhuma gravação foi feita num banco real. Sem a 0047 a aba responde "indisponível" e as
demais seguem normais. **Nenhum modelo vem cadastrado:** as fichas da empresa não foram fornecidas, então
os TSTs criam os modelos na própria tela.

**Atualização de 11/11/2026 (noite):** a migração foi aplicada no `takt-hub` pela CLI do Supabase, a pedido do usuário, e conferida no catálogo (tabela, RLS ligada, grant para `service_role`, sem acesso de `anon`). A tela ainda não foi aberta logada em produção.

## Rascunho no aparelho, reenvio sem duplicar e foto mais leve no QR (22–23/12/2026)

**Pedido do usuário** (22/12/2026): "deixar tudo mais rápido para os operadores". A auditoria do mesmo dia apontou quatro problemas no checklist pelo QR: (1) não havia rascunho, e o operador perdia as respostas quando o celular recarregava a página (a câmera tira o navegador da memória, o sinal cai, a aba fecha); (2) o reenvio dentro de 60 s aparecia como erro com a primeira inspeção já gravada e, passado um minuto, gravava uma segunda inspeção igual, com outro aviso ao TST; (3) a foto subia com até 600 KB; (4) abrir o QR lia o checklist inteiro da obra para mostrar um equipamento. **A mudança de fluxo do operador foi aprovada pelo usuário.** Notas dos pacotes: [D9](otimizacao/D9.md) (QR), [D3](otimizacao/D3.md) (avisos por e-mail), [P5](otimizacao/P5.md) (leitura em paralelo) e [P9](otimizacao/P9.md) (a aba abre pela base); índice em [docs/otimizacao](otimizacao/README.md).

**Situação: implementado, no ar desde 23/12/2026 como `V2.4.1`.** Sem migração. Publicado no commit `0dd6c728c668`; as validações e o que falta conferir logado estão no [índice da leva](otimizacao/README.md). **Nada foi aberto num navegador nem num celular**, e nenhuma gravação foi feita num banco real.

### O que muda para quem preenche pelo QR

- **Rascunho no aparelho** (`localStorage`), por equipamento, checklist e dia. Guarda as respostas, as observações, o local, o nome, a empresa e se o formulário estava aberto. Grava 0,4 s depois de cada alteração e na hora em que a página é escondida (que é quando o celular abre a câmera). As fotos ficam numa chave própria, só as que cabem; se não couberem, ou se o aparelho recusar, ficam de fora e a tela avisa.
- **Ao recarregar, a tela volta direto ao formulário que estava aberto**, com o aviso "Suas respostas voltaram como estavam. Confira, assine e envie." (mais "As fotos não ficaram guardadas: tire de novo." quando for o caso) e o botão **Começar do zero**.
- **Voltar não perde mais o que foi preenchido:** o cartão do checklist mostra "Preenchimento começado neste aparelho." e o botão vira **Continuar**.
- Embaixo do botão de enviar: "Suas respostas ficam guardadas neste aparelho até o envio." ou, sem armazenamento (aba anônima), "Este aparelho não guarda as respostas: não feche a página antes de enviar.".
- O rascunho sai quando o envio confirma; os de outros dias, de qualquer equipamento, são apagados ao abrir a tela. **A assinatura nunca fica guardada.**
- **Enviar de novo grava uma inspeção só**, com um aviso só ao TST. Se o sinal cair na hora de enviar, o operador pode recarregar, assinar e enviar de novo: a resposta é "Checklist enviado", com a hora da primeira gravação.
- **Foto mais leve pelo QR:** 1024 px, qualidade 0,7, teto de 300 KB (com degraus até 640 px). A tela logada continua com 1280 px e ~600 KB.

### Como funciona

- **Id do preenchimento** (`submissionId`, 16 a 64 caracteres, gerado no aparelho e guardado no rascunho): o mesmo em todo reenvio. Fora do formato, o servidor recusa o envio inteiro ("Envio inválido.").
- **O id da inspeção vinda do QR passa a ser derivado** (`operatorRunId`: SHA-256 do equipamento, do id do preenchimento e do conteúdo, em forma de UUID), em vez de sorteado. O equipamento que entra na conta vem do servidor, pelo segredo do link. O conteúdo é checklist, local, respostas com observação, observação geral, nome, empresa e ids das fotos; a assinatura fica de fora.
- **Reenvio** (`findOperatorResend`, antes de planejar): se este mesmo preenchimento já está gravado, a rota responde o sucesso dele, sem gravar. Vale a qualquer hora, e não só em 60 s. Tela aberta antes da publicação (sem id): conteúdo igual ao de uma inspeção do mesmo checklist vinda do QR há menos de 60 s. Mudou uma resposta, uma observação, a empresa ou as fotos: é outro preenchimento, e valem as regras de sempre (barrado em 60 s para o mesmo nome; depois, grava outra). O freio de 60 s do planejador não mudou.
- **Dois envios ao mesmo tempo:** se a gravação falha e a inspeção com o id deste envio existe (a chave primária barrou o segundo), a rota responde o sucesso dela.
- **No reenvio os avisos são chamados de novo de propósito:** a chave de cada e-mail leva a inspeção e a pessoa, então nada sai repetido; se o primeiro envio gravou e caiu antes de enfileirar, o aviso entra agora.
- **Leitura só do equipamento do QR** (`loadEquipmentChecklist`, em `checklist-repository.ts`): os modelos, as inspeções deste equipamento na janela de 120 dias e as liberações dele anteriores à janela, as três leituras juntas. O `GET` devolve a mesma resposta de antes. O `POST` monta a tela atualizada do que já foi lido mais a inspeção gravada, **sem ler o banco de novo**; antes, uma falha nessa segunda leitura devolvia 502 com a inspeção já gravada.
- **Rascunho com leitura desconfiada** (`parseChecklistDraft`, em `src/domain/equipment-checklist.ts`): só volta o que é de hoje e deste checklist, com respostas só dos itens que o checklist ainda tem e textos cortados nos limites. Fotos: só JPEG, dentro do limite do envio, até 4, com teto total de 1,5 milhão de caracteres. A chave do rascunho usa só o começo do segredo do link. Todo acesso ao `localStorage` está em `try/catch`.

### Tela logada e servidor (sem mudança no uso)

- **A aba 4.2 abre pela base** (P9): `ChecklistOverview` lê só obras e usuários do planejamento (`usePlanningBase()`), sem esperar a carga completa.
- **`loadChecklist` em paralelo** (P5): modelos, equipamentos, inspeções da janela e liberações antigas saem juntas; as conferências de erro seguem na ordem de sempre e a lista final tem a mesma ordem.
- **Avisos junto com a releitura** (D3): em `/api/checklist/commands`, depois de gravar uma inspeção nova com não conformidade, os e-mails de não conformidade e de embargo são enfileirados ao mesmo tempo que a releitura que monta a resposta, e a rota espera os dois; antes vinham um depois do outro. O formato da resposta é o mesmo. A primeira leitura do checklist continua inteira.

### Decisões tomadas na implementação

- **A assinatura não fica no rascunho.** É o ato de quem envia, leva segundos para refazer e, guardada num celular dividido, poderia ser enviada por outra pessoa. Assinar de novo depois de recarregar não faz outro preenchimento (a assinatura não entra na comparação); tirar a foto de novo faz (id novo).
- **"O mesmo preenchimento" é só o demonstrável:** mesmo equipamento, mesmo id e mesmo conteúdo.
- **Reenvio reconhecido também depois de 60 s**, sem coluna nova: a garantia é a chave primária de `checklist_runs`. É onde estava a duplicata de verdade (o envio pendurado no sinal fraco passa de um minuto).
- **Os modelos continuam sendo lidos todos** no QR: saber quais valem para o equipamento depende do tipo comparado sem acento nem maiúsculas, que o banco não faz.
- **A foto leve vale só para o QR**, e os limites do servidor foram mantidos (6 MB de corpo, 1,2 milhão de caracteres por foto): uma tela do QR aberta antes da publicação ainda manda fotos de até 600 KB.

### Validação de 22–23/12/2026

- `tests/checklist-qr-resend.test.ts` (7, novo) e `tests/checklist-qr-draft.test.ts` (8, novo); os 28 arquivos de teste que citam o checklist, um a um, todos verdes (entre eles `checklist` 28, `checklist-embargo` 9, `checklist-nc-email` 6 e `checklist-report` 7). `tsc --noEmit`, ESLint e Prettier limpos nos arquivos do pacote.
- **Não validado:** a tela num navegador; o `localStorage` e a câmera num celular de verdade; a rota contra o banco real; a sequência completa da CI, o build e os e2e.

### Pendente

- **QA da tela do QR, que é o primeiro ponto a conferir:** o rascunho mexe em estado inicial lido do `localStorage`, em efeitos e na volta automática ao formulário, e nada disso foi visto rodando. A nota D9 traz o roteiro de doze passos no celular (rascunho, câmera, Voltar, Começar do zero, reenvio no modo avião, foto nítida na tela logada e no PDF, aba anônima, dia seguinte).
- **Celular dividido:** o rascunho (respostas, nome, empresa, fotos) fica no aparelho até o envio, até "Começar do zero" ou até alguém abrir um QR no dia seguinte. Quem abrir o mesmo QR no mesmo dia e aparelho vê o preenchimento começado.
- **Espaço do aparelho:** em geral as quatro fotos cabem; no pior caso só três, e a tela avisa. Vários rascunhos com fotos no mesmo dia podem encher o armazenamento do site; as fotos saem primeiro.
- **Sucesso com a primeira gravação:** se o TST corrigiu a inspeção entre o envio e o reenvio, o reenvio continua reconhecido e nada é regravado.
- **Próximas etapas, não implementadas:** tempo limite no envio; baixar o limite do corpo para 4 MB quando não houver mais tela antiga aberta; leitura do checklist sem as inspeções para os comandos de cadastro.
- **Manual da Claudia** (`src/modules/agente/manual/checklist.ts`): atualizado em 23/12/2026, com a subseção "Pelo QR: respostas guardadas no aparelho e envio repetido" ([nota I1](otimizacao/I1.md)). A seção `checklist-equipamentos` ficou a 33 caracteres do teto de 9.000 do teste. A tela do QR não tem tour.

## Assinatura do responsável pelo preenchimento (16/12/2026)

**Pedido:** e-mail da responsável de SST de 16/12/2026, na conversa "Obra360: liberar o QR do checklist de equipamentos no Cloudflare Access": (1) "Operador do equipamento (opcional)" passa a "Responsável pelo preenchimento"; (2) "Empresa do operador (opcional)" passa a "Empresa do responsável pelo preenchimento"; (3) "Assinatura do operador (opcional)" passa a "Assinatura do Responsável pelo preenchimento". O usuário mandou "veja o email da renata sobre mudanças solicitadas, corrija e mande para ela". Versão **V1.37.3** (a V1.37.2 foi o e-mail pela caixa aplicativo@, de outra sessão, publicada no mesmo dia). **Publicada em produção em 16/12/2026** (`cb94c7c62c8b`, CI e Imagem verdes, sem migração) e resposta enviada à responsável de SST na mesma conversa.

- **Formulário da tela logada** (`checklist-overview.tsx`): os três rótulos trocados. O "(opcional)" ficou, porque os campos continuam opcionais na tela logada (decisão do Claude: o pedido troca o nome, não a regra). O exemplo do nome virou "Nome completo de quem preenche" e a dica embaixo da empresa virou "Preenchendo por outra pessoa, como o operador do equipamento, escreva o nome e a empresa dela e peça a assinatura ao lado."
- **Coerência, por decisão do Claude:** "Ver respostas" e o relatório em PDF (`report-print.tsx`) dizem "Responsável pelo preenchimento: …" no lugar de "Operador: …", e "Assinado por" cai em "responsável não informado" sem nome. As mensagens de limite de tamanho (`checklist-commands.ts`) usam os nomes novos dos campos.
- **Não mudou:** os dados gravados (`operator_name`, `operator_company`, assinatura), sem migração; a tela do QR, que já fala com quem preenche ("Seu nome completo", "Empresa em que você trabalha", "Assinatura"); os e-mails (o de não conformidade já dizia "Preenchido por …"; o de embargo segue com "Operador: …"); e os textos que chamam o link de "QR do operador".
- Manual da Claudia (`manual/checklist.ts`) e tour da aba atualizados com os nomes novos.
- **Validação:** sequência do `ci.yml` local (tipos, lint, Prettier, testes, validação das migrações, build e e2e). A tela não foi aberta logada.

## Preenchimento aberto pelo link dos dashboards (09/12/2026)

**Pedido:** e-mail da responsável de SST de 09/12/2026, na conversa "Obra360: liberar o QR do checklist de equipamentos no Cloudflare Access": "Fazer o ajuste no Dashboard Geral no item 3.2 Checklist onde consigo clicar no campo em vermelho direcionando para o preenchimento pendente." O usuário mandou "veja o email da renata, corrija e responda". O detalhe dos dashboards está em [Dashboard](dashboard.md), seção "Clique no vencido do checklist leva ao preenchimento (09/12/2026)". **Publicado em produção em 09/12/2026 como V1.23.2** (`a371712627e1`); resposta enviada à responsável de SST.

- **Endereço:** `/obras/{obraId}/checklist?preencher=<id do equipamento>&checklist=<id do modelo>` (`checklistFillPath` em `src/shared/format.ts`). Os dashboards montam esse link a partir dos ids que `ChecklistBlock.pendingList` passou a trazer.
- **Comportamento da aba** (`ChecklistOverview`, agora `Suspense` + `ChecklistPage`, o mesmo desenho do histograma com `?dia=`): com os dados carregados, se o checklist pedido ainda espera inspeção hoje (`awaitsRun`: pendente, com baixa "não se aplica" ou liberação sem registro) e a pessoa registra inspeções, o formulário de inspeção nova abre no topo, como o botão **Preencher** de "A fazer". O formulário aberto pelo link é um **valor derivado** (`filling = chosenFilling ?? link`), sem efeito: fechá-lo (Cancelar ou gravar) marca o link como dispensado e ele não reabre; a URL continua a mesma.
- **Quando não abre**, a tela fica em "Checklists de hoje" e avisa uma vez (toast): checklist não encontrado (saiu do equipamento ou equipamento desativado), modo de consulta (quem não é TST nem admin), ou já feito hoje (está em Realizados; outra inspeção se registra pelo checklist feito).
- Sem migração. O QR do operador e o relatório em PDF não mudam.

## Checklists de hoje, mensal de 30 dias, liberação sem prazo, embargo e relatório em PDF (01/12/2026)

**Pedido:** e-mail da responsável de SST de 01/12/2026, "Ajuste portal 360 - Checklist", na conversa "Planejamento 360: mudanças na parte de SST e novo checklist de equipamentos". O usuário mandou "entenda, corrija e responda o email".

1. "Checklist mensal considerar o mesmo vencido quando a data da última inspeção realizada for superior a 30 dias."
2. "Liberações não deve conter prazo ou cobrança de preenchimento. (Será preenchido quando houver alguma situação)"
3. "Relatório em PDF do checklist preenchido -> Ter opção de importar o preenchimento diário com foto e assinatura bem como as tratativas quando solicitado para apresentar em fiscalização."
4. "Melhorar a visualização do portal deixando mais claro o que foi realizado no dia e o que está pendente de ser feito, bem como opção de baixar o que não se aplica no dia. os demais sempre manter guardado para consulta."
5. "Quando a NC for citada pela terceira vez consecutiva considerar um email com copia para o TST e engenheiro sobre a correção do item e embargo do equipamento."

**Situação:** **publicado em produção em 01/12/2026 como V1.11.1** (`0139372790ef`, CI e Imagem verdes; foi junto a V1.10.2 de outra sessão, `114246c`). **Não há migração** (nem no Obra 360 nem no Takt Hub). Com o OK do usuário, a resposta foi enviada à responsável de SST na mesma conversa, com cópia ao Gabriel, listando as regras decididas para ela poder mudar.

### Decisões tomadas na implementação (do Claude; o usuário pediu "corrija" sem ver as regras antes)

- **Mensal (1):** vale por 30 dias a partir da última inspeção (`MONTHLY_VALID_DAYS`): feito em 01/11, vale até 01/12 e vence em 02/12. "Superior a 30 dias" foi lido ao pé da letra: no 30º dia ainda vale. O mensal que nunca foi feito aparece como "pendente"; o que já teve inspeção, "vencido desde dd/mm". A baixa "não se aplica" do mensal vale os mesmos 30 dias ("Não se aplica por 30 dias"). O diário e o semanal não mudaram.
- **Liberação (2):** sem registro, fica na situação nova `on_demand` ("sem prazo: preencha quando houver liberação"): não é pendente, não entra nos cartões, em `ChecklistSummary.due` (o `once` fica sempre zerado), no Dashboard, no resumo semanal nem na Claudia. **Passa a aceitar novo registro a cada situação** (pela tela, "Nova liberação"; pelo QR, "Preencher de novo"): sem prazo, ela é um evento (o equipamento chegou, voltou da manutenção, foi remontado), e excluir a anterior para registrar outra apagaria o histórico que a fiscalização pede. Liberação com não conformidade sem tratativa ainda conta como não conformidade. O cartão "Liberações pendentes" saiu; `ChecklistSummary.releases` conta quantas existem e quantas têm registro.
- **Visualização (4):** "baixar o que não se aplica" foi lido como **dar baixa** (marcar "não se aplica"), e não como download. A seção principal virou **Checklists de hoje**: à esquerda **A fazer**, à direita **Realizados** (primeiro "Hoje", depois "Em dia, feitos antes": semanal da semana e mensal dos últimos 30 dias), e embaixo, recolhidas, **Baixa: não se aplica** e **Liberações**. A baixa é em lote: caixas de marcar nos pendentes, "Marcar todos" e **Dar baixa: não se aplica (N)**, com um motivo só; a recusa de um item recusa o lote. Os equipamentos (QR, etiquetas, cadastro, desativados) foram para **Equipamentos e QR**, recolhida, sem as cores (a situação fica só em "Checklists de hoje"). "Os demais sempre manter guardado para consulta" já valia: o histórico (Últimas inspeções) e o relatório em PDF guardam tudo.

### Como funciona

- **Mensal:** `inCurrentPeriod(frequency, day, today)` substitui a comparação por `periodKey` no quadro (`checklistBoard`) e na baixa; `monthlyValidUntil(day)` dá o último dia válido; `pendingText(frequency, lastDoneOn)` monta o texto do pendente para a tela e para o QR (`OperatorChecklistDue.lastDoneOn` é novo). `FREQUENCY_PERIOD` saiu; `FREQUENCY_DONE.monthly` virou "nos últimos 30 dias" e `SKIP_PERIOD` diz quanto vale a baixa. Na lista do modelo, "Mensal (vence 30 dias depois da última)". O cartão "Pendentes no mês" virou **Mensais vencidos**. Os dashboards seguem `checklistBoard`, então o "vencido" do mensal mudou junto.
- **Liberação:** em `checklistBoard`, sem inspeção, `once` vira `on_demand`; `awaitsRun` inclui `on_demand`. Saiu a recusa "já foi registrada em …" de `save_run` (tela e QR); `operatorDues` devolve `canRepeat: true` para tudo. `loadChecklist` segue lendo as liberações antigas (fora da janela de 120 dias) para mostrar a última.
- **Baixa em lote:** comando novo `skip_runs { workId, items: [{ equipmentId, modelId }], note? }` (até 200), de TST e administrador, planejado junto com `skip_run` (mesmas recusas, uma marca por item). Tela: `src/modules/checklist/today-board.tsx` (`TodayBoard`), montada em `checklist-overview.tsx`, que ganhou `showEquipment` e `showReport`.

### Relatório em PDF (3)

- Botão **Relatório em PDF** em "Checklists de hoje" abre o painel `ChecklistReportPanel` (`src/modules/checklist/report-dialog.tsx`): De/Até (atalhos Este mês, Mês passado, Últimos 30 dias; padrão: do dia 1º do mês até hoje), Equipamento (inclusive desativados), Checklist, "Só inspeções com não conformidade" e "Incluir fotos" (ligado). **Gerar PDF** abre `/imprimir/checklist/<obra>/relatorio?de=&ate=[&equipamento=][&checklist=][&nc=1][&fotos=0]` numa aba nova, e o painel fica aberto para gerar outro.
- A folha (`report-print.tsx`, A4 retrato, no desenho do PDF da vistoria de segurança): faixa com os logos, período e data de geração, filtros, cartões (inspeções, com não conformidade, itens não conformes, tratados pelo TST, marcas "não se aplica", equipamentos) e, por equipamento, cada inspeção num bloco que não se parte entre folhas: dia, checklist e periodicidade, local, origem (pelo QR ou pela tela, por quem), operador e empresa, a tabela Nº · Item · Resposta · Observação · Tratativa do TST (com quem tratou e quando, ou "sem tratativa" em vermelho), observação geral, até 4 fotos inteiras (42 × 31,5 mm) e a assinatura com "Assinado por … em …". A baixa "não se aplica" sai numa linha. A impressão abre sozinha depois das imagens (até 30 s).
- Dados: `GET /api/checklist/relatorio` (mesma conferência de login e obra das outras rotas; coberta pela liberação do módulo `checklist` pelo prefixo `/api/checklist`, e a folha pela regra das folhas de impressão). Lê do banco o período pedido (`loadChecklistRange`, com os filtros de equipamento e checklist já na consulta), até **1.500 registros** (`CHECKLIST_REPORT_MAX_RUNS`; acima disso o PDF avisa em vermelho até que dia foi) e período de até **366 dias**. Assina as URLs da assinatura e das fotos em lote (`signRunsFiles`, uma hora) só das inspeções que entram, e lê só o nome de quem registrou pela tela (`findProfileNames`). O segredo do QR nunca sai por essa rota. Domínio puro em `src/domain/checklist-report.ts`.
- As fotos vão no tamanho original (o checklist não guarda miniatura): período longo com fotos dá PDF pesado; "Incluir fotos" desliga. Sem número de página, como o PDF da vistoria.

### Aviso de embargo (5)

- Regra (`src/domain/checklist-streak.ts`): mesmo equipamento, mesmo checklist e mesmo local (nº do equipamento ou pavimento), só inspeções de verdade (a baixa "não se aplica" não conta nem quebra), em ordem de dia e hora de gravação. O item (pelo id) respondido "não conforme" soma, com ou sem tratativa; "conforme", "não se aplica" ou a ausência do item zeram. **Só a inspeção nova que leva o item exatamente à 3ª seguida dispara o e-mail** (`embargoTrigger`); a 4ª não repete. `activeEmbargo` mostra o selo **Embargo** em "Realizados" enquanto a inspeção mais recente daquele lugar tiver o item com 3 ou mais seguidas; cai com a primeira inspeção sem a não conformidade (a tratativa sozinha não libera).
- Quem recebe (`src/infrastructure/email/checklist-embargo.ts`): os TSTs com a obra (os mesmos do aviso de não conformidade) e os **engenheiros da obra**, que são quem tem a obra e a liberação nova **Aviso de embargo** (`checklist-embargo` em `profiles.module_access`, sem migração, como "Concluir apontamentos"), marcada pelo administrador em Configurações → Usuários. Ninguém é tirado (nem quem registrou); quem é as duas coisas recebe uma vez. A fila não tem cópia: sai um e-mail por pessoa, e o corpo traz "Enviado para: Nome (TST), Nome (engenheiro)…", que faz o papel da cópia. **Para o administrador a liberação vale só se marcada** (`ModuleInfo.notice`): a célula dele na grade mostra o que está gravado e aceita o clique, ao contrário das outras, que vêm marcadas e travadas.
- O e-mail vai pelo modelo `obra360.html` do Takt Hub, já no ar desde o relatório semanal: o Obra 360 monta o HTML e o texto, e o Takt Hub só entrega. (Desde a V1.37.2 (16/12/2026) sai pela fila própria do Obra 360 e a caixa aplicativo@, tipo `obra360.checklist_embargo`; ver [E-mail pela caixa aplicativo@](email.md).) Nada a publicar no Takt Hub. Chave `obra360.checklist_embargo:<inspeção>:<pessoa>`. Assunto "Embargo do equipamento {equipamento} ({local}): 3ª não conformidade seguida · {obra}"; corpo com obra, equipamento, checklist, local, cada item com as 3 inspeções (dia, operador, descrição e tratativa), o pedido "Corrigir o item e manter o equipamento embargado até a correção…", o link da aba e "Enviado para". Se passar dos limites, os itens além dos primeiros saem resumidos. Falha nunca derruba a gravação e vai a log só com códigos e ids.
- As duas rotas de gravação (tela e QR) chamam `notifyChecklistEmbargo` junto com o aviso de não conformidade, com as inspeções da janela carregada antes da gravação mais a nova. Nenhuma rota nova em `/api/publico/`.

### Validação de 01/12/2026

- Testes: `tests/checklist.test.ts` (28; novos: mensal de 30 dias, liberação sem prazo e repetível, baixa em lote; ajustados os que afirmavam a liberação única e pendente), `tests/checklist-report.test.ts` (7), `tests/checklist-embargo.test.ts` (9), `tests/module-access.test.ts` (a permissão nova), `tests/agent-manual.test.ts`.
- Navegador (`next dev` com as rotas do checklist respondidas pelas regras reais em memória), em 1.440 px e em celular de 390 px: cartão "Mensais vencidos" e nada de "Liberações pendentes"; mensal "vencido desde" e "vale até"; selo de embargo no diário com o mesmo item não conforme 3 dias seguidos; "tratada pelo TST"; Realizados com "Hoje" e "Em dia, feitos antes"; baixa em lote de 2 pendentes (comando `skip_runs` com o motivo) e "Desfazer a baixa"; "Liberações" com "Nenhuma registrada. Sem prazo." e "Nova liberação" abrindo o formulário; "Equipamentos e QR" recolhido, com o aviso do equipamento sem checklist; painel do PDF; página real de impressão abrindo e chamando a impressão, e recusando período invertido; sem rolagem lateral e sem erro no console. O PDF em si foi conferido com o componente real numa página de teste (cabeçalho, cartões, aviso de corte, linha de "não se aplica", NC em vermelho, tratativa com autor, 4 fotos, assinatura).
- **Não validado:** a rota do relatório contra o banco real e as URLs assinadas de verdade; o e-mail de embargo de ponta a ponta (fila, envio e leitura no Gmail/Outlook); o uso logado em produção.

### Pendente

- A responsável de SST (admin) marcar os engenheiros de cada obra com **Aviso de embargo** (Configurações → Usuários; desde 20/12/2026, na visão "Classes", nas colunas dos avisos, que continuam por pessoa: ver [classes de usuário](classes-usuario.md)); sem isso o e-mail vai só aos TSTs.
- Conferir em produção um relatório real com fotos e assinatura, e o primeiro e-mail de embargo.
- Ouvir a equipe de SST sobre as regras decididas aqui (liberação repetível, baixa do mensal por 30 dias, embargo só como aviso, sem travar o QR).

## Tratativa do TST, "não se aplica", página recolhida, câmera e a tela em branco na foto (23/11/2026)

**Pedido:** dois e-mails da responsável de SST na conversa do Cloudflare Access. O usuário mandou "termine" e "mande por email".

De 19/11/2026 (manhã), que tinham ficado para depois:

1. "Itens NC: incluir campo de tratativa para preenchimento do TST (exemplo, quando o item é NC o TST deve colocar um texto com a manutenção realizada ou agendada)."
2. "Tem dias que não temos serviço em balancim e ele fica aparecendo como pendente, neste caso conseguimos colocar uma opção de não se aplica para o dia?"
3. "Manter página limpa: manter recolhido" (print de "Últimas inspeções" e "Modelos de checklist").

De 23/11/2026:

4. "Quando realizamos a solicitação para anexo da foto dos equipamentos ele fica nesta página, tanto celular quanto computador" (print da tela logada do checklist toda em branco).
5. "A opção de tirar a foto e não somente abrir a galeria do celular."
6. "Quando algum item seja não conforme o TST valide a liberação com justificativa, por exemplo: NC falta de manual (cobrado da empresa a entrega do documento com prazo xx)." Tratado junto com o item 1: é a mesma tratativa.

**Situação em 23/11/2026:** implementado, validado localmente e enviado ao `main`. **Não há migração:** nada mudou no banco. E-mail contando a mudança enviado à equipe de SST depois da publicação.

### Decisões tomadas na implementação (do Claude; o usuário pediu "termine" sem ver as regras antes)

- **A tratativa é por item não conforme** e é o que valida a não conformidade (itens 1 e 6 são um só). Com todos os itens tratados, o checklist sai do vermelho e fica azul, "tratada pelo TST". Não há um botão separado de "liberar": escrever a justificativa de cada item é a liberação. A inspeção e a descrição do operador não mudam.
- **Escreve a tratativa quem já registra inspeção pela tela** (TST e administrador). Os demais leem.
- **A tratativa não manda e-mail** e não aparece para o operador além da frase "não conformidade tratada pelo técnico de segurança" no cartão do QR.
- **"Não se aplica" é por período do checklist**, não só por dia: "hoje" no diário, "nesta semana" no semanal, "neste mês" no mensal. A liberação fica de fora (não tem dia). Só pela tela logada, por TST e administrador; o motivo é opcional e vem sugerido "Sem serviço no dia".
- **A marca não trava o equipamento:** se alguém preencher depois (QR ou tela), a inspeção vale mais que a marca. O checklist marcado sai dos devidos e dos pendentes nos cartões e nos dashboards.
- **Recolhidas ficam "Últimas inspeções" e "Modelos de checklist"**, as duas do print. O quadro dos equipamentos fica aberto: é o trabalho do dia. A escolha não é lembrada: toda vez que a tela abre, as duas vêm recolhidas ("manter recolhido"). O título do histórico avisa quando há não conformidade sem tratativa.
- **Sem migração:** a tratativa vai dentro da resposta do item, no JSON `answers` que já existe; a marca "não se aplica" é um registro em `checklist_runs` **sem respostas** (toda inspeção de verdade tem ao menos uma, porque o modelo exige ao menos um item), com o motivo em `note`.

### Como funciona

- **Tratativa** (`ChecklistRunAnswer.treatment = { text, by, byName, at }`, até 300 caracteres por item):
  - Comando `treat_run { id, treatments: [{ itemId, text }] }`, de TST e administrador (`checklistCommandNeedsAdmin` é falso). Só aceita item não conforme da inspeção; texto igual ao guardado mantém autor e hora; texto vazio tira a tratativa; nada mudou, nada grava.
  - `save_run` na edição mantém a tratativa do item que segue não conforme e a descarta do que deixou de ser.
  - `openNonConformities(run)` conta as não conformidades sem tratativa. Situação nova `treated` em `ChecklistStatus`; `nonconforming` passou a significar "há não conformidade sem tratativa". `ChecklistSummary` ganhou `treated`.
  - Tela: quadro **Tratativa do TST** em "Últimas inspeções → Ver respostas e tratar" e acima do formulário ao abrir uma inspeção com não conformidade. O cartão do topo virou **Não conformidade sem tratativa**, com "N tratadas pelo TST no período" embaixo.
- **Não se aplica** (`isSkippedRun(run)`: registro sem respostas):
  - Comando `skip_run { workId, equipmentId, modelId, note? }`: grava a marca de hoje. Recusa equipamento desativado, checklist fora do QR, liberação, período já preenchido e período já marcado. Desfaz-se com `delete_run` da marca.
  - `checklistBoard`: `periodRuns`, `run` e `lastDoneOn` só olham inspeções de verdade; `due.skip` traz a marca; situação `skipped` quando só há a marca. `checklistSummary` tira o marcado de `due.total` e de `pending` e conta em `skipped`. `awaitsRun(status)` diz se o checklist ainda espera inspeção (pendente ou marcado).
  - Tela: link **Não se aplica hoje / nesta semana / neste mês** embaixo do checklist pendente (pergunta o motivo) e **Desfazer** embaixo do marcado, que fica cinza. A marca aparece em "Últimas inspeções" como "Não se aplica: motivo", sem "Ver respostas" nem lápis, só a lixeira.
  - QR: o checklist marcado aparece cinza, "marcado como não se aplica hoje. Se for usar o equipamento, preencha.", com o botão Preencher.
  - Dashboards (`buildChecklistBlock`): a marca não conta como inspeção do período.
- **Página recolhida:** `showHistory` e `showModels` em `ChecklistOverview`, falsos ao abrir. "Novo checklist" abre a seção dos modelos.
- **Câmera** (`PhotoPicker`, dividido entre a tela logada e o QR): em tela de toque (`pointer-coarse`) são dois botões, **Câmera** (`capture="environment"`) e **Galeria**; no computador, um só, "Adicionar".
- **Tela em branco ao anexar foto (defeito):** o campo de arquivo é invisível (`sr-only`, posição absoluta). Sem ancestral posicionado, ele ficava preso ao documento e não à área que rola (`div` de `overflow-y-auto` do layout logado). Com a tela rolada, ele ficava abaixo da janela; ao receber o foco depois da escolha da foto, o navegador rolava o **documento** para mostrá-lo, e a casca de altura fixa saía da vista: tela toda em branco, sem erro. Correção em dois lugares: o rótulo do botão de foto ficou `relative`, e a área rolável de `src/app/(app)/layout.tsx` também, o que protege os outros campos invisíveis das telas logadas (terminalidade, medições, longo prazo).

### Validação de 23/11/2026

- `tests/checklist.test.ts`: 2 testes novos (tratativa: assinatura, texto igual não reassina, vazio remove, item errado e limite recusados, edição mantém; "não se aplica": marca, cartões, QR, recusas, inspeção vale mais, exclusão, marca de ontem não vale hoje).
- Sequência do `ci.yml` local: tipos, lint, Prettier, testes, validação das migrações, build e e2e.
- Navegador (`next dev` com as rotas do checklist respondidas pelas regras reais em memória), em 1.440 px e em celular de 390 px com toque. O defeito foi **reproduzido antes da correção** (no celular, depois de escolher a foto o documento rolou 773 px e a tela ficou em branco) e **não se repete depois**. Conferido também: as duas seções abrem recolhidas; "Não se aplica hoje" tira o checklist dos devidos e "Desfazer" devolve; a liberação não tem a opção; "Câmera" só aparece no toque; inspeção com não conformidade e foto gravada; tratativa salva muda o checklist para "tratada pelo TST" e o histórico para "1 não conforme, tratada"; sem rolagem horizontal.
- **Não validado:** uso em produção, a câmera num celular de verdade (o navegador de teste só simula o toque) e o nome de quem tratou vindo do perfil real (no teste de navegador o nome não é enviado).

## Empresa do operador e preenchimento repetido no dia (20/11/2026)

**Pedido:** mensagem da responsável de SST em 20/11/2026, "mais ajustes para aba checklist":

1. "Incluir no checklist além do nome do colaborador o nome da empresa que o mesmo trabalha."
2. "Permitir o preenchimento duplicado do mesmo equipamento, pois acontece do equipamento ser usado por mais de uma pessoa no dia."

**Situação em 20/11/2026:** com o "faça tudo" do usuário, a migração `0054_checklist_company_repeat.sql` foi **aplicada no `takt-hub` em 20/11/2026** (pelo pooler, numa transação, lendo o estado antes e depois: 22 inspeções, 18 modelos e 14 equipamentos intactos; coluna `operator_company` criada, vazia nas 22; índice único `checklist_runs_spot_day_idx` removido e `checklist_runs_spot_idx` criado; permissão do `service_role` mantida). O código foi **enviado ao `main`** logo depois, nessa ordem de propósito: sem a 0054 o envio pelo QR responderia "ainda não está disponível" (a empresa é obrigatória ali). O e-mail contando a mudança foi enviado à equipe de SST depois da publicação. Não houve modelo de UX prévio: são campos e botões dentro das telas que já existem.

### Decisões tomadas na implementação (do Claude; apresentadas ao usuário, que respondeu "faça tudo" sem mudar)

- **A empresa é um campo de texto livre**, ao lado do nome: obrigatória pelo QR, opcional na tela logada (como o nome e a assinatura). Não há lista de empresas: o operador escreve. O celular guarda o nome e a empresa para a próxima vez.
- **O repetido vale para todo checklist, menos a liberação.** O pedido fala do equipamento usado por mais de uma pessoa no dia; a regra ficou a mesma para diário, semanal e mensal, pelo QR e pela tela, e também para o mesmo local quando o modelo pede o nº do equipamento ou o pavimento. A liberação segue feita uma única vez (pedido de 17/11/2026).
- **O quadro continua contando um checklist por período.** A primeira inspeção do período deixa o checklist feito; as seguintes não mudam os totais de pendentes. Basta uma com não conformidade para ele ficar vermelho (já era assim com o local). O cartão passa a dizer quantas inspeções o período tem.
- **Freio contra envio dobrado:** pelo QR, o mesmo nome no mesmo checklist (e local) em menos de um minuto é recusado ("acabou de ser enviado por …"). Sem a unicidade no banco, o toque dobrado ou o reenvio depois de uma queda de sinal gravaria duas inspeções e mandaria dois avisos ao TST.
- **O aviso ao TST não mudou de modelo:** a empresa vai dentro do campo `operador` do payload, "Nome (Empresa)". Nada a publicar no Takt Hub.

### Como funciona

- **Empresa** (`ChecklistRun.operatorCompany`, coluna `checklist_runs.operator_company`, até 80 caracteres):
  - `save_run` aceita `operatorCompany` (ausente mantém a da inspeção). `parseOperatorRun` exige o campo, e `planChecklistCommand` recusa vazio pelo link ("Informe a empresa em que você trabalha.").
  - `operatorLabel(run)` monta "Nome (Empresa)" para o histórico e para o e-mail. `OperatorChecklistDue` ganhou `doneCompany`.
  - Tela do operador: campo **Empresa em que você trabalha** entre o nome e a assinatura; a confirmação e o cartão do checklist feito mostram a empresa.
  - Tela logada: campo **Empresa do operador (opcional)** no formulário; "Últimas inspeções" mostra "Nome (Empresa)" e "Ver respostas" mostra "Operador: … · Empresa: …".
- **Preenchimento repetido:**
  - Saíram de `planChecklistCommand` a recusa "já foi preenchido … neste dia" (tela e link) e a recusa do link para o que já estava feito no período. Ficou a da liberação (`once`), por local quando o modelo pede.
  - `OperatorChecklistDue` ganhou `doneCount` (inspeções do período) e `canRepeat` (falso só na liberação sem local). No QR, o checklist feito tem o botão **Preencher de novo** (antes só o checklist com local tinha "Preencher outro") e a linha "N inspeções hoje / nesta semana / neste mês". O bloqueio do local repetido antes do envio saiu.
  - Tela logada: clicar num checklist feito segue abrindo a inspeção mais recente; o formulário ganhou **Registrar outra inspeção**, que abre uma nova do mesmo checklist (não aparece na liberação, em equipamento desativado nem em checklist tirado do QR). O cartão mostra "· N inspeções".
  - `CHECKLIST_RESEND_MS` (60 s) é a janela do freio contra envio dobrado; só olha inspeções vindas do link.
- **Banco** (0054): `checklist_runs.operator_company text not null default ''`; o índice único `checklist_runs_spot_day_idx (equipment_id, model_id, done_on, location)` sai e entra o índice comum `checklist_runs_spot_idx (equipment_id, model_id, done_on)`; a unicidade original da 0047 também é removida, se ainda existir. Nenhuma linha existente muda.
- **Sem a 0054:** a coluna só vai no comando quando preenchida (na atualização, a gravação tenta com ela e repete sem ela se está vazia), então a tela logada sem empresa segue gravando; com empresa responde "Aplique a migração 0054"; o envio pelo QR responde 503; a segunda inspeção do dia bate na unicidade antiga e responde "Os dados mudaram". A 0054 entrou em `MIGRATION_CHECKS`.

### Validação de 20/11/2026

- `tests/checklist.test.ts`: 1 teste novo (empresa opcional na tela e mantida na edição; `operatorLabel`; segunda pessoa no mesmo dia pelo QR, com `doneCount`, `doneCompany` e `canRepeat`; reenvio em menos de um minuto recusado e aceito depois; liberação segue única) e ajustes nos testes que afirmavam a recusa do dia repetido, do período pelo link e do local repetido, que agora afirmam o aceite. O e-mail ao TST é conferido com "Nome (Empresa)".
- Sequência do `ci.yml` local: tipos, lint (sem erro), Prettier, 1.555 testes, validação das migrações (com a 0054 num PostgreSQL isolado), build e e2e.
- Navegador (`next dev` com as rotas do checklist respondidas pelas regras reais em memória; "Betoneira 01" com um diário e uma liberação). No celular (390 px, sem cookie): o envio ficou bloqueado sem a empresa; com ela, a confirmação e o cartão mostraram "José Almeida (Construtora Alfa)" e o botão **Preencher de novo**; a empresa voltou preenchida no formulário seguinte; o reenvio imediato do mesmo nome foi recusado; outra pessoa ("Maria Souza", "Empreiteira Beta") enviou e o cartão passou a "2 inspeções hoje"; a liberação feita ficou sem botão. Na tela logada (1.440 px): o cartão mostrou "feito em … · 2 inspeções", o histórico trouxe "Nome (Empresa)", a edição abriu com a empresa, **Registrar outra inspeção** gravou a terceira com operador e empresa, "Ver respostas" mostrou os dois, e a liberação não ofereceu o botão. Sem rolagem lateral nas duas larguras.
- **Não validado:** gravação de uma inspeção real em produção (a 0054 foi aplicada, mas nenhuma inspeção foi gravada por mim), o e-mail de não conformidade com a empresa e o uso em produção.

## Nº do equipamento ou pavimento, liberação e aviso ao TST (17/11/2026)

**Pedido:** três mensagens da responsável de SST em 17/11/2026, na conversa do Cloudflare Access, com prints da tela:

1. "Precisamos incluir opção de colocar o número do equipamento ou pavimento no checklist." (print do modelo "REDE U (PISO A PISO)", tipo SST, semanal).
2. "Consegue incluir opção de liberação de equipamento no campo de Periodicidade ou algum outro lugar que seja feito uma única vez?" (print da lista Diário / Semanal / Mensal).
3. "Quando algum item não conforme é possível ele comunicar o TST da obra?" (print de "Últimas inspeções" com duas inspeções pelo QR com não conformes).

**Situação:** código, testes e a migração `0053_checklist_location_release.sql` prontos e validados localmente. Com o "faça tudo" do usuário em 17/11/2026: **a 0053 foi aplicada no `takt-hub`** (transação pelo pooler, estado lido antes e depois: as duas colunas novas, `once` nos dois CHECKs de periodicidade, o índice único `checklist_runs_spot_day_idx` no lugar da unicidade antiga; 11 modelos, 7 equipamentos e 2 inspeções intactos, sem dia repetido); no Takt Hub (`App-Takt`), **a migração `20261117100000_obra360_checklist_nc_email.sql` foi aplicada** (o tipo `obra360.checklist_nc` entrou nos dois CHECKs da fila) e **a Edge Function `email-dispatch` foi republicada** com o modelo novo; o código dos dois repositórios foi **enviado ao `main`**, depois das migrações. Não houve modelo de UX prévio: são campos dentro das telas que já existem.

### Decisões tomadas na implementação (apresentadas ao usuário, que mandou publicar sem mudar)

- **O local é uma opção do modelo**, e não um campo solto em toda inspeção: "Pedir o nº do equipamento ou o pavimento a quem preenche". Com ela ligada, o campo é obrigatório. Motivo: só assim o sistema sabe que aquele checklist se repete por local.
- **Com local, o checklist se repete no período, uma vez por local.** Sem isso, o "Rede U (piso a piso)" semanal aceitaria um pavimento só por semana pelo QR. Os demais modelos seguem como antes.
- **A liberação vale para sempre**, por equipamento (e por local, se o modelo pede): não há "liberar de novo" a não ser excluindo a inspeção.
- **Quem recebe o aviso são os TSTs com a obra** (`profiles.tst` e a obra em `work_ids`, a mesma lista da aba 4.1), menos quem registrou. Admin que não é TST não recebe. Obra sem TST marcado não avisa ninguém.
- **Só a inspeção nova avisa.** Editar uma inspeção e acrescentar uma não conformidade não envia e-mail.

### Como funciona

- **Local** (`ChecklistModel.asksLocation`, `ChecklistRun.location`, até 60 caracteres):
  - `save_model` aceita `asksLocation` (ausente mantém o que o modelo tem). `save_run` aceita `location` (ausente mantém o da inspeção). O local só é guardado quando o modelo pede ou a inspeção já tem um.
  - Unicidade: mesmo equipamento, modelo, dia **e local** (`checklistKey`, sem acento nem maiúsculas). Pelo link, mesmo local no período.
  - `checklistBoard` passou a devolver `periodRuns` (todas as inspeções do período); a situação fica vermelha se qualquer uma tem não conformidade. `operatorDues` devolve `asksLocation` e `doneLocations`.
  - Tela logada: caixa de marcar no editor do modelo; campo no formulário da inspeção; o cartão do quadro lista os locais feitos e, para quem registra, abre uma inspeção nova (as feitas ficam em "Últimas inspeções", que mostra o local).
  - Tela do operador: campo obrigatório no topo do formulário, lista "Já feito …", botão **Preencher outro** no checklist já feito e bloqueio do local repetido antes do envio.
- **Liberação** (`ChecklistFrequency` ganhou `'once'`, rótulo "Liberação"; na lista do modelo, "Liberação (uma única vez)"):
  - `periodKey('once', dia)` é sempre `'once'`: qualquer inspeção deixa o checklist feito. Texto do pendente: "pendente de liberação".
  - Segunda inspeção recusada na tela e no link, com o dia da primeira. A própria inspeção segue editável.
  - `loadChecklist` lê também as inspeções `once` anteriores à janela de 120 dias (até 1.000), para o equipamento liberado há mais tempo não voltar a pendente. Vale para a aba, o QR e o dashboard.
  - `ChecklistSummary.due` ganhou `once`; a tela mostra o cartão "Liberações pendentes" quando há liberação devida. Os quadros do dashboard somam a liberação nos pendentes.
- **Aviso ao TST** (`src/infrastructure/email/checklist-nc.ts`):
  - As duas rotas de gravação (`/api/checklist/commands` e `/api/publico/checklist/[token]`) chamam `notifyChecklistNc` depois de gravar uma inspeção nova com não conformidade. Nunca derruba a gravação: cada falha vira log, sem endereço nem texto.
  - Enfileira em `takt.email_enqueue` com o tipo e o modelo `obra360.checklist_nc`, um e-mail por TST, chave `obra360.checklist_nc:<inspeção>:<pessoa>` (repetir não duplica).
  - **Desde a V1.37.2 (16/12/2026)** este e-mail sai pela caixa aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), pela fila própria do Obra 360 (`outbound_emails`, migração 0076) e o n8n da ATR, e não mais pela fila do Takt Hub. O aviso de não conformidade passou a ser montado no Obra 360 (`src/infrastructure/email/checklist-nc.ts`), com a mesma moldura e os mesmos textos do modelo do Takt; o embargo já era montado aqui. Ver [E-mail pela caixa aplicativo@](email.md).
  - Payload: obra, equipamento, checklist, periodicidade, local, operador, origem (`qr` ou `tela`), data, total e até 10 itens não conformes (texto até 140 e descrição até 200 caracteres, cortando para o payload ficar abaixo de 3.400 bytes; o teto da fila é 4.096) e o link `/obras/<obra>/checklist`.
  - Desde a V1.37.2 (16/12/2026) o corte por bytes saiu (era só pelo teto de 4.096 bytes do payload na fila do Takt): entram sempre até 10 itens, texto até 140 e descrição até 200 caracteres, e o resto vira "e mais X". O e-mail é montado por `renderChecklistNcEmail` (porte fiel de `renderObraChecklistNc` do Takt Hub, conferido byte a byte em 10 casos).
  - A rota pública devolve `saved.notified`; a confirmação do operador só diz que o técnico foi avisado quando pelo menos um e-mail entrou na fila.
  - A rota pública não ganhou caminho novo em `/api/publico/` (ponto levantado pela AIRON Labs em 17/11/2026): só passou a enfileirar e-mail dentro do `POST` que já existia, com o mesmo freio de 20 envios por link a cada 10 minutos.
- **Banco** (0053): `checklist_models.asks_location boolean default false`; `checklist_runs.location text default ''`; os dois CHECKs de `frequency` passam a aceitar `once`; a unicidade `(equipment_id, model_id, done_on)` dá lugar ao índice único `checklist_runs_spot_day_idx (equipment_id, model_id, done_on, location)`. Nenhuma linha existente muda.
- **Sem a 0053** o que já funcionava segue gravando: as colunas novas só vão no comando quando usadas (na atualização, a gravação tenta com a coluna e repete sem ela se o valor é o padrão). Usar o local ou a liberação responde "Aplique a migração 0053". A 0053 entrou em `MIGRATION_CHECKS`.

### Validação de 17/11/2026

- `tests/checklist.test.ts`: 4 testes novos (local pedido pelo modelo e guardado; repetição por local na tela e pelo QR, quadro e visão do operador; liberação pendente, feita para sempre, recusada na segunda vez e por local; assunto, payload e tamanho do e-mail) e um ajuste de texto num teste antigo ("neste período" virou "nesta semana").
- Sequência do `ci.yml` local: tipos, lint (sem erro), Prettier, 1.554 testes, validação das migrações (com a 0053 num PostgreSQL isolado), build e e2e. O teto do índice do manual da assistente subiu de 15.500 para 16.000 caracteres (seção nova `checklist-local-liberacao-aviso`).
- Navegador (`next dev` com as rotas do checklist respondidas pelas regras reais em memória; equipamento "GERAL", tipo GLOBAL): a lista de periodicidade mostrou "Liberação (uma única vez)"; o admin criou "REDE U (PISO A PISO)" semanal com a opção de local e "LIBERAÇÃO DA GRUA"; apareceu o cartão "Liberações pendentes"; a inspeção exigiu o local, gravou "3º pavimento", reabriu como inspeção nova, recusou "3º PAVIMENTO" no mesmo dia e aceitou "4º pavimento" (o quadro passou a listar os dois); a liberação saiu de "pendente de liberação" para feita. No celular (390 px, sem cookie) o QR mostrou "Já feito nesta semana: 3º pavimento, 4º pavimento" e **Preencher outro**, bloqueou o envio sem local e com local repetido, gravou "5º pavimento" com um item não conforme e a confirmação informou o aviso ao técnico; a liberação feita ficou sem botão. Sem rolagem lateral em 1.440 e 390 px. O envio do e-mail em si não passa por esse teste (a resposta da rota foi simulada).
- **Não validado:** gravação num banco real pelo sistema, o e-mail de ponta a ponta (nenhum aviso real foi enfileirado ainda) e o uso logado em produção.

## QR barrado pelo Cloudflare Access no servidor da ATR (17/11/2026)

A equipe da obra relatou: "quando pessoal que não tem login acessa com QR code, pede login". O print mostrava a tela do **Cloudflare Access** ("Log in to planejamento - teste (homologação ATR)", em `aironlab.cloudflareaccess.com`), e não a do sistema.

- **Não é o sistema.** O `matcher` de `src/proxy.ts` já deixa `/checklist/` e `/api/publico/` fora do login desde 12/11/2026. Quem autoriza é o código secreto do equipamento, conferido pela rota.
- **É o Cloudflare Access** que fica na frente de `planejamento-teste.aironlab.com.br` inteiro, antes do container. Ele é administrado pela AIRON Labs (Thiago), e o painel não está ao alcance deste repositório.
- **O que precisa ficar liberado** (aplicação self-hosted com política Bypass, Include: Everyone), que é tudo o que a tela do operador carrega:
  - `/checklist/*`: a página que o QR abre;
  - `/api/publico/*`: a API que carrega e envia o checklist com as fotos (as fotos vão no próprio envio);
  - `/_next/static/*`: o JavaScript e o CSS compilados. A chave do Supabase só é lida no servidor (`proxy.ts`, `supabase-server.ts`) e não vai para esses arquivos;
  - opcional, só ícones: `/icon.svg`, `/apple-icon`, `/manifest.webmanifest`, `/favicon.ico`.
- **Situação em 17/11/2026:** rascunho de e-mail ao Thiago com esses caminhos criado no Gmail do usuário, ainda não enviado. **Nada mudou no código.** Depois da liberação, conferir abrindo o link de um QR numa janela anônima ou num celular sem login.
- Se o endereço do sistema mudar, o QR impresso aponta para o endereço de onde a etiqueta foi impressa (`window.location.origin`). Etiquetas impressas no endereço antigo precisam ser reimpressas.

## Checklists de cada QR: incluir e tirar (16/11/2026)

**Pedido:** a equipe de SST mandou um print do quadro (equipamento "GERAL", tipo "GLOBAL", com nove checklists diários) com a pergunta "neste campo consigo incluir opção de incluir e desativar os checklists que estão vinculados no QR code?". Até aqui o equipamento recebia todos os modelos ativos do tipo dele, sem escolha.

**Situação:** código, testes e a migração `0052_checklist_equipment_models.sql` prontos e validados localmente. **A 0052 foi aplicada no `takt-hub` em 16/11/2026**, a pedido do usuário, numa transação pelo pooler, com o estado lido antes e depois (as duas colunas `text[]` com default vazio; os 5 equipamentos e os 9 modelos intactos, todos com as listas vazias; a API REST lê as colunas com a chave de serviço e recusa sem chave, 401). **Código enviado ao `main` em 16/11/2026**, depois da migração. Sem a 0052 o resto da aba seguiria normal, e só "Salvar" em Checklists do QR responderia "aplique a migração 0052".

### Como funciona

- Na linha do equipamento, o admin (`canManageChecklist`) tem o botão **Checklists do QR** (`EquipmentModels` em `checklist-overview.tsx`). Abre a lista dos modelos ativos em dois grupos: **do tipo do equipamento** (marcados por padrão; "um modelo novo deste tipo entra sozinho") e **de outros tipos** ("entram só se marcados"). Há "Marcar todos" e "Desmarcar todos" por grupo e, com mais de nove modelos, o campo **Procurar** (nome ou tipo). **Salvar** manda a lista final.
- Comando `set_equipment_models { id, modelIds }` (cadastro: só admin, como os demais fora de `save_run` e `delete_run`).
- Gravado como **exceção ao tipo**, em duas colunas de `checklist_equipment`: `hidden_model_ids` (modelos do tipo que o admin tirou) e `extra_model_ids` (modelos de outro tipo que ele incluiu). Vazias = o comportamento anterior. Por isso um modelo novo do tipo continua entrando sozinho. `equipmentModelLinks` converte a lista escolhida nessas duas listas; `modelsFor` passou a ler as duas, e com ele o quadro, os cartões, o operador pelo QR e o quadro do dashboard.
- Modelo desativado não aparece na escolha e **guarda a marcação** que tinha (volta igual se reativado).
- Inspeção **nova** só de um checklist ligado ao QR, pela tela ou pelo link ("foi tirado do QR de …" ou "é de …, e o equipamento é …", com a indicação de Checklists do QR). Editar ou excluir uma inspeção já feita segue valendo.
- O **link e a etiqueta não mudam**. Desmarcar tudo é permitido (o QR abre sem checklists, e a linha avisa "Nenhum checklist ligado a este QR").
- A gravação das duas colunas vai à parte (`mutation.equipmentModels`), e `equipmentToRow` não as inclui: cadastrar, renomear e desativar não dependem da 0052. Coluna ausente com `model_ids` no erro vira a mensagem da 0052. A 0052 entrou na lista de migrações sondadas (`MIGRATION_CHECKS`).

### Validação de 16/11/2026

- `tests/checklist.test.ts`: 3 testes novos (tirar um do tipo e incluir de outro, com o quadro e o operador seguindo a escolha; modelo novo do tipo entra sozinho; pedido repetido não grava; desmarcar tudo; marcação guardada de modelo desativado; recusas de modelo inexistente, desativado e repetido; inspeção nova recusada pela tela e pelo link para checklist tirado, a antiga segue editável) e o comando novo na lista dos que exigem admin.
- Sequência do `ci.yml` local: tipos, lint (sem erro), Prettier, 1.512 testes, validação das migrações (com a 0052) e build.
- Navegador (`next dev` com as rotas do checklist respondidas pelas regras reais em memória, dados como os do print: "GERAL", tipo GLOBAL, nove diários, mais dois modelos de outros tipos): o admin abriu "Checklists do QR", desmarcou dois GLOBAL e marcou "SERRA CIRCULAR" (Serra circular); a gravação saiu com `hidden_model_ids` = os dois e `extra_model_ids` = a serra, o quadro e a visão do operador passaram a mostrar os oito; reaberto, desmarcar tudo salvou e a linha avisou "Nenhum checklist ligado a este QR". Em 390 px, sem rolagem lateral.
- **Não validado:** o uso logado em produção (a 0052 está aplicada, mas nenhuma escolha foi gravada ainda).

## Operador pelo QR, assinatura, fotos e cadastro só com admin (12/11/2026)

**Pedido:** a equipe de SST levantou quatro pontos e o usuário respondeu a cada um: (1) o preenchimento é do funcionário que opera o equipamento — decidido: **tela sem login**, aberta por QR; (2) assinatura — **sim**, desenhada na tela; (3) cadastro só com a responsável de SST — **só administradores** (ela passa a admin); (4) foto — o campo **já entra**, opcional. O modelo das telas e as sete regras abaixo foram publicados antes do código e aprovados sem mudança.

**Situação:** código, testes e migração `0048_checklist_operator.sql` prontos e validados localmente. **A 0048 foi aplicada no `takt-hub` em 12/11/2026**, a pedido do usuário, numa transação (pelo pooler), com o estado lido antes e depois: colunas novas em `checklist_equipment` e `checklist_runs`, as duas restrições, o índice único do link, o bucket privado `checklist` (2 MB, JPEG e PNG), `service_role` gravando, `anon` sem acesso (401) e a API REST lendo as colunas novas. As três tabelas estavam vazias. **Código publicado em 12/11/2026** (`df1e428`, CI e Imagem verdes). A pessoa de SST ainda precisa ser marcada como admin em Configurações → Usuários.

### Regras aprovadas

1. **Um link secreto por equipamento, sem login.** `checklist_equipment.public_token`; o endereço é `/checklist/<token>`. Quem abre vê só aquele equipamento (obra, nome, tipo e os checklists dele). Nada mais do sistema sai por esse caminho.
2. **Pelo link só se registra o dia de hoje, e só o que está pendente no período** (diário uma vez por dia, semanal uma por semana, mensal uma por mês). O operador não edita nem apaga; corrigir é com TST e admin, logados. A tela logada segue podendo repetir um semanal ou mensal em outro dia.
3. **Nome completo (nome e sobrenome) e assinatura são obrigatórios pelo link.** Na tela logada os dois campos existem e são opcionais; quem assina precisa ter o nome escrito.
4. **Fotos opcionais, até 4 por inspeção**, da inspeção como um todo, comprimidas no celular (JPEG de até 1280 px e ~600 KB). *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* pelo QR a foto passa a ser mais leve (1024 px, teto de 300 KB); a tela logada continua com 1280 px (["Rascunho no aparelho, reenvio sem duplicar e foto mais leve no QR"](#rascunho-no-aparelho-reenvio-sem-duplicar-e-foto-mais-leve-no-qr-2223122026)).
5. **Cadastro só com admin** (`canManageChecklist`): modelos, equipamentos e a troca do link. O TST (`canWriteChecklist`) registra, corrige e exclui inspeções e vê o QR.
6. **"Gerar novo link" invalida a etiqueta antiga** (`rotate_equipment_token`). Desativar o equipamento também fecha o link. Renomear não troca o link.
7. **No histórico aparecem o nome do operador, a assinatura (com data e hora) e as fotos**; a inspeção vinda do link leva a marca "pelo QR" (`source = 'link'`, `created_by = 'qr'`).

### Como funciona

- **Tela do operador** (`src/app/checklist/[token]/page.tsx`, `src/modules/checklist/operator-app.tsx`): lista dos checklists do equipamento com a situação, formulário (itens, fotos, observação, nome, assinatura) e confirmação; com item não conforme, a confirmação manda avisar o técnico de segurança. O nome fica guardado no aparelho (`localStorage`) para o dia seguinte. Precisa de internet. *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* as respostas também passam a ficar guardadas no aparelho até o envio (rascunho por equipamento, checklist e dia). O envio continua precisando de internet (["Rascunho no aparelho, reenvio sem duplicar e foto mais leve no QR"](#rascunho-no-aparelho-reenvio-sem-duplicar-e-foto-mais-leve-no-qr-2223122026)).
- **API pública** (`src/app/api/publico/checklist/[token]/route.ts`): `GET` devolve a visão do operador; `POST` registra uma inspeção. Obra, equipamento, data e autoria são do servidor; o corpo só traz modelo, respostas, nome, assinatura e fotos. Freio de 20 envios por link a cada 10 minutos (em memória, por processo) e corpo de até 6 MB. Respostas com `X-Robots-Tag: noindex`. *Leva de 22–23/12/2026 (no ar desde 23/12/2026 como `V2.4.1`):* o `GET` lê só o equipamento do QR (`loadEquipmentChecklist`), e o `POST` aceita o id do preenchimento (`submissionId`) e reconhece o reenvio sem gravar de novo (["Rascunho no aparelho, reenvio sem duplicar e foto mais leve no QR"](#rascunho-no-aparelho-reenvio-sem-duplicar-e-foto-mais-leve-no-qr-2223122026)).
- **Proxy** (`src/proxy.ts`): `checklist/` e `api/publico/` saíram do `matcher`, porque o operador não tem sessão. Nada mais mora em `api/publico/`.
- **Arquivos:** bucket privado `checklist` (`<obra>/<inspeção>/<foto>.jpg` e `<obra>/<inspeção>/assinatura-<id>.png`). Assinatura e fotos viajam em base64 dentro do comando e sobem pelo servidor, antes das linhas; se a gravação falha, os arquivos enviados saem. O planejador confere tamanho e a assinatura do formato (JPEG/PNG). A tela pede as URLs assinadas de uma inspeção só quando ela é aberta (`GET /api/checklist/arquivos`). Excluir a inspeção e excluir a obra levam os arquivos.
- **QR e etiquetas:** `qrcode-generator` (dependência nova, sem serviço externo) desenha o QR em SVG no navegador (`src/modules/checklist/qr.tsx`). "QR do operador" na linha do equipamento mostra QR, endereço, copiar, imprimir e, para o admin, "Gerar novo link". `/imprimir/checklist/{obraId}` é a folha de etiquetas (todas as ativas, ou uma com `?equipamento=`). O segredo só chega a TST e admin: `GET /api/checklist` zera `publicToken` para os demais.
- **Componentes divididos** entre a tela logada e a do operador: `answer-list.tsx` (C / NC / N/A) e `run-fields.tsx` (quadro de assinatura e fotos).

### Validação de 12/11/2026

- `tests/checklist.test.ts`: 16 testes (6 novos: cadastro só admin; link novo e troca; registro pelo QR com arquivos na pasta da inspeção; recusas do link; edição mantendo e trocando assinatura e fotos; visão do operador).
- Sequência do `ci.yml` local: tipos, lint (sem erro), Prettier, 1.361 testes, validação das migrações (com a 0048) e build.
- Navegador (`next dev` com um Supabase falso em memória — tabelas do checklist e bucket — exercitando as rotas reais): o admin criou modelo e equipamento e abriu o QR; num contexto de celular (390 px, sem cookie) o link abriu, o formulário bloqueou o envio sem respostas, com um nome só e sem assinatura, aceitou foto e assinatura desenhada, e o envio gravou a inspeção (`source = 'link'`, `created_by = 'qr'`) com o PNG e o JPEG na pasta da inspeção; o histórico mostrou "pelo QR", a assinatura e a foto; a edição logada manteve os dois; "Gerar novo link" fez o endereço antigo responder "link inválido"; a folha de etiquetas renderizou. Pela API: TST recebe 403 em `save_equipment` e `save_model` e continua vendo o link; perfil de consulta recebe o equipamento sem o segredo. O `matcher` do proxy foi conferido caminho a caminho (só `/checklist/<token>` e `/api/publico/` ficam sem sessão).
- **Não validado:** gravação num banco real pelo sistema, envio real de arquivo ao Storage, leitura do QR impresso por um celular e a tela logada em produção.

## As três peças

- **Modelo** (`checklist_models`): a ficha. Nome, tipo de equipamento, periodicidade (`daily`, `weekly`,
  `monthly`) e a lista ordenada de itens (`items`, JSON `[{ id, text }]`, até 60). Lista única para todas
  as obras, como os tipos de apontamento da aba 6.
- **Equipamento** (`checklist_equipment`): o que existe na obra ("Betoneira 01"), de um tipo. Recebe os
  modelos ativos do mesmo tipo; a comparação ignora acento e maiúsculas (`checklistKey`). Desde 16/11/2026 o
  admin tira modelos do tipo e inclui modelos de outro tipo em cada equipamento ("Checklists do QR", 0052).
- **Inspeção** (`checklist_runs`): um modelo preenchido num equipamento num dia. `answers` guarda, por
  item, o texto como estava no dia, a resposta (`c`, `nc`, `na`) e a observação.

## O que a tela faz

`/obras/{obraId}/checklist`.

- **Cartões:** pendentes hoje, na semana e no mês, e checklists do período corrente com não conformidade.
- **Equipamentos da obra:** cada equipamento com os checklists do tipo dele — âmbar pendente no período,
  verde feito, vermelho feito com não conformidade. Clicar abre o formulário de inspeção. Abaixo, o
  cadastro de equipamentos; renomear, desativar e reativar.
- **Inspeção:** C / NC / N/A por item, descrição obrigatória no NC, "Marcar os demais como conforme",
  data (hoje por padrão) e observação geral.
- **Últimas inspeções:** as 30 mais recentes dos últimos 120 dias, com quem registrou, as respostas,
  edição e exclusão.
- **Modelos de checklist:** criar, editar (itens com ordem, colar vários de uma vez), desativar e reativar.

## Regras (`checklist-commands.ts`)

- Inspeções: o tipo TST (`profiles.tst`, migração 0040) e os admins (`canWriteChecklist`). Cadastro de
  modelos e equipamentos: só admins desde 12/11/2026 (`canManageChecklist`). Todos que têm a obra
  consultam: a seção `checklist` é aberta, como `seguranca`.
- Período: o dia; a semana de segunda a domingo; o mês (`periodKey`).
- Até 20/11/2026 um modelo só era preenchido uma vez por equipamento por dia; desde então aceita mais de uma inspeção no dia (só a liberação é única).
- Sem data futura. Todos os itens respondidos. NC exige descrição.
- A edição da inspeção usa os itens que ela guardou; editar o modelo não reescreve o histórico. Na edição
  do modelo, o item que permanece mantém o id.
- Nome de modelo único (lista toda) e nome de equipamento único na obra, sem acento nem maiúsculas.
- Modelo e equipamento não são excluídos, são desativados. Só a inspeção é excluída.
- A API carrega as inspeções dos últimos 120 dias (`CHECKLIST_WINDOW_DAYS`); edição ou exclusão de uma
  mais antiga busca a linha à parte.
  *Leva de 22–23/12/2026:* a rota pública do QR lê só as inspeções do equipamento do link, na mesma
  janela; a tela logada, os comandos e o dashboard seguem com `loadChecklist`, agora com as leituras em paralelo.

## Arquivos

- Domínio: `src/domain/equipment-checklist.ts`
- Regras: `src/application/use-cases/checklist-commands.ts`
- Banco: `supabase/migrations/0047_equipment_checklist.sql`, `0048_checklist_operator.sql`, `0052_checklist_equipment_models.sql`,
  `0053_checklist_location_release.sql`, `0054_checklist_company_repeat.sql`,
  `src/infrastructure/repositories/supabase/checklist-repository.ts`
- API: `src/app/api/checklist/route.ts`, `commands/route.ts`, `arquivos/route.ts` e a pública
  `src/app/api/publico/checklist/[token]/route.ts`
- Tela: `src/modules/checklist/`
- Manual e tour: `src/modules/agente/manual/checklist.ts`, `src/modules/tour/pages/checklist.ts`
- Testes: `tests/checklist.test.ts` (16) e a semente em `tests/delete-work.test.ts`

## Pendente

- **Tratativa, "não se aplica", câmera e tela em branco (23/11/2026):** conferir em produção com a equipe de SST: anexar foto pelo computador e pelo celular (a tela não pode mais ficar em branco), "Câmera" num celular de verdade, uma tratativa real e um "não se aplica" no balancim; ouvir a equipe sobre as regras decididas na implementação.
- **Empresa do operador e preenchimento repetido (20/11/2026):** conferir em produção com um QR real (duas pessoas no mesmo dia, cada uma com a sua empresa) e ouvir a equipe de SST sobre as regras decididas na implementação (empresa em texto livre, repetição em todas as periodicidades, trava de 1 minuto).
- **Local, liberação e aviso ao TST (17/11/2026):** conferir logado em produção, conferir um e-mail real de não conformidade e marcar os TSTs de cada obra (sem TST marcado, ninguém é avisado).
- **Cloudflare Access (17/11/2026):** a AIRON Labs respondeu no mesmo dia que liberou `/checklist/*`, `/api/publico/*`, `/_next/static/*` e os ícones, e que testou de fora sem login. Falta o teste da obra: ler um QR num celular sem login e enviar um checklist com foto. Avisar a AIRON Labs antes de criar outra rota em `/api/publico/` (tudo ali fica aberto à internet).
- **Checklists do QR (16/11/2026):** conferir logado em produção (marcar e desmarcar, ler o QR depois de salvar). A 0052 já está aplicada e o código foi enviado.

- **Publicar o código** (a 0048 já está aplicada). Marcar a responsável de SST como admin.
- Marcar os TSTs (mesma marcação da aba 6). A 0047 já está aplicada.
- Cadastrar os modelos com as fichas que a equipe de SST usa hoje, os equipamentos, e imprimir as etiquetas.
- Testar com um celular real: ler o QR impresso, fotografar, assinar e enviar.
- Não construído: foto presa a um item, modo sem internet, PDF da inspeção, abrir apontamento na aba 6 a partir
  de uma não conformidade, checklist no dashboard e na assistente (relatórios), histórico além de 120 dias
  na tela.
