import type { TourStep } from '../tours';

/** Tour da aba "Compras" do Dashboard geral (09/12/2026, modelo aprovado "Central de compras · fase 1"), em
 * /dashboard/compras: as compras previstas de todas as obras liberadas, calculadas da Linha de Balanço e cruzadas
 * com os cards do Quadro de Restrições. Aparece para quem tem o módulo Compras. Os alvos foram marcados na tela:
 * o alternador das duas telas (`compras-telas`), os quatro cartões (`compras-cartoes`), a lista com os filtros
 * (`compras-lista`) e o bloco "Por pacote" (`compras-por-pacote`). Em "Ligar serviços" só o alternador está na
 * tela: os outros passos são pulados sozinhos. */
export const steps: TourStep[] = [
  {
    title: 'Compras previstas de todas as obras',
    body: 'Cada linha é um serviço da Linha de Balanço ligado a um pacote de compra. A entrega é a véspera útil do início do serviço (a mesma conta do Quadro de Restrições) e "começar até" é a entrega menos o lead time do pacote, em dias úteis no calendário da obra. A lista é lida na hora: mudou a Linha de Balanço, mudam as datas.',
  },
  {
    target: 'compras-telas',
    title: 'Duas telas',
    body: '"Compras previstas" é a lista. "Ligar serviços" é onde cada serviço da Linha de Balanço recebe o pacote (ou vários, com lead time próprio) ou a marca "não precisa de compra". O sistema sugere o pacote pelas palavras cadastradas e por um serviço de mesmo nome já ligado em outra obra; a sugestão só vale depois que alguém confirma.',
  },
  {
    target: 'compras-cartoes',
    title: 'Os quatro números',
    body: 'Previstas nos próximos 12 meses, Atrasadas ("começar até" já passou), Urgentes (começar nos próximos 30 dias) e Sem card lançado. Clicar num cartão filtra a lista; clicar de novo limpa.',
  },
  {
    target: 'compras-lista',
    title: 'Filtros, status e o card',
    body: 'Filtre por obra, pacote, etiqueta (MAT ou EQP), status, responsável ou texto; os filtros ficam no endereço, então o link copiado abre a aba já filtrada. Concluídas e serviços já iniciados ficam fora até marcar "Mostrar concluídas". A coluna "Card no quadro" diz em que coluna o card está e quem responde; "sem card" com o botão "Criar card" abre o formulário do quadro já preenchido, só com o responsável a escolher.',
  },
  {
    target: 'compras-por-pacote',
    title: 'Por pacote',
    body: 'O mesmo pacote em mais de uma obra, com a primeira data de começar e as obras que o pedem: a leitura do Suprimentos para juntar compras. Só leitura nesta fase; lotes e valores ficam para as próximas.',
  },
];
