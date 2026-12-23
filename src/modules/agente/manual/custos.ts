import { COST_RULES } from '../../../domain/cost-control-types';
import type { ManualSection } from './types';

/** Manual da aba 2.1, Controle de custos (19/12/2026). Escrito a partir do contrato `domain/cost-control-types.ts`
 * (regras 1 a 10 aprovadas pelo usuário em 19/12/2026) e da tela `src/modules/custos/`. Os números (10%, 5%, 2%,
 * 7 dias, 10 pacotes, 3 meses, uma hora) vêm de `COST_RULES`, os mesmos que o domínio usa: mudou a regra, muda o
 * manual. Os resumos são curtos de propósito, porque o índice do manual vai inteiro no prompt da Claudia.
 *
 * V1.40.1 (19/12/2026): a seção custos-por-orcamento, da visão "Por linha do orçamento" (regras do bloco "Visão 'Por
 * linha do orçamento'" de `cost-control-types.ts` e contas de `domain/cost-budget-tree.ts`).
 *
 * 20/12/2026: o saldo do comprometido (regra do usuário: comprometido − realizado até hoje, "—" quando dá zero ou
 * menos; `committedBalance` em `domain/cost-budget-tree.ts`), explicado em custos-origem e citado onde aparece. */

const pct = (fraction: number) => `${(fraction * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const MEASURED_MIN = pct(COST_RULES.measuredMin);
const TOLERANCE = pct(COST_RULES.committedTolerance);
const SPEND_MIN = pct(COST_RULES.noMeasurementSpendMin);
const STALE_DAYS = COST_RULES.staleMeasurementDays;
const INDIRECT_PACKAGES = COST_RULES.indirectMinPackages;
const INDIRECT_MONTHS = COST_RULES.indirectAverageMonths;
const REFRESH_HOURS = Math.round(COST_RULES.refreshMinIntervalMs / 3_600_000);
const REFRESH_TEXT = REFRESH_HOURS === 1 ? 'uma vez por hora' : `uma vez a cada ${REFRESH_HOURS} horas`;
/** Pontos da diferença entre o % financeiro e o % físico que pintam a célula (5). */
const GAP_POINTS = (COST_RULES.gapTolerance * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export const sections: ManualSection[] = [
  {
    id: 'custos-visao-geral',
    title: 'Controle de custos (2.1): o que é e onde fica',
    summary: 'Aba 2.1: o que mostra, detalhe do pacote, PDF e quem vê.',
    keywords: [
      'controle de custos',
      'aba 2.1',
      'grupo custo',
      'gerar pdf do controle de custos',
      'quem ve o controle de custos',
      'estouro da obra',
    ],
    screen: 'custos',
    body: `## O que é a aba 2.1, Controle de custos

Fica no grupo **2 · Custo** do menu da obra, logo abaixo de Prazo (com ele, Controles de obra passou a ser o grupo 3 e SST o grupo 4). Mostra, para cada **pacote de serviço da Linha de Balanço**, quanto estava orçado, quanto já foi gasto, quanto está contratado e ainda não faturado e quanto o pacote deve custar no fim, pelo quanto foi medido. É o controle de custos semanal da obra, lido do Sienge.

## O que tem na tela

- **Resumo** no alto: orçado, realizado até o corte e até hoje, comprometido, saldo do comprometido, agregado, **IDC dos diretos**, tendência e desvio da obra, a data de corte e o dia da leitura do Sienge.
- **Pacotes de serviço (diretos)**, em R$ mil, na ordem da Linha de Balanço: Orçado, Realizado até o corte, Realizado até hoje, Comprometido, Saldo do comprometido, Medido, Agregado, IDC, Tendência, Desvio e Avisos. Desvio = tendência − orçado; positivo é estouro e aparece em vermelho.
- **Indiretos**, com o gasto por mês, e os blocos **Fora dos pacotes** e **Sem pacote** (ver a seção custos-duvidas).
- **Semana a semana**: a tendência e o desvio de cada foto semanal, para ver se a obra está piorando ou melhorando.
- **Por pacote | Por linha do orçamento**: o botão no alto da tabela troca os pacotes pela **EAP do orçamento do Sienge**, com saldo, % físico, % financeiro e a etiqueta "acima do orçado" em cada linha (ver a seção custos-por-orcamento).

