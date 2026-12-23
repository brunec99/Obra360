import type { ManualSection } from './types';

/** Manual do cronograma de suprimentos (15/12/2026, modelo aprovado "Cronograma de suprimentos", regras 1 a 15 e
 * decisões D1 a D9 de src/domain/supply.ts). Substitui o manual da central de compras de 09/12/2026 (compras.ts),
 * que saiu com ela: a aba Compras, os pacotes de compra, o "Ligar serviços" e o "Criar card". A tela continua com a
 * chave "compras" (a do módulo, que passou a se chamar Suprimentos). Quatro seções: o que é e a conta; a aba
 * Suprimentos do Dashboard geral; os cadastros (Configurações › Suprimentos e › Macrofluxo padrão); e o que mudou na
 * Linha de Balanço e no Quadro de Restrições. */
export const sections: ManualSection[] = [
  {
    id: 'suprimentos-visao-geral',
    title: 'Cronograma de suprimentos: o que é, quem vê, a conta das datas e as situações',
    summary:
      'Aba Suprimentos do Dashboard geral: contratação = obra × insumo, necessidade pela Linha de Balanço, começar até em dias úteis, situações.',
    keywords: [
      'cronograma de suprimentos',
      'suprimentos',
      'contratação',
      'contratações atrasadas',
      'o que o suprimentos precisa contratar',
      'começar até',
      'necessidade em obra',
      'antecedência',
      'lead time',
      'situação da contratação',
      'cotar junto',
      'módulo suprimentos',
      'central de compras',
      'aba compras',
      'pacote de compra',
    ],
    screen: 'compras',
    body: `## O que é

A aba **"Suprimentos"** do **Dashboard geral** (menu Empreendimentos, fora das obras; entre as abas "Estoque" e "Acessos") mostra **quando o Suprimentos precisa começar cada contratação** de material e equipamento para as obras andarem. Entrou em 15/12/2026 e **substituiu a central de compras** de 09/12/2026: a aba "Compras", os **pacotes de compra**, o botão "Ligar serviços" e o "Criar card" **não existem mais**. O endereço antigo da aba Compras leva para a nova.

## Quem vê

- É o módulo **"Suprimentos"** (o antigo módulo Compras, com as mesmas liberações), liberado pela classe de usuário: o administrador o marca na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua, como a "Suprimentos". Administradores e quem desenvolve o sistema veem sem classe.
- A aba lista as **obras ativas liberadas** à pessoa. Entram no cronograma só as obras com **pelo menos um serviço da Linha de Balanço ligado ao macrofluxo padrão**; as outras aparecem num aviso ("fica fora do cronograma") até alguém fazer o de-para delas.
- Quem tem o módulo também mantém os cadastros (Configurações › Suprimentos e › Macrofluxo padrão) e registra a etapa de cada contratação. Quem só consulta vê tudo sem alterar.

## De onde vem cada contratação

1. Cada serviço da Linha de Balanço (aba 1.1) aponta para uma **atividade do macrofluxo padrão** (o de-para da obra; seção "Cadastros do cronograma de suprimentos").
2. Cada atividade padrão leva **insumos** (aço, concreto, grua, esquadrias…), os mesmos para todas as obras; uma obra pode acrescentar ou tirar um insumo só ali.
3. **Contratação = obra × insumo.** Quando o mesmo insumo aparece em etapas diferentes da obra, vira uma contratação por etapa (a **frente**).
4. **Necessidade em obra** = o início do **primeiro bloco** entre os serviços da obra ligados às atividades que levam o insumo. O consumo vai até o fim do último bloco.

## A conta das datas

A conta corre **de trás para frente**, em **dias úteis do calendário da obra** (dias de trabalho e feriados da Linha de Balanço; sem calendário gravado, segunda a sexta):

- **Antecedência** = o **fluxo interno** (EAP, 1ª alçada, Cotação, 2ª alçada e Contrato, cada etapa com os seus dias) **mais os dias do fornecedor** depois da assinatura.
- **Começar até** = necessidade em obra menos a antecedência. Cada etapa interna ocupa a sua faixa a partir daí; a **assinatura** é o fim do contrato; o fornecedor vai da assinatura à necessidade.
- A Linha de Balanço é lida **na hora**: mudou o cronograma da obra, mudam as datas. A etapa registrada continua a mesma.

## As situações

Cada contratação tem uma situação:

- **Atrasada**: o "começar até" passou e nenhuma etapa foi registrada, ou a etapa registrada passou do fim previsto dela.
- **Começar em até 30 dias** e **Próximos 90 dias**: contados em dias corridos a partir de hoje.
- **Programada**: o resto, mais adiante.
- **Em andamento**: uma etapa interna registrada, dentro do prazo dela.
- **Contratada**: etapa Contratada ou Entregue.
- **Serviço iniciado**: um serviço da contratação já começou (ou a necessidade já passou) sem etapa registrada. Fica **fora da lista** até alguém registrar a etapa (o filtro "Mostrar serviços já iniciados" mostra).
- **Sem data**: falta na Linha de Balanço a atividade que leva o insumo (ou ela está lá sem bloco).

**Cotar junto**: o selo aparece quando o mesmo insumo tem contratação em duas ou mais obras com "começar até" a até **60 dias** um do outro, as duas ainda a contratar. É a dica de cotar e negociar de uma vez.

## Os mesmos números em todo lugar

A aba, a folha **"Suprimentos"** do PDF do Dashboard geral, a seção **Suprimentos** do resumo semanal por e-mail, o painel **"Suprimentos da obra"** da aba 0 e a Claudia leem a mesma conta. O cronograma **abre com material e equipamento**; a mão de obra já existe no cadastro e aparece ao marcar o tipo.`,
  },
  {
    id: 'suprimentos-tela',
    title: 'Aba Suprimentos: cartões, filtros, cronograma por insumo, lista, sem data e a janela da contratação',
    summary:
      'Como ler e usar a aba Suprimentos: os quatro cartões, filtros, Cronograma | Lista, a seção Sem data e o registro da etapa na contratação.',
    keywords: [
      'aba suprimentos',
      'cartões do suprimentos',
      'cronograma por insumo',
      'lista de contratações',
      'sem data',
      'registrar etapa',
      'etapa da contratação',
      'responsável da contratação',
      'próxima ação',
      'mostrar serviços já iniciados',
      'janela de 12 meses',
      'filtro tipo',
      'pdf suprimentos',
    ],
    screen: 'compras',
    body: `## De cima para baixo

- **Quatro cartões**: **Atrasadas**, **Começar em até 30 dias**, **Próximos 90 dias** e **Sem data**, contados com os filtros ligados. Clicar num cartão filtra pela situação; clicar de novo tira o filtro.
- **Filtros**: **Obras** (cada obra com a sua cor; sem escolha, todas as do cronograma), **Tipo** (Material, Equipamento e Mão de obra; abre com material e equipamento), **Janela** (12 meses, 24 meses ou Tudo) e **"Mostrar serviços já iniciados"**. "Limpar filtros" volta ao padrão. Os filtros ficam no endereço: o link copiado abre a mesma visão.
- **Visão**: **Cronograma** ou **Lista**.
- **Rodapé**: quantas contratações estão na tela, o que ficou de fora (serviços já iniciados, mão de obra, fora da janela) e de quando é a leitura da Linha de Balanço.

## Cronograma

Um grupo por **insumo** (nome, tipo, antecedência e o selo "cotar junto") e, dentro dele, uma faixa por contratação: a sigla da obra na cor dela e a frente; as cinco etapas internas em sequência (EAP, 1ª alçada, Cotação, 2ª alçada, Contrato); o fornecedor da assinatura à necessidade (**riscado** quando o prazo do fornecedor ainda é **a confirmar**); a marca da necessidade em obra; e o consumo até o fim do último bloco. A linha âmbar é hoje. O quadro rola de lado dentro dele mesmo.

## Lista

Uma linha por contratação, da mais urgente para a menos urgente: **Situação, Obra, Insumo, Começar até, Necessidade, Antecedência, Etapa registrada, Responsável e Próxima ação**.

## Sem data

Embaixo do cronograma, a seção **"Sem data"** lista as contratações cujo insumo é de uma atividade que **falta na Linha de Balanço** da obra (ou está lá sem bloco lançado), com a coluna **"Falta na Linha de Balanço"**. A data aparece sozinha quando a atividade entrar na Linha de Balanço. Equipamento (grua, cremalheira, elevador) é linha própria da Linha de Balanço, no local **"Equipamentos"**.

## A janela da contratação

Clicar numa faixa ou numa linha abre a contratação. Em cima, o que a conta diz: **Necessidade em obra**, **Vem de** (as atividades e os serviços da Linha de Balanço que dão a data, com os blocos), **Antecedência** (fluxo interno e fornecedor, com a fonte do número; "Lead time próprio da obra" quando a obra tem prazo próprio do fornecedor), **Cotar junto** e **Falta na Linha de Balanço**, quando houver. Depois, as **etapas da contratação com as datas-limite e o responsável sugerido** pela planilha do Suprimentos.

Em **"Registro da contratação"** quem tem o módulo registra:

- a **etapa atual** (Não iniciada, EAP, 1ª alçada, Cotação, 2ª alçada, Contrato, Contratada ou Entregue);
- o **responsável** (ao trocar a etapa com o campo vazio, ele vem preenchido pela planilha: Engenharia da obra, Custos, Suprimentos, Alçada competente, Suprimentos e partes, Fornecedor e obra; texto livre também vale);
- a **próxima ação** e até quando.

Cada troca fica no **histórico** embaixo da janela (quem mudou, quando e o quê). Quem só consulta vê a janela sem poder alterar.

## Onde mais aparece

- **PDF do Dashboard geral**: a folha **"Suprimentos"**, com os números por situação, as próximas contratações (atrasadas e de até 30 dias primeiro) com obra, insumo, frente, começar até, necessidade, antecedência, etapa, responsável, próxima ação e cotar junto, e a lista "sem data" com o que falta na Linha de Balanço. Respeita as obras escolhidas no PDF.
- **Resumo semanal por e-mail**: a seção **Suprimentos** e o ponto de atenção das contratações atrasadas e de até 30 dias.
- **Aba 0 da obra**: o painel **"Suprimentos da obra"**.
- **Claudia geral**: pergunte "o que o Suprimentos precisa contratar", "em que etapa está a grua do Brizz" ou "o que falta na Linha de Balanço do Atmos".`,
  },
  {
    id: 'suprimentos-cadastros',
    title: 'Cadastros do cronograma de suprimentos: insumos e lead times, insumos por atividade, macrofluxo padrão e de-para',
    summary:
      'Configurações › Suprimentos (insumos, fluxo interno, fornecedor, lead time da obra, insumos por atividade) e › Macrofluxo padrão (de-para).',
    keywords: [
      'cadastro de insumos',
      'insumos e lead times',
      'lead time do insumo',
      'fluxo interno',
      'perfil crítico',
      'dias do fornecedor',
      'a confirmar',
      'lead time da obra',
      'insumos por atividade',
      'macrofluxo padrão',
      'atividade padrão',
      'de-para',
      'fora do padrão',
      'confirmar as sugestões',
      'comparar obras',
    ],
    screen: 'compras',
    body: `Os cadastros ficam nas **Configurações do sistema** (menu Configurações, fora das obras) e aparecem para quem tem o módulo **Suprimentos** e para o administrador. Editar exige o módulo sem ser só consulta.

## Configurações › Suprimentos

### Insumos e lead times

Cadastro único dos insumos, por tipo (**EQP**, **MAT**, **MO**). Em cada insumo:

- o **fluxo interno**, em dias úteis: os perfis **Padrão** (EAP 15, 1ª alçada 5, Cotação 15, 2ª alçada 3, Contrato 5) e **Crítico** (20, 7, 25, 5, 7), ou os dias de cada etapa à mão ("personalizado");
- os **dias do fornecedor** depois da assinatura, com a marca de **confirmado** (sem ela, o prazo é "a confirmar" e aparece riscado no cronograma);
- a **fonte** do número (de onde veio);
- o **lead time próprio de uma obra**, quando o fornecedor daquela obra tem outro prazo;
- onde o insumo é usado.

Grava linha a linha, e cada mudança fica no **histórico** do cadastro, embaixo.

### Insumos por atividade

Os insumos de cada **atividade padrão**, que valem para **todas as obras**, com "onde aparece" nas obras do cronograma. A exceção de **uma obra só** (acrescentar ou tirar um insumo ali) se faz na aba **"Suprimentos"** do painel do bloco da Linha de Balanço.

## Configurações › Macrofluxo padrão

- **Atividades padrão** da ATR, por **etapa da obra**: sigla, nome, etapa, ordem (subir e descer dentro da etapa) e ativa; botão **"Nova atividade"**. Começou com as 67 atividades do de-para do Bioma com o Tauá.
- **De-para por obra**: cada serviço da Linha de Balanço da obra aponta para uma atividade padrão, fica **"fora do padrão"** ou sem ligação. Vários serviços podem apontar para a mesma atividade. O sistema **sugere pelo nome** (ou pela ligação igual em outra obra), mas a sugestão **só vale depois de confirmada**, uma a uma ou em **"Confirmar as N sugestões"**. A ligação fica no **nome** do serviço e sobrevive à reimportação do Prevision. Edita quem tem o módulo Suprimentos ou o Longo prazo sem ser só leitura.
- **Comparar obras**: uma linha por atividade padrão e uma coluna por obra do cronograma, com os serviços ligados.

A obra **entra no cronograma** quando tem pelo menos **um serviço ligado** (gravado no de-para ou pelo fluxo lançado). Obra lançada por fluxo padrão já nasce com o de-para feito (campo "Atividade padrão" do fluxo, seção "Cronograma de suprimentos na Linha de Balanço").`,
  },
  {
    id: 'suprimentos-linha-de-balanco',
    title: 'Cronograma de suprimentos na Linha de Balanço e no Quadro de Restrições: aviso, aba Suprimentos e Atividade padrão',
    summary:
      'Aviso "Faltam atividades do macrofluxo padrão", aba Suprimentos do painel do bloco, campo Atividade padrão do fluxo; quadro só da obra.',
    keywords: [
      'faltam atividades do macrofluxo padrão',
      'aviso do macrofluxo',
      'ver o que falta',
      'não se aplica nesta obra',
      'aba suprimentos do bloco',
      'suprimentos no painel do bloco',
      'atividade padrão do fluxo',
      'exceção da obra',
      'local equipamentos',
      'contratação sem data',
      'pacote de compra no card',
      'pacotes de compra',
    ],
    screen: 'compras',
    body: `## O aviso "Faltam atividades do macrofluxo padrão"

Nas obras do cronograma de suprimentos, a Linha de Balanço (aba 1.1) mostra um **aviso amarelo** acima dos indicadores, fechado por padrão, dizendo quantas atividades do macrofluxo padrão **faltam** na Linha de Balanço da obra (nenhum serviço ligado) ou estão lá **sem blocos lançados**. **"Ver o que falta"** abre a lista por etapa, com os **insumos que ficam sem data** no cronograma de suprimentos por causa de cada falta.

- Resolve-se lançando o serviço (ou os blocos) na Linha de Balanço, ou ligando o serviço que já existe à atividade em Configurações › Macrofluxo padrão.
- O que não faz parte da obra se marca **"Não se aplica nesta obra"** (quem pode editar a obra); a atividade sai do aviso e dá para voltar.
- As linhas que faltam em quase todas as obras (equipamentos, prumadas e acabamentos finais) entram depois como fluxos padrão novos. Cada **equipamento** é uma linha própria, no local **"Equipamentos"**.

## A aba "Suprimentos" do painel do bloco

Na janela **"Informações da tarefa"** (clique no bloco), a aba **"Suprimentos"** (no lugar dos antigos "Pacotes de compra" da aba Restrições) mostra:

- a **atividade padrão** do serviço (dá para trocar ou marcar "fora do padrão", para quem edita a obra);
- os **insumos** dessa atividade nesta obra, cada um com a sua contratação: começar até, situação e etapa registrada;
- as **exceções da obra**: acrescentar um insumo só aqui ou tirar um insumo que a atividade leva nas outras obras.

As gravações dessa aba são **na hora**, fora do OK da janela. A aba só aparece para quem lê o cronograma de suprimentos da obra (módulo Suprimentos ou Longo prazo).

## O campo "Atividade padrão" do fluxo

No editor de **fluxos** da Linha de Balanço, a coluna **"Atividade padrão"** liga cada serviço do fluxo a uma atividade do macrofluxo padrão. A obra lançada por esse fluxo **já nasce com o de-para feito**.

## O Quadro de Restrições voltou a ser só da obra

Desde 15/12/2026 o card do Quadro de Restrições (aba 1.4) **não tem mais o campo "Pacote de compra"**, e o filtro "Pacote" saiu. A etiqueta **EQP** (equipamento comprado ou locado) continua, ao lado de MAT, MO, SST e Método. A contratação de material e equipamento de todas as obras é acompanhada no cronograma de suprimentos, não no card; o card continua servindo para a restrição da obra (o que trava o serviço), com responsável e entrega.`,
  },
];
