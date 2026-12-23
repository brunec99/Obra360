import type { ManualSection } from './types';

/** Manual da aba 3.5, Estoque. A POSIÇÃO DO ESTOQUE VEM SEMPRE DO SIENGE (saldo e custo médio do centro de
 * custo da obra; movimentos dos últimos 90 dias). Desde 30/11/2026 a SAÍDA bipada é lançada no Sienge
 * ("Bipar saída": tipo de saída, detalhe ou marca, apropriação por insumo); o ajuste de contagem não existe.
 * Desde 07/12/2026 a ENTRADA DE NOTA (modelo aprovado "Entrada de nota", regras 1 a 15) bipa a chave da NF-e,
 * confronta a nota com o pedido de compra e, batendo, lança a nota de compra no Sienge; as seções
 * `estoque-entrada-nota` (o passo a passo) e `estoque-entradas` (a visão "Entradas", as situações, o e-mail ao
 * Suprimentos e o que falta) foram escritas a partir das regras do modelo e do contrato em `domain/stock-entry.ts`.
 * Escrito a partir do contrato do módulo (`domain/stock.ts`, `domain/stock-exit.ts`, `stock-sienge.ts` e
 * `stock-read.ts`).
 *
 * Desde 09/12/2026 (modelo "Unidade de movimento", regras 1 a 8) a entrada de nota lê do cadastro do insumo no
 * Sienge as unidades de movimento e o fator de cada uma, leva a quantidade da nota para a unidade do pedido e liga
 * item a item também pelo preço convertido; a regra 7 de 07/12 ("unidade diferente é erro, sem conversão") saiu. A
 * seção `estoque-unidade-de-movimento` explica (separada da `estoque-entrada-nota` para nenhuma das duas passar do
 * limite de uma consulta ao manual).
 *
 * Em 07/12/2026 a entrada de nota dependia de o Sienge liberar ao usuário de API a leitura de "Notas Fiscais
 * Eletrônicas" e a gravação de "Nota Fiscal de Compra". O primeiro lançamento real foi em 11/12/2026 (NF-e 71660 do
 * Atmos, nota de compra 35451 no Sienge), e dele vieram dois pedidos do Suprimentos, descritos em `estoque-entradas`
 * (a "Situação" foi revista): o aviso do insumo que o Sienge lança na nota sem dar entrada no estoque (regra do
 * cadastro do insumo lá) e "Excluir lançamento" (a API do Sienge não exclui nota de compra: o Suprimentos exclui lá e o
 * Obra 360 confere e marca a entrada "Excluída", liberando a chave da NF-e).
 *
 * Atenção ao atualizar: até 30/11/2026 nenhum lançamento real de saída tinha sido feito pelo Obra 360 (a
 * tela foi conferida com dados simulados). Depois do primeiro uso real, reveja a seção `estoque-bipar`.
 *
 * Desde 05/12/2026 o Tauá lê o Sienge da Dreamis (outra base do Sienge, com códigos próprios); a seção
 * `estoque-sienge` explica. Até as migrações 0067 e 0068 serem aplicadas e as variáveis da Dreamis entrarem no
 * servidor, a aba do Tauá mostra o aviso no lugar do saldo. */
