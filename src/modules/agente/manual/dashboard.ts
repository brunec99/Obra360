import type { ManualSection } from './types';

/** Manual da aba 0, Dashboard da obra (04/11/2026): os cinco níveis numa página, até a semana analisada,
 * com filtros e PDF. Escrito a partir do modelo aprovado pelo usuário e do contrato dos quadros; descreve
 * só o que a aba entrega. A aba não edita nada, então o manual é de leitura: o que cada número é, de onde
 * vem e por que pode diferir do que a aba de origem mostra hoje. Escalas de tempo (04/11/2026, modelo
 * "Dashboard geral e escalas de tempo"): a "Semana analisada" virou escala e período; o id
 * `dashboard-filtros-semana-analisada` ficou o mesmo, para não quebrar referências. O Dashboard geral e as
 * regras do período estão em `dashboard-geral.ts`. 12/11/2026 (modelo "Dashboards completos e resumo semanal"):
 * a aba passou a ter onze quadros; os seis novos estão na seção `dashboard-quadros-controles-sst`. */
export const sections: ManualSection[] = [
  {
    id: 'dashboard-visao-geral',
    title: 'Dashboard da obra: o que é, quem vê, o resumo e os cartões',
    summary:
      'A aba 0 junta prazo, controles de obra e segurança numa página só lida, em até onze quadros, com a frase de resumo e até nove cartões.',
    keywords: [
      'dashboard',
      'dashboard da obra',
      'aba 0',
      'aba 1.1',
      'aba 1.2',
      'aba 1.3',
      'aba 3.1',
      'menu renumerado',
      'planejamento de vagão',
      'visão geral da obra',
      'painel da obra',
      'resumo da obra',
      'frase de resumo',
      'cartões',
      'cartão',
      'indicadores da obra',
      'cinco níveis numa página',
      'abrir aba',
      'nada se edita',
      'quem vê o dashboard',
    ],
    screen: 'dashboard',
    body: `## O que é a aba 0, Dashboard da obra

É a primeira aba de toda obra (o chip 0 no topo da lista de abas) e a tela em que a obra abre quando você a escolhe na lista de obras. Desde 12/11/2026 ela tem até onze quadros (os seis novos estão na seção "Dashboard da obra: IDP, restrições, efetivo, produção e SST"). Os cinco primeiros reúnem o que cinco módulos respondem: o curto prazo (aba 1.3), o longo prazo (aba 1.1), os vagões (o "Planejamento de vagão", que não tem número no menu e abre pelo botão "Planejamento de vagão" dentro da aba 1.1), o médio prazo (aba 1.2) e a terminalidade (aba 3.1). Os números são os do menu por grupos (12/11/2026; desde 19/12/2026 com o "2 · Custo"): "1 · Prazo", "2 · Custo", "3 · Controles de obra" e "4 · SST"; antes eram, na ordem, as abas 4, 1, 2, 3 e 5, e a aba 0 continua sendo a 0. Nada aqui se edita: a aba lê o que as outras já guardam e, em cada quadro, o link "Abrir aba N →" leva à aba de origem, onde o dado se consulta no detalhe e se altera.

Tudo é contado no **período escolhido** (seção "Filtros: escala e período, empreiteiro, pavimento e quadros"): por padrão a semana atual, na escala semanal, mas pode ser uma semana antiga, um mês, um trimestre, um ano ou um intervalo de datas. Cada quadro conta só até o sábado da última semana do período e mostra a obra como estava naquele sábado.

Para comparar esta obra com as outras, use o **Dashboard geral** (no menu, em Empreendimentos, abaixo de Obras, ou o botão "Comparar obras" da lista de obras): os mesmos quadros, uma linha por obra, no mesmo seletor de escala e período.

## Quem vê, e o que aparece para cada pessoa

- A aba é aberta a todo papel com a obra liberada, inclusive "Consulta". Como nada se edita, não há diferença entre os papéis dentro dela. É também para ela que o sistema leva quem abre o endereço de uma aba sem liberação (desde 12/11/2026, também a Vistoria de segurança, aba 4.1, o Checklist de equipamentos, aba 4.2, e o Quadro de Restrições, aba 1.4, que passaram a ser liberados por pessoa).
- Só entram os **módulos que a pessoa pode abrir**: os das classes de usuário dela, desde 20/12/2026 (Configurações → Classes de usuário; antes, liberados um a um em Configurações → Usuários): longo prazo, vagões, médio prazo e, desde 08/11/2026, também curto prazo e terminalidade; admin e desenvolvedor veem todos. Um módulo que a pessoa não pode abrir não aparece nem é citado.
- Dos módulos que a pessoa pode abrir, só entram os que **têm dado nesta obra**. Módulo sem dado não ocupa espaço: a linha abaixo dos filtros diz "Módulos sem dados nesta obra: …".
- Duas pessoas com permissões diferentes veem, portanto, dashboards diferentes da mesma obra. O PDF segue a mesma regra de quem o gera.

## A página, de cima para baixo

1. O cabeçalho da aba, com o botão "Como funciona" (a explicação longa) e o botão "Gerar PDF".
2. A barra de filtros: "Escala", "Período", "Empreiteiro", "Pavimento" e "Quadros".
3. A linha de escopo: "Dados até sáb dd/mm · semana atual N · Módulos sem dados nesta obra: …". Fora da escala semanal, ela começa pelo período e pelas semanas da obra que ele cobre, com "parcial" quando o período está em andamento.
4. A frase de resumo e os cartões.
5. Um quadro por módulo presente, cada um com o link "Abrir aba N →".
6. A nota final: o ranking das obras e o avanço físico consideram a obra inteira, sem recorte; nada se edita.

No celular a página é a mesma, com os quadros em uma coluna e a aba 0 na faixa de abas sob o cabeçalho. O PDF sai pelo computador.

## A frase de resumo

Uma frase no topo diz o estado da obra no período escolhido, com os números arredondados. Ela é escrita a partir dos mesmos valores dos cartões, já arredondados, para nunca contradizer um cartão: se o cartão mostra 72%, a frase diz 72%, e não "cerca de 70%".

## Os cartões

Até nove cartões, em duas linhas, só dos módulos presentes na página; os módulos ausentes não deixam cartão vazio. Aos seis de antes somaram-se, em 12/11/2026, "Efetivo médio" (aba 3.2, com os dias úteis lançados), "Cards vencidos" (aba 1.4, do Quadro de Restrições) e "Segurança em aberto" (aba 4.1); a frase de resumo ganhou uma oração para o efetivo. Cada cartão diz, no rótulo, de que aba o número vem:

- **PPC da semana** (aba 1.3, curto prazo): o cartão em destaque quando o curto prazo está presente. Compromissos cumpridos sobre assumidos na semana analisada; com linha sem Status, o cartão marca "em aberto". Nas outras escalas vira **PPC do mês**, do trimestre, do ano ou do período: cumpridos ÷ assumidos de todas as semanas apuradas do período, somando as linhas (semana apurada = todas as linhas com Status; a semana em aberto fica fora e é contada à parte). A dica mostra os compromissos e a comparação com o período anterior ("30 de 40 compromissos · ▲ 5 p.p. vs set/26"), e o período em andamento ganha a etiqueta "parcial · N de M semanas apuradas".
- **Avanço físico** (aba 1.1, longo prazo): o percentual medido até a data, com o desvio em pontos percentuais contra o planejado na mesma data.
- **Takt vencido** (Planejamento de vagão): vagões cujo período acabou até a data sem o vagão ser terminal.
- **Tarefas atrasadas** (aba 1.2, médio prazo): tarefas do plano do mês com término previsto antes da data e menos de 100%.
- **Pendências abertas** (aba 3.1, terminalidade): pendências observadas até a data e não resolvidas até ela.
- **Restrições vencidas** (aba 1.1 e Planejamento de vagão): restrições abertas cujo limite de resolução passou antes da data.

Fora da escala semanal, cada cartão diz se o número é **o que aconteceu no período** (PPC, pendências abertas e resolvidas, avanço físico do período) ou **o retrato do sábado final** (avanço acumulado, takt vencido, tarefas atrasadas, pendências em aberto, restrições vencidas).

O estado de cada cartão aparece **em cor e em texto** ao mesmo tempo (uma etiqueta como "abaixo da meta", "no prazo", "atenção"), para ninguém depender só da cor, inclusive no PDF em preto e branco. O número de cada cartão é o mesmo que aparece no quadro do módulo; cartão e quadro nunca divergem porque saem do mesmo cálculo.`,
  },
  {
    id: 'dashboard-filtros-semana-analisada',
    title: 'Filtros: escala e período, empreiteiro, pavimento e quadros',
    summary:
      'Escala e período definem a data de referência (o sábado final); empreiteiro e pavimento recortam alguns módulos; quadros escolhe o que entra.',
    keywords: [
      'semana analisada',
      'escala e período',
      'período analisado',
      'filtros do dashboard',
      'filtro',
      'data de referência',
      'até o sábado',
      'semana antiga',
      'semana atual',
      'empreiteiro',
      'pavimento',
      'quadros',
      'recorte',
      'seletor múltiplo',
      'o que o filtro recorta',
      'módulos sem dados',
      'linha de escopo',
    ],
    screen: 'dashboard',
    body: `## "Escala" e "Período": a data de referência de tudo

Em 04/11/2026 o antigo seletor "Semana analisada" virou duas peças, as mesmas do Dashboard geral:

- **"Escala"**: Semanal, Mensal, Trimestral, Anual ou Personalizado;
- **"Período"**: a lista dos períodos, com as setas ‹ › para andar um de cada vez; no Personalizado, os campos "de" e "até" e a lista "Agrupar por".

A aba abre como antes, em **Semanal, na semana atual**, e no Semanal a lista vai da semana 1 da obra até a atual, numerada como na planilha do curto prazo. Vindo do Dashboard geral, a aba abre na escala e no período de lá. Os links antigos, feitos com a semana analisada, continuam abrindo na escala semanal. Como o período é montado (semanas inteiras, a semana no mês da sua segunda-feira, "parcial", séries e agrupamento) está na seção "Escalas de tempo e período: semanal, mensal, trimestral, anual e personalizado".

A regra que vale para todos os quadros: **cada um conta só até o sábado da última semana do período, e nada depois** (no Semanal, o sábado da semana escolhida). É a mesma regra do painel da primeira página do PDF do fechamento, e existe para o PDF de um período antigo sair igual quando for gerado de novo. Em cada módulo isso significa:

- curto prazo: só as semanas até o fim do período; a série, a média, o PPC geral e o ranking ignoram semanas posteriores;
- longo prazo: a última medição registrada até o sábado final; uma medição posterior não entra, e o planejado é calculado na data;
- vagões: o status, o takt vencido e as restrições como estavam naquela data;
- médio prazo: o plano vivo do mês do sábado final (sem ele, o mais recente até aquele mês), com as datas previstas comparadas ao sábado;
- terminalidade: pendência observada até a data entra; **pendência resolvida depois da data conta como aberta**, porque naquele sábado ela ainda estava aberta.

A linha abaixo dos filtros confirma a data: "Dados até sáb dd/mm · semana atual N"; fora do Semanal, ela começa pelo período e pelas semanas da obra que ele cobre.

Para ver como a obra estava numa reunião passada, escolha aquela semana (ou aquele mês): a página e o PDF mostram os números daquele sábado, não os de hoje.

## Fora da escala semanal: somado no período e retrato no sábado final

No Mensal, Trimestral, Anual e Personalizado, cada quadro mostra dois tipos de número:

- **somado no período**: o PPC do período (cumpridos ÷ assumidos de todas as semanas apuradas, somando as linhas, não a média das semanas), as causas, as pendências abertas e resolvidas dentro do período e o avanço físico do período (medido no fim menos medido no início, contra o planejado no mesmo intervalo);
- **retrato no sábado final**: o avanço acumulado medido × planejado, o status dos vagões, o takt vencido, as restrições vencidas, as tarefas do plano do mês daquele sábado e as pendências em aberto.

As séries acompanham a escala: a do curto prazo, a evolução da terminalidade e a curva S passam a ser por mês, por trimestre ou por ano.

## "Empreiteiro": seletor múltiplo

Marque um ou mais empreiteiros; sem nenhum marcado, não há recorte. A comparação é pelo nome, sem acento nem maiúscula, porque o nome é digitado à mão em alguns módulos. O recorte vale em:

- **curto prazo**: a coluna "Empresa" da planilha da semana;
- **terminalidade**: o "Responsável terceiro" da pendência;
- **médio prazo**: a empresa da equipe (recurso) da tarefa;
- **vagões**: a empresa das equipes das atividades do vagão.

Linha, pendência ou tarefa sem empresa fica fora quando há recorte. O que **não** segue o recorte, de propósito: o ranking das obras (a comparação com as outras obras só vale com a obra inteira) e o avanço físico do longo prazo (a medição é por serviço, não por empresa). Os quadros avisam quando mostram a obra inteira apesar do filtro.

## "Pavimento": seletor múltiplo

Marque um ou mais pavimentos; sem nenhum marcado, não há recorte. Vale em:

- **terminalidade**: o "Local" (pavimento) da pendência;
- **longo prazo**: os pavimentos do plano, pareados com os da terminalidade pelo nome, sem acento. O planejado na data segue o recorte; o **avanço medido não se divide por pavimento**, porque a medição do longo prazo é por serviço, e o quadro diz isso.

Curto prazo, vagões e médio prazo não têm pavimento na linha e não são recortados por este filtro.

## "Quadros": o que entra na tela e no PDF

Escolhe quais módulos aparecem. Desmarcar um quadro só o esconde (e tira o cartão dele do resumo); os quadros que ficam continuam com os mesmos números. Serve para a reunião que só quer ver dois níveis, ou para um PDF mais curto. Só aparecem na lista os módulos que você pode abrir.

## Os filtros no PDF

A escala, o período e os demais filtros vão para o PDF exatamente como estão na tela, pelo endereço da página de impressão. O cabeçalho mostra a escala e o período; o rodapé de cada folha repete a data de referência e os filtros ativos, para quem lê o PDF saber o recorte.

## "Módulos sem dados nesta obra"

A linha de escopo lista os módulos que você pode abrir mas que não têm nada registrado nesta obra (por exemplo, uma obra que só usa o curto prazo e a terminalidade). Esses módulos não ocupam espaço na página nem no PDF. Para um deles aparecer, basta a aba de origem passar a ter dado: um plano de longo prazo, um vagão, um plano do mês.`,
  },
  {
    id: 'dashboard-quadro-curto-prazo',
    title: 'Quadro do curto prazo: PPC da semana ou do período, ranking, causas e histórico desde a semana 1',
    summary:
      'PPC do período, série (12 semanas no Semanal), média, PPC geral e ranking das obras, causas e Pareto, mais o histórico desde a semana 1.',
    keywords: [
      'ppc da semana',
      'série do ppc',
      'média das 12 semanas',
      'ppc geral',
      'ranking das obras',
      'posição no ranking',
      'causas da semana',
      'pareto das causas',
      'histórico desde a semana 1',
      'ppc por mês',
      'ppc por ano',
      'melhor mês',
      'pior mês',
      'histórico importado',
      'planilha antiga',
    ],
    screen: 'dashboard',
    body: `## O que o quadro do curto prazo mostra

O quadro lê as linhas da planilha da semana (aba 1.3) até o fim do período escolhido e mais nada. Os números são **os mesmos do painel da primeira página do PDF do fechamento**: quem comparar os dois na mesma semana encontra os mesmos valores.

Desde 12/12/2026, as linhas da **ATR ENG** (equipes de escritório) ficam **fora de tudo** neste quadro: PPC da semana e do período, série, PPC geral, ranking, causas, Pareto, empreiteiros do filtro e NCs da FVS. Uma linha da ATR ENG sem Status não deixa a semana em aberto. A obra que só tem linhas da ATR ENG fica sem o quadro do curto prazo.

- **PPC da semana**: compromissos cumpridos (Sim) sobre assumidos na semana analisada. Linha sem Status conta como não cumprida; se houver alguma, o quadro marca a semana "em aberto".
- **PPC do período** (Mensal, Trimestral, Anual, Personalizado): o quadro vira "PPC do mês e dos anteriores" (do trimestre, do ano, do período), com três números, "PPC do mês", "vs anterior" e "Semanas apuradas", e as barras por mês, trimestre ou ano. O PPC é cumpridos ÷ assumidos de todas as semanas apuradas do período, somando as linhas, e não a média dos PPCs semanais; a semana em aberto fica fora e é contada à parte. A comparação é com o período anterior da mesma escala. A frase do topo fica, por exemplo: "Em outubro de 2026 a obra cumpriu 75% do que assumiu (30 de 40 compromissos em 3 semanas apuradas; 1 semana em aberto fica fora), 5 p.p. acima de setembro"; com o período em andamento, "até agora"; com recorte, "o recorte de empreiteiro cumpriu".
- **Série**: no Semanal, as 12 semanas com linha até a analisada, uma barra cada; no Mensal, 12 meses; no Trimestral, 8 trimestres; no Anual, todos os anos; no Personalizado, o agrupamento escolhido em "Agrupar por". Barra hachurada é período só com semana em aberto, fora da média; a faixa âmbar é o período analisado; o tracejado é a média.
- **Média da série**: a média simples dos PPCs dos períodos apurados da série (semana apurada = todas as linhas com Status). Abaixo de 70% o cartão fica âmbar, como na tela Fechamento.
- **PPC geral da obra**: cumpridos ÷ assumidos de todas as semanas apuradas desde o início da obra, somando as linhas e não fazendo a média dos percentuais.
- **Ranking das obras**: todas as obras ativas pelo nome, ordenadas pelo PPC geral até a mesma semana (fora do Semanal, a última semana do período), com a posição desta obra ("2º de 6") e a média das obras. Obra com menos de 4 semanas apuradas fica no fim, "em início", sem posição. De outra obra só aparecem números agregados, nunca linhas, empreiteiros ou justificativas. O ranking **considera sempre a obra inteira**, mesmo com empreiteiro filtrado.
- **Causas na semana**: as causas das linhas com Não na semana analisada, com a posição de cada uma no Pareto da obra. Nas outras escalas, **"Causas do mês"** (do trimestre, do ano, do período): as causas das linhas com Não de todas as semanas do período, inclusive as em aberto, também com a posição no Pareto da obra.
- **Pareto da obra**: as causas de todas as falhas até a semana analisada (fora do Semanal, até o fim do período), da mais frequente para a menos; as que somam 80% ficam em vermelho e as demais se agrupam em "Outras N causas".

- **NCs da FVS** (10/12/2026): embaixo do ranking, "NCs da FVS na semana N: 3 programadas · 2 Sim · 1 Não" (fora do Semanal, "do mês", "do trimestre"…, somando as semanas do período): as linhas levadas pelo painel "NCs da FVS" da planilha, com o Status delas. Linha sem Status conta só em programadas; sem nenhuma, "nenhuma programada". Sai também no PDF da aba 0. Essas linhas continuam no PPC como qualquer outra.

Com o filtro "Empreiteiro", PPC da semana, série, média, PPC geral, causas, Pareto e NCs da FVS passam a contar só as linhas daquelas empresas; o ranking continua da obra inteira, e o quadro diz isso.

## "Histórico desde a semana 1"

Um segundo bloco do mesmo quadro mostra a vida inteira da obra no curto prazo:

- **PPC de cada mês** desde a primeira semana da obra até o mês do fim do período: cumpridos ÷ assumidos das semanas apuradas daquele mês (a semana pertence ao mês da sua segunda-feira). Mês sem semana apurada fica sem valor, não entra como zero.
- **PPC geral por ano**: o mesmo cálculo somando as semanas apuradas de cada ano.
- **Melhor e pior mês**: os meses de maior e menor PPC entre os que têm valor, com o mês e o percentual.

A semana 1 é a definida em Configurações da obra; sem ela, a primeira semana com linha.

## De onde vem o passado

O histórico anterior ao sistema veio das planilhas que a equipe usava e **entra sozinho** no quadro, sem nenhum passo a mais:

- a Blentt teve a planilha importada em 08/10/2026, no go-live do curto prazo;
- Atmos, Tauá, Brizz, Essenza e Mozine tiveram o histórico importado em 28/10/2026, da planilha "Dados compilados".

Linhas importadas com Não e sem causa receberam a causa "Causa não informada", que por isso pode aparecer alta no Pareto de obras com muito histórico: é a planilha antiga, não uma causa real. A semana 1 dessas obras foi gravada para o número da semana no sistema bater com o da planilha.

O que foi preenchido na planilha **depois** da carga não está no sistema: o dashboard mostra o que o sistema tem (seção "Dúvidas comuns do dashboard"). Se uma semana recente aparece hachurada ou sem valor, é porque as linhas dela estão sem Status no sistema, mesmo que a planilha já tenha o apontamento.`,
  },
  {
    id: 'dashboard-quadros-longo-vagoes-medio-terminalidade',
    title: 'Quadros do longo prazo, dos vagões, do médio prazo e da terminalidade',
    summary:
      'Avanço físico e curva S; vagões por status, takt vencido e restrições; tarefas atrasadas, caminho crítico e marcos; pendências e evolução.',
    keywords: [
      'avanço físico',
      'curva s',
      'desvio em p.p.',
      'serviços com maior desvio',
      'sem medição',
      'vagões por status',
      'takt vencido',
      'dívidas abertas',
      'restrições por coluna',
      'restrições vencidas',
      'tarefas atrasadas',
      'caminho crítico',
      'equipes superalocadas',
      'marcos dos próximos 30 dias',
      'próximos marcos da linha de balanço',
      'marco além do prazo',
      'pendências abertas',
      'tempo médio em aberto',
      'evolução das pendências',
      'abertas por responsável',
    ],
    screen: 'dashboard',
    body: `## Longo prazo (aba 1.1)

Lê o plano de longo prazo da obra (o Planejador) e as medições registradas nele.

- **Avanço físico medido**: a última medição registrada até o sábado final do período (no Semanal, o da semana analisada). Medição posterior não entra.
- **Planejado na data**: quanto a obra deveria ter avançado até o sábado, pelos dias-pavimento do plano, supondo avanço linear em cada pavimento de cada serviço. Usa a **linha de base mais recente** do plano; sem linha de base salva, usa o plano vivo e o quadro avisa, porque comparar com um plano já reprogramado esconde o atraso.
- **Desvio**: medido menos planejado, em pontos percentuais (p.p.); negativo é atraso.
- **Curva S**: o planejado como linha contínua ao longo do tempo e cada medição como um ponto, até a data. Fora do Semanal, a data aparece como o sábado final ("31/10") e o período ganha a faixa "Período analisado".
- **Avanço no mês** (ou no trimestre, no ano, no período; fora do Semanal): o medido no fim menos o medido na véspera do período (o domingo antes da segunda-feira inicial), contra o planejado no fim menos o planejado na véspera, em pontos percentuais. Medição feita nesse domingo conta no início; a da segunda-feira já é do período. Sem medição antes do período, o avanço é o próprio medido no fim.
- **Os 5 serviços com maior desvio**: os serviços em que o medido está mais abaixo do planejado na data.
- **Prazo planejado**: o término do plano contra o da linha de base, em dias.

Sem nenhuma medição registrada, o quadro mostra só o planejado na data e o aviso de que não há medição. O filtro "Pavimento" recorta o planejado; o avanço medido não se divide por pavimento (a medição é por serviço) e o filtro "Empreiteiro" não se aplica a este quadro.

## Próximos marcos da Linha de Balanço (desde 16/12/2026)

Na obra com marco na Linha de Balanço, o quadro "Linha de Balanço e legalização" ganha, abaixo do IDP e da legalização, o bloco **"Linha de Balanço: próximos marcos"**: as contas ("6 marcos · 2 cumpridos · 1 atrasado") e até cinco marcos em aberto, do mais cedo, cada um com o dia, o nome, o local ou "Obra inteira", o prazo e a situação ("sem prazo", "dentro do prazo", "N d.u. além do prazo", ou "atrasado N d.u." quando o dia passou sem ser cumprido); depois, "e mais N marcos em aberto" e os cumpridos no período, com a data. Cumprido é o marco medido como "Cumprido" numa medição fechada até a data, ou com a data real. Marco não pesa no avanço, no IDP nem na Curva S. No PDF, ele sai numa folha própria, "Linha de Balanço · próximos marcos", logo depois da folha da Linha de Balanço.

## Vagões (Planejamento de vagão, aberto pela aba 1.1)

Lê os vagões da obra como estavam no sábado final do período: os números deste quadro são o retrato daquele sábado (fora do Semanal, com "em 31/10" ao lado). A exceção é "Restrições resolvidas no mês" (ou no trimestre, no ano, no período), que aparece fora do Semanal e conta as restrições resolvidas entre a segunda-feira inicial e o sábado final.

- **Vagões por status**: quantos estão "Não iniciado", "Em produção", "Com restrição" e "Terminal".
- **Takt vencido**: vagões cujo período acabou até a data sem o vagão ser terminal (o mesmo "Atrasado" da coluna Prazo do Planejamento de vagão).
- **Dívidas abertas**: as dívidas de terminalidade ainda por resolver na data.
- **Progresso dos vagões em produção**: os 3 de maior progresso, com o percentual de cada um.
- **Restrições por coluna**: quantas restrições em "Identificada", "Em tratativa" e "Resolvida", com as **vencidas** (limite de resolução antes da data e ainda não resolvidas) em destaque.

O filtro "Empreiteiro" vale pela empresa das equipes das atividades: só entram os vagões que têm alguma atividade de uma equipe daquelas empresas.

## Médio prazo (aba 1.2)

Lê o **plano vivo do mês** do sábado final do período; se aquele mês não tem plano, o mais recente até ele, e o quadro diz qual ("em 31/10 · plano de outubro"). Atenção ao fim de trimestre: o 3º trimestre de 2026 termina na semana de 28/09, cujo sábado é 03/10, então o quadro lê o plano de outubro.

- **Tarefas**: quantas concluídas (100%), em andamento e não iniciadas.
- **Atrasadas na data**: término previsto antes do sábado final e menos de 100%.
- **Variação contra a linha de base**: a diferença de término entre o plano vivo e a **linha de base congelada mais recente**, em dias úteis; sem linha de base, a variação não aparece.
- **Caminho crítico**: as tarefas sem folga, as mesmas que a aba 1.2 pinta de vermelho.
- **Equipes superalocadas na semana**: equipes cuja carga na última semana do período passa da capacidade cadastrada.
- **Marcos dos próximos 30 dias**: as tarefas de 0 dias (marcos) com data nos 30 dias seguintes ao sábado final.

O filtro "Empreiteiro" vale pela empresa da equipe (recurso) da tarefa; tarefa sem equipe fica fora quando há recorte.

## Terminalidade (aba 3.1)

Lê a lista de pendências da obra até o sábado final do período: pendência observada depois da data não existe ainda, e pendência resolvida depois da data conta como aberta.

- **Abertas, resolvidas e %**: abertas + resolvidas = total até a data; o % é a parte do total já corrigida na data.
- **Tempo médio em aberto**: para as pendências abertas na data, a média de dias entre a observação e o sábado; para as resolvidas, entre a observação e a correção.
- **Abertas por responsável terceiro** e **por pavimento**: as 6 maiores contagens de pendências abertas, com barra proporcional.
- **Por tipo**: uma rosca com as pendências abertas por tipo, até seis fatias e "Outros" para o resto, como na aba 3.1.
- **Evolução**: por semana (12 semanas no Semanal; por mês, trimestre ou ano nas outras escalas), quantas pendências foram abertas e quantas resolvidas, e o saldo de abertas ao fim de cada uma, até o período analisado. O saldo de uma coluna é o ponto de partida da seguinte.
- **No período** (fora do Semanal): os números "Abertas no mês" e "Resolvidas no mês" (ou no trimestre, no ano, no período) e "Em aberto em 31/10 (eram N em …)": as em aberto no sábado final e quantas eram na véspera do período. A conta fecha: em aberto no início + abertas − resolvidas = em aberto no fim. O tempo médio até a correção passa a ser o das pendências resolvidas dentro do período; correção com data anterior à observação conta 0 dia.

Os filtros "Empreiteiro" (Responsável terceiro) e "Pavimento" (Local) recortam tudo neste quadro.`,
  },
  {
    id: 'dashboard-quadros-controles-sst',
    title: 'Dashboard da obra: IDP, restrições, efetivo, produção e SST',
    summary: 'IDP, cards vencidos, efetivo, dias lançados, produção, segurança e checklists.',
    keywords: [
      'quadros novos do dashboard',
      'idp no dashboard',
      'legalização no dashboard',
      'cards vencidos',
      'quadro de restrições no dashboard',
      'restrições por etiqueta',
      'cards por etiqueta',
      'etiqueta mat mo sst método',
      'sem etiqueta',
      'efetivo médio',
      'dias lançados',
      'histograma no dashboard',
      'produtividade no dashboard',
      'produção por homem-dia no dashboard',
      'segurança no dashboard da obra',
      'checklist no dashboard',
      'checklists vencidos hoje',
      'começo atrasado',
      'diário de obra no dashboard',
      'custo no dashboard',
      'orçamento no dashboard',
      'valor agregado',
      'empresas do histograma',
      'funções do histograma',
      'empreiteiros da produtividade',
      'serviços a medir',
      'prazo custo qualidade sst',
      'lista de presença no dashboard',
      'bloqueados no dashboard da obra',
      'marcas à mão no dashboard',
    ],
    screen: 'dashboard',
    body: `## Grupos da página (01/12/2026)

Desde 01/12/2026 os quadros aparecem sob cinco títulos: **Prazo** (1.1 a 1.4), **Custo**, **Controles de obra** (3.2 histograma, 3.3 produtividade e 3.4 Diário de Obra), **Qualidade** (3.1 terminalidade) e **SST** (4.1 e 4.2). A premissa do usuário é que todo dado que existe no sistema apareça nos dashboards; por isso as listas vêm inteiras: na tela, as cinco primeiras linhas e o botão "Ver todas (N)"; no PDF, todas, nas folhas "Listas completas".

## O que entrou em 12/11/2026

A aba 0 ganhou seis quadros, na ordem do menu, cada um com o link "Abrir aba N →" para a tela de origem. Como os demais, só aparecem para quem tem o módulo liberado e quando a obra tem dado dele. Nenhum deles segue os filtros "Empreiteiro" e "Pavimento": mostram a obra inteira, e o quadro avisa quando há recorte.

A regra do período é a mesma: o que é fluxo soma o período escolhido; o que é retrato vale no sábado final (ou hoje, se o período ainda não acabou).

## Linha de Balanço e legalização (aba 1.1)

- **IDP**: o índice de desempenho de prazo da última medição fechada até a data, % físico real ÷ % físico planejado da linha de base, pesado pelo orçamento (sem orçamento, pela duração). 1,00 ou mais é "em dia"; de 0,90 a 0,99, "atenção"; abaixo, "atrasado". O quadro mostra também o real × planejado, a linha de base e a medição usada. Sem linha de base manual não há IDP (22/12/2026). Desde 12/12/2026, um cartão ao lado traz o **IDP sobre o previsto** (o mesmo real ÷ o previsto pelo cronograma atual), em cor neutra: o IDP que dá a cor continua sendo o da linha de base. Este quadro não mostra reais; os valores ficam no quadro Custo (desde 01/12/2026).
- **Duração da linha de base** e **Duração do planejamento** (desde 02/12/2026, os mesmos cartões da aba 1.1): em meses corridos, com uma casa (dias corridos ÷ 30,4375), a linha de base com o nome e as datas, e o planejamento com a diferença ("+1,2 mês vs linha de base"). A linha de base é a mesma do IDP (a de referência, com cadeado); sem ela, o cartão diz "sem linha de base manual". Aparecem mesmo sem medição fechada. No PDF saem numa linha, no lugar da legenda do IDP, e o subtítulo do quadro traz "planejamento N meses (…)".
- **Gantt de legalização**: marcos concluídos sobre o total, tarefas atrasadas na data, a entrega prevista contra a contratual e o próximo marco.
- Quem vê: quem tem o longo prazo. O quadro aparece se a obra tem Linha de Balanço **ou** Gantt de legalização.

## Quadro de Restrições (aba 1.4)

Retrato dos cards do Kanban na data: em aberto (A fazer, Fazendo e Pausado, porque o prazo não para na pausa), **vencidos** (passaram da entrega sem concluir), **começo atrasado** (ainda em A fazer depois do "começar até") e, somados no período, concluídos, criados e cancelados. Ao lado, os cinco responsáveis com mais cards em aberto.

Desde 01/12/2026 toda restrição tem uma **etiqueta** (MAT = material, MO = mão de obra, SST = segurança do trabalho, ou Método), e o quadro ganhou o bloco **"Em aberto por etiqueta"**: quantos cards em aberto há em cada etiqueta e, entre parênteses, quantos deles estão vencidos. As quatro etiquetas aparecem sempre, mesmo com zero; **"Sem etiqueta"** aparece só quando há card em aberto criado antes de a etiqueta ser obrigatória (alguém precisa abrir o card e escolher uma). A etiqueta contada é a atual do card. Na tela as etiquetas saem em barras; no PDF, numa linha acima dos responsáveis.

## Histograma (aba 3.2)

Efetivo médio por dia útil lançado, pico, parcela de empreiteiros nos homens-dia e **dias lançados**: os dias úteis com lançamento sobre os dias úteis do período até ontem (segunda a sexta, sem feriado nacional; o dia de hoje ainda pode ser lançado e não conta como falta). 90% ou mais sai em verde, de 70% a 89% em âmbar, abaixo em vermelho, e o quadro lista os dias que faltaram. Mostra também o efetivo médio por semana (ou por mês, em períodos longos) e as cinco maiores equipes.

Desde 01/12/2026, também as tabelas **Empresas** e **Funções** com todas do período: homens-dia, dias presentes, média nos dias presentes, pico e, nas empresas, próprio (ATR/Takt) ou empreiteiro; e as **observações** lançadas (falta, atestado, day off).

## Lista de presença (aba 3.2, desde 03/12/2026)

Quadro próprio, "3.2 · Lista de presença", logo depois do histograma, só para quem tem o histograma (os nomes só aparecem para essas pessoas). Conta as listas **copiadas** para o grupo no período, por turno: vale a última cópia de cada lista (lista corrigida conta uma vez) e rascunho nunca copiado fica fora das contas, citado em "Rascunhos não copiados". Mostra os **dias úteis com lista** (mesma regra e cores dos dias lançados, com os dias sem lista), os **presentes por dia** (a lista da manhã ou, sem ela, a da tarde) com média e pico, e as marcas ✅ liberado, ⭕ com ressalva, ❌ bloqueado ou sem cadastro e 🟡 falta integração, em pessoas-dia. As tabelas trazem tudo: presentes e marcas por dia e por empresa; **quem trabalhou bloqueado** (❌ ou 🟡 em qualquer lista copiada, com os dias e o motivo); as **marcas trocadas à mão** pelo almoxarife (de qual marca para qual, motivo e quem marcou; "liberou" é o caso que manda e-mail à SST) e quantas cada um trocou; as **listas vistas no grupo** do WhatsApp (com código = geradas pelo módulo, sem código = digitadas à mão) com as **pessoas a conferir**; e os e-mails à SST. "Abrir aba 3.2 →" leva direto à visão "Lista de presença".

## Produtividade (aba 3.3)

Lançamentos e homens-dia do período, a parcela com produção medida (o resto está "a medir", que não é zero) e os dias lançados (mesma regra do histograma). Desde 01/12/2026: **todos** os serviços medidos (quantidade, unidade, lançamentos medidos, homens-dia, produção por homem-dia e o melhor e o pior lançamento), homens-dia de **profissionais × ajudantes**, a tabela de **empreiteiros** (lançamentos, medidos, homens-dia, serviços), os **serviços a medir** e as observações.

## Diário de Obra (aba 3.4, desde 01/12/2026)

Diários do período: enviados ao Sienge, rascunhos e recusados pelo Sienge (rascunho com a última tentativa recusada); dias úteis com diário sobre os esperados (mesma regra e cores dos dias lançados do histograma, com os dias que faltaram); último diário e último enviado; clima por dia (o pior entre os turnos: Aberto, Chuva leve, Chuva forte, Impraticável; diário sem turno não conta), turnos trabalhados, chuva acumulada em mm, atividades (quantas vieram do curto prazo), ocorrências por tipo, equipamentos por situação e por tipo (quantidade × dias) e fotos, com quantas ainda não foram ao Sienge. A mão de obra do diário é o histograma, que tem quadro próprio. Faixa "Mão de obra no Sienge" (14/12/2026): ver dashboard-duvidas-comuns. Desde 20/12/2026, "Responsáveis: …" (quem recebe hoje o lembrete das 10h e das 15h) ou o aviso "Sem responsável": ver diario-responsaveis-lembrete.

## Custo (visão Custos da aba 1.1, desde 01/12/2026)

O orçamento apropriado nos pacotes da Linha de Balanço: % físico real × planejado da linha de base na última medição fechada (no peso vigente: custo, ou duração na obra sem orçamento apropriado; "sem linha de base" quando falta a manual), % do orçamento apropriado aos pacotes, pacotes com custo, itens do orçamento sem pacote, medição usada e se a obra está ligada ao Sienge. Em reais (orçamento carregado, apropriado, sem pacote e, quando houver, **valor agregado** = orçamento × % real, **valor planejado** = orçamento × % planejado e o desvio) só para quem não é do papel consulta, como na visão Custos. O valor agregado só aparece com orçamento apropriado aos pacotes (desde 22/12/2026, também parcial: o pacote sem orçamento próprio pesa só o indireto). "Abrir aba 1.1 →" leva direto à visão Custos.

## Segurança do trabalho (aba 4.1)

O mesmo quadro do Dashboard geral, para esta obra: apontamentos feitos e finalizados no período, tempo médio para resolver, em aberto no sábado final, abertos há mais de 7 dias, e os feitos por consequência e por tipo.

Desde 09/12/2026, embaixo da barra "Por consequência", dois cartões do **risco de morte** (consequência "Morte"), com os números do Dashboard geral para esta obra: **Risco de morte em aberto** (no sábado final; embaixo, há quantos dias espera o mais antigo) e **Risco de morte: dias para resolver** (média dos finalizados no período; "—" sem nenhum). Saem também no PDF. Podem diferir do cartão da aba 4.1, que conta até hoje e segue os filtros daquela tela.

## Checklist de equipamentos (aba 4.2)

Equipamentos ativos, checklists em dia sobre os devidos **hoje** (o diário de hoje, o semanal desta semana e o mensal deste mês) e a lista dos vencidos. Os vencidos são sempre os de hoje, mesmo olhando um período antigo; inspeções e não conformidades são as do período. Desde 09/12/2026 (pedido da equipe de SST), na tela "N vencidos hoje" abre a aba 4.2 em Checklists de hoje e cada item de "Vencidos hoje" abre o preenchimento daquele checklist; no PDF é só texto.`,
  },
  {
    id: 'dashboard-suprimentos-da-obra',
    title: 'Quadro Suprimentos da obra: o cronograma de suprimentos desta obra na aba 0',
    summary:
      'Contratações da obra por situação, as próximas com o começar até e as atividades do macrofluxo padrão que faltam; retrato de hoje.',
    keywords: [
      'suprimentos da obra',
      'suprimentos no dashboard da obra',
      'contratações da obra',
      'contratações atrasadas da obra',
      'próximas contratações',
      'começar até no dashboard',
      'macrofluxo padrão no dashboard',
      'atividades faltando na linha de balanço',
      'cronograma de suprimentos da obra',
      'folha suprimentos da obra',
    ],
    screen: 'dashboard',
    body: `## O que é (desde 15/12/2026)

O quadro **"Suprimentos da obra"** fica no grupo Prazo, depois do Quadro de Restrições, e mostra o cronograma de suprimentos só desta obra. Os números são os da aba **Suprimentos** do Dashboard geral filtrada nesta obra, com a mesma conta e o mesmo recorte: material e equipamento, sem as contratações cujo serviço já começou. O que ficou fora (serviço já iniciado, mão de obra) é dito na descrição do quadro. O "cotar junto" compara várias obras e por isso fica só na aba do geral.

## O que ele mostra

- **Contratações por situação**: **Atrasadas** (o "começar até" já passou), **Começar em até 30 dias**, **Próximos 90 dias** (de 31 a 90), **Programadas** (mais adiante), **Em andamento** (com a etapa dentro do prazo), **Contratadas** (contratada ou entregue) e **Sem data** (falta a atividade na Linha de Balanço). Atrasada sai em vermelho e a de até 30 dias em amarelo.
- **Próximas contratações**: as atrasadas e as de até 30 dias primeiro, depois as mais adiante, com o "começar até", o insumo (etiqueta MAT ou EQP e a frente), a situação (há ou em quantos dias), a data de necessidade e a etapa registrada pelo Suprimentos, com o responsável e a próxima ação. Na tela, as 5 primeiras e "Ver todas".
- **Macrofluxo padrão na Linha de Balanço**: quantas atividades do macrofluxo padrão faltam na Linha de Balanço da obra (sem serviço ligado ou sem bloco lançado), pelo nome, e quantas contratações ficam sem data por isso. É o mesmo aviso "Faltam atividades do macrofluxo padrão" da aba 1.1. Se a Linha de Balanço não tem calendário gravado, o quadro avisa que a conta usa segunda a sexta, sem feriados.

O cabeçalho do quadro resume: atrasadas, em até 30 dias e atividades faltando. O link "Abrir Suprimentos →" leva à aba Suprimentos do Dashboard geral já filtrada nesta obra; quem não tem o módulo Suprimentos vê "Abrir aba 1.1 →", para a Linha de Balanço. Também há o link "Abrir a Linha de Balanço (aba 1.1) →".

## Retrato de hoje

O começar até sai da Linha de Balanço lida na hora, então o quadro é o **retrato de hoje**: não segue o período, a escala, nem os filtros "Empreiteiro" e "Pavimento", e não entra em "Quadros" nem em "Módulos sem dados nesta obra". Para ver a data de um período antigo, não há histórico: o cronograma é sempre o de agora.

## Quem vê

Aparece para quem tem o módulo **Suprimentos** ou o **Longo prazo** liberado, na obra que está no cronograma de suprimentos (com ao menos um serviço ligado ao macrofluxo padrão). Obra sem nenhum serviço ligado não mostra o quadro. Se a leitura falhar, só ele fica "indisponível". Aqui nada se edita: o registro da contratação é feito na aba Suprimentos do geral, e a ligação dos serviços, na Linha de Balanço ou em Configurações › Macrofluxo padrão.

## No PDF

O quadro tem folha própria, **"Suprimentos da obra"**, logo depois da folha da Linha de Balanço e do Quadro de Restrições, com as 10 primeiras linhas de cada lista. Passando disso, as listas inteiras saem nas folhas **"Suprimentos da obra · listas completas"**.`,
  },
  {
    id: 'dashboard-pdf',
    title: 'Gerar o PDF do dashboard: aba nova, Salvar como PDF e as folhas',
    summary:
      'O botão Gerar PDF abre a impressão numa aba nova com os filtros; A4 paisagem, folha 1 com resumo e curto prazo, uma folha por módulo.',
    keywords: [
      'pdf do dashboard',
      'gerar pdf',
      'salvar como pdf',
      'imprimir o dashboard',
      'folhas do pdf',
      'a4 paisagem',
      'cabeçalho do pdf',
      'rodapé do pdf',
      'quem gerou',
      'folha n de m',
      'pdf de uma semana antiga',
      'pdf no celular',
      'logos atr e takt',
    ],
    screen: 'dashboard',
    body: `## Passo a passo

1. Ajuste os filtros na tela: "Escala", "Período", "Empreiteiro", "Pavimento" e "Quadros". O PDF sai exatamente com eles.
2. Clique em **"Gerar PDF"**, no cabeçalho da aba. A página de impressão abre **numa aba nova** do navegador, com os filtros no endereço, como os PDFs do curto prazo e da terminalidade.
3. A página espera os dados dos quadros chegarem e chama sozinha o diálogo de impressão do navegador. Nele, escolha **"Salvar como PDF"** e confira que a orientação está em paisagem; o título da página vira o nome do arquivo.
4. Se o diálogo não abrir, use o botão de imprimir no topo da aba nova.

É preciso estar logado: a página respeita o acesso da pessoa às obras e aos módulos, então o PDF traz só os quadros que ela veria na tela. O PDF sai pelo computador; no celular a aba 0 funciona, mas a impressão não.

## O que sai

- **Papel**: A4 paisagem, cores fixas (é papel), cada seção numa folha.
- **Cabeçalho**, igual ao do PDF do fechamento: os logos da ATR e da Takt, o título "DASHBOARD DA OBRA <NOME DA OBRA>", a escala e o período (no Semanal, a semana analisada) e a semana atual.
- **Folha 1**: a frase de resumo, os cartões e o quadro do curto prazo (a série ou o PPC do período com as barras, a nota do ranking, o Pareto da obra e o histórico desde a semana 1). As causas da semana ou do período ficam só na tela.
- **Depois, uma folha por módulo presente**: longo prazo e vagões juntos numa folha; "Linha de Balanço, legalização e Quadro de Restrições" (com o Custo, desde 01/12/2026); desde 16/12/2026, na obra com marco, "Linha de Balanço · próximos marcos"; médio prazo; terminalidade; "Controles de obra e SST", com o histograma, a produtividade, a segurança e o checklist de equipamentos; desde 15/12/2026, a folha "Suprimentos da obra" (com as folhas "Suprimentos da obra · listas completas" quando as listas passam de 10 linhas); e, desde 01/12/2026, a folha "Diário de Obra" e as folhas "Listas completas" (todas as empresas, funções, serviços, empreiteiros e serviços a medir, em duas colunas, com "(continuação)" quando não cabem numa folha). Desde 03/12/2026, para quem tem o histograma, a folha "Lista de presença" (o resumo, os últimos dias com lista e as maiores empresas) e as folhas "Lista de presença · listas completas", com todas as tabelas do quadro numa coluna larga; motivo ou nome longo continua na linha de baixo, sem corte. Módulo sem dado, sem permissão ou desmarcado em "Quadros" não gera folha.
- **Rodapé** de cada folha: a data de referência ("Dados até sáb dd/mm"), os filtros ativos, quem gerou e quando, e "Folha N de M".

Um quadro cujo dado não chegou a tempo sai como "indisponível" naquela folha, e o resto do PDF sai normalmente; gere de novo em instantes.

## PDF de uma semana ou de um mês antigo

Escolha a escala e o período antes de gerar. Como tudo conta até o sábado final do período, o PDF daquele período sai com os mesmos números hoje ou daqui a meses, exceto pelo que for lançado no sistema com data retroativa (uma linha nova naquela semana, uma pendência com observação antiga). O rodapé registra a data de referência e quando o PDF foi gerado, para os dois casos ficarem distinguíveis.`,
  },
  {
    id: 'dashboard-duvidas-comuns',
    title: 'Dúvidas comuns do dashboard: módulo que não aparece, número diferente da aba, dados antigos, indisponível',
    summary:
      'Por que um módulo não aparece, por que o número difere da aba de origem, o que a planilha antiga tem que o sistema não tem, e o que é indisponível.',
    keywords: [
      'módulo não aparece',
      'por que não aparece',
      'módulos sem dados',
      'número diferente da aba',
      'não bate com a aba',
      'dados antigos da planilha',
      'dados compilados',
      'quadro indisponível',
      'indisponível',
      'não consigo editar no dashboard',
      'consulta vê o dashboard',
      'celular',
      'sem linha de base',
      'semana em aberto',
      'onde foi parar a semana analisada',
      'ppc do mês',
      'diferente do dashboard geral',
      'mão de obra no sienge',
      'efetivo na lista × efetivo no sienge',
      'coringa no dashboard',
      'empresas de fora do sienge',
      'empresas sem ligação no dashboard',
    ],
    screen: 'dashboard',
    body: `## "O Sienge recebeu toda a mão de obra do diário?" (desde 14/12/2026)

No quadro 3.4 (Diário de Obra), a faixa **"Mão de obra no Sienge"** responde: nos diários **enviados** do período, as pessoas da lista de presença no envio × as que foram ao Sienge (por ligação, nome igual ou coringa), com o % (verde = todas; âmbar = alguém ficou de fora), quantas foram **no coringa** e quantas ficaram **de fora**, em pessoas·dia; as tabelas **"De fora do Sienge"** e **"No coringa"** com todas as empresas; e o cartão **"Empresas sem ligação"**, as empresas da lista da obra sem ligação com o Sienge **hoje** (últimos 30 dias; o coringa não conta como ligação), em âmbar quando há alguma. Só entram os diários enviados **desde 14/12/2026**: antes, o envio não guardava a mão de obra. Sem nada disso no período, a faixa não aparece. No PDF, a folha "Diário de Obra" traz os números e até 4 empresas; o resto vai para "Listas completas". Motivo: no Blentt, de 02 a 14/12/2026, os diários saíram com 18 a 25 pessoas a menos que a lista.

## "Onde foi parar a Semana analisada?"

Em 04/11/2026 ela virou dois seletores, "Escala" e "Período". Na escala **Semanal**, que é a que a aba abre, o "Período" é a mesma lista de semanas de antes, numerada como na planilha; os links antigos continuam abrindo nessa semana. As outras escalas (Mensal, Trimestral, Anual e Personalizado) mostram a obra num mês, trimestre, ano ou intervalo inteiro.

## "Por que um módulo não aparece no meu dashboard?"

Dois motivos possíveis, e a tela diz qual é:

- **Você não pode abrir o módulo.** Longo prazo, vagões, médio prazo, curto prazo e terminalidade vêm da classe de usuário: o admin marca o módulo na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua; curto prazo e terminalidade deixaram de ser abertos a todos em 08/11/2026. Módulo que você não pode abrir não aparece nem é citado. Peça ao admin uma classe com o módulo.
- **O módulo não tem dado nesta obra.** A linha "Módulos sem dados nesta obra: …", abaixo dos filtros, lista esses. Uma obra que só usa o curto prazo e a terminalidade mostra só esses dois quadros. Para o módulo aparecer, basta a aba de origem passar a ter dado.

Um terceiro caso é o filtro "Quadros" com o módulo desmarcado: marque de novo.

## "Por que o número do dashboard é diferente do que a aba mostra?"

Quase sempre pela **data de referência**: o dashboard conta até o sábado final do período, e a aba de origem mostra o estado de agora. Fora da escala semanal, confira também o período: o PPC do mês é o do mês inteiro, não o da última semana.

- Terminalidade: uma pendência resolvida nesta semana continua aberta no dashboard de uma semana anterior. A aba 3.1 mostra o total de hoje.
- Longo prazo: uma medição lançada depois do sábado não entra; a aba 1.1 mostra a medição mais recente.
- Curto prazo: a tela Fechamento da aba 1.3 conta também as semanas posteriores à analisada na série e no Pareto; o dashboard (e o painel do PDF do fechamento) não.
- Médio prazo: "atrasada" no dashboard é término previsto antes do sábado final do período; a aba 1.2 compara com hoje.

Outros motivos: um filtro de "Empreiteiro" ou "Pavimento" ativo (o rodapé e os quadros avisam), ou a aba de origem com um filtro próprio que o dashboard não tem. O ranking das obras e o avanço físico nunca seguem o recorte.

Confira primeiro a linha "Dados até sáb dd/mm" e os filtros; depois abra a aba de origem pelo "Abrir aba N →" com a mesma semana.

## "Por que o PPC do mês não é a média das semanas?"

Porque o PPC de um período é cumpridos ÷ assumidos de todas as semanas apuradas dele, somando as linhas, o mesmo cálculo do PPC geral: uma semana com 10 compromissos não pesa o mesmo que uma com 90. Já a linha da média na série continua sendo a média simples dos períodos mostrados. Período com a semana atual aparece como "parcial", e a semana em aberto fica fora do PPC.

## "O número é diferente do Dashboard geral"

No mesmo período e na mesma escala, os números da obra são os mesmos nas duas telas. Clique na obra pela tabela do Dashboard geral para abrir a aba 0 no mesmo período. Diferenças vêm dos filtros "Empreiteiro" e "Pavimento", que só existem na aba 0, e da posição: o ranking da aba 0 ordena todas as obras ativas pelo PPC geral, e o Dashboard geral ordena as obras escolhidas pelo PPC do período.

## "A planilha tem mais semanas do que o dashboard"

O histórico do curto prazo que estava nas planilhas foi importado para o sistema: a Blentt em 08/10/2026 e Atmos, Tauá, Brizz, Essenza e Mozine em 28/10/2026 (planilha "Dados compilados"). O que a equipe preencheu **na planilha depois dessas datas** não está no sistema. O dashboard mostra o que está no sistema: uma semana recente pode aparecer hachurada (em aberto) ou sem linha porque o apontamento ficou só na planilha.

A saída é apontar no sistema (aba 1.3) ou pedir uma nova rodada de importação, que só acrescenta o que é novo. Enquanto a obra lançar nos dois lugares, os números divergem.

## "O quadro diz indisponível"

O dado daquele módulo não chegou: o servidor não respondeu a tempo ou a leitura falhou. Só aquele quadro fica assim; os outros continuam certos. Recarregue a página ou gere o PDF de novo em instantes. Se persistir num módulo só, a aba de origem dele mostra a mesma falha.

## "Por que a semana aparece hachurada ou sem média?"

Semana com alguma linha sem Status é semana **em aberto**: entra na série hachurada, mas fica fora da média e do PPC geral até ser apurada. Aponte o Sim ou o Não das linhas que faltam na aba 1.3.

## "O avanço físico mostra só o planejado"

A obra não tem medição registrada no plano de longo prazo até a data. Registre uma medição na aba 1.1 (Planejador, "Nova medição"); o dashboard passa a mostrar o medido e o desvio. Se o quadro avisa que compara com o plano vivo, é porque não há linha de base salva: salve uma na aba 1.1 para o planejado deixar de acompanhar as reprogramações.

## "Não consigo editar nada aqui"

Certo: o dashboard só lê. Use "Abrir aba N →" para ir à aba de origem e editar lá. Quem só tem o papel "Consulta" vê o dashboard inteiro e gera o PDF, como nas outras abas.

## No celular

A aba 0 aparece na faixa de abas sob o cabeçalho, e os quadros ficam em uma coluna. Os filtros funcionam; o PDF sai pelo computador.`,
  },
];