## Detalhe do pacote

Clique na linha do pacote: abre o detalhe com os **itens do orçamento do Sienge** que chegam a ele (orçado, realizado, comprometido e saldo do comprometido de cada item) e os **documentos do Sienge** que somam o realizado e o comprometido (tipo, número, credor, data e valor). Item repartido entre pacotes entra pela fração deste pacote. É o caminho para conferir no Sienge de onde veio um número.

## PDF

O botão **Gerar PDF** monta a folha em A4 deitado, no mesmo padrão do PDF das Medições: resumo, pacotes, indiretos, os blocos de fora e as fotos semanais. Abre numa aba própria e chama a impressão do navegador ("Salvar como PDF").

## Quem vê

A aba é **liberada pela classe de usuário**, como o Estoque: o administrador marca "Controle de custos" na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua. Quem não tem a 2.1 não vê o item no menu, não abre a tela e não recebe nenhum número de custo nos dashboards, no PDF, no resumo semanal nem nas respostas da Claudia. O papel consulta vê a tela, mas não aperta "Atualizar do Sienge" ("Seu perfil permite apenas consulta.").

## Onde mais aparece

- **Aba 0 (Dashboard da obra)**: o quadro "Aba 2.1 · Controle de custos", no grupo Custo, com os totais (e o saldo do comprometido), o IDC, a data de corte com o aviso de medição velha, os itens do orçamento acima do orçado, os 5 pacotes de maior estouro, os avisos e o link para a 2.1; vai também ao PDF da aba 0.
- **Dashboard geral**: uma linha por obra, da última foto semanal (orçado, realizado, comprometido, saldo do comprometido, tendência, desvio, IDC, itens acima do orçado, corte e dia da foto), e a soma das obras. Foto de antes da V1.40.1 mostra "—" nos itens acima do orçado.
- **Resumo semanal de sábado**: a seção "2 · Custo", com a linha de cada obra (o saldo do comprometido embaixo do comprometido).
- **E-mail de segunda-feira**: os totais (com o saldo do comprometido), os maiores estouros, os avisos e, quando houver, quantos itens do orçamento estão acima do orçado, com os 3 piores pelo saldo.
- **Claudia**: a ferramenta consultar_custos responde por obra, por pacote, por linha do orçamento ou para todas as obras.

Valores nominais, sem INCC, nesta versão.`,
  },
  {
    id: 'custos-origem',
    title: 'De onde vêm os números do controle de custos',
    summary: 'Origem no Sienge (contas a pagar e orçamento), saldo do comprometido e ligação aos pacotes.',
    keywords: [
      'contas a pagar',
      'parcelas do sienge',
      'de onde vem o realizado',
      'o que e comprometido',
      'saldo do comprometido',
      'orcamento atual do sienge',
      'ligacao com os pacotes',
      'data de emissao',
    ],
    screen: 'custos',
    body: `## Uma fonte só: o Sienge

Tudo vem do Sienge da obra (o empreendimento ligado em **Configurações da obra › Orçamento do Sienge**):

- **Orçado**: o **orçamento atual** do Sienge, lido de novo em cada atualização. Mudou o orçamento no Sienge, muda o orçado na próxima leitura. O valor gravado na ligação da aba 1.1 serve só de peso para repartir; o orçado é sempre o do Sienge.
- **Realizado e comprometido**: as **parcelas do contas a pagar** da obra, cada uma com a **apropriação** por item do orçamento (unidade construtiva, código da EAP e percentual).
  - **Realizado** = título de verdade: nota, fatura, recibo, guia ou medição de contrato.
  - **Comprometido** = previsão financeira de contrato ou de pedido de compra, pelo **saldo**: a parte já substituída por título ou cancelada sai, para não contar duas vezes.
  - **Saldo do comprometido** = comprometido − realizado até hoje, só quando passa de zero; zero ou menos aparece como **"—"**. Cada linha (pacote, item, grupo, indiretos, total da obra, soma das obras no Dashboard geral) faz a conta com os próprios números: o total não é a soma das linhas. Não é o **Saldo** da visão por linha do orçamento (orçado − realizado − comprometido).