export const sections: ManualSection[] = [
  {
    id: 'estoque-visao-geral',
    title: 'Estoque: para que serve, onde fica e de onde vem o saldo',
    summary: 'Aba 3.5: almoxarifado da obra com a posição lida do Sienge; visões, o que é do Obra 360 e o que é lançado no Sienge.',
    keywords: [
      'estoque',
      'aba 3.5',
      '3.5',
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
    body: `## O que é a aba 3.5, Estoque

É o almoxarifado da obra. A aba mostra a **posição** (o saldo de cada insumo), as **movimentações** e as **análises**. Fica no grupo **3 · Controles de obra** do menu, como aba 3.5, no endereço /obras/{obraId}/estoque.

### De onde vem o saldo

**A posição do estoque vem sempre do Sienge.** O saldo e o custo médio de cada insumo são os do **centro de custo da obra** no Sienge (o centro de custo tem o mesmo código do empreendimento ligado à obra em Configurações da obra). O Obra 360 **não guarda saldo próprio** e não soma nada: mostra o que o Sienge informa.

As obras da ATR leem o **Sienge da ATR**. O **Tauá** lê o **Sienge da Dreamis**, outra base do Sienge (veja a seção do Sienge).

Por isso, **entradas, saídas e acertos de contagem são lançados no Sienge**: a entrada nasce da nota fiscal de compra e a saída é um movimento de consumo. O que se lança lá aparece aqui na leitura seguinte. Dois desses lançamentos podem ser feitos daqui e vão direto ao Sienge: a **saída bipada** e, desde 07/12/2026, a **entrada de nota**.

Logo abaixo do alternador das visões, a linha **"Lido do Sienge às HH:MM"** diz de quando é a leitura. Ela vale **15 minutos**: "Atualizar" antes disso devolve a mesma leitura. Passado esse tempo, a aba abre na hora com a última leitura (**"Posição das HH:MM, atualizando"**) e troca sozinha quando a nova chega; se o Sienge não responder, a última leitura continua na tela, com o aviso de que não atualizou (veja a seção do Sienge).

### As visões

A página é uma só. Quatro visões ficam no alternador, abaixo do cabeçalho:

- **Posição**: cartões e a tabela com o saldo de cada insumo.
- **Movimentações**: as entradas e saídas do Sienge nos **últimos 90 dias**, com filtro de período, tipo e busca, de 100 em 100 ("Ver mais"), e o botão **"Baixar CSV"**.
- **Análises**: valor em estoque, cobertura em dias, curva ABC, saídas por tipo de movimento, parados e sem preço.
- **Entradas** (desde 07/12/2026): as entradas de nota feitas pelo Obra 360 e a situação de cada uma (veja a seção da visão Entradas).

No cabeçalho ficam três botões: **"Insumos e etiquetas"** (o cadastro de insumos, os códigos de barras de cada um e as etiquetas com QR), **"Entrada de nota"** e **"Bipar saída"**.

### O que é do Obra 360

- O **estoque mínimo** de cada insumo, por obra (é ele que faz o insumo aparecer como "Abaixo do mínimo").
- Os **códigos de barras** ligados a cada insumo e as **etiquetas com QR**.
- O **cadastro de insumos**, um só para a empresa, ligado ao insumo do Sienge.
- As **análises** (cobertura, curva ABC, parados), calculadas sobre os números do Sienge.

### Bipagem

A **saída** pode ser bipada no Obra 360 (câmera do celular ou leitor de código de barras), pelo botão **"Bipar saída"**: ao registrar, o sistema **lança o movimento de saída no Sienge**, e esse lançamento não pode ser desfeito pelo Obra 360. A **entrada** é a nota fiscal: pelo botão **"Entrada de nota"** (desde 07/12/2026) o almoxarife bipa a chave da NF-e, o Obra 360 confere a nota com o pedido de compra e, só se bater, lança a nota de compra no Sienge, e os insumos entram no estoque conforme o cadastro de cada um no Sienge (veja a seção da entrada de nota); a nota também pode ser lançada direto no Sienge, como antes. **Ajuste de contagem** não existe aqui: é lançado no Sienge (veja a seção da bipagem).

### Quando o Sienge não pode ser lido

A tela **não mostra saldo nenhum**: no lugar da posição aparece o motivo e o botão **"Tentar de novo"**. Os motivos possíveis estão na seção do Sienge. "Insumos e etiquetas" continua funcionando.

### Quem vê

O módulo é **liberado pela classe de usuário**: um administrador marca "Estoque" na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua. Sem o módulo, a aba não aparece no menu e o endereço leva ao Dashboard da obra.

### Se a tela disser que está indisponível

Falta preparar o banco de dados para o módulo (uma migração a aplicar). As outras abas seguem normais; quem resolve é o administrador do sistema.

A assistente consulta o estoque de uma obra (posição, alertas, movimentações e análises, tudo do Sienge, e as entradas de nota registradas no Obra 360), mas não registra entrada, saída nem ajuste: a saída e a entrada de nota são feitas pela pessoa, na tela.`,
  },
  {
    id: 'estoque-bipar',
    title: 'Estoque: bipar a saída (lançada no Sienge)',
    summary:
      'A saída bipada vira movimento de estoque no Sienge: tipo de saída, detalhe ou marca, apropriação, confirmação e o que fazer se falhar.',
    keywords: [
      'bipar',
      'bipagem',
      'bipar saída',
      'registrar saída',
      'dar baixa no material',
      'leitor de código de barras',
      'conectar o leitor',
      'leitor bluetooth',
      'leitor usb',
      'leitor não lê',
      'câmera no iphone',
      'câmera não abre',
      'câmera do celular',
      'não consigo bipar',
      'botão de bipar sumiu',
      'lançar saída no sienge',
      'tipo de saída',
      'consumo',
      'apropriação',
      'item do orçamento',
      'aplicar a todos',
      'detalhe ou marca',
      'conferir no sienge',
      'desfazer saída',
      'sem saldo no sienge',
    ],
    screen: 'estoque',
    body: `## Bipar a saída

O botão **"Bipar saída"**, no cabeçalho da aba 3.5, abre a tela de bipar. Ela registra **só saída**, e o registro é **lançado no Sienge** como um movimento de estoque (um movimento por lote bipado). O Obra 360 não guarda saldo próprio: depois do lançamento, a posição é relida do Sienge.

**A entrada não é bipada nesta tela.** Ela entra pela nota fiscal: pelo botão **"Entrada de nota"**, ao lado, que lança a nota de compra no Sienge quando ela bate com o pedido (veja a seção da entrada de nota), ou direto no Sienge. **Ajuste de contagem** também não existe aqui: é lançado no Sienge.

### Passo a passo

1. **Tipo de saída no Sienge**: vem escolhido **"Consumo"**. A pessoa pode trocar por outro tipo de saída que a obra já use no Sienge. O documento é o mesmo que as saídas daquele tipo já usam, e o número do movimento é o Sienge que gera.
2. **Bipe os insumos**: com o leitor de código de barras (USB ou Bluetooth, funciona como um teclado), com a câmera do celular, ou digitando o código ou o nome no campo "Código ou nome do insumo". Cada bipada soma 1 na linha do insumo; a quantidade pode ser digitada.
3. **Detalhe ou marca**: o estoque do Sienge é por insumo, detalhe e marca. Se o insumo tem mais de uma linha com saldo (por exemplo, dois tamanhos), a tela pede para escolher de qual sai. Com uma só, vai sozinha.
4. **Apropriação** de cada insumo: é o item do orçamento em que a saída cai. A tela **sugere** o item onde o saldo daquele insumo está apropriado no Sienge. "Trocar" abre a busca nos itens do orçamento, por código ou descrição (a primeira busca da obra pode levar até um minuto). **"Aplicar a todos"** copia a apropriação de um insumo para todos os do lote. "Sem apropriação" é só para a obra que apropria no nível da obra no Sienge.
5. **Quem retirou** (empreiteiro da obra), **local de aplicação** e **observação** são opcionais e vão nas observações do movimento no Sienge, junto com "Obra 360" e o nome de quem registrou.
6. **"Registrar saída no Sienge"**: a tela pede confirmação e avisa que **o lançamento vai para o Sienge e não pode ser desfeito pelo Obra 360**. Para corrigir depois, só no Sienge.

### Avisos da tela

- **"Sem saldo no Sienge na última leitura"**: o insumo não tem saldo na leitura atual e a saída dele não pode ser lançada. Se a nota fiscal acabou de entrar no Sienge, volte à Posição e use "Atualizar".
- **"Acima do saldo lido no Sienge"**: é só aviso. O registro segue e o Sienge decide; se ele recusar, recusa o lote inteiro e a tela mostra o texto dele.
- **O Sienge recusou**: nada foi lançado. A lista continua na tela: corrija e registre de novo. Se o texto falar de apropriação, o item escolhido não serve para aquela obra (nível de apropriação diferente ou item bloqueado), ou a obra apropria no nível da obra e pede "Sem apropriação".
- **"Confira no Sienge antes de continuar"**: o Sienge não confirmou o lançamento (queda de rede, demora). O sistema **não reenvia sozinho**, para não lançar em dobro. Veja no Sienge se o movimento existe e responda na tela: "a saída está no Sienge" (limpa a lista) ou "não está no Sienge" (libera um novo envio).
- **Registrar o mesmo lote duas vezes** não lança duas vezes: o sistema reconhece o lote.
- **"O envio das HH:MM ficou sem resposta."**: o sinal caiu no meio do envio e não dá para saber se a saída foi lançada. Registre de novo para conferir, **antes de mudar a lista**: o mesmo lote não é lançado duas vezes.
- **"Sua sessão expirou."**, com **"Entrar de novo"**: o login abre em outra aba e o lote bipado continua onde estava.

### O lote fica guardado no aparelho

- A lista que você está bipando fica guardada no próprio aparelho (por obra e por pessoa). Se o celular fechar a página quando você troca de aplicativo, ou se a página recarregar, a lista volta sozinha com o aviso **"Lote recuperado: N insumos que estavam na tela às HH:MM."**, com os botões "Limpar a lista" e "Fechar aviso".
- O lote guardado só some quando a saída é registrada, quando você limpa a lista ou escolhe "Sair sem registrar", ou depois de **12 horas**. Sair pelo menu, sem passar por esse botão, mantém o lote.
- Registrar um lote recuperado é seguro: ele continua sendo o mesmo lote, e o mesmo lote nunca é lançado duas vezes no Sienge.
- Duas abas do mesmo aparelho mostram a mesma lista.

### Depois de registrar

O saldo é relido do Sienge em seguida: por alguns segundos a tela mostra a posição anterior com "atualizando". A saída recém-registrada aparece na visão **Movimentações** só na próxima leitura dos movimentos, que pode levar **até 60 minutos** (a linha da leitura diz de quando são as movimentações). Não é sinal de que a saída falhou: confira pelo saldo.

### Quando a bipagem não está disponível

- A obra **não tem nenhuma saída no Sienge nos últimos 90 dias**: o Obra 360 descobre o tipo de movimento e o documento pelas saídas que já existem. Lance a primeira saída direto no Sienge.
- Os **movimentos** do Sienge não puderam ser lidos, ou a **leitura do estoque** falhou.
- A pessoa é do **papel consulta**: o botão não aparece.

### Leitor de código de barras (de mão)

Não existe passo de "conectar" na tela: o leitor funciona como um teclado, e o navegador não sabe que ele existe. O bloco **"Como usar o leitor de código de barras"**, logo abaixo do campo, explica o mesmo que segue.

- **Ligar**: o USB é só plugar no computador; o Bluetooth se pareia nas configurações do computador ou do celular, como um teclado. Não precisa instalar nada.
- **Bipar**: com o selo verde **"Pronto para bipar"** ao lado do campo, passe o leitor no código: ele digita o código e aperta Enter, e cada leitura soma 1. Com o selo cinza ("Toque no campo para bipar"), toque no campo antes: se o cursor estiver na quantidade ou na observação, a leitura vai para lá.
- **A etiqueta do Obra 360 é QR**: precisa de leitor 2D (de imagem). O leitor a laser (1D) só lê o código de barras da embalagem.
- **Bipou e nada entrou**: o leitor precisa mandar Enter depois do código (sufixo "Enter" ou "CR", na configuração do leitor).
- **No celular** com leitor Bluetooth, o teclado da tela fica fechado para o leitor; tocar no campo abre o teclado para digitar.

### Código de barras desconhecido

Se o código lido não está no cadastro, a tela pede para dizer que insumo é (busca pelo nome) e liga o código a ele; na próxima bipada já reconhece, em todas as obras. Insumo novo não é cadastrado na bipagem: ele entra no cadastro sozinho quando tem saldo no Sienge.

A câmera funciona no Android e no iPhone: no Chrome do Android usa o leitor do próprio navegador; no Safari do iPhone (e no Firefox), desde 02/12/2026, usa um leitor do Obra 360 que é carregado quando a câmera é ligada. A câmera liga pelo botão "Ligar câmera" e o navegador pede permissão na primeira vez. Depois disso, se você troca de aplicativo ou atende uma ligação com a câmera ligada, ela **religa sozinha** ao voltar para a tela, quando o navegador já tem a permissão (no Chrome do Android; no iPhone e no Firefox costuma ficar o botão, como antes). "Desligar câmera" desliga de vez. Vale também na entrada de nota. Se a permissão foi negada, libere a câmera para o site nas configurações do navegador (no iPhone, Ajustes → Safari → Câmera) e abra a tela de novo. Aponte para o código dentro da moldura; código de barras na vertical precisa do celular virado na mesma direção.

Até 30/11/2026 nenhum lançamento real tinha sido feito por esta tela: se algo estiver diferente deste manual, vale a tela.`,
  },
  {
    id: 'estoque-entrada-nota',
    title: 'Estoque: entrada de nota (bipar a chave da NF-e e lançar a nota no Sienge)',
    summary: 'Entrada de nota: bipar a chave da NF-e, ligar ao pedido de compra, confrontar e, batendo, lançar a nota de compra no Sienge.',
    keywords: [
      'entrada de nota',
      'dar entrada na nota',
      'dar entrada no material',
      'lançar nota fiscal',
      'bipar a nota',
      'bipar entrada',
      'registrar entrada',
      'chave de acesso da nota',
      'chave da nf-e',
      'danfe',
      'código de barras da nota',
      'nota fiscal de compra',
      'pedido de compra',
      'ligar a nota ao pedido',
      'trocar o item do pedido',
      'confronto da nota com o pedido',
      'salvar entrada',
      'nota ainda não chegou ao sienge',
      'nota já lançada',
      'entrega parcial',
    ],
    screen: 'estoque',
    body: `## Entrada de nota

Desde 07/12/2026 o botão **"Entrada de nota"**, no cabeçalho da aba 3.5, ao lado de "Bipar saída", dá entrada no estoque pela **nota fiscal do fornecedor**. O almoxarife bipa a chave da nota; o Obra 360 traz a nota do Sienge, liga cada item ao pedido de compra, leva a quantidade da nota para a unidade do pedido (desde 09/12/2026, pela unidade de movimento do cadastro do Sienge) e confere, insumo por insumo, a quantidade, o custo unitário, o custo total e o frete. **Se bater**, "Salvar entrada" lança a nota de compra no Sienge, ligada ao pedido (que é baixado), e os insumos entram no estoque conforme o cadastro de cada um no Sienge. **Se não bater**, nada vai ao Sienge: cada linha diz o erro e a tela oferece "Avisar o Suprimentos".

**Quem pode**: quem tem o módulo Estoque e a obra, menos o papel consulta (a mesma liberação do "Bipar saída"). O botão só aparece na obra ligada a um empreendimento do Sienge (Configurações da obra). O papel consulta vê a visão "Entradas", mas não dá entrada.

### 1. Bipar a chave da nota

- A **chave de acesso** tem **44 números** e fica embaixo do código de barras da **DANFE**, a folha que acompanha o material. Passe o leitor de mão, use a câmera do celular (funciona também no iPhone) ou digite os 44 números.
- O sistema confere o **dígito verificador**: chave lida errada não segue ("A chave foi lida errada…"). Bipe de novo ou confira a digitação.
- Só entra **NF-e de produto (modelo 55)**. Cupom (NFC-e, modelo 65) e nota de serviço não entram.
- Lida a chave, a tela já mostra o que ela diz: o fornecedor (pelo CNPJ), o número e a série da nota e o mês da emissão.

### 2. A nota vem do Sienge

**Ninguém digita itens**: o Obra 360 busca a nota no Sienge pela chave (o Sienge recebe as notas da SEFAZ ao longo do dia) e mostra a emissão, o valor e os itens. Paradas desta etapa:

- **"Esta nota ainda não chegou ao Sienge."** O Sienge recebe a NF-e algumas horas depois da emissão: tente mais tarde. Se o material precisar entrar hoje, fale com o Suprimentos.
- **Nota já lançada**: se ela já entrou pelo Obra 360, a tela diz quando e por quem; se o Sienge já tem a nota de compra do mesmo fornecedor com o mesmo número e série, diz o lançamento, a data e quem lançou. Não dê entrada de novo.
- **Fornecedor não cadastrado no Sienge**, ou **nenhum pedido autorizado dele com saldo nesta obra**: fale com o Suprimentos. Sem pedido, a nota não entra pelo Obra 360.
- Nota de **devolução**, **complementar** ou **de ajuste**, ou nota que a SEFAZ **não autorizou** (cancelada ou denegada): não entra; fale com o Suprimentos.
- **"O Sienge ainda não liberou a leitura de notas fiscais eletrônicas para o Obra 360."** Lance a nota direto no Sienge (veja a "Situação" na seção da visão Entradas).

### 3. Ligar ao pedido de compra

- Aparecem os **pedidos autorizados** do fornecedor da nota **nesta obra** com quantidade **em aberto**. O pedido que a nota cita já vem **marcado**.
- Uma nota pode atender **mais de um pedido** do mesmo fornecedor: marque os dois.
- Cada item da nota é **ligado sozinho** a um item do pedido: primeiro pelo **item do pedido escrito na nota** pelo fornecedor; senão **pelo preço** (desde 09/12/2026: o custo da nota, numa unidade de movimento do insumo, igual ao preço de um único item do pedido); senão pela **descrição** (as palavras do insumo do pedido que aparecem na nota: "Desinfetante" está em "DESINFETANTE 05L LAVANDA"), com quantidade que cabe no pendente; senão, sobrando um item de cada lado, os dois. A linha diz como foi ligado ("citado na nota", "pelo preço", "pela descrição", "único item pendente" ou "escolhido na tela"). Confira: **"trocar"** liga a outro item do pedido.

### 4. O confronto, linha a linha

As contas são feitas **na unidade do pedido**. Se a nota veio em outra unidade (UN na nota e litro no pedido, pacote e rolo), a coluna **"Un. de movimento"** diz em que unidade está a quantidade da nota, e o fator do cadastro do Sienge faz a conta: 5 un = 25 l (veja a seção da unidade de movimento).

- **Quantidade**: a da nota, já na unidade do pedido, pode ser **menor** que a pendente no pedido (entrega parcial: o resto continua pendente), **nunca maior**.
- **Unidade**: só trava a linha quando a unidade do pedido **não tem fator** no cadastro do insumo no Sienge, ou quando o cadastro **não pôde ser lido** e a nota e o pedido estão em unidades diferentes.
- **Custo unitário**: o da nota, já com o desconto do item e na unidade do pedido, igual ao **preço líquido do pedido**, com folga de **R$ 0,01**.
- **Custo total do item** (quantidade × unitário): folga de **R$ 0,05**, só para o arredondamento.
- **Frete**: igual ao do pedido.
- Item da nota **sem par** no pedido é erro.

Cada erro vem com os dois valores e a diferença, como em "Custo unitário diferente: nota R$ 312,50, pedido R$ 300,77 (R$ 11,73 a mais)". Na linha convertida, a frase mostra a conta: "Quantidade maior que a pendente no pedido: nota 4 pct = 32 rol, pendente 30 rol (2 rol a mais)."

### 5. Bateu: "Salvar entrada"

- Clique em **"Salvar entrada"**. O Obra 360 lança a **nota de compra** no Sienge (documento NFE, número, série, fornecedor, empresa, tipo de movimento Compra, data de emissão da nota e, como data de entrada, o dia do lançamento) e os itens a partir das **entregas do pedido**, com as quantidades conferidas **na unidade do pedido** (a quantidade convertida: 25 l, e não 5 un) e o **saldo do pedido mantido**.
- A **chave da NF-e vai escrita na observação** da nota de compra, junto com o pedido e quem conferiu: a integração do Sienge não aceita a chave no lançamento.
- Os insumos **entram no estoque na hora**: a tela mostra o que entrou, com o saldo antes e o de agora, relido do Sienge. O insumo que o Sienge deixou fora do estoque (regra do cadastro dele no Sienge) sai como **"Não entrou"**, com o aviso (veja a seção da visão Entradas).
- **Falta o financeiro, no Sienge**: parcelas, vencimento, boleto e título. A Central de Faturas e o Suprimentos seguem como hoje.
- Se o Sienge **recusar**, a tela mostra o motivo que ele deu e **nada entra no estoque**. Se ele **criar a nota e recusar os itens**, a entrada fica como **"Falha no lançamento"**, com o número da nota no Sienge (veja a seção da visão Entradas).
- O Obra 360 **nunca tenta de novo sozinho** e não lança a mesma nota duas vezes. Para lançar de novo, o lançamento tem de ser **excluído** antes (no Sienge e depois em "Excluir lançamento": veja a seção da visão Entradas).

### 6. Não bateu

"Salvar entrada" fica **travado**: os insumos só entram no estoque quando a nota bate com o pedido. **"Avisar o Suprimentos"** registra a divergência e manda o e-mail (veja a seção da visão Entradas). Corrigido o pedido ou a nota, bipe a nota de novo.`,
  },
  {
    id: 'estoque-unidade-de-movimento',
    title: 'Estoque: unidade de movimento e fator de conversão na entrada de nota',
    summary:
      'Nota numa unidade e pedido em outra: o fator do cadastro do Sienge, a coluna "Un. de movimento", a conta na unidade do pedido e o erro sem fator.',
    keywords: [
      'unidade de movimento',
      'fator de conversão',
      'conversão de unidade',
      'unidade diferente',
      'unidade do pedido',
      'un. de movimento',
      'nota em unidade e pedido em litro',
      'pacote e rolo',
      'cadastro de unidades do insumo',
      'unidade sem fator',
    ],
    screen: 'estoque',
    body: `## Unidade de movimento na entrada de nota

Desde 09/12/2026 a nota pode vir numa unidade e o pedido em outra. Exemplo do Blentt: o desinfetante veio na nota em **UN** (o galão de 5 litros) e o pedido está em **litros**. Antes, a linha travava com "unidade diferente"; agora o Obra 360 converte pelo cadastro do Sienge e confere na unidade do pedido.

### De onde vêm as unidades e o fator

- Do **cadastro do insumo no Sienge**: as unidades de movimento ativas de cada insumo na obra, cada uma com o **fator** sobre a unidade padrão do insumo. Desinfetante: litro padrão, 1 un = 5 l, 1 lt (lata) = 5 l.
- **Nada se cadastra no Obra 360.** Unidade que falta, ou fator errado, o **Suprimentos** cadastra ou corrige no Sienge. A leitura do cadastro vale **15 minutos** por insumo: passado esse tempo, bipe a nota de novo e a unidade nova aparece.
- O pedido nem sempre está na unidade padrão do insumo (o papel higiênico pode ter sido pedido em pacote): por isso a conta usa os dois fatores.

### A coluna "Un. de movimento"

- Em cada linha da nota ligada a um item do pedido, a lista traz as unidades cadastradas do insumo, com o fator escrito em cada uma ("1 un = 5 l"; a padrão aparece como "padrão do insumo"). A pessoa diz **em que unidade está a quantidade da nota**. A unidade que o fornecedor escreveu (UN, PCT, FD) continua sendo a da nota.
- A lista **já vem escolhida**: primeiro a unidade em que o custo da nota bate com o preço do pedido (**pelo preço**, folga de R$ 0,01; se duas baterem, a de mesmo nome da unidade da nota); senão, a de **mesmo nome da unidade da nota** ("UN" = "un"); senão, **a do pedido**. Insumo com uma unidade só mostra só ela. A tela diz de onde veio a escolha.
- O preço vem antes do nome porque o fornecedor às vezes chama o pacote de "unidade": pelo nome, 30 UN seriam 30 rolos; pelo preço, são 30 pacotes. **Confira a conta com o que chegou** e troque a unidade se não for ela.

### A conta, na unidade do pedido

- Quantidade no pedido = quantidade da nota × fator da unidade escolhida ÷ fator da unidade do pedido. Custo unitário no pedido = custo da nota ÷ a mesma razão. Desinfetante: 5 un × 5 ÷ 1 = **25 l**, e R$ 9,11 ÷ 5 = **R$ 1,822** o litro.
- Quantidade (até o pendente), custo unitário, custo total e frete são conferidos nessa unidade, com as mesmas folgas de antes.
- **Ao Sienge vai a quantidade convertida** (25 l, e não 5 un), com o saldo do pedido mantido: a nota de compra pela integração não tem campo de unidade de movimento.
- A entrada guarda a unidade escolhida, o fator e a conta. A visão **Entradas**, o **e-mail ao Suprimentos** e a assistente mostram a conta assim: "5 un = 25 l". As entradas feitas antes de 09/12/2026 não têm a conta.

### Quando a unidade trava a linha

- **A unidade do pedido não tem fator** no cadastro do insumo (não está lá, ou o fator está zerado): "A unidade do pedido (pct) não tem fator no cadastro do insumo no Sienge: peça ao Suprimentos o cadastro da unidade de movimento." Cadastrada a unidade no Sienge, bipe a nota de novo.
- **O cadastro não pôde ser lido** do Sienge e a nota e o pedido estão em unidades diferentes: "Unidade diferente: nota em CX, pedido em un, e o cadastro de unidades do insumo não pôde ser lido do Sienge. Confira de novo; se continuar, avise o Suprimentos." Com a mesma unidade dos dois lados, a linha segue sem conversão.

### O painel no desenho do Sienge

O confronto segue o desenho da entrada de nota do Sienge, linha a linha: à esquerda, o item da nota (descrição, quantidade, unidade e valor); à direita, na mesma linha, o item do pedido ligado (insumo, quantidade pendente, unidade de movimento, valor e número do pedido); na ponta, a situação, com o erro escrito. No celular, cada linha vira um cartão: a nota em cima, o pedido embaixo.

### A ligação pelo preço convertido

Para ligar sozinho o item da nota ao item do pedido, depois do item do pedido escrito na nota pelo fornecedor, vale o **preço convertido**: o custo da nota, numa das unidades cadastradas do insumo, igual ao preço de **um único** item do pedido, com a quantidade cabendo no pendente nessa unidade. Quando mais de um item serve, nenhum é ligado por aqui: segue para a descrição ou a pessoa escolhe em "trocar".

Até 09/12/2026 nenhuma nota real tinha sido lançada com conversão: se algo estiver diferente deste manual, vale a tela.`,
  },
  {
    id: 'estoque-entradas',
    title: 'Estoque: visão Entradas, nota divergente, falha, excluir o lançamento, insumo fora do estoque e aviso ao Suprimentos',
    summary:
      'Visão Entradas: situações (Lançada, Divergente, Falha, Excluída), excluir o lançamento, insumo fora do estoque e aviso ao Suprimentos.',
    keywords: [
      'visão entradas',
      'entradas de nota',
      'lista de entradas',
      'nota divergente',
      'divergência na nota',
      'avisar o suprimentos',
      'e-mail de divergência',
      'aviso de divergência de nota',
      'falha no lançamento',
      'recusada pelo sienge',
      'excluir a nota no sienge',
      'nota criada sem itens',
      'lançada no sienge',
      'central de faturas',
      'pipefy',
      'notas fiscais eletrônicas',
      'dias da emissão à entrada',
      'fornecedor com divergência',
      'excluir lançamento',
      'excluir a entrada',
      'entrada excluída',
      'lançar a nota de novo',
      'insumo fora do estoque',
      'não entrou no estoque',
      'nota lançada sem entrada no estoque',
    ],
    screen: 'estoque',
    body: `## A visão "Entradas"

É a quarta visão do alternador da aba 3.5, ao lado de Posição, Movimentações e Análises (desde 07/12/2026). Lista as **entradas de nota da obra feitas pelo Obra 360**, a mais recente primeiro: quando foi bipada, a nota (número e fornecedor), o pedido, o valor, quem bipou e a **situação**. No alto, o filtro das situações, com a contagem de cada uma (**Divergente**, **Falha no lançamento**, **Lançada no Sienge** e, desde 11/12/2026, **Excluída**), e **"Todas"**: "Recusada pelo Sienge" e "Lançando" só aparecem em "Todas". Clicar numa linha abre a entrada como foi gravada: a chave, o pedido, o confronto item a item com os erros (e, na linha convertida, a conta na unidade do pedido, como "Na unidade do pedido: 5 un = 25 l"), a resposta do Sienge e quando o Suprimentos foi avisado. A visão abre para quem tem o módulo, inclusive o papel consulta. A nota lançada direto no Sienge não aparece aqui: aparece em Movimentações.

### As situações

- **Lançada no Sienge**: a nota de compra foi criada no Sienge, com os itens, e o pedido foi baixado. A linha traz o número da nota de compra no Sienge e, se algum insumo ficou fora do estoque, o selo **"1 insumo fora do estoque"** (veja abaixo).
- **Divergente**: o confronto não bateu e alguém clicou em "Avisar o Suprimentos". Nada foi ao Sienge. Corrigida, a mesma nota pode ser bipada de novo; se bater, ganha uma linha "Lançada no Sienge" e a divergente fica na lista como histórico.
- **Falha no lançamento**: o Sienge **criou a nota de compra e recusou os itens** (a linha traz o número da nota criada), ou **não confirmou** o lançamento. No primeiro caso, o Suprimentos **exclui a nota no Sienge** e depois alguém confirma em **"Excluir lançamento"** (veja abaixo), e aí a nota pode ser bipada de novo. No segundo, confira no Sienge se a nota foi criada antes de qualquer nova tentativa.
- **Recusada pelo Sienge**: o Sienge recusou a nota e nada foi criado lá; a resposta dele fica gravada. Resolva o que ele apontou (em geral com o Suprimentos) e bipe de novo.
- **Lançando**: só durante a gravação. Se ficar assim, o lançamento foi interrompido: confira no Sienge antes de bipar de novo.
- **Excluída** (desde 11/12/2026): a nota de compra foi excluída no Sienge e a exclusão foi conferida pelo Obra 360. O detalhe mostra quando, quem excluiu e o motivo. Ela fica na lista como histórico, **não conta como lançada nem soma valor**, e a chave da NF-e fica **livre para ser bipada de novo**.

Em nenhum caso o Obra 360 tenta de novo sozinho.

### Insumo fora do estoque

O Sienge pode lançar a nota e **baixar o pedido sem dar entrada do insumo no estoque**: quem decide é o **cadastro do insumo no Sienge**, insumo por insumo (o mesmo acontece em nota lançada à mão). Visto no primeiro lançamento real, em 11/12/2026. Por isso, depois de lançar, o Obra 360 lê a nota no Sienge e avisa: na tela do lançamento o insumo sai como **"Não entrou"**; na lista, a lançada ganha o selo **"N insumos fora do estoque"**; no detalhe, o aviso diz quais. **Não é falha do Obra 360** e nada precisa ser refeito aqui. Se o insumo deveria entrar no estoque desta obra, **fale com o Suprimentos**, que acerta o cadastro no Sienge.

### Excluir o lançamento

A **API do Sienge não exclui nota de compra**. Por isso a exclusão tem dois passos, nesta ordem:

1. **Excluir a nota de compra no Sienge**: quem faz é o Suprimentos (ou quem tem acesso a isso no Sienge).
2. **Confirmar no Obra 360**: no detalhe da entrada, **"Excluir lançamento"**, escreva o **motivo** (obrigatório, de 5 a 500 caracteres) e clique em **"Conferir e excluir"**. O Obra 360 confere no Sienge que a nota sumiu e marca a entrada como **Excluída**.

Se a nota ainda estiver no Sienge, a tela diz isso e **nada muda**: exclua lá primeiro. Dá para excluir a **lançada** e a **falha no lançamento** em que o Sienge chegou a criar a nota de compra. O botão aparece para quem movimenta o estoque da obra (a mesma liberação de "Bipar saída"; o papel consulta não vê). Excluída a entrada, a nota pode ser bipada e lançada de novo. A assistente não exclui: ela só diz quais foram excluídas, quando, por quem e o motivo.

### "Avisar o Suprimentos" e o e-mail

- O botão aparece quando o confronto não bate. Ele grava a entrada como **Divergente** e manda um e-mail com a nota, o pedido e o erro de cada linha (na linha convertida, também a conta na unidade do pedido, como "5 un = 25 l"). Nada vai ao Sienge.
- Recebem as pessoas com a marca **"Aviso de divergência de nota"** e a obra liberada (na prática, o Suprimentos e o engenheiro da obra). O administrador marca pessoa a pessoa em Configurações → Usuários, visão "Classes", nas colunas dos avisos (os avisos não entram nas classes). A marca não abre tela nenhuma: só põe a pessoa na lista do e-mail.

### Os números da entrada de nota

Contam as entradas pelo dia em que foram bipadas: **notas lançadas** e o valor (e, desde 11/12/2026, quantas tiveram **insumo fora do estoque**), **divergentes** (a mesma nota avisada várias vezes conta uma; a que divergiu e depois foi lançada conta nas duas), **falhas no lançamento**, **excluídas** (desde 11/12/2026; não entram nas lançadas nem no valor), a **média de dias entre a emissão da nota e a entrada** (só das lançadas) e os **fornecedores com divergência**. Aparecem no Dashboard geral (aba Estoque), na aba 0 da obra, no relatório semanal de sábado (bloco "Entradas de nota" da semana) e na assistente, que lê as entradas de cada obra e só lê.

### Situação em 11/12/2026

- O **primeiro lançamento real** foi em 11/12/2026, no Atmos (NF-e 71660, nota de compra 35451 no Sienge). Dele vieram o aviso do insumo fora do estoque e "Excluir lançamento".
- Se a tela avisar que o Sienge **não liberou** a leitura de notas fiscais eletrônicas ou a gravação de nota fiscal de compra, nada é lançado: lance a nota direto no Sienge.
- O fiscal precisa aceitar a nota lançada **sem a chave no campo próprio** (a chave vai na observação).
- Se a tela disser que a entrada de nota (ou a exclusão) está **indisponível**, falta preparar o banco de dados (uma atualização a aplicar); o resto do estoque segue normal.
- No Tauá, a nota e os pedidos são lidos, e a nota é lançada, no **Sienge da Dreamis**, como o resto do estoque da obra.
- Se algo estiver diferente deste manual, vale a tela.

### Fica fora desta etapa

- O envio da nota à **Central de Faturas** (ou ao card do pedido) pelo **Pipefy**: fica para a próxima etapa. Nesta, a Central e o Suprimentos seguem como hoje.
- **Nota de serviço (NFS-e)** e medição, NFC-e e cupom.
- **Material sem pedido**: não existe compra de obra sem pedido aprovado.
- **Cadastrar ou mudar unidade de movimento e fator** pelo Obra 360: continua no Sienge, com o Suprimentos. A conversão em si existe desde 09/12/2026 (veja a seção da unidade de movimento).
- **Devolução**, sobra e **transferência** entre obras.`,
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

Os códigos e as etiquetas são o que o leitor e a câmera reconhecem em "Bipar saída" (veja a seção da bipagem).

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

O botão "Ajustar contagem" existiu no primeiro dia do módulo e foi retirado: um ajuste gravado só aqui não mudaria o saldo do Sienge, que é o que a tela mostra, e o Sienge não oferece ajuste pela integração.`,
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
    summary: 'Quem tem o módulo define mínimo, liga código e bipa a saída (lançada no Sienge); consulta só lê; cadastro é do admin.',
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
      'quem pode dar entrada de nota',
    ],
    screen: 'estoque',
    body: `## Quem faz o quê no Estoque

### Para abrir a aba

O módulo **"Estoque"** vem da classe de usuário: um administrador o marca na classe, em **Configurações → Classes de usuário**, ou dá à pessoa uma classe que o inclua. A pessoa também precisa ter a obra liberada. Administradores veem todas as obras e todos os módulos.

Não existe um papel "almoxarife" no sistema: o almoxarife é a pessoa que tem o módulo Estoque e a obra.

### Quem tem o módulo e não é do papel consulta

- Vê a posição, as movimentações e as análises.
- Define e tira o **estoque mínimo**.
- **Liga um código** de barras a um insumo.
- Imprime as **etiquetas** com QR.
- Traz um insumo do cadastro da empresa para a obra.
- **Bipa a saída**, que é lançada no Sienge (veja a seção da bipagem).
- Dá **entrada de nota** (desde 07/12/2026): bipa a chave da NF-e e, se a nota bater com o pedido de compra, a nota de compra é lançada no Sienge; se não bater, avisa o Suprimentos (veja a seção da entrada de nota).
- Confirma a **exclusão do lançamento** (desde 11/12/2026), depois que a nota de compra foi excluída no Sienge (veja a seção da visão Entradas).

### O papel consulta

Só **visualiza**: posição, movimentações, análises e a visão Entradas. Se tentar gravar, o sistema responde "O papel consulta só visualiza o estoque. Peça a um administrador para movimentar."

### Só o administrador

- **Edita** o nome, a unidade e a categoria de um insumo.
- **Inativa** e reativa um insumo.
- **Desliga** um código de um insumo (para ligá-lo a outro).
- Usa o **"Buscar insumos do Sienge"**.

O motivo: o cadastro de insumos é **um só para a empresa**. Mudar o nome de um insumo ou desligar um código muda para todas as obras ao mesmo tempo. Quem não é administrador e tenta recebe "Só um administrador altera o cadastro de insumos."

### O que ninguém faz no Obra 360

**O Obra 360 não guarda saldo próprio.** O que muda o saldo a partir daqui é a **saída bipada** e, desde 07/12/2026, a **entrada de nota**, as duas lançadas no Sienge por quem tem o módulo e não é do papel consulta. O acerto de contagem é lançado direto no Sienge, por quem tem acesso ao estoque de lá; nem o administrador faz isso pelo Obra 360. A nota de compra que ficou com **falha no lançamento** é excluída no Sienge pelo Suprimentos: o Obra 360 não exclui nota.

### Se você não consegue

- **Não vejo a aba 3.5**: falta o módulo "Estoque" ou a obra. Peça ao administrador.
- **Não tem o botão "Bipar saída"**: você é do papel consulta, ou o Sienge não pôde ser lido. "Ajustar contagem" não existe: o acerto é no Sienge.
- **Não tem o botão "Entrada de nota"**: você é do papel consulta (a liberação é a mesma do "Bipar saída"), ou a obra ainda não está ligada a um empreendimento do Sienge (Configurações da obra).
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
      'estoque do tauá',
      'estoque da dreamis',
      'insumo com dreamis no nome',
      'estoque lido de outra conta do sienge',
    ],
    screen: 'estoque',
    body: `## O Estoque e o Sienge

### Como a leitura funciona

- O estoque do Sienge é guardado por **centro de custo**. O centro de custo da obra tem o **mesmo código do empreendimento** ligado a ela em **Configurações da obra** (seção "Orçamento do Sienge"; é a mesma ligação da visão Custos e do Diário de Obra).
- A cada abertura da aba, o Obra 360 pede ao Sienge a **posição** (saldo e custo médio de cada insumo) e os **movimentos dos últimos 90 dias**.
- Para poupar a cota de consultas da empresa no Sienge, a posição lida **vale 15 minutos** e os movimentos, **60 minutos**. Dentro desse tempo, abrir a aba de novo, ou clicar em **"Atualizar"**, devolve a mesma leitura. A linha "Lido do Sienge às HH:MM · nova leitura a partir das HH:MM" mostra os dois horários.
- **Passado esse tempo, a aba não fica esperando**: abre na hora com a **última leitura do Sienge** e a linha vira **"Posição das HH:MM, atualizando"**; a leitura nova acontece por trás e a tela troca sozinha quando ela chega. O saldo continua sendo sempre o do Sienge: o que muda é que a tela mostra a leitura anterior, com a hora dela, enquanto espera a nova.
- **Se o Sienge não responder** na releitura, a última leitura boa continua na tela: a linha diz "Posição das HH:MM, não atualizou" e um aviso traz o motivo, a hora da última leitura boa e **"Tentar de novo"** (o sistema espera um minuto antes de perguntar de novo ao Sienge). Com a sessão vencida, o aviso traz "Entrar de novo", que abre o login em outra aba.
- **Depois de uma saída bipada**, só a posição é relida em seguida. Os movimentos seguem a janela deles: a saída recém-registrada pode levar **até 60 minutos** para aparecer em Movimentações, e a linha da leitura mostra de quando são as movimentações quando elas são mais antigas que a posição.
- Só a aba da obra mostra a última leitura desse jeito; o Dashboard geral, o relatório semanal e a assistente esperam a leitura nova.
- O Dashboard geral lê só a posição de cada obra, sem os movimentos.
- Fora a **saída bipada** e a **entrada de nota** (que lança a nota de compra), o Obra 360 **só lê** o estoque do Sienge.

### O Tauá e o Sienge da Dreamis (desde 05/12/2026)

O Obra 360 fala com **dois Sienges**: o da **ATR**, onde estão as obras da ATR, e o da **Dreamis**, onde está o **Tauá** (obra tocada pela Takt). A conta de cada obra é escolhida pelo administrador em **Configurações da obra**, na seção do Sienge, junto com o empreendimento; toda obra nasce na ATR.

- No Tauá, a **posição**, as **movimentações**, a **saída bipada**, a **entrada de nota** (a nota e os pedidos), a **apropriação** e o **"Buscar insumos do Sienge"** vão todos ao **Sienge da Dreamis**, com o usuário de integração da Dreamis. Nada do Tauá é lido nem lançado no Sienge da ATR, e vice-versa.
- São bases separadas, com **códigos próprios**: o centro de custo 1 da Dreamis não é o centro de custo 1 da ATR, e o insumo 2 da Dreamis não é o insumo 2 da ATR. Por isso o cadastro guarda, em cada insumo ligado ao Sienge, **de qual conta ele é**, e um insumo da ATR nunca é usado para o saldo do Tauá.
- O **cadastro de insumos continua um só** para a empresa, e o **nome não se repete**. Quando um insumo da Dreamis tem o mesmo nome de um insumo que já existe (da ATR, ou criado à mão), ele entra com **"(Dreamis)" no fim**: por exemplo, "Cimento CP II (Dreamis)". O insumo que já existia não muda. Na matriz do Dashboard geral, os dois aparecem em linhas separadas.
- Se um insumo da ATR for bipado na saída do Tauá (ou o contrário), o sistema **recusa** e explica: a saída só pode usar o insumo da posição da própria obra.
- A leitura de 15 minutos, a de 60 e a espera depois de uma recusa valem **para cada conta separadamente**: uma recusa do Sienge da Dreamis não segura a leitura das obras da ATR.

**Situação em 05/12/2026:** a ligação do Tauá com a Dreamis ainda depende de duas coisas do lado do sistema: aplicar no banco as atualizações "0067" e "0068" (contas do Sienge) e cadastrar no servidor o acesso ao Sienge da Dreamis. Enquanto faltar alguma, a aba do Tauá mostra o motivo no lugar do saldo (veja os avisos abaixo); as obras da ATR seguem normais.

### Os avisos, quando a leitura não vem

Quando a aba **nunca teve leitura** nesta abertura, no lugar do saldo aparece um destes motivos, com o botão **"Tentar de novo"** (se já havia leitura na tela, ela continua, com o aviso de que não atualizou):

- **"Esta obra ainda não está ligada a um empreendimento do Sienge."** Faça a ligação em Configurações da obra.
- **"O Sienge recusou a leitura do estoque: falta liberar os recursos de estoque para o usuário de API."** O usuário de integração do Obra 360 não tem permissão no estoque do Sienge. Quem resolve é o **administrador do Sienge**, no Painel de Integrações. Depois de uma recusa, o sistema espera um minuto antes de perguntar de novo ao Sienge.
- **"O servidor do Obra 360 está sem as variáveis de acesso ao Sienge."** É configuração do servidor; avise o administrador do sistema.
- No Tauá: **"Sienge da Dreamis não configurado: defina SIENGE_DREAMIS_SUBDOMAIN, SIENGE_DREAMIS_API_USER e SIENGE_DREAMIS_API_PASSWORD no servidor."** Falta o acesso ao Sienge da Dreamis no servidor; avise o administrador do sistema.
- No Tauá: **"O estoque desta obra é lido do Sienge da Dreamis (Tauá): aplique as migrações 0067_sienge_accounts.sql e 0068_sienge_account_keys.sql…"** Faltam as atualizações do banco que guardam a conta de cada insumo; avise o administrador do sistema.
- **Outra falha** (limite de consultas atingido, Sienge fora do ar, centro de custo não encontrado): a mensagem diz qual. Em geral basta tentar de novo em alguns minutos.

Sem nenhuma leitura do Sienge, a tela **não mostra saldo**: o Obra 360 não tem um saldo próprio para pôr no lugar. O cadastro, os códigos de barras e o mínimo continuam em "Insumos e etiquetas".

Pode acontecer de a **posição** ser lida e os **movimentos** não. Aí a posição aparece normalmente e um aviso diz que as movimentações, a cobertura e os parados ficam sem dado.

### "Buscar insumos do Sienge"

É um botão de "Insumos e etiquetas", **só para administradores**. Ele traz o **cadastro de insumos** do orçamento da obra: nome, unidade, o código do orçamento (algo como 02.049.001), o código numérico que liga o insumo ao estoque e o código de barras, quando o Sienge tem. A leitura é limitada a **uma por hora** por obra. Ele não traz saldo: o saldo vem da leitura da posição.

### Situação em 30/11/2026

- A leitura do estoque foi liberada no Sienge e conferida numa obra (Atmos). Se o Sienge recusar a leitura em alguma obra, a aba mostra o aviso de recusa no lugar do saldo.
- A saída bipada passou a ser lançada no Sienge; nenhum lançamento real tinha sido feito até essa data. Se algo na tela estiver diferente deste manual, vale a tela.

### O que ainda falta

- Conferir a leitura do estoque nas **outras obras** e pelo usuário de integração do servidor.
- O **primeiro lançamento real** de uma saída bipada pelo Obra 360 (a tela foi conferida com dados simulados).
- Para a **entrada de nota** (desde 07/12/2026): a liberação, no Sienge, da leitura de notas fiscais eletrônicas e da gravação de nota fiscal de compra, e o primeiro lançamento real por ela (veja a seção da visão Entradas).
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

A aba **só lê**, e o saldo de cada obra vem **do Sienge** (o centro de custo de cada obra), como na aba 3.5. O mínimo é o cadastrado no Obra 360, na aba 3.5 da obra.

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

### Entradas de nota

Desde 07/12/2026 os números das **entradas de nota** de cada obra também entram no Dashboard geral (aba Estoque), na aba 0 da obra e no relatório semanal: notas lançadas no Sienge, divergentes, falhas no lançamento, a média de dias entre a emissão da nota e a entrada e os fornecedores com divergência. Desde 11/12/2026 entram também as **excluídas** (coluna própria; na lista, quando, por quem e o motivo) e as lançadas com **insumo fora do estoque** do Sienge (embaixo das lançadas; na lista, quais insumos). Eles vêm do registro do Obra 360, não do Sienge, e por isso aparecem mesmo quando a posição de uma obra não pôde ser lida (veja a seção da visão Entradas).

### Pela assistente

Também dá para perguntar à assistente pela posição, pelos alertas e pelo valor do estoque de uma obra, pelas entradas de nota (quais divergiram, quais falharam, quais foram excluídas e por quê, quais tiveram insumo fora do estoque, de que fornecedor), ou pelo resumo de todas. Ela consulta o mesmo dado do Sienge e o registro das entradas de nota e responde; quando uma obra não pôde ser lida, ela diz o motivo em vez de um número.`,
  },
];
