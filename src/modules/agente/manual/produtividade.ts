import type { ManualSection } from './types';

/** Manual da aba 8, Controle de produtividade (11/11/2026): o lançamento diário de serviço, equipe e
 * produção, que substitui a planilha "ATR - Controle da produção". Escrito a partir do código da tela e
 * dos comandos; descreve só o que está implementado. */
export const sections: ManualSection[] = [
  {
    id: 'produtividade-visao-geral',
    title: 'Controle de produtividade: lançar a produção do dia e ler a produção por homem-dia',
    summary: 'Aba 3.3 (antiga 8): serviço, equipe e produção do dia; "a medir"; produção por homem-dia por serviço.',
    keywords: [
      'controle de produtividade',
      'produtividade',
      'aba 8',
      'aba 3.3',
      '3.3',
      'controles de obra',
      '3 · controles de obra',
      'controle da produção',
      'produção por homem-dia',
      'rup',
      'lançar produção',
      'a medir',
      'sem produção medida',
      'repetir o último dia',
      'último lançamento da produtividade',
      'unidade da produção',
      'serviço novo',
      'lista de serviços',
      'lista suspensa do serviço',
      'serviço não está na lista',
      'lista de empreiteiros',
      'empreiteiro não está na lista',
      'empreiteiro do cadastro',
      'empreiteiro novo',
      'profissionais e ajudantes',
    ],
    screen: 'produtividade',
    body: `## O que é a aba 3.3, Controle de produtividade

É a planilha "ATR - Controle da produção" dentro do sistema. Cada linha é a equipe de um **empreiteiro** num **serviço**, num **dia**: profissionais, ajudantes, a **produção** medida e a **unidade**. Fica no grupo **3 · Controles de obra** do menu, como aba 3.3 (até 12/11/2026 era a aba 8).

### Quem pode o quê

- O módulo é liberado pela classe de usuário: um administrador o marca na classe (Configurações → Classes de usuário) ou dá à pessoa uma classe que o inclua.
- Quem tem o módulo e a obra **lança, edita e exclui**. O papel **consulta** só visualiza.

### Lançar

1. Na **Folha do dia**, escolha o dia (abre em hoje para quem lança).
2. Em **Serviço**, clique no campo (ou na seta à direita): abre a **lista suspensa** com os serviços já lançados na obra, em ordem alfabética e com a unidade de cada um. Digitar filtra a lista (sem acento nem maiúscula). Se o serviço não está na lista, digite o nome e escolha **Usar "…" como serviço novo** (ou só siga para o próximo campo).
3. **Empreiteiro** funciona igual: a lista traz os empreiteiros já lançados na obra **e os do cadastro "Empreiteiros e equipes"** das Configurações da obra; o que não estiver lá se digita como empreiteiro novo.
4. Preencha **Prof.**, **Ajud.** e, se já tiver, a **Produção** e a **Unid.**. A observação serve para o trecho, o pavimento ou o motivo de parada. Clique em **Lançar**.
5. A unidade já vem preenchida com a que o serviço costuma usar na obra.

### Produção "a medir"

A produção pode ficar **em branco**: quer dizer que a equipe trabalhou e a medição ainda não saiu. Quando sair, digite o número na própria linha (o campo fica amarelo enquanto está a medir) e saia do campo.

### Repetir o último dia

Num dia ainda **sem lançamentos**, **Repetir o último dia** copia as equipes do último dia lançado antes dele, sem a produção e sem as observações. Depois é ajustar quem mudou e medir.

### Corrigir

O lápis da linha leva o lançamento para o formulário (**Salvar alteração**); a lixeira exclui, com confirmação.

### Como ler os números

- **Por homem-dia** é a produção dividida por profissionais mais ajudantes.
- No quadro **Produtividade por serviço**, o número é o do período inteiro: produção total dividida pelos homens-dia, só com as linhas já medidas. **Faixa** mostra a pior e a melhor linha; **Medições** mostra quantas linhas entraram e, entre parênteses, quantas ainda esperam medição. Clicar no serviço abre os empreiteiros.
- Um serviço lançado em duas unidades aparece em duas linhas, uma por unidade.

### Regras que a tela aplica

- A grafia que a obra já usa vence: "reboco " é gravado como "Reboco". Nome novo é aceito, com o aviso "Serviço novo nesta obra" ou "Empreiteiro novo nesta obra" (empreiteiro do cadastro da obra não conta como novo).
- As unidades são m², m³, m, kg, un, vb e t. Produção preenchida exige unidade.
- Não aceita data no futuro, equipe zerada nem produção zero (deixe em branco enquanto não foi medida).

### Histórico da planilha

Os lançamentos antigos entram por importação, feita pelo administrador do sistema. Produção vazia ou "0,00" da planilha entra como "a medir".

### Quando foi o último lançamento de cada obra

No **Dashboard geral**, o quadro de controles compara os **dias lançados** de cada obra no período. A Claudia geral (administradores) lê, pelo panorama das obras, os dias lançados, a parcela com produção medida e a **data do último lançamento** de cada obra, além dos serviços medidos em mais de uma obra. Perguntando de até três obras, ela diz também os serviços medidos da obra com mais homens-dia (até oito), com a produção por homem-dia. As linhas do dia (equipe, serviço e produção de cada lançamento) ela não lê; isso está na aba.`,
  },
];