- Conta pela **data de emissão** do documento (é ela que decide se entra até a data de corte).

Parcela sem apropriação não tem como chegar a um pacote: confira a apropriação do título no Sienge.

## A ligação com os pacotes (a mesma da visão Custos da 1.1)

O dinheiro do Sienge chega a cada pacote da Linha de Balanço pela **ligação** (o de-para entre os itens do orçamento e os pacotes), a mesma da **visão Custos da aba 1.1**. Ajustar a ligação lá muda a 2.1 na hora, sem ler o Sienge de novo, porque a tela é montada com a Linha de Balanço atual e a última leitura.

Para cada item do Sienge, o sistema procura na ligação, nesta ordem:

1. o **código exato** do item;
2. senão, o **ancestral mais longo** já ligado (um item que o Sienge criou embaixo de um agrupador ligado vai para o pacote do agrupador);
3. senão, **todos os descendentes** ligados (um agrupador reparte entre os itens dele que estão ligados);
4. senão, nenhum: o valor vai para **Sem pacote**.

Item repartido entre vários pacotes entra em cada um pela fração da ligação (com valor zero, em partes iguais). Item cujas linhas caem em ${INDIRECT_PACKAGES} ou mais pacotes é tratado como **indireto** e vai para o bloco Indiretos.

## Medido e agregado

O **medido** do pacote é a média dos blocos dele na medição de corte da Linha de Balanço, pesada pela duração. A medição aberta aparece embaixo, só para ver. **Agregado** = orçado × medido.

## Valores nominais

Os valores estão em reais nominais, **sem INCC**, nesta versão. O realizado total bate com o do Sienge no centavo; a soma das linhas pode diferir dele em centavos, por causa da repartição.`,
  },
  {
    id: 'custos-corte',
    title: 'Data de corte, leitura semanal e Atualizar do Sienge',
    summary: 'Data de corte, leitura de segunda às 7h e Atualizar do Sienge.',
    keywords: ['data de corte', 'atualizar do sienge', 'leitura de segunda', 'foto semanal', 'medicao velha', 'realizado ate o corte'],
    screen: 'custos',
    body: `## Data de corte

A **data de corte** é a data da **última medição fechada da Linha de Balanço** (aba 1.1). O IDC e a tendência usam o **realizado até o corte** (o emitido até essa data), para comparar o gasto com o que estava medido no mesmo dia. O **realizado até hoje** aparece ao lado, para ver o que já entrou depois.

Sem nenhuma medição fechada, não há corte: o realizado é o de hoje e a tendência de cada pacote fica no maior entre o orçado e o realizado + comprometido.

## Aviso de medição velha

Quando a última medição fechada tem **mais de ${STALE_DAYS} dias**, a tela avisa: a tendência está usando um medido antigo, e o realizado continua entrando. A saída é **fechar a medição** na aba 1.1 (se houver uma medição aberta, o aviso diz qual); o corte muda na hora, sem ler o Sienge de novo. O mesmo aviso aparece no quadro da aba 0, no Dashboard geral e nas respostas da Claudia.

## Ciclo semanal

- **Toda segunda-feira às 7h** (Brasília) o sistema lê o Sienge de cada obra ligada, grava a **foto da semana** e manda o resumo por e-mail a quem tem a 2.1 da obra.
- O botão **Atualizar do Sienge** lê de novo na hora e grava a foto do dia. Para poupar a cota do Sienge, ele funciona no máximo **${REFRESH_TEXT}** por obra; antes disso a tela diz a partir de quando dá para ler de novo. O papel consulta não tem o botão.
- A foto guarda o resumo (totais, pacotes, indiretos) para sempre: é o que forma o **Semana a semana** e o que o Dashboard geral e o resumo semanal mostram. A leitura inteira do Sienge fica só nas fotos mais recentes.

## Por que a aba 0 e o Dashboard geral podem diferir da tela

