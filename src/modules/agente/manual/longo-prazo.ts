import type { ManualSection } from './types';

/** Manual da aba 1.1, Cronograma de longo prazo (29/10/2026): as duas visões (Planejador e "Vagões"), o
 * cadastro de serviços, o gráfico, linhas de base e medições, a geração de vagões e a curva de avanço
 * (o módulo de restrições saiu em 10/11/2026: virou o Quadro de Restrições, aba 1.4). Escrito a partir do código dos componentes; quando o
 * tour ou a documentação divergiam, valeu o código. Em 04/11/2026 entraram a Linha de Balanço, os
 * fluxos de serviços, as medições e o Gantt de legalização; em 11/11/2026, o IDP e a visão Custos; em 25/11/2026,
 * mover e editar o pacote (pedido do Jorge Lucas, Atmos) e o histórico da Linha de Balanço. */
export const sections: ManualSection[] = [
  {
    id: 'longo-prazo-visao-geral',
    title: 'Aba 1.1 · Cronograma de longo prazo: as visões, o botão Planejamento de vagão, quem edita e como o plano é salvo',
    summary:
      'As visões da aba 1.1 (antiga aba 1), o botão "Planejamento de vagão", permissões, salvamento automático do Planejador, trava de revisão, exportar e importar.',
    keywords: [
      'longo prazo',
      'cronograma de longo prazo',
      'aba 1',
      'aba 1.1',
      '1.1',
      'planejador',
      'visões da aba 1',
      'visões da aba 1.1',
      'planejamento de vagão',
      'botão planejamento de vagão',
      'onde fica o planejamento de vagão',
      'somente leitura',
      'salvando',
      'não salvo',
      'outra pessoa salvou',
      'recarregar o plano',
      'exportar',
      'importar',
      'plp.json',
      'ferramenta antiga',
      'módulo em desenvolvimento',
    ],
    screen: 'longo-prazo',
    body: `## Para que serve
A aba 1.1, "Cronograma de longo prazo" (aba 1 até 12/11/2026), é a primeira do grupo "1 · Prazo" e o macro da obra: a sequência de serviços por pavimento e o que deriva dela (datas, prazo, equipes, avanço).

É também por ela que se chega ao **Planejamento de vagão**: o botão **"Planejamento de vagão"**, dentro da aba, abre a tela dos vagões (períodos de takt, atividades, terminalidade e liberações), que desde 12/11/2026 não tem mais item nem número no menu lateral. O botão só aparece para quem tem o módulo Vagões.

Ela tem seis visões, alternadas pelo seletor no cabeçalho (desde 04/11/2026):
- **"Linha de Balanço"** (padrão): o cronograma de longo prazo no estilo do Prevision, uma atividade por serviço × local, com o que já foi medido. Os blocos nascem do lançamento de um fluxo de serviços; arrastar um bloco empurra as sucessoras. Veja a seção "Linha de Balanço".
- **"Fluxos de serviços"**: o molde da empresa (o "macrofluxo" do Prevision) com a sequência de serviços, a duração por local e as dependências, pronto para lançar em qualquer obra. Veja "Fluxos de serviços" e "Lançar um fluxo".
- **"Medições"**: rodadas com data em que se lança o acumulado realizado de cada bloco, com foto de cada avanço. Veja "Medições".
- **"Gantt de legalização"**: os 12 meses até a entrega da obra, com o caminho crítico da obra e a legalização por órgão até as chaves, no mesmo cronograma do médio prazo (tabela e Gantt do Project). Um por obra. Veja "Gantt de legalização".
- **"Vagões"** (antes "Vagões e restrições"): as atividades dos vagões em Linha de Balanço, só para leitura, mais a curva de avanço acumulado e as linhas de base da obra. O módulo de restrições que ficava aqui virou o "Quadro de Restrições", aba 1.4 (antes "Lista de pendência"). Para mudar datas, serviços ou pavimentos, edite o Planejador e gere os vagões de novo. Obras que nunca geraram vagões pelo plano mostram ali o que veio do Prevision.
- **"Planejador"**: a ferramenta anterior, um fluxograma de serviços por pavimento que se expande em Linha de Balanço, com linhas de base, medições e alocação de equipes. Ainda é o Planejador que responde pelas atividades dos vagões: "Gerar vagões" transforma cada serviço × pavimento em atividades de vagão (no Planejamento de vagão, aberto pelo botão desta aba). O plano dele pode ser levado para a Linha de Balanço nova por "Importar do Planejador".

As seções abaixo sobre salvamento, exportar e importar valem para o Planejador; a Linha de Balanço, os fluxos e as medições gravam cada alteração na hora, sem botão de salvar (as medições têm "Salvar medição", que fecha a rodada). O Gantt de legalização grava como o médio prazo: cada alteração é salva sozinha (17/11/2026).

O "?" ao lado da descrição ("Como funciona") explica como as visões se encaixam.

## Quem vê e quem edita
- É um módulo liberado pela classe de usuário: a aba só aparece para administradores, para quem desenvolve o sistema e para quem tem o módulo "Longo prazo" numa das suas classes (Configurações → Classes de usuário). Quem não tem acesso é levado ao Dashboard da obra (aba 0); se a aba não aparece no menu, peça ao administrador uma classe que a inclua.
- Perfil de consulta vê tudo e não altera nada: o Planejador avisa "Seu perfil é de consulta: o plano aparece aqui, mas não pode ser alterado" e mostra só "Linhas de base", "Medições", "Pavimentos" e "Exportar".
- Planejador, gestor e admin veem também "Novo serviço", "Recalcular", "Gerar vagões" e "Importar", e podem definir linhas de base da obra.

## Salvamento automático
O plano é salvo sozinho cerca de um segundo depois de cada alteração; não há botão "Salvar" para o plano inteiro. O texto no canto superior direito diz a situação: "Ainda não salvo" (obra sem plano), "Salvo em <data e hora>", "Alterações não salvas…", "Salvando…", "Salvo", "Não salvo" ou "Somente leitura". Fechar a aba do navegador com alteração pendente faz o navegador perguntar antes.

- **"Não salvo"** com "Sem conexão com o servidor. As alterações continuam nesta tela; tente salvar de novo": clique em "Tentar salvar de novo".
- **"Somente leitura"** com "Outra pessoa salvou este planejamento enquanto você editava. Recarregue para ver a versão atual antes de continuar": é a trava de revisão: uma gravação só é aceita se ninguém salvou depois que você abriu o plano, para um não sobrescrever o outro em silêncio. A tela trava até você clicar em "Recarregar o plano", e as suas alterações não gravadas são descartadas no recarregamento. Para guardá-las, clique em "Exportar" antes: o arquivo sai com o que está na sua tela.
- Mensagem pedindo para "aplicar a migração": o banco ainda não está preparado; avise o administrador.

## Exportar e importar
- **"Exportar"** baixa um arquivo .plp.json com o plano inteiro: serviços, pavimentos, linhas de base do plano e medições. Serve de cópia de segurança ou para levar o plano a outra obra; fica desabilitado com o plano vazio.
- **"Importar"** carrega um arquivo exportado aqui ou o .plp.json da ferramenta "Planejamento de Longo Prazo" do antigo App-ATR. Se o plano atual já tem serviços, a tela pergunta "Substituir o plano atual?" dizendo quantos serviços há em cada lado; a importação substitui tudo, inclusive pavimentos, linhas de base e medições — exporte antes, se quiser guardar o atual. Ao terminar, um aviso diz quantos serviços, linhas de base e medições entraram; arquivo inválido mostra "Arquivo não importado:" com o motivo.`,
  },
  {
    id: 'longo-prazo-planejador-servico',
    title: 'Planejador: cadastrar um serviço (pavimentos, duração, ritmo, predecessoras, equipes, unidade)',
    summary: 'Cadastro de serviço do Planejador: predecessoras, ritmo, datas, Recalcular, duplicar, excluir e erros de validação.',
    keywords: [
      'novo serviço',
      'editar serviço',
      'predecessora',
      'cruzamento automático',
      'espera',
      'ritmo',
      'duração por pavimento',
      'pavimento inicial',
      'data mínima',
      'equipes',
      'unidade de medição',
      'total previsto',
      'duplicar',
      'recalcular',
      'exemplo de edifício',
    ],
    screen: 'longo-prazo',
    body: `## Abrir o cadastro
"Novo serviço" abre o cadastro em branco; clicar num cartão do fluxograma, numa linha do "Resumo dos serviços" ou num nome da legenda abre o mesmo cadastro para editar. O serviço novo vem com início na próxima segunda-feira, 7 dias por pavimento, ritmo 7 e a faixa do pavimento 1 ao topo. Com o plano vazio, o aviso oferece "comece por um exemplo de edifício": seis serviços típicos (de Estrutura a Acabamentos) já encadeados por predecessoras, para ajustar.

## Campos
- **"Nome"** e **"Cor"** (oito cores prontas ou "Cor personalizada"); a cor identifica o serviço em todos os gráficos.
- **"Pavimento inicial"** e **"Pavimento final"**: a faixa contínua que o serviço percorre (nomes do painel "Pavimentos").
- **"Predecessoras"**: escolha em "Selecionar serviço…" e clique em "Adicionar". Para cada uma:
  - "Referência" = "Cruzamento automático": em cada pavimento em comum, este serviço só entra depois que a predecessora sai dali; sem pavimento em comum, vale o término da predecessora inteira.
  - "Referência" = "Após o pavimento X": este serviço começa no seu primeiro pavimento depois que a predecessora termina o pavimento X.
  - "Espera (dias)": dias entre o fim da predecessora e o início deste; negativa é antecipação.
  - "Libera o início a partir de dd/mm/aaaa" diz o que cada vínculo impõe. Serviços que já dependem deste não aparecem, para não formar ciclo.
- **"Data de início — <pavimento inicial>"**. Com predecessoras aparece "Mínimo pelas predecessoras e pelo ritmo: dd/mm — você pode adiar, nunca antecipar" e o botão "Usar a data mínima". Mexer nas predecessoras, na faixa, na duração ou no ritmo empurra o início para o mínimo, mas nunca o puxa para trás: a folga dada à mão fica.
- **"Duração por pavimento (dias corridos)"**: de 1 a 3650; o macro não usa calendário de dias úteis.
- **"Ritmo / intervalo entre pavimentos (dias)"**: dias entre o início de um pavimento e o do seguinte; 0 = todos começam juntos. Ritmo mais rápido que o da predecessora gera o aviso "Ritmo mais rápido que X: o início foi ajustado para os dois não se cruzarem no último pavimento em comum".
- **"Durações por pavimento"** → "Personalizar por pavimento": duração própria em alguns pavimentos; em branco usa a padrão.
- **"Equipes"**: nome e pessoas trabalhando ao mesmo tempo (1 a 1000); Enter adiciona e repetir o nome atualiza a quantidade. Alimentam a "Alocação de equipes" e, ao gerar vagões, a equipe da atividade quando o nome coincide com uma equipe da obra.
- **"Unidade de medição"**: "%", "apartamento", "m²", "m", "unidade" ou "Outra unidade…". Fora de %, informe o "Total previsto" (maior que zero). Só serviços com unidade entram nas medições, e depois da primeira ela fica "Travada: este serviço já tem medição registrada".
- **"Observações"**: texto livre.

O rodapé mostra ao vivo "Início … → término … · N dias · N pavimentos"; o término é o último dia trabalhado.

## Botões
"Salvar" grava; "Cancelar" fecha sem gravar. Num serviço já salvo há também "Duplicar" (cria "<nome> (cópia)" e já abre para editar) e "Excluir", que confirma e avisa que as medições dele também saem; quem dependia dele perde só o vínculo e mantém as datas.

## Erros comuns ao salvar
"Informe o nome do serviço", "Informe a data de início", "Duração por pavimento: use um número inteiro de 1 a 3650 dias" (o ritmo aceita de 0 a 3650), "Informe o total previsto em <unidade> (maior que zero)" e "O início não pode ser antes de dd/mm/aaaa, o mínimo pelas predecessoras e pelo ritmo" — neste caso, adie a data ou clique em "Usar a data mínima".

## "Recalcular"
Ao editar, as predecessoras só empurram as datas para a frente. "Recalcular" puxa cada serviço com predecessora para a data mínima, tirando as folgas dadas à mão; serviço sem predecessora não muda. Fica desabilitado enquanto nenhum serviço tem predecessora. Limites do plano: 400 serviços e 200 pavimentos.`,
  },
  {
    id: 'longo-prazo-planejador-grafico',
    title: 'Planejador: fluxograma, Linha de Balanço, indicadores, resumo, alocação de equipes e pavimentos',
    summary:
      'Fluxograma e Linha de Balanço do Planejador (arrastar, zoom, ocultar), indicadores, Resumo, Alocação de equipes e Pavimentos.',
    keywords: [
      'fluxograma',
      'linha de balanço',
      'expandir em linha de balanço',
      'recolher em fluxograma',
      'arrastar',
      'reprogramar',
      'zoom',
      'ocultar do gráfico',
      'resumo dos serviços',
      'alocação de equipes',
      'pavimentos',
      'nomes dos pavimentos',
      'usar os locais da obra',
      'prazo planejado',
      'indicadores',
    ],
    screen: 'longo-prazo',
    body: `## Fluxograma e Linha de Balanço
Dois modos, alternados pelos botões "Fluxograma" / "Linha de Balanço" ou por "Expandir em Linha de Balanço" / "Recolher em fluxograma".

- **Fluxograma**: diagrama de rede. Cada coluna é um nível de precedência, cada cartão é um serviço e as setas são as predecessoras, com a espera e o pavimento de referência escritos nelas. O cartão mostra início → término, a faixa de pavimentos, a duração por pavimento, o ritmo, as equipes e o % medido; a seta do canto expande os pavimentos com as datas de cada um. Clicar no cartão abre o cadastro.
- **Linha de Balanço**: tempo na horizontal, pavimentos na vertical (o 1 embaixo). Cada retângulo é um serviço num pavimento: largura = duração, inclinação = ritmo. Há a linha de hoje, a barra do avanço medido em cada pavimento e, com uma linha de base do plano em comparação, os retângulos cinza com as datas dela.
- **Reprogramar arrastando** (só na Linha de Balanço): arraste um serviço para mudar o início, ou, com o serviço focado, use as setas do teclado (com Shift, 7 dias). O serviço nunca vai para antes do mínimo das predecessoras — a dica mostra "Início dd/mm · limite das predecessoras" quando trava — e as sucessoras são empurradas em cascata. Soltar sem mover abre o cadastro. Perfil de consulta não arrasta.
- **Zoom do tempo** (só na Linha de Balanço): de 0,25× a 6×, pelos valores prontos ou pelos botões − e +.
- **Legenda**: um nome por serviço, na cor dele. Passar o mouse destaca o serviço e as setas; clicar abre o cadastro. Com linha de base em comparação, o nome dela aparece ali.

## Indicadores
Acima do gráfico: "Serviços" (os visíveis; "N no total" quando há ocultos), "Pavimentos" (quantos a obra tem e a faixa ocupada), "Prazo planejado" (meses e dias do primeiro início ao último término; comparando com uma linha de base, "vs. linha de base: no prazo" ou o desvio) e "Avanço físico" (pelas medições).

## Resumo dos serviços
Tabela por data de início: "Serviço", "Predecessoras", "Pavimentos", "Início", "Término", "Dur./pav." (asterisco quando algum pavimento tem duração própria), "Ritmo", "Total" e "Equipes". Clique na linha para editar; a seta da esquerda abre as datas de cada pavimento. O olho da direita oculta o serviço do fluxograma, da Linha de Balanço e da contagem, sem tirá-lo do plano: ele segue na tabela marcado "(oculto)", continua indo para os vagões em "Gerar vagões" e sai da lista de nova medição; clique de novo para mostrar.

## Alocação de equipes
Aparece quando algum serviço tem equipe: pico diário de pessoas por equipe em cada semana, somando os serviços que usam a mesma equipe no mesmo dia, e a coluna "Pico". As cores comparam cada semana com o pico da própria equipe: vermelho acima de 85%, âmbar de 50 a 85%, verde abaixo.

## Painel "Pavimentos"
- "Número de pavimentos" (1 a 200; "O pavimento 1 é o mais baixo"). Diminuir corta a faixa dos serviços que passavam do topo; o aviso diz quantos.
- "Usar os locais da obra (N)": preenche os nomes com os locais importados do Prevision, em ordem de altura (fachadas, halls e equipamentos ficam de fora).
- "Numerar a partir de" + "Preencher": sequências prontas ("Térreo, 1º pavimento…", "Subsolo, Térreo…", "Fundação, Térreo…" ou só numerados). Com nomes já digitados, pergunta "Substituir os nomes de pavimento já digitados?".
- "Nomes dos pavimentos": um campo por pavimento, do topo para baixo; em branco aparece "1º", "2º"…
- "Salvar" grava; perfil de consulta só visualiza.`,
  },
  {
    id: 'longo-prazo-planejador-linhas-base-medicoes',
    title: 'Planejador: linhas de base do plano e medições físicas',
    summary: 'Fotos do plano (salvar, comparar, restaurar, excluir) e medições acumuladas por serviço no Planejador.',
    keywords: [
      'linha de base',
      'linhas de base do plano',
      'comparar',
      'parar de comparar',
      'restaurar',
      'foto do plano',
      'medição',
      'medições físicas',
      'nova medição',
      'avanço físico',
      'medição acumulada',
      'histórico de medições',
      'excluir medição',
      'unidade travada',
      '% medido',
    ],
    screen: 'longo-prazo',
    body: `## Linhas de base do plano
O botão "Linhas de base" (o número ao lado diz quantas existem) abre a gaveta "Linhas de base". Uma linha de base é uma foto dos serviços do plano com as datas daquele momento; reprogramar o plano depois não a altera. Salve uma antes de uma grande mudança ou quando o plano for aprovado.

- **"Nova linha de base"**: dê um nome (ex.: "Aprovado na diretoria") e clique em "Salvar linha de base atual". Limite de 60 por plano: "Limite de 60 linhas de base: exclua uma para salvar outra".
- Cada foto mostra quando foi salva, quantos serviços guardou e o término dela com a diferença para o atual: "+N d em relação ao atual" (verde) quer dizer que o plano de hoje termina antes da foto; "−N d" (vermelho), que termina depois.
- **"Comparar"** / **"Comparando"**: desenha as datas da foto em retângulos cinza na Linha de Balanço, mostra o aviso "Comparando com a linha de base X" (com "Parar de comparar") e acrescenta ao indicador "Prazo planejado" a linha "vs. linha de base". Uma foto por vez.
- **"Restaurar"**: troca os serviços atuais pelos da foto, depois de confirmar ("Os serviços atuais serão substituídos por esta foto"). Se a foto tinha mais pavimentos que a obra hoje, o número de pavimentos cresce. Nomes de pavimentos, medições e as outras linhas de base ficam como estão.
- **"Excluir"**: remove a foto, depois de confirmar.

Perfil de consulta abre a gaveta e compara, mas não salva, restaura nem exclui. Essas linhas de base são do Planejador e viajam com o plano no "Exportar"; não confunda com as "Linhas de base" da visão "Vagões", que fotografam os vagões.

## Medições físicas
O botão "Medições" (com o número de rodadas) abre "Medições físicas", com duas abas.

**"Nova medição #N"**
- Lista os serviços visíveis que têm unidade de medição. Sem nenhum: "Nenhum serviço tem unidade de medição. Defina a unidade no cadastro do serviço para medir".
- "Data da medição" (vem com hoje).
- Para cada serviço, digite o valor **acumulado** na unidade dele: em % (0 a 100) ou na quantidade (m², apartamentos…), que vira percentual pelo "Total previsto" do cadastro. A tela mostra a medição anterior e a barra do novo percentual.
- Avisos: "… é menor que a medição anterior — a medição é acumulada" (quase sempre é digitação do incremento, e não do acumulado); "Sem total previsto no cadastro, o percentual fica em 0%"; "Use um valor entre 0 e 100".
- "Observação (opcional)" por serviço.
- "Salvar medição #N (X serviços)" grava só os serviços preenchidos; os outros mantêm a última medição. Limite de 500 rodadas por plano.

**"Histórico (N)"**
- Com duas ou mais rodadas, o gráfico "Avanço físico do plano" mostra a evolução. Abaixo, cada rodada com data, serviços, valor, percentual e observação. A lixeira exclui a rodada ("Os valores desta rodada saem do avanço físico").

## Como o avanço físico é calculado
O "Avanço físico" dos indicadores é a média dos serviços com unidade, ponderada pelos pavimento-dias de cada um; serviço com unidade e ainda sem medição conta 0%, e serviço sem unidade não entra. O % medido de cada serviço aparece no cartão do fluxograma e como barra em cada pavimento da Linha de Balanço. Perfil de consulta vê o painel, com o aviso "Seu acesso é de consulta: a medição não pode ser salva".`,
  },
  {
    id: 'longo-prazo-gerar-vagoes',
    title: 'Gerar vagões a partir do plano de longo prazo',
    summary: '"Gerar vagões": a prévia, por que vagões liberados nunca mudam, a situação dos vagões e as mensagens do diálogo.',
    keywords: [
      'gerar vagões',
      'gerar os vagões de novo',
      'vagões em dia',
      'vagões desatualizados',
      'plano mudou depois da última geração',
      'sequência de vagões',
      'criar sequência',
      'takt',
      'prévia',
      'cauda',
      'vagão liberado',
      'sai da cauda',
      'atividades do vagão',
      'o plano salvo mudou',
    ],
    screen: 'longo-prazo',
    body: `## O que faz
O Planejador é o dono das atividades dos vagões (Planejamento de vagão). "Gerar vagões" leva o plano **salvo** para uma sequência de vagões da obra: cada serviço × pavimento vira uma atividade, com o pavimento como local (criado se não existir), fatiada nos vagões que atravessa ("parte 2 de 3", com peso proporcional aos dias em cada vagão). Editar o plano não muda os vagões sozinho: é preciso gerar de novo; o médio prazo (aba 1.2), que lê as atividades dos vagões, só reflete o plano depois disso.

Só planejador, gestor e admin veem o botão; ele fica desabilitado com o plano vazio.

## Situação dos vagões
A linha abaixo da barra de ações diz: "Vagões em dia com este plano (gerados em …)", "O plano mudou depois da última geração de vagões (…)" com o link "Gerar os vagões de novo", ou "Os vagões ainda não foram gerados a partir deste plano". Para o perfil de consulta: "Os vagões só acompanham o plano quando um planejador gera de novo".

## O diálogo "Gerar vagões a partir do plano"
1. **"Sequência de vagões"**: escolha a sequência (nome, takt e calendário). Se a obra não tem nenhuma, aparece "A obra ainda não tem sequência de vagões. Crie uma:" com "Nome" (vem "Ciclo do longo prazo"), "Takt (dias por vagão)" (1 a 60) e "Calendário" ("Dias úteis" ou "Dias corridos"), e o botão "Criar sequência".
2. A prévia é calculada sozinha ("Calculando a prévia…"); com o plano ainda salvando: "Aguardando o plano terminar de salvar — os vagões são gerados a partir do plano salvo".
3. **Prévia**: "Vagões" (quantos, do primeiro ao último dia), "Atividades" (serviço × pavimento, por vagão) e "A partir de", a data em que o plano passa a ocupar os vagões: "dia seguinte ao vagão N, o último liberado" ou "nenhum vagão liberado; o plano começa hoje ou no início da sequência", com os "Reaproveitados" (vagões e atividades que continuam iguais).
   - Aviso azul "N serviço × pavimento terminam antes de dd/mm e ficam fora dos vagões": o que já passou não entra.
   - Aviso amarelo "Sai da cauda: N vagões, N atividades (N com avanço ou critério atendido), N restrições e N pendências dos vagões removidos": é o que a geração vai apagar; atividades vindas do Prevision nessa cauda são substituídas pelas do plano. Leia antes de confirmar.
4. "Gerar N vagões" confirma; "Cancelar" fecha. Ao terminar: "Vagões gerados: N vagões com N atividades" e o link "Abrir os vagões".

## Regras
- **Vagões liberados nunca mudam.** O plano ocupa só a cauda ainda não liberada, a partir do dia seguinte ao último vagão liberado (ou de hoje, ou do início da sequência, o que vier mais tarde). Um vagão liberado depois de um não liberado aborta a geração, para não mexer nele.
- **Gerar de novo sem mudar o plano mantém tudo**: os mesmos vagões e atividades, com avanço, critérios, equipe, anotações e restrições. Só o que o plano deixou de prever sai, e a prévia mostra.
- Entram todos os serviços, inclusive os ocultos no gráfico. A equipe da atividade é preenchida quando o nome coincide com uma equipe cadastrada na obra.
- A geração lê o plano gravado, nunca a tela. Mensagens: "O plano salvo mudou desde que você o abriu. Recarregue antes de gerar os vagões" (outra pessoa salvou), "Salve o plano antes de gerar os vagões" (obra sem plano gravado) e "O plano não tem serviços".
- Depois da primeira geração, "Atualizar do Prevision" (Integrações) deixa de refazer essa sequência, para não apagar a cauda montada pelo plano.`,
  },
  {
    id: 'longo-prazo-visao-vagoes',
    title: 'Visão Vagões: Linha de Balanço dos vagões e para onde foi o módulo de restrições',
    summary: 'Como ler a Linha de Balanço das atividades dos vagões e onde ficam agora as restrições do longo prazo.',
    keywords: [
      'visão vagões',
      'vagões e restrições',
      'linha de balanço dos vagões',
      'inverter locais',
      'módulo de restrições',
      'quadro de restrições',
      'registrar restrição',
      'restrições do longo prazo',
      'onde foram as restrições',
      'identificada',
      'em tratativa',
    ],
    screen: 'longo-prazo',
    body: `## Linha de Balanço dos vagões
A visão "Vagões" (chamada "Vagões e restrições" até 10/11/2026) mostra as atividades dos vagões só para leitura: datas, serviços e pavimentos mudam pelo Planejador e por "Gerar vagões". Obras sem vagões gerados mostram o que veio do Prevision.

- Cada linha é um local da obra, em ordem de altura: por padrão o local mais baixo fica na primeira linha; marque **"Inverter locais"** para ver como um corte do prédio, com a cobertura no alto. Cada barra é uma atividade, colorida e rotulada pelo serviço; atividades do mesmo local que se sobrepõem descem para uma sub-faixa, e as fatias ("parte 1 de 2") aparecem como o mesmo serviço.
- **"Escala"**: "Mês" compacta a obra inteira; "Semana" alarga os dias e numera as semanas.
- **"Ver tabela"** / **"Ver gráfico"**: a tabela lista "Serviço", "Local", "Início previsto", "Término previsto" e "Executado".
- **"Linha de base"** (só quando a obra já tem linha de base salva): escolha uma para ver o fim dela em linha pontilhada cinza. A linha tracejada âmbar é hoje.
- Clique numa barra para ver "Início", "Término", "Duração" e "Executado"; com linha de base escolhida, também "Início da linha de base", "Término da linha de base" e "Desvio no término".

Abaixo do gráfico ficam a curva de avanço acumulado e as linhas de base da obra (veja a seção seguinte).

## O módulo de restrições saiu daqui
Até 10/11/2026 esta visão tinha o "Módulo de restrições": o botão "Registrar restrição", os indicadores e o quadro "Identificada", "Em tratativa" e "Resolvida", além de "Criar pendência para esta tarefa" no diálogo da barra. Tudo isso foi retirado do longo prazo.

- O acompanhamento passou para o **"Quadro de Restrições"**, aba 1.4 (até 12/11/2026, "Lista de pendência", na antiga aba 2): um quadro de cards com cinco colunas, prazo em dias úteis, responsável, conversa e checklists. Veja a seção "Quadro de Restrições".
- As restrições que estavam no quadro antigo **foram copiadas para lá como cards de origem "Restrição"**; nada se perdeu.
- Para ligar uma pendência a um serviço do longo prazo, use **"Criar pendência"** no rodapé da janela "Informações da tarefa" (clique no bloco), na visão "Linha de Balanço".
- Para ligar uma pendência a uma linha do Gantt de legalização (um documento, uma vistoria, um serviço do caminho crítico), use **"Criar pendência"** na barra do Gantt de legalização (19/11/2026).

## O que continua travando o vagão
O card do Quadro de Restrições não trava vagão. A **restrição impeditiva do vagão** continua existindo e é registrada no detalhe do vagão (Planejamento de vagão, botão "Restrição"): enquanto estiver aberta com "Bloqueia execução", a atividade dela (ou o vagão inteiro, se não há atividade vinculada) não aceita lançamento de progresso ("Resolva a restrição de execução antes de avançar"); com "Bloqueia terminalidade", o vagão não fecha. Restrições impeditivas abertas nos vagões anteriores também impedem a liberação do vagão seguinte. Ao "Gerar vagões", as restrições dos vagões que saem da cauda saem junto (a prévia avisa).`,
  },
  {
    id: 'longo-prazo-curva-avanco-linhas-base',
    title: 'Visão Vagões: curva de avanço acumulado e linhas de base da obra',
    summary: 'Curva planejado × executado (origem das linhas, desvio, atraso em dias) e linhas de base dos vagões.',
    keywords: [
      'curva de avanço',
      'curva s',
      'planejado',
      'executado',
      'planejamento atual',
      'planejado de',
      'desvio',
      'atraso em dias',
      'adiantada',
      'atrasada',
      'definir linha de base',
      'linhas de base salvas',
      'linha de base dos vagões',
      'período da curva',
      'lançamento datado',
    ],
    screen: 'longo-prazo',
    body: `## Curva de avanço acumulado
Responde se a obra está adiantada ou atrasada (a Linha de Balanço responde onde). Duas linhas: o **planejado**, tracejado, e o **executado**, contínuo; a tracejada âmbar vertical é hoje.

- **Planejado**: supõe avanço linear de cada atividade de vagão entre o início e o término previstos, ponderado pelo peso dela. É aproximação declarada, não produção medida.
- **"Planejado de"**: por padrão, a linha de base mais recente da obra, porque comparar o executado com um cronograma já reprogramado esconderia o atraso. "Planejamento atual" usa as datas de hoje dos vagões; o subtítulo então lembra "já reprogramado; escolha uma linha de base para comparar com o prometido". Sem linha de base salva aparece "Sem linha de base salva", e só existe o atual.
- **Executado**: sai dos lançamentos de progresso com data feitos na tela do vagão (Planejamento de vagão). Por isso a curva para em hoje: depois não há medição, e prolongar inventaria avanço. Sem lançamento datado: "Ainda não há lançamento datado nesta obra, então só o planejado está desenhado" (se as atividades declaram um % sem data, o aviso explica que ele não pode ser colocado no tempo).
- **"De"** e **"até"** recortam o período; por padrão vai do primeiro início ao último término, incluindo hoje. "Período padrão" desfaz. Data inicial depois da final: "A data inicial do período é posterior à final".

**Leitura de hoje**: "Planejado até dd/mm", "Executado medido até hoje", "Desvio de hoje (executado − planejado)" em pontos percentuais e, quando dá para calcular, "Atraso medido em tempo" ou "Avanço medido em tempo" em dias: a distância até a data em que o planejado marcava o avanço de hoje. A frase abaixo resume: "A obra está em dia / adiantada / atrasada em N pontos percentuais — X% executados contra Y% previstos para dd/mm", e "O avanço de hoje é o que o planejado já marcava em dd/mm: N dias atrás". "Ver os pontos da curva em tabela (N)" abre data, planejado e executado de cada ponto.

Casos: obra sem atividade de vagão mostra "Esta obra ainda não tem atividade planejada"; linha de base que não guardou atividades avisa que não há planejado a desenhar a partir dela.

## Linhas de base da obra
No fim da visão. Uma linha de base é uma fotografia imutável do cronograma dos vagões: número e datas de cada vagão, e datas, local e peso de cada atividade. A Linha de Balanço desta visão e a curva a usam como referência do "prometido".

- **"Definir linha de base"** (planejador, gestor e admin): dê o "Nome da linha de base" e confirme. Cada acionamento cria um registro novo e preserva os anteriores. Exige ao menos um vagão: "Cadastre ao menos um vagão antes de definir a linha de base".
- **"Linhas de base salvas"**: "Linha de base", "Salva em", "Por", "Vagões" (e a partir de qual vagão), "Atividades" e "Período coberto". Reprogramar o planejamento atual nunca altera uma linha de base salva; não há edição nem exclusão por aqui.
- Elas são diferentes das linhas de base do Planejador (fotos dos serviços do plano, na gaveta "Linhas de base" da outra visão). Um fluxo comum: aprovar o plano, gerar os vagões e, em seguida, definir aqui a linha de base dos vagões, para a curva comparar o executado com o aprovado.`,
  },
  {
    id: 'longo-prazo-linha-de-balanco',
    title: 'Linha de Balanço: blocos por serviço e local, arrastar, atrasos, filtros, linhas de base e locais',
    summary:
      'Visão padrão (estilo Prevision): blocos, arrastar, desfazer, filtros, atrasos, indicadores, "Informações da tarefa", locais, linhas de base, importar do Planejador.',
    keywords: [
      'linha de balanço',
      'linha de balanco',
      'bloco',
      'atividade',
      'serviço por local',
      'arrastar',
      'desfazer',
      'atrasado',
      'atrasos',
      'previsto até hoje',
      'medido',
      'zoom',
      'semana mês trimestre',
      'tabela',
      'hoje',
      'filtros',
      'locais da obra',
      'linha de base',
      'importar do planejador',
      'exportar csv',
      'término previsto',
      'avanço físico',
      'linha de base até hoje',
      'avanço esperado',
      'equipe segue',
      'predecessora',
      'dependência',
    ],
    screen: 'longo-prazo',
    body: `## O que a tela mostra
A visão "Linha de Balanço" é o cronograma de longo prazo da obra no estilo do Prevision. No eixo vertical estão os locais da obra, de baixo para cima (Térreo embaixo); no horizontal, o tempo em semanas, com os meses no alto. Cada bloco é um serviço num local, na cor do serviço: a parte transparente é o que já foi medido e a parte cheia é o que falta (invertido em 24/11/2026). Um bloco fica com contorno vermelho quando o previsto até hoje passa do medido em 10 pontos ou mais ("atrasado"). A linha tracejada âmbar é hoje; as linhas azuis com "M1", "M2"… são as datas das medições salvas. Serviços que acontecem ao mesmo tempo no mesmo local (por exemplo, as instalações elétrica e hidráulica do mesmo pavimento) aparecem um acima do outro, em faixas mais finas dentro da linha do local, que fica mais alta só nesse caso; clique na faixa para escolher o serviço.

Atmos, Brizz, Essenza e Tauá abrem com a Linha de Balanço do Prevision (datas, avanço na M1 e linha de base; nas três últimas, dependências e calendário); Blentt e Mozine, do Agilean (Blentt atualizado em 25/11/2026). Cargas únicas, sem sincronização.

Passe o mouse sobre um bloco para ver serviço, local, início e término, duração em dias úteis, equipe, previsto até hoje e medido (e as datas da linha de base escolhida, com o desvio). Clique num bloco (sem arrastar), ou Enter com o bloco em foco, para abrir a janela **"Informações da tarefa"** (desde 10/12/2026; veja a seção dela). Fechada a janela, o bloco fica selecionado e o resumo "Atividade selecionada", acima do gráfico, mostra serviço, local, início, término, duração, quantas predecessoras e o botão "Informações da tarefa" para reabrir.

## Indicadores
No alto (desde 02/12/2026, no lugar de "Serviços" e "Locais"): Duração da linha de base (meses corridos do primeiro início ao último término da linha de base do seletor ou, sem escolha, da de referência), Duração do planejamento (os mesmos meses no cronograma atual e a diferença, em vermelho quando passa), Término previsto (e a diferença em dias úteis para a linha de base escolhida no filtro), Avanço físico (real, no peso da aba, com o previsto até hoje, a linha de base até hoje e os blocos atrasados) e "IDP · desempenho de prazo" (real ÷ planejado na última medição fechada; veja a seção "IDP e custos").

## Arrastar, desfazer e teclado
- A tela abre com as **datas travadas** (botão do cadeado, "Datas travadas", no cabeçalho do gráfico), para ninguém reprogramar sem querer: travada, arrastar e as setas não mudam nada. Clique no cadeado para liberar ("Datas liberadas") e de novo para travar; a escolha fica guardada no navegador. Desde 10/12/2026 a trava vale também na janela "Informações da tarefa": início, duração, término e predecessoras ficam só para ver, com o botão "Liberar datas"; datas reais, anotações, equipe e unidade seguem editáveis.
- Com as datas liberadas, arraste um bloco para mudar o início. A chave "Arrastar: Pacote | Bloco" decide o que anda: em Pacote (padrão), os blocos não iniciados do serviço; em Bloco, ou com Alt + arrastar, só ele. As sucessoras empurradas aparecem já na posição final, e a dica diz o novo início e quantos blocos andam. Nenhum bloco entra antes do fim das predecessoras mais a espera ("limite das predecessoras").
- Ao soltar, a mudança aparece na hora e é gravada em segundo plano ("Salvando…" e depois "Salvo", ao lado de "Desfazer"). Dá para seguir arrastando: as gravações vão em fila. Se a gravação falhar ou for recusada, a tela volta ao que estava, mostra o motivo e indica "Não salvou".
- "Desfazer" (Ctrl+Z) e "Refazer" (Ctrl+Shift+Z ou Ctrl+Y) voltam até 50 passos (veja "Desfazer e refazer na Linha de Balanço").
- Com um bloco selecionado, ← e → movem um dia útil e Shift + seta, uma semana (no modo Pacote, o pacote). A tecla H (ou o botão "Hoje") leva o gráfico para hoje.
- Perfil de consulta vê o gráfico e não arrasta.

## Filtros, zoom e tabela
- Os controles de visualização ficam no cabeçalho do quadro do gráfico. "Serviços" (lista com a cor de cada serviço, busca pelo nome, "Todos" e "Nenhum"), "Locais" e "Período" filtram o que aparece. Não há mais legenda embaixo do gráfico: esconder ou mostrar um serviço é pelo filtro "Serviços".
- "Linha de base" compara com uma linha de base salva (as automáticas aparecem marcadas): cada bloco que saiu do lugar ganha um tracejado cinza onde estava, e a legenda abaixo do gráfico diz qual linha de base é. Passe o mouse no bloco ou no tracejado: a dica mostra as datas da linha de base e o desvio em dias úteis do calendário da obra, pelo término ("+5 dias úteis (atrasado)", "−3 dias úteis (adiantado)" ou "no prazo"; cita o início quando ele difere), e uma linha liga o tracejado ao bloco dele. Bloco criado depois da foto aparece como "não estava na linha de base". Nos zooms "Semana" e "Mês" o bloco leva um selo com o desvio ("+12d" em vermelho, "−3d" em verde); no "Trimestre" e na "Obra inteira" de obra longa o selo some para não poluir. Clicar no tracejado seleciona o bloco.
- Zoom: "Semana" (uma coluna por semana, com o número de cada dia), "Mês", "Trimestre" (T1 a T4 de cada ano) e "Obra inteira" (a obra toda na largura da tela); "−", "+" e Ctrl + roda do mouse no gráfico fazem o ajuste fino.
- Os dias sem trabalho (fins de semana, feriados e recessos do calendário da obra) aparecem como faixas cinza-claras atrás dos blocos na "Semana", no "Mês" e nos ajustes em que cabem; mais afastado, somem para não virar um listrado.
- "Caminho crítico" destaca os blocos sem folga, isto é, os que, se atrasarem, empurram o término da obra; os outros ficam esmaecidos e o selo do botão diz quantos são críticos. A folga sai das dependências entre os blocos ("depois de" e "equipe segue", com o tipo e a espera) e da data atual de cada bloco; a dica do bloco mostra a folga em dias úteis. Sem dependências cadastradas, só os blocos que terminam no último dia aparecem como críticos.
- "Tabela" troca o gráfico por uma lista com local, serviço, início, término, duração, início e término na linha de base, desvio, previsto, medido, situação e datas reais, ordenável pelos cabeçalhos.
- "Atrasos" abre a lista dos blocos atrasados (previsto, medido e atraso em dias úteis); clicar num deles seleciona o bloco no gráfico.

## Janela "Informações da tarefa" (clique no bloco)
Desde 10/12/2026 o clique no bloco abre a janela "Informações da tarefa" (detalhes na seção de mesmo nome): Geral (início, duração e término editáveis, linha de base, equipe e unidade), Predecessoras (tipo, término e espera de cada uma; para ligar uma nova, o campo "buscar predecessora…" filtra os blocos por parte do serviço ou do local, sem diferenciar acento nem maiúscula e com as palavras em qualquer ordem: "alv 12" acha "Alvenaria · 12º pavimento"), Medição (atraso, datas reais e fotos), Restrições e Anotações. OK grava tudo como um passo só do Ctrl+Z. No rodapé, "Editar o pacote", "Excluir bloco" (bloco já medido não se exclui) e **"Criar pendência"**, que cria um card no "Quadro de Restrições" (aba 1.4) ligado ao serviço inteiro do bloco: título, etiqueta, tempo de execução em dias úteis e responsável; a entrega é o dia útil anterior ao primeiro início do serviço na obra e acompanha a reprogramação. O botão só aparece para quem tem o Quadro de Restrições liberado.

## Locais, linhas de base e outras ações
- "Lançar fluxo" abre o lançamento de um fluxo de serviços (veja "Lançar um fluxo"). Sem locais cadastrados, a tela pede para cadastrá-los primeiro.
- No menu "⋯": "Locais da obra" (cadastrar em lote, um nome por linha, renomear, reordenar com as setas e excluir; "Usar os locais dos vagões" traz os locais já importados do Prevision em ordem de altura; um local com blocos não pode ser excluído; é a mesma lista da seção "Locais da obra" das Configurações da obra e da coluna Local do curto prazo), "Importar do Planejador" (converte o plano do Planejador em blocos: cada pavimento vira um local e cada serviço × pavimento um bloco; só funciona com a Linha de Balanço ainda sem blocos) e "Exportar CSV".
- Para testar outra sequência sem mexer no oficial, use um cenário (seção "Cenários e linha de base de referência"). Os dias úteis são os do calendário da obra, no botão "Calendário" (veja "Calendário da Linha de Balanço").
- "Salvar linha de base" abre a gaveta de linhas de base: criar com nome, "Comparar" (sobrepõe no gráfico), "Restaurar" (volta as datas dos blocos para as da foto), "Tornar referência" e "Excluir" (a referência não se exclui); cada uma mostra o término que guardava e quantos dias úteis o cronograma atual está à frente ou atrás dele. Antes de cada lançamento de fluxo o sistema grava sozinho a linha de base "Antes do lançamento <data>".
- "Nova medição" leva à visão "Medições".
- "Custos" leva à visão Custos, com o selo de quantos pacotes com blocos já têm custo (por exemplo, "38/50").
- A tela avisa quando o banco ainda não tem a migração da Linha de Balanço ("indisponível"): avise o administrador.`,
  },
  {
    id: 'longo-prazo-lob-desfazer-refazer',
    title: 'Desfazer e refazer na Linha de Balanço: o que entra, teclas, limite e recusas',
    summary:
      'Botões "Desfazer" e "Refazer", Ctrl+Z e Ctrl+Shift+Z ou Ctrl+Y: lançamentos, exclusões, ligações, calendário e pacotes; 50 passos; recusas.',
    keywords: [
      'desfazer',
      'refazer',
      'ctrl+z',
      'ctrl+y',
      'ctrl+shift+z',
      'voltar atrás',
      'desfazer lançamento',
      'desfazer exclusão',
      'desfazer calendário',
      'não deu para desfazer',
      'histórico do desfazer',
    ],
    screen: 'longo-prazo',
    body: `## Onde fica
Desde 16/12/2026 (pedido da Giovanna), o cabeçalho da Linha de Balanço tem os botões "Desfazer" e "Refazer". Passe o mouse para ver o que cada um volta ("Desfazer: lançamento do fluxo Acabamento", "Desfazer: exclusão de 4 blocos", "Refazer: movimento de Alvenaria · 3º pavimento"); em tela larga o nome aparece no próprio botão. Teclas, fora de um campo e sem janela aberta: Ctrl+Z (⌘+Z no Mac) desfaz; Ctrl+Shift+Z (⌘+Shift+Z) ou Ctrl+Y refazem. Quem só consulta não vê os botões.

## O que entra
- Arrastar e as setas (bloco ou pacote), o OK da janela "Informações da tarefa", "Nova tarefa", excluir um bloco ou vários, "Remover folgas", ligar, mudar a espera ou retirar uma ligação, "Lançar fluxo" (o lançamento inteiro de uma vez: blocos, ligações e os pacotes novos), "Atualizar a Linha de Balanço" pelo fluxo, "Editar o pacote", restaurar uma linha de base e a mudança de calendário. Cada ação é um passo só, com as sucessoras que andaram junto.

## Limites
- Guarda até 50 passos de cada lado, enquanto a visão "Linha de Balanço" estiver aberta: recarregar a página ou trocar de visão começa do zero. Uma ação nova depois de desfazer apaga o que havia para refazer.
- Cadastrar, renomear ou reordenar locais e salvar ou excluir linha de base não entram e não apagam os passos. Importar do Planejador, excluir um local ou um pacote, salvar custos, medições e fotos apagam os passos guardados, porque mexem no que o Desfazer não cobre.

## Quando não dá
- O servidor confere cada passo contra a obra de agora e recusa, com o motivo, sem gravar nada: quando outra pessoa (ou outra aba) mudou os mesmos blocos depois ("a Linha de Balanço mudou depois… Recarregue a página"); quando o bloco a tirar já foi medido ("já foi medido e não pode ser excluído (regra 13)"); quando a ligação a recolocar fecharia um ciclo; quando o pacote a tirar ganhou blocos ou custo depois. O passo recusado sai da lista. Bloco medido que volta de data mantém as datas reais.
- Desfazer não grava linha de base automática; o Histórico registra "Desfez: …" e "Refez: …" com quem fez.

## Depois de recarregar
O que estava para desfazer se perde. Para voltar datas, restaure uma linha de base (as automáticas "Antes do lançamento…", "Antes de remover folgas…", "Antes da edição do pacote…" e "Antes da mudança de calendário…" continuam sendo gravadas); para tirar blocos, exclua-os.`,
  },
  {
    id: 'longo-prazo-lob-cenarios',
    title: 'Cenários e linha de base de referência na Linha de Balanço',
    summary: 'Seletor "Cronograma" (oficial ou cenário), comparar, adotar como oficial; a referência dos indicadores com cadeado.',
    keywords: [
      'cenário',
      'cenarios',
      'simulação',
      'simular',
      'novo cenário',
      'adotar como oficial',
      'comparar com o oficial',
      'referência dos indicadores',
      'tornar referência',
      'cadeado',
      'linha de base travada',
    ],
    screen: 'longo-prazo',
    body: `## Cenários (desde 16/12/2026, pedido da Giovanna)
Acima dos botões da Linha de Balanço fica o seletor **"Cronograma"**: "Oficial" ou um dos cenários da obra. **"Novo cenário"** (para quem altera a Linha de Balanço) copia o oficial de agora com um nome ("Cenário 1", editável); até 10 cenários abertos por obra.
- No cenário valem: arrastar, "Informações da tarefa" (datas, duração, prazo e predecessoras), "Nova tarefa", marcos, excluir blocos, ligações e tipos, "Remover folgas", "Lançar fluxo", "Editar o pacote", "Calendário" e o Desfazer (pilha própria de cada cenário). Ficam só no oficial: medição, fotos, custos, locais, linhas de base, importar do Planejador e o Histórico.
- A barra do cenário diz quem copiou e quando, o término do cenário contra o do oficial (em dias úteis, verde antes e vermelho depois), quantos blocos mudaram, entraram ou saíram e os marcos que mudaram. **"Comparar com o oficial"** (ligado ao abrir) desenha o contorno tracejado onde cada bloco está no oficial; desligado, o seletor "Linha de base" volta a valer.
- No cenário não aparecem os cartões "Avanço físico" e IDP: indicadores, dashboards, PDF, resumo de sábado, Claudia e FVS seguem sempre o oficial. A impressão do cenário sai com "Cenário … (não é o oficial)" no subtítulo.
- **"Adotar como oficial"** pergunta antes e diz quantos blocos mudam, entram e saem, e se o oficial mudou depois da cópia. Grava tudo numa vez: antes, a linha de base automática "Antes de adotar o cenário <nome>"; depois, as datas, durações, prazos, ligações, blocos novos e excluídos e o calendário do cenário. Bloco já medido nunca é excluído; o que o oficial ganhou depois da cópia fica; o que não couber (o mesmo serviço no mesmo local criado nos dois lados, ou ligação que fecharia ciclo) fica de fora e o aviso conta. Entra no Histórico e no Desfazer do oficial, e a tela volta ao oficial. A referência dos indicadores não muda.
- Cenário adotado fica na lista "Adotados (só leitura)". Excluir: quem criou ou um administrador; o oficial não muda.

## Linha de base de referência
Na gaveta "Linhas de base", uma delas tem o cadeado **"Referência dos indicadores"**: é contra ela que o IDP, a linha de base até hoje, a Curva S, os dashboards, o PDF, o resumo de sábado e a Claudia comparam quando o seletor "Linha de base" está vazio. Na virada (migração 0080), cada obra ganhou como referência a linha de base manual mais recente, então nenhum número mudou. A primeira linha de base salva numa obra sem referência vira a referência. Para trocar: "Tornar referência" na linha escolhida (pede confirmação e entra no Histórico). A referência não pode ser excluída: torne outra a referência antes. Escolher outra linha de base no seletor só muda a tela, e o cartão do IDP avisa "Comparando com …, não com a referência …".`,
  },
  {
    id: 'longo-prazo-calendario-linha-de-balanco',
    title: 'Calendário da Linha de Balanço (dias úteis da obra)',
    summary: 'Dias trabalhados, feriados e recessos de cada obra, e o efeito nas datas ao mudar.',
    keywords: [
      'calendário',
      'calendario',
      'dias úteis',
      'dias uteis',
      'feriado',
      'feriados',
      'recesso',
      'sábado',
      'fim de semana',
      'dias sem trabalho',
      'feriados nacionais',
      'antes da mudança de calendário',
      'agilean',
      'blentt',
      'antes da atualização pelo agilean',
    ],
    screen: 'longo-prazo',
    body: `# Calendário da Linha de Balanço
Cada obra tem o seu calendário de dias úteis na Linha de Balanço. Ele vale para tudo o que a visão conta em dias úteis: início e término dos blocos, duração, espera das dependências, lançamento de fluxo, previsto até hoje, atraso, caminho crítico, IDP e Curva S. Enquanto ninguém configurar, vale segunda a sexta, sem feriados.

## Onde fica
Botão "Calendário", na barra de ações da Linha de Balanço (ao lado de "Atrasos"). Quando a obra já saiu do padrão, o botão mostra um selo com os dias sem trabalho marcados. Quem tem perfil de consulta abre e vê, mas não altera.

## O que se configura
- **Dias da semana trabalhados**: botões de "Seg" a "Dom". Marque "Sáb" para a obra que trabalha aos sábados. Ao menos um dia fica marcado.
- **Dias sem trabalho**: um calendário de três meses. Clique num dia para marcar ou desmarcar; arraste ou use Shift+clique para marcar um período, como o recesso de fim de ano. O ponto amarelo indica feriado nacional e o cinza, ponto facultativo (Carnaval, Corpus Christi). O botão "Incluir N feriados nacionais que faltam" marca de uma vez os feriados nacionais do mês atual até o fim do ano em que a obra termina; feriado estadual ou municipal se marca à mão. A lista à direita mostra todos os dias marcados.

## O que acontece ao mudar
- As durações em dias úteis ficam como estão. Não há conversão.
- O início que cair num dia sem trabalho vai para o próximo dia útil, e as sucessoras acompanham pelas dependências, como quando se arrasta um bloco. Nenhum bloco é puxado para trás: tirar um feriado não adianta datas sozinho.
- Um bloco com um feriado no meio termina mais tarde, mesmo sem mudar de início.
- Antes de gravar, "Revisar e aplicar" mostra a prévia: "N blocos mudam de data; o término da obra passa de dd/mm/aaaa para dd/mm/aaaa". Só "Confirmar e aplicar" grava.
- Quando algum bloco muda de data, o sistema guarda sozinho a linha de base "Antes da mudança de calendário <data>", para comparar no gráfico ou restaurar. As linhas de base guardam o término de cada bloco na hora da foto, então a comparação mostra o efeito da mudança.
- Desde 16/12/2026, "Desfazer" (Ctrl+Z) volta a mudança de calendário inteira: o calendário de antes e as datas que ele mudou, sem gravar outra linha de base. Depois de recarregar a página, ajuste o calendário de novo e, se quiser as datas de antes, restaure a linha de base automática.

## Limites
- O calendário é da obra inteira: não há calendário por serviço nem por equipe.
- Vale só para a Linha de Balanço e o que sai dela (Medições, Custos, Curva S, "Trazer da Linha de Balanço"). O Planejador conta dias corridos, e os cronogramas de médio prazo e de legalização têm o calendário próprio deles.
- Se a tela disser que o calendário ainda não foi ativado no banco, avise o administrador.

## Blentt: calendário e datas do Agilean (25/11/2026)
O Blentt foi atualizado pela exportação em Excel do Agilean, o sistema de planejamento da obra, a pedido do Daniel. Entraram as datas replanejadas nos mesmos blocos (179 mudaram de início ou término), o calendário do Agilean (segunda a sexta, sem o recesso de 23/12/2024 a 03/01/2025 e sem os feriados que o Agilean marca) e as cores dos serviços dele. Ficaram a medição M1, as datas reais e a linha de base do relatório; as datas de antes estão na linha de base automática "Antes da atualização pelo Agilean (25/11/2026)". Daqui em diante o Blentt mede e replaneja no Obra 360. A carga é feita pelo administrador do sistema, sem sincronização: uma nova exportação do Agilean passaria por cima do que for replanejado aqui.`,
  },
  {
    id: 'longo-prazo-fluxos-de-servicos',
    title: 'Fluxos de serviços: criar o molde da empresa com serviços, duração por local, equipe, unidade e predecessoras',
    summary:
      'O macrofluxo da empresa: lista, editor com rede e tabela, dias úteis, predecessoras com espera, salvamento, duplicar, excluir e travas.',
    keywords: [
      'fluxo de serviços',
      'fluxos',
      'macrofluxo',
      'novo fluxo',
      'molde',
      'sequência de serviços',
      'duração por local',
      'dias úteis',
      'depois de',
      'predecessora',
      'espera',
      'antecipação',
      'rede',
      'cor do serviço',
      'equipe',
      'unidade',
      'duplicar fluxo',
      'excluir fluxo',
      'usado em',
      'serviço inicial',
      'ciclo',
    ],
    screen: 'longo-prazo',
    body: `## O que é um fluxo
Um fluxo de serviços é o molde da empresa: a sequência padrão de serviços de um tipo de obra (por exemplo, "Residencial padrão"), com a duração de cada serviço em cada local, a equipe, a unidade de medição e as dependências. Ele não pertence a uma obra: é criado uma vez e lançado em qualquer obra pela visão "Linha de Balanço". Depois de lançado, mudar o fluxo não mexe sozinho nos blocos: a Linha de Balanço de cada obra em que ele foi lançado pergunta se atualiza (veja "Atualizar a Linha de Balanço pelo fluxo").

## A lista
À esquerda ficam os fluxos da empresa, com o número de serviços e em quais obras cada um já foi lançado ("usado em …" ou "nunca lançado"). Clique num fluxo para abrir o editor; "Novo fluxo" cria um com dois serviços de exemplo encadeados para você ajustar.

## O editor
- O nome do fluxo é editado direto no título. A pill ao lado alterna o sentido padrão do lançamento ("Base → topo" ou "Topo → base").
- A rede acima da tabela é desenhada sozinha a partir da coluna "Depois de": cada cartão é um serviço (cor, duração por local e equipe), as setas são as dependências com a espera escrita no meio, e o serviço inicial tem contorno azul. Não há o que arrastar nela.
- Na tabela, cada linha é um serviço: setas para reordenar, nome, cor (clique no quadrado para escolher uma das oito cores), duração por local em dias úteis (os do calendário da obra em que o fluxo for lançado), equipe (com sugestões das equipes cadastradas na obra), unidade e "Depois de": as predecessoras, cada uma com a espera em dias úteis ("+5 d"; pode ser negativa, para antecipar). O "+" na coluna adiciona uma predecessora; só aparecem os serviços que não fechariam um ciclo. Toda dependência é no mesmo local; desde 16/12/2026 a janela da predecessora escolhe também o tipo (TI, de partida, II, TT ou IT; veja "Marcos e tipos de ligação"), que vai junto no lançamento.
- Coluna **"Atividade padrão"** (desde 15/12/2026, cronograma de suprimentos; aparece para quem lê o macrofluxo padrão): liga cada serviço do fluxo a uma atividade do macrofluxo padrão. A obra lançada por esse fluxo já nasce com o de-para feito para o cronograma de suprimentos (seção "Cronograma de suprimentos na Linha de Balanço").
- "Adicionar serviço" cria uma linha nova; as ações da linha duplicam ou excluem o serviço.
- "Duplicar" copia o fluxo inteiro ("(cópia)" no nome); "Excluir" apaga o fluxo (as obras onde ele foi lançado não mudam).
- Depois de salvar uma alteração de um fluxo já lançado, aparece o aviso "Este fluxo já foi lançado nesta obra" com o atalho "Atualizar a Linha de Balanço", e os nomes das outras obras em que ele foi lançado.

## Salvamento
Cada alteração é salva sozinha cerca de um segundo depois; o texto no canto diz "Salvando…", "Salvo às hh:mm", "Não salvo" ou "Somente leitura". Um erro de validação (nome vazio, duração inválida, ciclo) aparece em vermelho e segura o salvamento até ser corrigido, sem perder o que você digitou. "Somente leitura" com aviso de que outra pessoa salvou o fluxo: clique em "Recarregar" para ver a versão atual.

## Quem edita
Planejador, gestor e admin criam, editam e lançam fluxos; o perfil de consulta só vê.

## Quando um fluxo não lança
"Lançar na Linha de Balanço" fica desabilitado, com o motivo, quando o fluxo tem um serviço só, tem mais de um serviço inicial (separe em dois fluxos ou ligue-os) ou tem um ciclo de predecessoras.`,
  },
  {
    id: 'longo-prazo-lancar-fluxo',
    title: 'Lançar um fluxo na Linha de Balanço: locais, início (numa data ou depois de um serviço), sentido, ritmo e a prévia',
    summary:
      'Diálogo "Lançar fluxo": locais, início numa data ou depois de um serviço da obra, sentido, ritmo, prévia por local, blocos mantidos e linha de base automática.',
    keywords: [
      'lançar fluxo',
      'lançar na linha de balanço',
      'lançamento',
      'locais marcados',
      'data de início',
      'sentido',
      'base para topo',
      'topo para base',
      'ritmo',
      'contínuo',
      'takt fixo',
      'todos os locais juntos',
      'prévia',
      'blocos mantidos',
      'não duplica',
      'linha de base automática',
      'antes do lançamento',
      'depois de um serviço',
      'lançar depois de',
      'lançar com predecessora',
      'não antes de',
      'serviço que o fluxo segue',
      'local do serviço',
      'desfazer lançamento',
    ],
    screen: 'longo-prazo',
    body: `## Como lançar
Na visão "Linha de Balanço", clique em "Lançar fluxo" (ou, na visão "Fluxos de serviços", em "Lançar na Linha de Balanço"). O diálogo pede:
- **Fluxo**: um dos fluxos da empresa ("Editar fluxos" leva à outra visão).
- **Locais**: marque, na ordem do cadastro de locais da obra, onde o fluxo entra ("Marcar todos" e "Desmarcar" ajudam). Sem locais cadastrados, cadastre-os antes em "⋯ → Locais da obra".
- **Início**: "Numa data" (a data do primeiro serviço no primeiro local; um sábado ou domingo vira a segunda-feira seguinte) ou, desde 16/12/2026 (pedido da Giovanna), "Depois de um serviço da obra" (abaixo).
- **Sentido**: "Base → topo" começa pelo local mais baixo; "Topo → base", pelo mais alto.
- **Ritmo**: "Contínuo" (a equipe passa ao próximo local quando termina o anterior, e o serviço vira uma linha reta no gráfico), "Takt fixo de N dias úteis" (cada local começa N dias úteis depois do anterior, como o vagão) ou "Todos os locais juntos".

## Início "Depois de um serviço da obra"
Para o fluxo começar, em cada local, quando um serviço que já está na obra termina (por exemplo, o acabamento depois da alvenaria lançada antes). Campos:
- **Serviço que o fluxo segue**: os serviços da obra com blocos, menos os que fazem parte do próprio fluxo (esses entram pela ordem do fluxo). Sem nenhum, o diálogo pede para lançar numa data ou criar antes os blocos do serviço que vem primeiro.
- **Local do serviço**: "mesmo local" (padrão) ou de 1 a 3 locais abaixo ou acima, as mesmas opções de "Editar o pacote". "1 local abaixo" faz o 3º pavimento esperar o serviço do 2º.
- **Ligação**: TI (término → início, o padrão), II (início → início), TT (término → término) ou IT (início → término), como nas demais ligações.
- **Espera (dias úteis)**: somada ao ponto da ligação (no TI, ao término do serviço); negativa antecipa (de −365 a 365).
- **Não antes de** (opcional): uma data mínima; "Limpar" tira.
Em cada local, o primeiro serviço do fluxo começa na data mais tarde entre: o mínimo da ligação com o bloco seguido (no TI, o término mais a espera), o ritmo escolhido e o "Não antes de". Cada bloco fica ligado ao que segue ("Depois de", com o tipo escolhido), então anda junto quando ele atrasar. Um marco da "Obra inteira" (por exemplo, "Fim da estrutura") vale para todos os locais. Local sem o bloco correspondente segue o ritmo; se for o primeiro local do lançamento, é preciso informar o "Não antes de" (a tela diz qual local falta). Os demais serviços do fluxo vêm depois, como sempre. Ao atualizar a Linha de Balanço pelo fluxo, os blocos novos continuam seguindo esse serviço.

## A prévia
Antes de confirmar, o diálogo calcula no navegador quantos blocos entram, o primeiro e o último bloco com as datas e a duração em semanas. No início "Depois de um serviço da obra", uma tabela mostra cada local na ordem do lançamento: o bloco que ele segue, quando o primeiro serviço começa, quando o fluxo termina ali e quem definiu o início (a predecessora, o ritmo, a data ou "já existia"). Dois avisos podem aparecer:
- amarelo: quantos blocos já existiam (o mesmo serviço no mesmo local) e serão mantidos, não duplicados; as sucessoras encaixam neles;
- azul: a obra já tem blocos, então uma linha de base automática "Antes do lançamento <data>" será gravada antes.
Para tirar um lançamento, "Desfazer" (Ctrl+Z) volta tudo de uma vez enquanto a tela estiver aberta: blocos, ligações e pacotes novos. Depois de recarregar, o caminho é restaurar a linha de base automática (datas) e excluir os blocos novos.

## Como as datas saem
Para cada serviço, em ordem de precedência, e cada local, no sentido escolhido, o bloco começa na data mais tardia entre: o início pedido (ou o "Não antes de"), o fim das predecessoras no mesmo local mais a espera (no primeiro serviço, o bloco do serviço seguido, quando o início é "Depois de um serviço da obra"), e o ritmo (o fim do mesmo serviço no local anterior, no contínuo). Cada dependência fica gravada no bloco ("Depois de", no painel), inclusive a ligação "equipe segue" do ritmo.

## Depois
"Lançar N blocos" grava tudo e o gráfico mostra os blocos novos. Ajuste as datas arrastando os blocos ou pelo painel. Se o fluxo mudar depois, a obra só muda quando você aceitar a atualização (veja "Atualizar a Linha de Balanço pelo fluxo"). Serviço com o mesmo nome já existente na obra é reaproveitado (mesma cor); os demais entram como serviços novos.`,
  },
  {
    id: 'longo-prazo-atualizar-pelo-fluxo',
    title: 'Atualizar a Linha de Balanço pelo fluxo que mudou, e ligar blocos de fluxos diferentes',
    summary: 'Fluxo alterado depois de lançado: a Linha de Balanço pergunta e atualiza. Lista de predecessoras com todos os blocos.',
    keywords: [
      'atualizar pelo fluxo',
      'fluxo mudou',
      'mudar o fluxo',
      'alterar o fluxo',
      'atualizar linha de balanço',
      'sincronizar fluxo',
      'serviço novo no fluxo',
      'agora não',
      'saíram do fluxo',
      'antes de atualizar pelo fluxo',
      'fluxos diferentes',
      'ligar fluxos',
      'fachada',
      'lista de predecessoras',
      'rolar a lista',
      'fecharia um ciclo',
    ],
    screen: 'longo-prazo',
    body: `Desde 03/12/2026 (pedidos do usuário), na visão "Linha de Balanço", para quem edita.

## Quando o sistema pergunta
Ao abrir a Linha de Balanço de uma obra, cada fluxo lançado nela que foi alterado depois do lançamento (ou da última atualização) vira uma pergunta: "O fluxo X mudou. Atualizar a Linha de Balanço?". Ela só aparece se algo mudaria na obra. No editor do fluxo, depois de salvar uma alteração, o aviso "Este fluxo já foi lançado nesta obra" traz o atalho "Atualizar a Linha de Balanço", que abre a mesma pergunta.

## O que a pergunta mostra e o que muda
A lista diz o que muda, pela mesma conta que grava:
- **Serviço novo no fluxo**: blocos novos nos locais de cada lançamento, ligados como no lançamento (predecessoras no mesmo local e a equipe seguindo de um local ao outro), nunca antes de hoje.
- **Duração**: muda nos blocos não iniciados do serviço; bloco já iniciado fica como está.
- **Predecessora nova, espera alterada ou predecessora tirada**: a ligação entra, muda ou sai nos blocos do mesmo local. Ligação que fecharia um ciclo com as ligações feitas à mão fica de fora, e a lista avisa.
- **Serviço renomeado**: o pacote da obra troca de nome; cor, equipe e unidade seguem o fluxo quando o pacote ainda estava como o fluxo era.
- **Blocos que mudam de data em cascata**: as sucessoras andam para frente quando preciso. Duração menor abre folga, que o botão "Remover folgas" fecha.
- **Serviços que saíram do fluxo**: os blocos continuam na obra. Uma caixa permite excluir os não iniciados; bloco iniciado ou medido nunca é excluído.
Só vai para a obra o que mudou no fluxo desde o lançamento (ou a última atualização): o que foi ajustado à mão na Linha de Balanço fica. Lançamento feito antes de 03/12/2026 não guardava o fluxo de então; na primeira atualização a obra é alinhada ao fluxo de hoje, e a pergunta mostra cada mudança antes.

## Responder
- "Atualizar a Linha de Balanço" guarda antes a linha de base automática "Antes de atualizar pelo fluxo <nome> <data>" e grava tudo de uma vez; o aviso diz o que mudou. "Desfazer" (Ctrl+Z) volta a atualização inteira enquanto a tela estiver aberta; depois, restaure essa linha de base (datas) ou exclua os blocos novos.
- "Agora não" fecha. A pergunta volta quando o fluxo mudar de novo, ou pelo atalho do editor do fluxo. A dispensa vale para este navegador.
- O Histórico registra "Atualizou a Linha de Balanço pelo fluxo X" com os números.

## Ligar blocos de fluxos diferentes
Na aba "Predecessoras" da janela "Informações da tarefa", o campo "buscar predecessora…" lista todos os blocos da obra, de qualquer fluxo ou criados à mão, na ordem dos locais (de baixo para cima) e dos serviços. A lista desenha 100 de cada vez e carrega mais conforme se rola (ou pelas setas do teclado) até o último bloco, inclusive os locais do alto, como as fachadas; digitar filtra. O bloco que já vem depois do bloco aberto aparece apagado, com o motivo "ligar fecharia um ciclo", e não pode ser escolhido.

A Claudia não atualiza a Linha de Balanço pelo fluxo pelo chat; quem pedir deve abrir a Linha de Balanço da obra e responder à pergunta.`,
  },
  {
    id: 'longo-prazo-imprimir-linha-de-balanco',
    title: 'Imprimir a Linha de Balanço (A3 ou PDF)',
    summary: 'Botão Imprimir (ou Ctrl+P) na Linha de Balanço: folha A3 deitada com os filtros da tela, cartões e quadro dos pacotes.',
    keywords: [
      'imprimir',
      'impressão',
      'imprimir linha de balanço',
      'imprimir lob',
      'pdf',
      'salvar em pdf',
      'a3',
      'ctrl+p',
      'impressora',
      'folha n de m',
      'quadro dos pacotes',
    ],
    screen: 'longo-prazo',
    body: `Desde 03/12/2026 (pedido do usuário, modelo aprovado), na visão "Linha de Balanço" da aba 1.1, para quem vê a obra (não precisa editar).

## Como imprimir
O botão "Imprimir", ao lado de "Tabela", abre a janela de impressão do navegador com a folha pronta; Ctrl+P (⌘+P no Mac) na Linha de Balanço abre a mesma folha. O papel é A3 deitado. Para guardar em PDF, escolha "Salvar como PDF" no destino: o nome sugerido é "Linha de Balanço <código da obra> - <dia-mês-ano>", por exemplo "Linha de Balanço EXE - 03-12-2026". Numa impressora A4, escolha "Ajustar à página" e a folha sai reduzida.

## O que sai na folha
- Faixa azul com os logos, o nome e o código da obra, o período, a linha de base comparada, a data e a hora da impressão e quem imprimiu.
- Cinco cartões: duração da linha de base, duração do planejamento (com a diferença para a linha de base), previsto até hoje, medido (com a última medição fechada) e IDP.
- Uma linha com o resumo (serviços, locais, blocos, atrasados, início e término) e os filtros da tela por extenso, por exemplo "serviços 3 de 12 · locais todos · caminho crítico ligado".
- O gráfico: os locais de cima para baixo como na tela; a régua com anos e meses (acima de 30 meses, trimestres); os blocos nas cores dos serviços, com o nome dentro quando cabe, a parte já medida clara e a que falta cheia; o círculo vermelho no bloco atrasado; a linha âmbar de hoje e as marcas M1, M2… das medições fechadas. As setas de dependência não saem.
- À direita, o quadro dos pacotes na ordem do fluxo: cor, início, término e % medido de cada serviço à vista (pesado pela duração dos blocos). Com muitos serviços, o quadro corta e diz "e mais N serviços".
- No rodapé, a legenda e "Folha n de m".

## A folha segue a tela
- Período: o do filtro "Período". Em "obra inteira", vai do mês do primeiro início ao mês do último término (inclusive na linha de base), e até hoje quando hoje está a até 120 dias da obra, como na tela. Cabe sempre na largura de uma folha: o zoom da tela não muda a impressão.
- Serviços e locais escondidos pelos filtros não saem.
- Com uma linha de base escolhida, cada bloco ganha embaixo uma barra fina cinza, onde ele estava na linha de base.
- Com "Caminho crítico" ligado, os blocos críticos saem com contorno vermelho; desligado, sem contorno.
- A impressão é sempre do gráfico, mesmo com a Tabela aberta.

## Muitos locais
Até 40 locais, tudo numa folha. Acima disso, a folha seguinte repete o cabeçalho, os cartões e a régua e continua pelos locais de baixo; nenhum local é partido entre duas folhas.

A Claudia não imprime pelo chat: quem pedir deve abrir a Linha de Balanço da obra e usar "Imprimir" (ou Ctrl+P).`,
  },
  {
    id: 'longo-prazo-medicoes-fotograficas',
    title: 'Medições: rodadas com data, realizado acumulado por bloco, foto obrigatória no avanço, motivo do atraso e datas reais',
    summary:
      'Visão Medições: nova medição, atuais e futuras, realizado acumulado, fotos obrigatórias, motivo, salvar, última editável, celular e IDP.',
    keywords: [
      'medição',
      'medições',
      'medir',
      'nova medição',
      'realizado acumulado',
      'previsto até a data',
      'medição anterior',
      'igualar ao previsto',
      '100%',
      'foto',
      'fotos',
      'foto obrigatória',
      'avanço sem foto',
      'tirar foto',
      'galeria',
      'motivo do atraso',
      'observação',
      'início real',
      'término real',
      'salvar medição',
      'salvar rascunho',
      'em aberto',
      'só leitura',
      'excluir medição',
      'atuais',
      'futuras',
      'concluídas',
      'celular',
      'avanço físico',
    ],
    screen: 'longo-prazo',
    body: `## O que é uma medição
Uma medição é uma rodada com data em que se lança, para cada bloco da Linha de Balanço, o realizado acumulado em porcentagem. A rodada fica "em aberto" enquanto é preenchida e vira uma medição salva com "Salvar medição". Só pode haver uma rodada em aberto por obra.

## Nova medição
Clique em "Nova medição" e escolha a data: pode ser uma data passada, nunca futura, e não pode ser anterior à última medição salva. A data trava ao salvar; se estiver errada, exclua a medição e lance de novo. Sem blocos na obra, lance um fluxo antes.

## A folha de medição
- Abas: "Atuais" (blocos que começaram até a data e ainda não chegaram a 100%), "Futuras" (começam depois, até 12 meses) e "Concluídas". A busca filtra por serviço ou local.
- Os blocos vêm agrupados por local, do mais alto para o mais baixo; clique no local para abrir ou recolher.
- Em cada linha: o previsto até a data (pela proporção dos dias úteis do bloco), a medição anterior e o campo "Realizado acumulado" com os atalhos "= previsto" e "100%". O acumulado nunca pode ficar abaixo da anterior. O desvio em pontos aparece ao lado (vermelho atrás, verde à frente). O valor é gravado ao sair do campo.
- Início real e término real: o sistema preenche com a data da medição no primeiro avanço acima de zero e ao chegar a 100%; os dois podem ser corrigidos à mão.
- Ações: fotos (com a contagem), observação, motivo do atraso e histórico das medições anteriores daquele bloco.

## Fotos
Todo avanço precisa de foto: se o realizado subiu em relação à anterior, o bloco exige ao menos uma foto nesta rodada, e "Salvar medição" fica desabilitado listando os blocos sem foto. Até 6 fotos por bloco em cada medição. "Tirar foto" abre a câmera traseira no celular; "Galeria" aceita várias de uma vez. A foto é comprimida no aparelho antes de subir e fica guardada com a medição; dá para ampliar e excluir enquanto a rodada pode ser editada.

## Motivo do atraso e observação
Um bloco atrasado (previsto acima do medido) pede o motivo do atraso, escolhido na mesma lista de causas do curto prazo; a observação é texto livre. Os dois ficam na linha de detalhe do bloco.

## Salvar, corrigir e excluir
- "Salvar rascunho" guarda os valores lançados sem fechar; "Salvar medição #N" fecha a rodada e ela passa para a lista com data, blocos, fotos e autor.
- Só a última medição pode ser alterada ou excluída (valores, fotos, motivos); as anteriores ficam só para consulta. Excluir uma medição apaga os lançamentos e as fotos dela.
- O cartão "Avanço físico da obra" mostra o acumulado da obra pelas medições salvas, o previsto até hoje, o desvio, a linha de base até hoje (desde 01/12/2026, a de referência, com cadeado) e o peso que vale (por duração ou por custo). Abaixo dele, "IDP por medição" lista o IDP de cada medição salva (veja a seção "IDP e custos").

## No celular
A mesma rodada aberta no computador aparece no celular: um local por vez, escolhido na faixa de cima; cada bloco é um cartão com previsto, anterior, o valor grande com "−" e "+" (de 5 em 5), os atalhos, "Tirar foto" e "Galeria". Avanço sem foto fica destacado e não deixa salvar. Sem sinal ainda não funciona: é preciso conexão para lançar e enviar fotos.

## Quem mede
Planejador, gestor e admin medem; o perfil de consulta vê as medições e as fotos, mas não lança.

O relatório da medição em PDF (botão "Gerar PDF") tem seção própria: "PDF da medição".`,
  },
  {
    id: 'longo-prazo-pdf-medicao',
    title: 'PDF da medição: relatório com avanço, IDP, serviços e fotos, como no Prevision',
    summary: 'Botão "Gerar PDF" nas Medições: A4 com avanço, IDP, evolução, serviços e fotos da medição.',
    keywords: [
      'gerar pdf',
      'pdf da medição',
      'relatório de medição',
      'relatório da medição',
      'imprimir medição',
      'medição em pdf',
      'relatório do prevision',
      'fotos da medição',
      'evolução por medição',
    ],
    screen: 'longo-prazo',
    body: `Desde 10/12/2026 (V1.29.1, pedido do Jonatan no Atmos), na visão "Medições" da aba 1.1, para quem vê a obra (o perfil de consulta também gera).

## Como gerar
Escolha a medição na lista "Rodadas" e clique em "Gerar PDF", ao lado de "Exportar CSV". O botão mostra "Preparando PDF…" enquanto relê as fotos e abre a janela de impressão do navegador quando elas terminam de carregar. Em "Destino", escolha "Salvar como PDF". O nome sugerido é "Medicao <nº> <código da obra> <dia-mês-ano>", por exemplo "Medicao 05 ATM 10-12-2026". O papel é A4 em pé.

## O que sai no PDF
- Faixa azul com os logos, "Relatório de medição nº N", a obra, a data da medição e quem salvou; embaixo, quando e por quem o PDF foi gerado e quantos blocos, lançamentos e fotos a medição tem.
- Quatro cartões: avanço físico acumulado (com o avanço nesta medição, em pontos), previsto até a data da medição (com o desvio), IDP da medição (na cor da faixa: verde a partir de 1,00, amarelo de 0,90 a 0,99, vermelho abaixo) e blocos lançados (com fotos e atrasados).
- Uma linha diz de onde sai o planejado: a linha de base de referência e o peso (custo ou duração). São os mesmos números do quadro "IDP por medição". Desde 22/12/2026, obra sem linha de base manual sai sem IDP ("—"), porque o IDP só existe contra a linha de base.
- Desde 12/12/2026, com linha de base manual: o segundo cartão se chama "Linha de base até <data>"; o cartão do IDP diz "sobre a linha de base" e traz embaixo, em cinza, o IDP sobre o previsto (real ÷ previsto pelo cronograma atual); a tabela da evolução ganha a coluna "IDP s/ prev.".
- "Evolução por medição": gráfico do realizado e do planejado acumulados em cada medição até esta, e a tabela com real, planejado, desvio, IDP e avanço de cada uma (as 10 mais recentes; as mais antigas ficam só no gráfico).
- "Serviços da medição": as mesmas linhas do "Exportar CSV" (os blocos atuais na data e os lançados nas outras abas), agrupadas por local do mais alto para o mais baixo, com previsto, anterior, realizado, avanço, desvio, início e término reais e a observação (atrasado, motivo do atraso, observação, "não lançado").
- "Fotos da medição": as fotos desta medição, por bloco, três por linha, com o realizado e o avanço na legenda e a data e a hora de cada foto.
- No rodapé de cada folha, o nome do relatório e "Página n de m".

## Medição em aberto
O PDF de uma medição ainda em aberto sai com o aviso "Rascunho" e os números como se ela fosse salva agora; eles podem mudar até salvar.

A Claudia não gera o PDF pelo chat: quem pedir deve abrir a visão Medições da obra, escolher a medição e usar "Gerar PDF".`,
  },
  {
    id: 'longo-prazo-idp-custos',
    title: 'IDP (desempenho de prazo) e a visão Custos: peso por custo, apropriação por pacote e faixas de cor',
    summary: 'IDP (real ÷ planejado): data, linha de base, faixas, peso por custo ou duração e a visão Custos.',
    keywords: [
      'idp',
      'índice de desempenho de prazo',
      'desempenho de prazo',
      'spi',
      'peso por custo',
      'peso por duração',
      'custos',
      'apropriar custos',
      'apropriação de custos',
      'custo do pacote',
      'pacote de serviço',
      'orçamento',
      'colar do orçamento',
      'sienge',
      'buscar do sienge',
      'orçamento do sienge',
      'integração com o sienge',
      'unidade construtiva',
      'não apropriados',
      'valor agregado',
      'em dia atenção atrasado',
    ],
    screen: 'longo-prazo',
    body: `## O que é o IDP
O IDP (índice de desempenho de prazo) mede se a obra anda no ritmo da linha de base: é o % físico real dividido pelo % físico planejado da linha de base, na mesma data, com os mesmos blocos e o mesmo peso. Aparece com duas casas ("0,94") no quinto cartão dos indicadores da Linha de Balanço ("IDP · desempenho de prazo"), no quadro "IDP por medição" da visão Medições e por pacote na visão Custos. A assistente também informa o IDP quando consulta a Linha de Balanço.

## A data e o planejado
- A data é a da última medição fechada; a medição em aberto não conta.
- **Os três números do avanço** (01/12/2026, pedido do Gabriel Andrade): no cartão "Avanço físico", o número grande é o **real** (medido); embaixo, o **previsto até hoje** pelo cronograma atual e a **linha de base até hoje** (o que a linha de base do IDP esperava para hoje, com o nome e a diferença do real em pontos percentuais: vermelho abaixo, verde acima, "em linha" com menos de 0,05 pp). Sem linha de base manual, o cartão pede para escolher uma no seletor. O planejado do IDP é o mesmo cálculo, na data da última medição fechada.
- O planejado sai **sempre de uma linha de base** (regra do usuário, 22/12/2026): a escolhida no seletor "Linha de base"; sem escolha, da **referência dos indicadores** (o cadeado em "Linhas de base"); sem ela, da manual mais recente. A automática ("Antes do lançamento …") não conta. **Sem linha de base manual não há IDP**: o planejado nunca sai do cronograma atual. Bloco que não está na linha de base fica **fora do IDP** (do real e do planejado; o cartão diz quantos e o % do peso), mas segue no avanço físico. O cartão diz contra qual linha de base comparou. No Essenza, desde 09/12/2026, essa referência é "Prevision — linha de base ativa (09/12/2026)", a linha de base ativa do Prevision: o IDP passou de 1,00 para 0,82. Brizz, Atmos e Tauá desde 12/12/2026: seção "IDP sobre o previsto".

## Faixas de cor
- 1,00 ou mais: verde, "em dia".
- De 0,90 a 0,99: amarelo, "atenção".
- Abaixo de 0,90: vermelho, "atrasado".
A cor sai do número mostrado, com duas casas.

## Sem número
- Sem linha de base manual (desde 22/12/2026): "—" e "sem linha de base manual", com o caminho ("Salvar linha de base" e o cadeado). Vale também para Medições, visão Custos, Dashboards, resumo semanal e a assistente.
- Sem medição fechada: o cartão mostra "—" e "sem medição".
- Nada previsto até a data da medição (a medição é anterior ao primeiro bloco do planejado): "—" e "nada previsto até a data".

## Peso por custo ou por duração
- Um peso só na aba (avanço físico, previsto até hoje, Medições e IDP); cada cartão diz qual vale.
- Desde 22/12/2026 (regra do usuário: "os pesos vêm do valor orçado do serviço; caso não tenha orçamento para a obra, vêm da duração"): peso por **custo** sempre que algum pacote com blocos tem orçamento apropriado. O pacote **sem orçamento próprio** pesa só a parte dele no indireto (zero sem indireto); o cartão diz "N de M pacotes sem orçamento próprio", com o link "Apropriar custos" ("Ver custos" no perfil de consulta).
- Só a obra **sem orçamento apropriado** aos pacotes (o indireto sozinho não basta) vai pela duração dos blocos. Antes, um pacote sem custo levava a obra inteira para a duração.
- O custo do pacote se reparte entre os blocos dele pela duração. Valor zero conta como informado; tudo somando zero volta à duração, com aviso.
- Com o peso por custo, o IDP é o mesmo índice do valor agregado (valor agregado ÷ valor planejado).

## A visão Custos
Aberta pelo botão "Custos" da Linha de Balanço (o selo mostra quantos pacotes com blocos já têm custo, por exemplo "38/50"):
- **Resumo**: pacotes com custo, total apropriado e o peso que vale.
- **Pacotes**: uma linha por pacote de serviço, com o custo (digitado direto na linha do pacote ou somado dos itens do orçamento apropriados a ele), a fatia de cada pacote no peso da obra e o IDP do pacote.
- **Itens e "Colar do orçamento"**: cole as linhas copiadas do Excel (código, descrição e valor); uma célula com o nome do pacote já apropria o item, e linhas sem valor, como o cabeçalho, ficam de fora com o motivo.
- **Não apropriados** = custo indireto, repartido em partes iguais (seção do custo indireto e do rateio).
- **"Buscar do Sienge"**: traz o orçamento direto do Sienge, sem planilha (detalhes abaixo).
- Planejador, gestor e admin apropriam. O perfil de consulta vê a visão com as porcentagens de cada item e pacote, nunca os valores em reais; o peso e o IDP saem iguais.

## Sugerir com a Claudia
Na visão Custos, o botão "Sugerir com a Claudia" aparece para quem pode editar, sempre que há itens do orçamento sem pacote. Ao clicar, a Claudia lê o código e a descrição de cada item não apropriado e propõe o pacote de serviço da Linha de Balanço a que ele pertence; o valor em reais não é enviado à IA. Custos indiretos, como administração, canteiro e taxas, ela deixa sem pacote. Orçamentos grandes vão em lotes de 300 itens, com o andamento na tela ("lote 2 de 5") e a opção de cancelar os lotes seguintes; cada clique lê até 3.000 itens. As sugestões entram só na tela, sem gravar nada: cada item sugerido ganha o selo "Sugestão da Claudia", com "confira" quando ela ficou em dúvida, e todos aparecem juntos no quadro "Sugestões da Claudia", com os duvidosos primeiro. O engenheiro da obra confere, troca o pacote onde estiver errado (ou devolve o item a "Não apropriado") e clica em "Salvar"; "Desfazer sugestões" devolve de uma vez os itens sugeridos a não apropriados. O selo some quando a pessoa mexe no item ou salva. O uso da Claudia aqui conta no mesmo limite mensal de IA da obra e da pessoa.

## Buscar do Sienge
Na visão Custos, o botão "Buscar do Sienge" aparece para quem pode editar (planejador, gestor e admin). Ele lê o orçamento do empreendimento do Sienge ligado à obra; o sistema só consulta o Sienge, nada é alterado lá.
- **Ligação da obra**: é feita uma vez, pelo administrador, em Configurações da obra, seção "Orçamento do Sienge" (escolhe o empreendimento; o orçamento da obra fica no empreendimento "(ENG)"). Sem a ligação, o diálogo avisa "Esta obra ainda não está ligada a um empreendimento do Sienge" e mostra o link "Abrir Configurações da obra".
- **Leitura**: ao abrir, o diálogo mostra "Lendo o orçamento no Sienge…"; um orçamento grande leva cerca de um minuto. A leitura fica guardada por 15 minutos e vale para todos da obra, para poupar a cota de consultas ao Sienge; nesse tempo o botão mostra "Ler de novo às HH:MM" e só depois busca outra vez.
- **Nível de detalhe**: "Por grupo de serviço" (padrão e recomendado: cada grupo do orçamento, como "ALVENARIA DE VEDAÇÃO - Mão de Obra / Serviços", vira uma linha com a soma dos itens dele) ou "Item a item" (cada insumo ou serviço vira uma linha, com o grupo na frente da descrição).
- **Unidades construtivas**: a tabela lista as unidades do orçamento no Sienge (Projetos, Edificação, Máquinas e equipamentos…) com linhas e valor; desmarque as que não devem vir, por exemplo as de custo indireto. Itens com valor zero no Sienge ficam de fora.
- **Prévia**: uma linha diz quantas linhas vêm, o total, quantas são novas, atualizadas e iguais, e quantos itens saem da tela.
- **"Trazer N linhas"** põe as linhas na tela, sem gravar: as novas entram como não apropriadas, para apontar ao pacote à mão ou com "Sugerir com a Claudia". Só "Salvar" grava.
- **Nova busca**: cada linha é reconhecida pelo código, que leva a unidade construtiva na frente ("UC7 03.001.004"). O item que já estava apropriado mantém o pacote e só atualiza a descrição e o valor. Os itens do Sienge das unidades marcadas que não vieram na busca (saíram do orçamento, zeraram ou estavam em outro nível de detalhe) saem da tela, para o custo não contar duas vezes. Ao trocar o nível de detalhe, a linha nova herda a apropriação do mesmo ramo quando ele estava todo apropriado: num pacote só, ou repartida entre pacotes na mesma proporção; com alguma parte do ramo sem pacote, a linha entra como não apropriada.
- **Item repartido entre pacotes**: o mesmo código pode aparecer em vários pacotes, uma linha em cada (como nos pesos do Prevision). A busca trata essas linhas como um item só: se o valor mudou no Sienge, o valor novo é repartido entre elas na mesma proporção de antes, e a repartição continua.
- Itens digitados ou colados da planilha (código sem "UC") nunca são mexidos pela busca. Se o mesmo orçamento já tinha sido colado da planilha, exclua esses itens para o custo não contar duas vezes.
- Mensagens: "O usuário de API do Sienge não tem esta consulta liberada" pede liberar as "Planilhas de Orçamento" no Painel de Integrações do Sienge; "Sienge não configurado" indica que faltam as variáveis do Sienge no servidor (é com quem administra o servidor); "Limite de consultas ao Sienge atingido" pede esperar um minuto.
- Se o avanço ou o IDP não batem com o Prevision (que pesa pelo financeiro, como o peso por custo daqui): confira o que está apropriado a cada pacote e a linha de base de referência.`,
  },
  {
    id: 'longo-prazo-custo-indireto-rateio',
    title: 'Custo indireto (itens não apropriados) em partes iguais e "Ratear" um item entre vários pacotes na visão Custos',
    summary: 'Custo indireto em partes iguais entre os pacotes e "Ratear": um item do orçamento repartido entre vários pacotes.',
    keywords: [
      'custo indireto',
      'custos indiretos',
      'rateio',
      'ratear',
      'ratear entre pacotes',
      'ratear selecionados',
      'repartir item',
      'dividir item do orçamento',
      'apropriar em vários pacotes',
      'proporcional',
      'não apropriado',
      'não apropriados',
      'partes iguais',
      'balancim',
      'instalações provisórias',
      'agilean',
    ],
    screen: 'longo-prazo',
    body: `## Custo indireto
Desde 15/12/2026, o que fica em "Não apropriados" na visão Custos é o **custo indireto** da obra (canteiro, instalações provisórias, projetos, equipe da obra, taxas): os itens do orçamento sem pacote de serviço.
- Ele entra no peso repartido em **partes iguais** entre os pacotes de serviço com blocos, como no Agilean. Dentro de cada pacote, a parte dele se reparte entre os blocos pela duração, como o custo próprio.
- O cartão **"Custo indireto · não apropriado"** fica sempre à vista no alto da visão Custos: o total, quantos itens são e quanto cada pacote recebe ("em partes iguais: R$ X em cada um dos N pacotes com blocos"). Sem item sem pacote, ele mostra R$ 0,00.
- Na tabela dos pacotes, embaixo do custo de cada pacote, aparece "+ R$ X indireto": a parte igual que ele recebe. A coluna "Peso" já conta essa parte.
- O cartão "Custo apropriado" mostra o custo dos pacotes com blocos e, com indireto, o total que vai ao peso ("com o indireto, R$ Y no peso").
- Desde 22/12/2026, o peso é o custo assim que algum pacote com blocos tem item próprio; o pacote sem item próprio pesa só a parte dele no indireto. O indireto sozinho não basta: sem nenhum item apropriado a pacote com blocos, a obra segue pela duração. Item apropriado a um pacote sem blocos continua fora do peso.
- Antes de 15/12/2026, o item sem pacote ficava fora do peso. Por isso o IDP e o avanço físico pelo custo podem ter mudado um pouco nas obras com itens não apropriados.
- Nos Dashboards, o valor agregado e o valor planejado em reais contam o custo indireto também.

## Ratear um item entre vários pacotes
Para a linha do orçamento que serve a alguns pacotes só (por exemplo, os balancins entre todos os pacotes de fachada):
1. Na visão Custos, clique em **"Ratear"** no item: na lista "Não apropriados" ele fica ao lado da escolha do pacote; no painel "Itens do pacote", é o ícone ao lado de "Mover para…". Para vários itens de uma vez, marque-os em "Não apropriados" e use **"Ratear selecionados"**.
2. Na janela "Ratear entre pacotes", marque os pacotes que recebem o custo. O campo "Filtrar pelo nome" ajuda: digite "fachada" e use "Marcar os N mostrados".
3. Escolha o critério: **Partes iguais** (o mesmo valor para cada pacote), **Pela duração dos blocos** (na proporção dos dias úteis de cada pacote) ou **Pelo custo já apropriado** (na proporção do custo que cada pacote já tem).
4. Confira a prévia "Parte de cada pacote" (valor e %; a soma é sempre o valor do item) e clique em "Ratear em N pacotes".
5. Clique em "Salvar" na barra de baixo. Até lá nada é gravado; "Descartar" volta tudo.
- O item vira uma linha em cada pacote, com o mesmo código e a mesma descrição e a parte do valor. No painel do pacote, ele ganha o selo "rateado em N pacotes".
- O "Buscar do Sienge" trata essas linhas como um item só: se o valor mudar no Sienge, o novo valor é repartido na mesma proporção, e o rateio continua.
- Para desfazer depois de salvo, mova as partes de volta para um pacote só (ou para "Não apropriado") pelo "Mover para…" de cada linha.
- Item que não precisa ir para pacotes específicos pode ficar em "Não apropriados": já entra como custo indireto, em partes iguais entre todos os pacotes com blocos.`,
  },
  {
    id: 'longo-prazo-idp-sobre-o-previsto',
    title: 'IDP sobre o previsto (cronograma atual) ao lado do IDP da linha de base, e IDP acima de 1 com bloco atrasado',
    summary: 'IDP sobre o previsto (real ÷ cronograma atual) e IDP acima de 1 com bloco atrasado.',
    keywords: [
      'idp sobre o previsto',
      'idp em relação ao previsto',
      'idp do cronograma atual',
      'idp da linha de base',
      'idp maior que 1',
      'idp acima de 1',
      'bloco atrasado',
      'linha de base ativa',
      'reprogramação',
      'brizz',
      'atmos',
      'tauá',
    ],
    screen: 'longo-prazo',
    body: `## O que é
- Logo abaixo da conta do IDP, o cartão mostra o **IDP sobre o previsto**: o mesmo real dividido pelo previsto do **cronograma atual** (as datas como estão hoje), na mesma data da medição e no mesmo peso. Exemplo: "IDP sobre o previsto 1,02 (em dia) · 13,5% ÷ 13,2% pelo cronograma atual".
- O IDP principal continua sendo o da linha de base: é ele que dá a cor do cartão, as faixas, o "pior IDP" dos dashboards e a ordenação. O IDP sobre o previsto é informação ao lado, para ver se a obra cumpre o cronograma reprogramado.
- Leitura: IDP da linha de base abaixo de 1 e IDP sobre o previsto perto de 1 quer dizer que a obra está atrasada em relação ao que foi contratado, mas cumpre a reprogramação.
- Aparece sempre junto do IDP. Como, desde 22/12/2026, a obra sem linha de base manual não tem IDP, ela também não tem o IDP sobre o previsto.
- O cronograma atual é o de hoje (o sistema não guarda o cronograma de cada dia). Nas medições antigas, cujos blocos já foram reprogramados para as datas reais, o IDP sobre o previsto tende a 1,00.
- Aparece também no quadro "IDP por medição", na visão Custos, no PDF da medição, na impressão da Linha de Balanço, nos Dashboards (aba 0 e geral) e no resumo semanal.

## IDP acima de 1 com bloco atrasado
O IDP é da obra inteira e da última medição fechada. Um bloco atrasado na Tabela ("Previsto até hoje" acima do "Medido") não deixa o IDP abaixo de 1 se outros blocos estão adiantados no mesmo peso. A Tabela e o cartão "Avanço físico" comparam com HOJE; o IDP fica parado na data da última medição fechada até a próxima ser fechada. E, se a linha de base tem as mesmas datas do cronograma (Tabela com "Início (linha de base)" igual a "Início"), o IDP mede contra o cronograma reprogramado: confira qual linha de base está no seletor.

## A linha de base do Brizz, do Atmos e do Tauá
No Brizz, no Atmos e no Tauá, desde 12/12/2026, é "Prevision — linha de base ativa (12/12/2026)": as linhas de base gravadas nas cargas (Brizz e Tauá em 23/11, Atmos em 11/11) eram a cópia do cronograma do Prevision naquele dia, com as mesmas datas do planejamento, e o IDP saía contra o próprio cronograma. Com a linha de base ativa, o Brizz foi de 1,02 para 0,96 (o número do Prevision), o Atmos de 0,96 para 0,92 e o Tauá de 1,37 para 1,61 (a linha de base ativa do Tauá no Prevision é mais tarde que o cronograma atual). As linhas de base antigas continuam na lista, para comparação.`,
  },
  {
    id: 'longo-prazo-custos-pesos-prevision',
    title: 'Custos pelos pesos do Prevision: itens do Sienge repartidos entre os pacotes',
    summary: 'Como os custos do Atmos e do Essenza foram apropriados pelos pesos de orçamento do Prevision, e o que fica de fora.',
    keywords: [
      'pesos do prevision',
      'peso do prevision',
      'custos do prevision',
      'orçamento do prevision',
      'rateio dos indiretos',
      'sem custo no prevision',
      'item repartido',
      'peso zero',
    ],
    screen: 'longo-prazo',
    body: `## O que foi feito
Desde 02/12/2026, no Atmos e no Essenza, os itens do Sienge da visão Custos estão apropriados pelos pesos de orçamento do Prevision, os mesmos que o Prevision usa no avanço financeiro. Por isso essas obras já estão no peso por custo.
- No Prevision, cada item do orçamento é ligado às atividades com uma porcentagem: o item inteiro numa atividade, ou espalhado por várias. Aqui cada item foi repartido entre os pacotes de serviço na mesma proporção das atividades de cada pacote no Prevision. O custo de cada pacote bate com a soma das atividades dele no Prevision.
- Custos indiretos (instalações provisórias, equipe local, engenharia, equipamentos) aparecem repartidos por todos os pacotes, porque é assim que o Prevision os rateia. O mesmo código aparece em vários pacotes, cada um com a sua parte.
- O que o Prevision não distribui fica "não apropriado": unidades que ele não liga a nenhuma atividade (projetos, plantão de vendas, contingências, personalizações) e a pequena sobra dos rateios.
- Pacotes que no Prevision não têm item de orçamento ligado (peso zero lá, por exemplo grua, cremalheiras e andaimes no Atmos) ganharam o item "Sem custo no Prevision (peso zero)", de R$ 0,00, para o peso por custo valer. Digitar um valor na linha do pacote troca esse zero.
- Não há botão para isso na tela: a carga é feita pelo administrador do sistema (script import-lob-costs-prevision) e pode ser repetida quando os pesos mudarem no Prevision; a apropriação feita à mão nos itens que o Prevision distribui é substituída, e os demais itens não mudam.
- No Brizz a carga não foi feita: o orçamento importado no Prevision tem códigos diferentes do orçamento atual do Sienge, e parte dos pesos não casa com os itens. Tauá não tem pesos de orçamento no Prevision; Blentt e Mozine não estão no Prevision.

## Item repartido e o "Buscar do Sienge"
O "Buscar do Sienge" trata as linhas de mesmo código como um item só: se o valor mudou no Sienge, o valor novo é repartido entre os pacotes na mesma proporção de antes, e a repartição do Prevision continua. A soma das linhas de um item é sempre o valor dele no Sienge.

## Por que o IDP mudou
Com o custo apropriado aos pacotes, o avanço físico, o previsto até hoje, as Medições e o IDP passam para o peso por custo (desde 22/12/2026 basta um pacote com orçamento próprio; o pacote sem orçamento próprio pesa só a parte do indireto). Por isso, nessas obras, o IDP deixou de ser o do peso por duração e ficou mais perto do que o Prevision mostra no avanço financeiro.`,
  },
  {
    id: 'longo-prazo-bloco-linhas-restricoes-detalhes',
    title: 'Linha de Balanço: datas da linha de base, linhas vermelhas do bloco, restrições e suprimentos do serviço e janela de detalhes',
    summary:
      '"Informações da tarefa" (clique no bloco): datas, duração, predecessoras, medição, restrições e anotações; linha de base na Tabela; linhas do que prende o bloco.',
    keywords: [
      'suprimentos no painel do bloco',
      'aba suprimentos do bloco',
      'pacotes de compra no painel',
      'linhas vermelhas',
      'linha vermelha fina',
      'o que prende o bloco',
      'restrições do serviço',
      'restrições do bloco',
      'informações da tarefa',
      'clicar no bloco',
      'janela da tarefa',
      'mudar predecessora',
      'alterar duração do bloco',
      'alterar datas do bloco',
      'duplo clique',
      'dois cliques',
      'janela de detalhes',
      'detalhes da atividade',
      'predecessoras no gráfico',
      'início da linha de base',
      'término da linha de base',
      'datas da linha de base',
    ],
    screen: 'longo-prazo',
    body: `## Datas da linha de base na Tabela e no painel

Desde 08/12/2026, a **Tabela** tem sempre as colunas "Início (linha de base)", "Término (linha de base)" e "Desvio (dias úteis)", e a janela **"Informações da tarefa"** tem, na aba Geral, o quadro "Linha de base" com "Início (base)", "Término (base)" (com a duração em dias úteis) e "Desvio", com o nome da linha de base embaixo. Antes elas só apareciam com uma linha de base escolhida no seletor. As datas vêm da linha de base escolhida no seletor "Linha de base" ou, sem escolha, da manual mais recente, a mesma do IDP: a opção vazia do seletor diz "IDP e datas: <nome>", e o cabeçalho da coluna mostra o nome ao passar o mouse. As automáticas só valem quando escolhidas. Bloco criado depois da linha de base mostra "não estava na linha de base"; sem nenhuma para comparar (nenhuma escolhida e nenhuma manual), as datas ficam "—". O gráfico só desenha o tracejado da linha de base quando ela é escolhida. Desde 22/12/2026 (pedido do usuário), a janela mostra também, logo abaixo do título e em qualquer aba, "Linha de base: início → término · N dias úteis · “nome”" (ou "este bloco não está em “nome”", ou "nenhuma manual"), e a dica que aparece ao passar o mouse sobre o bloco traz a linha "Linha de base" com as datas e o desvio mesmo sem linha de base escolhida no seletor (pela mesma linha de base da Tabela, sem o tracejado).

## Um clique: o que prende o bloco

Desde 24/11/2026, ao clicar num bloco da visão "Linha de Balanço", o gráfico desenha **linhas vermelhas finas** com seta: de cada **predecessora** até o bloco e do bloco até cada **sucessora**. São as dependências cadastradas em "Depois de" (inclusive as de "equipe segue"); só aparecem as do bloco selecionado, entre blocos visíveis no filtro, e somem enquanto você arrasta. Bloco sem dependência não ganha linha. Não confunda com o **contorno** vermelho, que marca atraso.

## Restrições do serviço na janela da tarefa

Na aba **"Restrições"** da janela "Informações da tarefa", a lista **"Restrições do serviço (N em aberto)"** mostra os cards do Quadro de Restrições (aba 1.4) ligados ao serviço do bloco: título, etiqueta (MAT, EQP, MO, SST, Método ou "Sem etiqueta", desde 01/12/2026; EQP desde 09/12/2026), sinal de prazo ("Atrasada…", "Começa em…"), coluna, data de entrega, "começar até", responsável, motivo da pausa e o começo da descrição. Clicar no título abre o card no quadro. As concluídas e canceladas ficam em "Ver N já concluídas ou canceladas". As restrições são do **serviço inteiro**, em todos os locais, como o botão "Criar pendência" do rodapé da janela, e a lista atualiza quando um card é criado por ele ou pela Claudia. Restrições avulsas ou ligadas a tarefas do médio prazo não aparecem aqui: estão no quadro. A lista só existe para quem tem o Quadro de Restrições liberado.

## Suprimentos na janela da tarefa (desde 15/12/2026)

A aba **"Suprimentos"** da janela "Informações da tarefa" substituiu a seção "Pacotes de compra" da central de compras (09/12 a 15/12/2026). Ela aparece nas obras com o cronograma de suprimentos disponível e mostra, para o **serviço** do bloco: a **atividade do macrofluxo padrão** a que ele está ligado (quem edita a obra troca a atividade ou marca "Fora do padrão"), os **insumos** dessa atividade nesta obra, cada um com a sua contratação ("começar até", situação e etapa registrada), e as **exceções da obra** ("Acrescentar insumo só nesta obra…", "Tirar desta obra", "Voltar a levar"). As gravações são na hora, fora do OK. O que se vê aqui é o mesmo da aba Suprimentos do Dashboard geral, uma obra e um serviço por vez (seções da tela "Suprimentos").

## Informações da tarefa (um clique no bloco, desde 10/12/2026)

Um clique num bloco do gráfico (sem arrastar), Enter com o bloco em foco, dois cliques ou um clique numa linha da **Tabela** abrem a janela **"Informações da tarefa"**, no molde da do médio prazo. Pedido do usuário em 10/12/2026; antes, o clique preenchia o painel "Atividade selecionada" acima do gráfico (que ficava fora da vista com o gráfico rolado) e só os dois cliques abriam uma janela. Abas:
- **Geral**: Início, Duração (dias úteis) e Término. Mudar o término refaz a duração pelos dias úteis do calendário da obra; mudar o início mantém a duração. Se as predecessoras não deixam começar tão cedo, um aviso diz a data mínima (o bloco vai para ela ao aplicar). Embaixo, a linha de base (início, término, desvio) e Equipe e Unidade, que valem para o serviço inteiro.
- **Predecessoras (N)**: tabela com tarefa (serviço · local), tipo da ligação (TI, II, TT ou IT desde 16/12/2026; a "equipe segue" fica em TI, travada; veja "Marcos e tipos de ligação"), o que ela impõe, término da predecessora e espera em dias úteis (negativa antecipa), editável, e a lixeira para retirar. Para acrescentar, o campo "buscar predecessora…", a espera e "Adicionar" (a linha nova leva a marca "nova"). Embaixo, as sucessoras e quantos blocos acompanham. Clicar no nome de uma predecessora ou sucessora abre a janela dela (só sem alteração pendente).
- **Medição**: situação (previsto até hoje × medido, atraso e motivo informado), Início real e Término real (corrigir ou limpar) e as fotos da última medição.
- **Restrições** (para quem tem o Quadro de Restrições): as restrições do serviço.
- **Suprimentos** (desde 15/12/2026, nas obras com o cronograma de suprimentos): a atividade padrão do serviço, os insumos e as contratações. Grava na hora, fora do OK.
- **Anotações**: a observação do bloco.

**OK** aplica tudo de uma vez, nesta ordem: ligações retiradas, esperas mudadas, ligações novas, o bloco (início, duração, datas reais e observação) e o serviço (equipe e unidade). As sucessoras são empurradas só se o novo término chegar nelas. Vira **um passo só no Ctrl+Z**, que volta as datas de todos os blocos que andaram e as ligações. Um aviso "Tarefa atualizada" diz quantos blocos mudaram de data. **Cancelar**, Esc ou o "X" fecham; com algo mexido, perguntam "Descartar as alterações?". Clique fora não fecha. No rodapé: "Criar pendência" (quem tem o Quadro), "Editar o pacote" (datas liberadas no cadeado) e "Excluir bloco"; os dois primeiros esperam o OK ou o Cancelar se houver alteração. Em consulta, tudo aparece sem edição e o botão é "Fechar".

**Datas travadas na janela** (desde 10/12/2026, V1.28.2): com o cadeado do gráfico fechado, início, duração, término, esperas e predecessoras aparecem apagados, só para ver, com o aviso "Datas travadas" nas abas Geral e Predecessoras e o botão **"Liberar datas"**, que abre o cadeado ali mesmo (vale para o gráfico também). Datas reais, anotações, equipe, unidade, pacotes de compra e "Excluir bloco" não dependem da trava.`,
  },
  {
    // Marcos e tipos de ligação (16/12/2026, pedido da Giovanna, regras 17 a 24 do modelo): uma seção só, para o
    // índice do manual (que vai em todo prompt) crescer pouco; as telas citadas são as da aba 1.1.
    id: 'longo-prazo-lob-marcos-tipos-ligacao',
    title: 'Linha de Balanço: marcos (losango ou obra inteira, prazo, cumprido) e tipos de ligação TI, II, TT e IT',
    summary: 'Marco (losango ou linha da obra inteira, prazo, cumprido, sem peso) e os tipos de ligação TI, II, TT e IT com a espera.',
    keywords: [
      'marco',
      'marcos',
      'criar marco',
      'marco da obra inteira',
      'losango',
      'linha vertical tracejada',
      'prazo do marco',
      'marco cumprido',
      'marco atrasado',
      'próximos marcos',
      'tipo de ligação',
      'tipos de ligação',
      'início a início',
      'término a término',
      'início a término',
      'ii tt it',
      'espera negativa',
      'ligações reais do prevision',
    ],
    screen: 'longo-prazo',
    body: `## O que é um marco
Desde 16/12/2026 (pedido da Giovanna), a Linha de Balanço tem marcos. Marco é um bloco de duração zero, com nome, data e ligações: um evento de um dia só, como habite-se, vistoria ou entrega. Num local, ele aparece como um **losango** na linha do local, na cor do serviço. O **marco da obra inteira** não tem local: vira uma **linha vertical tracejada** que corta todos os locais, com o nome no alto. Um mesmo marco pode ir para vários locais, como a "Vistoria de liberação" (um losango em cada um).

## Como criar
Em **"Nova tarefa"**, escolha o Tipo **"Marco"** (o "Bloco" é o de sempre). Preencha o nome (um marco que a obra já tem ou um novo), os locais (marque vários para pôr o mesmo marco em cada um, ou "Obra inteira (linha vertical)", que vale sozinha; cada marco tem uma "Obra inteira" só), a data, o **prazo** (opcional) e, se quiser, a predecessora com o tipo da ligação. O pacote de um marco tem sempre duração zero, também no "Editar o pacote". Arrasta-se como um bloco.

## A data pelas ligações
Como no Project: ligado por TI, o marco cai no **último dia** da predecessora, e a sucessora de um marco começa no dia útil seguinte. Com predecessora, a data sai da ligação e o campo mostra a conta; sem predecessora, o marco fica na data digitada e pode ser arrastado.

## Prazo e atraso
O prazo é opcional. Se a data do marco passar do prazo, ele fica **vermelho** com os dias úteis além do prazo ("+3 d.u."), e entra na lista **"Atrasos"** da aba 1.1, que também traz o marco cujo dia passou sem ser cumprido. Na **Tabela**, o marco da obra inteira aparece como o local "Obra inteira", acima do local mais alto, e entra a coluna "Prazo" quando algum marco tem prazo. A janela "Informações da tarefa" de um marco diz "Marco", mostra uma data só, o prazo e, em vermelho, quanto passou dele.

## Medição e peso
Na medição, o marco é só **"Cumprido"** ou não, sem percentual no meio: marcar a caixa grava 100% e a data real é uma só, "Cumprido em". Como todo avanço, pede foto. O marco **não pesa** no avanço físico, no previsto até hoje, no IDP nem na Curva S: o peso dele é zero.

## Onde os marcos aparecem fora da aba 1.1
- **"Próximos marcos"** no quadro da Linha de Balanço da aba 0 (Dashboard da obra), no Dashboard geral e nos dois PDFs: até cinco por obra, com dia, nome, local ou "Obra inteira", prazo e situação ("sem prazo", "dentro do prazo", "N d.u. além do prazo", "atrasado N d.u." ou "cumprido em dd/mm"), e "e mais N" quando há mais.
- **Resumo de sábado por e-mail**: os marcos cumpridos na semana e os que estão além do prazo.
- **Claudia**: ela lista os marcos, os próximos e os atrasados de cada obra, e as ligações que não são TI.

## Os quatro tipos de ligação
Os mesmos nomes do médio prazo:
- **TI · término → início** (o padrão): a sucessora só começa depois que a predecessora termina.
- **II · início → início**: a sucessora começa N dias úteis depois de a predecessora começar, sem esperar ela acabar.
- **TT · término → término**: a sucessora termina N dias úteis depois de a predecessora terminar.
- **IT · início → término**: a sucessora termina N dias úteis depois de a predecessora começar. É raro.

A **espera** conta em dias úteis do calendário da obra; negativa antecipa (sobrepõe). O rótulo curto junta os dois: "II+4", "TT−2"; a TI sem espera não leva rótulo. As ligações de antes de 16/12/2026 viraram TI **sem mudar nenhuma data**, e a **"equipe segue"** (o ritmo entre os locais do mesmo serviço) é sempre TI.

## Onde se escolhe o tipo
Na coluna **"Tipo"** da aba Predecessoras da janela "Informações da tarefa" (com a coluna "O que ela impõe"), nas predecessoras do **"Editar o pacote"**, na predecessora da **"Nova tarefa"** e na janela da predecessora do **editor de fluxos** da empresa (o tipo vai junto no lançamento). As **linhas vermelhas** do bloco selecionado saem do início ou do término, conforme o tipo, com o rótulo ("II+4").

## Empurrar, folgas e caminho crítico
A regra de empurrar é a mesma de antes: quando a predecessora anda, a sucessora só é empurrada se ficar antes do mínimo que a ligação pede, e a folga dada à mão fica. O caminho crítico, as folgas e o "Remover folgas" contam o tipo de cada ligação.

## Ligações do Prevision
Desde 16/12/2026, a importação do Prevision grava o **tipo real** de cada ligação (TI, II, TT ou IT), com a espera do Prevision em dias úteis. Antes, toda ligação virava TI com uma espera calculada, que só batia com as datas do dia da importação. Nas obras já importadas (Atmos, Brizz, Essenza e Tauá) **nada muda sem pedido**: o administrador pode refazer as ligações de uma obra com o tipo real; antes de gravar, sai a lista dos conflitos (ligações cuja espera do Prevision empurraria algum bloco, gravadas com a espera que cabe hoje) e dos blocos que andariam. Nenhuma data muda nessa troca. Blentt e Mozine vêm do Agilean, que não traz ligações: as deduzidas continuam TI.`,
  },
  {
    id: 'longo-prazo-lob-pacote',
    title: 'Linha de Balanço: mover o pacote inteiro (Arrastar: Pacote | Bloco) e editar o pacote em massa',
    summary: 'Chave Pacote | Bloco (mover todos os locais do serviço) e "Editar o pacote": duração, ritmo e predecessoras em massa.',
    keywords: [
      'pacote',
      'mover pacote',
      'mover o pacote inteiro',
      'arrastar o pacote',
      'arrastar pacote ou bloco',
      'modo pacote',
      'modo bloco',
      'alt arrastar',
      'todos os pavimentos juntos',
      'todos os pavimentos',
      'todos os locais de uma vez',
      'deslocar todos juntos',
      'editar o pacote',
      'em massa',
      'configuração em massa',
      'mesma duração',
      'mesma predecessora',
      'mesma lógica de predecessoras',
      'predecessoras em massa',
      'encadear',
      'manter os inícios',
      'substituir as ligações',
      'somar às ligações',
      'blocos iniciados',
      'antes da edição do pacote',
      'claudia move o pacote',
    ],
    screen: 'longo-prazo',
    body: `## Para que serve
Desde 25/11/2026 (pedido do Jorge Lucas, do Atmos), a Linha de Balanço move e configura o **pacote inteiro**. Pacote é o serviço, com todos os blocos dele nos locais da obra. Antes era preciso arrastar ou editar pavimento por pavimento.

## A chave "Arrastar: Pacote | Bloco"
Fica no cabeçalho do gráfico, ao lado do cadeado. Abre em **Pacote**, e a escolha fica guardada neste navegador, para cada pessoa. Arrastar só funciona com as datas liberadas no cadeado; o perfil de consulta não vê a chave e não arrasta.
- **Pacote**: clicar num bloco destaca o serviço em todos os locais, e arrastar qualquer bloco dele move todos os blocos **não iniciados** do mesmo serviço o mesmo número de dias úteis. O ritmo entre os locais não muda, e nenhum bloco cai em dia sem trabalho do calendário da obra.
- **Bloco**: arrastar move só aquele bloco, como antes. No modo Pacote, **Alt + arrastar** também move só o bloco, sem trocar a chave.
- **Bloco iniciado** fica onde está: é o que tem início real, que a medição preenche no primeiro avanço acima de 0%.

## Regras do movimento do pacote
- **Para a frente**: as sucessoras de outros pacotes são empurradas só quando é preciso, isto é, quando o pacote invadiria a espera delas. As que têm folga ficam onde estão.
- **Para trás**: o pacote inteiro para quando o primeiro bloco encosta numa predecessora de fora (o fim dela mais a espera). O aviso diz qual.
- As sucessoras nunca são puxadas para trás. A folga que se abre aparece no aviso.
- **Teclado**: com um bloco selecionado no modo Pacote, as setas ← e → movem o pacote 1 dia útil, e Shift + seta, 1 semana.
- Um arrasto é uma gravação só e um Ctrl+Z só: "Desfazer" volta o pacote e as sucessoras empurradas de uma vez, e "Refazer" (Ctrl+Shift+Z ou Ctrl+Y) o leva de novo.

## O botão "Editar o pacote"
Fica no rodapé da janela "Informações da tarefa" (clique no bloco). Só aparece com as datas liberadas no cadeado; quem só consulta não vê o botão. A janela tem:
- **Pacote**: o serviço do bloco selecionado.
- **Locais**: todos vêm marcados; use "Todos", "Nenhum" ou marque um a um. Os blocos já iniciados ficam de fora.
- **Duração**: vazio mantém a duração de cada bloco; preenchido, aplica N dias úteis em todos os locais marcados.
- **Ritmo**: "Encadear" (padrão) deixa o primeiro local onde está e faz cada um dos seguintes começar depois do término do anterior mais a espera, na ordem de hoje pela data de início. Pode trazer locais para trás, mas nunca antes de uma predecessora de fora, e as ligações "equipe segue" do pacote passam a ter essa espera. "Manter os inícios" não mexe no início dos blocos.
- **Predecessoras de outros pacotes**: cada linha tem o pacote, o local (o mesmo local, de 1 a 3 abaixo ou de 1 a 3 acima) e a espera em dias úteis. Escolha "Substituir as ligações que vêm desses pacotes" (padrão) ou "Somar às ligações atuais". Local sem bloco correspondente é pulado e aparece listado; regra que fecha ciclo é recusada ("Essa lógica fecha um ciclo entre os pacotes").
- **Prévia**: os blocos que mudam, as ligações que entram (+) e saem (−), as sucessoras empurradas, as folgas novas e o término do pacote e da obra.
- **"Aplicar"** grava tudo ou nada. Antes, o sistema guarda a linha de base automática "Antes da edição do pacote dd/mm/aaaa".
- **Desfazer**: Ctrl+Z desfaz a edição inteira (datas e ligações) enquanto a tela estiver aberta, e Ctrl+Shift+Z refaz. Depois, a linha de base automática devolve as datas, mas não as ligações.

Outros avisos: "Marque ao menos um local", "Os locais marcados só têm blocos já iniciados, que não entram na edição em massa", "A predecessora precisa ser de outro pacote. A ordem entre os locais do próprio pacote é o ritmo" e "Nada a mudar: o pacote já está assim".

## Atmos: ligações da importação
No Atmos, as ligações entre os blocos foram deduzidas na importação do Prevision. Elas vão ser trocadas pelas ligações reais do Prevision depois que o Jorge Lucas conferir a lista de conflitos, o que ainda não foi feito. Até lá, mover e editar o pacote usam as ligações deduzidas. Desde 16/12/2026 a troca pode gravar também o tipo real de cada ligação (II, TT, IT), quando o administrador pedir (veja "Marcos e tipos de ligação").

## A assistente não move nem edita pacotes
A assistente de IA não move pacotes, não muda datas e não edita o pacote pelo chat; isso fica para uma próxima etapa. Ela também não propõe mudanças no cronograma. Quem pedir deve usar a tela: a chave "Arrastar: Pacote | Bloco" e o botão "Editar o pacote", na visão "Linha de Balanço".`,
  },
  {
    id: 'longo-prazo-lob-nova-tarefa-folgas-excluir',
    title: 'Linha de Balanço: nova tarefa à mão, remover folgas e excluir vários blocos',
    summary: 'Criar um bloco sem lançar fluxo (Nova tarefa), recalcular o cronograma (Remover folgas) e excluir vários blocos marcados.',
    keywords: [
      'nova tarefa',
      'criar tarefa',
      'criar bloco',
      'novo bloco',
      'sem fluxo',
      'pavimento que não se repete',
      'remover folgas',
      'tirar folga',
      'recalcular cronograma',
      'o mais cedo possível',
      'excluir vários',
      'excluir blocos',
      'apagar blocos',
      'marcar blocos',
      'seleção múltipla',
    ],
    screen: 'longo-prazo',
    body: `Desde 02/12/2026 (pedidos do usuário), na visão "Linha de Balanço", para quem edita (perfil de consulta não vê os botões).

## Nova tarefa
O botão "Nova tarefa", ao lado de "Lançar fluxo", cria um bloco à mão, sem lançar um fluxo: útil nos pavimentos que não se repetem (térreo, cobertura, ático). Duplo clique numa área vazia do gráfico abre a mesma janela já com o local da linha e o dia do ponteiro.
- Serviço: um da obra ou "+ Novo serviço…" (nome e cor; nome repetido é recusado).
- Local: o local em que o serviço já tem bloco aparece desabilitado, porque cada serviço tem um bloco por local.
- Início (vai para o dia útil seguinte se cair em dia sem trabalho), duração em dias úteis (sugere a mais comum do serviço) e, se quiser, uma predecessora com espera. A janela mostra o término e, se a predecessora obrigar, a data em que o bloco vai começar.
- "Criar tarefa" grava o serviço novo (se houver), o bloco e a ligação, nessa ordem, e seleciona o bloco. Os demais dados (equipe, observação, mais predecessoras) se editam na janela "Informações da tarefa" (clique no bloco). Sem locais cadastrados, o botão pede para cadastrá-los primeiro.

## Remover folgas
O botão "Remover folgas", no cabeçalho do gráfico (ao lado de "Caminho crítico"), recalcula o cronograma "o mais cedo possível": cada bloco **não iniciado** que tem predecessora passa a começar logo depois dela (término da predecessora + espera, em dias úteis do calendário da obra). Isso tira a folga dada à mão e corrige o bloco que estava antes do fim das predecessoras. Bloco sem predecessora e bloco já iniciado (com início real) ficam onde estão; as durações não mudam.
- Antes de gravar, pergunta mostrando quantos blocos mudam, quantos antecipam, quantos vão para depois e o término da obra antes e depois.
- O sistema guarda antes a linha de base automática "Antes de remover folgas <data>" e grava tudo de uma vez; Ctrl+Z (ou "Desfazer") devolve as datas enquanto a tela estiver aberta.
- Sem nada a mudar: "Nenhuma folga para remover". Sem dependências, o botão fica desabilitado.
- Vale com as datas travadas (a pergunta protege).

## Excluir vários blocos
Marque os blocos com **Ctrl+clique** (⌘+clique no Mac) ou **Shift+clique** no gráfico (contorno vermelho tracejado; clicar de novo desmarca), ou pelas caixas de marcar da **Tabela** (a do cabeçalho marca ou desmarca todos os blocos à vista, isto é, dos filtros de serviço e local). Aparece a barra "N blocos marcados" com "Excluir N blocos" e "Desmarcar"; a tecla Delete faz o mesmo que "Excluir".
- A pergunta lista os blocos e avisa que as dependências deles também saem. Desde 16/12/2026, Ctrl+Z ("Desfazer") traz de volta, de uma vez, os blocos e as ligações enquanto a tela estiver aberta.
- Bloco já medido não se exclui: fica de fora e a barra diz quantos.
- Vale com as datas travadas.

A Claudia não cria, não exclui blocos nem remove folgas pelo chat; quem pedir deve usar estes botões.`,
  },
  {
    id: 'longo-prazo-lob-historico',
    title: 'Histórico da Linha de Balanço: quem alterou, o que mudou e quando',
    summary: 'Botão "Histórico": as últimas 100 alterações da Linha de Balanço, com quem fez, o que mudou e quantos blocos.',
    keywords: [
      'histórico',
      'histórico da linha de balanço',
      'histórico de alterações',
      'quem alterou',
      'quem mexeu',
      'quem mudou',
      'o que mudou',
      'últimas alterações',
      'autor da alteração',
      'quem moveu o bloco',
      'registro de alterações',
    ],
    screen: 'longo-prazo',
    body: `## Onde fica
Botão **"Histórico"**, na barra de ações da Linha de Balanço, ao lado de "Calendário" (desde 25/11/2026). Abre uma gaveta com as **últimas 100 alterações** da Linha de Balanço da obra, da mais recente para a mais antiga.

## O que cada linha mostra
- **Quando**: data e hora.
- **Quem**: a pessoa que fez a alteração.
- **O que mudou**: uma frase, por exemplo um pacote movido ou editado, um bloco arrastado ou o calendário alterado.
- **Blocos**: quantos blocos a alteração mexeu.

## O que não aparece
- Alterações anteriores a 25/11/2026: antes disso o sistema não guardava quem fez cada mudança.
- As medições: cada medição já tem o autor dela, na visão "Medições".
- Os valores de custo: as mudanças na visão Custos entram só como contagem, sem valores.

## Para voltar atrás
O histórico só mostra; ele não desfaz. Para voltar atrás, use "Desfazer" (Ctrl+Z) enquanto a tela estiver aberta (desde 16/12/2026 vale para lançamentos, exclusões, ligações, calendário e pacotes, além das datas; entra no histórico como "Desfez: …" ou "Refez: …") ou restaure uma linha de base, como as automáticas "Antes do lançamento…", "Antes da edição do pacote…" e "Antes da mudança de calendário…".

## Pela assistente
A assistente geral dos administradores, ao consultar a Linha de Balanço de uma obra, traz também as 10 alterações mais recentes: quando, quem, o que mudou e quantos blocos. A assistente do painel da obra não lê a Linha de Balanço; para ela, o caminho é o botão "Histórico".`,
  },
  {
    id: 'longo-prazo-curva-s',
    title: 'Curva S e progresso mensal',
    summary: 'Avanço acumulado mês a mês: linha de base, previsto e realizado.',
    keywords: [
      'curva s',
      'curva de avanço',
      'progresso mensal',
      'avanço mensal',
      'previsto e realizado',
      'linha de base previsto realizado',
      'desvio em pontos percentuais',
    ],
    screen: 'longo-prazo',
    body: `# Curva S da Linha de Balanço
Fica na aba 1.1, na visão "Curva S", ao lado de "Medições". Todos os perfis podem ver; nada se edita ali.

## O que mostra
- **Curva S — avanço acumulado**: o avanço físico da obra, mês a mês, em três séries. A linha de base (tracejada, cinza) são as datas guardadas; o previsto é o cronograma atual da Linha de Balanço; o realizado vem das medições salvas, com um ponto em cada mês que teve medição. Uma linha vertical marca hoje.
- **Progresso mensal**: barras com o ganho de cada série no mês.
- **Mês a mês**: tabela com os mesmos números e o desvio entre realizado e previsto em pontos percentuais.
- **Cartões**: realizado, previsto e linha de base na data da última medição.

## Regras
- O valor de cada mês é o do último dia do mês.
- A medição em aberto não entra. Mês sem medição nova repete a última, sem ponto na curva e com ganho zero. Meses futuros e meses anteriores à primeira medição ficam sem realizado; por isso o primeiro mês medido concentra todo o realizado até ali.
- A linha de base é escolhida no seletor da própria visão. Sem escolha, vale a referência dos indicadores (a do cadeado; sem ela, a manual mais recente), como no IDP. Obra sem linha de base mostra só previsto e realizado.
- O peso é o mesmo do avanço físico e do IDP: pelo custo quando a obra tem orçamento apropriado aos pacotes (o pacote sem orçamento próprio pesa só a parte do indireto), senão pela duração. A tela diz qual está valendo.
- As datas seguem o calendário de dias úteis da obra.

## Limites
- Não há curva financeira (custo realizado) nem exportação da curva.
- A curva da visão "Vagões" é outra: sai dos lançamentos dos vagões, não da Linha de Balanço.`,
  },
  {
    id: 'longo-prazo-gantt-legalizacao',
    title: 'Gantt de legalização: os 12 meses até a entrega, com o caminho crítico da obra e a legalização por órgão',
    summary: 'Gantt de legalização: criar pela entrega, modelo ATR, resumo, caminho crítico, alterar entrega e trazer da Linha de Balanço.',
    keywords: [
      'gantt de legalização',
      'legalização',
      'terminalização',
      'habite-se',
      'avcb',
      'corpo de bombeiros',
      'concessionárias',
      'cartório',
      'cnd da obra',
      'entrega das chaves',
      'entrega contratual',
      'entrega prevista',
      'alterar entrega',
      'modelo atr',
      'janela de 12 meses',
      'caminho crítico da obra',
      'trazer da linha de balanço',
      'linhas lb',
    ],
    screen: 'longo-prazo',
    body: `## Para que serve
A visão "Gantt de legalização" (barra de visões da aba 1.1, depois de "Medições") é o cronograma dos 12 meses até a entrega da obra: o caminho crítico da obra e a legalização por órgão até as chaves. Responde se a entrega cabe na data prometida ao cliente e, se não cabe, que cadeia de tarefas a empurra. Um Gantt por obra, vivo até a entrega (não há um por mês).

## É o mesmo cronograma do médio prazo
Tabela e Gantt no padrão do MS Project, com o mesmo cálculo, linha de base, desfazer, "Informações da tarefa" e "Exportar para o Project (.xml)" da aba 1.2: o que o manual do médio prazo diz sobre editar a grade, predecessoras, restrições e prazo final vale aqui. Muda: o horizonte é a janela de 12 meses antes da entrega (entrega em 30/09/2027 dá 01/10/2026 a 30/09/2027), sombreada no Gantt; o zoom abre em meses; a coluna "Folga total" vem à mostra. Tarefa que começa antes da janela (projeto de incêndio, aprovação na concessionária) continua no cálculo; o filtro "Fora da janela" mostra quais.

## Criar o Gantt
Obra sem Gantt mostra o botão "Criar Gantt de legalização" (o perfil de consulta não o vê). O diálogo pede:
- **"Entrega contratual"**: a data prometida ao cliente, sem a tolerância de 180 dias do contrato. Ela vira o "Prazo final" do marco "Entrega das chaves", e logo abaixo aparece a "Janela" que ela abre.
- **"Partir de"**: "Modelo ATR de legalização" (abaixo) ou "Em branco", só com o marco "Entrega das chaves" e o prazo final.
- **"Linha de Balanço"**: caixa que vem marcada; com ela, o botão vira "Criar e revisar a Linha de Balanço" e a lista do "Trazer da Linha de Balanço" abre logo depois.
- **"Prévia"** (primeira tarefa, entrega prevista, críticas) e "Nome (opcional)".
Um segundo Gantt na obra é recusado ("Esta obra já tem um Gantt de legalização").

## O modelo ATR
São 38 linhas em dois grupos, mais o marco final:
- **"Caminho crítico da obra"**: alvenaria e contrapiso dos últimos pavimentos, instalações, fachada, sistema de incêndio, elevadores, acabamentos internos, áreas comuns, limpeza final, vistoria interna de terminalidade e vistoria com os clientes.
- **"Legalização"**, com um grupo por órgão: Corpo de Bombeiros (laudos, protocolo, vistoria e AVCB), Concessionárias (energia, água e esgoto, gás e licença dos elevadores), Prefeitura (documentos, protocolo, vistoria e Habite-se), Receita Federal (aferição e CND da obra) e Cartório e condomínio (averbação, instituição do condomínio, assembleia de instalação e manuais do proprietário).
- **"Entrega das chaves"**, o marco que carrega o prazo final.
As esperas de órgão estão em dias corridos. O modelo é montado de trás para frente: as tarefas sem predecessora ganham "Não iniciar antes de" calculado para a rede terminar na entrega (ou no dia útil anterior); daí em diante o cálculo anda para a frente, como no Project. As durações são ponto de partida: revise-as com a equipe. Depois de criado, o Gantt é seu, e mudar o modelo não mexe nele.
Para ver tudo de um órgão, expanda o grupo dele. O responsável vai em "Nomes dos recursos", com as equipes da obra (cadastre despachante e projetista de incêndio como equipes nas Configurações da obra).

## O resumo do topo e o caminho crítico
Acima do cronograma ficam cinco números: "Entrega contratual"; "Entrega prevista", com os dias úteis depois ou antes do prazo; "Caminho crítico", com as tarefas críticas e a folga do marco da entrega; "Marcos de legalização" cumpridos; e "Próximo marco", que seleciona a tarefa ao ser clicado. Marco de legalização é toda tarefa de duração zero dentro do grupo "Legalização" (AVCB emitido, Habite-se emitido, CND da obra emitida…); cumprido é o que está em 100%. Não renomeie os grupos "Legalização" e "Caminho crítico da obra": o resumo e o "Trazer da Linha de Balanço" os acham pelo nome.
O caminho crítico vem ligado. Crítica é a tarefa com folga total menor ou igual a zero, como no Project. O prazo final não segura a data: quando a rede passa da entrega contratual, o marco fica vermelho, a folga fica negativa e a cadeia inteira que atrasa aparece com a mesma folga negativa. Aí surge o aviso vermelho "A entrega prevista passa N dias úteis do prazo. O que empurra: …", com a cadeia de tarefas (clique num nome para selecioná-la); ele some quando a entrega prevista volta para dentro do prazo. Para recuperar a data, encurte ou ponha em paralelo uma tarefa dessa cadeia, ou revise um vínculo.

## Alterar a entrega
"Alterar entrega", no cabeçalho do cronograma, troca a data contratual (e o nome, se quiser) e grava na hora com "Salvar entrega", sem passar pelo rascunho. A janela anda junto, e o prazo final que estava na entrega antiga passa para a nova; outros prazos finais ficam. As tarefas não mudam de data: a folga passa a contar até o novo prazo. Com rascunho aberto o botão trava: salve ou descarte antes.

## Trazer da Linha de Balanço
"Trazer da Linha de Balanço" (barra de ferramentas) lista os serviços da visão "Linha de Balanço": "Locais", "Início (1º local)", "Término (último)", "% medido" (última medição salva) e "No Gantt" (linha nova, atualiza a linha LB ou fora da janela). Vêm marcados os que tocam a janela; "Trazer N linhas" confirma. Cada um vira uma linha no fim do grupo "Caminho crítico da obra", com o indicador LB, "Não iniciar antes de" no início da Linha de Balanço, duração em dias úteis e o % medido, sem vínculo: ligue-as às sucessoras (por exemplo, à "Limpeza final") e, se cobrirem "Acabamentos internos dos apartamentos", apague a do modelo.
O que for trazido é salvo sozinho em seguida, como qualquer alteração do cronograma. Trazer de novo atualiza só início, duração e % das linhas LB; nome, vínculos e as outras linhas ficam. A Linha de Balanço não mexe no Gantt sozinha: ele só muda quando você traz de novo.

## Salvar e linha de base
Como no médio prazo: a grade abre bloqueada ("Liberar edição"), cada alteração é salva sozinha (sem revisão nem motivo, desde 17/11/2026), um lembrete aparece enquanto não houver linha de base e "Definir linha de base" congela as datas gravadas, só quando você clicar.

## Criar pendência a partir de uma linha
Desde 19/11/2026, "Criar pendência", na barra de ferramentas do Gantt (ao lado de "Informações") e no rodapé de "Informações da tarefa", cria um card no "Quadro de Restrições" (aba 1.4) ligado à linha selecionada, como no médio prazo e na Linha de Balanço. Você informa só o título, a etiqueta (MAT, EQP, MO, SST ou Método, obrigatória), o tempo de execução em dias úteis e o responsável: a entrega é o dia útil anterior ao início da linha e acompanha a reprogramação (mudou a data da linha, muda a entrega do card). As anotações da linha entram na descrição do card criado sem descrição. Funciona com a grade bloqueada e não altera o cronograma.

O botão fica desabilitado, com o motivo ao passar o mouse, em tarefa-resumo e em linha nova ou com alteração ainda não salva ("Espere o cronograma salvar antes de criar a pendência"). Só aparece para quem tem o Quadro de Restrições (aba 1.4) liberado; o perfil não muda isso. No quadro, o card aparece com a origem "Gantt de legalização · nome da linha" e entra no filtro de origem "Médio prazo" (as duas origens são tarefas de cronograma). Se a linha for excluída do Gantt, o card fica com a última data gravada e avisa. No formulário "+ Nova pendência" do próprio quadro, a lista "Ligar a" ainda não oferece as linhas do Gantt de legalização: crie pelo botão do Gantt.

## Quem vê e quem edita
Quem tem a aba 1.1 (módulo "Longo prazo") vê o Gantt, sem precisar do médio prazo. Planejador, gestor e admin criam, alteram a entrega, trazem da Linha de Balanço, salvam e definem linha de base; o perfil de consulta só vê.

## Onde ele não aparece
Nesta etapa o Gantt de legalização fica só na aba 1. Não entra na lista de cronogramas do mês do médio prazo, em "Próximos 90 dias", em "Cobertura", na carga das equipes ("Equipes" e "Recursos"), na seção "Linha de base" do médio prazo, no quadro do médio prazo do dashboard nem nas respostas da assistente de IA, que não lê as tarefas dele. Ainda não há PDF do Gantt nem anexo do documento emitido (AVCB, Habite-se); para imprimir, exporte o .xml e abra no Project.`,
  },
];
