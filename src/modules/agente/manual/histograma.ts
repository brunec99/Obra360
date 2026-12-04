import type { ManualSection } from './types';

/** Manual da aba 7, Histograma de mão de obra (11/11/2026): o efetivo diário por empresa e função, que
 * substitui a planilha "ATR Histograma - Todas as obras". Escrito a partir do código da tela e dos comandos;
 * descreve só o que está implementado. 03/12/2026: seção da lista de presença (visão nova da aba). */
export const sections: ManualSection[] = [
  {
    id: 'histograma-visao-geral',
    title: 'Histograma de mão de obra: para que serve e quem pode o quê',
    summary: 'Aba 2.2 (antiga 7): efetivo diário, quem lança e como ler.',
    keywords: [
      'histograma',
      'aba 7',
      'aba 2.2',
      '2.2',
      'controles de obra',
      '2 · controles de obra',
      'módulo histograma',
      'efetivo',
      'mão de obra',
      'quantas pessoas na obra',
      'headcount',
      'empreiteiros',
      'próprio',
      'homens-dia',
      'pico de efetivo',
      'média por dia útil',
      'por empresa',
      'por função',
      'último lançamento',
      'última vez que a obra preencheu',
      'obra parada sem lançar',
      'cadastro de empreiteiros',
      'ligação com o cadastro',
      'empresa fora do cadastro',
    ],
    screen: 'histograma',
    body: `## O que é a aba 2.2, Histograma de mão de obra

É a planilha "ATR Histograma" dentro do sistema. Cada linha diz quantas pessoas de uma **função**, de uma **empresa**, estavam na obra num **dia**. Fica no grupo **2 · Controles de obra** do menu, como aba 2.2 (até 12/11/2026 era a aba 7).

### Quem pode o quê

- O módulo é liberado por pessoa, por um administrador (Configurações → Usuários → Módulos).
- Quem tem o módulo e a obra **lança, edita e exclui**. O papel **consulta** só visualiza.
- Desde 24/11/2026 a **mão de obra do Diário de Obra (aba 2.4)** são estas mesmas linhas: o que se lança no diário aparece aqui, e o que se lança aqui já vem no diário do dia. É um lançamento só.

### O que a tela mostra

- **Cartões:** o efetivo no último dia lançado (com o aviso de quantos dias úteis estão sem lançar), a média por dia útil, o pico do período e a parcela de empreiteiros nos homens-dia.
- **Folha do dia:** as empresas do dia escolhido, cada uma com as funções e as quantidades. É onde se lança.
- **Histograma:** barras empilhadas por dia, semana ou mês. Dá para empilhar por **Próprio × empreiteiro**, por **Empresa** ou por **Função** e escolher o período (30 dias, 90 dias, 6 meses, 12 meses ou tudo). Empresa e função mostram as oito maiores e juntam o resto em "Demais".
- **Por empresa** e **Por função:** homens-dia (pessoas × dias), a média da equipe nos dias em que esteve na obra e em quantos dias apareceu.
- **Ligação com o cadastro da obra** (desde 30/11/2026, no fim da página): quanto do efetivo lançado está em empresa do cadastro de empreiteiros da obra e quais empresas foram lançadas com nome fora dele. Só aparece quando existe alguma empresa de fora. Ver a seção sobre lançar.

### Como ler os números

- **Homens-dia** é a soma de pessoas × dias no período.
- Na visão por **semana** e por **mês**, a barra é a **média por dia útil lançado**: sábado e domingo ficam fora da média, porque a equipe é reduzida.
- **Próprio** é a mão de obra da ATR e da Takt; o resto conta como empreiteiro.

### Quando foi o último lançamento de cada obra

- Na aba, o primeiro cartão mostra o **último dia lançado** e quantos dias úteis estão sem lançar.
- No **Dashboard geral**, o quadro de controles compara os **dias lançados** de cada obra no período.
- A Claudia geral (administradores) responde "qual foi a última vez que cada obra preencheu o histograma?": ela lê, pelo panorama das obras, o efetivo médio, os dias lançados no período e a **data do último lançamento** de cada obra. Perguntando de até três obras, ela diz também os homens-dia do período e as cinco empresas com mais homens-dia. O efetivo de um dia e a divisão por função ela não lê; isso está na Folha do dia.`,
  },
  {
    id: 'histograma-lancar',
    title: 'Histograma: lançar o efetivo do dia, repetir o último dia e corrigir',
    summary: 'Folha do dia: lançar, repetir o último dia, corrigir.',
    keywords: [
      'lançar efetivo',
      'folha do dia',
      'repetir o último dia',
      'copiar dia anterior',
      'editar quantidade',
      'excluir lançamento',
      'já está lançado neste dia',
      'empresa nova',
      'empresa não aparece na lista',
      'empresa fora do cadastro',
      'cadastro de empreiteiros',
      'recursos da obra',
      'unificar empresa',
      'ligação com o cadastro',
      'mesma empresa com dois nomes',
      'função nova',
      'data no futuro',
      'observação do efetivo',
      'próximo dia',
      'dia seguinte',
      'setas da data',
      'ordem alfabética',
      'lista de funções',
    ],
    screen: 'histograma',
    body: `## Lançar o efetivo do dia

1. Na **Folha do dia**, escolha o dia (abre em hoje para quem lança). As setas ‹ › andam **um dia de cada vez, com ou sem lançamento**, e a da direita para em hoje; o campo da data abre o calendário. (Até 24/11/2026 as setas só pulavam entre dias já lançados.)
2. Preencha **Empresa**, **Função** e **Qtd.** e, se quiser, a **Observação** (falta, atestado, day off). Clique em **Lançar**. Ao clicar em **Empresa**, a lista mostra os **empreiteiros do cadastro da obra** (Configurações da obra → Empreiteiros e equipes) e as empresas já lançadas; em **Função**, as funções já lançadas na obra. As duas vêm **em ordem alfabética** (acento e maiúscula não mudam a ordem); digitar filtra a lista. Desde 30/11/2026 a empresa cadastrada em Configurações aparece na lista mesmo sem nunca ter sido lançada (antes só apareciam as já lançadas).
3. A empresa continua preenchida para lançar a próxima função da mesma empresa.

### Repetir o último dia

Num dia ainda **sem lançamentos**, o botão **Repetir o último dia** copia as equipes do último dia lançado antes dele. Depois é só ajustar as quantidades que mudaram. As observações não são copiadas.

### Corrigir

- **Quantidade:** digite o novo número na própria linha e saia do campo (ou Enter).
- **Excluir:** a lixeira da linha, com confirmação.

### Regras que a tela aplica

- A mesma empresa e função só existe **uma vez por dia**. Lançar de novo é recusado com o aviso para editar a linha.
- A grafia que a obra já usa vence: "ATR " é gravado como "ATR" e "pedreiro" como "Pedreiro". Empresa ainda não lançada é gravada na grafia do cadastro da obra.
- Quando a empresa digitada **não está no cadastro de empreiteiros da obra**, a tela avisa "Empresa fora do cadastro da obra" (ou "Empresa nova, fora do cadastro da obra", se também nunca foi lançada), com o atalho **Cadastrar**, que abre as Configurações da obra. O lançamento **não é bloqueado**. ATR e Takt, mão de obra própria, não precisam de cadastro e não geram aviso. Para função que nunca foi lançada, o aviso é "Função nova nesta obra".
- Não aceita data no futuro, quantidade zero nem mais de 500 pessoas numa linha.

### Ligação com o cadastro da obra (desde 30/11/2026)

O cadastro **Empreiteiros e equipes** das Configurações da obra é o mesmo que o médio prazo usa como recurso e o curto prazo usa na coluna Empresa. O histograma cruza com o planejamento quando a empresa é escrita com o **mesmo nome** do cadastro (acento, maiúscula e espaço sobrando não contam).

No fim da página, o quadro **Ligação com o cadastro da obra** mostra o percentual dos homens-dia de toda a obra que está em empresa do cadastro (ou é mão de obra própria) e lista as empresas lançadas com nome fora dele: homens-dia, dias e último dia. O quadro some quando não há empresa de fora.

Para ligar uma empresa de fora, há dois caminhos:

1. **Unificar:** na linha da empresa, escolha em "É a mesma que (cadastro)" a empresa correspondente e clique em **Unificar**. Todos os lançamentos daquela empresa na obra passam para a empresa do cadastro. Onde as duas já tinham a mesma função no mesmo dia, as quantidades somam numa linha. Pede confirmação e **não tem desfazer**. Faz quem pode lançar (o papel consulta não vê o botão).
2. **Cadastrar:** se a empresa ainda não existe no cadastro, cadastre-a em Configurações da obra com o mesmo nome lançado; ela sai da lista sozinha.

O campo Empresa da mão de obra do **Diário de Obra (2.4)** segue a mesma regra: sugere os empreiteiros do cadastro e grava na grafia dele.

ATR e Takt não entram na lista e não são unificadas. A Claudia não unifica nem lê esse quadro; ele está na aba.

### Histórico da planilha

Os lançamentos antigos da planilha entram por importação, feita pelo administrador do sistema. Linhas repetidas da planilha (mesmo dia, empresa e função) entram somadas.`,
  },
  {
    id: 'histograma-lista-presenca',
    title: 'Lista de presença: marcar quem está na obra, marcas do portal, troca à mão, cópia e e-mail',
    summary: 'Lista de presença (2.2): marcas do portal, troca à mão, copiar para o grupo, e-mail e Folha do dia.',
    keywords: [
      'lista de presença',
      'lista de presenca',
      'presença do dia',
      'quem está na obra hoje',
      'almoxarife monta a lista',
      'portal de documentação',
      'documentação do funcionário',
      'liberado com ressalva',
      'falta integração',
      'sem cadastro no portal',
      'avulso',
      'trocar a marca à mão',
      'marca à mão',
      'copiar a mensagem',
      'mensagem para o grupo',
      'grupo da obra no whatsapp',
      'repetir a lista de ontem',
      'repetir a lista da manhã',
      'aviso da lista de presença',
      'e-mail da lista de presença',
      'lista corrigida',
      'código da lista',
      'da lista de presença',
    ],
    screen: 'histograma',
    body: `## Lista de presença (desde 03/12/2026)

Na aba 2.2, o seletor logo abaixo do cabeçalho alterna entre **Efetivo** (a Folha do dia, o histograma e os rankings) e **Lista de presença**. Na lista, o almoxarife marca quem está na obra em cada turno, e a marca da documentação de cada pessoa vem do **portal de documentação** (o app de SST do Hub de Engenharia). Ele copia a mensagem pronta e cola no grupo da obra no WhatsApp; o Obra 360 não posta nada no WhatsApp. O endereço da visão é /obras/{obraId}/histograma?visao=presenca: um link com ele abre direto na lista.

### Quem pode o quê

- Vê quem tem o módulo Histograma e a obra.
- Monta, troca marca e copia quem pode lançar no histograma. O papel **consulta** só vê a lista, o histórico e, em "Ver a mensagem", o texto da última cópia.

### Montar a lista

1. Escolha o **dia** (abre em hoje; dia futuro não é aceito) e o turno **Manhã | Tarde**. Há uma lista por obra, dia e turno.
2. À esquerda, **Funcionários da obra no portal**: todos os alocados na obra, com a marca de cada um. O alto mostra quantos estão na obra, quantas empresas e a soma das marcas de hoje. Busque por nome, empresa ou função (acento e maiúscula não contam) ou filtre pela empresa. **Marcar a caixa põe a pessoa na lista; desmarcar tira.** O rodapé diz quantas estão marcadas.
3. **Repetir a lista de ontem** põe de uma vez quem estava na lista anterior (na tarde, o botão diz **Repetir a lista da manhã**). Quem já está fica, a marca vem da leitura de agora, os avulsos repetem e a troca à mão não passa de uma lista para outra. Depois é só desmarcar quem faltou.
4. **Avulso** é para quem não está no portal: nome, empresa (lista com o cadastro de empreiteiros da obra e as empresas do portal) e função. Entra como ❌ sem cadastro no portal. Se o nome digitado existe no portal, a tela oferece **Marcar do portal**.
5. À direita, **Lista de dd/mm · turno**: as pessoas por empresa, ATR primeiro, com a soma das marcas de cada empresa. A **função** vem do portal ou da última lista da pessoa e pode ser trocada na própria linha; a lista sugerida traz as funções do histograma da obra e do portal.
6. O rascunho é salvo sozinho a cada mudança ("rascunho salvo 07:51"). Se outra pessoa gravou a mesma lista antes, a tela avisa e recarrega a versão gravada. **Descartar o rascunho** apaga uma lista que nunca foi copiada.

### As marcas

- ✅ **Liberado:** tudo em dia.
- ⭕ **Liberado com ressalva:** ressalva dentro do prazo; vai com o prazo.
- ❌ **Bloqueado:** documento vencido, ausente ou aguardando avaliação, reprovado, ou ressalva vencida; vai com o documento e a data. A pessoa aguarda no refeitório.
- 🟡 **Falta integração:** o resto está em dia e só falta a integração desta obra.
- ❌ **Sem cadastro no portal:** avulso, ou quem deixou de estar alocado na obra no portal.

A linha "Marcas lidas do portal às 07:42 · atualizar" diz de quando é a leitura. Com o portal fora do ar, a tela avisa: o avulso continua funcionando e quem já está na lista fica com a marca da última leitura.

### Trocar a marca à mão

No ⋯ da linha, **Trocar a marca à mão**: escolha a marca e escreva o **motivo**, obrigatório (até 200 caracteres). Serve, por exemplo, quando a TST liberou na hora e o portal ainda não mostra. A linha fica destacada com "✋ à mão", mostra quem trocou e o motivo, e a marca do portal aparece riscada ao lado. O ✋ e o motivo vão na mensagem do grupo. **Voltar à marca do portal** desfaz a troca; **Tirar da lista** tira a pessoa (o aviso tem Desfazer).

### Copiar a mensagem

- **Ver a mensagem** mostra a prévia, sem gravar nada.
- **Copiar a mensagem** (botão verde) lê o portal de novo, guarda a cópia e abre **Mensagem pronta**, já copiada quando o navegador deixa. O botão **Copiar** copia de novo; no celular, **Compartilhar** abre o WhatsApp para escolher o grupo.
- A mensagem traz a obra, o dia, o turno e quem montou; os presentes e a soma de cada marca; as empresas com as pessoas numeradas, a função, a marca e o motivo; a legenda; a hora da leitura do portal; e um código no fim (MZN-0312-M: obra, dia e mês, M de manhã ou T de tarde).
- Copiar de novo depois de mudar a lista gera "Lista de presença corrigida", com o que mudou no topo (entrou, saiu, marca). A tela avisa quando a lista mudou depois da última cópia.

### Quando sai e-mail, e para quem

- Só quando alguém que **não está liberado aparece como liberado**: marca trocada à mão de ❌ ou 🟡 para ✅ ou ⭕. Trocar para uma marca pior e pôr avulso não geram e-mail.
- Sai na cópia, um e-mail para cada pessoa: quem tem a obra e a marca **Aviso da lista de presença** na grade de acessos (na prática, a responsável de SST, o engenheiro da obra e o Bruno) e o almoxarife que montou a lista. O corpo diz para quem mais foi.
- A mesma troca, com o mesmo motivo, não repete o e-mail ao copiar de novo; uma troca nova gera e-mail só com a novidade. A janela "Mensagem pronta" avisa quando o e-mail saiu, e o histórico marca "e-mail enviado".

### Conferência da lista postada no grupo

A VM do Bruno lê os grupos das obras pelo WhatsApp dele e manda ao Obra 360 a lista de presença postada. O Obra 360 acha a lista pelo código do rodapé e compara. Gera o mesmo e-mail quem aparece liberado no grupo sem estar: texto mexido no WhatsApp, pessoa acrescentada que não está liberada no portal, ou lista postada **sem código** (digitada fora do módulo, conferida contra o portal pelo nome). Nome que não se acha no portal, ou que serve para mais de uma pessoa, vai como "a conferir". A VM não posta nada. No histórico aparece, por exemplo, "Vista no grupo às 08:05 (Tito) · sem código · 2 a conferir", com cada pessoa, a marca mostrada no grupo e a marca que vale.

### Folha do dia preenchida pela lista

Ao copiar, a lista vira as linhas da **Folha do dia** (visão Efetivo): empresa × função × quantidade de pessoas, **contando os bloqueados**, que estão na obra esperando no refeitório. Vale a lista da manhã; a da tarde só preenche quando o dia não tem lista da manhã copiada. Essas linhas aparecem com a etiqueta "da lista de presença". Os outros lançamentos à mão do dia continuam valendo. Mudar a quantidade de uma linha da lista na Folha do dia vale até a próxima cópia, que reescreve a linha. A janela "Mensagem pronta" diz quantas linhas foram preenchidas.

### Histórico

Abaixo da lista ficam as cópias ("Copiada às 07:53 por Silvio · corrigida · e-mail enviado", com o código e o texto copiado) e as listas vistas no grupo.`,
  },
];