- A **2.1** e a **aba 0** num período que chega a hoje montam os números **na hora**, com a Linha de Balanço atual e a última leitura: batem entre si.
- O **Dashboard geral**, o **resumo semanal** e a aba 0 num **período passado** usam a **última foto gravada até o fim do período**. Se a ligação ou a medição mudaram depois da foto, a tela 2.1 já mostra o novo e a foto só muda na próxima leitura.

## Obra sem leitura

"Obra sem ligação com o Sienge.": o administrador liga a obra ao empreendimento em **Configurações da obra › Orçamento do Sienge**. "Ainda não há leitura do Sienge nesta obra.": a primeira sai na segunda às 7h ou pelo botão.`,
  },
  {
    id: 'custos-tendencia',
    title: 'Tendência, IDC e avisos do controle de custos',
    summary: 'Regra da tendência, IDC, desvio e avisos dos pacotes.',
    keywords: [
      'tendencia do pacote',
      'regra da tendencia',
      'idc',
      'indice de desempenho de custo',
      'desvio de custo',
      'saldo maior que o que falta',
      'contratado acima do orcado',
      'gasto sem medicao',
    ],
    screen: 'custos',
    body: `## Tendência por pacote

A **tendência** é quanto o pacote deve custar no fim. A regra depende do quanto ele está medido na data de corte:

- **Medido ${MEASURED_MIN} ou mais**: realizado até o corte ÷ % medido. Ex.: gastou R$ 200 mil com 40% medido → tendência de R$ 500 mil.
- **Medido abaixo de ${MEASURED_MIN}**, ou **medido sem nada realizado até o corte**: o maior entre o **orçado** e o **realizado + comprometido**. Com pouco medido, a divisão exageraria qualquer gasto do começo.
- **Sem medição**: o mesmo, o maior entre o orçado e o realizado + comprometido.
- **Concluído** (100% medido): realizado + comprometido.

Passe o mouse na tendência para ver qual regra valeu no pacote. A tendência da obra é a soma dos pacotes, dos indiretos e dos blocos Fora dos pacotes e Sem pacote.

## Desvio

**Desvio = tendência − orçado.** Positivo é **estouro** (vermelho); negativo é economia (verde). A tela arredonda em R$ mil, então desvio abaixo de R$ 500 aparece como zero.

## IDC dos diretos

**IDC** (índice de desempenho de custo) = **agregado ÷ realizado até o corte**, somando os pacotes diretos (os indiretos ficam fora). Agregado = orçado × % medido.

- **1,00 ou mais**: em dia, gastou menos do que mediu.
- **0,90 a 0,99**: atenção.
- **Abaixo de 0,90**: crítico.

São as mesmas faixas e cores do IDP da Linha de Balanço. Sem medição ou sem realizado nos pacotes, o IDC fica em "—".

## Avisos do pacote

Selos na coluna Avisos (e no quadro da aba 0, que conta os pacotes com aviso):

- **Saldo maior que o que falta**: o comprometido passa do que falta executar pelo orçado (orçado × (1 − % medido)), com ${TOLERANCE} de folga. Pode ser contrato grande demais, medição atrasada ou previsão financeira que já devia ter saído.
- **Contratado acima do orçado**: realizado + comprometido já passa do orçado, com ${TOLERANCE} de folga (pacote sem orçado: qualquer valor). O estouro já está contratado.
- **Gasto sem medição**: há realizado acima de ${SPEND_MIN} do orçado, mas nada medido na data de corte. Ou a medição está atrasada, ou a apropriação no Sienge está no pacote errado.

## Na aba 0

O quadro mostra os **5 pacotes de maior estouro** (tendência − orçado positiva, do maior para o menor), com a regra e os avisos de cada um, e a variação da tendência desde a foto anterior.`,
  },
  {
    id: 'custos-por-orcamento',
    title: 'Visão Por linha do orçamento do controle de custos',
    summary: 'Visão por linha do orçamento: EAP do Sienge, saldo, % físico × financeiro, acima do orçado, filtros e PDF.',
    keywords: [
      'por linha do orcamento',
      'linha do orcamento',
      'eap do orcamento',
      'item acima do orcado',
      'fisico e financeiro',
      'diferenca entre fisico e financeiro',
      'saldo da linha',
      'so acima do orcado',
      'so com lancamento',
    ],
    screen: 'custos',
    body: `## O botão Por pacote | Por linha do orçamento

