import type { ManualSection } from './types';
import { AGENT } from '../agent-identity';

/** O manual da própria assistente (29/10/2026): o que ela faz, o que não faz, como aplicar uma proposta,
 * os avisos do painel e a tela do admin. Escrito a partir de `agent-panel.tsx`, `agent-tools.ts`,
 * `agent-cost.ts`, da rota `/api/agente` e de `agent-admin.tsx`.
 * Em 08/11/2026 entrou a seção da Claudia geral dos administradores (`agente-claudia-geral`), escrita a
 * partir do modelo de UX aprovado e de `globalSystemText` em `chat.ts`; as outras seções passaram a dizer
 * que o painel lateral, de uma obra só, é o de quem não é administrador. O índice do manual vai no prompt
 * e está perto do limite do teste (14.000 caracteres): por isso uma seção nova só, e resumos curtos. */
const N = AGENT.name;

export const sections: ManualSection[] = [
  {
    id: 'agente-o-que-faz',
    title: `Quem é ${N} e o que ela faz`,
    summary: 'A assistente de IA: onde fica o botão, as partes do painel da obra (Leitura, Radar, Conversa) e o que ela lê.',
    keywords: [
      'claudia',
      'assistente',
      'agente de ia',
      'inteligência artificial',
      'o que você faz',
      'o que você sabe fazer',
      'quem é você',
      'painel',
      'botão da assistente',
      'leitura da obra',
      'radar',
      'para que serve a ia',
    ],
    screen: 'agente',
    body: `## Quem é ${N}

${N} é a assistente de planejamento do Obra 360. Ela fica no botão com o nome dela, no cabeçalho de **toda tela da obra** (no celular aparece só o ícone de brilho). O botão abre um painel lateral com quatro partes, de cima para baixo:

1. **Leitura de ${N}** — um texto curto, escrito pela inteligência artificial, sobre a situação da obra: os pontos mais importantes com nomes e números, as correlações entre os níveis, o que fazer esta semana e os dados que faltam.
2. **Radar** — os achados automáticos do sistema sobre os dados da obra, com um chip de gravidade ("Alerta", "Atenção", "Positivo", "Info") e o nível de origem ("Longo", "Médio", "Curto" ou "Cruzado", quando o achado compara dois níveis). Cada achado tem um título, uma explicação e, em "Ver itens", a lista do que foi encontrado. O Radar é feito por regras fixas e **funciona mesmo sem a inteligência artificial configurada**.
3. **Conversa** — onde você pergunta sobre a obra, pede edições na planilha da semana, pede para cadastrar restrições no Quadro de Restrições e tira dúvidas sobre o sistema.
4. **O que o agente leu** — o dossiê em texto que ela recebeu: tudo o que ela sabe da obra vem dali. Abra para conferir de onde saiu um número.

No rodapé fica o uso de IA do mês ("Uso de IA no mês: X de Y · esta obra: … · modelo").

Para **administradores**, desde 08/11/2026, o botão está em **toda tela do sistema** (também na lista de obras, no Dashboard geral e em Configurações, e com o atalho Ctrl+J ou ⌘J) e abre a **${N} geral**: uma janela que não bloqueia a página, guarda as conversas em assuntos e fala de qualquer obra (seção "${N} geral (administradores): em toda tela, sobre todas as obras"). O painel lateral descrito aqui é o de quem não é administrador; na janela geral, a aba "Obra" mostra a mesma Leitura e o mesmo Radar da obra em que você está.

## O que ela lê

${N} recebe um **dossiê** montado pelo sistema a partir dos três níveis do planejamento da obra aberta: o longo prazo (a Linha de Balanço da aba 1.1 com o avanço medido × previsto e a última medição, o plano do Planejador, os vagões e as restrições vencidas), o médio prazo (plano do mês vivo, linha de base, tarefas vencidas e abaixo do alvo, vínculos, equipes sobrecarregadas) e o curto prazo (planilha semanal: PPC da semana e das últimas oito, tendência, Pareto de causas, linhas que repetem falha, empreiteiros com PPC baixo, linhas sem apontamento e os "Não" da semana anterior que não foram levados adiante). Ela só lê os níveis que **você** pode abrir: se o médio prazo (ou, desde 08/11/2026, o curto prazo) não está liberado para você, ele não entra no dossiê nem nas respostas, e o painel diz "Níveis lidos: curto", por exemplo.

No painel da obra ela **não lê** a lista de pendências da Terminalidade, os apontamentos da Segurança do trabalho, o histograma de mão de obra (3.2), o controle de produtividade (3.3), o checklist de equipamentos (4.2), o Gantt de legalização, os modelos IFC, as dívidas nem as fotos: sobre essas telas ela só explica como usar. O **Quadro de Restrições (aba 1.4)** ela lê card a card e nele propõe restrições novas, desde 24/11/2026, para quem tem o quadro liberado. Do longo prazo ela lê, desde 01/12/2026, a **Linha de Balanço** (cada serviço com bloco lançado: início, fim, locais, local do primeiro bloco, medido e previsto para hoje) e o plano do Planejador (serviço por pavimentos), se a obra tiver. Obra que tem só a Linha de Balanço (como as importadas do Prevision) não aparece mais como "sem plano de longo prazo". O IDP, os blocos atrasados com o motivo e o histórico de alterações da Linha de Balanço só a geral lê. E ela vê apenas a obra que está aberta; para falar de outra obra, abra a outra obra e abra o painel de novo. A ${N} geral dos administradores lê também a terminalidade, a segurança do trabalho, os vagões, as configurações e os números dos controles (Quadro de Restrições, histograma, produtividade, checklist e legalização) de qualquer obra, e compara as obras.

## O que ela não faz

- **Nunca grava nada sozinha.** Toda edição que ela sugere vira uma proposta com o botão "Aplicar"; só o seu clique grava, pelo mesmo caminho da planilha.
- Não edita o plano do mês nem o plano de longo prazo: só a planilha da semana e, no Quadro de Restrições, só cria cards (não move, não edita, não conclui).
- Não cadastra obra, usuário, equipe, não muda permissão nem libera módulo.
- Não clica por você: quando a dúvida é de uso, ela explica o passo a passo e você faz na tela.
- Não inventa número: se o dado não está no dossiê ou nas listas que ela consulta, ela diz que não tem.`,
  },
  {
    id: 'agente-leitura-e-radar',
    title: 'Leitura da obra e Radar: como pedir, quando é refeita, o que significam os achados',
    summary: 'Botão "Nova leitura", aviso "Os dados mudaram desde esta leitura", leitura guardada por obra e chips do Radar.',
    keywords: [
      'nova leitura',
      'leitura',
      'os dados mudaram',
      'radar',
      'achados',
      'alerta',
      'atenção',
      'positivo',
      'cruzado',
      'níveis lidos',
      'leitura antiga',
      'quem fez a leitura',
      'demora',
    ],
    screen: 'agente',
    body: `## A Leitura

A leitura é guardada **por obra**, uma só, para todas as pessoas: quem abre o painel vê a última leitura feita, com a linha "Leitura de {data} por {pessoa} · {modelo} · {custo}". Se ainda ninguém pediu, aparece "Ainda não há leitura desta obra."

Para pedir uma nova, clique em **"Nova leitura"** (leva de 10 a 30 segundos; aparece "Lendo a obra…"). O botão fica desabilitado em três casos, e o motivo aparece ao passar o mouse:

- **Os dados não mudaram desde a última leitura.** O sistema compara os dados de agora com os da leitura guardada; se são os mesmos, não há o que reler e nada é cobrado. Quando os dados mudaram (alguém apontou a semana, lançou medição, editou o plano), aparece o chip âmbar **"Os dados mudaram desde esta leitura"** e o botão volta a funcionar.
- **A IA não está configurada no servidor.** Falta a chave da inteligência artificial; o Radar continua funcionando. É assunto do administrador.
- **Seu acesso ao agente foi cortado.** O administrador cortou o seu uso da IA em Configurações → Agente de IA. O Radar continua disponível.

A leitura segue sempre a mesma estrutura: "Leitura da obra" (3 a 5 pontos), "Correlações entre os níveis", "O que fazer esta semana" (ações com o responsável provável) e "Dados que faltam". Ela interpreta o dossiê, não repete tudo; as correlações entre níveis são pareadas pelo nome das atividades e por isso são indícios, não certeza.

## O Radar

O Radar lista os achados automáticos, em ordem de gravidade: primeiro os **"Alerta"**, depois **"Atenção"**, **"Positivo"** e **"Info"**; dentro de cada grupo, os **"Cruzado"** (que comparam níveis) vêm primeiro. Exemplos do que ele acha:

- **Longo prazo:** avanço físico atrasado ou adiantado contra o previsto para hoje, medição antiga (mais de 30 dias) ou inexistente, serviços atrasados, término que deslizou contra a linha de base, vagões vencidos sem terminalidade, restrições vencidas.
- **Médio prazo:** sem plano do mês ou plano de mês anterior, atraso contra a linha de base, sem linha de base, tarefas vencidas, tarefas abaixo do alvo temporal (20 pontos ou mais), vínculos desrespeitados, prazo final estourado, equipes sobrecarregadas nas próximas semanas.
- **Curto prazo:** semana vazia, PPC médio baixo (abaixo de 60%) ou alto (85% ou mais), PPC caindo, linhas que repetem a falha, linhas de semanas fechadas sem apontamento, "Não" da semana anterior que não foram levados para a semana atual.
- **Cruzados:** tarefa do plano do mês prevista para esta semana sem linha na planilha; linha da semana que não está no plano do mês; equipe sobrecarregada que já falhou por falta de mão de obra; a mesma frente atrasada nos três níveis; PPC baixo já refletido no macro; restrições vencidas junto de causas de insumo; e o positivo "ritmo", quando PPC alto, plano no prazo e macro em dia aparecem juntos.

Cada achado tem "Ver itens" com a lista (até 8 itens). Se não houver nada, aparece "Nenhum achado nos níveis lidos." A linha "Níveis lidos" diz quais níveis entraram: um nível que não está liberado para você fica de fora.

O Radar e a leitura são refeitos por trás sempre que você aplica uma proposta ou reabre o painel.`,
  },
  {
    id: 'agente-conversa-e-propostas',
    title: 'Conversa: perguntar, pedir edições e aplicar propostas',
    summary: 'Como perguntar, o que ela propõe (levar, criar, apontar, cadastrar restrição sem duplicar), Aplicar, Descartar e limites.',
    keywords: [
      'perguntar',
      'conversa',
      'chat',
      'proposta',
      'aplicar',
      'descartar',
      'levar para a semana',
      'criar linhas',
      'apontar pela ia',
      'cadastrar restrição pelo chat',
      'criar restrição pela claudia',
      'restrição duplicada',
      'já existe no quadro',
      'não gravou',
      'desfazer proposta',
      'tentar de novo',
      'só quem edita',
      'histórico da conversa',
      'enter',
    ],
    screen: 'agente',
    body: `## Como perguntar

Escreva no campo "Pergunte para ${N}…" e tecle **Enter** (Shift+Enter quebra linha) ou clique em **"Perguntar"**. Antes da primeira pergunta aparecem três sugestões; clicar numa delas já envia. A pergunta pode ter até 1.500 caracteres. Enquanto ela responde aparece "${N} está lendo…".

Ela responde com base no dossiê e, quando precisa de detalhe, consulta listas da obra: as linhas da planilha de uma semana (atual, anterior, próxima, pelo número da semana ou por uma data), as tarefas do plano do mês (previstas para esta semana, atrasadas, em andamento, próximas) e os serviços do longo prazo (os da Linha de Balanço, com início e fim, e os do Planejador). Exemplos do que perguntar:

- "O que do plano do mês não está na semana atual?"
- "Quais linhas da semana passada ficaram sem apontamento?"
- "Qual empreiteiro tem o PPC mais baixo nas últimas semanas e por quê?"
- "Resuma os riscos da obra em 5 pontos."
- "Quando começa o primeiro serviço de elétrica na Linha de Balanço?"
- "Como eu aponto uma linha como não cumprida?" (dúvida de uso: ela responde pelo manual do sistema)

## Pedir uma edição

Ela edita a **planilha da semana (curto prazo)** e cadastra cards no **Quadro de Restrições (aba 1.4)**, sempre por proposta. Na planilha, três tipos:

- **Levar** — "Leve para a semana atual os Não da semana passada": cria na semana de destino uma linha igual (mesma atividade, empresa, equipe, período deslocado), sem apontamento; a linha de origem não muda. Se já existe linha igual no destino, ela fica de fora, e a proposta diz por quê.
- **Criar** — "Crie na semana atual as tarefas do plano do mês previstas para esta semana": linhas novas a partir das tarefas do plano do mês (nome, equipe, empresa e período vêm da tarefa, recortados para dentro da semana) ou escritas por você (nome, empresa, equipe, início e fim).
- **Apontar** — "Aponte como Sim as linhas X e Y" ou "Aponte Não por falta de mão de obra na linha Z": Sim, ou Não com uma causa da lista fechada da planilha e justificativa opcional. Se a causa que você disser couber em mais de uma da lista ("falta", "produtividade"), ela pergunta qual.

## Cadastrar restrições pelo chat (desde 24/11/2026)

De qualquer tela da obra — curto, médio ou longo prazo — conte o que está travando ou vai travar um serviço e peça para cadastrar: "A linha da alvenaria do 5º não saiu por falta de bloco; cadastre uma restrição de compra para sexta", "Crie uma restrição para a tarefa de instalações do 3º: falta o projeto revisado", "Cadastre que a fachada depende da aprovação do cliente".

- **Ela consulta antes.** Primeiro ela procura no Quadro de Restrições o que já existe sobre o assunto. Se houver card em aberto igual ou parecido, ela **não cria outro**: mostra o card (título, coluna, responsável, entrega) e pergunta se é a mesma restrição. Só propõe um novo se você confirmar que é outra. A conferência é repetida pelo sistema na hora de montar a proposta: título igual a um card em aberto sempre fica de fora, com o motivo em "Ficaram de fora".
- **Ligação.** A restrição pode travar uma **tarefa do plano do mês** ou um **serviço da Linha de Balanço** (com bloco lançado); aí a entrega não é digitada, é o dia útil anterior ao início da tarefa ou do serviço, e acompanha o cronograma. Se você não disser o que a restrição trava, mas o assunto apontar para um serviço ("contratar a mão de obra de elétrica"), ela procura na Linha de Balanço e no plano do mês o primeiro serviço ou tarefa desse assunto (por exemplo, "ELE - Infra de teto") e sugere a ligação, com a data de entrega que resulta dela, para você confirmar. Sem ligação ela é **avulsa** e precisa da **data de entrega**: se você não disser, ela pergunta.
- **Etiqueta (desde 01/12/2026).** Toda restrição precisa de uma: **MAT** (material), **MO** (mão de obra), **SST** (segurança do trabalho) ou **Método** (projeto, definição, sequência, procedimento). Ela escolhe pelo que você contou quando é evidente ("falta de bloco" é MAT) e, se não for, pergunta antes de propor. Cada linha da proposta começa com a etiqueta ("[MAT] Comprar bloco cerâmico…"); item sem etiqueta fica de fora, com o motivo. Para listar, ela também filtra o quadro por etiqueta ("quais restrições de SST estão abertas?").
- **Responsável e tempo de execução.** O responsável é quem você indicar (precisa ter acesso à obra); sem indicar, é você. O tempo de execução em dias úteis é opcional (sem ele, 0).
- O cartão vem com o chip **"Restrição"** e o título "Criar N restrições no Quadro de Restrições", até 20 por proposta. Ao **Aplicar**, os cards nascem na coluna "A fazer", com a linha "criou a pendência" no histórico e o e-mail ao responsável, como no botão "Nova restrição". Para desfazer, exclua o card no quadro (quem criou ou um admin).
- Precisa ter o **Quadro de Restrições liberado** para você (pela sua classe de usuário, em Configurações). Quem tem perfil de consulta também aplica esta proposta, como no quadro. Ela **não** move, edita, conclui nem comenta cards: isso é na aba 1.4.

## O cartão da proposta

Cada proposta aparece como um **cartão**: chip "Levar", "Criar", "Apontar" ou "Restrição", título ("Levar 3 linhas para a semana 44"), uma linha por mudança (as 10 primeiras abertas; "Ver as outras N" mostra o resto) e, quando houver, "Ficaram de fora: …" com o motivo de cada item não incluído. Até 60 linhas por proposta.

## Aplicar e Descartar

**Nada é gravado até você clicar em "Aplicar".** Aplicar roda as mudanças pelo mesmo caminho da planilha, com as mesmas permissões: aparece "Aplicando 2 de 5…", depois o chip "Aplicada" e um aviso de sucesso ("3 linhas levadas para a semana de 02/11/2026"). Se uma mudança falhar, a proposta mostra o erro e quantas já entraram, e o botão vira **"Tentar de novo"**, que continua de onde parou sem repetir o que já gravou. **"Descartar"** marca o cartão como "Descartada" e não grava nada.

Uma proposta de linhas aplicada é uma gravação normal da planilha: para voltar, use o **"Desfazer"** da aba Cronograma de curto prazo (ou Ctrl+Z nela), ou corrija as células na própria planilha.

Quem tem perfil de **consulta** vê a conversa e as listas, mas não recebe propostas de edição e, se alguma aparecer, vê "Só quem edita a obra pode aplicar." Levar e criar linhas numa **semana encerrada para edição** só é permitido ao admin, como na planilha; apontar é livre para quem edita a obra.

## O histórico

No painel da obra, a conversa vive no seu navegador, presa à obra aberta: fechar e reabrir o painel mantém a conversa; trocar de obra ou recarregar a página começa do zero. Ela leva em conta as últimas 8 mensagens da conversa ao responder, então uma pergunta pode se referir à anterior ("e na semana passada?").

Na ${N} geral dos administradores é diferente: as conversas ficam guardadas como **assuntos** (os últimos 20, neste navegador), sobrevivem a trocar de tela e a recarregar a página, e as propostas podem ser de qualquer obra, com a obra escrita no cartão. Veja a seção "${N} geral (administradores): em toda tela, sobre todas as obras".`,
  },
  {
    id: 'agente-duvidas-sobre-o-sistema',
    title: `Tirar dúvidas sobre o sistema com ${N}`,
    summary: 'Ajuda de uso ("como faço…", "onde fica…", "por que não consigo…"), o que ela sabe do sistema e se ela não souber.',
    keywords: [
      'ajuda',
      'dúvida',
      'como faço',
      'onde fica',
      'não consigo',
      'manual',
      'tutorial',
      'passo a passo',
      'como usar',
      'explicar',
      'o que significa',
      'suporte',
    ],
    screen: 'agente',
    body: `## Dúvidas de uso

Além dos dados da obra, ${N} conhece o **manual do Obra 360**: para que serve cada aba e tela, o que cada botão, campo e coluna faz, quem pode fazer o quê (consulta, planejador, gestor, admin), os avisos e mensagens de erro mais comuns e as perguntas frequentes de cada módulo. Pergunte como você perguntaria a um colega:

- "Como eu aponto uma linha como Não na planilha?"
- "Onde defino a semana 1 da obra?"
- "Por que não consigo editar a semana passada?"
- "Como gero o PDF da terminalidade só de um pavimento?"
- "O que é linha de base no cronograma do mês?"
- "Quem pode liberar um vagão excepcionalmente?"
- "Como funciona o sistema? O que você sabe fazer?"

Ela sabe em que tela você está e responde em passos curtos, citando os nomes dos botões e campos como aparecem na tela. Ela explica; quem clica é você.

## Quando ela não souber

Se o manual não cobre a dúvida, ela diz isso em vez de inventar, e sugere o botão **"?" (Como usar)** no cabeçalho da tela, que destaca cada botão com a explicação ao lado, e o **"Como funciona"** do cabeçalho da aba, com a explicação longa. Para problemas de acesso (não vejo a obra, não vejo a aba, não consigo entrar), o caminho é o administrador do sistema, que libera obras e módulos em Configurações.

## Dica

Dúvidas sobre o sistema custam pouco (uma consulta ao manual), mas cada pergunta ainda conta no uso de IA do mês mostrado no rodapé do painel. Para uma dúvida rápida de um botão da tela em que você está, o "?" é imediato e não custa nada.`,
  },
  {
    id: 'agente-claudia-geral',
    title: `${N} geral (administradores): em toda tela, sobre todas as obras`,
    summary: `Só admin: janela em toda tela (Ctrl+J), assuntos, contexto, várias obras, aba "Obra", custo e dúvidas comuns.`,
    keywords: [
      'claudia geral',
      'janela da claudia',
      'janela flutuante',
      'novo assunto',
      'assuntos',
      'sumiu meu assunto',
      'ctrl+j',
      'atalho',
      'minimizar',
      'contexto',
      'várias obras',
      'panorama das obras',
      'último lançamento do histograma',
      'quando a obra lançou o histograma',
      'o que a claudia lê',
      'não vejo a janela',
      'geral várias obras',
      'claudia suprimentos',
      'claudia cronograma de suprimentos',
      'o que o suprimentos precisa contratar pela claudia',
    ],
    screen: 'agente',
    body: `## O que é

A **${N} geral** é a ${N} dos **administradores** (desde 08/11/2026). Em vez do painel lateral preso a uma obra, ela abre numa **janela** que fica sobre qualquer tela do sistema e conversa sobre **qualquer obra e qualquer módulo**, inclusive comparando as obras. Quem não é administrador continua com a ${N} de antes: o botão só nas telas da obra, uma obra por vez, e a conversa recomeça ao trocar de obra.

## Onde abre

- Botão **"${N}"** no cabeçalho de **toda tela**: lista de obras, Dashboard geral, Configurações e todas as telas da obra. O atalho **Ctrl+J** (**⌘J** no Mac) abre e fecha a janela.
- A janela **não bloqueia a página**: dá para continuar rolando, filtrando e editando a tela com ela aberta.
- **Minimizar** vira uma pílula com o título do assunto; **expandir** deixa a janela mais larga, para ler tabelas. No celular ela ocupa a tela toda, com a seta de voltar no alto.
- Se a resposta chega com a janela minimizada ou fechada, aparece um ponto de "não lida" e um aviso na tela.

## Assuntos

Cada conversa é um **assunto**. **"Novo assunto"** começa outro; a lista mostra os **últimos 20** (o mais antigo sai quando entra o 21º), e cada um pode ser renomeado ou excluído. Os assuntos ficam **guardados neste navegador**: continuam ao trocar de tela, de obra ou recarregar a página, e ninguém mais os vê. Ao responder, ela leva em conta as **últimas 8 perguntas e respostas** do assunto ("e na outra obra?" funciona).

## Contexto: de que obra é a pergunta

No alto da janela, o chip de **contexto** mostra a obra e a tela da página em que você está, e muda quando você navega.

- Pergunta **sem obra**, feita dentro de uma obra: vale para a obra do contexto.
- Pergunta sem obra, feita **fora de uma obra** (lista de obras, Dashboard geral, Configurações): vale para **todas as obras**.
- **Citar a obra pelo nome ou pelo código** faz a pergunta valer para ela, em qualquer tela. Se o nome bater com mais de uma obra, ela pergunta qual.

## O que ela lê (só leitura)

De qualquer obra: o **curto prazo** (planilha da semana, PPC e causas), o **médio prazo** (plano do mês e restrições), o **longo prazo** (plano macro e Linha de Balanço com as medições e as últimas alterações: quem alterou e o que mudou), os **vagões** (restrições e pendências), a **terminalidade** (pendências por apartamento), a **segurança do trabalho** (apontamentos dos TSTs), o **Diário de Obra** (desde 20/12/2026: quem é responsável pelo lembrete e se o diário de hoje saiu), as **configurações da obra** (semana 1, locais e equipes), o **estoque** (aba 3.5: posição e movimentos do Sienge, alertas e análises e, desde 07/12/2026, as **entradas de nota**: lançadas no Sienge, divergentes com os erros do confronto, falhas no lançamento, dias da emissão à entrada e fornecedores com divergência) e, desde 01/12/2026, a **FVS** (fichas de verificação, NCs, datas de liberação, evolução e auditoria PQT), que é um sistema à parte e que ela só lê; e, desde 03/12/2026, a **lista de presença** do histograma (listas copiadas, dias sem lista, presentes, marcas ✅ ⭕ ❌ 🟡, quem trabalhou bloqueado com o motivo, marcas trocadas à mão, listas vistas no grupo e pessoas a conferir; os nomes, uma obra por vez); e, desde 15/12/2026, o **cronograma de suprimentos** (aba Suprimentos do Dashboard geral): de todas as obras ou de uma, o retrato por situação (atrasada, até 30 dias, próximos 90 dias, programada, em andamento, contratada, sem data), uma linha por contratação, da mais urgente para a menos (obra, insumo com a etiqueta MAT, EQP ou MO e a frente, começar até, necessidade, antecedência em dias úteis, etapa, responsável e próxima ação), o **detalhe de uma contratação** (datas das etapas, serviços e blocos que dão a necessidade, fonte do lead time e último registro), o que **falta na Linha de Balanço** de cada obra (as atividades do macrofluxo padrão sem serviço ou sem bloco e os insumos que ficam sem data) e o **cotar junto**; dá para pedir por obra, insumo, situação, tipo ou prazo ("o que começa nos próximos 30 dias"). Como a aba, conta material e equipamento, sem o serviço já iniciado. Ela só lê o que a pessoa tem: sem o módulo Suprimentos, ela diz que a aba não está liberada. Para comparar, ela usa o **panorama das obras**, com os mesmos números do Dashboard geral, e só depois abre o detalhe das obras que a pergunta pede.

É pelo panorama que ela lê também os **quadros de controles** de cada obra: a **Linha de Balanço** (IDP e as durações da linha de base e do planejamento, em meses) e a **legalização** (marcos e tarefas atrasadas), o **Quadro de Restrições** (cards em aberto, vencidos e com começo atrasado, também por etiqueta MAT, EQP, MO, SST e Método), o **histograma de mão de obra** (efetivo médio, dias lançados no período e a **data do último lançamento**), o **controle de produtividade** (dias lançados, produção medida e a data do último lançamento) e o **checklist de equipamentos** (vencidos hoje e não conformidades do período). Desses cinco ela tem os **números do período**, não a lista linha a linha. Quando a pergunta é sobre **até três obras**, vem também o detalhe: as cinco empresas com mais homens-dia no histograma, os serviços medidos com a produção por homem-dia, os equipamentos com checklist vencido hoje (até seis), os cards do Quadro de Restrições por coluna, por responsável e por etiqueta, e a entrega contratual × prevista da legalização. Os cards do Quadro de Restrições ela também lista um a um (título, etiqueta, coluna, origem, entrega, responsável). O efetivo de um dia por função, a conversa e as checklists de um card, e os itens de uma inspeção continuam na aba de cada um. Os **chips cinza** embaixo da resposta mostram o que ela consultou.

Ela **não lê**: o conteúdo das fotos (só sabe quantas há e o que a descrição diz), os PDFs, os modelos IFC, os usuários e acessos e os dados de uso de IA. Não gera PDF nem planilha e não manda mensagem a ninguém; sobre essas telas ela explica como usar.

Exemplos: "Qual foi a última vez que cada obra preencheu o histograma?", "Quais obras estão com checklist de equipamento vencido?", "Qual obra tem o PPC mais baixo nas últimas semanas?", "Compare o avanço físico das obras com o previsto", "Quais obras têm mais pendências abertas na terminalidade?", "Resuma a segurança do trabalho do mês em todas as obras", "Quais NCs graves estão vencidas no Blentt na FVS?", "Que notas deram divergência na entrada do Mozine este mês e de qual fornecedor?", "O que o Suprimentos precisa contratar nos próximos 30 dias?", "Em que etapa está a contratação da grua do Brizz?", "O que falta na Linha de Balanço do Atmos para o cronograma de suprimentos?", "Que insumo dá para cotar junto para mais de uma obra?".

## Edições

As mesmas da ${N} da obra: na planilha da semana, **levar** linhas, **criar** linhas e **apontar**; e, desde 24/11/2026, **cadastrar restrições** no Quadro de Restrições (ela consulta o quadro antes, não cria duplicada e pede a etiqueta MAT, EQP, MO, SST ou Método), em qualquer obra e de qualquer tela. O cartão da proposta mostra **a obra** e **nada é gravado sem "Aplicar"**; as regras são as da planilha daquela obra (seção "Conversa: perguntar, pedir edições e aplicar propostas"). Pendências da terminalidade e apontamentos de segurança ela só lê; o estoque também (a saída bipada e a entrada de nota são feitas pela pessoa, na tela); na Linha de Balanço, mover ou editar um pacote é pela tela; no cronograma de suprimentos, registrar a etapa, o responsável e a próxima ação de uma contratação, cadastrar insumos e lead times e fazer o de-para são pela tela.

## A aba "Obra"

Mostra a **Leitura** e o **Radar** da obra do contexto, os mesmos do painel da obra (seção "Leitura da obra e Radar: como pedir, quando é refeita, o que significam os achados"). Fora de uma obra a aba some.

## Custo

Pergunta sobre uma obra só: cerca de **US$ 0,03 a 0,04**. Pergunta que cruza obras: estimada entre **US$ 0,04 e 0,10**. Tudo conta no teto do mês e no limite da pessoa, mas a pergunta que não é de uma obra só **não** entra na parte de nenhuma obra: ela fica registrada sem obra e aparece em Configurações → Agente de IA na linha **"Geral (várias obras)"**. Enquanto o banco não recebe a migração 0041, essa pergunta é registrada na obra do contexto ou na primeira obra consultada.

## Dúvidas comuns

- **"Sumiu meu assunto."** Os assuntos ficam no navegador: em outro computador, outro navegador ou janela anônima eles não aparecem, e limpar os dados do navegador apaga. Passando de 20, o mais antigo sai.
- **"Por que não vejo a janela nem o atalho?"** A ${N} geral é só para administradores. Os outros perfis usam o painel dentro da obra.
- **"Ela respondeu sobre a obra errada."** Confira o chip de contexto ou cite a obra pelo nome ou código.
- **"A pergunta foi recusada por limite."** Valem o teto do mês e o seu limite pessoal (seção "Avisos do painel, limite mensal de IA e a tela do admin (Configurações → Agente de IA)").`,
  },
  {
    id: 'agente-limites-e-custo',
    title: 'Avisos do painel, limite mensal de IA e a tela do admin (Configurações → Agente de IA)',
    summary: 'Avisos "IA não configurada", "acesso cortado", "limite mensal atingido"; custo; limites; a linha "Geral (várias obras)".',
    keywords: [
      'limite mensal',
      'custo',
      'quanto custa',
      'teto',
      'orçamento',
      'ia não configurada',
      'acesso cortado',
      'migração',
      'uso de ia no mês',
      'agente de ia configurações',
      'cortar acesso',
      'limite por pessoa',
      'consumo',
      'dólares',
      'erro 429',
    ],
    screen: 'agente',
    body: `## Avisos que podem aparecer no alto do painel

- **"A IA não está configurada no servidor."** Falta a chave da inteligência artificial no servidor. O Radar continua funcionando; leitura e conversa não. Assunto do administrador do sistema.
- **"Aplique a migração 0035_agent.sql para guardar leituras e controlar o uso."** O banco ainda não tem as tabelas do agente; até lá nada é guardado nem contado. Assunto do administrador.
- **"Seu acesso ao agente foi cortado pelo administrador."** Um admin cortou o seu uso em Configurações → Agente de IA. O Radar continua disponível; fale com o administrador para liberar.
- **"O limite mensal de IA foi atingido. O radar continua funcionando."** (ou a mensagem específica do limite estourado). Veja abaixo.
- Durante uma pergunta: **"Limite de uso da IA atingido. Tente de novo em instantes."** é um limite momentâneo do provedor; **"Sem conexão com a IA"** ou **"A IA respondeu com erro"** pedem tentar de novo.

## Como o custo é contado

Cada chamada à inteligência artificial (uma leitura ou uma pergunta) tem o custo calculado pelos tokens que o provedor devolve e gravado por obra, pessoa e mês. Uma leitura custa alguns centavos de dólar (medido: cerca de US$ 0,02 numa obra pequena, estimado até US$ 0,05 numa obra com os três níveis cheios) e uma pergunta com edição parecido (cerca de US$ 0,03 a 0,06). Uma leitura só é cobrada quando os dados mudaram; pedir de novo com os mesmos dados não chama a IA. Na ${N} geral (só administradores), a pergunta de uma obra só custa o mesmo (cerca de US$ 0,03 a 0,04) e a que cruza obras é estimada entre US$ 0,04 e 0,10.

Antes de cada chamada o servidor confere, nesta ordem:

1. **Corte do admin** sobre a pessoa.
2. **Teto do mês**, em dólares, para todas as obras juntas (padrão US$ 20).
3. **Parte da obra**: 1,5 × (teto ÷ obras ativas). Com o teto padrão e seis obras ativas, US$ 5,00 por obra; a parte existe para uma obra não consumir o crédito das outras.
4. **Limite da pessoa**, só quando o admin definiu um.

A pergunta da ${N} geral que não é de uma obra só passa pelo corte, pelo teto do mês e pelo limite da pessoa, mas **não** pela parte de nenhuma obra.

Quando um deles estoura, a pergunta ou a leitura é recusada com a mensagem correspondente, e o Radar continua. O teto do mês zera quando o mês vira. O rodapé do painel mostra onde você está: "Uso de IA no mês: gasto de teto · esta obra: gasto de parte · você: gasto de limite (quando há) · modelo".

## A tela do admin: Configurações → Agente de IA

Só para administradores (link "Agente de IA" na barra lateral, abaixo de Configurações; endereço /configuracoes/agente). Nela:

- **Seletor de mês** (setas; não passa do mês atual).
- **Resumo do mês**: gasto contra o teto (a barra fica amarela a partir de 70% e vermelha a partir de 90%), chamadas (leituras e perguntas) e o modelo em uso.
- **Pessoas**, da que mais gastou para a que menos: nome, papel, gasto, chamadas, última chamada, o campo **"Limite mensal"** em dólares (salva ao sair do campo ou com Enter; vazio é sem limite) e o botão de **cortar/liberar acesso** (chip "Cortado"). Liberar reabre na hora.
- **Obras**, da que mais gastou para a que menos: código, nome, gasto, chamadas e a parte da obra no teto. Obra inativa aparece em cinza: conta o que gastou, mas não entra na divisão do teto. No fim, quando o mês tiver, a linha **"Geral (várias obras)"** soma as perguntas da ${N} geral que não são de uma obra só: entram no gasto do mês e no da pessoa, mas não na parte de nenhuma obra (por isso a linha não tem parte nem barra).
- "Como funciona" explica as regras na própria tela.

O teto geral do mês e o modelo não são alterados nessa tela: são configuração do servidor, feita pela equipe que mantém o sistema.`,
  },
];
