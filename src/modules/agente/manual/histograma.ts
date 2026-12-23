import type { ManualSection } from './types';

/** Manual da aba 7, Histograma de mão de obra (11/11/2026): o efetivo diário por empresa e função, que
 * substitui a planilha "ATR Histograma - Todas as obras". Escrito a partir do código da tela e dos comandos;
 * descreve só o que está implementado. 03/12/2026: seção da lista de presença (visão nova da aba).
 * 04/12/2026: o efetivo entra só pela lista de presença (sem Folha do dia de lançar à mão nem "Repetir o último dia"),
 * a página virou uma só (guia, lista, efetivo do dia e gráficos) e o Diário de Obra só lê a mão de obra daqui. */
export const sections: ManualSection[] = [
  {
    id: 'histograma-visao-geral',
    title: 'Histograma de mão de obra: para que serve e quem pode o quê',
    summary: 'Aba 3.2 (antiga 7): efetivo diário pela lista de presença, o guia, de onde vem cada dado e como ler.',
    keywords: [
      'histograma',
      'aba 7',
      'aba 3.2',
      '3.2',
      'controles de obra',
      '3 · controles de obra',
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
      'guia do histograma',
      'de onde vêm os dados',
      'de onde vem o efetivo',
      'efetivo do dia',
    ],
    screen: 'histograma',
    body: `## O que é a aba 3.2, Histograma de mão de obra

É o efetivo de cada dia da obra: quantas pessoas de cada **função**, de cada **empresa**, estavam na obra num **dia**. Substituiu a planilha "ATR Histograma" e fica no grupo **3 · Controles de obra** do menu, como aba 3.2 (até 12/11/2026 era a aba 7).

**Desde 04/12/2026 o efetivo entra só pela lista de presença.** O almoxarife marca quem está na obra em cada turno (manhã e tarde), entre os funcionários da obra no portal de documentação, ou põe um avulso (nome, empresa e função). A lista copiada vira o efetivo do dia. Não existe mais lançar empresa, função e quantidade à mão, nem "Repetir o último dia" (a antiga Folha do dia de lançar saiu).

### Quem pode o quê

- O módulo é liberado pela classe de usuário: um administrador o marca na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua.
- Quem tem o módulo e a obra **monta e copia a lista de presença**. O papel **consulta** só vê a lista e os gráficos.
- A **mão de obra do Diário de Obra (aba 3.4)** vem daqui e no diário é só leitura: para mudar, corrige-se a lista do dia e copia-se de novo. Desde 04/12/2026 o diário não é enviado ao Sienge se o dia não tem efetivo (ou seja, sem a lista do dia copiada).

### O que a tela mostra (uma página só, de cima para baixo)

- **Guia: como funciona o Histograma e de onde vêm os dados** (desde 04/12/2026): os seis passos, da lista ao e-mail, e a tabela de onde vem cada dado. Abre aberto na primeira visita; quem fecha encontra fechado nas próximas, no mesmo navegador.
- **Lista de presença:** dia, turno, os funcionários da obra no portal e a lista do turno, com "Copiar a mensagem". Ver a seção da lista de presença.
- **Efetivo da obra**, logo abaixo:
  - **Cartões:** o efetivo no último dia com efetivo (com o aviso de quantos dias úteis estão sem lista), a média por dia útil, o pico do período e a parcela de empreiteiros nos homens-dia.
  - **Efetivo do dia:** o dia escolhido na lista de presença, por empresa, função e quantidade. Só para ver: é o que a lista copiada escreveu e o que o Diário de Obra usa. Dia de antes da lista mostra o que foi lançado na planilha ou à mão, com esse aviso.
  - **Histograma:** barras empilhadas por dia, semana ou mês. Dá para empilhar por **Próprio × empreiteiro**, por **Empresa** ou por **Função** e escolher o período (30 dias, 90 dias, 6 meses, 12 meses ou tudo). Empresa e função mostram as oito maiores e juntam o resto em "Demais".
  - **Por empresa** e **Por função:** homens-dia (pessoas × dias), a média da equipe nos dias em que esteve na obra e em quantos dias apareceu.
  - **Ligação com o cadastro da obra** (desde 30/11/2026, no fim da página): quanto do efetivo está em empresa do cadastro de empreiteiros da obra e quais empresas aparecem com nome fora dele. Só aparece quando existe alguma empresa de fora.

O endereço /obras/{obraId}/histograma?dia=AAAA-MM-DD abre a página já no dia (é o link do Diário de Obra e do e-mail de aviso). O antigo ?visao=presenca abre a mesma página.

### De onde vem cada dado

- **Funcionários da obra, empresa, função e documentação:** do portal de documentação (o app de SST do Hub de Engenharia), lidos ao abrir a lista, em "atualizar" e na cópia.
- **Empresa nos gráficos:** a do cadastro de empreiteiros da obra (Configurações → Empreiteiros e equipes); a empresa do portal é ligada a ele pelo nome.
- **Função:** a última usada pela pessoa nesta obra ou, na primeira vez, a do portal; dá para trocar na lista.
- **Avulso:** digitado pelo almoxarife; entra como ❌ sem cadastro.
- **Lista colada no grupo:** lida do grupo da obra no WhatsApp a cada 2 minutos, para a conferência.
- **Efetivo de antes da lista de presença:** a planilha "ATR Histograma" e o que foi lançado à mão na antiga Folha do dia; continua nos gráficos.

### Como ler os números

- **Homens-dia** é a soma de pessoas × dias no período.
- Na visão por **semana** e por **mês**, a barra é a **média por dia útil lançado**: sábado e domingo ficam fora da média, porque a equipe é reduzida.
- **Próprio** é a mão de obra da ATR e da Takt; o resto conta como empreiteiro.

### Quando foi o último lançamento de cada obra

- Na aba, o primeiro cartão mostra o **último dia com efetivo** e quantos dias úteis estão sem lista.
- No **Dashboard geral**, o quadro de controles compara os **dias lançados** de cada obra no período.
- A Claudia geral (administradores) responde "qual foi a última vez que cada obra preencheu o histograma?": ela lê, pelo panorama das obras, o efetivo médio, os dias lançados no período e a **data do último lançamento** de cada obra. Perguntando de até três obras, ela diz também os homens-dia do período e as cinco empresas com mais homens-dia. O efetivo de um dia e a divisão por função ela não lê; isso está em "Efetivo do dia", na aba.`,
  },
  {
    id: 'histograma-lancar',
    title: 'Histograma: como entra o efetivo do dia (só pela lista de presença) e como corrigir',
    summary: 'O efetivo entra só pela lista de presença desde 04/12/2026; corrigir é corrigir a lista e copiar de novo.',
    keywords: [
      'lançar efetivo',
      'como lançar o efetivo',
      'folha do dia',
      'repetir o último dia',
      'copiar dia anterior',
      'editar quantidade',
      'excluir lançamento',
      'lançamento em massa',
      'lançar à mão',
      'não consigo lançar',
      'sumiu o formulário',
      'corrigir o efetivo',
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
    ],
    screen: 'histograma',
    body: `## Como entra o efetivo do dia

Desde 04/12/2026 o efetivo entra **só pela lista de presença**, no alto da aba 3.2. Não há mais formulário de empresa, função e quantidade, nem "Repetir o último dia", nem edição ou exclusão de linha do efetivo: a antiga Folha do dia de lançar à mão saiu, por decisão do Bruno. Pedido de lançar à mão (por uma aba aberta antes da mudança) é recusado com a explicação.

1. Monte a lista do turno: marque quem está na obra entre os funcionários do portal; quem não está no portal entra por **Avulso** (nome, empresa e função). **Repetir a lista** traz as mesmas pessoas da lista anterior.
2. Clique em **Copiar a mensagem** e cole no grupo da obra.
3. Ao copiar, o **efetivo do dia** fica igual à lista: uma linha por empresa e função, com a quantidade de pessoas, **contando os bloqueados** (estavam na obra). Vale a lista da manhã; a da tarde só conta quando o dia não tem lista da manhã copiada.

### Corrigir

- Errou alguém, a empresa ou a função? Corrija a lista e **copie de novo**: o efetivo do dia é reescrito. A mensagem nova sai como "Lista de presença corrigida".
- Linhas antigas de um dia (da planilha ou lançadas à mão antes de 04/12/2026) saem quando uma lista daquele dia é copiada: o dia fica igual à lista.
- A lista aceita dias dos últimos 60 dias, nunca dia futuro.
- Se o Diário de Obra do dia já foi enviado ao Sienge, a página avisa: copiar a lista de novo muda o histograma, mas não o diário que está no Sienge.

### Grafia

A grafia que a obra já usa vence: "ATR " é gravado como "ATR" e "pedreiro" como "Pedreiro". A empresa do portal é gravada na grafia do cadastro de empreiteiros da obra quando o nome casa.

### Ligação com o cadastro da obra (desde 30/11/2026)

O cadastro **Empreiteiros e equipes** das Configurações da obra é o mesmo que o médio prazo usa como recurso e o curto prazo usa na coluna Empresa. O histograma cruza com o planejamento quando a empresa é escrita com o **mesmo nome** do cadastro (acento, maiúscula e espaço sobrando não contam).

No fim da página, o quadro **Ligação com o cadastro da obra** mostra o percentual dos homens-dia de toda a obra que está em empresa do cadastro (ou é mão de obra própria) e lista as empresas lançadas com nome fora dele: homens-dia, dias e último dia. O quadro some quando não há empresa de fora.

Para ligar uma empresa de fora, há dois caminhos:

1. **Unificar:** na linha da empresa, escolha em "É a mesma que (cadastro)" a empresa correspondente e clique em **Unificar**. Todos os lançamentos daquela empresa na obra passam para a empresa do cadastro. Onde as duas já tinham a mesma função no mesmo dia, as quantidades somam numa linha. Pede confirmação e **não tem desfazer**. Faz quem monta a lista (o papel consulta não vê o botão). É a única alteração que se faz direto no efetivo: corrige o nome, não lança gente.
2. **Cadastrar:** se a empresa ainda não existe no cadastro, cadastre-a em Configurações da obra com o mesmo nome; ela sai da lista sozinha.

ATR e Takt não entram na lista e não são unificadas. A Claudia não unifica nem lê esse quadro; ele está na aba.

### Histórico da planilha

Os lançamentos antigos da planilha entram por importação, feita pelo administrador do sistema. Linhas repetidas da planilha (mesmo dia, empresa e função) entram somadas.`,
  },
  {
    id: 'histograma-lista-presenca',
    title: 'Lista de presença: marcar quem está na obra, marcas do portal, troca à mão, cópia e e-mail',
    summary: 'Lista de presença (3.2): marcas do portal, troca à mão, copiar para o grupo, e-mail e efetivo do dia.',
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

Desde 04/12/2026 a lista fica no alto da aba 3.2, logo abaixo do guia, e é a **única entrada do efetivo** (até então havia um seletor Efetivo | Lista de presença e a Folha do dia de lançar à mão). O almoxarife marca quem está na obra em cada turno, e a marca da documentação de cada pessoa vem do **portal de documentação** (o app de SST do Hub de Engenharia). Ele copia a mensagem pronta e cola no grupo da obra no WhatsApp; o Obra 360 não posta nada no WhatsApp. O endereço /obras/{obraId}/histograma?dia=AAAA-MM-DD abre a lista já no dia.

### Quem pode o quê

- Vê quem tem o módulo Histograma e a obra.
- Monta, troca marca e copia quem tem o módulo e não é do papel consulta. O papel **consulta** só vê a lista, o histórico e, em "Ver a mensagem", o texto da última cópia.

### Montar a lista

1. Escolha o **dia** (abre em hoje; dia futuro não é aceito; até 60 dias para trás) e o turno **Manhã | Tarde**. A lista de **hoje** abre na **Tarde** a partir do meio-dia (horário de Brasília) e na Manhã antes disso; a de outro dia abre na Manhã. Se você escolher o turno, vale a sua escolha dali em diante, também ao trocar de dia. Há uma lista por obra, dia e turno. O dia escolhido vale também para o "Efetivo do dia", mais abaixo na página.
2. À esquerda, **Funcionários da obra no portal**: todos os alocados na obra, com a marca de cada um. O alto mostra quantos estão na obra, quantas empresas e a soma das marcas de hoje. Busque por nome, empresa ou função (acento e maiúscula não contam) ou filtre pela empresa. **Marcar a caixa põe a pessoa na lista; desmarcar tira.** O rodapé diz quantas estão marcadas.
3. **Repetir a lista de ontem** põe de uma vez quem estava na lista anterior (na tarde, o botão diz **Repetir a lista da manhã**). Quem já está fica, a marca vem da leitura de agora, os avulsos repetem e a troca à mão não passa de uma lista para outra. Depois é só desmarcar quem faltou.
4. **Avulso** é para quem não está no portal: nome, empresa e função. **Empresa** e **Função** abrem como **lista suspensa** ao clicar no campo ou na seta, em ordem alfabética: a empresa traz ATR, o cadastro de empreiteiros da obra, as empresas do portal e as da lista; a função traz as funções do histograma da obra e do portal. Digitar filtra a lista (sem acento nem maiúscula); o que não estiver nela se digita e entra por **Usar "…" como empresa nova** (ou **função nova**). O avulso entra como ❌ sem cadastro no portal. Se o nome digitado existe no portal, a tela oferece **Marcar do portal**.
5. À direita, **Lista de dd/mm · turno**: as pessoas por empresa, ATR primeiro, com a soma das marcas de cada empresa. A **função** vem do portal ou da última lista da pessoa e pode ser trocada na própria linha, que também abre como lista suspensa com as funções do histograma da obra e do portal: escolher na lista grava na hora; uma função que não está lá se digita (grava ao sair do campo ou com Enter).
6. O rascunho é salvo sozinho a cada mudança ("rascunho salvo 07:51"). Se outra pessoa gravou a mesma lista antes, a tela avisa e recarrega a versão gravada (as suas marcações que não entraram ficam guardadas no aparelho: veja abaixo). **Descartar o rascunho** apaga uma lista que nunca foi copiada.

### O que foi marcado fica guardado no aparelho

- Cada marcação fica guardada no aparelho até a gravação terminar. Se a página recarregar, o celular fechar a aba ou a internet cair, abra a lista de novo: as marcações voltam com o aviso **"Há marcações não gravadas nesta lista, recuperadas deste aparelho (de dd/mm às hh:mm). Confira e grave."**, com **Gravar agora** e **Descartar**. Ao lado do total aparece "marcações não gravadas".
- **Sessão vencida não perde nada:** aparece "Sua sessão expirou. O que foi marcado continua guardado neste aparelho.", com **Entrar de novo**, que abre a entrada em **outra aba**. Depois de entrar, as marcações estão na lista para gravar; voltando para a aba antiga, ela grava sozinha.
- Se **outra pessoa gravou a mesma lista depois** das suas marcações (ou quem marcou no aparelho foi outra pessoa), elas não entram sozinhas: a tela mostra a lista gravada e oferece **Usar as marcações do aparelho** (troca a lista inteira da tela por elas) ou **Descartar**.
- Marcações guardadas de outro dia ou turno da obra aparecem como atalho no alto ("Este aparelho guarda marcações não gravadas de outra lista: 22/12 · Manhã"): abra para conferir e gravar.
- O que fica guardado vale só naquele aparelho e navegador, por até 7 dias. Quem só consulta não recebe nada de volta.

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
- Sai na cópia, um e-mail para cada pessoa: quem tem a obra e a marca **Aviso da lista de presença** na grade de usuários (visão "Classes", colunas dos avisos) (na prática, a responsável de SST, o engenheiro da obra e o Bruno) e o almoxarife que montou a lista. O corpo diz para quem mais foi e traz o link da lista daquele dia.
- A mesma troca, com o mesmo motivo, não repete o e-mail ao copiar de novo; uma troca nova gera e-mail só com a novidade. A janela "Mensagem pronta" avisa quando o e-mail saiu, e o histórico marca "e-mail enviado".

### Conferência da lista postada no grupo

A VM do Bruno lê os grupos das obras pelo WhatsApp dele e manda ao Obra 360 a lista de presença postada. O Obra 360 acha a lista pelo código do rodapé e compara. Gera o mesmo e-mail quem aparece liberado no grupo sem estar: texto mexido no WhatsApp, pessoa acrescentada que não está liberada no portal, ou lista postada **sem código** (digitada fora do módulo, conferida contra o portal pelo nome). Nome que não se acha no portal, ou que serve para mais de uma pessoa, vai como "a conferir". A VM não posta nada. No histórico aparece, por exemplo, "Vista no grupo às 08:05 (Tito) · sem código · 2 a conferir", com cada pessoa, a marca mostrada no grupo e a marca que vale.

### A lista vira o efetivo do dia

Ao copiar, a lista vira o **efetivo do dia**: empresa × função × quantidade de pessoas, **contando os bloqueados**, que estão na obra esperando no refeitório. Vale a lista da manhã; a da tarde só conta quando o dia não tem lista da manhã copiada. Desde 04/12/2026 o dia fica **igual à lista**: qualquer outra linha daquele dia (de cópia anterior, da planilha ou lançada à mão antes da mudança) sai. A janela "Mensagem pronta" avisa quantas linhas o efetivo do dia ficou tendo, e o quadro "Efetivo do dia", abaixo da lista, mostra o resultado. Esse efetivo é a mão de obra do Diário de Obra (3.4).

### Histórico

Abaixo da lista ficam as cópias ("Copiada às 07:53 por Silvio · corrigida · e-mail enviado", com o código e o texto copiado) e as listas vistas no grupo.`,
  },
];