No alto da tabela da aba 2.1 fica o botão **Por pacote | Por linha do orçamento**. Ele troca só a tabela principal: os cartões do resumo, os avisos e o Semana a semana continuam os mesmos. Na visão por linha do orçamento saem os blocos Indiretos, Fora dos pacotes e Sem pacote, porque a árvore já mostra todas as linhas. A escolha fica **guardada no navegador**: a tela abre na última visão usada.

## A árvore

A visão mostra a **EAP do orçamento do Sienge**: unidade construtiva › grupos › item, na ordem do código, em R$ mil. Abre fechada nas unidades construtivas.

- **Abrir até** abre tudo até um nível: Unidades construtivas, Nível 1, Nível 2, Nível 3 ou Tudo (itens).
- O clique no grupo abre ou fecha; o clique no **item** mostra os **documentos do Sienge** apropriados a ele (tipo, número, credor, data e valor).
- Item com orçado zero e com lançamento aparece no lugar dele; lançamento numa unidade construtiva que não está no orçamento vai para **Sem linha no orçamento**, no fim.

## As colunas

- **Pacote** (no item): o pacote da Linha de Balanço pela ligação da visão Custos da aba 1.1; "Indireto (N pacotes)" quando o item é repartido entre ${INDIRECT_PACKAGES} ou mais pacotes; "Fora dos pacotes" quando a ligação não lhe deu pacote; "Sem pacote" quando a ligação não o alcança.
- **Orçado**: o orçamento atual do Sienge.
- **Realizado**: títulos emitidos **até hoje**.
- **Comprometido**: saldo das previsões de contratos e pedidos.
- **Saldo do comprometido** = comprometido − realizado, ou "—" quando dá zero ou menos (ver custos-origem).
- **Saldo** = orçado − realizado − comprometido.
- **% físico** executado, na data de corte: no item ligado a pacotes, a média do % medido dos pacotes que o recebem, pesada pela fração de cada um; no item indireto, o avanço físico da obra (agregado ÷ orçado dos pacotes diretos); fora dos pacotes e sem pacote, sem % físico. No grupo e na unidade, a média dos itens com % físico, pesada pelo orçado.
- **% financeiro** realizado = realizado até a data de corte ÷ orçado.
- **Diferença** = % financeiro − % físico, em pontos percentuais (p.p.). Positivo = gastou à frente do que executou: mais de ${GAP_POINTS} pontos à frente fica em vermelho; mais de ${GAP_POINTS} pontos atrás, em verde.
- **Tendência**: a mesma regra dos pacotes (ver custos-tendencia), com o % físico da linha; no grupo e na unidade, a soma das linhas. **Desvio** = tendência − orçado.

Sem medição fechada não há % físico: % físico e diferença ficam em "—".

## Acima do orçado

A etiqueta **acima do orçado** aparece no item cujo realizado + comprometido passa do orçado com ${TOLERANCE} de folga (item sem orçado: qualquer lançamento). A contagem vai também ao quadro da aba 0, ao Dashboard geral (com a soma das obras), aos PDFs, ao e-mail de segunda-feira (com os 3 piores pelo saldo) e à Claudia.

## Busca e filtros

- **Buscar código ou descrição**: sem acento e sem caixa, pelo código (02.001) ou por parte do nome.
- **Só com lançamento**: só os itens com realizado ou comprometido.
- **Só acima do orçado**: só os itens com a etiqueta.

Busca e filtros abrem os grupos do que acharam; os números dos grupos continuam os do grupo inteiro.

## PDF

**Gerar PDF** imprime a visão aberta. Na visão por linha do orçamento: cada unidade construtiva, o primeiro nível dela e os itens acima do orçado, com o caminho de grupos de cada item.

## Por que a soma das linhas difere do cartão

A soma das tendências das linhas pode diferir da tendência do cartão: lá os indiretos vão pelo tempo (média mensal) e cada pacote é uma conta só; aqui cada linha tem a sua conta, e a linha ainda sem lançamento fica com o orçado.

