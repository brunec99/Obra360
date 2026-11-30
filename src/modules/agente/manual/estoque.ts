import type { ManualSection } from './types';

/** Manual da aba 2.5, Estoque (30/11/2026): o almoxarifado da obra, com entradas e saídas bipadas. Escrito a
 * partir do contrato do módulo (`domain/stock.ts` e `stock-commands.ts`) e do modelo aprovado pelo usuário, no
 * mesmo dia em que as telas foram escritas. Os nomes de botões e visões foram conferidos com a tela no navegador
 * em 30/11/2026 (dados simulados, sem banco); falta conferir com a tela publicada e com leitor e celular reais.
 * A seção do Sienge e o fim da visão geral dizem o que ainda não está liberado; atualize-os quando mudar. */
export const sections: ManualSection[] = [
  {
    id: 'estoque-visao-geral',
    title: 'Estoque: para que serve, onde fica e as regras do saldo',
    summary: 'Aba 2.5: almoxarifado da obra; visões e botões, cadastro único da empresa, saldo por obra pela soma das movimentações.',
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
      'apagar movimentação',
      'corrigir movimentação',
      'saldo por obra',
    ],
    screen: 'estoque',
    body: `## O que é a aba 2.5, Estoque

É o almoxarifado da obra. O almoxarife **bipa** os insumos quando chegam e quando saem, e a aba mostra a **posição** (o saldo de cada insumo), as **movimentações** e as **análises**. Fica no grupo **2 · Controles de obra** do menu, como aba 2.5, no endereço /obras/{obraId}/estoque.

### As visões

A página é uma só. Três visões ficam no alternador, abaixo do cabeçalho:

- **Posição**: cartões e a tabela com o saldo de cada insumo.
- **Movimentações**: a lista de entradas, saídas e ajustes, com quem registrou e quando. Tem filtro de período, tipo e busca, mostra de 100 em 100 ("Ver mais") e o botão **"Baixar CSV"** gera a planilha do que está filtrado.
- **Análises**: valor em estoque, cobertura em dias, curva ABC, quem mais retirou, parados e sem preço.

As outras duas abrem pelos botões do cabeçalho da aba:

- **"Bipar entrada ou saída"**: registrar uma entrada ou uma saída, com a câmera ou com o leitor.
- **"Insumos e etiquetas"**: o cadastro de insumos, os códigos de cada um e as etiquetas com QR.

### As regras do saldo

- O **cadastro de insumos é um só para a empresa**. O mesmo insumo (o mesmo cimento, o mesmo bloco) vale para todas as obras.
- O **saldo é de cada obra**. Cada obra só mostra os insumos que já movimentou ou para os quais tem estoque mínimo.
- O saldo **não é digitado**: ele é a soma das movimentações (entradas, menos saídas, mais ou menos os ajustes).
- Uma movimentação registrada **nunca é alterada nem apagada**. Lançou errado? Corrige-se com um **ajuste de contagem** (veja a seção da posição, do mínimo e do ajuste). Assim o histórico fica inteiro.
- A data da movimentação é o momento em que ela foi registrada.
- A **saída maior que o saldo é aceita**: o material saiu de verdade, então o sistema não trava o almoxarife. O insumo fica com saldo negativo e a situação **"Conferir contagem"**, até alguém contar a prateleira e ajustar.

### Quem vê

O módulo é **liberado por pessoa**, por um administrador (Configurações → Usuários → Módulos, coluna "Estoque"). Sem o módulo, a aba não aparece no menu e o endereço leva ao Dashboard da obra.

### Se a tela disser que está indisponível

O módulo foi criado em 30/11/2026. Enquanto o banco de dados não estiver preparado para ele, a tela avisa que o estoque está indisponível e as outras abas seguem normais. Quem resolve é o administrador do sistema.

A assistente consulta o estoque de uma obra (posição, alertas e valor), mas não registra entrada, saída nem ajuste: isso é feito na tela.`,
  },
  {
    id: 'estoque-bipar',
    title: 'Estoque: bipar entrada e saída com a câmera ou com o leitor',
    summary: 'Visão Bipar: Entrada ou Saída, câmera ou leitor de código de barras, vários insumos num lote e um "Registrar".',
    keywords: [
      'bipar',
      'bipagem',
      'bipar entrada',
      'bipar saída',
      'registrar entrada',
      'registrar saída',
      'dar baixa no material',
      'leitor de código de barras',
      'leitor usb',
      'leitor bluetooth',
      'câmera do celular',
      'câmera no iphone',
      'lote de insumos',
      'quem retirou',
      'local de aplicação',
      'nota fiscal na entrada',
    ],
    screen: 'estoque',
    body: `## Bipar uma entrada ou uma saída

Clique em **"Bipar entrada ou saída"**, no cabeçalho da aba, e escolha **Entrada** ou **Saída**.

### Como ler o código

- **Leitor de código de barras** (USB ou Bluetooth): ele funciona como um teclado, digita o código no campo **"Código ou nome do insumo"** e aperta Enter. O campo volta a ficar pronto sozinho depois de cada leitura e de cada botão: é só bipar, um insumo atrás do outro.
- **Câmera do celular**: toque em **"Ligar câmera"** e aponte para o código de barras ou para o QR da etiqueta. Ela usa o leitor do próprio navegador, que existe no Chrome do Android. Manter a câmera parada no mesmo código não soma de novo.
- **No iPhone (Safari)** o navegador não tem esse leitor: no lugar do botão a tela avisa que a leitura pela câmera não funciona naquele aparelho. Use um leitor de mão ligado ao aparelho, digite o código ou busque o insumo pelo nome.
- **Sem código nenhum**: digite o **nome** no mesmo campo, aperte Enter (ou "Buscar") e escolha na lista.

### O lote

- **Cada bipada soma 1** na linha do insumo. Bipou três vezes o mesmo saco, a linha fica com 3.
- A **quantidade pode ser digitada** na linha, com vírgula ("2,5", até três casas decimais), para não bipar cem vezes. Os botões − e + mudam de 1 em 1 e **"Tirar"** remove a linha.
- O botão do fim diz o que será gravado: "Registrar entrada de 4 insumos". Trocar entre Entrada e Saída mantém as linhas; sair da tela com lote não registrado pede confirmação.
- **Vários insumos entram no mesmo lote**, e um só **"Registrar"** grava tudo. Um lote aceita até 200 insumos; acima disso, registre em partes.
- Se o mesmo insumo aparecer em duas linhas, o sistema soma numa movimentação só.
- Nada é gravado antes do "Registrar": dá para tirar uma linha ou corrigir a quantidade.

### O que se informa na entrada

- **Preço unitário**, opcional, por insumo. É ele que alimenta o valor do estoque (veja a seção do valor e do custo médio).
- **Nota fiscal ou fornecedor**, opcional, um para o lote.

### O que se informa na saída

- **Quem retirou**, opcional: um empreiteiro do **cadastro de empreiteiros da obra** (Configurações da obra). Nome fora do cadastro é recusado; cadastre o empreiteiro antes.
- **Local de aplicação**, opcional: um dos **Locais da obra** (a mesma lista da Linha de Balanço e do curto prazo).
- A saída **não leva preço**: ela sai pelo custo médio do insumo.

Os dois são opcionais, mas vale preencher: é com eles que as análises mostram quem mais retirou.

### O que o sistema recusa

- Lote **vazio**, ou quantidade zero ou negativa.
- Insumo **inativo** no cadastro: peça a um administrador para reativar.
- Empreiteiro ou local na entrada, e nota fiscal ou preço na saída.

A saída maior que o saldo **não** é recusada: ela é registrada e o insumo fica como "Conferir contagem".`,
  },
  {
    id: 'estoque-codigo-sem-cadastro-e-etiquetas',
    title: 'Estoque: código sem cadastro, insumo novo e etiquetas com QR',
    summary: 'Código ainda sem cadastro: ligar a um insumo ou cadastrar na hora; insumo sem código: etiqueta com QR do sistema.',
    keywords: [
      'código sem cadastro',
      'código não encontrado',
      'código desconhecido',
      'ligar código',
      'ligar o código a um insumo',
      'cadastrar insumo',
      'insumo novo',
      'criar insumo',
      'insumo sem código de barras',
      'etiqueta',
      'etiquetas com qr',
      'imprimir etiquetas',
      'insumo duplicado',
      'código já ligado',
      'insumos e etiquetas',
    ],
    screen: 'estoque',
    body: `## Bipei e o sistema não conhece o código

Acontece na primeira vez que um produto passa pelo leitor. A tela oferece dois caminhos:

1. **Ligar a um insumo existente**: busque o insumo pelo nome (ou pelo código do Sienge) e escolha. O código lido passa a ser desse insumo, e da próxima vez o leitor já o reconhece. Como o cadastro é da empresa, a ligação vale para **todas as obras**.
2. **Cadastrar um insumo novo na hora**: informe o **nome**, a **unidade** (un, saco, kg, m, m², m³, l, barra, rolo, par, cx, pç, lata, balde, ou outra digitada) e, se quiser, a **categoria**. O código lido já fica ligado a ele.

Prefira sempre o primeiro caminho quando o insumo já existir: dois cadastros do mesmo material dividem o saldo e as análises.

### Regras do cadastro

- **Um insumo pode ter vários códigos**: o mesmo cimento em embalagens ou marcas diferentes, cada uma com seu código de barras, todas ligadas ao mesmo insumo.
- **Um código só pertence a um insumo.** Se o código já está ligado a outro, o sistema avisa a qual. Para mudar, um administrador desliga o código do insumo errado.
- **Nome repetido é recusado** (a comparação ignora maiúsculas, acentos e espaços sobrando). O sistema diz que o insumo já existe: busque-o pelo nome e ligue o código a ele.
- Nome com até 120 letras, unidade com até 12 e categoria com até 40.

### Insumo sem código de barras

Areia, brita, ferragem cortada, material a granel: nada disso vem com código. Há dois jeitos:

- **Buscar pelo nome** na hora de bipar.
- **Etiqueta com QR do sistema**: em **"Insumos e etiquetas"**, o botão **"Imprimir etiquetas"** abre a folha de etiquetas da obra (/imprimir/estoque/{obraId}); "Etiqueta", na linha do insumo, abre só a dele. Cada etiqueta traz um QR com um código próprio do Obra 360, que começa com O360-. Imprima, cole na prateleira, na baia ou no palete e bipe como qualquer código de barras.

### Na visão "Insumos e etiquetas"

Ficam os insumos da obra, os códigos ligados a cada um (botão "Códigos" da linha) e a impressão das etiquetas. O quadro **"Trazer insumo do cadastro da empresa"** busca um insumo que a obra ainda não usa e o traz definindo o estoque mínimo dele. Quem movimenta o estoque cria insumo e liga código; **editar** nome, unidade e categoria, **inativar** um insumo e **desligar** um código são do administrador.

Insumo **inativo** não pode mais ser bipado, mas continua na posição enquanto tiver saldo, e o histórico dele fica guardado.`,
  },
  {
    id: 'estoque-posicao-minimo-e-ajuste',
    title: 'Estoque: posição, situação, estoque mínimo e ajuste de contagem',
    summary: 'Visão Posição: cartões, tabela por insumo, as quatro situações, estoque mínimo por obra e ajuste de contagem.',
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

É a visão que abre primeiro.

### Cartões

- **Insumos com saldo**: quantos insumos têm material na obra.
- **Abaixo do mínimo**: quantos estão com saldo menor que o mínimo definido.
- **Zerados**: quantos estão com saldo zero.
- **Movimentações de hoje**: entradas e saídas registradas no dia.

### Tabela por insumo

Uma linha por insumo, em ordem alfabética, com **categoria**, **unidade**, **saldo**, **mínimo**, **situação** e **última movimentação**. Dá para filtrar pela **busca** (nome ou código de barras), pela **categoria** e pela **situação**.

### As quatro situações

- **Em dia**: tem saldo e, se há mínimo, o saldo está no mínimo ou acima dele.
- **Abaixo do mínimo**: tem saldo, mas menor que o mínimo definido.
- **Zerado**: saldo zero.
- **Conferir contagem**: saldo **negativo**. Saiu mais material do que entrou no sistema, quase sempre porque uma entrada não foi bipada. Não é erro do sistema: é o aviso para contar a prateleira e ajustar.

## Estoque mínimo

- É definido **por insumo e por obra**: o mínimo de cimento de uma obra não vale para a outra.
- É **opcional**. Insumo sem mínimo nunca aparece como "Abaixo do mínimo"; só como Em dia, Zerado ou Conferir contagem.
- Define-se pelo botão **"Mínimo"** da linha do insumo. Deixar em branco **tira** o mínimo.
- Quem movimenta o estoque pode definir; o papel consulta não.

## Ajuste de contagem

É o jeito de corrigir o saldo, já que movimentação não se altera nem se apaga.

1. Conte o que há na prateleira.
2. Na linha do insumo, clique em **"Ajustar contagem"** e informe a **quantidade contada** (aceita vírgula).
3. O sistema calcula a diferença para o saldo e grava uma movimentação de **ajuste**, para mais ou para menos. O saldo passa a ser o que foi contado.

- A contagem pode ser **zero**, mas não negativa.
- Dá para escrever uma **observação** (o motivo: quebra, erro de lançamento, inventário do mês).
- O ajuste também aceita um **preço unitário**, opcional: ele **redefine o custo médio** do insumo. Serve para pôr preço num insumo que entrou sem preço.
- Se a contagem for igual ao saldo e nenhum preço for informado, o sistema avisa que não há o que ajustar.
- O ajuste fica no histórico, na visão Movimentações, com quem fez e quando.

Use o ajuste para: acertar depois de um inventário, zerar um saldo negativo ("Conferir contagem"), desfazer uma bipada errada e registrar perda ou quebra.`,
  },
  {
    id: 'estoque-valor-e-custo-medio',
    title: 'Estoque: valor em estoque e custo médio ponderado',
    summary: 'Valor pelo custo médio ponderado, como no Sienge: entrada com preço recalcula a média; insumo sem preço fica fora.',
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
      'mudar o preço do insumo',
    ],
    screen: 'estoque',
    body: `## Como o valor do estoque é calculado

O Obra 360 usa o **custo médio ponderado**, o mesmo critério do Sienge. Cada insumo tem, em cada obra, um custo médio, e o valor em estoque dele é **saldo × custo médio**.

### O que mexe no custo médio

- **Entrada com preço** recalcula a média, pesando o que já havia e o que chegou: (saldo × custo médio + quantidade que entrou × preço da entrada) ÷ saldo novo.
- Se o saldo estava **zerado ou negativo**, o custo médio passa a ser o preço da entrada.
- **Entrada sem preço** entra pelo custo médio que o insumo já tem, e não muda a média.
- **Saída** sai pelo custo médio do momento, e não muda a média. Por isso a saída não pede preço.
- **Ajuste de contagem** muda a quantidade, não a média. Só o ajuste **com preço** redefine o custo médio.

### Um exemplo

Há 100 sacos a um custo médio de 30,00. Chegam 50 sacos a 36,00. O custo médio passa a ser (100 × 30 + 50 × 36) ÷ 150 = 32,00. Uma saída de 20 sacos, depois disso, vale 20 × 32 = 640,00, e o custo médio continua 32,00.

### Insumo "sem preço"

O preço na entrada é **opcional**. O insumo que **nunca teve preço** nesta obra:

- continua com saldo, mínimo e situação normais;
- fica **fora do valor em estoque**, da curva ABC e do valor por categoria;
- aparece nas análises como **"sem preço"**, para alguém resolver.

Para resolver, informe o preço na **próxima entrada** ou faça um **ajuste de contagem com preço** (pode ser com a mesma quantidade do saldo: o ajuste então só define o preço).

### Detalhes

- O valor de um insumo com saldo **negativo** conta como zero, não como valor negativo.
- O custo médio é **por obra**: o mesmo insumo pode ter custo médio diferente em cada uma, porque cada obra comprou a um preço.
- O valor em estoque é uma conta do Obra 360 sobre o que foi bipado aqui. Ele **não é lido do Sienge** nesta etapa, então pode diferir do saldo financeiro de lá.`,
  },
  {
    id: 'estoque-analises',
    title: 'Estoque: análises (cobertura, curva ABC, parados e quem mais retirou)',
    summary: 'Visão Análises: valor, entradas e saídas por semana, valor por categoria, cobertura em dias, curva ABC, parados.',
    keywords: [
      'análises do estoque',
      'curva abc',
      'classe a',
      'cobertura em dias',
      'cobertura do estoque',
      'consumo médio diário',
      'para quantos dias dá',
      'quem mais retirou',
      'material parado',
      'insumos parados',
      'valor por categoria',
      'entradas e saídas por semana',
      'itens em estoque',
      'período das análises',
    ],
    screen: 'estoque',
    body: `## Análises do estoque

A visão **Análises** responde quanto dinheiro está parado no almoxarifado, o que vai faltar e para onde o material está indo. Ela tem um **período**, que vale para parte dos quadros.

### O que é de hoje e o que é do período

- **De hoje** (não mudam com o período): itens em estoque, valor em estoque, valor por categoria, curva ABC, parados e sem preço.
- **Do período**: entradas e saídas, cobertura em dias e quem mais retirou.

### Os quadros

- **Itens em estoque**: quantos insumos têm saldo.
- **Valor em estoque**: a soma de saldo × custo médio dos insumos com preço. Ao lado, quantos insumos com saldo estão **sem preço** e ficaram fora da conta.
- **Entradas e saídas por semana**: o valor que entrou e o que saiu em cada semana do período (semana de segunda a domingo). Só entram as movimentações com preço; os ajustes não entram.
- **Valor por categoria**: onde está o dinheiro, da categoria de maior valor para a de menor. Insumo sem categoria aparece em "Sem categoria".
- **Cobertura em dias**: para quantos dias o saldo dá, no ritmo de consumo do período. A conta é **saldo ÷ consumo médio diário**, e o consumo médio diário é o total que saiu no período dividido pelos dias do período. **Menos de 7 dias** é cobertura **curta**. Só entram os insumos que tiveram saída no período; os de saldo zerado ou negativo aparecem primeiro, sem dias.
- **Curva ABC**: os insumos em ordem de valor em estoque. **Classe A** são os que somam os primeiros **80%** do valor; **classe B**, os **15%** seguintes; **classe C**, o resto. Em geral poucos insumos são A: é neles que vale conferir a contagem com mais frequência.
- **Quem mais retirou**: o valor retirado por empreiteiro no período, com o número de retiradas. A saída registrada sem "quem retirou" aparece numa linha à parte.
- **Parados**: insumos com saldo e **sem saída há mais de 60 dias** (para quem nunca saiu, conta-se desde a primeira entrada), com os dias e o valor parado.
- **Sem preço**: insumos com saldo que nunca tiveram preço. Fora do valor, da curva ABC e do valor por categoria.
- **Conferir contagem**: insumos com saldo negativo.

### Para os números ficarem bons

- Informe o **preço** nas entradas: sem ele o insumo fica fora de todo quadro de valor.
- Informe **quem retirou** nas saídas: sem isso o quadro de retiradas junta tudo numa linha.
- Cadastre a **categoria** dos insumos.
- Bipe a saída **no dia** em que ela acontece: a cobertura depende do consumo do período.`,
  },
  {
    id: 'estoque-quem-faz-o-que',
    title: 'Estoque: quem pode bipar, ajustar e alterar o cadastro',
    summary: 'Quem tem o módulo bipa, ajusta, define mínimo, cria insumo e liga código; consulta só lê; cadastro e Sienge são do admin.',
    keywords: [
      'quem pode bipar',
      'quem pode ajustar o estoque',
      'permissões do estoque',
      'liberar o estoque',
      'liberar o módulo estoque',
      'almoxarife',
      'consulta no estoque',
      'não consigo bipar',
      'editar insumo',
      'inativar insumo',
      'desligar código',
      'só administrador altera o cadastro',
      'papel consulta só visualiza o estoque',
    ],
    screen: 'estoque',
    body: `## Quem faz o quê no Estoque

### Para abrir a aba

O módulo **"Estoque"** é liberado por pessoa, por um administrador, em **Configurações → Usuários → Módulos**. A pessoa também precisa ter a obra liberada. Administradores veem todas as obras e todos os módulos.

Não existe um papel "almoxarife" no sistema: o almoxarife é a pessoa que tem o módulo Estoque e a obra, com qualquer papel que não seja consulta.

### Quem tem o módulo e não é do papel consulta

- **Bipa** entradas e saídas.
- Faz **ajuste de contagem**.
- Define e tira o **estoque mínimo**.
- **Cria insumo** novo na hora da bipagem.
- **Liga um código** de barras a um insumo.
- Imprime as **etiquetas** com QR.

### O papel consulta

Só **visualiza**: posição, movimentações e análises. Se tentar movimentar, o sistema responde "O papel consulta só visualiza o estoque. Peça a um administrador para movimentar."

### Só o administrador

- **Edita** o nome, a unidade e a categoria de um insumo.
- **Inativa** e reativa um insumo.
- **Desliga** um código de um insumo (para ligá-lo a outro).
- Usa o **"Buscar insumos do Sienge"**.

O motivo: o cadastro de insumos é **um só para a empresa**. Mudar o nome de um insumo ou desligar um código muda para todas as obras ao mesmo tempo, então fica com quem responde pelo sistema. Quem não é administrador e tenta recebe "Só um administrador altera o cadastro de insumos."

### O que ninguém faz

Ninguém altera nem apaga uma movimentação, nem o administrador. A correção é sempre um ajuste de contagem, que fica no histórico com o nome de quem fez.

### Se você não consegue

- **Não vejo a aba 2.5**: falta o módulo "Estoque" ou a obra. Peça ao administrador.
- **Vejo, mas não tem o botão de bipar**: seu papel é consulta.
- **Não consigo editar o insumo**: é só do administrador.
- **A câmera não lê**: no iPhone o navegador não tem o leitor; use o leitor de mão, digite o código ou busque pelo nome.`,
  },
  {
    id: 'estoque-sienge',
    title: 'Estoque: relação com o Sienge e o que ainda falta',
    summary: '"Buscar insumos do Sienge" (admin) traz só o cadastro; ler a posição e enviar saídas ao Sienge é etapa futura.',
    keywords: [
      'estoque do sienge',
      'buscar insumos do sienge',
      'importar insumos do sienge',
      'código do insumo no sienge',
      'enviar saída ao sienge',
      'integração do estoque com o sienge',
      'saldo do sienge',
      'centro de custo',
      'apropriação do consumo',
      'o que falta no estoque',
      'etapa futura do estoque',
      'estoque diferente do sienge',
    ],
    screen: 'estoque',
    body: `## O Estoque e o Sienge

### Como o estoque funciona no Sienge

- O saldo de lá é por **centro de custo + insumo**.
- A **entrada** nasce da **nota fiscal de compra**.
- A **saída** é um movimento de **consumo**, apropriado ao orçamento da obra.
- O **valor** é pelo **custo médio**.

O Estoque do Obra 360 foi desenhado do mesmo jeito (cadastro único de insumos, saldo por obra, custo médio ponderado) para um dia conversar com o Sienge sem tradução.

### O que já existe: "Buscar insumos do Sienge"

É um botão da aba, **só para administradores**. Ele **puxa o cadastro de insumos** do Sienge para o cadastro do Obra 360: nome, unidade e o **código do insumo no Sienge** (algo como 02.049.001).

- A obra precisa estar **ligada ao empreendimento do Sienge** (Configurações da obra, seção "Orçamento do Sienge"; é a mesma ligação da visão Custos e do Diário de Obra).
- A leitura é limitada a **uma por hora** por obra. Se foi feita há pouco, a tela diz quando dá para ler de novo.
- O **código do Sienge é a chave** que liga o mesmo insumo entre as obras: buscar de novo atualiza o que já veio, sem duplicar.
- Na busca de insumo, dá para procurar pelo nome ou pelo código do Sienge.
- Insumo criado na bipagem, à mão, fica sem código do Sienge.

O botão traz **só o cadastro**. Ele não traz saldo, não traz nota fiscal e não envia nada.

### O que ainda não existe (etapa futura)

- **Ler a posição do Sienge** (o saldo de lá) para comparar com o daqui.
- **Enviar as saídas ao Sienge** como movimento de consumo.

Por que ainda não: o usuário de integração do Obra 360 hoje **não tem permissão** nos recursos de estoque do Sienge (o Sienge recusa a consulta). O administrador do Sienge precisa **liberar esses recursos** e definir o **tipo de movimento** e a **regra de apropriação** das saídas, isto é, em qual item do orçamento cada consumo cai.

### Enquanto isso

- O que se bipa no Obra 360 **fica só no Obra 360**. A entrada bipada aqui não substitui o lançamento da nota fiscal no Sienge.
- O saldo e o valor daqui podem **diferir** dos do Sienge. Nenhum dos dois está errado por isso: são dois registros ainda não ligados.
- Nada sai para o Sienge sozinho, nem por botão.

### Situação em 30/11/2026

O módulo acabou de ser escrito. Ainda falta o primeiro uso real com leitor e celular na obra, e a câmera no iPhone depende de uma melhoria futura. Se algo disso já estiver diferente na tela, vale a tela.`,
  },
  {
    id: 'estoque-dashboard-geral',
    title: 'Estoque: todas as obras no Dashboard geral',
    summary: 'Aba Estoque do Dashboard geral: um cartão por obra com os alertas e a matriz insumo × obra; só leitura.',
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
    ],
    screen: 'estoque',
    body: `## O estoque de todas as obras

No **Dashboard geral** (menu Empreendimentos, fora das obras) há a aba **"Estoque"**, no endereço /dashboard/estoque. Ela aparece para **quem tem o módulo Estoque** e mostra só as **obras liberadas** para a pessoa.

A aba **só lê**. Para bipar, ajustar a contagem ou definir o mínimo, abra a aba 2.5 da obra.

### Um cartão por obra

Cada obra tem um cartão com o resumo do almoxarifado e os **alertas**:

- insumos **abaixo do mínimo**;
- insumos **zerados**;
- insumos com **contagem a conferir** (saldo negativo).

Serve para ver de relance qual obra precisa de atenção.

### Matriz insumo × obra

Uma tabela com **uma linha por insumo** e **uma coluna por obra**, com o saldo do insumo em cada obra e o **total**.

- Entram os insumos que têm movimento em alguma das obras.
- A célula mostra **"—"** quando aquela obra não usa o insumo.
- Dá para filtrar pela busca, pela categoria e por "Só insumos com alerta em alguma obra".
- A situação de cada célula segue a da obra: o mínimo é por obra, então o mesmo saldo pode estar em dia numa e abaixo do mínimo em outra.
- O total soma só os saldos positivos: um saldo negativo numa obra não desconta o material das outras.

### Para que serve

Como o **cadastro de insumos é um só para a empresa**, o mesmo material cai na mesma linha em todas as obras. Antes de comprar o que falta numa obra, dá para ver se **sobra em outra**.

A matriz mostra onde está o material, mas **não transfere**: o sistema ainda não tem movimentação de transferência entre obras. Hoje a transferência se registra como uma **saída** na obra de origem e uma **entrada** na obra de destino.

### Pela assistente

Também dá para perguntar à assistente pela posição, pelos alertas e pelo valor do estoque de uma obra. Ela consulta e responde, mas não movimenta.`,
  },
];
