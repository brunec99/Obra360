import type { ManualSection } from './types';

/** Manual da aba 2.5, Estoque. Reescrito em 30/11/2026, no mesmo dia em que o módulo nasceu, pela correção de
 * rumo do dono do produto: A POSIÇÃO DO ESTOQUE VEM SEMPRE DO SIENGE (saldo e custo médio do centro de custo da
 * obra; movimentos dos últimos 90 dias) e a bipagem de entrada e saída ficou DESLIGADA até a saída bipada ser
 * gravada no Sienge. Escrito a partir do contrato do módulo (`domain/stock.ts`, `stock-sienge.ts` e
 * `stock-read.ts`).
 *
 * Atenção ao atualizar: em 30/11/2026 o Sienge ainda recusava (403) a leitura do estoque para o usuário de API,
 * então nenhuma tela foi vista com dado real. Quando a leitura for liberada e quando a bipagem voltar, as seções
 * `estoque-sienge`, `estoque-bipar` e o fim da visão geral precisam ser revistas. */
export const sections: ManualSection[] = [
  {
    id: 'estoque-visao-geral',
    title: 'Estoque: para que serve, onde fica e de onde vem o saldo',
    summary: 'Aba 2.5: almoxarifado da obra com a posição lida do Sienge; visões, o que é do Obra 360 e o que é lançado no Sienge.',
    keywords: [
      'estoque',
      'aba 2.5',
      '2.5',
      'almoxarifado',
      'módulo estoque',
      'onde fica o estoque',
      'para que serve o estoque',
      'não vejo o estoque',
      'estoque indisponível',
      'visões do estoque',
      'movimentações do estoque',
      'de onde vem o saldo',
      'saldo do sienge',
      'lido do sienge',
    ],
    screen: 'estoque',
    body: `## O que é a aba 2.5, Estoque

É o almoxarifado da obra. A aba mostra a **posição** (o saldo de cada insumo), as **movimentações** e as **análises**. Fica no grupo **2 · Controles de obra** do menu, como aba 2.5, no endereço /obras/{obraId}/estoque.

### De onde vem o saldo

**A posição do estoque vem sempre do Sienge.** O saldo e o custo médio de cada insumo são os do **centro de custo da obra** no Sienge (o centro de custo tem o mesmo código do empreendimento ligado à obra em Configurações da obra). O Obra 360 **não guarda saldo próprio** e não soma nada: mostra o que o Sienge informa.

Por isso, **entradas, saídas e acertos de contagem são lançados no Sienge**: a entrada nasce da nota fiscal de compra e a saída é um movimento de consumo. O que se lança lá aparece aqui na leitura seguinte.

Logo abaixo do alternador das visões, a linha **"Lido do Sienge às HH:MM"** diz de quando é a leitura. Ela vale **15 minutos**: "Atualizar" antes disso devolve a mesma leitura (veja a seção do Sienge).

### As visões

A página é uma só. Três visões ficam no alternador, abaixo do cabeçalho:

- **Posição**: cartões e a tabela com o saldo de cada insumo.
- **Movimentações**: as entradas e saídas do Sienge nos **últimos 90 dias**, com filtro de período, tipo e busca, de 100 em 100 ("Ver mais"), e o botão **"Baixar CSV"**.
- **Análises**: valor em estoque, cobertura em dias, curva ABC, saídas por tipo de movimento, parados e sem preço.

Pelo botão do cabeçalho abre-se **"Insumos e etiquetas"**: o cadastro de insumos, os códigos de barras de cada um e as etiquetas com QR.

### O que é do Obra 360

- O **estoque mínimo** de cada insumo, por obra (é ele que faz o insumo aparecer como "Abaixo do mínimo").
- Os **códigos de barras** ligados a cada insumo e as **etiquetas com QR**.
- O **cadastro de insumos**, um só para a empresa, ligado ao insumo do Sienge.
- As **análises** (cobertura, curva ABC, parados), calculadas sobre os números do Sienge.

### Bipagem

A bipagem de entrada e saída (câmera do celular ou leitor de código de barras) está **desligada**. Ela volta quando a saída bipada for gravada no Sienge. O botão "Bipar entrada ou saída" e o "Ajustar contagem" não aparecem na tela (veja a seção da bipagem).

### Quando o Sienge não pode ser lido

A tela **não mostra saldo nenhum**: no lugar da posição aparece o motivo e o botão **"Tentar de novo"**. Os motivos possíveis estão na seção do Sienge. "Insumos e etiquetas" continua funcionando.

### Quem vê

O módulo é **liberado por pessoa**, por um administrador (Configurações → Usuários → Módulos, coluna "Estoque"). Sem o módulo, a aba não aparece no menu e o endereço leva ao Dashboard da obra.

### Se a tela disser que está indisponível

Falta preparar o banco de dados para o módulo (uma migração a aplicar). As outras abas seguem normais; quem resolve é o administrador do sistema.

A assistente consulta o estoque de uma obra (posição, alertas, movimentações e análises, tudo do Sienge), mas não registra entrada, saída nem ajuste.`,
  },
  {
    id: 'estoque-bipar',
    title: 'Estoque: bipagem de entrada e saída (desligada por enquanto)',
    summary: 'A bipagem e o ajuste de contagem estão desligados até a saída bipada ser gravada no Sienge; o que fazer enquanto isso.',
    keywords: [
      'bipar',
      'bipagem',
      'bipar entrada',
      'bipar saída',
      'registrar entrada',
      'registrar saída',
      'dar baixa no material',
      'leitor de código de barras',
      'câmera do celular',
      'não consigo bipar',
      'botão de bipar sumiu',
      'quando a bipagem volta',
      'lançar saída no sienge',
      'conferência do recebimento',
    ],
    screen: 'estoque',
    body: `## A bipagem está desligada

Quando o módulo nasceu, em 30/11/2026, o almoxarife bipava as entradas e as saídas e o Obra 360 somava o saldo. No mesmo dia a regra mudou: **a posição do estoque vem sempre do Sienge**. Uma movimentação bipada só no Obra 360 não mudaria o saldo do Sienge, então a bipagem foi **desligada** até ser ligada ao Sienge.

O que saiu da tela, por enquanto:

- o botão **"Bipar entrada ou saída"**, no cabeçalho da aba;
- o botão **"Ajustar contagem"**, na linha de cada insumo da Posição.

Se alguém tentar registrar um lote ou um ajuste mesmo assim, o sistema responde: "A bipagem volta quando a saída estiver ligada ao Sienge."

### O que fazer enquanto isso

- **Entrada de material**: é a nota fiscal de compra lançada no Sienge. O saldo aparece no Obra 360 na leitura seguinte.
- **Saída de material**: é o movimento de consumo lançado no Sienge, com a apropriação ao orçamento.
- **Acerto de contagem** (inventário, perda, quebra): também no Sienge.

Depois de lançar no Sienge, a posição do Obra 360 muda na próxima leitura (a leitura vale 15 minutos; os movimentos, 60).

### Como a bipagem vai voltar

O desenho decidido para a próxima etapa:

- A **saída bipada** vira um **movimento de consumo no Sienge**, com a **apropriação** (o item do orçamento em que o consumo cai) escolhida à mão por quem registra.
- A **entrada bipada** vira **conferência do recebimento**: no Sienge a entrada nasce da nota fiscal, então bipar na chegada serve para conferir o que veio, não para criar saldo.

Para isso, o administrador do Sienge precisa liberar os recursos de estoque para o usuário de integração do Obra 360 e definir o tipo de movimento das saídas. Enquanto essa liberação não vem, não há data.

### O que continua valendo

Os **códigos de barras** continuam sendo ligados aos insumos e as **etiquetas com QR** continuam sendo impressas, em "Insumos e etiquetas": quando a bipagem voltar, o leitor e a câmera do celular vão reconhecer o que já estiver ligado. O leitor de código de barras (USB ou Bluetooth) funciona como um teclado; a câmera usa o leitor do navegador, que existe no Chrome do Android e não existe no Safari do iPhone.`,
  },
  {
    id: 'estoque-codigo-sem-cadastro-e-etiquetas',
    title: 'Estoque: cadastro de insumos, códigos de barras e etiquetas com QR',
    summary: 'Insumos e etiquetas: o cadastro único ligado ao Sienge, ligar código de barras, etiqueta com QR e trazer insumo à obra.',
    keywords: [
      'ligar código',
      'ligar o código a um insumo',
      'cadastrar insumo',
      'cadastro de insumos',
      'insumo novo',
      'insumo sem código de barras',
      'etiqueta',
      'etiquetas com qr',
      'imprimir etiquetas',
      'insumo duplicado',
      'código já ligado',
      'insumos e etiquetas',
      'trazer insumo do cadastro',
      'insumo com nome repetido',
    ],
    screen: 'estoque',
    body: `## Insumos e etiquetas

O botão **"Insumos e etiquetas"**, no cabeçalho da aba, abre o cadastro. Ele funciona mesmo quando o Sienge não pôde ser lido.

### De onde vêm os insumos

O **cadastro de insumos é um só para a empresa**: o mesmo cimento tem o mesmo cadastro em todas as obras. Cada insumo do cadastro é ligado ao **insumo do Sienge** por um código numérico de lá.

- Quando a posição é lida, o insumo do Sienge que **ainda não está no cadastro é criado sozinho**, com o nome e a unidade do Sienge.
- Se já existe no cadastro um insumo com o **mesmo nome** e ainda sem ligação com o Sienge, é ele que passa a ser o dono (não nasce um segundo).
- Se o nome já é de **outro** insumo do Sienge, o que chega ganha " (Sienge 1234)" no fim do nome, porque o cadastro não aceita dois nomes iguais. Um administrador pode renomear depois.
- O botão **"Buscar insumos do Sienge"** (só administrador) traz o cadastro inteiro do orçamento da obra de uma vez, com o código do orçamento (algo como 02.049.001) e o código de barras que o Sienge tiver.

Na lista aparecem os **insumos da obra**: os que o Sienge traz no estoque ou nos movimentos dos últimos 90 dias e os que têm estoque mínimo definido aqui.

### Códigos de barras

- O botão **"Códigos"** da linha mostra os códigos ligados ao insumo e liga um novo.
- **Um insumo pode ter vários códigos**: o mesmo cimento em embalagens ou marcas diferentes.
- **Um código só pertence a um insumo.** Se o código já está ligado a outro, o sistema avisa a qual. Para mudar, um administrador desliga o código do insumo errado.
- Como o cadastro é da empresa, a ligação vale para **todas as obras**.

### Etiquetas com QR

Areia, brita, ferragem cortada, material a granel: nada disso vem com código de barras. Para isso, **"Imprimir etiquetas"** abre a folha de etiquetas da obra (/imprimir/estoque/{obraId}); "Etiqueta", na linha do insumo, abre só a dele. Cada etiqueta traz um QR com um código próprio do Obra 360, que começa com O360-. Abrir a folha já liga esses códigos aos insumos.

Os códigos e as etiquetas ficam prontos para quando a bipagem voltar (veja a seção da bipagem).

### Trazer insumo do cadastro da empresa

O quadro **"Trazer insumo do cadastro da empresa"** busca um insumo pelo nome ou pelo código do Sienge e o traz para a obra **definindo o estoque mínimo** dele. Serve para acompanhar um material que ainda não tem saldo no Sienge: ele passa a aparecer na Posição como "Zerado".

### Regras do cadastro

- **Nome repetido é recusado** (a comparação ignora maiúsculas, acentos e espaços sobrando).
- Nome com até 120 letras, unidade com até 12 e categoria com até 40.
- **Editar** nome, unidade e categoria, **inativar** um insumo e **desligar** um código são do administrador.
- A **categoria** é do Obra 360 (o Sienge não a informa na leitura): é ela que alimenta o filtro da Posição e o quadro "Valor por categoria".
- Insumo **inativo** continua na posição enquanto tiver saldo no Sienge.`,
  },
  {
    id: 'estoque-posicao-minimo-e-ajuste',
    title: 'Estoque: posição, situação, estoque mínimo e acerto de contagem',
    summary: 'Visão Posição: cartões, tabela com o saldo do Sienge, as quatro situações, mínimo por obra e onde se acerta a contagem.',
    keywords: [
      'posição do estoque',
      'saldo do insumo',
      'situação do insumo',
      'abaixo do mínimo',
      'estoque mínimo',
      'definir mínimo',
      'zerado',
      'conferir contagem',
      'saldo negativo',
      'ajuste de contagem',
      'ajustar o saldo',
      'inventário',
      'contagem da prateleira',
      'corrigir o saldo',
      'última movimentação',
    ],
    screen: 'estoque',
    body: `## Posição do estoque

É a visão que abre primeiro. O saldo de cada linha é o **saldo do Sienge** no centro de custo da obra, na leitura indicada em "Lido do Sienge às…".

### Cartões

- **Insumos com saldo**: quantos insumos têm material na obra.
- **Abaixo do mínimo**: quantos estão com saldo menor que o mínimo definido.
- **Zerados**: quantos estão com saldo zero.
- **Movimentações de hoje**: entradas e saídas com a data de hoje no Sienge.

### Tabela por insumo

Uma linha por insumo, em ordem alfabética, com **categoria**, **unidade**, **saldo**, **mínimo**, **situação** e **última movimentação**. Dá para filtrar pela **busca** (nome ou código de barras), pela **categoria** e pela **situação**.

- A **última movimentação** é a mais recente dos últimos 90 dias (o Sienge informa só a data, sem hora). Sem movimento nesse tempo, a linha diz "Nenhuma em 90 dias".
- O Sienge **não devolve insumo zerado**. Por isso um insumo aparece como zerado aqui só se tem **mínimo definido** na obra ou teve movimento nos últimos 90 dias.
- Quando o mesmo insumo tem mais de um **detalhe ou marca** no Sienge, as quantidades são somadas numa linha só.

### As quatro situações

- **Em dia**: tem saldo e, se há mínimo, o saldo está no mínimo ou acima dele.
- **Abaixo do mínimo**: tem saldo, mas menor que o mínimo definido.
- **Zerado**: saldo zero.
- **Conferir contagem**: saldo **negativo** no Sienge. É o aviso para contar a prateleira e acertar no Sienge.

## Estoque mínimo

- É um dado **do Obra 360**, definido **por insumo e por obra**: o mínimo de cimento de uma obra não vale para a outra.
- É **opcional**. Insumo sem mínimo nunca aparece como "Abaixo do mínimo".
- Define-se pelo botão **"Mínimo"** da linha do insumo. Deixar em branco **tira** o mínimo.
- Quem tem o módulo pode definir; o papel consulta não.

## Acerto de contagem

O saldo **não é corrigido no Obra 360**. Se a prateleira não bate com a posição:

1. Conte o que há na prateleira.
2. Lance o acerto **no Sienge** (movimento de entrada ou de saída de estoque, conforme a diferença).
3. A posição do Obra 360 muda na leitura seguinte.

O botão "Ajustar contagem" existiu no primeiro dia do módulo e foi retirado junto com a bipagem: um ajuste gravado só aqui não mudaria o saldo do Sienge, que é o que a tela mostra.`,
  },
  {
    id: 'estoque-valor-e-custo-medio',
    title: 'Estoque: valor em estoque e custo médio',
    summary: 'Valor em estoque = saldo × custo médio, os dois do Sienge; insumo sem custo médio fica fora e aparece como sem preço.',
    keywords: [
      'custo médio',
      'custo médio ponderado',
      'valor em estoque',
      'valor do estoque',
      'preço unitário',
      'preço do insumo',
      'sem preço',
      'insumo sem preço',
      'como o valor é calculado',
      'preço médio',
      'quanto vale o estoque',
      'valor da saída',
      'valor diferente do sienge',
    ],
    screen: 'estoque',
    body: `## Como o valor do estoque é calculado

O valor em estoque de um insumo é **saldo × custo médio**, e os dois números vêm **do Sienge**. O Obra 360 não calcula custo médio: usa o que o Sienge informa para o centro de custo da obra.

- O **custo médio** é o critério do próprio Sienge (custo médio ponderado): cada entrada com nota fiscal recalcula a média; a saída sai pela média.
- O **valor de cada movimento** (na visão Movimentações e nas análises de entradas e saídas) é o valor que o Sienge informa para aquele movimento. O Obra 360 não o recalcula.
- O **valor em estoque** da obra é a soma de saldo × custo médio dos insumos.

### Insumo com mais de um detalhe ou marca

No Sienge o estoque é guardado por insumo + detalhe + marca, cada combinação com o seu custo médio. O Obra 360 trabalha por insumo: as quantidades somam e o custo médio mostrado é a média ponderada pela quantidade. Assim, saldo × custo médio do insumo dá exatamente a soma do valor das linhas do Sienge.

### Insumo "sem preço"

É o insumo que o Sienge traz **com saldo e sem custo médio** (ou com custo médio zero). Ele:

- continua com saldo, mínimo e situação normais;
- fica **fora do valor em estoque**, da curva ABC e do valor por categoria;
- aparece nas análises como **"sem preço"**.

Resolve-se no Sienge: o custo médio aparece quando a entrada é lançada com valor.

### Detalhes

- O valor de um insumo com saldo **negativo** conta como zero, não como valor negativo.
- O custo médio é **por obra** (por centro de custo): o mesmo insumo pode ter custo médio diferente em cada uma.
- O valor mostrado é o da **hora da leitura**. Se alguém lançou uma nota no Sienge há poucos minutos, ela entra na leitura seguinte.
- Se o valor daqui parecer diferente do relatório do Sienge, confira a hora da leitura e se o relatório de lá é do mesmo centro de custo.`,
  },
  {
    id: 'estoque-analises',
    title: 'Estoque: análises (cobertura, curva ABC, parados e saídas por tipo)',
    summary: 'Visão Análises: valor, entradas e saídas por semana, valor por categoria, cobertura em dias, curva ABC e parados.',
    keywords: [
      'análises do estoque',
      'curva abc',
      'classe a',
      'cobertura em dias',
      'cobertura do estoque',
      'consumo médio diário',
      'para quantos dias dá',
      'quem mais retirou',
      'saídas por tipo de movimento',
      'material parado',
      'insumos parados',
      'valor por categoria',
      'entradas e saídas por semana',
      'período das análises',
    ],
    screen: 'estoque',
    body: `## Análises do estoque

A visão **Análises** responde quanto dinheiro está parado no almoxarifado, o que vai faltar e para onde o material está indo. Todos os números partem do Sienge: o saldo e o custo médio da leitura, e os movimentos dos **últimos 90 dias**. O **período** (7, 30 ou 90 dias) vale para parte dos quadros.

### O que é de hoje e o que é do período

- **De hoje** (não mudam com o período): itens em estoque, valor em estoque, valor por categoria, curva ABC, parados e sem preço.
- **Do período**: entradas e saídas, cobertura em dias e saídas por tipo de movimento.

### Os quadros

- **Itens em estoque**: quantos insumos têm saldo.
- **Valor em estoque**: a soma de saldo × custo médio do Sienge. Ao lado, quantos insumos com saldo estão **sem preço** e ficaram fora da conta.
- **Entradas e saídas por semana**: o valor que entrou e o que saiu em cada semana do período (semana de segunda a domingo), pelo valor de cada movimento no Sienge.
- **Valor por categoria**: onde está o dinheiro, da categoria de maior valor para a de menor. A categoria é a do cadastro do Obra 360; insumo sem categoria aparece em "Sem categoria".
- **Cobertura em dias**: para quantos dias o saldo dá, no ritmo de consumo do período. A conta é **saldo ÷ consumo médio diário**, e o consumo médio diário é o total que saiu no período dividido pelos dias do período. **Menos de 7 dias** é cobertura **curta**. Só entram os insumos que tiveram saída no período.
- **Curva ABC**: os insumos em ordem de valor em estoque. **Classe A** são os que somam os primeiros **80%** do valor; **classe B**, os **15%** seguintes; **classe C**, o resto. Em geral poucos insumos são A: é neles que vale conferir a contagem com mais frequência.
- **Saídas do período por tipo de movimento**: o valor das saídas agrupado pelo tipo de movimento do Sienge (consumo, transferência e outros). O Sienge **não informa quem retirou** nesta consulta, então não há mais o quadro "quem mais retirou" por empreiteiro.
- **Parados**: insumos com saldo e **sem saída há mais de 60 dias**. Para o insumo que não teve **nenhum** movimento nos 90 dias lidos, a tela diz "sem movimento há mais de 90 dias" (o tempo real é maior; o Obra 360 só enxerga os 90 dias).
- **Sem preço**: insumos com saldo e sem custo médio no Sienge.
- **Conferir contagem**: insumos com saldo negativo.

### Limites desta visão

- Os movimentos lidos são só os dos últimos 90 dias: não dá para escolher um período mais antigo.
- Um insumo que recebeu entrada nos últimos 60 dias e não teve saída **não** aparece como parado, mesmo que a última saída seja antiga: a conta parte do que está dentro dos 90 dias.
- Se os movimentos não puderem ser lidos (a posição sim), a tela avisa, e entradas, saídas, cobertura e parados ficam sem dado.

### Para os números ficarem bons

- Lance a saída no Sienge **no dia** em que ela acontece: a cobertura depende do consumo do período.
- Cadastre a **categoria** dos insumos, em "Insumos e etiquetas".
- Defina o **mínimo** dos insumos críticos.`,
  },
  {
    id: 'estoque-quem-faz-o-que',
    title: 'Estoque: quem pode ver, definir o mínimo e alterar o cadastro',
    summary: 'Quem tem o módulo define mínimo e liga código; consulta só lê; cadastro e busca no Sienge são do admin; saldo é no Sienge.',
    keywords: [
      'quem pode bipar',
      'quem pode ajustar o estoque',
      'permissões do estoque',
      'liberar o estoque',
      'liberar o módulo estoque',
      'almoxarife',
      'consulta no estoque',
      'editar insumo',
      'inativar insumo',
      'desligar código',
      'só administrador altera o cadastro',
      'papel consulta só visualiza o estoque',
      'quem define o mínimo',
    ],
    screen: 'estoque',
    body: `## Quem faz o quê no Estoque

### Para abrir a aba

O módulo **"Estoque"** é liberado por pessoa, por um administrador, em **Configurações → Usuários → Módulos**. A pessoa também precisa ter a obra liberada. Administradores veem todas as obras e todos os módulos.

Não existe um papel "almoxarife" no sistema: o almoxarife é a pessoa que tem o módulo Estoque e a obra.

### Quem tem o módulo e não é do papel consulta

- Vê a posição, as movimentações e as análises.
- Define e tira o **estoque mínimo**.
- **Liga um código** de barras a um insumo.
- Imprime as **etiquetas** com QR.
- Traz um insumo do cadastro da empresa para a obra.

### O papel consulta

Só **visualiza**: posição, movimentações e análises. Se tentar gravar, o sistema responde "O papel consulta só visualiza o estoque. Peça a um administrador para movimentar."

### Só o administrador

- **Edita** o nome, a unidade e a categoria de um insumo.
- **Inativa** e reativa um insumo.
- **Desliga** um código de um insumo (para ligá-lo a outro).
- Usa o **"Buscar insumos do Sienge"**.

O motivo: o cadastro de insumos é **um só para a empresa**. Mudar o nome de um insumo ou desligar um código muda para todas as obras ao mesmo tempo. Quem não é administrador e tenta recebe "Só um administrador altera o cadastro de insumos."

### O que ninguém faz no Obra 360

**Ninguém muda o saldo pelo Obra 360**, nem o administrador: entrada, saída e acerto de contagem são lançados no Sienge, por quem tem acesso ao estoque de lá. Bipar e ajustar a contagem estão desligados para todos (veja a seção da bipagem).

### Se você não consegue

- **Não vejo a aba 2.5**: falta o módulo "Estoque" ou a obra. Peça ao administrador.
- **Não tem o botão de bipar nem o de ajustar contagem**: estão desligados para todos, até a saída ser gravada no Sienge.
- **Aparece um aviso no lugar do saldo**: o Sienge não pôde ser lido; o aviso diz o motivo (veja a seção do Sienge).
- **Não consigo editar o insumo**: é só do administrador.`,
  },
  {
    id: 'estoque-sienge',
    title: 'Estoque: a leitura do Sienge, os avisos e o que ainda falta',
    summary: 'Posição lida do centro de custo da obra no Sienge a cada 15 min; avisos de obra sem ligação, recusa e falha; pendências.',
    keywords: [
      'estoque do sienge',
      'buscar insumos do sienge',
      'importar insumos do sienge',
      'código do insumo no sienge',
      'integração do estoque com o sienge',
      'centro de custo',
      'sienge recusou a leitura do estoque',
      'liberar os recursos de estoque',
      'obra não está ligada ao sienge',
      'tentar de novo',
      'atualizar o estoque',
      'de quando é a leitura',
      'o que falta no estoque',
      'enviar saída ao sienge',
    ],
    screen: 'estoque',
    body: `## O Estoque e o Sienge

### Como a leitura funciona

- O estoque do Sienge é guardado por **centro de custo**. O centro de custo da obra tem o **mesmo código do empreendimento** ligado a ela em **Configurações da obra** (seção "Orçamento do Sienge"; é a mesma ligação da visão Custos e do Diário de Obra).
- A cada abertura da aba, o Obra 360 pede ao Sienge a **posição** (saldo e custo médio de cada insumo) e os **movimentos dos últimos 90 dias**.
- Para poupar a cota de consultas da empresa no Sienge, a posição lida **vale 15 minutos** e os movimentos, **60 minutos**. Dentro desse tempo, abrir a aba de novo, ou clicar em **"Atualizar"**, devolve a mesma leitura. A linha "Lido do Sienge às HH:MM · nova leitura a partir das HH:MM" mostra os dois horários.
- O Dashboard geral lê só a posição de cada obra, sem os movimentos.
- O Obra 360 **só lê** o estoque do Sienge. Não grava nada lá.

### Os avisos, quando a leitura não vem

No lugar do saldo aparece um destes motivos, com o botão **"Tentar de novo"**:

- **"Esta obra ainda não está ligada a um empreendimento do Sienge."** Faça a ligação em Configurações da obra.
- **"O Sienge recusou a leitura do estoque: falta liberar os recursos de estoque para o usuário de API."** O usuário de integração do Obra 360 não tem permissão no estoque do Sienge. Quem resolve é o **administrador do Sienge**, no Painel de Integrações. Depois de uma recusa, o sistema espera um minuto antes de perguntar de novo ao Sienge.
- **"O servidor do Obra 360 está sem as variáveis de acesso ao Sienge."** É configuração do servidor; avise o administrador do sistema.
- **Outra falha** (limite de consultas atingido, Sienge fora do ar, centro de custo não encontrado): a mensagem diz qual. Em geral basta tentar de novo em alguns minutos.

Em todos esses casos a tela **não mostra saldo**: o Obra 360 não tem um saldo próprio para pôr no lugar. O cadastro, os códigos de barras e o mínimo continuam em "Insumos e etiquetas".

Pode acontecer de a **posição** ser lida e os **movimentos** não. Aí a posição aparece normalmente e um aviso diz que as movimentações, a cobertura e os parados ficam sem dado.

### "Buscar insumos do Sienge"

É um botão de "Insumos e etiquetas", **só para administradores**. Ele traz o **cadastro de insumos** do orçamento da obra: nome, unidade, o código do orçamento (algo como 02.049.001), o código numérico que liga o insumo ao estoque e o código de barras, quando o Sienge tem. A leitura é limitada a **uma por hora** por obra. Ele não traz saldo: o saldo vem da leitura da posição.

### Situação em 30/11/2026

- O Sienge **ainda recusava** a leitura do estoque para o usuário de integração do Obra 360; a liberação foi pedida ao administrador do Sienge. Até ela sair, a aba mostra o aviso de recusa em todas as obras.
- Por isso a leitura real ainda não tinha sido vista funcionando: se algo na tela estiver diferente deste manual, vale a tela.

### O que ainda falta

- A **liberação** dos recursos de estoque no Sienge.
- **Gravar a saída no Sienge** pelo Obra 360 (a volta da bipagem): depende da mesma liberação e de definir o tipo de movimento e a apropriação.
- Transferência entre obras e aviso por e-mail de insumo abaixo do mínimo não existem.`,
  },
  {
    id: 'estoque-dashboard-geral',
    title: 'Estoque: todas as obras no Dashboard geral',
    summary: 'Aba Estoque do Dashboard geral: um cartão por obra com os alertas e a matriz insumo × obra, do Sienge; só leitura.',
    keywords: [
      'estoque de todas as obras',
      'estoque no dashboard geral',
      'aba estoque do dashboard geral',
      'matriz insumo obra',
      'insumo por obra',
      'comparar estoque das obras',
      'qual obra tem o material',
      'transferir material entre obras',
      'alertas de estoque por obra',
      'estoque geral',
      'sobra de material em outra obra',
      'obra sem leitura do sienge',
    ],
    screen: 'estoque',
    body: `## O estoque de todas as obras

No **Dashboard geral** (menu Empreendimentos, fora das obras) há a aba **"Estoque"**, no endereço /dashboard/estoque. Ela aparece para **quem tem o módulo Estoque** e mostra só as **obras liberadas** para a pessoa.

A aba **só lê**, e o saldo de cada obra vem **do Sienge** (o centro de custo de cada obra), como na aba 2.5. O mínimo é o cadastrado no Obra 360, na aba 2.5 da obra.

### Um cartão por obra

Cada obra tem um cartão com o resumo do almoxarifado:

- insumos **abaixo do mínimo**;
- insumos **zerados**;
- insumos com **contagem a conferir** (saldo negativo);
- o **valor em estoque** (saldo × custo médio do Sienge) e a hora da leitura.

A obra que **não pôde ser lida** aparece com o cartão tracejado, "Sem leitura do Sienge" e o **motivo** (obra sem empreendimento ligado, estoque não liberado para o usuário de API, outra falha). Ela não derruba as outras: as obras lidas aparecem normalmente.

### Matriz insumo × obra

Uma tabela com **uma linha por insumo** e **uma coluna por obra**, com o saldo do insumo em cada obra e o **total**.

- Entram os insumos que alguma obra lida tem.
- A célula mostra **"—"** quando aquela obra não tem o insumo em estoque, e **"sem leitura"** na coluna da obra que não pôde ser lida.
- Dá para filtrar pela busca, pela categoria e por "Só insumos com alerta em alguma obra".
- A situação de cada célula segue a da obra: o mínimo é por obra, então o mesmo saldo pode estar em dia numa e abaixo do mínimo em outra.
- O total soma só os saldos positivos das obras lidas.

### Para que serve

Como o **cadastro de insumos é um só para a empresa**, o mesmo material cai na mesma linha em todas as obras. Antes de comprar o que falta numa obra, dá para ver se **sobra em outra**.

A matriz mostra onde está o material, mas **não transfere**: a transferência entre obras é feita no Sienge.

### Pela assistente

Também dá para perguntar à assistente pela posição, pelos alertas e pelo valor do estoque de uma obra, ou pelo resumo de todas. Ela consulta o mesmo dado do Sienge e responde; quando uma obra não pôde ser lida, ela diz o motivo em vez de um número.`,
  },
];