## Nomes dos grupos

Os nomes dos grupos da EAP vêm da leitura do Sienge feita a partir da V1.40.1. Numa leitura de antes, os grupos aparecem só com o código até a próxima leitura (segunda às 7h ou Atualizar do Sienge).

## Na Claudia

A ferramenta consultar_custos traz os totais por unidade construtiva e os itens acima do orçado; com o campo "linha", procura uma linha pelo código (UC5 02.001) ou por parte do nome, com o pacote e os maiores documentos do Sienge do item.`,
  },
  {
    id: 'custos-duvidas',
    title: 'Indiretos, sem pacote e números que parecem errados',
    summary: 'Indiretos, Fora dos pacotes, Sem pacote e números estranhos.',
    keywords: [
      'custo indireto',
      'indiretos do controle de custos',
      'fora dos pacotes',
      'sem pacote',
      'numero errado no controle de custos',
      'gasto baixo',
    ],
    screen: 'custos',
    body: `## Indiretos

Item do orçamento repartido entre **${INDIRECT_PACKAGES} ou mais pacotes** (administração local, canteiro, equipe técnica) vai para o bloco **Indiretos**, inteiro, por mais que a ligação o reparta. A tendência dele é **pelo tempo**: realizado até o corte + a **média mensal dos últimos ${INDIRECT_MONTHS} meses fechados** × os meses que faltam até o término do cronograma atual da Linha de Balanço, nunca abaixo do realizado + comprometido. Sem cronograma ou sem mês fechado para a média, fica no maior entre o orçado e o realizado + comprometido.

O aviso **Gasto baixo** aparece quando a média mensal está abaixo da metade do orçado por mês (orçado ÷ meses do cronograma): o indireto talvez esteja sendo apropriado em outro item no Sienge.

## Fora dos pacotes e Sem pacote

- **Fora dos pacotes**: item que está na ligação, mas sem pacote (ou de um pacote apagado da Linha de Balanço). O dinheiro não some: fica neste bloco.
- **Sem pacote**: gasto ou orçamento em item do Sienge que a ligação não alcança (nem o código, nem um ancestral, nem um descendente ligado). Costuma ser item novo criado no Sienge depois da ligação.

Para levar esses valores a um pacote, ligue o item na **visão Custos da aba 1.1**: a 2.1 muda na hora, sem ler o Sienge de novo.

## Quando um número parece errado

1. **Veja a data de corte e o dia da leitura** no alto da tela. Medição com mais de ${STALE_DAYS} dias faz a tendência usar um medido antigo: feche a medição na aba 1.1. Leitura antiga: aperte **Atualizar do Sienge** (no máximo ${REFRESH_TEXT}).
2. **Abra o detalhe do pacote** (clique na linha): os itens do orçamento e os documentos do Sienge mostram de onde vem cada real. Confira no Sienge a apropriação do documento (item e percentual).
3. **Tendência alta com pouco medido**: veja a regra do pacote. Com ${MEASURED_MIN} ou mais medido, um gasto antecipado (adiantamento, compra de material de uma vez) puxa a divisão para cima até a medição avançar.
4. **Orçado diferente do esperado**: o orçado é o orçamento **atual** do Sienge, não o da ligação nem o de outra versão.
5. **Comprometido alto**: é o saldo das previsões de contratos e pedidos. Previsão que já devia ter saído (contrato encerrado, pedido cancelado) continua contando até ser baixada no Sienge. **Saldo do comprometido em "—"**: o comprometido não passa do realizado (zero ou menos); não é erro.
6. **Valores no Sem pacote ou no Fora dos pacotes**: falta ligar o item na visão Custos da aba 1.1.
7. **Dashboard geral diferente da tela**: o geral usa a última foto semanal até o fim do período; a tela usa a ligação e a medição de agora (ver custos-corte).

Os valores são nominais, sem INCC. Se depois disso o número ainda não bater com o Sienge, peça ao administrador para conferir a ligação da obra ao empreendimento em Configurações da obra.`,
  },
];
