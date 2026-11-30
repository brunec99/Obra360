import type { ManualSection } from './types';

/** Manual da aba 7, Histograma de mão de obra (11/11/2026): o efetivo diário por empresa e função, que
 * substitui a planilha "ATR Histograma - Todas as obras". Escrito a partir do código da tela e dos comandos;
 * descreve só o que está implementado. */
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
];
