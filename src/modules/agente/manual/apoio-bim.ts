import type { ManualSection } from './types';

/** Manual das duas telas de BIM do grupo Apoio (29/10/2026): "Arquivos IFC" (repositório, envio,
 * quantitativo e visualizador) e "Modelo federado" (modelos do Orçamento 4D, desde 27/11/2026, composição e
 * exploração da cena). Escrito a partir
 * do código das telas e dos tours "Como usar"; descreve só o que está implementado. */
export const sections: ManualSection[] = [
  {
    id: 'ifc-visao-geral',
    title: 'Arquivos IFC: para que serve e como a tela está organizada',
    summary: 'O que é o repositório de modelos IFC da obra, o que cada painel e coluna mostra, como funcionam as versões e quem pode usar.',
    keywords: [
      'arquivos ifc',
      'ifc',
      'modelo bim',
      'modelo 3d',
      'repositório de modelos',
      'versões',
      'versão atual',
      'histórico',
      'disciplina',
      'quem pode',
      'não vejo a aba',
      'módulo liberado',
      'excluir modelo',
      'apagar versão',
    ],
    screen: 'ifc',
    body: `## Para que serve
A tela "Arquivos IFC" é o repositório dos modelos BIM da obra em formato IFC. Fica no grupo "Apoio" da lateral da obra (o endereço termina em /ifc). Cada disciplina (arquitetura, estrutura, instalações…) é um modelo, e cada envio de arquivo é uma versão desse modelo. Daqui saem os dados que o "Quantitativo" soma, a geometria que o "Visualizador" desenha e as versões que o "Modelo federado" combina.

O sistema trata o IFC como uma base de dados, não como um desenho. No envio, o arquivo é lido no seu navegador e dividido em duas metades: os dados (elementos, propriedades e quantidades) viram tabelas de consulta, e a geometria é convertida para um formato compacto que o 3D abre direto. As duas metades se ligam pelo GlobalId de cada elemento. Depois do envio, nenhuma tela relê o arquivo .ifc.

## Como a tela está organizada
- **Cabeçalho**: código e nome da obra, o "?" de "Como funciona: arquivos IFC", o botão "Modelo federado" (abre a outra tela) e, no canto, "Como usar", que percorre cada botão da tela.
- **Cartões de resumo**: "Modelos cadastrados", "Versões enviadas", "Pavimentos distintos", "Elementos na versão atual", "Com geometria 3D" (fica em alerta quando alguma versão está sem 3D) e "Com .ifc original guardado".
- **"Modelos e versões"**: um bloco por modelo, com nome, disciplina, "Renomear", o selo "Versão atual vN · N pavimentos" e a tabela de versões com as colunas "Versão" (versão atual ou histórico), "Arquivo", "Arquivo original" (tamanho e "baixar arquivo" ou "arquivo não guardado"), "Pavimentos lidos", "Elementos", "Transcrição e 3D" ("N linhas" e "geometria 3D · tamanho" ou "sem geometria 3D"), "Enviado por" e "Quando". Abaixo da tabela fica o envio de nova versão.
- **"Quantitativo"** e **"Visualizador"**: painéis próprios, descritos em outras seções deste manual.

## Versões: nada é apagado
Cada envio empilha uma versão nova (v1, v2, v3…). A mais recente é a "versão atual"; as anteriores ficam como "histórico", disponíveis no quantitativo, no visualizador e no federado. Nenhuma versão é substituída ou excluída, e não existe botão para apagar modelo ou versão. Para corrigir um nome, use "Renomear"; para corrigir um arquivo, envie uma versão nova.

## Quem vê e quem pode
- É um módulo liberado pela classe de usuário: o item "Arquivos IFC" só aparece na lateral para administradores, desenvolvedores e pessoas com o módulo numa das suas classes. O administrador marca o módulo na classe, em "Configurações" (fora da obra), no quadro "Classes de usuário", ou dá à pessoa uma classe que o inclua. Sem o módulo, o item não aparece e o endereço digitado leva ao Dashboard da obra (aba 0).
- Dentro do módulo, o perfil de consulta vê os modelos, usa o quantitativo e o visualizador e baixa o arquivo guardado, mas não vê "Cadastrar modelo", "Renomear" nem "Enviar nova versão". Planejador, gestor e administrador fazem tudo isso, sempre só nas obras liberadas para eles.`,
  },
  {
    id: 'ifc-enviar-versao',
    title: 'Enviar, renomear e baixar modelos IFC',
    summary:
      'Passo a passo para cadastrar um modelo, enviar uma versão, guardar ou não o .ifc original, renomear, baixar e resolver erros do envio.',
    keywords: [
      'enviar ifc',
      'enviar nova versão',
      'upload ifc',
      'cadastrar modelo',
      'guardar arquivo original',
      'storage',
      '50 mb',
      'renomear modelo',
      'baixar arquivo',
      'download ifc',
      'envio demorou',
      'envio falhou',
      'sem geometria 3d',
      'transcrição',
      'arquivo não guardado',
    ],
    screen: 'ifc',
    body: `## Cadastrar um modelo
- Clique em "Cadastrar modelo", no canto do painel "Modelos e versões". Abre uma gaveta com "Nome do modelo" e "Disciplina (arquitetura, estrutura, instalações…)"; confirme em "Cadastrar modelo" ou saia em "Cancelar".
- Os dois campos são obrigatórios. Nome repetido na mesma obra (maiúsculas ignoradas) dá "Modelo já cadastrado nesta obra.".
- O arquivo não entra aqui: ele é enviado depois, na linha do modelo. Para outra disciplina, cadastre outro modelo.

## Enviar uma versão
Na linha do modelo: escolha o arquivo (só .ifc), decida sobre a caixa "Guardar também o arquivo original no Storage" e clique em "Enviar nova versão". Vale para o primeiro envio e para cada revisão: todo envio cria a versão seguinte e nenhuma anterior é apagada.

O envio acontece no seu navegador, em etapas mostradas em azul:
- "Lendo o modelo neste navegador…": extração de elementos, propriedades e quantidades.
- "O arquivo original: enviando…" (só com a caixa marcada).
- "Registrando versão…" e "Gravando N de M linhas… %": os dados viram tabelas, em lotes.
- "Convertendo a geometria…" e "Registrando a geometria convertida…": a malha 3D é convertida e guardada.
No fim aparece "Envio de [modelo] concluído." e o resumo verde "Versão registrada · N pavimentos, N elementos e N linhas transcritas · geometria 3D convertida em X · arquivo original guardado no Storage".

**Tempo e tamanho**: um modelo grande leva alguns minutos no seu computador; mantenha a aba aberta e não troque de página até o resumo aparecer. A geometria convertida é bem menor que o IFC (um arquivo de 217 MB virou 15 MB).

## Guardar o original: opcional, e por quê
Nem o planejamento nem o 3D dependem do arquivo .ifc; guardá-lo serve só para "baixar arquivo" depois. O limite por arquivo do Storage é de 50 MB no plano gratuito, e um IFC de obra costuma passar disso. Se a caixa estiver marcada e o arquivo não couber, a versão é registrada mesmo assim, com o aviso "…o arquivo original não coube no Storage e a versão ficou sem anexo." e "arquivo não guardado" na tabela. Deixe a caixa desmarcada quando não precisar do arquivo de volta.

## Renomear o modelo
"Renomear", abaixo do nome do modelo, abre a gaveta com "Nome do modelo" e "Disciplina"; "Salvar" aplica. A mudança vale em todas as versões e nas composições do federado; a coluna "Arquivo" mantém o nome do .ifc enviado. Até 120 caracteres e sem repetir outro modelo da obra ("Já existe um modelo com esse nome nesta obra."). Disponível para planejador, gestor e administrador.

## Baixar o arquivo
Na coluna "Arquivo original", "baixar arquivo" gera um link na hora (válido por dois minutos) e inicia o download. Só existe para versões com o original guardado.

## Erros e avisos do envio
- "O repositório transcreve apenas modelos IFC.": o arquivo não termina em .ifc.
- "Arquivo vazio.": arquivo com zero bytes.
- "Não foi possível ler o IFC: …": arquivo corrompido ou ilegível; exporte de novo no software de projeto.
- "… A versão foi registrada, mas a transcrição parou em N de M linhas.": a conexão falhou no meio da gravação; envie o arquivo de novo (vira uma versão nova).
- "…a versão ficou sem geometria 3D: reenvie esta versão…": a conversão falhou, em geral por falta de memória do navegador em modelo grande. O quantitativo funciona; o visualizador não. Reenvie o mesmo arquivo com as outras abas fechadas.
- Fechou a aba no meio: a versão pode ter ficado "não transcrita" ou "sem geometria 3D" na coluna "Transcrição e 3D"; reenvie.`,
  },
  {
    id: 'ifc-quantitativo',
    title: 'Quantitativo do modelo IFC',
    summary:
      'Como ler as quantidades somadas, a distribuição por classe e pavimento, a consulta elemento a elemento e a exportação em Excel.',
    keywords: [
      'quantitativo',
      'quantidades',
      'área',
      'volume',
      'exportar excel',
      'planilha',
      'elementos por classe',
      'elementos por pavimento',
      'consulta de elementos',
      'globalid',
      'classe ifc',
      'filtrar pavimento',
      'sem informação',
      'itens',
    ],
    screen: 'ifc',
    body: `## O que é
O painel "Quantitativo", na tela "Arquivos IFC", mostra as quantidades que o projetista declarou no modelo (área, volume, comprimento, contagem, peso), somadas sobre a versão inteira. A soma é feita no servidor, sobre todas as linhas transcritas no envio, e não só sobre o que aparece na página. Ele existe para substituir a planilha de quantitativo montada à mão a partir do modelo.

## Escolher modelo e versão
- "Modelo": lista com nome e disciplina. "Versão": "vN · arquivo", com a mais recente marcada como "versão atual". Ao trocar de modelo, a versão volta para a atual dele.
- Enquanto soma, aparece "Somando as quantidades do modelo…".
- Cartões: "Elementos transcritos", "Classes IFC distintas" e "Pavimentos distintos" (sem contar elementos sem pavimento).

## "Quantidades do modelo"
Tabela com "Quantidade" (o nome que veio no arquivo, como NetVolume ou GrossArea), "Tipo" (Área, Volume, Comprimento, Contagem, Peso ou Tempo), "Unidade", "Total" e "Itens" (quantos elementos compõem a soma). Cada linha é uma combinação de nome e tipo.

"Exportar Excel" baixa quantitativo-[modelo]-vN-[data].xlsx com três folhas: "Quantidades", "Por classe" e "Por pavimento" (de baixo para cima).

Se aparecer "Os elementos foram transcritos, mas nenhuma quantidade (área, volume, comprimento…) veio declarada no arquivo", o IFC saiu do software de projeto sem quantidades. O sistema não calcula quantidades pela geometria: só soma o que o arquivo declara. Peça a exportação com as quantidades incluídas e envie uma versão nova.

## Distribuição dos elementos
- "Elementos por classe IFC": coluna "Elemento" com o nome no vocabulário da obra (Parede, Laje, Viga, Pilar, Fundação, Porta, Janela, Escada, Cobertura, Forro, Armadura, Instalações, Mobiliário, Ambiente, Genérico) e a classe IFC original logo abaixo; "Elementos" e "Participação" em %.
- "Elementos por pavimento": o mesmo, por pavimento, de baixo para cima pelo nome (fundação, subsolos, térreo, pavimentos numerados, ático, barrilete, casa de máquinas, reservatório, cobertura; o prefixo de torre, como "T1_", é ignorado). "Ordenar: altura | quantidade" troca para o número de elementos.
- Elemento sem pavimento na estrutura do arquivo aparece como "Sem informação", com um aviso amarelo, e fica fora de qualquer filtro por pavimento.

## "Consulta de elementos"
- Abre recolhida (o título mostra o total de elementos): clique em "Consulta de elementos" para abrir. Lista elemento a elemento: "Express ID", "GlobalId", "Classe IFC" (nome traduzido e classe original), "Nome", "Tipo" e "Pavimento".
- Filtros "Pavimento" ("Todos os pavimentos" ou um, de baixo para cima) e "Classe IFC" ("Todas as classes" ou uma, como "Parede · IFCWALL"), e "Por página" (25, 50, 100, 250 ou 500; começa em 50). Trocar o filtro ou o tamanho volta à primeira página; "Limpar filtros" aparece quando há filtro ativo.
- Rodapé: "Mostrando X a Y de Z · página A de B", com "Anterior" e "Próxima".
- "Exportar Excel (N)" baixa todos os elementos do filtro, não só a página da tela, como elementos-[modelo]-vN-[data].xlsx (folhas "Elementos" e "Sobre", com o filtro usado). Enquanto lê, o botão mostra "Lendo X de Y…".

## Mensagens comuns
- "Esta versão ainda não foi transcrita para as tabelas de consulta…": a versão existe, mas o envio não gravou as tabelas; reenvie o IFC no painel de modelos.
- "Nenhum modelo cadastrado nesta obra" ou "Este modelo ainda não tem versão enviada": cadastre o modelo e envie um arquivo primeiro.
- "Nenhum elemento com esse filtro nesta versão.": a combinação de pavimento e classe não tem resultado; use "Limpar filtros".`,
  },
  {
    id: 'ifc-visualizador',
    title: 'Visualizador 3D e seccionamento do modelo IFC',
    summary:
      'Carregar a geometria de uma versão, colorir, recortar, seccionar, clicar num elemento e o que fazer quando o modelo não aparece.',
    keywords: [
      'visualizador',
      '3d',
      'carregar geometria',
      'modelo não aparece',
      'cor por pavimento',
      'cor por classe',
      'recorte por pavimento',
      'isolar pavimento',
      'clicar elemento',
      'globalid',
      'seccionamento',
      'corte',
      'inverter lado',
      'webgl',
      'sem geometria',
    ],
    screen: 'ifc',
    body: `## O que é
O painel "Visualizador", na tela "Arquivos IFC", desenha uma versão de um modelo em 3D. Ele abre a geometria convertida no envio, e não o arquivo .ifc: por isso abre modelos de qualquer tamanho e só baixa a malha quando você pede. A classe, o nome e o pavimento de cada peça vêm das tabelas transcritas, ligadas à malha pelo GlobalId. Precisa de um navegador com WebGL.

## Carregar uma versão
- Escolha em "Versão do modelo" (lista "Modelo · vN · arquivo") e clique em "Carregar geometria". Trocar a versão na lista não muda a cena até clicar; depois do primeiro carregamento o botão vira "Recarregar geometria".
- Cartões: "Elementos desenhados", "Pavimentos", "Classes IFC distintas" e "Versão" (número, arquivo e data de envio). A linha "N elementos transcritos não têm par na geometria convertida e ficaram fora da cena" é normal: são espaços, anotações e agrupamentos sem malha.

## Navegar, colorir e recortar
- Arraste para orbitar, use a roda para aproximar e clique numa peça para selecioná-la (fica em âmbar).
- "Cor dos elementos": "Por pavimento" ou "Por classe IFC". A "Legenda" abaixo da cena mostra a cor de cada grupo e quantos elementos ele tem; "Sem pavimento" e "Sem classe IFC" ficam em cinza.
- "Recorte por pavimento": "Todos os pavimentos" ou um só; disponível depois de carregar.

## Elemento selecionado
O quadro "Elemento selecionado" mostra a classe IFC, o "Name", o "GlobalId" e o "Pavimento" da peça clicada; "Limpar seleção" devolve a cor do grupo. "Item sem linha transcrita" significa que a peça existe na malha, mas não na tabela desta versão.

## "Seccionamento"
- Marque "Ativar corte", escolha a "Orientação" ("Horizontal · Y" corta em altura; "Vertical · X" ou "Vertical · Z" cortam em planta) e ajuste a "Posição do corte" de 0 a 100% pela barra ou pelo campo. A posição é relativa à caixa de toda a geometria carregada.
- Por padrão fica visível o lado menor do eixo; "Inverter lado" troca a metade visível. "Remover corte" volta ao modelo inteiro.
- O corte combina com o recorte por pavimento. Ajustar o plano limpa a seleção, e o clique ignora o que está além do plano.
- É temporário: não altera arquivo, quantitativo nem nada salvo, e recomeça ao carregar outra versão. Não fecha as faces cortadas nem gera desenho de seção. Sem geometria carregada, o controle fica desabilitado com "Carregue a geometria para seccionar o modelo.".

## O modelo não aparece: avisos e o que fazer
- Erro ao carregar e o aviso "Os dados transcritos desta versão continuam valendo…; o que falta aqui é a geometria 3D": a versão foi transcrita, mas não convertida (na tabela de versões ela mostra "sem geometria 3D"). Reenvie o mesmo .ifc no modelo: a versão nova terá a geometria.
- "A geometria desta versão abriu, mas ela não tem nenhum elemento transcrito": só a malha existe; sem tabela não há cor, recorte nem dados no clique. Reenvie.
- "Nenhum dos N elementos transcritos foi encontrado na geometria convertida": tabela e malha vieram de arquivos diferentes. Reenvie o modelo para refazer as duas metades do mesmo arquivo.
- "Este navegador não tem WebGL disponível": troque de navegador ou ative a aceleração gráfica; a tabela de modelos e o quantitativo continuam funcionando.
- Cena vazia ou com pouca coisa: confira se um pavimento está recortado ("Todos os pavimentos") ou se há corte ativo ("Remover corte").
- "Nenhuma versão armazenada nesta obra": envie um IFC em algum modelo primeiro.`,
  },
  {
    id: 'federacao-orcamento-4d',
    title: 'Modelo federado: modelos do Orçamento 4D, corte, medição e níveis',
    summary:
      'Fonte "Modelos do Orçamento 4D": ligar disciplinas, cor, corte por pavimento, medir distância e área, níveis, grade, tela cheia e atalhos.',
    keywords: [
      'orçamento 4d',
      'modelos do orçamento 4d',
      'fonte dos modelos',
      'caixa de corte',
      'cortar o modelo',
      'medir',
      'medição',
      'distância',
      'selecionar peça',
      'elemento selecionado',
      'propriedades',
      'quantitativos',
      'opacidade',
      'ligar e desligar disciplina',
      'desmarcadas somem',
      'recentralizar',
      'ajustar à seleção',
      'medir área',
      'ortogonal',
      'desfazer medida',
      'níveis',
      'cota dos pavimentos',
      'grade',
      'tela cheia',
      'atalhos de teclado',
      'ligar todas',
      'desligar todas',
      'corte por pavimento',
      'shift clique',
      'selecionar vários',
      'filtrar elementos',
      'somar quantitativos',
      'relatório excel',
      'linha do orçamento',
      'insumo sienge',
    ],
    screen: 'federacao',
    body: `## Duas fontes de modelos
O "Modelo federado" (grupo "Apoio", endereço terminado em /federacao) tem duas fontes, trocadas pelos botões logo abaixo do título:
- **"Modelos do Orçamento 4D"**: todos os modelos IFC que a obra tem no sistema Orçamento 4D, carregados de uma vez, sempre na revisão atual de lá. É a que abre quando a obra tem modelos no Orçamento 4D. O número ao lado do botão é a quantidade de modelos.
- **"Arquivos IFC do Obra 360"**: os modelos enviados em "Arquivos IFC", com a escolha de versões, "Carregar conjunto" e as composições salvas (ver as seções "federacao-montar-conjunto" e "federacao-explorar-cena").

Os botões só aparecem quando a obra tem modelos no Orçamento 4D. A ligação é pelo nome da obra (sem diferenciar acentos nem maiúsculas): hoje têm modelos lá Atmos, Bioma, Blentt, Brizz, Essenza, Mozine e Tauá. Obra sem modelo no Orçamento 4D mostra só a tela de arquivos, como antes. Obras privadas do Orçamento 4D nunca aparecem aqui.

## O que entra na cena
Nada é copiado: o Obra 360 lê os modelos direto do Orçamento 4D. Quando um IFC é reenviado lá, a revisão nova aparece aqui ao reabrir a tela. Só entram modelos prontos; modelo ainda sem geometria aparece na lista em cinza, sem caixa para ligar. A faixa acima da cena mostra "N modelos · N elementos · N MB de geometria".

Cada disciplina só é baixada quando é ligada no painel "Modelos": na primeira visita à obra abre só a Arquitetura (ou a Estrutura, se não houver Arquitetura), e as disciplinas ligadas ficam lembradas para aquela obra neste navegador. A geometria baixada fica guardada no navegador, então religar ou reabrir é rápido. Durante a carga, a disciplina mostra a porcentagem ao lado do nome e o canto inferior esquerdo mostra "Carregando modelo…" com o andamento. Sem nenhuma disciplina ligada, a cena pede "Ligue no painel Modelos as disciplinas que quer ver".

Não dá para enviar, renomear ou apagar modelo do Orçamento 4D pelo Obra 360: isso é feito lá. Aqui não existem composições salvas nem escolha de versão para essa fonte.

## Navegar e selecionar
Arraste para girar, role para aproximar, arraste com o botão direito para deslocar. Um clique numa peça a seleciona (fica azul), abre o painel dela à direita e faz a câmera girar em torno dela. Peça de um conjunto (barra de guarda-corpo, degrau de escada) seleciona o conjunto inteiro; com Alt pressionado, só a peça. Shift+clique (ou Ctrl/⌘+clique) soma ou tira uma peça da seleção sem desfazer o resto; com mais de uma peça, o painel da direita vira o resumo da seleção. Esc limpa a seleção. O painel da peça, o resumo de várias, o filtro e o Excel estão na seção "federacao-orcamento-4d-selecao".

## Barra da vista (canto inferior direito)
- **Níveis** (atalho N): desenha o contorno de cada pavimento em volta do prédio, com o nome e a elevação do IFC ("5° Pavimento +13,92"). A altura de cada nível é acertada pelas lajes, por isso precisa da Arquitetura ou da Estrutura ligada; sem elas aparece "Para mostrar os níveis, ligue a Arquitetura ou a Estrutura". Com a caixa de corte ligada, só aparecem os níveis dentro dela.
- **Grade** (G): liga e desliga a grade do chão.
- **Tela cheia** (F): a cena ocupa a tela inteira; F ou Esc saem.
- **Atalhos de teclado**: a lista abaixo.
- **Recentralizar a vista**: enquadra todos os modelos visíveis ou, com a caixa de corte ligada, a caixa.
Níveis e grade ficam lembrados neste navegador.

## Atalhos de teclado
C liga/desliga a caixa de corte; M mede distância; A mede área; O trava a medição ortogonal; N níveis; G grade; F tela cheia; Ctrl+Z (⌘+Z no Mac) desfaz o último ponto ou a última medida; Esc cancela a medida em curso ou limpa a seleção; Shift+clique soma elementos à seleção. Os atalhos não valem enquanto se digita num campo de texto. Ctrl+S não é atalho (é o salvar do navegador).

## Painel "Modelos"
O título mostra "Modelos N de M ligados" e abre ou fecha a lista. "Ligar todas" liga todas as disciplinas (a dica diz quantos MB faltam baixar) e "Desligar todas" desliga todas. Em cada disciplina:
- a caixa liga e desliga o modelo (a primeira vez que liga, ele é baixado);
- o quadrado de cor pinta o modelo inteiro com a cor escolhida;
- a barra ajusta a opacidade, de 10% a 100%.

Disciplina desligada some e não pega o clique: dá para selecionar o que está embutido nela (um eletroduto dentro da parede). "Desmarcadas somem em vez de ficar transparentes" vem marcado; desmarcado, a disciplina desligada fica como um vulto bem transparente, só para referência. Disciplina ligada com opacidade abaixo de 100% também deixa o clique passar quando há algo opaco atrás. "Enquadrar tudo" ajusta a câmera; "Resetar cores" volta cor e opacidade ao original. Essas escolhas ficam guardadas neste navegador: outra pessoa ou outro computador não as vê, e nada muda no Orçamento 4D.

## "Caixa de corte"
A chave ao lado do título liga a caixa (na primeira vez aparece "Alinhando a caixa às paredes do prédio…", porque ela é girada para acompanhar o prédio, e não os eixos do arquivo). A caixa recorta todos os modelos ao mesmo tempo:
- "Pavimentos", de um até outro: a altura da caixa vai do piso do primeiro até logo abaixo do piso seguinte ao último (por exemplo, de "5° Pavimento" até "5° Pavimento" mostra só o 5º); depois é possível ajustar à mão;
- as três barras ("Altura", "Comprimento", "Largura") têm dois cursores cada, início e fim, com as medidas em metros a partir da base do conjunto;
- as bolinhas coloridas nas faces da caixa podem ser arrastadas direto no 3D;
- "Ajustar à seleção" fecha a caixa em volta da peça selecionada (sem peça selecionada, pede "Clique numa peça do 3D para ajustar a caixa a ela.");
- "Modelo inteiro" reabre a caixa no tamanho do conjunto.
Desligar a chave remove o corte. O corte não fica salvo. A caixa já corta nos três eixos; não existe um "plano de corte" separado nesta fonte.

## "Medir"
A chave liga a medição (atalhos M para distância e A para área). Com ela ligada, o clique marca pontos em vez de selecionar. O ponto encaixa em vértices (verde) e arestas (laranja); sem um deles por perto, fica na superfície (roxo).
- **Distância**: clique em dois pontos. Cada medida aparece na lista com a distância e, ao lado, "H" (horizontal, no plano do piso) e "V" (vertical, diferença de altura), em metros com duas casas.
- **Área**: clique nos cantos, um por um; feche clicando de novo no primeiro ponto, com dois cliques no último ou com Enter (ou "Fechar a área"). A área aparece em m² no 3D e na lista ("A1"), com o perímetro e o número de lados. Backspace tira o último canto.
- **Ortogonal** (atalho O): trava cada trecho no eixo do prédio em que ele mais anda, na vertical ou ao longo das paredes, para não sair medida torta de uma superfície até um canto.
Ctrl+Z desfaz o último ponto ou, sem medida em curso, a última medida. O X apaga uma medida; "Limpar medidas" apaga todas; Esc cancela a medida em curso. Desligar a medição apaga as medidas: elas não ficam salvas.

## Avisos
- "Não foi possível consultar o Orçamento 4D": use "Tentar novamente"; a fonte "Arquivos IFC do Obra 360" continua funcionando.
- "O modelo recebeu uma revisão nova no Orçamento 4D. Recarregue a página.": o IFC foi reenviado lá enquanto a tela estava aberta.
- "WebGL não está disponível neste navegador": troque de navegador ou ative a aceleração gráfica.
- "O navegador não liberou a tela cheia.": o navegador bloqueou o pedido; tente pelo botão em vez do atalho.
- Esta fonte não tem cores por pavimento ou classe nem composições salvas: isso existe na fonte "Arquivos IFC do Obra 360".`,
  },
  {
    id: 'federacao-orcamento-4d-selecao',
    title: 'Modelo federado (Orçamento 4D): peça, seleção de vários, filtro e Excel',
    summary: 'Painel da peça com a linha do orçamento e o insumo do Sienge, Shift+clique, resumo da seleção, Filtrar elementos e Excel.',
    keywords: [
      'elemento selecionado',
      'linha do orçamento',
      'insumo sienge',
      'shift clique',
      'selecionar vários',
      'resumo da seleção',
      'filtrar elementos',
      'somar quantitativos',
      'relatório excel',
      'só a seleção',
      'unidade dos quantitativos',
    ],
    screen: 'federacao',
    body: `Seleção na fonte "Modelos do Orçamento 4D" do Modelo federado (ver também "federacao-orcamento-4d" para a cena, o corte, a medição e os níveis).

## Painel do elemento
Mostra o nome da peça e, logo abaixo, em destaque, a descrição da linha do orçamento a que ela está ligada no Orçamento 4D (um nome legível, como "Contrapiso cimentado e=4 cm"), além do modelo e do arquivo, da classe IFC, do tipo, do pavimento, do material, da classificação e do GlobalId. Abas:
- "Quantitativos": as medidas que vieram no IFC (selo "IFC") e as calculadas pela geometria (selo "geometria"), com a unidade (m³, m², m, un, kg);
- "Propriedades (N)": as propriedades da peça somadas às do tipo;
- "Orçamento (N)": a planilha (a versão mais recente não arquivada, com "também em…" quando a peça está em outras), e cada linha com o código, a quantidade que a peça leva, a descrição, o insumo do Sienge (código SNG-…) e a composição. Sem linha, o aviso diz que nenhuma regra do Orçamento 4D liga a peça a um serviço; a regra (ou o insumo, se faltar no Sienge) se cadastra no Orçamento 4D.
"Elemento sem registro no banco" aparece em geometria auxiliar do arquivo. O X fecha e limpa a seleção. Custos e preços não aparecem aqui: ficam no Orçamento 4D.

## Vários elementos: resumo da seleção
Com duas ou mais peças selecionadas (Shift+clique ou filtro), o painel da direita mostra "N elementos selecionados", de onde vieram ("Selecionados no 3D com Shift+clique" ou "Filtro: …"), os totais de Volume (m³), Área (m²) e Comprimento (m) e quatro abas: "Grupo", "Tipo", "Pavimento" (de baixo para cima, pela elevação) e "Quantitativos" (todas as quantidades somadas, com a unidade e quantas peças têm o valor). Clicar numa linha de Grupo, Tipo ou Pavimento seleciona só aquelas peças. Botões: "Excel" (baixa o relatório), "Enquadrar" (aproxima a câmera das peças) e "Só a seleção"/"Mostrar tudo" (esconde ou mostra o resto do modelo). A área segue as regras do Orçamento 4D: parede com uma face; laje, piso e forro com a face de cima.

## "Filtrar elementos"
Painel à esquerda, abaixo de "Medir". Procura nas disciplinas ligadas e já abertas por "Grupo" (Pilar, Parede, Tubulação…, com a contagem), "Pavimento" e "Nome ou tipo contém" (por exemplo "circular", "bomba", "luva"). "Mostrar só o resultado" (marcado) esconde o resto do modelo até limpar a seleção. Sem critério, o botão vira "Todos os elementos". O resultado vira a seleção, com o resumo à direita, e a câmera enquadra as peças. Limite: 25.000 elementos; acima disso aparece "O filtro achou N elementos, acima do limite…" e é preciso estreitar. Sem resultado: "Nenhum elemento com o filtro … nas disciplinas ligadas."

## Relatório em Excel
O botão "Excel" do resumo baixa modelo-federado-[obra]-[data].xlsx com quatro folhas: "Resumo" (totais, por grupo e por tipo), "Por pavimento", "Quantitativos" e "Elementos" (disciplina, grupo, classe IFC, tipo, nome, pavimento, volume, área, comprimento, GlobalId e Express ID de cada peça).`,
  },
  {
    id: 'federacao-montar-conjunto',
    title: 'Modelo federado: montar, carregar e salvar composições',
    summary:
      'Para que serve o federado, como escolher uma versão de cada modelo, carregar o conjunto e abrir ou salvar composições; quem pode.',
    keywords: [
      'modelo federado',
      'federar',
      'federação',
      'conjunto',
      'carregar conjunto',
      'aplicar seleção ao 3d',
      'composição',
      'composições salvas',
      'salvar composição',
      'abrir composição',
      'selecionar disponíveis',
      'escolher versão',
      'dados pendentes',
      'geometria pendente',
      'compatibilização',
    ],
    screen: 'federacao',
    body: `## Para que serve
A tela "Modelo federado" reúne versões de vários modelos IFC da obra (arquitetura, estrutura, instalações…) numa mesma cena 3D, para a análise virtual dos projetos: disciplinas sobrepostas, isoladas ou cortadas, com consulta de peças. Fica no grupo "Apoio" da lateral (o endereço termina em /federacao). Ela depende de "Arquivos IFC": só entra na cena uma versão que já tem dados transcritos e geometria 3D. O botão "Arquivos IFC" do cabeçalho leva para lá.

Nas obras que têm modelos no Orçamento 4D, a tela abre na fonte "Modelos do Orçamento 4D" (seção "federacao-orcamento-4d"). O que esta seção descreve é a fonte "Arquivos IFC do Obra 360": clique nesse botão, logo abaixo do título, para chegar a ela.

## Quem vê e quem pode
Módulo liberado pela classe de usuário: aparece para administradores, desenvolvedores e pessoas com "Modelo federado" numa das suas classes, em "Configurações" (marca separada da de "Arquivos IFC"); sem o módulo, o endereço leva ao Dashboard da obra (aba 0). O perfil de consulta monta, carrega e explora o conjunto e abre composições salvas, mas não salva: no lugar do formulário aparece "Seu perfil permite consultar e explorar as composições salvas.". Planejador, gestor e administrador salvam.

## Montar o conjunto
- O painel "Modelos do conjunto" lista os modelos da obra, com o contador "incluídos/total". Ao abrir a tela, todo modelo que tem versão já vem marcado na versão mais recente.
- A caixa de cada modelo o inclui ou tira do conjunto; incluído, o campo "Versão" ("vN · arquivo") escolhe qual revisão entra. Ao desmarcar e marcar de novo, o modelo volta na versão que tinha.
- A linha informa o estado da versão escolhida: "Pronto para carregar", "Dados pendentes" (envio sem tabelas) ou "Geometria pendente" (envio sem 3D). Fora do conjunto, mostra "Fora do conjunto" ou "Nenhuma versão enviada".
- "Buscar modelo ou disciplina" filtra a lista sem diferenciar acentos; "Somente selecionados" esconde os que estão fora; "Limpar filtros" restaura a lista. Buscar não altera a seleção.
- "Selecionar disponíveis" inclui cada modelo na versão mais recente que já tem dados e geometria (pode ser uma anterior). "Limpar seleção" tira todos.

## Carregar
- O aviso acima do botão diz o que falta: "Inclua ao menos um modelo.", "N modelo(s) selecionado(s) precisam de dados ou geometria." ou "N modelo(s) pronto(s) para carregar.". Se a disponibilidade não pôde ser consultada, use "Consultar novamente".
- "Carregar conjunto" só libera quando todos os selecionados estão prontos. Durante a carga vira "Carregando conjunto…" e, depois da primeira, "Aplicar seleção ao 3D". A cena só muda ao clicar; se você mexer na seleção depois, aparece "A seleção foi alterada. Aplique a seleção ao 3D para atualizar as versões da cena.".
- Se a geometria de um modelo falhar, a carga inteira para e o erro aparece; não há carregamento parcial.

## Composições salvas
- A área recolhível "Composições salvas" mostra, à direita, o nome da composição aberta ou "N composições · Abrir / salvar".
- "Abrir uma composição" (lista "nome · data") restaura os modelos e as versões guardados e avisa "Composição aberta. Use Carregar conjunto para exibir estas versões.". Se alguma versão não existir mais: "N versão(ões) da composição não estão disponíveis. Confira a seleção antes de carregar ou salvar uma cópia.".
- "Salvar a seleção atual": digite o "Nome da composição" (até 120 caracteres) e clique em "Salvar nova composição". Cada salvamento cria uma composição nova, com as versões escolhidas agora fixas; novos envios de IFC não mudam composições já salvas, e não há editar, sobrescrever ou excluir. A confirmação diz "As versões selecionadas ficaram fixas nesta cópia.". Regras: de 1 a 200 modelos, uma versão por modelo.
- A composição guarda só o conjunto de versões e é vista por todos com acesso à obra. Cores, pavimento, corte, visibilidade e câmera não são salvos. Renomear um modelo em "Arquivos IFC" atualiza o nome mostrado nas composições.`,
  },
  {
    id: 'federacao-explorar-cena',
    title: 'Modelo federado: explorar a cena, cores, busca e limites',
    summary: 'Cores, opacidade, ocultar e isolar modelos, corte, busca de elementos, inspeção da peça e o que o federado não faz.',
    keywords: [
      'explorar o conjunto',
      'cor por modelo',
      'cor do ifc',
      'escolher cor',
      'opacidade',
      'transparente',
      'ocultar modelo',
      'isolar',
      'mostrar tudo',
      'enquadrar',
      'seccionamento',
      'corte',
      'buscar elementos',
      'interferência',
      '4d',
    ],
    screen: 'federacao',
    body: `## A cena
Esta seção vale para a fonte "Arquivos IFC do Obra 360"; a fonte "Modelos do Orçamento 4D" tem painéis próprios (seção "federacao-orcamento-4d"). O painel "Explorar o conjunto" mostra a cena e, no selo do canto, o estado: "Aguardando seleção", "Carregando", "Conjunto carregado", "Falha na visualização" ou "WebGL indisponível". Arraste para orbitar, role para aproximar e clique numa peça para selecioná-la (fica em âmbar).

## Controles acima da cena
- "Cores": "Por modelo" (cor fixa por modelo, a mesma em todas as versões dele), "Por pavimento" ou "Por classe IFC" (cor do grupo, igual em todos os modelos). Nesses dois casos, a "Legenda do conjunto completo", no rodapé, lista a cor e a quantidade de cada grupo, contando também modelos ocultos.
- "Pavimento": mostra só o pavimento escolhido em todos os modelos. A comparação é pelo nome exato: "Pav 1" e "1º Pavimento" são pavimentos diferentes; não há padronização entre arquivos.
- "Enquadrar" encaixa a câmera no conjunto. "Mostrar tudo" reexibe modelos ocultos e desfaz pavimento, corte e seleção.
- "Seccionamento": o mesmo controle do visualizador de "Arquivos IFC" ("Ativar corte", "Orientação", "Posição do corte", "Inverter lado", "Remover corte"); um único plano atravessa todos os modelos.
- Quando algo esconde parte do conjunto, a faixa amarela resume ("N modelo(s) oculto(s) · Pavimento: X · Corte Y: 50%") e "Limpar recorte" desfaz tudo de uma vez.

## "Modelos em cena"
- Na aba "Modelos em cena (N)", cada modelo tem o olho (ocultar ou mostrar), o estado "Visível" ou "Oculto", o botão de paleta "Cor e opacidade" e "Isolar", que esconde os outros.
- "Cor e opacidade" abre a aparência do modelo: "Cor padrão" (a cor do sistema para ele), "Cor do IFC" (as cores originais do arquivo) ou "Escolher cor" (uma cor para o modelo inteiro); "Opacidade" de 10% a 100%, de 5 em 5; "Voltar ao padrão" desfaz. A cor só aparece na pintura "Por modelo" (a tela avisa); a opacidade vale em qualquer pintura. A escolha fica guardada no seu navegador: outro computador ou outra pessoa não a vê, e ela não entra na composição salva.

## "Buscar elementos"
Na aba "Buscar elementos", digite em "Nome, classe ou GlobalId" (também encontra por pavimento e nome do modelo; várias palavras se combinam; acentos são ignorados). A busca só olha modelos e pavimentos visíveis e mostra até 50 resultados ("refine a busca" quando há mais). Clicar num resultado seleciona a peça no 3D. Com corte ativo, um aviso lembra que a busca inclui peças além do plano. Peças sem linha transcrita só são encontradas pelo clique.

## "Elemento selecionado"
O quadro ao lado mostra "Modelo / versão", "Classe IFC", "Pavimento" e "GlobalId" da peça escolhida no 3D ou na busca ("Sem dados transcritos" quando não há linha na tabela); o X limpa a seleção. No rodapé, "N registros com GlobalId não foram relacionados à geometria" conta elementos sem malha; é normal.

## Limites: o que o federado não faz
- Não detecta interferências (clash) nem compara revisões.
- Não ajusta coordenadas: cada modelo fica onde o arquivo o posicionou. Modelos desalinhados precisam ser corrigidos no software de projeto.
- Não lê os sistemas internos do IFC; a disciplina é só o texto cadastrado.
- Cores, opacidade, pavimento, corte, visibilidade e câmera são exploração da sessão; só a seleção de versões é salva.
- Não existe BIM 4D: a simulação do cronograma sobre o modelo foi cancelada em 02/10/2026.

## Perguntas frequentes
- "Não foi possível atualizar a visualização. Recarregue o conjunto.": clique em "Aplicar seleção ao 3D".
- "WebGL não está disponível": a cena não desenha, mas montar e salvar composições continua funcionando.
- A cena ficou vazia: veja a faixa amarela e use "Limpar recorte" ou "Mostrar tudo".`,
  },
];
