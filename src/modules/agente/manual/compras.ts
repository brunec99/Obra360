import type { ManualSection } from './types';

/** Manual da central de compras, fase 1 (09/12/2026, modelo aprovado "Central de compras · fase 1", proposta da
 * Giovanna / Suprimentos de 08/12/2026): a aba "Compras" do Dashboard geral, o cadastro de pacotes de compra em
 * Configurações e a ligação serviço × pacote ("Ligar serviços" e janela "Informações da tarefa" da aba 1.1). Escrito a partir das 17
 * regras numeradas do modelo e das decisões tomadas com ele; descreve só a fase 1. O que fica para as fases 2 e 3
 * está dito como "fora da fase 1", para a assistente não prometer. */
export const sections: ManualSection[] = [
  {
    id: 'compras-visao-geral',
    title: 'Aba Compras do Dashboard geral: o que é, quem vê, datas e status',
    summary:
      'Central de compras, fase 1: compras previstas pela Linha de Balanço de todas as obras; módulo Compras; entrega, começar até, status e cartões.',
    keywords: [
      'central de compras',
      'compras previstas',
      'aba compras',
      'o que o suprimentos precisa comprar',
      'compra atrasada',
      'compras atrasadas',
      'começar até da compra',
      'lead time da compra',
      'status da compra',
      'urgente 30 dias',
      'quem vê a aba compras',
      'módulo compras',
      'compra urgente',
    ],
    screen: 'compras',
    body: `## O que é a central de compras

A aba **"Compras"** do **Dashboard geral** (menu Empreendimentos, fora das obras; endereço /dashboard/compras, entre as abas "Estoque" e "Acessos") mostra, numa lista só, **o que o Suprimentos precisa comprar ou locar** para as obras andarem e **até quando precisa começar** cada compra. É a fase 1 da central de compras, pedida pelo Suprimentos em 08/12/2026 e liberada em 09/12/2026.

Em uma frase: a compra prevista **nasce da Linha de Balanço** (um serviço ligado a um pacote de compra), a data "começar até" sai **da mesma conta do Quadro de Restrições**, e a aba diz se a compra **já tem card** no quadro e em que coluna ele está. Nada se digita aqui: a aba só lê.

## Quem vê

- É o módulo **"Compras"**, liberado por pessoa pelo administrador em **Configurações → Usuários → Módulos** (grupo Controles). Administradores e quem desenvolve o sistema veem sem liberação. Sem o módulo, a aba não aparece.
- A aba lista só as **obras ativas liberadas** para a pessoa. Para o Suprimentos enxergar o negócio inteiro, o administrador libera todas as obras e os módulos "Quadro de Restrições" e "Compras".
- Quem tem o módulo Compras também mantém o cadastro de pacotes e as ligações (seção "Pacotes de compra e Ligar serviços"). Para **criar o card** de uma compra pela aba é preciso ter o "Quadro de Restrições" da obra.
- A aba conta na aba "Acessos" do Dashboard geral como a tela "Compras (Dashboard geral)".

## De onde vem cada compra prevista

Uma compra prevista = **um serviço da Linha de Balanço** (aba 1.1) **ligado a um pacote de compra**, numa obra com blocos lançados. Um serviço com dois pacotes ligados (concreto e grua, por exemplo) gera duas compras.

- O **início do serviço** é o início planejado do **primeiro bloco** do serviço na obra (a compra é do serviço inteiro, não de um pavimento). Para um serviço longo, a fase 1 não parcela a compra por etapa.
- A aba **lê a Linha de Balanço na hora**: mudou o cronograma, mudou a data. Não há cópia nem botão "atualizar".
- Serviço **sem pacote ligado** não vira compra prevista; a tela "Ligar serviços" diz quantos faltam em cada obra. Obra **sem Linha de Balanço lançada** não entra.

## A conta das datas (a mesma do Quadro de Restrições)

- **Entrega** = a véspera útil do início do serviço.
- **Começar até** = a entrega menos o **lead time**, em **dias úteis**, no calendário da obra (dias de trabalho e feriados cadastrados na Linha de Balanço). O lead time é o da ligação do serviço ao pacote ou, sem ajuste, o padrão do pacote.

É exatamente o "começar até" de um card do quadro, sem conta nova. Por isso o Suprimentos e a engenharia veem a mesma data nos dois lugares.

## O card da compra e os status

O card da compra é o card do Quadro de Restrições (aba 1.4) com **origem Longo prazo, no mesmo serviço e com o mesmo pacote de compra**. Um card antigo, sem pacote, casa pelo serviço e pela etiqueta (MAT ou EQP) quando é o único; ao abrir esse card, ele pede o pacote. Card **Cancelado** não conta: a compra volta a "sem card".

Cada compra tem um status:

- **Atrasada**: o "começar até" já passou sem card ou com o card ainda em "A fazer", ou a entrega venceu com o card aberto.
- **Urgente**: começar até em até **30 dias** corridos a partir de hoje.
- **Próximos 90 dias**: começar até entre 31 e 90 dias.
- **Programada**: o resto.
- **Em andamento**: o card está em "Fazendo" ou "Pausado" (o motivo da pausa aparece).
- **Concluída**: o card está em "Concluído".
- **Serviço iniciado**: o primeiro bloco do serviço já tem início real.

Concluída e Serviço iniciado **saem da lista principal** e ficam contadas no rodapé; a opção "Mostrar concluídas e serviços já iniciados" traz as linhas.

## Os quatro cartões do topo

**Previstas** (compras cujo serviço começa nos próximos 12 meses, sem as concluídas e as de serviço iniciado), **Atrasadas**, **Urgentes** e **Sem card**. Clicar num cartão filtra a lista; clicar de novo limpa.

## Onde mais a central de compras aparece

- No **PDF do Dashboard geral**, a folha "Compras previstas", para quem tem o módulo.
- No **relatório semanal** de sábado, as compras atrasadas e as sem card.
- Na aba "Obras" do Dashboard geral, a dica do cartão "Cards vencidos" passou a dizer também os cards com **começo atrasado**, o número que a aba Compras chama de Atrasada.
- Na **assistente** (Claudia geral), que lê o mesmo dado: "o que o Suprimentos precisa comprar", "compras atrasadas", "quando começar a compra do aço da Tauá".`,
  },
  {
    id: 'compras-lista-cards-e-por-pacote',
    title: 'Aba Compras: filtros, colunas da lista, "Criar card" pela aba e o bloco "Por pacote"',
    summary:
      'Filtros (obra, pacote, etiqueta, status, responsável, busca), colunas da lista, "Criar card" já preenchido, "Mostrar concluídas" e o bloco "Por pacote".',
    keywords: [
      'criar card da compra',
      'criar card pela aba compras',
      'filtro de pacote',
      'mostrar concluídas e serviços já iniciados',
      'por pacote',
      'cotar junto',
      'compra sem card',
      'card da compra',
      'filtros da aba compras',
      'lista de compras previstas',
      'comprar pacote serviço',
      'colunas da aba compras',
    ],
    screen: 'compras',
    body: `## A lista

A lista vem **ordenada por "começar até"**, da compra mais urgente para a mais tranquila. As colunas são:

- **Começar até** e **Status** (seção "Compras (aba do Dashboard geral)").
- **Obra** (a sigla).
- **Pacote**, com a etiqueta MAT ou EQP.
- **Serviço na Linha de Balanço**, com o início do primeiro bloco.
- **Lead time**, em dias úteis (marcado quando foi ajustado na ligação, diferente do padrão do pacote).
- **Card no quadro**: a coluna do card ("A fazer", "Fazendo", "Pausado") ou **"sem card"**; o motivo da pausa aparece quando há.
- **Responsável** do card, quando há.
- A ação: **"Criar card"** na linha sem card, ou **abrir** o card existente no Quadro de Restrições da obra.

## Filtros

**"Obra"** (várias ao mesmo tempo), **"Pacote"**, **"Etiqueta"** (MAT ou EQP), **"Status"** (Atrasada, Urgente, Próximos 90 dias, Programada, Em andamento, Sem card), **"Responsável"** e **"Buscar"** (texto no pacote ou no serviço). A opção **"Mostrar concluídas e serviços já iniciados"** traz as linhas que o rodapé conta. **"Limpar filtros"** volta ao padrão. O endereço guarda os filtros, como nas outras abas: o link reproduz a visão.

## "Criar card" pela aba

Na linha **sem card**, **"Criar card"** abre o formulário do Quadro de Restrições **já preenchido**:

- título **"Comprar: pacote · serviço"** (por exemplo, "Comprar: Grua / cremalheira · Estrutura: torre");
- a **etiqueta** do pacote (MAT ou EQP; pode trocar);
- o **pacote de compra**;
- a **origem** "Longo prazo", com o serviço;
- o **lead time** da ligação, a **entrega** e o **começar até** calculados (se o "começar até" já passou, o aviso diz que o card nasce atrasado).

Só o **responsável** fica para escolher, entre as pessoas com a obra liberada; a descrição é opcional. O card é gravado pelo **mesmo comando do quadro**: entra na aba 1.4 da obra, aparece na janela "Informações da tarefa" da Linha de Balanço (aba Restrições) e no histórico, e o responsável (e quem for marcado) recebe o e-mail de sempre. Só quem tem o "Quadro de Restrições" da obra vê o botão.

Depois de criado, a linha passa a mostrar "A fazer" com o responsável, e o status da compra passa a seguir o card (seção anterior).

## O card antigo, sem pacote

Cards MAT criados antes de 09/12/2026 não têm pacote. A aba casa um card assim com a compra quando ele é o **único** do serviço com a etiqueta do pacote; ao abrir o card no quadro, o campo "Pacote de compra" pede a escolha (com o pacote sugerido). Com o pacote escolhido, o casamento passa a ser exato.

## O bloco "Por pacote"

Abaixo da lista, só leitura: os **pacotes com compra prevista em mais de uma obra** nos próximos 12 meses, com as obras, o próximo "começar até", quantas previstas, quantas atrasadas e quantas sem card. É onde o Suprimentos vê **o que dá para cotar junto** para várias obras. É o embrião do mapa de necessidades e dos lotes de cotação, que ficam para as fases seguintes.

## O que a aba não mostra

- Serviço **sem pacote ligado** (veja quantos faltam em "Ligar serviços").
- Obra **sem Linha de Balanço** lançada.
- Compra **concluída** e serviço **já iniciado**, que ficam no rodapé (e na lista só com "Mostrar concluídas e serviços já iniciados").
- **Valor em reais**: a fase 1 não tem R$ por pacote. O custo do serviço está na visão Custos da Linha de Balanço, como ordem de grandeza.

## Dúvidas comuns

- **"A compra que eu esperava não aparece."** Confira se o serviço tem pacote ligado (tela "Ligar serviços") e se tem bloco lançado na Linha de Balanço. Serviço marcado "Não precisa de compra" também não aparece.
- **"A data mudou sozinha."** A aba lê a Linha de Balanço na hora: a obra reprogramou o serviço, e a entrega e o "começar até" acompanharam, como no card do quadro.
- **"Criei o card e a compra continua 'sem card'."** O card precisa estar no **mesmo serviço** e com o **mesmo pacote** (ou ser o único MAT/EQP sem pacote do serviço). Card cancelado não conta.`,
  },
  {
    id: 'compras-pacotes-e-ligar-servicos',
    title: 'Pacotes de compra e "Ligar serviços": cadastro único, ligação por obra, sugestão e histórico',
    summary:
      'Cadastro único em Configurações › Pacotes de compra; "Ligar serviços" na aba e na janela da tarefa da 1.1; sugestão que nunca liga sozinha; histórico.',
    keywords: [
      'pacote de compra',
      'pacotes de compra',
      'cadastrar pacote de compra',
      'ligar serviços',
      'ligar serviço ao pacote',
      'não precisa de compra',
      'sugestão de pacote',
      'sugerido pelo nome',
      'lead time padrão',
      'pacote inativo',
      'palavras para a sugestão',
      'serviço sem pacote',
      'etiqueta eqp',
      'equipamento eqp',
    ],
    screen: 'compras',
    body: `## Pacotes de compra: um cadastro só para todas as obras

Um **pacote de compra** é o que o Suprimentos cota: concreto usinado, aço, esquadrias de alumínio, grua / cremalheira, elevadores… O cadastro fica em **Configurações → Pacotes de compra**, fora da obra, e vale para todas as obras. Quem edita: quem tem o módulo **Compras** e o administrador.

Cada pacote tem:

- **Nome** (até 120 caracteres, único).
- **Etiqueta**: **MAT** (material) ou **EQP** (equipamento comprado ou locado). É a mesma etiqueta do card do Quadro de Restrições; a etiqueta EQP existe desde 09/12/2026 (antes, equipamento contava como MAT).
- **Lead time padrão**, em **dias úteis** (o Suprimentos costuma falar em dias corridos; aqui é dia útil, para ter uma conta só com o quadro).
- **Palavras para a sugestão**: palavras separadas por vírgula que, achadas no nome de um serviço, fazem o sistema sugerir este pacote ("concreto, concretagem, laje").
- **Ativo**: pacote inativo **não some das ligações que já tem** e continua valendo nas compras previstas; só deixa de ser oferecido em ligação nova e no card.

A lista mostra também quantos serviços estão ligados a cada pacote. Não dá para apagar um pacote: desative-o.

## Ligar serviços aos pacotes (por obra)

A ligação serviço × pacote é **por obra**. Cada serviço da Linha de Balanço pode ter **nenhum, um ou vários** pacotes, cada um com o **lead time próprio** (vazio = o padrão do pacote). Há dois lugares para ligar:

1. **Dashboard geral → Compras → "Ligar serviços"**: uma aba por obra (com quantos serviços ainda estão sem pacote), os serviços na ordem da Linha de Balanço com o início do primeiro bloco, o pacote (ou pacotes) de cada um, o lead time e a situação ("Ligado", "Sugerido", "sem pacote", "serviço iniciado"). Cada mudança grava na hora, como no quadro.
2. **Na janela "Informações da tarefa" da aba 1.1** (visão "Linha de Balanço"): clique num bloco do serviço, abra a aba **"Restrições"** e veja a seção **"Pacotes de compra"**, com cada pacote ligado, o lead time, o "começar até" e o card (ou "sem card", com o botão "Criar card"), e **"+ Ligar outro pacote"**. A data usa o início do **primeiro bloco do serviço**, não o do bloco clicado.

Quem pode ligar e desligar: quem tem o módulo Compras e quem **edita a Linha de Balanço** da obra (papel consulta não). A sugestão combinada: o Suprimentos liga com a ajuda da sugestão automática e o engenheiro da obra confere na janela da tarefa (clique no bloco).

O serviço que não gera compra (escavação com equipe própria, limpeza final) pode ser marcado **"Não precisa de compra"**: ele sai da conta dos "sem pacote" e não vira compra prevista. Ligar um pacote tira a marca.

## Sugestão automática, nunca ligação automática

Ao abrir a obra em "Ligar serviços", o sistema **sugere** o pacote de duas formas: pelas **palavras cadastradas** no pacote achadas no nome do serviço ("Sugerido pelo nome") e por uma **ligação já feita em outra obra** para um serviço de mesmo nome ("Sugerido: igual na Blentt"). A sugestão aparece marcada e **só vira ligação quando alguém confirma**; serviço com sugestão não confirmada continua "sem pacote" e não aparece na aba Compras.

## Histórico

Ligar, trocar ou desligar o pacote de um serviço entra no **histórico da Linha de Balanço** da obra (aba 1.1, "Histórico"), com quem fez e os nomes antes e depois. Trocar o pacote de um card gera a linha na conversa do card, como a troca de etiqueta.

## Pela assistente

A Claudia geral lista as compras previstas (todas as obras ou uma; por pacote, status ou prazo) e, ao cadastrar uma restrição MAT ou EQP ligada a um serviço da Linha de Balanço, escolhe o pacote de compra: usa o único pacote ligado ao serviço ou pergunta qual, entre os cadastrados. Ela **não** cadastra pacote, não liga serviço e não cria lote: isso é pela tela.

## Fora da fase 1

Registrado para as fases seguintes, ainda **não existe**: o mapa de necessidades pacote × período (o bloco "Por pacote" dá a leitura por enquanto), o alerta por e-mail de compra sem card dentro da janela, os lotes de cotação (sugerir, criar, exportar para Excel e fechar levando os cards a Concluído), o valor em R$ por pacote e a solicitação de compra no Sienge a partir do card.`,
  },
];
