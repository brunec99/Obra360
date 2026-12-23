import type { TourStep } from '../tours';

/** Tour da aba 7, Histograma de mão de obra (11/11/2026). Os alvos ficam em
 * `histograma/headcount-overview.tsx`, `headcount-guide.tsx` e `presence-view.tsx`.
 * 04/12/2026: página única (guia, lista de presença, efetivo do dia, gráficos); saíram o seletor das visões e o
 * formulário de lançar à mão. A coluna do portal só aparece para quem monta a lista: o passo dela é pulado para o
 * papel consulta, porque o alvo não está na tela. */
export const steps: TourStep[] = [
  {
    title: 'Aba 3.2 · Histograma de mão de obra',
    body: 'O efetivo de cada dia, por empresa e função, no lugar da planilha "ATR Histograma". Desde 04/12/2026 ele entra só pela lista de presença: o almoxarife marca quem está na obra em cada turno e copia a lista para o grupo da obra.',
  },
  {
    target: 'headcount-guide',
    title: 'Guia',
    body: 'Os seis passos, da lista de presença ao e-mail de aviso, e de onde vem cada dado (portal de documentação, cadastro de empreiteiros, avulso, grupo da obra). Clique no título para fechar ou abrir; fica como você deixou neste navegador.',
  },
  {
    target: 'presence-bar',
    title: 'Dia, turno e de onde vêm as pessoas',
    body: 'A lista abre em hoje, no turno da manhã ou, depois do meio-dia, no da tarde (se você escolher o turno, vale a sua escolha); não se monta lista de dia futuro. "Repetir a lista de ontem" (na tarde, "da manhã") põe de uma vez quem estava na lista anterior, com a marca de agora; depois é só tirar quem faltou. "Avulso" é para quem não está no portal (empresa e função abrem em lista, ou se digitam): entra como ❌ sem cadastro. À direita, a hora em que as marcas foram lidas do portal e "atualizar".',
  },
  {
    target: 'presence-portal',
    title: 'Funcionários da obra no portal',
    body: 'Todos os funcionários alocados na obra no portal de documentação, com a marca de cada um: ✅ liberado, ⭕ liberado com ressalva, ❌ bloqueado, 🟡 falta integração. Busque por nome, empresa ou função (acento e maiúscula não contam) ou filtre pela empresa. Marcar a caixa põe a pessoa na lista; desmarcar tira.',
  },
  {
    target: 'presence-list',
    title: 'A lista do turno',
    body: 'As pessoas marcadas, por empresa, com a soma das marcas. A função pode ser trocada na própria linha: clique no campo para abrir a lista de funções ou digite uma nova. No ⋯ da linha: "Trocar a marca à mão" (com motivo obrigatório; a linha fica com ✋ e a marca do portal guardada ao lado), "Voltar à marca do portal" e "Tirar da lista". O rascunho é salvo sozinho a cada mudança, e o que foi marcado fica guardado no aparelho até gravar: se a página recarregar ou a sessão expirar, as marcações voltam para conferir e gravar.',
  },
  {
    target: 'presence-copy',
    title: 'Copiar a mensagem',
    body: 'Lê o portal de novo, guarda a cópia e mostra a mensagem pronta para colar no grupo da obra (no celular, também "Compartilhar"). A cópia faz o efetivo do dia ficar igual à lista. Se alguma marca trocada à mão libera quem o portal não libera, quem está marcado em "Aviso da lista de presença" recebe e-mail. "Ver a mensagem" mostra a prévia sem copiar.',
  },
  {
    target: 'headcount-cards',
    title: 'Indicadores',
    body: 'O efetivo no último dia com efetivo (com o aviso de quantos dias úteis estão sem lista), a média por dia útil, o pico do período e a parcela de empreiteiros nos homens-dia.',
  },
  {
    target: 'headcount-day',
    title: 'Efetivo do dia',
    body: 'O dia escolhido na lista de presença, por empresa, função e quantidade. Só para ver: é o que a lista copiada escreveu e a mão de obra do Diário de Obra (3.4). Para mudar, corrija a lista e copie de novo.',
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
