import type { ManualSection } from './types';

/** Manual do relatório semanal por e-mail: o que chega no sábado, o que conta como cumprir, quem recebe, como pedir
 * fora de hora e como saber se saiu. Escrito a partir das regras 12 a 20 do modelo de 12/11/2026 e das 13 regras do
 * modelo "Relatório semanal do Obra 360" (01/12/2026), que trouxe todos os indicadores; descreve só o que está
 * implementado. O bloco "Entradas de nota" vem da regra 15 do modelo "Entrada de nota" (07/12/2026), com as contas de
 * `summarizeStockEntries` (domain/stock-entry.ts). A seção Suprimentos (15/12/2026) vem da regra 15 do modelo
 * "Cronograma de suprimentos", que substituiu as compras previstas da central de compras de 09/12/2026. */
export const sections: ManualSection[] = [
  {
    id: 'resumo-semanal-email',
    title: 'Relatório semanal por e-mail (sábado, 08:00)',
    summary: 'Todos os indicadores das obras na semana; quem cumpriu planejamento e lançamentos; quem recebe; envio avulso.',
    keywords: [
      'resumo semanal',
      'relatório semanal',
      'relatorio semanal',
      'report semanal',
      'e-mail de sábado',
      'email de sabado',
      'email semanal',
      'e-mail semanal',
      'resumo da semana',
      'receber o resumo semanal',
      'enviar o resumo agora',
      'quais obras cumpriram',
      'cumpriu o planejamento',
      'cumpriu o histograma',
      'cumpriu a produtividade',
      'cumpriu o diário',
      'não apurou',
      'não lançou',
      'placar das obras',
      'overview da semana',
      'e-mail não chegou',
      'resumo não saiu',
      'suprimentos no e-mail',
      'contratações atrasadas no e-mail',
    ],
    screen: 'dashboard-geral',
    body: `## O que é o relatório semanal

Todo **sábado, às 08:00** (horário de Brasília), o sistema manda um e-mail com a semana que acabou, de **segunda a sexta**, com o que estava lançado até a hora do envio. Ele traz **todos os indicadores** que o sistema calcula, obra por obra. O texto é montado só com os números do sistema, sem IA.

### Quem recebe

- Só **administradores** com a chave **Resumo semanal** marcada. A chave fica em **Configurações → Usuários**, na coluna Papel, embaixo do seletor, e só aparece nas linhas de quem é admin. Só admin altera.
- Embaixo da chave marcada aparece a **situação do envio**: quando saiu o último relatório automático, se está na fila, se ainda vai sair ou se o do último sábado não saiu.

### O que vem no e-mail, em ordem

1. A **frase de abertura**, com os números dos cartões.
2. **Oito cartões**: obras que cumpriram tudo, PPC das obras (somando as linhas das obras apuradas), obras com o físico atrás do planejado, restrições vencidas, pendências de terminalidade em aberto, apontamentos de segurança em aberto, checklists com não conformidade e efetivo médio. Cada cartão tem uma seta contra a semana anterior: verde quando melhorou, vermelha quando piorou (para restrições, terminalidade e segurança, cair é melhorar).
3. **Quem cumpriu a semana**: planejamento, histograma, produtividade e Diário de Obra de cada obra, com um selo e o detalhe embaixo.
4. **1 · Prazo**: curto prazo (PPC da semana, das 4 últimas semanas, a causa principal e, desde 10/12/2026, "NCs da FVS: 3 programadas · 2 Sim · 1 Não" quando a obra programou NC na semana), físico da Linha de Balanço (medido contra o planejado da linha de base, em pontos percentuais, com o IDP e, desde 12/12/2026, o IDP sobre o previsto: real ÷ cronograma atual; desde 22/12/2026, obra sem linha de base manual sai "—" com "sem linha de base"), médio prazo (tarefas atrasadas e variação contra a linha de base em dias úteis) e Quadro de Restrições (vencidas e em aberto; desde 01/12/2026, também as etiquetas com card em aberto, como "MAT 5 (2 vencidas), Método 7": MAT = material, EQP = equipamento, MO = mão de obra, SST = segurança do trabalho; as etiquetas sem nenhum card aberto ficam de fora para caber na célula). Embaixo, a legalização das obras que têm o Gantt de legalização e, desde 16/12/2026, os **marcos da Linha de Balanço**: por obra, os cumpridos na semana (com a data e, se passou, os dias úteis além do prazo) e os em aberto atrasados (além do prazo ou com o dia passado), até três de cada; a obra sem marco, ou com todos em dia, não aparece. Marco não pesa no físico nem no IDP.
5. **3 · Controles de obra**: terminalidade (em aberto e resolvidas), histograma (efetivo médio por dia, pico e parcela de empreiteiro), produtividade (parcela medida e o serviço com mais homens-dia) e estoque (saídas lançadas no Sienge e itens abaixo do mínimo, quando a posição do Sienge foi lida). Desde 07/12/2026 vem também o bloco **"Entradas de nota"** da semana, por obra: notas lançadas no Sienge pela entrada de nota da aba 3.5, divergentes, falhas no lançamento, a média de dias entre a emissão da nota e a entrada e os fornecedores com divergência (a mesma nota avisada várias vezes conta uma). Desde 11/12/2026, embaixo das lançadas, as lançadas com **insumo fora do estoque** do Sienge (o Sienge baixou o pedido sem dar entrada do insumo, regra do cadastro dele) e as **excluídas** (a nota de compra excluída no Sienge e a exclusão conferida no Obra 360; não contam como lançadas). Ele sai do registro do Obra 360, e não do Sienge: aparece mesmo quando a posição do estoque não pôde ser lida.
6. **Suprimentos** (desde 15/12/2026, no lugar da linha das compras previstas da central de compras de 09/12/2026): o retrato do sábado do cronograma de suprimentos (aba Suprimentos do Dashboard geral), com as mesmas contratações que a aba mostra sem filtro (material e equipamento, sem serviço já iniciado). Uma linha por contratação, até **10**, das mais urgentes para as menos (atrasadas e de até 30 dias primeiro), com obra, insumo e frente, **começar até** (com a necessidade em obra e a antecedência), **situação**, **etapa** registrada (com o responsável e a próxima ação) e **cotar junto**. Embaixo, o total por situação, quantas têm "cotar junto", quantas a mais estão na aba e as **sem data** por obra (falta atividade do macrofluxo padrão na Linha de Balanço). Sem o cronograma de suprimentos disponível, ou sem nenhuma contratação, a seção não sai.
7. **4 · SST**: apontamentos de segurança em aberto (e os abertos há mais de 7 dias), feitos e finalizados na semana, graves em aberto e checklists de equipamento (inspeções, não conformidades e pendentes).
8. **Uso do sistema**: as obras com mais horas no sistema na semana, quantas pessoas entraram e as telas mais usadas, mais as conversas e o gasto da Claudia.
9. Até **8 pontos de atenção**, nesta ordem: pior PPC abaixo de 80% com a causa principal, obras sem apuração, físico mais atrasado, restrições vencidas (com as etiquetas dos vencidos, somando as obras), desde 15/12/2026 as contratações do Suprimentos atrasadas e a começar em até 30 dias (por obra), segurança aberta há mais de 7 dias e graves, checklists com não conformidade, falta de diário, estoque abaixo do mínimo e, por último, as entradas de nota divergentes, com falha no lançamento ou, desde 11/12/2026, lançadas com insumo fora do estoque.
10. Os botões **Abrir o Dashboard geral nesta semana** e **Abrir o PDF da semana** (os dois pedem login).

Obra sem nenhum dado numa seção não entra na tabela; aparece embaixo, em "Sem dado de…". Vagões e FVS não entram.

### O que conta como cumprir

- **Planejamento:** a semana precisa estar **apurada** (todas as linhas da planilha com Sim ou Não) e com **PPC de 80% ou mais**. Desde 12/12/2026 as linhas da ATR ENG (equipes de escritório) não entram: nem no PPC, nem na apuração (uma linha delas sem Status não deixa a obra em "Não apurou"). De 70% a 79% sai **Parcial**; abaixo de 70%, **Não cumpriu**. Se alguma linha da semana ficou sem status até a hora do envio, a obra sai como **Não apurou**; se a semana não tem nenhuma linha, **Sem programação**.
- **Histograma**, **Produtividade** e **Diário de Obra:** cumprir é ter lançamento em **todos os dias úteis** da semana (segunda a sexta, sem contar feriado nacional). No diário, conta o dia com o diário **enviado ao Sienge**. Faltou um dia, sai **Não cumpriu** e o e-mail diz quais faltaram ("faltou qua e sex"). Sem nenhum lançamento na semana, **Não lançou**.
- Obra que **nunca lançou** num módulo sai como **Não usa** e não reprova. **Cumpriu tudo** = planejamento cumprido e todos os módulos que a obra usa cumpridos. Entram as obras ativas.

### Pedir o relatório fora de hora

No **Dashboard geral**, o admin tem o botão **Enviar o resumo agora para mim**. Ele manda o relatório só para quem clicou, com a última semana encerrada: no sábado e no domingo, a semana que acabou de terminar; de segunda a sexta, a semana anterior. Dá para pedir de novo depois de um minuto. O e-mail chega em até 5 minutos e não substitui o de sábado.

### Dúvidas comuns

- **Não recebi no sábado:** veja a situação do envio embaixo da chave, em Configurações → Usuários, e olhe a caixa de spam. Se o servidor estava fora do ar no sábado, o sistema tenta de novo até segunda às 08:00, sem mandar duas vezes. Se mesmo assim não saiu, use o botão do Dashboard geral.
- **A obra apareceu como Não apurou, mas fechou a semana depois:** o relatório é o retrato das 08:00 de sábado. Peça de novo pelo botão do Dashboard geral para ver a situação atual.
- **Semana com feriado:** o feriado nacional não conta como dia útil; feriado municipal ou estadual conta, e o dia sem lançamento aparece como falta.
- **Entre 14/11 e 28/11/2026 nenhum resumo de sábado saiu.** Era um defeito do servidor, corrigido em 01/12/2026 (versão V1.7.1).`,
  },
];
