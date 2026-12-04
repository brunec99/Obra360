import type { TourStep } from '../tours';

/** Tour da aba 7, Histograma de mão de obra (11/11/2026). Os alvos ficam em
 * `histograma/headcount-overview.tsx`; o formulário de lançamento só aparece para quem pode lançar, e o
 * passo dele é pulado quando o alvo não está na tela.
 * 03/12/2026: o seletor das visões (Efetivo | Lista de presença) e os passos da lista de presença, com os alvos em
 * `histograma/presence-view.tsx`. Cada visão pula os passos da outra, porque os alvos não estão na tela. */
export const steps: TourStep[] = [
  {
    title: 'Aba 2.2 · Histograma de mão de obra',
    body: 'O efetivo de cada dia, por empresa e função, no lugar da planilha "ATR Histograma": quem estava na obra, quanto é mão de obra própria e quanto é de empreiteiro.',
  },
  {
    target: 'headcount-views',
    title: 'Efetivo ou lista de presença',
    body: '"Efetivo" é a folha do dia, o histograma e os rankings. "Lista de presença" é onde o almoxarife marca quem está na obra em cada turno, com a marca da documentação lida do portal, e copia a mensagem para o grupo da obra. A escolha fica no endereço da página.',
  },
  {
    target: 'presence-bar',
    title: 'Dia, turno e de onde vêm as pessoas',
    body: 'A lista abre em hoje, no turno da manhã; não se monta lista de dia futuro. "Repetir a lista de ontem" (na tarde, "da manhã") põe de uma vez quem estava na lista anterior, com a marca de agora; depois é só tirar quem faltou. "Avulso" é para quem não está no portal: entra como ❌ sem cadastro. À direita, a hora em que as marcas foram lidas do portal e "atualizar".',
  },
  {
    target: 'presence-portal',
    title: 'Funcionários da obra no portal',
    body: 'Todos os funcionários alocados na obra no portal de documentação, com a marca de cada um: ✅ liberado, ⭕ liberado com ressalva, ❌ bloqueado, 🟡 falta integração. Busque por nome, empresa ou função (acento e maiúscula não contam) ou filtre pela empresa. Marcar a caixa põe a pessoa na lista; desmarcar tira.',
  },
  {
    target: 'presence-list',
    title: 'A lista do turno',
    body: 'As pessoas marcadas, por empresa, com a soma das marcas. A função pode ser trocada na própria linha. No ⋯ da linha: "Trocar a marca à mão" (com motivo obrigatório; a linha fica com ✋ e a marca do portal guardada ao lado), "Voltar à marca do portal" e "Tirar da lista". O rascunho é salvo sozinho a cada mudança.',
  },
  {
    target: 'presence-copy',
    title: 'Copiar a mensagem',
    body: 'Lê o portal de novo, guarda a cópia e mostra a mensagem pronta para colar no grupo da obra (no celular, também "Compartilhar"). A cópia preenche a Folha do dia. Se alguma marca trocada à mão libera quem o portal não libera, a responsável de SST recebe e-mail. "Ver a mensagem" mostra a prévia sem copiar.',
  },
  {
    target: 'headcount-cards',
    title: 'Indicadores',
    body: 'O efetivo no último dia lançado (com o aviso de quantos dias úteis estão sem lançar), a média por dia útil, o pico do período e a parcela de empreiteiros nos homens-dia.',
  },
  {
    target: 'headcount-day',
    title: 'Folha do dia',
    body: 'As empresas do dia escolhido, cada uma com as funções e as quantidades. As setas andam um dia de cada vez, com ou sem lançamento, até hoje.',
  },
  {
    target: 'headcount-form',
    title: 'Lançar',
    body: 'Empresa, função e quantidade, com as sugestões em ordem alfabética. A lista de empresas traz os empreiteiros do cadastro da obra (Configurações) e as já lançadas; a empresa continua preenchida para a próxima função. Num dia vazio, "Repetir o último dia" copia as equipes do último dia lançado, e depois basta ajustar as quantidades na própria linha.',
  },
  {
    target: 'headcount-chart',
    title: 'Histograma',
    body: 'Barras empilhadas por dia, semana ou mês, por próprio × empreiteiro, empresa ou função. Em semana e mês o número é a média por dia útil lançado; sábado e domingo ficam fora da média.',
  },
  {
    target: 'headcount-ranking',
    title: 'Por empresa e por função',
    body: 'Homens-dia no período (pessoas × dias), a média da equipe nos dias em que esteve na obra e em quantos dias apareceu.',
  },
  {
    target: 'headcount-registry',
    title: 'Ligação com o cadastro da obra',
    body: 'As empresas lançadas com nome que não existe no cadastro de empreiteiros da obra. Escolha a empresa correspondente do cadastro e clique em Unificar para o efetivo cruzar com o planejamento.',
  },
];
