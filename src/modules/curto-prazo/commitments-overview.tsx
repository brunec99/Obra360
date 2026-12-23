'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type DragEvent,
  type HTMLAttributes,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import type { Command, FulfillmentItem } from '@/application/use-cases/commands';
import { selectWorkPlanning, type Planning } from '@/application/use-cases/get-planning';
import { NON_FULFILLMENT_CAUSES, type Activity, type Team, type User, type Wagon, type WeeklyCommitment } from '@/domain/entities';
import { leadTimeDeadline, ppc } from '@/domain/rules';
import { PPC_EXCLUDED_COMPANY, ppcLines } from '@/domain/ppc-scope';
import { addDays, startOfWeek } from '@/domain/validation';
import { useDeveloper, usePlanning } from '@/modules/planejamento/planning-provider';
import { Field } from '@/modules/planejamento/forms';
import { Callout, Empty, LoadState, Missing } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { claudiaMenuItem, useContextMenu, useScreenPrint } from '@/modules/layout/context-menu';
import { formatDate, wagonLabel, workPath } from '@/shared/format';
import { ColumnFilter, PillCombo, PillSelect } from '@/modules/curto-prazo/sheet-controls';
import { FillHandle, type FillColumn } from '@/modules/curto-prazo/fill-handle';
import {
  BulkBar,
  bulkFulfillmentItems,
  carryDestination,
  carryHint,
  carryOutCount,
  carryOutReason,
  carryPlan,
  type BulkBarHandle,
  type BulkChoice,
  type CarryBlock,
} from '@/modules/curto-prazo/bulk-bar';
import {
  PRINT_LABELS,
  printKindOf,
  rowClaudiaQuestion,
  rowMenu,
  rowMenuScope,
  selectionMenu,
  type RowMenuState,
} from '@/modules/curto-prazo/row-menu';
import { handleRowKey } from '@/modules/curto-prazo/row-navigation';
import {
  deletionLabel,
  fulfillmentLabel,
  quote,
  recreateCommand,
  restorePlan,
  undoFulfillmentCommand,
  undoUpdateCommand,
} from '@/modules/curto-prazo/undo';
import { BetweenHorizontalStart, ChevronDown, ChevronUp, ClipboardList, GripVertical, Info, Undo2 } from 'lucide-react';
import { useWorkLocals } from '@/modules/curto-prazo/use-work-locals';
import { useFvsNcs } from '@/modules/curto-prazo/use-fvs-ncs';
import { FvsNcsPanel } from '@/modules/curto-prazo/fvs-ncs-panel';
import { fvsNcLinkLabel, ncScheduleOf, type NcCommitmentDraft, type NcLinkTone } from '@/domain/fvs-ncs';
import { registeredCompanies } from '@/domain/headcount';
import {
  LOCALS_HINT,
  carryCommand,
  localChoices,
  localCommand,
  localFill,
  localKeyOf,
  localSelectionFromFilter,
} from '@/modules/curto-prazo/commitment-local';
import { byCompany as companyOrder, placeBefore, sheetOrder } from '@/domain/commitment-order';
import { useWorkSettings } from '@/modules/configuracoes/work-settings';
import { ColumnResizeHandle, useColumnWidths, useFinePointer, useWideScreen } from '@/modules/curto-prazo/column-widths';
import { SectionNav } from '@/modules/curto-prazo/section-nav';
import { PrintDialog } from '@/modules/curto-prazo/print-dialog';
import type { PrintKind } from '@/modules/curto-prazo/print-options';
import { weekNumberFrom } from '@/domain/week-numbering';
import { canEditWeek, isWeekLocked, weekLockLastDay } from '@/domain/week-lock';
import {
  applySheetView,
  companyOptions,
  distinctValues,
  mergePinned,
  neighborWeeks,
  textKey,
  weekOptions,
  type Accessor,
  type SheetFilters,
  type SheetSort,
} from '@/modules/curto-prazo/sheet-view';

const WEEKDAYS = [1, 2, 3, 4, 5, 6] as const;
const NAMES = { 1: 'SEG', 2: 'TER', 3: 'QUA', 4: 'QUI', 5: 'SEX', 6: 'SÁB' } as const;
const dayMonth = (date: string) => formatDate(date).slice(0, 5);
/** Campos que a linha em branco acumula antes de existir: só a atividade é obrigatória. `localId` '' = sem local. */
type Draft = { supplier: string; startDate: string; endDate: string; name: string; teamName: string; localId: string };
const EMPTY_DRAFT: Draft = { supplier: '', startDate: '', endDate: '', name: '', teamName: '', localId: '' };
/** Nada escrito nem escolhido na linha em branco (espaços na atividade não contam). */
const draftIsEmpty = (draft: Draft) =>
  !draft.name.trim() && !draft.supplier && !draft.teamName && !draft.startDate && !draft.endDate && !draft.localId;
/** Capacidade de uma equipe criada na própria planilha. É um ponto de partida, não uma medição:
 * o planejador ajusta nas configurações da obra, e a análise de carga do médio prazo usa o valor. */
const NEW_TEAM_CAPACITY = 3;
/** O combo de equipe só lista as cadastradas, e a obra não percebia que digitar cria uma (11/10/2026). */
const TEAM_CREATE_HINT = 'Não achou? Digite o nome para criar uma equipe nova.';
/** Larguras iniciais (px) das colunas da planilha, na ordem em que aparecem; cada pessoa ajusta
 * arrastando a borda do cabeçalho, e o ajuste fica no navegador dela. */
const COLUMN_DEFAULTS: Record<string, number> = {
  // Caixa de marcar das linhas (26/10/2026), para apontar várias de uma vez; some para quem só consulta.
  // Ao lado dela, a alça de arrastar a linha (30/10/2026).
  marcar: 44,
  empresa: 176,
  semana: 112,
  inicio: 128,
  termino: 128,
  atividade: 320,
  // Local da linha (05/11/2026, opcional), ao lado da atividade: é onde ela acontece. Lista dos "Locais da
  // obra" da Linha de Balanço, a mesma do longo prazo.
  local: 128,
  equipe: 160,
  d1: 68,
  d2: 68,
  d3: 68,
  d4: 68,
  d5: 68,
  d6: 68,
  status: 96,
  causas: 224,
  justificativa: 224,
  // "Levar" e "Limpar" lado a lado, curtos: empilhados, dobravam a altura da linha e cabiam 11 linhas na
  // tela onde o Sheets mostra 20 (vídeo da obra, 23/10/2026).
  seguimento: 168,
  // "Inserir linha acima" e o ✕ de excluir (30/10/2026).
  excluir: 56,
};
const COLUMN_ORDER = Object.keys(COLUMN_DEFAULTS);
/** A visão "Semanas vizinhas" é preferência de quem planeja, guardada no navegador como as larguras. */
const NEIGHBORS_KEY = 'obra360.curto-prazo.vizinhas';
/** Painel "NCs da FVS" aberto ou fechado, lembrado pelo navegador (09/12/2026). */
const NCS_KEY = 'obra360.curto-prazo.ncs-fvs';
/** A marca da linha ligada a uma NC da FVS, pela situação lida da FVS (`fvsNcLinkLabel`). */
type NcLink = ReturnType<typeof fvsNcLinkLabel>;
const NC_LINK_TONE: Record<NcLinkTone, string> = {
  open: 'border-primary-ring bg-primary-soft text-primary-ink',
  resolved: 'border-success-ring bg-success-soft text-emerald-800',
  concession: 'border-success-ring bg-success-soft text-emerald-800',
  cancelled: 'border-slate-200 bg-slate-50 text-slate-500 line-through',
  unknown: 'border-slate-200 bg-slate-50 text-slate-500',
};
/** O mínimo legível de cada coluna no "Ajustar à tela": abaixo disso a lista de empresa ou a data cortam. */
const COLUMN_MIN: Record<string, number> = {
  marcar: 44,
  empresa: 110,
  semana: 84,
  inicio: 108,
  termino: 108,
  atividade: 200,
  local: 84,
  equipe: 100,
  d1: 40,
  d2: 40,
  d3: 40,
  d4: 40,
  d5: 40,
  d6: 40,
  status: 76,
  // Em "Apontamento" cabem "Levar ›" e "Limpar" lado a lado (o terceiro botão, "Restrição", desce para a
  // linha de baixo). Os 18 px a mais saíram de Causas e Justificativas (eram 130 cada, e Apontamento 112):
  // a soma dos mínimos continua 1.582 px, o que cabe sem rolar de lado num monitor de 1920 px.
  causas: 122,
  justificativa: 120,
  seguimento: 130,
  excluir: 56,
};
/** A coluna de ações (inserir acima, excluir) fica presa à direita do painel (23/11/2026): com "Apontamento"
 * à vista a planilha passava da tela e o ✕ sumia, e a obra concluiu que não dava para excluir a linha. O
 * fundo é opaco (as células que rolam passam por baixo) e a sombra interna refaz o filete da linha e a
 * divisa da coluna, que a borda da tabela não acompanha. Fica acima da alça de arrastar das células (z-10)
 * e abaixo do cabeçalho fixo (z-20). */
const ACTIONS_STICKY =
  'sticky right-0 z-[11] shadow-[inset_1px_0_0_rgb(226_232_240),inset_0_1px_0_rgb(241_245_249),-6px_0_6px_-6px_rgb(15_23_42/0.18)]';
/** Tipo do arrasto de linha: só o que sai da alça da planilha vira mover; texto arrastado não. */
const ROW_DRAG = 'application/x-obra360-linha';
/** "Apontar Sim nas N" do menu do botão direito (22/12/2026): a escolha da barra com Status Sim e o resto mantido. */
const BULK_YES: BulkChoice = { status: 'Sim', cause: '', justification: { mode: 'keep' } };

export function CommitmentsOverview({ workId }: { workId: string }) {
  const context = usePlanning();
  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const selected = selectWorkPlanning(planning, workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!selected || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;
  // A planilha fica num componente próprio para que, sem saídas antecipadas, ela possa usar efeitos
  // e manter as ações das linhas estáveis (é disso que o memo das linhas depende).
  return <Sheet workId={workId} planning={planning} wagons={selected.wagons} actor={actor} execute={context.execute} />;
}

/** O que uma linha sabe fazer. A identidade é estável entre renderizações (`useLiveActions`), então
 * a linha memorizada só redesenha quando os dados dela mudam. */
type RowActions = {
  assignCompany: (row: WeeklyCommitment, company: string) => unknown;
  moveWeek: (row: WeeklyCommitment, value: string) => unknown;
  saveStart: (row: WeeklyCommitment, startDate: string) => unknown;
  saveEnd: (row: WeeklyCommitment, endDate: string) => unknown;
  saveName: (row: WeeklyCommitment, name: string) => unknown;
  assignTeam: (row: WeeklyCommitment, name: string) => unknown;
  /** Local da linha: o id escolhido na lista, ou '' para tirar. */
  saveLocal: (row: WeeklyCommitment, localId: string) => unknown;
  setStatus: (row: WeeklyCommitment, value: string) => unknown;
  setCause: (row: WeeklyCommitment, cause: string) => unknown;
  saveJustification: (row: WeeklyCommitment, justification: string) => unknown;
  carry: (row: WeeklyCommitment) => unknown;
  openPendency: (row: WeeklyCommitment) => unknown;
  remove: (row: WeeklyCommitment) => unknown;
  clearFulfillment: (row: WeeklyCommitment) => unknown;
  toggleSelect: (row: WeeklyCommitment) => unknown;
  /** Alça de arrastar: copia a célula da linha de origem nas linhas alvo. */
  fill: (column: FillColumn, sourceId: string, targetIds: string[]) => unknown;
  /** Abre a linha em branco logo acima desta (inserir no meio, 30/10/2026). */
  insertAbove: (row: WeeklyCommitment) => unknown;
  /** Mover a linha uma posição, pelo teclado na alça ou pelas setas do cartão. */
  moveBy: (row: WeeklyCommitment, delta: -1 | 1) => unknown;
  /** Arrastar a linha pela alça: começar, passar sobre outra linha, soltar e terminar. */
  dragStart: (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => unknown;
  dragOver: (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => unknown;
  drop: (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => unknown;
  dragEnd: () => unknown;
  /** Botão direito na linha (22/12/2026, modelo "Menu do botão direito"): abre o menu da linha ou o das marcadas. */
  contextMenu: (row: WeeklyCommitment, event: ReactMouseEvent<HTMLElement>) => unknown;
};

/** Versão estável das ações: o objeto devolvido nunca muda, mas cada chamada cai na versão mais
 * recente, que enxerga o estado de agora (fila, semana, marcas de "aguarda causa"). */
function useLiveActions<T extends Record<string, (...args: never[]) => unknown>>(actions: T): T {
  const live = useRef(actions);
  useLayoutEffect(() => {
    live.current = actions;
  });
  const [stable] = useState(
    // O ref só é lido dentro de cada ação, na hora do clique; o lint vê o ref entrar na função e avisa.
    // eslint-disable-next-line react-hooks/refs
    () =>
      Object.fromEntries(
        Object.keys(actions).map(key => [key, (...args: unknown[]) => (live.current[key] as (...a: unknown[]) => unknown)(...args)]),
      ) as unknown as T,
  );
  return stable;
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
/** Igualdade por valor de arrays e objetos simples. A recarga troca todos os objetos do planejamento,
 * e por identidade cada gravação redesenharia as 120 linhas com suas listas; o que importa é o conteúdo. */
const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => key in b && same(a[key], b[key]));
  }
  return false;
};
const sameProps = <P extends object>(prev: P, next: P) => (Object.keys(prev) as (keyof P)[]).every(key => same(prev[key], next[key]));
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
type Pinned = { week: string; ids: string[]; session: boolean; sig: string };
/** Listas vazias das derivações memorizadas (22/12/2026). São compartilhadas entre redesenhos: ninguém as
 * altera (a planilha copia antes de ordenar), e a identidade fixa poupa a comparação das linhas. */
const NO_ROWS: WeeklyCommitment[] = [];
const NO_TEAMS: Team[] = [];
const NO_NAMES: string[] = [];
const NO_ACTIVITIES: Activity[] = [];
/** A empresa da linha é o fornecedor escrito nela; sem ele, a empresa da equipe alocada. */
const companyOfRow = (row: WeeklyCommitment, teamById: ReadonlyMap<string, Team>) =>
  row.supplier.trim() || (row.teamId ? teamById.get(row.teamId)?.company : undefined) || '';
/** Chave de "a mesma linha noutra semana" (o aviso "Levar de novo"): semana, atividade e fornecedor exatos.
 * Os tamanhos vão na chave para dois trios diferentes nunca darem o mesmo texto. */
const carryKey = (weekStart: string, name: string, supplier: string) => `${weekStart.length}:${weekStart}${name.length}:${name}${supplier}`;

/** Semana analisada no endereço (23/12/2026): `?semana=AAAA-MM-DD`, o início da semana. Antes a escolha vivia só
 * na tela, e recarregar a página (ou a tela voltar do "carregando") devolvia a pessoa à semana atual. É o mesmo
 * nome que a página de impressão do curto prazo já usa para a semana. */
const WEEK_PARAM = 'semana';
/** O que o `?semana=` pede: a segunda-feira da semana da data, ou '' quando o parâmetro falta ou não é uma data
 * de verdade. Se a semana existe para a obra, quem decide é a planilha (`weeks`); sem ela, vale a semana atual. */
export function weekFromQuery(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const time = Date.parse(value);
  // 2026-02-31 passa pelo formato e, em alguns navegadores, vira 03/03: só vale a data que volta igual.
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return '';
  return startOfWeek(value);
}
/** A parte `?…` do endereço com a semana escolhida, mantendo os outros parâmetros da página (`secao` e o que mais
 * vier). A semana atual não vai para o endereço: o endereço limpo é o que abre "a semana de agora", e um favorito
 * ou uma aba esquecida aberta não ficam presos numa semana que já passou. */
export function weekQuery(search: string, week: string, currentWeek: string): string {
  const params = new URLSearchParams(search);
  if (week && week !== currentWeek) params.set(WEEK_PARAM, week);
  else params.delete(WEEK_PARAM);
  const query = params.toString();
  return query ? `?${query}` : '';
}
/** O Desfazer do "Limpar" regrava o apontamento como estava (`undoFulfillmentCommand`), e o servidor só aceita um
 * Não com causa da lista. O Não sem causa, ou com causa que saiu da lista (dado antigo), não voltaria: para essa
 * linha o "Limpar" continua perguntando antes. */
export const clearIsUndoable = (row: Pick<WeeklyCommitment, 'fulfilled' | 'cause'>) =>
  row.fulfilled !== false || NON_FULFILLMENT_CAUSES.some(cause => cause === row.cause?.trim());

function Sheet({
  workId,
  planning,
  wagons,
  actor,
  execute,
}: {
  workId: string;
  planning: Planning;
  wagons: Wagon[];
  actor: User;
  execute: (command: Command) => Promise<string>;
}) {
  // A restrição vai para o quadro do longo prazo, que ainda está em desenvolvimento.
  const developer = useDeveloper();
  const { toast } = useToast();
  const confirm = useConfirm();
  const contextMenu = useContextMenu();
  // A semana analisada vem do endereço (`?semana=`, 23/12/2026) e volta para ele a cada troca (`pickWeek`). A tela
  // guarda a escolha para o seletor responder na hora: o Next repassa a troca do endereço ao `useSearchParams` um
  // instante depois. O `Suspense` que o `useSearchParams` pede já existe em `CurtoPrazoSections`.
  const urlWeek = weekFromQuery(useSearchParams().get(WEEK_PARAM));
  const [chosen, setChosen] = useState(urlWeek);
  /** O `?semana=` que a tela já viu. Quando ele muda por fora do seletor (Voltar, um link, "Curto prazo" no menu
   * lateral), a tela segue o endereço; quando a mudança é a do próprio seletor, a escolha já é essa. */
  const [seenUrlWeek, setSeenUrlWeek] = useState(urlWeek);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [pendencyFor, setPendencyFor] = useState('');
  const [filters, setFilters] = useState<SheetFilters>({});
  const [sort, setSort] = useState<SheetSort>();
  const [awaitingCause, setAwaitingCause] = useState<string[]>([]);
  /** Justificativa escrita antes do Status (26/10/2026): guardada por linha e gravada junto com o Sim ou
   * a causa. No Sheets a célula é livre, e a obra escreve a justificativa em qualquer ordem. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** Linhas marcadas para o apontamento em lote (barra de seleção). */
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  /** A barra de linhas marcadas, para o "Apontar Não nas N e escolher a causa" do menu do botão direito. */
  const bulkBar = useRef<BulkBarHandle>(null);
  const [printing, setPrinting] = useState<PrintKind>();
  const [neighbors, setNeighbors] = useStoredFlag(NEIGHBORS_KEY);
  const [ncsOpen, setNcsOpen] = useStoredFlag(NCS_KEY);
  const { weekOneStart } = useWorkSettings(workId);
  const wide = useWideScreen();
  /** Tela de mouse: a célula Semana monta as ~100 opções só na primeira interação (`PillSelect`). */
  const deferWeeks = useFinePointer();
  /** "Excluir linhas marcadas" em curso: a barra de seleção espera as N exclusões terminarem. */
  const [removingMany, setRemovingMany] = useState(false);
  /** "Levar N" em curso: a barra espera as N linhas da semana seguinte nascerem. */
  const [carryingMany, setCarryingMany] = useState(false);
  /** Linhas com um "Limpar" a caminho do servidor. Sem a janela de confirmação, o clique duplo (ou o Delete
   * segurado) mandaria a limpeza duas vezes e empilharia dois Desfazer iguais. */
  const clearing = useRef(new Set<string>());
  /** Fila das gravações: cada uma espera a anterior terminar. Antes, sair de uma célula enquanto
   * outra linha gravava descartava a edição em silêncio. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Ordem das linhas da semana como estão na tela. Linha nova entra no fim e linha editada não muda de
   * lugar, como no Sheets (pedido da obra, 09/10/2026): reordenar a cada gravação atrapalhava escrever o
   * planejamento. `session`: ordem só desta tela (classificada pelo funil ou "Organizar por empresa"),
   * que trocar de semana, recarregar ou "Voltar à ordem salva" desfazem. `sig` são as posições salvas da
   * semana: quando mudam (alguém inseriu ou arrastou), a tela que segue a ordem salva passa a mostrá-las. */
  const [pinned, setPinned] = useState<Pinned>({ week: '', ids: [], session: false, sig: '' });
  /** Linha em branco aberta no meio da semana, logo acima de `beforeId` ("Inserir linha acima", 30/10/2026). */
  const [inserting, setInserting] = useState<{ week: string; beforeId: string }>();
  /** Arrasto em curso pela alça: a linha levada e onde ela cairia ("id:before" ou "id:after"). */
  const dragging = useRef('');
  const [dropAt, setDropAt] = useState('');
  /** Depois de mover pelo teclado, o foco volta à alça da linha movida. */
  const refocus = useRef('');
  const { data } = planning;
  const viewer = actor.role === 'viewer';
  if (seenUrlWeek !== urlWeek) {
    setSeenUrlWeek(urlWeek);
    if (urlWeek !== chosen) {
      setChosen(urlWeek);
      setPendencyFor('');
    }
  }

  // Derivações da obra memorizadas (22/12/2026). A planilha redesenha a cada clique (marcar uma linha, abrir um
  // funil, a fila de gravação) e refazia tudo isto: filtrar os compromissos de todas as obras, remontar as
  // semanas, procurar a equipe de cada linha no cadastro inteiro. As listas do planejamento só trocam de
  // identidade quando os dados mudam (gravação ou recarga), então cada conta abaixo é refeita só nesse momento.
  const allTeams = data.teams;
  const allCommitments = data.commitments;
  const today = planning.today;
  const teams = useMemo(
    () =>
      allTeams.filter(t => t.workId === workId).sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name, 'pt-BR')),
    [allTeams, workId],
  );
  const commitments = useMemo(() => allCommitments.filter(c => c.workId === workId), [allCommitments, workId]);
  /** Equipe por id; em id repetido vale a primeira, como no `find` que isto substitui. */
  const teamById = useMemo(() => {
    const map = new Map<string, Team>();
    for (const team of teams) if (!map.has(team.id)) map.set(team.id, team);
    return map;
  }, [teams]);
  /** Equipes de cada empresa (pela chave sem acento nem caixa), na ordem do cadastro, e os nomes delas. */
  const teamsByCompany = useMemo(() => {
    const map = new Map<string, { teams: Team[]; names: string[] }>();
    for (const team of teams) {
      const key = textKey(team.company);
      const entry = map.get(key);
      if (entry) {
        entry.teams.push(team);
        entry.names.push(team.name);
      } else map.set(key, { teams: [team], names: [team.name] });
    }
    return map;
  }, [teams]);
  // NCs da FVS (09/12/2026): por NC, as linhas que a programam; a leitura da FVS só acontece com o painel aberto ou
  // com alguma linha ligada (para a marca "NC resolvida na FVS" ao lado do nome). Fechado e sem linha ligada, nada.
  const ncSchedule = useMemo(() => ncScheduleOf(commitments), [commitments]);
  const fvsNcs = useFvsNcs(workId, ncsOpen || ncSchedule.size > 0);
  const openNcCount = fvsNcs.response?.available ? fvsNcs.response.open.length : 0;
  const currentWeek = startOfWeek(today);
  // A semana 1 vem das configurações da obra; sem ela, é a primeira semana com linha na planilha.
  const firstWeek = useMemo(
    () => weekOneStart ?? startOfWeek(commitments.reduce((earliest, c) => (c.weekStart < earliest ? c.weekStart : earliest), today)),
    [weekOneStart, commitments, today],
  );
  // Da primeira semana da obra até quatro à frente, mais qualquer semana já usada fora desse intervalo.
  const weeks = useMemo(
    () => [...new Set([...weekOptions(firstWeek, currentWeek), ...commitments.map(c => c.weekStart)])].sort(),
    [firstWeek, currentWeek, commitments],
  );
  /** As linhas de cada semana, na ordem em que vêm do planejamento (a mesma do `filter` por semana). */
  const rowsByWeek = useMemo(() => {
    const map = new Map<string, WeeklyCommitment[]>();
    for (const row of commitments) {
      const list = map.get(row.weekStart);
      if (list) list.push(row);
      else map.set(row.weekStart, [row]);
    }
    return map;
  }, [commitments]);
  const week = weeks.includes(chosen) ? chosen : currentWeek;
  /** Troca a semana analisada e põe a escolha no endereço. `replaceState` não empilha histórico nem recarrega
   * dados: o Next só atualiza o `useSearchParams`. Os outros parâmetros do endereço ficam como estão. */
  const pickWeek = (value: string) => {
    setChosen(value);
    setPendencyFor('');
    const { pathname, search, hash } = window.location;
    const next = weekQuery(search, value, currentWeek);
    if (next !== search) window.history.replaceState(null, '', `${pathname}${next}${hash}`);
  };
  // Semana encerrada (depois da terça seguinte): só admin altera; o servidor confere o mesmo.
  const locked = isWeekLocked(week, planning.today);
  const readOnly = viewer || (locked && actor.role !== 'admin');
  const weekNumber = (start: string) => weekNumberFrom(firstWeek, start);
  const weekRows = rowsByWeek.get(week) ?? NO_ROWS;
  // "Gerar PDF desta aba" do menu geral (22/12/2026, modelo "Menu do botão direito"): o PDF que a semana analisada
  // pede agora (`printKindOf`), pela mesma janela dos botões "PDF do planejamento" e "PDF do fechamento".
  const printKind = printKindOf(weekRows);
  useScreenPrint({ label: PRINT_LABELS[printKind], run: () => setPrinting(printKind) });
  // Semanas vizinhas (pedido da obra, 19/10/2026): quem planeja vê a semana anterior, para levar o que
  // não foi feito, e a próxima, para ver a continuidade. A trava não muda: a anterior só aceita apontamento.
  const around = neighbors ? neighborWeeks(week, firstWeek) : undefined;
  const previousRows = (around?.previous ? rowsByWeek.get(around.previous) : undefined) ?? NO_ROWS;
  const nextRows = (around ? rowsByWeek.get(around.next) : undefined) ?? NO_ROWS;
  // O PPC do cabeçalho deixa a ATR ENG (equipes de escritório) de fora, como os dashboards e o e-mail (12/12/2026); as
  // linhas dela continuam na planilha, com apontamento. O das faixas das vizinhas segue a mesma regra.
  const { stats, officeInWeek } = useMemo(() => {
    const counted = ppcLines(weekRows, teams);
    return { stats: ppc(counted), officeInWeek: weekRows.length - counted.length };
  }, [weekRows, teams]);
  const previousStats = useMemo(() => ppc(ppcLines(previousRows, teams)), [previousRows, teams]);
  const nextStats = useMemo(() => ppc(ppcLines(nextRows, teams)), [nextRows, teams]);
  const nextReadOnly = !around || viewer || (isWeekLocked(around.next, planning.today) && actor.role !== 'admin');
  const pendencyRow = pendencyFor ? commitments.find(r => r.id === pendencyFor) : undefined;
  // As atividades dos vagões só servem ao diálogo "Gerar restrição": fechado, a lista de todas as obras não é varrida.
  const pendencyWagons = developer && pendencyRow ? new Set(wagons.map(w => w.id)) : undefined;
  const activities = pendencyWagons ? data.activities.filter(a => pendencyWagons.has(a.wagonId)) : NO_ACTIVITIES;
  // Locais da obra (05/11/2026): a lista da Linha de Balanço, de cima para baixo. A célula mostra o nome; id que
  // saiu da lista aparece vazio.
  const workLocals = useWorkLocals(workId);
  const loadedLocals = workLocals.locals;
  const localOptions = useMemo(() => loadedLocals.map(local => ({ id: local.id, name: local.name })), [loadedLocals]);
  const knownLocals = useMemo(() => new Set(localOptions.map(local => local.id)), [localOptions]);
  const localOf = (row: WeeklyCommitment) => localKeyOf(row.localId, knownLocals);
  /** Por que a lista está vazia: carregando, erro ou obra sem locais. Com locais, nada. */
  const localHint =
    workLocals.status === 'loading'
      ? 'Carregando os locais da obra…'
      : workLocals.status === 'error'
        ? workLocals.message
        : localOptions.length
          ? ''
          : LOCALS_HINT;

  /** O erro de gravação aparece em dois lugares de propósito: no aviso flutuante, que se vê de
   * qualquer ponto de uma planilha longa, e no Callout acima dela, que fica até a próxima ação. */
  const fail = (cause: unknown) => {
    const title = 'Não foi possível salvar.';
    const message = cause instanceof Error ? cause.message : title;
    setError(message);
    toast({ title, description: message === title ? undefined : message, tone: 'danger' });
  };
  /** Põe uma gravação na fila. `busy` é a chave da linha gravando naquele momento (filete âmbar);
   * resolve com o resultado da tarefa (o id gravado, nos comandos) ou `false` quando ela falhou. */
  const enqueue = <T,>(key: string, task: () => Promise<T>): Promise<T | false> => {
    const turn: Promise<T | false> = queue.current.then(async () => {
      setBusy(key);
      setError('');
      try {
        return await task();
      } catch (cause) {
        fail(cause);
        return false;
      } finally {
        setBusy('');
      }
    });
    queue.current = turn;
    return turn;
  };
  const run = (command: Command, key: string) => enqueue(key, () => execute(command));
  /** "Desfazer" (26/10/2026): cada gravação guarda o comando que devolve a planilha ao estado anterior.
   * Vale só nesta sessão, como no Sheets; as últimas 20. O botão e o Ctrl+Z desfazem a mais recente; o
   * "Desfazer" de um aviso desfaz aquela ação em particular. */
  type UndoEntry = { label: string; revert: () => Promise<unknown> };
  const [undos, setUndos] = useState<UndoEntry[]>([]);
  const pushUndo = (label: string, revert: () => Promise<unknown>) => {
    const entry: UndoEntry = { label, revert };
    setUndos(current => [...current.slice(-19), entry]);
    return entry;
  };
  const revertEntry = async (entry: UndoEntry) => {
    setUndos(current => current.filter(e => e !== entry));
    if (await entry.revert()) toast({ title: `Desfeito: ${entry.label}.`, tone: 'info' });
  };
  const undoLast = () => {
    const entry = undos[undos.length - 1];
    if (entry && !busy) void revertEntry(entry);
  };
  const undoAction = (entry: UndoEntry) => ({ label: 'Desfazer', onClick: () => void revertEntry(entry) });
  const undoLastRef = useRef(undoLast);
  useLayoutEffect(() => {
    undoLastRef.current = undoLast;
  });
  useEffect(() => {
    if (viewer) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return;
      // Dentro de um campo de texto, Ctrl+Z é o desfazer do próprio campo; fora dele, o da planilha.
      if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      undoLastRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer]);
  const save = (
    row: WeeklyCommitment,
    patch: Partial<Pick<WeeklyCommitment, 'name' | 'supplier' | 'teamId' | 'weekStart' | 'startDate' | 'endDate'>>,
  ) => {
    const next = { ...row, ...patch };
    if (
      next.name === row.name &&
      next.supplier === row.supplier &&
      next.teamId === row.teamId &&
      next.weekStart === row.weekStart &&
      next.startDate === row.startDate &&
      next.endDate === row.endDate
    )
      return;
    return run(
      {
        type: 'update_commitment',
        commitmentId: row.id,
        name: next.name,
        supplier: next.supplier,
        teamId: next.teamId ?? null,
        weekStart: next.weekStart,
        startDate: next.startDate,
        endDate: next.endDate,
      },
      row.id,
    ).then(ok => {
      if (ok) pushUndo(`edição de ${quote(row.name)}`, () => run(undoUpdateCommand(row), row.id));
      return ok;
    });
  };
  /** Trocar a Semana move a linha inteira: o período anda o mesmo número de semanas e conserva o
   * dia da semana. Sem isso o comando recusaria o período por estar fora da semana nova. */
  const moveWeek = (row: WeeklyCommitment, value: string) => {
    if (!value) return;
    const weekStart = startOfWeek(value);
    const shift = Math.round((Date.parse(weekStart) - Date.parse(row.weekStart)) / 604800000) * 7;
    if (!shift) return;
    return save(row, { weekStart, startDate: addDays(row.startDate, shift), endDate: addDays(row.endDate, shift) });
  };
  /** Início depois do término não é período: o término acompanha, senão adiar o começo de uma
   * linha só devolveria erro. */
  const saveStart = (row: WeeklyCommitment, startDate: string) =>
    save(row, { startDate, endDate: row.endDate < startDate ? startDate : row.endDate });
  /** Local da linha (05/11/2026): vai explícito no comando, id ou `null`; as outras edições não o mandam, e o
   * servidor mantém o que a linha tem. O Desfazer devolve o local anterior, inclusive "sem local". */
  const saveLocal = (row: WeeklyCommitment, localId: string) => {
    if (localId === localOf(row)) return;
    return run(localCommand(row, localId || null), row.id).then(ok => {
      if (ok) pushUndo(`local de ${quote(row.name)}`, () => run(undoUpdateCommand(row), row.id));
      return ok;
    });
  };
  /** Linha cuja semana se edita aqui: a analisada e a próxima das vizinhas, com a trava de cada uma; a anterior
   * só aceita apontamento. É a regra das células de linha (empresa, semana, período, atividade, equipe, local). */
  const editableRow = (row: WeeklyCommitment) =>
    row.weekStart === week ? !readOnly : !!around && row.weekStart === around.next && !nextReadOnly;
  /** De que faixa da tela é a linha: a semana analisada ou uma das vizinhas. */
  const scopeOf = (row: WeeklyCommitment): WeekScope =>
    row.weekStart === week ? 'analisada' : around?.previous === row.weekStart ? 'anterior' : 'proxima';
  // A anterior só aceita apontamento e "Levar", mesmo aberta: mexer nas linhas dela é escolhê-la no seletor.
  const readOnlyIn = (scope: WeekScope) => (scope === 'anterior' ? true : scope === 'proxima' ? nextReadOnly : readOnly);
  // Inserir e mover só na semana analisada, como a linha em branco: nas vizinhas, escolha a semana no seletor.
  const arrangeIn = (scope: WeekScope) => scope === 'analisada' && !readOnly;

  /** Arrastar o não cumprido cria uma linha nova na semana seguinte, sem apontamento. A linha
   * original não se move nem perde o Não: ela é o registro do que aconteceu, e é dela que saem o
   * PPC daquela semana e a causa no Pareto. Reaproveitar a linha apagaria a série. Nas semanas
   * vizinhas, a linha com Sim ou sem Status também pode continuar na semana seguinte: vira um
   * compromisso novo daquela semana, sem marca de continuação, e a de origem não muda. O local vai junto
   * (05/11/2026). */
  const carryOne = (row: WeeklyCommitment) => run(carryCommand(row, actor.id), row.id);
  const carry = async (row: WeeklyCommitment) => {
    const target = weekNumber(addDays(row.weekStart, 7));
    const created = await carryOne(row);
    if (created) {
      const entry = pushUndo(`linha ${quote(row.name)} levada para a semana ${target}`, () =>
        run({ type: 'delete_commitment', commitmentId: created }, created),
      );
      toast({
        title: `Linha levada para a semana ${target}.`,
        description: `“${row.name}” entrou na semana ${target} sem apontamento. ${row.fulfilled === false ? 'A semana de origem continua com o Não.' : 'A linha de origem não muda.'}`,
        tone: 'success',
        action: undoAction(entry),
      });
    }
  };
  /** As linhas da obra pela chave semana + atividade + fornecedor: a planilha perguntava, para cada linha da
   * tela e a cada redesenho, se algum dos compromissos da obra era a mesma linha na semana seguinte. */
  const carriedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const c of commitments) keys.add(carryKey(c.weekStart, c.name, c.supplier));
    return keys;
  }, [commitments]);
  const alreadyCarried = (row: WeeklyCommitment) => carriedKeys.has(carryKey(addDays(row.weekStart, 7), row.name, row.supplier));
  /** O número da semana para onde as linhas vão, quando é a mesma para todas (com as vizinhas, pode não ser). */
  const carryWeekOf = (list: readonly WeeklyCommitment[]) => {
    const targets = new Set(list.map(row => addDays(row.weekStart, 7)));
    return targets.size === 1 ? weekNumber([...targets][0]) : undefined;
  };
  /** "Levar N" da barra de linhas marcadas (23/12/2026): o mesmo "Levar ›" da linha (`carryOne`), uma gravação por
   * linha na fila, na ordem da tela, e um Desfazer só, que apaga as linhas criadas. Ficam de fora as marcadas que o
   * botão da linha não levaria (sem o Não gravado fora das Semanas vizinhas, semana seguinte encerrada) e as que
   * já têm a mesma linha na semana seguinte (`carryBlock`); o aviso diz quantas ficaram e por quê. As levadas saem
   * da seleção, e as que ficaram continuam marcadas, à vista. Se uma gravação falhar, as outras valem. */
  const carryMany = async (chosenRows: readonly WeeklyCommitment[]) => {
    if (carryingMany || removingMany) return;
    const { targets, out } = carryPlan(chosenRows, carryBlock);
    if (!targets.length) return;
    setCarryingMany(true);
    try {
      const results = await Promise.all(targets.map(carryOne));
      const done = targets.filter((_, i) => results[i]);
      const created = results.filter((id): id is string => !!id);
      if (!created.length) return;
      const to = carryDestination(carryWeekOf(done));
      const gone = new Set(done.map(row => row.id));
      setSelected(current => new Set([...current].filter(id => !gone.has(id))));
      const entry = pushUndo(
        done.length === 1 ? `linha ${quote(done[0].name)} levada para ${to}` : `${done.length} linhas levadas para ${to}`,
        async () => {
          let all = true;
          for (const id of created) if (!(await run({ type: 'delete_commitment', commitmentId: id }, id))) all = false;
          return all;
        },
      );
      const left = carryOutCount(out);
      const failed = targets.length - done.length;
      toast({
        title: done.length === 1 ? `Linha levada para ${to}.` : `${done.length} linhas levadas para ${to}.`,
        description: [
          done.length === 1
            ? 'Entrou sem apontamento; a linha de origem não muda.'
            : 'Entraram sem apontamento; as linhas de origem não mudam.',
          left ? `${left} ${left === 1 ? 'ficou' : 'ficaram'} de fora: ${carryOutReason(out)}.` : '',
          failed ? `${failed} não ${failed === 1 ? 'foi levada' : 'foram levadas'}: veja o aviso de erro.` : '',
        ]
          .filter(Boolean)
          .join(' '),
        tone: failed ? 'info' : 'success',
        action: undoAction(entry),
      });
    } finally {
      setCarryingMany(false);
    }
  };
  /** O ✕ apaga a linha e, com ela, o Sim/Não e a causa: por isso pergunta antes. */
  const removeRow = async (row: WeeklyCommitment) => {
    const ok = await confirm({
      title: `Excluir a linha “${row.name}”?`,
      description: `Isto apaga o apontamento da semana ${weekNumber(row.weekStart)}${row.fulfilled === undefined ? '' : ', com o Status e a causa'}. A série do PPC e o Pareto deixam de contar esta linha.`,
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    // A linha que vinha logo abaixo na ordem salva: o Desfazer devolve a excluída para o mesmo lugar.
    const saved = commitments
      .filter(c => c.weekStart === row.weekStart)
      .sort(sheetOrder(companyOf))
      .map(c => c.id);
    const below = saved[saved.indexOf(row.id) + 1];
    if (ok && (await run({ type: 'delete_commitment', commitmentId: row.id }, row.id))) {
      // Desfazer recria a linha (id novo) e, se ela tinha Sim/Não, regrava o apontamento no id novo.
      const entry = pushUndo(`exclusão de ${quote(row.name)}`, async () => {
        const id = await run(recreateCommand(row, actor.id, below), 'desfazer');
        if (id && row.fulfilled !== undefined)
          return run(
            { type: 'record_fulfillment', commitmentId: id, fulfilled: row.fulfilled, cause: row.cause, justification: row.justification },
            id,
          );
        return id;
      });
      toast({
        title: 'Linha excluída.',
        description: `“${row.name}” saiu da semana ${weekNumber(row.weekStart)}.`,
        tone: 'success',
        action: undoAction(entry),
      });
    }
  };
  /** "Excluir linhas marcadas" (23/11/2026): uma confirmação para todas, uma exclusão por linha pelo mesmo
   * caminho do ✕ (a trava da semana é a de cada linha) e um Desfazer só, que devolve cada uma ao lugar em que
   * estava, com o apontamento. As marcadas que não se editam aqui (semana anterior das vizinhas, semana
   * encerrada) ficam de fora, e a pergunta diz quantas. */
  const removeMany = async (chosenRows: readonly WeeklyCommitment[]) => {
    const targets = chosenRows.filter(editableRow);
    if (!targets.length || removingMany) return;
    if (targets.length === 1 && chosenRows.length === 1) {
      await removeRow(targets[0]);
      return;
    }
    const out = chosenRows.length - targets.length;
    const withStatus = targets.filter(row => row.fulfilled !== undefined).length;
    const ok = await confirm({
      title: `Excluir ${targets.length} ${targets.length === 1 ? 'linha' : 'linhas'}?`,
      description: [
        withStatus
          ? `Isto apaga também o apontamento de ${withStatus === 1 ? '1 delas' : `${withStatus} delas`} (Status e causa).`
          : 'As linhas saem da planilha.',
        'A série do PPC e o Pareto deixam de contá-las.',
        out ? `${out} ${out === 1 ? 'marcada fica' : 'marcadas ficam'} de fora: semana só para apontamento.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: `Excluir ${targets.length}`,
      tone: 'danger',
    });
    if (!ok) return;
    setRemovingMany(true);
    try {
      const results = await Promise.all(targets.map(row => run({ type: 'delete_commitment', commitmentId: row.id }, row.id)));
      const gone = new Set(targets.filter((_, i) => results[i]).map(row => row.id));
      if (!gone.size) return;
      const done = targets.filter(row => gone.has(row.id));
      // De cada semana, onde cada linha estava na ordem salva: é para lá que o Desfazer a devolve.
      const byId = new Map(targets.map(row => [row.id, row]));
      const plan = [...new Set(targets.map(row => row.weekStart))].sort().flatMap(start =>
        restorePlan(
          commitments
            .filter(c => c.weekStart === start)
            .sort(sheetOrder(companyOf))
            .map(c => c.id),
          gone,
        ),
      );
      settledAll([...gone]);
      setSelected(current => new Set([...current].filter(id => !gone.has(id))));
      // Desfazer recria as linhas uma a uma, na ordem da planilha (ids novos), e regrava o Sim/Não de quem tinha.
      const entry = pushUndo(deletionLabel(done), async () => {
        let all = true;
        for (const step of plan) {
          const row = byId.get(step.id);
          if (!row || !gone.has(step.id)) continue;
          const id = await run(recreateCommand(row, actor.id, step.beforeId), 'desfazer');
          if (!id) {
            all = false;
            continue;
          }
          if (
            row.fulfilled !== undefined &&
            !(await run(
              {
                type: 'record_fulfillment',
                commitmentId: id,
                fulfilled: row.fulfilled,
                cause: row.cause,
                justification: row.justification,
              },
              id,
            ))
          )
            all = false;
        }
        return all;
      });
      toast({
        title: done.length === 1 ? 'Linha excluída.' : `${done.length} linhas excluídas.`,
        description:
          done.length < targets.length ? `${targets.length - done.length} não foram excluídas: veja o aviso de erro.` : undefined,
        tone: done.length < targets.length ? 'info' : 'success',
        action: undoAction(entry),
      });
    } finally {
      setRemovingMany(false);
    }
  };

  const weekEnd = addDays(week, 6);
  const columns = WEEKDAYS.map(day => ({ day, date: addDays(week, day - 1) }));
  const teamOf = (row: WeeklyCommitment) => (row.teamId ? teamById.get(row.teamId) : undefined);
  /** A empresa da linha é o fornecedor escrito nela; sem ele, a empresa da equipe alocada. */
  const companyOf = (row: WeeklyCommitment) => companyOfRow(row, teamById);
  const companies = useMemo(
    () =>
      companyOptions(
        teams.map(t => t.company),
        commitments.map(c => c.supplier),
      ),
    [teams, commitments],
  );
  const teamsOfCompany = (company: string) => (company.trim() ? (teamsByCompany.get(textKey(company))?.teams ?? NO_TEAMS) : NO_TEAMS);
  /** Os nomes das equipes da empresa, sempre a mesma lista enquanto o cadastro não muda. */
  const teamNamesOf = (company: string) => (company.trim() ? (teamsByCompany.get(textKey(company))?.names ?? NO_NAMES) : NO_NAMES);
  // "Não" escolhido e ainda sem causa não é gravado: o comando exige a causa, e inventar uma
  // poluiria o Pareto. A linha fica marcada até a causa ser escolhida, inclusive quando corrige um
  // Sim já gravado — antes a marca só valia para linha sem Status, e o Sim não tinha volta.
  const statusOf = (row: WeeklyCommitment) =>
    awaitingCause.includes(row.id) ? 'Não' : row.fulfilled === undefined ? '' : row.fulfilled ? 'Sim' : 'Não';
  // A mesma lista (e os mesmos `<option>` do seletor do cabeçalho) entre redesenhos: cada linha recebe as
  // ~100 semanas, e a comparação das linhas memorizadas para no primeiro passo quando a lista é a mesma.
  const weekChoices = useMemo(
    () => weeks.map(w => ({ value: w, label: `${weekNumberFrom(firstWeek, w)} · ${dayMonth(w)}` })),
    [weeks, firstWeek],
  );
  const weekPickerOptions = useMemo(
    () =>
      [...weeks].reverse().map(w => (
        <option key={w} value={w}>
          {weekNumberFrom(firstWeek, w)} · {dayMonth(w)} a {dayMonth(addDays(w, 5))}
          {w === currentWeek ? ' (atual)' : ''}
        </option>
      )),
    [weeks, firstWeek, currentWeek],
  );

  const accessors: Record<string, Accessor<WeeklyCommitment>> = {
    empresa: companyOf,
    semana: r => String(weekNumber(r.weekStart)),
    inicio: r => dayMonth(r.startDate),
    termino: r => dayMonth(r.endDate),
    atividade: r => r.name,
    // O filtro e a classificação do Local são pelo nome; sem local (ou local que saiu da lista) é "(vazias)".
    local: r => workLocals.nameOf(r.localId),
    equipe: r => teamOf(r)?.name ?? '',
    ...Object.fromEntries(WEEKDAYS.map(day => [`d${day}`, (r: WeeklyCommitment) => (marked(r, day) ? 'x' : '')])),
    status: statusOf,
    causas: r => r.cause ?? '',
    justificativa: r => r.justification ?? '',
  };
  const sortKeys: Record<string, Accessor<WeeklyCommitment>> = { inicio: r => r.startDate, termino: r => r.endDate };
  // Ordem salva (domínio, a mesma do servidor): a posição gravada por quem inseriu ou arrastou linhas;
  // sem ela, a de inclusão (09/10/2026, pedido da obra), com o histórico importado desempatado pela
  // planilha de origem (empresa, início).
  const defaultOrder = sheetOrder(companyOf);
  // As três ordens da semana (salva, por empresa e a assinatura das posições gravadas) só dependem das linhas
  // da semana e do cadastro de equipes: ordenar 120 linhas três vezes a cada clique era trabalho repetido.
  const { defaultIds, companyIds, orderSig } = useMemo(() => {
    const company = (row: WeeklyCommitment) => companyOfRow(row, teamById);
    const saved = sheetOrder(company);
    return {
      defaultIds: [...weekRows].sort(saved).map(r => r.id),
      companyIds: [...weekRows].sort(companyOrder(company)).map(r => r.id),
      orderSig: weekRows
        .filter(r => r.order !== undefined)
        .sort(saved)
        .map(r => `${r.id}:${r.order}`)
        .join(),
    };
  }, [weekRows, teamById]);
  const keep = pinned.week === week && (pinned.session || pinned.sig === orderSig);
  const orderIds = keep ? mergePinned(pinned.ids, defaultIds) : defaultIds;
  const session = keep && pinned.session;
  if (pinned.week !== week || pinned.sig !== orderSig || pinned.session !== session || !sameIds(orderIds, pinned.ids))
    setPinned({ week, ids: orderIds, session, sig: orderSig });
  const position = new Map(orderIds.map((id, i) => [id, i]));
  const byPin = (a: WeeklyCommitment, b: WeeklyCommitment) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0);
  const byCompanyNow = sameIds(orderIds, companyIds);
  // A tela mostra uma ordem que não está salva: a do funil ou a de "Organizar por empresa".
  const unsaved = session && !sameIds(orderIds, defaultIds);
  // Classificar pelo funil é uma ação de uma vez, como no Sheets: reescreve a ordem presa e pronto.
  // Classificação contínua reordenava a linha a cada apontamento (Status A→Z levava a linha recém
  // marcada para junto das outras "Sim"), e foi isso que a obra viu como "a tarefa sobe" (09/10/2026).
  // `sort` fica só como indicador no cabeçalho; as linhas novas continuam entrando embaixo.
  const sortOnce = (column: string, dir: 'asc' | 'desc' | undefined) => {
    setSort(dir ? { column, dir } : undefined);
    setPinned(
      dir
        ? {
            week,
            ids: applySheetView([...weekRows], accessors, {}, { column, dir }, byPin, sortKeys).map(r => r.id),
            session: true,
            sig: orderSig,
          }
        : { week: '', ids: [], session: false, sig: '' },
    );
  };
  const rows = applySheetView([...weekRows], accessors, filters, undefined, byPin, sortKeys);
  // As vizinhas seguem os mesmos filtros de coluna (o de empresa é o que a obra usa, um empreiteiro por
  // vez), na ordem de inclusão; a classificação pelo funil vale só para a semana analisada.
  const previousShown = applySheetView([...previousRows], accessors, filters, undefined, defaultOrder, sortKeys);
  const nextShown = applySheetView([...nextRows], accessors, filters, undefined, defaultOrder, sortKeys);
  const filterRows = around ? [...previousRows, ...weekRows, ...nextRows] : weekRows;
  const filtered = Object.values(filters).some(Boolean) || !!sort;
  const waiting = filterRows.filter(r => awaitingCause.includes(r.id)).length;
  // A seleção vale para o que está na lista: ao filtrar, as marcadas que saem de vista deixam de contar.
  const shownRows = [...previousShown, ...rows, ...nextShown];
  const selectedRows = viewer ? [] : shownRows.filter(r => selected.has(r.id));
  const allShownSelected = shownRows.length > 0 && selectedRows.length === shownRows.length;
  // A coluna "Do não cumprido" só existe quando há apontamento na semana (um Não a levar, ou um
  // Sim/Não a limpar): na semana de planejamento ela era 208 px de vazio. Nas semanas vizinhas ela
  // fica sempre, porque qualquer linha pode ser levada para a semana seguinte.
  const showFollowUp = !!around || weekRows.some(r => r.fulfilled !== undefined) || waiting > 0;
  // Quem só consulta não insere nem exclui: a coluna "Ações" ficava vazia, presa à direita por cima da planilha.
  const showActions = !viewer;
  const visibleColumns = COLUMN_ORDER.filter(
    column => (column !== 'seguimento' || showFollowUp) && (column !== 'marcar' || !viewer) && (column !== 'excluir' || showActions),
  );
  // As larguras acompanham o painel e só contam as colunas à vista (23/11/2026): a planilha se reajusta quando
  // a janela muda de tamanho ou de monitor e quando "Apontamento" aparece ou some.
  const { observe: observePanel, ...columnWidths } = useColumnWidths(
    'obra360.curto-prazo.colunas',
    COLUMN_DEFAULTS,
    COLUMN_MIN,
    visibleColumns,
  );
  const tableWidth = visibleColumns.reduce((sum, column) => sum + columnWidths.widths[column], 0);

  const resizeHandle = (column: string, label: string) => (
    <ColumnResizeHandle
      label={label}
      width={columnWidths.widths[column]}
      onResize={width => columnWidths.resize(column, width)}
      // Arrastando, a largura só muda na tela; o navegador guarda a escolha ao soltar a borda.
      onDrag={width => columnWidths.drag(column, width)}
      onDragEnd={columnWidths.commit}
      onReset={() => columnWidths.reset(column)}
    />
  );
  const header = (column: string, label: string, className: string, align: 'left' | 'center' = 'left') => (
    <th key={column} scope="col" className={`relative overflow-hidden ${className}`}>
      {resizeHandle(column, label)}
      <ColumnFilter
        label={label}
        align={align}
        // Função, e não a lista pronta: os valores de cada coluna só são contados com o funil dela aberto.
        values={() => distinctValues(filterRows, accessors[column])}
        selected={filters[column]}
        onChange={next => setFilters(current => ({ ...current, [column]: next }))}
        sort={sort?.column === column ? sort.dir : undefined}
        onSort={dir => sortOnce(column, dir)}
      />
    </th>
  );
  /** Sem locais na obra (ou enquanto carregam), o funil não teria o que filtrar: o cabeçalho diz por quê. */
  const localHeader = () =>
    localOptions.length ? (
      header('local', 'Local', 'px-2 py-1.5')
    ) : (
      <th key="local" scope="col" className="relative overflow-hidden px-2 py-1.5" title={localHint}>
        {resizeHandle('local', 'Local')}
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate">Local</span>
          <Info aria-hidden size={12} className="shrink-0 text-slate-400" />
          <span className="sr-only">{localHint}</span>
        </span>
      </th>
    );

  const teamCreated = (name: string, company: string) =>
    toast({
      title: `Equipe “${name}” criada em ${company}.`,
      description: `Capacidade inicial de ${NEW_TEAM_CAPACITY} atividades por semana, ajustável nas configurações da obra.`,
      tone: 'success',
    });
  /** Equipe existente da empresa é só alocada; nome novo entra no cadastro daquela empresa antes. */
  const assignTeam = async (row: WeeklyCommitment, name: string) => {
    const company = companyOf(row);
    const existing = teamsOfCompany(company).find(t => textKey(t.name) === textKey(name));
    if (existing) return save(row, { teamId: existing.id, supplier: row.supplier || existing.company });
    if (!company) {
      setError('Escolha a empresa da linha antes de criar uma equipe.');
      toast({ title: 'Escolha a empresa da linha antes de criar uma equipe.', tone: 'info' });
      return;
    }
    return enqueue(row.id, async () => {
      const teamId = await execute({ type: 'create_team', workId, company, name: name.trim(), weeklyCapacity: NEW_TEAM_CAPACITY });
      await execute({
        type: 'update_commitment',
        commitmentId: row.id,
        name: row.name,
        supplier: row.supplier || company,
        teamId,
        weekStart: row.weekStart,
        startDate: row.startDate,
        endDate: row.endDate,
      });
      // Desfazer tira a equipe da linha; a equipe criada fica no cadastro.
      pushUndo(`equipe de ${quote(row.name)}`, () => run(undoUpdateCommand(row), row.id));
      teamCreated(name.trim(), company);
      return teamId;
    });
  };
  /** Trocar a empresa desfaz a equipe de outra empresa: a equipe pertence a uma empresa só. */
  const assignCompany = (row: WeeklyCommitment, company: string) => {
    const team = teamOf(row);
    return save(row, { supplier: company, teamId: team && textKey(team.company) !== textKey(company) ? undefined : row.teamId });
  };
  /** A marca "aguarda causa" e o rascunho da justificativa só saem depois que o servidor gravou: se a
   * gravação falhar, a linha continua marcada em vez de voltar calada ao Status anterior. */
  const settledAll = (ids: string[]) => {
    const gone = new Set(ids);
    setAwaitingCause(current => current.filter(id => !gone.has(id)));
    setDrafts(current =>
      ids.some(id => id in current) ? Object.fromEntries(Object.entries(current).filter(([id]) => !gone.has(id))) : current,
    );
  };
  const settled = (row: WeeklyCommitment) => settledAll([row.id]);
  /** A justificativa que vai junto do apontamento: a gravada ou a escrita antes do Status. */
  const justificationOf = (row: WeeklyCommitment) => row.justification ?? drafts[row.id];
  const setStatus = async (row: WeeklyCommitment, value: string) => {
    // A opção em branco é o mesmo "Limpar" da coluna Apontamento: lá no fim da linha o planejador não o
    // achava, e procurava o vazio na própria lista do Status (pedido da obra, 16/11/2026).
    if (value === '') return clearFulfillment(row);
    if (value === 'Sim') {
      // Sim já gravado: desistir do Não pendente não precisa de ida ao servidor.
      if (row.fulfilled === true) return settled(row);
      if (await run({ type: 'record_fulfillment', commitmentId: row.id, fulfilled: true, justification: justificationOf(row) }, row.id)) {
        settled(row);
        pushUndo(fulfillmentLabel([row]), () => run(undoFulfillmentCommand([row]), row.id));
      }
      return;
    }
    if (value === 'Não' && row.fulfilled !== false) setAwaitingCause(ids => (ids.includes(row.id) ? ids : [...ids, row.id]));
  };
  const setCause = async (row: WeeklyCommitment, cause: string) => {
    if (!cause) return;
    if (
      await run({ type: 'record_fulfillment', commitmentId: row.id, fulfilled: false, cause, justification: justificationOf(row) }, row.id)
    ) {
      settled(row);
      pushUndo(fulfillmentLabel([row]), () => run(undoFulfillmentCommand([row]), row.id));
    }
  };
  const saveJustification = (row: WeeklyCommitment, justification: string) => {
    // Sem Status ainda, o texto fica na linha e sobe com o Sim ou com a causa.
    if (row.fulfilled === undefined) {
      setDrafts(current =>
        justification.trim()
          ? { ...current, [row.id]: justification }
          : Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)),
      );
      return;
    }
    if (justification === (row.justification ?? '')) return;
    return run(
      { type: 'record_fulfillment', commitmentId: row.id, fulfilled: row.fulfilled, cause: row.cause, justification },
      row.id,
    ).then(ok => {
      if (ok) pushUndo(`justificativa de ${quote(row.name)}`, () => run(undoFulfillmentCommand([row]), row.id));
      return ok;
    });
  };
  const toggleSelect = (row: WeeklyCommitment) =>
    setSelected(current => {
      const next = new Set(current);
      if (!next.delete(row.id)) next.add(row.id);
      return next;
    });
  /** Apontamento em lote (26/10/2026): barra de seleção e alça de arrastar mandam UM comando com N
   * linhas, uma ida só ao servidor, em vez de uma gravação por linha. */
  const recordMany = async (items: FulfillmentItem[], skipped: { count: number; why: string }) => {
    if (!items.length) {
      toast({
        title: skipped.count ? `Nenhuma linha recebeu o valor: ${skipped.why}.` : 'Nada a aplicar: as linhas já estão assim.',
        tone: 'info',
      });
      return false;
    }
    // O estado anterior das linhas, para o Desfazer: `filterRows` ainda é o de antes da gravação.
    const ids = new Set(items.map(item => item.commitmentId));
    const before = filterRows.filter(r => ids.has(r.id));
    const ok = await run({ type: 'record_fulfillments', items }, 'lote');
    if (ok) {
      settledAll(items.map(item => item.commitmentId));
      const entry = pushUndo(fulfillmentLabel(before), () => run(undoFulfillmentCommand(before), 'desfazer'));
      toast({
        title: `${items.length} ${items.length === 1 ? 'linha apontada' : 'linhas apontadas'}.`,
        description: skipped.count ? `${skipped.count} ${skipped.count === 1 ? 'ficou' : 'ficaram'} de fora: ${skipped.why}.` : undefined,
        tone: 'success',
        action: undoAction(entry),
      });
    }
    return ok;
  };
  const applyBulk = async (choice: BulkChoice) => {
    const { items, skipped } = bulkFulfillmentItems(selectedRows, choice);
    if (await recordMany(items, { count: skipped, why: choice.status === 'Não' ? 'Não sem causa' : 'sem Status' })) setSelected(new Set());
  };
  /** A alça copia a célula de origem nas linhas por onde passou, como no Sheets, respeitando as regras
   * da planilha: Não precisa de causa (sem ela, a linha fica aguardando a causa, como no clique); a causa
   * só entra em linha com Não; a justificativa em linha sem Status fica como rascunho. */
  const fill = (column: FillColumn, sourceId: string, targetIds: string[]) => {
    const byId = new Map(filterRows.map(r => [r.id, r]));
    const source = byId.get(sourceId);
    if (!source) return;
    const targets = targetIds.flatMap(id => byId.get(id) ?? []);
    if (column === 'local') return void fillLocal(source, targets);
    const items: FulfillmentItem[] = [];
    const pendingNo: string[] = [];
    const draftFor: Record<string, string> = {};
    let skipped = 0;
    let why = '';
    if (column === 'status') {
      const status = statusOf(source);
      if (!status) return void toast({ title: 'A linha de origem está sem Status.', tone: 'info' });
      for (const t of targets) {
        if (status === 'Sim') items.push({ commitmentId: t.id, fulfilled: true, justification: justificationOf(t) });
        else if (t.cause ?? source.cause)
          items.push({ commitmentId: t.id, fulfilled: false, cause: t.cause ?? source.cause, justification: justificationOf(t) });
        else pendingNo.push(t.id);
      }
    } else if (column === 'causas') {
      if (!source.cause) return void toast({ title: 'A linha de origem está sem causa.', tone: 'info' });
      why = 'sem Não';
      for (const t of targets) {
        if (statusOf(t) === 'Não')
          items.push({ commitmentId: t.id, fulfilled: false, cause: source.cause, justification: justificationOf(t) });
        else skipped++;
      }
    } else {
      const text = justificationOf(source) ?? '';
      for (const t of targets) {
        if (t.fulfilled === undefined) draftFor[t.id] = text;
        else if ((t.justification ?? '') !== text)
          items.push({ commitmentId: t.id, fulfilled: t.fulfilled, cause: t.cause, justification: text });
      }
    }
    if (pendingNo.length) setAwaitingCause(ids => [...ids, ...pendingNo.filter(id => !ids.includes(id))]);
    if (Object.keys(draftFor).length) setDrafts(current => ({ ...current, ...draftFor }));
    // Só marcas locais (Não aguardando causa, rascunhos): nada a gravar ainda.
    if (!items.length && (pendingNo.length || Object.keys(draftFor).length)) return;
    void recordMany(items, { count: skipped, why });
  };
  /** A alça na célula Local (05/11/2026) copia o local da origem nas linhas por onde passou. Não há comando de
   * lote para células de linha: vai um `update_commitment` por linha, na fila, e a tela já mostra o local de
   * cada uma antes do servidor. Um Desfazer só devolve o local anterior de todas. */
  const fillLocal = async (source: WeeklyCommitment, targets: WeeklyCommitment[]) => {
    const { localId, changes, skipped } = localFill(source, targets, knownLocals, editableRow);
    const out = skipped ? `${skipped} ${skipped === 1 ? 'ficou' : 'ficaram'} de fora: semana só para apontamento.` : undefined;
    if (!changes.length) {
      toast({
        title: skipped ? 'Nenhuma linha recebeu o local.' : 'Nada a aplicar: as linhas já estão com este local.',
        description: out,
        tone: 'info',
      });
      return;
    }
    const results = await Promise.all(changes.map(row => run(localCommand(row, localId), row.id)));
    const done = changes.filter((_, i) => results[i]);
    if (!done.length) return;
    const name = workLocals.nameOf(localId ?? undefined);
    const label = done.length === 1 ? `local de ${quote(done[0].name)}` : `local de ${done.length} linhas`;
    const entry = pushUndo(label, async () => (await Promise.all(done.map(row => run(undoUpdateCommand(row), row.id)))).every(Boolean));
    toast({
      title: localId
        ? `${done.length} ${done.length === 1 ? 'linha passou' : 'linhas passaram'} para o local ${quote(name)}.`
        : `${done.length} ${done.length === 1 ? 'linha ficou' : 'linhas ficaram'} sem local.`,
      description: out,
      tone: 'success',
      action: undoAction(entry),
    });
  };
  /** Sim marcado por engano não tinha volta: o Status só trocava para Não (pedido da obra, 11/10/2026).
   * O Não ainda pendente só sai da marca local; o apontamento gravado vai ao servidor.
   * Sem janela de confirmação desde 23/12/2026 (aprovado): o aviso traz o Desfazer, que regrava o Status, a causa
   * e a justificativa como estavam. Quem e quando apontou passam a ser os de quem desfez, como em todo Desfazer
   * de apontamento; o registro original continua no histórico de comandos. A pergunta só ficou para a linha cujo
   * Desfazer o servidor recusaria (`clearIsUndoable`). */
  const clearFulfillment = async (row: WeeklyCommitment) => {
    if (row.fulfilled === undefined) return settled(row);
    if (clearing.current.has(row.id)) return;
    const undoable = clearIsUndoable(row);
    if (
      !undoable &&
      !(await confirm({
        title: `Limpar o apontamento de “${row.name}”?`,
        description:
          'O Sim/Não, a causa e a justificativa saem; a linha continua. Este Não está sem causa da lista, e o Desfazer não consegue devolvê-lo.',
        confirmLabel: 'Limpar',
      }))
    )
      return;
    clearing.current.add(row.id);
    try {
      if (!(await run({ type: 'clear_fulfillment', commitmentId: row.id }, row.id))) return;
      settled(row);
      const entry = undoable
        ? pushUndo(`limpeza do apontamento de ${quote(row.name)}`, () => run(undoFulfillmentCommand([row]), row.id))
        : undefined;
      toast({
        title: 'Apontamento limpo.',
        description: `“${row.name}” voltou a ficar sem Status.`,
        tone: 'success',
        action: entry && undoAction(entry),
      });
    } finally {
      clearing.current.delete(row.id);
    }
  };
  /** Grava a ordem da semana como a tela vai mostrar (`ids`): arrastar, mover pelo teclado ou "Salvar esta
   * ordem" (30/10/2026). A tela muda na hora, sem esperar o servidor; o Desfazer devolve a ordem de antes. */
  const saveOrder = async (ids: string[], label: string, key: string) => {
    const before = orderIds;
    if (sameIds(ids, before) && !session) return;
    const target = week;
    setSort(undefined);
    setPinned({ week, ids, session: false, sig: orderSig });
    const ok = await run({ type: 'reorder_commitments', workId, weekStart: target, ids }, key);
    if (ok) pushUndo(label, () => run({ type: 'reorder_commitments', workId, weekStart: target, ids: before }, key));
    return ok;
  };
  /** Leva a linha para logo acima (`before`) ou logo abaixo (`after`) de outra, na ordem da tela. */
  const moveRow = (rowId: string, targetId: string, edge: 'before' | 'after') => {
    const row = weekRows.find(r => r.id === rowId);
    if (!row || rowId === targetId) return;
    const rest = orderIds.filter(id => id !== rowId);
    const beforeId = edge === 'before' ? targetId : rest[rest.indexOf(targetId) + 1];
    return saveOrder(placeBefore(orderIds, rowId, beforeId), `movimento de ${quote(row.name)}`, rowId);
  };
  /** Uma posição para cima ou para baixo entre as linhas visíveis (com filtro, pula as escondidas). */
  const moveBy = (row: WeeklyCommitment, delta: -1 | 1) => {
    const index = rows.findIndex(r => r.id === row.id);
    const target = index < 0 ? undefined : rows[index + delta];
    if (!target) return;
    refocus.current = row.id;
    return moveRow(row.id, target.id, delta < 0 ? 'before' : 'after');
  };
  const dropEdge = (event: DragEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after';
  };
  const isRowDrag = (event: DragEvent<HTMLElement>) => !!dragging.current && event.dataTransfer.types.includes(ROW_DRAG);
  const dragEnd = () => {
    dragging.current = '';
    setDropAt('');
  };
  const dragStart = (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => {
    dragging.current = row.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(ROW_DRAG, row.id);
    // A imagem do arrasto é a linha inteira, não só a alça.
    const line = event.currentTarget.closest('tr');
    if (line) event.dataTransfer.setDragImage(line, 16, line.offsetHeight / 2);
  };
  const dragOver = (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => {
    if (!isRowDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropAt(row.id === dragging.current ? '' : `${row.id}:${dropEdge(event)}`);
  };
  const drop = (row: WeeklyCommitment, event: DragEvent<HTMLElement>) => {
    if (!isRowDrag(event)) return;
    event.preventDefault();
    const moving = dragging.current;
    dragEnd();
    void moveRow(moving, row.id, dropEdge(event));
  };
  useEffect(() => {
    if (!refocus.current) return;
    const id = refocus.current;
    refocus.current = '';
    document.querySelector<HTMLElement>(`[data-row-id="${id}"] [data-row-grip]`)?.focus();
  });
  /** Menu do botão direito na linha (22/12/2026, modelo "Menu do botão direito", aprovado): cada item chama a mesma
   * ação do botão, da lista ou do atalho de hoje, com a mesma confirmação e a mesma condição (regras 5 e 6, em
   * `row-menu.ts`). Numa linha marcada, com outras marcadas, o menu vale para as marcadas, pelo caminho da barra
   * (regra 7). Num campo de texto da linha, Recortar, Copiar e Colar do campo vêm no topo (regra 4). */
  const openRowMenu = (row: WeeklyCommitment, event: ReactMouseEvent<HTMLElement>) => {
    const line = event.currentTarget;
    // As listas de Empresa e Equipe abrem num portal, e o evento do React sobe até a linha: lá vale o menu do campo.
    if (!(event.target instanceof Node) || !line.contains(event.target)) return;
    const markedIds = selectedRows.map(r => r.id);
    contextMenu.open(event, () => (rowMenuScope(row.id, markedIds) === 'selection' ? selectionSpec() : rowSpec(row, line)), {
      fields: 'clipboard',
    });
  };
  const rowSpec = (row: WeeklyCommitment, line: HTMLElement) => {
    const scope = scopeOf(row);
    const status = statusOf(row);
    const company = companyOf(row);
    const arrange = arrangeIn(scope);
    // Subir e descer andam entre as linhas visíveis da semana analisada, como as setas da alça (`moveBy`).
    const index = rows.findIndex(r => r.id === row.id);
    const state: RowMenuState = {
      name: row.name,
      company,
      status,
      nextWeek: weekNumber(addDays(row.weekStart, 7)),
      viewer,
      readOnly: readOnlyIn(scope),
      arrange,
      canMoveUp: arrange && index > 0,
      canMoveDown: arrange && index >= 0 && index < rows.length - 1,
      selected: !viewer && selected.has(row.id),
      followUp: followUpOf(row, status, canCarryRow(row), !!around, developer, viewer),
      carried: alreadyCarried(row),
    };
    return rowMenu(
      state,
      {
        markYes: () => void actions.setStatus(row, 'Sim'),
        // Como escolher Não na lista Status: a linha passa a aguardar a causa, e a lista de Causas dela já abre.
        markNo: () => {
          flushSync(() => void actions.setStatus(row, 'Não'));
          openList(line.querySelector<HTMLSelectElement>('select[data-col="causas"]'));
        },
        clear: () => void actions.clearFulfillment(row),
        carry: () => void actions.carry(row),
        restriction: () => void actions.openPendency(row),
        insertAbove: () => void actions.insertAbove(row),
        moveUp: () => void actions.moveBy(row, -1),
        moveDown: () => void actions.moveBy(row, 1),
        toggleSelect: () => void actions.toggleSelect(row),
        remove: () => void actions.remove(row),
      },
      claudiaMenuItem('Perguntar à Claudia sobre esta atividade', rowClaudiaQuestion(row.name, company, weekNumber(row.weekStart))),
    );
  };
  /** As linhas marcadas: o que a barra faz, com as travas dela (gravando, nada a gravar, quantas se excluem). */
  const selectionSpec = () =>
    selectionMenu(
      {
        count: selectedRows.length,
        deletable: selectedRows.filter(editableRow).length,
        carriable: carrySelection.targets.length,
        carryWeek: carryWeekOf(carrySelection.targets),
        busy: busy === 'lote' || removingMany || carryingMany,
        allYes: selectedRows.every(r => statusOf(r) === 'Sim'),
        allNo: selectedRows.every(r => statusOf(r) === 'Não'),
        yesWrites: bulkFulfillmentItems(selectedRows, BULK_YES).items.length > 0,
      },
      {
        markYes: () => void applyBulk(BULK_YES),
        markNo: () => bulkBar.current?.chooseNo(),
        carry: () => void carryMany(selectedRows),
        clearSelection: () => setSelected(new Set()),
        remove: () => void removeMany(selectedRows),
      },
    );
  const actions = useLiveActions<RowActions>({
    assignCompany,
    moveWeek,
    saveStart,
    saveEnd: (row, endDate) => save(row, { endDate }),
    saveName: (row, name) => save(row, { name }),
    assignTeam,
    saveLocal,
    setStatus,
    setCause,
    saveJustification,
    carry,
    openPendency: row => setPendencyFor(row.id),
    remove: removeRow,
    clearFulfillment,
    toggleSelect,
    fill,
    insertAbove: row => setInserting({ week, beforeId: row.id }),
    moveBy,
    dragStart,
    dragOver,
    drop,
    dragEnd,
    contextMenu: openRowMenu,
  });
  /** Resolve `true` só com a linha criada: é o sinal para a linha em branco limpar o rascunho. Com
   * `beforeId`, a linha entra logo acima dela, e a ordem da tela fica salva (inserir no meio, 30/10/2026). */
  const createRow = (draft: Draft, beforeId?: string) =>
    enqueue(beforeId ? 'inserir' : 'nova', async () => {
      const company = draft.supplier.trim();
      let teamId: string | undefined;
      let created = '';
      if (draft.teamName.trim() && company) {
        teamId = teamsOfCompany(company).find(t => textKey(t.name) === textKey(draft.teamName))?.id;
        if (!teamId) {
          teamId = await execute({
            type: 'create_team',
            workId,
            company,
            name: draft.teamName.trim(),
            weeklyCapacity: NEW_TEAM_CAPACITY,
          });
          created = draft.teamName.trim();
        }
      }
      if (beforeId) {
        // A ordem que vai junto é a da tela; a partir daqui ela é a salva, e o funil deixa de valer.
        setSort(undefined);
        setPinned(current => (current.session ? { ...current, session: false } : current));
      }
      const id = await execute({
        type: 'create_commitment',
        workId,
        name: draft.name.trim(),
        weekStart: week,
        responsibleId: actor.id,
        supplier: company,
        teamId: teamId ?? null,
        startDate: draft.startDate || undefined,
        endDate: draft.endDate || undefined,
        ...(draft.localId && { localId: draft.localId }),
        ...(beforeId && { beforeId, order: orderIds }),
      });
      pushUndo(`${beforeId ? 'linha inserida' : 'nova linha'} ${quote(draft.name.trim())}`, () =>
        run({ type: 'delete_commitment', commitmentId: id }, id),
      );
      if (created) teamCreated(created, company);
      return id;
    });
  /** "Levar para a semana N" do painel NCs da FVS (09/12/2026): uma linha por NC, na mesma fila de gravação, com um
   * "Desfazer" só para o lote. A empresa já vem na grafia do cadastro da obra e a equipe, quando o painel a pediu;
   * o servidor recusa a mesma NC duas vezes na mesma semana. Se uma gravação falhar, as anteriores ficam. */
  const registeredNames = useMemo(() => registeredCompanies(teams), [teams]);
  const ncCreateHint = viewer
    ? 'Leitor não altera a planilha.'
    : readOnly
      ? 'Semana encerrada: só administradores incluem linhas. Escolha outra semana no seletor.'
      : '';
  const createFromNcs = async (drafts: NcCommitmentDraft[]) => {
    const ids = await enqueue('ncs-fvs', async () => {
      const created: string[] = [];
      for (const draft of drafts) {
        created.push(
          await execute({
            type: 'create_commitment',
            workId,
            name: draft.name,
            weekStart: week,
            responsibleId: actor.id,
            supplier: draft.supplier,
            teamId: draft.teamId,
            startDate: draft.startDate,
            endDate: draft.endDate,
            ...(draft.localId && { localId: draft.localId }),
            fvsNcId: draft.fvsNcId,
          }),
        );
      }
      return created;
    });
    if (!ids) return false;
    const label = `${ids.length} NC${ids.length === 1 ? '' : 's'} da FVS levada${ids.length === 1 ? '' : 's'} para a semana ${weekNumber(week)}`;
    pushUndo(label, async () => {
      for (const id of ids) if (!(await run({ type: 'delete_commitment', commitmentId: id }, id))) return false;
      return true;
    });
    toast({ title: `${label}.`, tone: 'info' });
    return true;
  };

  // Levar para a próxima só mexe na semana seguinte, e é ela que o servidor confere: a linha de
  // uma semana encerrada pode ser levada por quem não é admin, desde que a próxima esteja aberta.
  const canCarryRow = (row: WeeklyCommitment) => !viewer && canEditWeek(addDays(row.weekStart, 7), planning.today, actor.role);
  /** O que tira a linha marcada do "Levar N" da barra (`carryBlockOf`); `undefined` = vai. */
  const carryBlock = (row: WeeklyCommitment) => carryBlockOf(row, canCarryRow(row), !!around, alreadyCarried(row));
  // Das marcadas, as que o "Levar N" leva e as que ficam: é o que o botão da barra mostra antes do clique.
  const carrySelection = carryPlan(selectedRows, carryBlock);
  // Tour "Como usar": cada botão da coluna Apontamento leva a marca na primeira linha da tela que o tem,
  // para o valor do `data-tour` não se repetir.
  const firstWith = (button: keyof FollowUp) =>
    [...previousShown, ...rows, ...nextShown].find(
      row => followUpOf(row, statusOf(row), canCarryRow(row), !!around, developer, viewer)[button],
    )?.id;
  const tourRows = { carry: firstWith('carry'), restriction: firstWith('restriction'), clear: firstWith('clear') };
  /** Tudo o que uma linha precisa, em valores simples: a linha memorizada compara por valor e só
   * redesenha a que mudou (um Status numa semana de 120 linhas redesenhava todas, 11/10/2026). */
  const rowProps = (row: WeeklyCommitment, index: number, scope: WeekScope = 'analisada'): RowProps => {
    const company = companyOf(row);
    return {
      row,
      line: scope === 'analisada' ? String(index + 1) : `${index + 1} da semana ${weekNumber(row.weekStart)}`,
      saving: busy === row.id,
      selected: !viewer && selected.has(row.id),
      draftJustification: drafts[row.id] ?? '',
      status: statusOf(row),
      company,
      teamName: teamOf(row)?.name ?? '',
      teamOptions: teamNamesOf(company),
      local: localOf(row),
      fvsNc: row.fvsNcId ? fvsNcLinkLabel(row.fvsNcId, fvsNcs.response) : null,
      locals: localOptions,
      localHint,
      companies,
      weekOptions: weekChoices,
      deferWeeks,
      nextWeek: weekNumber(addDays(row.weekStart, 7)),
      canCarry: canCarryRow(row),
      carried: alreadyCarried(row),
      carryAny: !!around,
      muted: scope === 'anterior',
      developer,
      viewer,
      readOnly: readOnlyIn(scope),
      arrange: arrangeIn(scope),
      first: index === 0,
      last: index === rows.length - 1,
      dropEdge: scope === 'analisada' && dropAt.startsWith(`${row.id}:`) ? (dropAt.endsWith(':before') ? 'before' : 'after') : '',
      tour: {
        cells: scope === 'analisada' && index === 0,
        carry: tourRows.carry === row.id,
        restriction: tourRows.restriction === row.id,
        clear: tourRows.clear === row.id,
      },
      actions,
    };
  };
  /** As faixas das semanas vizinhas: a anterior em cima, a próxima embaixo, a analisada no meio. */
  const neighborSections = around
    ? {
        previous: around.previous
          ? { scope: 'anterior' as const, start: around.previous, rows: previousShown, total: previousRows.length }
          : undefined,
        next: { scope: 'proxima' as const, start: around.next, rows: nextShown, total: nextRows.length },
      }
    : undefined;
  const band = (scope: WeekScope, start: string, shown: number, total: number) => ({
    scope,
    label: `Semana ${weekNumber(start)} · ${dayMonth(start)} a ${dayMonth(addDays(start, 5))}`,
    stats: scope === 'anterior' ? previousStats : scope === 'proxima' ? nextStats : stats,
    shown,
    total,
    note:
      scope === 'anterior'
        ? 'Só apontamento e "Levar p/ próxima". Para editar as linhas, escolha esta semana no seletor.'
        : scope === 'proxima' && nextReadOnly && !viewer
          ? 'Semana encerrada: só apontamento.'
          : undefined,
  });
  const sheetLabel = `Planilha da semana ${weekNumber(week)}`;
  /** A linha acima da qual a linha em branco está aberta ('' quando nenhuma). Fecha só a dela: sair de
   * uma inserida para abrir outra não pode fechar a nova. */
  const insertingAbove = !readOnly && inserting?.week === week ? inserting.beforeId : '';
  const insertFor = (row: WeeklyCommitment) => ({
    above: row.name,
    onClose: () => setInserting(current => (current?.beforeId === row.id ? undefined : current)),
  });
  const emptyState =
    weekRows.length === 0 ? (
      <Empty>Semana em branco. Escreva a primeira atividade na linha de nova atividade.</Empty>
    ) : rows.length === 0 ? (
      <Empty>Nenhuma linha com esses filtros.</Empty>
    ) : null;

  return (
    <>
      <TabHeader
        workId={workId}
        section="curto-prazo"
        helpTitle="Como funciona: curto prazo"
        description="A planilha da semana: empresa, equipe, período, cumprimento (Sim/Não) e causa do não cumprimento."
        help={
          <>
            <p>
              A planilha é a mesma que a equipe já preenche: empresa, semana, início, término, atividade, local e equipe, todos editáveis na
              célula. Escreva a atividade na última linha e a linha existe; local e equipe são opcionais.
            </p>
            <p>
              O local vem da lista de locais da obra do longo prazo (Linha de Balanço → Locais da obra) e serve para separar as linhas por
              local no PDF. &quot;Levar&quot; leva o local junto, e o Desfazer devolve o local anterior.
            </p>
            <p>
              Para excluir uma linha, use o ✕ da coluna &quot;Ações&quot;, que fica sempre à vista no fim da linha; para excluir várias,
              marque as caixas e use &quot;Excluir&quot; na barra de linhas marcadas. O Desfazer devolve as linhas ao lugar.
            </p>
            <p>
              Para pôr uma linha no meio, use &quot;Inserir linha acima&quot; no fim da linha de baixo. Para mudar a ordem, arraste a linha
              pela alça ⠿ do começo (no celular, pelas setas do cartão). A ordem fica salva para todos que abrem a planilha.
            </p>
            <p>
              O calendário de SEG a SÁB é a única coisa que se marca sozinha, a partir de Início e Término. Trocar a semana de uma linha
              move o período inteiro, conservando o dia da semana.
            </p>
            <p>
              Ao encerrar a semana, registre Sim ou Não em cada linha. O Não só é gravado depois que a causa é escolhida na lista: é dela
              que saem o PPC e o Pareto. Do não cumprido, leve a linha para a próxima semana
              {developer ? ' ou gere uma restrição no longo prazo' : ''}; a linha original fica como registro do que aconteceu. Para levar
              várias de uma vez, marque as caixas e use "Levar N" na barra de linhas marcadas: um Desfazer só devolve o lote. Marcou por
              engano? Escolha a opção em branco do Status (ou tecle Delete na célula) ou use "Limpar": a linha volta a ficar sem Status, e o
              aviso traz o Desfazer.
            </p>
            <p>
              A semana fica aberta até a terça-feira seguinte. Depois disso ela é encerrada: incluir, editar ou excluir linhas, só
              administradores. Realizado, causa e justificativa podem ser lançados ou corrigidos a qualquer momento.
            </p>
            <p>
              "Semanas vizinhas" mostra a semana anterior acima e a próxima abaixo, na mesma planilha e com os mesmos filtros: filtre a
              Empresa para planejar um empreiteiro de cada vez. Da anterior, aponte o que faltar e leve para a semana analisada o que não
              foi feito ou continua; da analisada, leve para a próxima. Nessa visão qualquer linha pode ser levada, não só a do Não.
            </p>
            <p>
              A semana 1 vem das configurações da obra; sem ela, é a primeira semana com linha na planilha. O número de cada semana é
              contado a partir daí. A semana escolhida em "Semana analisada" fica no endereço da página: recarregar mantém a semana, e o
              link aberto por outra pessoa cai na mesma semana.
            </p>
          </>
        }
      >
        <SectionNav workId={workId} section="planilha" />
      </TabHeader>
      {printing && (
        <PrintDialog
          workId={workId}
          week={week}
          kind={printing}
          companies={distinctValues(weekRows, companyOf)}
          initialSelected={filters.empresa}
          rows={weekRows.map(row => ({ company: companyOf(row), local: localOf(row) }))}
          locals={localOptions}
          initialLocals={localSelectionFromFilter(filters.local, localOptions)}
          onClose={() => setPrinting(undefined)}
        />
      )}
      <FvsNcsPanel
        open={ncsOpen}
        onClose={() => setNcsOpen(false)}
        state={fvsNcs}
        week={week}
        weekNumber={weekNumber}
        today={planning.today}
        registeredCompanies={registeredNames}
        settingsHref={workPath(workId, 'configuracoes')}
        teamsOfCompany={company => teamsOfCompany(company).map(t => ({ id: t.id, name: t.name }))}
        schedule={ncSchedule}
        createHint={ncCreateHint}
        onCreate={createFromNcs}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-600">
        <label data-tour="curto-semana" className="flex items-center gap-2">
          Semana analisada
          <select className="field max-w-60 py-1.5" value={week} onChange={e => pickWeek(e.target.value)}>
            {weekPickerOptions}
          </select>
        </label>
        <span data-tour="curto-semana-atual">
          Semana atual: <span className="tabular-nums text-slate-900">{weekNumber(currentWeek)}</span>
          <Link className="text-link ml-2 font-normal" href={workPath(workId, 'configuracoes')}>
            {weekOneStart ? 'alterar semana 1' : 'definir semana 1'}
          </Link>
        </span>
        <span data-tour="curto-ppc">
          PPC: <span className="tabular-nums text-slate-900">{stats.planned ? `${Math.round(stats.percent)}%` : '—'}</span>
          {stats.pending > 0 && <span className="ml-1 font-normal text-slate-400">({stats.pending} sem status)</span>}
          {officeInWeek > 0 && (
            <span
              className="ml-1 font-normal text-slate-400"
              title={`As linhas da ${PPC_EXCLUDED_COMPANY} são das equipes de escritório e não entram no PPC (nem nos dashboards e no relatório semanal).`}
            >
              (sem {PPC_EXCLUDED_COMPANY})
            </span>
          )}
        </span>
        {/* A gravação segue por trás; a planilha não trava. O aviso só diz que ainda há algo subindo. */}
        {busy && (
          <span className="font-normal text-amber-700" role="status">
            Gravando…
          </span>
        )}
        {!viewer && (
          <button
            type="button"
            data-tour="curto-desfazer"
            className="button-ghost px-2 py-1 text-xs"
            disabled={!undos.length || !!busy}
            aria-keyshortcuts="Control+Z Meta+Z"
            title={undos.length ? `Desfazer: ${undos[undos.length - 1].label} (Ctrl+Z)` : 'Nada para desfazer nesta sessão'}
            onClick={undoLast}
          >
            <Undo2 size={14} aria-hidden />
            Desfazer{undos.length > 1 ? ` (${undos.length})` : ''}
          </button>
        )}
        <label
          data-tour="curto-vizinhas"
          className="flex items-center gap-1.5"
          title="Mostra a semana anterior e a próxima na mesma planilha"
        >
          <input type="checkbox" className="accent-primary" checked={neighbors} onChange={e => setNeighbors(e.target.checked)} />
          Semanas vizinhas
        </label>
        {/* NCs da FVS (09/12/2026): abre o painel à direita com as não conformidades abertas, por empreiteiro. */}
        <button
          type="button"
          className={`button-ghost px-2 py-1 text-xs ${ncsOpen ? 'border-primary-ring bg-primary-soft text-primary-ink' : ''}`}
          aria-pressed={ncsOpen}
          title="As não conformidades abertas na FVS desta obra, por empreiteiro, para levar à semana"
          onClick={() => setNcsOpen(!ncsOpen)}
        >
          <ClipboardList size={14} aria-hidden />
          NCs da FVS{openNcCount ? ` (${openNcCount})` : ''}
        </button>
        <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {/* O `HelpNote` é comum às telas: a marca do tour fica num invólucro daqui. */}
          <span data-tour="curto-como-preencher" className="inline-flex">
            <HelpNote title="Como preencher a planilha" label="Como preencher" align="end">
              <p>
                Empresa e Equipe: escolha na lista ou digite um nome novo. Equipe nova entra no cadastro da empresa da linha, com capacidade
                de {NEW_TEAM_CAPACITY} atividades por semana, ajustável nas configurações.
              </p>
              <p>
                Local (opcional): escolha um dos locais da obra; a alça no canto da célula copia o local para as linhas vizinhas.{' '}
                {localHint === LOCALS_HINT
                  ? `A obra ainda não tem locais: ${LOCALS_HINT.charAt(0).toLowerCase()}${LOCALS_HINT.slice(1)}.`
                  : ''}
              </p>
              <p>
                Os dias de SEG a SÁB se marcam a partir de Início e Término. No celular, os filtros de coluna ficam só na tabela de telas
                largas.
              </p>
            </HelpNote>
          </span>
          <Link data-tour="curto-recursos" className="text-link" href={workPath(workId, 'configuracoes')}>
            {viewer ? 'Consultar recursos' : 'Gerenciar empreiteiros e equipes'}
          </Link>
          {/* PDFs no formato da planilha da obra: antes, a janela de empreiteiros e ordem; depois, uma aba
            própria já no diálogo de impressão ("Salvar como PDF"), com o nome "PCP-<código> - Semana N". */}
          <button data-tour="curto-pdf-planejamento" type="button" className="button-secondary" onClick={() => setPrinting('planejamento')}>
            PDF do planejamento
          </button>
          <button data-tour="curto-pdf-fechamento" type="button" className="button-secondary" onClick={() => setPrinting('fechamento')}>
            PDF do fechamento
          </button>
          {wide && (
            <button
              data-tour="curto-ajustar"
              type="button"
              className="text-link"
              title={
                columnWidths.manual
                  ? 'Esquece as larguras que você escolheu: as colunas voltam a caber na tela e a acompanhar o tamanho dela'
                  : 'As colunas já acompanham a largura da tela'
              }
              onClick={columnWidths.fit}
            >
              Ajustar à tela
            </button>
          )}
        </span>
      </div>

      {locked && !viewer && (
        <div data-tour="curto-semana-encerrada" className="mt-3">
          <Callout tone={readOnly ? 'warning' : 'info'} role="status">
            {readOnly
              ? `Semana encerrada em ${formatDate(weekLockLastDay(week))}: Realizado, causa e justificativa continuam abertos; incluir, editar ou excluir linhas, só administradores.`
              : `Semana encerrada em ${formatDate(weekLockLastDay(week))}: você está alterando como administrador.`}
          </Callout>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        </div>
      )}
      {waiting > 0 && (
        <div className="mt-3">
          <Callout tone="warning" role="status">
            {waiting === 1 ? '1 linha marcada como Não aguarda' : `${waiting} linhas marcadas como Não aguardam`} a causa. O Não só é
            gravado depois que a causa é escolhida.
          </Callout>
        </div>
      )}
      {selectedRows.length > 0 && (
        <div className="mt-3">
          <BulkBar
            ref={bulkBar}
            count={selectedRows.length}
            total={shownRows.length}
            rows={selectedRows}
            causes={NON_FULFILLMENT_CAUSES}
            busy={busy === 'lote' || removingMany || carryingMany}
            onApply={applyBulk}
            deletable={selectedRows.filter(editableRow).length}
            onDelete={() => void removeMany(selectedRows)}
            carriable={carrySelection.targets.length}
            carryTitle={carryHint(carrySelection.targets.length, carrySelection.out, carryWeekOf(carrySelection.targets))}
            onCarry={() => void carryMany(selectedRows)}
            onSelectAll={() => setSelected(new Set(shownRows.map(r => r.id)))}
            onClear={() => setSelected(new Set())}
          />
        </div>
      )}
      {filtered && (
        <div data-tour="curto-limpar-filtros" className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>
            Mostrando {rows.length} de {weekRows.length} linhas.
          </span>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setFilters({});
              sortOnce('', undefined);
            }}
          >
            Limpar filtros e classificação
          </button>
        </div>
      )}

      {weekRows.length > 1 && (
        <div data-tour="curto-ordem" className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>
            {unsaved
              ? `${sort ? 'Linhas classificadas pelo funil' : 'Linhas organizadas por empresa'} só nesta tela; marcar Status ou editar não as move. ${readOnly ? 'Recarregar volta à ordem salva.' : 'Arrastar ou inserir uma linha salva a ordem que está na tela.'}`
              : readOnly
                ? 'Linhas na ordem salva da semana.'
                : 'Linhas na ordem salva: arraste pela alça ⠿ para mudar. A nova entra embaixo, ou acima da linha escolhida em "Inserir linha acima".'}
          </span>
          {unsaved ? (
            <>
              {!readOnly && (
                <button type="button" className="text-link" onClick={() => void saveOrder(orderIds, 'ordem da semana', 'ordem')}>
                  Salvar esta ordem
                </button>
              )}
              <button type="button" className="text-link" onClick={() => sortOnce('', undefined)}>
                Voltar à ordem salva
              </button>
            </>
          ) : (
            !byCompanyNow && (
              <button
                type="button"
                className="text-link"
                onClick={() => setPinned({ week, ids: companyIds, session: true, sig: orderSig })}
              >
                Organizar por empresa
              </button>
            )
          )}
        </div>
      )}

      {/* O `data-tour` fica no invólucro das duas versões: no celular a tabela não tem área e o
        passo do tour pularia a planilha. Só uma das duas é desenhada (`useWideScreen`). */}
      <div data-tour="curto-commitments" className="mt-4">
        {wide ? (
          <div
            // Mede o painel na montagem e a cada mudança de largura: as colunas acompanham a tela.
            ref={observePanel}
            // `relative`: os ícones absolutos das células passam a ser cortados por este quadro em vez de
            // alargar a página inteira (ela chegava a 2.473 px numa tela de 1.366, 09/10/2026). A altura
            // limitada traz a barra de rolagem lateral para a vista, com o cabeçalho fixo no topo.
            className="panel custom-scrollbar relative max-h-[calc(100dvh-12rem)] overflow-auto"
            role="region"
            aria-label={sheetLabel}
            tabIndex={0}
          >
            {/* No ajuste automático a tabela vai até a borda do painel: o arredondamento das colunas (e os
              mínimos, quando somam menos que o painel) deixava uma fresta à direita da coluna de ações. */}
            <table
              className="table-fixed border-collapse text-left text-xs"
              style={{ width: tableWidth, minWidth: columnWidths.manual ? undefined : '100%' }}
            >
              <colgroup>
                {visibleColumns.map(column => (
                  <col key={column} style={{ width: columnWidths.widths[column] }} />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-20 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 shadow-[0_1px_0_rgb(226_232_240)]">
                <tr className="text-xs font-semibold normal-case tracking-normal text-slate-400">
                  <th colSpan={viewer ? 7 : 8} className="px-2 pt-1.5" />
                  {columns.map(({ day, date }) => (
                    <th key={day} scope="col" className="border-l border-slate-200 px-1 pt-1.5 text-center tabular-nums">
                      {/* Com as vizinhas, cada faixa traz o próprio período: a data do dia valeria só para a do meio. */}
                      {around ? '' : dayMonth(date)}
                    </th>
                  ))}
                  <th colSpan={showFollowUp ? 4 : 3} />
                  {showActions && <th className={`${ACTIONS_STICKY} bg-slate-50`} />}
                </tr>
                <tr data-tour="curto-colunas" className="border-b border-slate-200">
                  {!viewer && (
                    <th scope="col" data-tour="curto-marcar" className="px-1 py-1.5">
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={allShownSelected}
                        aria-label={allShownSelected ? 'Desmarcar todas as linhas' : 'Marcar todas as linhas visíveis'}
                        title={allShownSelected ? 'Desmarcar todas' : 'Marcar todas as linhas visíveis'}
                        onChange={() => setSelected(allShownSelected ? new Set() : new Set(shownRows.map(r => r.id)))}
                      />
                    </th>
                  )}
                  {header('empresa', 'Empresa', 'px-2 py-1.5')}
                  {header('semana', 'Semana', 'px-2 py-1.5')}
                  {header('inicio', 'Início', 'px-2 py-1.5')}
                  {header('termino', 'Término', 'px-2 py-1.5')}
                  {header('atividade', 'Atividade', 'px-2 py-1.5')}
                  {localHeader()}
                  {header('equipe', 'Equipe', 'px-2 py-1.5')}
                  {columns.map(({ day }) => header(`d${day}`, NAMES[day], 'border-l border-slate-200 px-1 py-1.5', 'center'))}
                  {header('status', 'Status', 'px-2 py-1.5')}
                  {header('causas', 'Causas', 'px-2 py-1.5')}
                  {header('justificativa', 'Justificativas', 'px-2 py-1.5')}
                  {showFollowUp && (
                    <th scope="col" className="relative overflow-hidden px-2 py-1.5">
                      {resizeHandle('seguimento', 'Apontamento')}
                      Apontamento
                    </th>
                  )}
                  {showActions && (
                    <th scope="col" className={`${ACTIONS_STICKY} bg-slate-50 px-1 py-1.5 text-center text-[10px]`}>
                      Ações<span className="sr-only">: inserir ou excluir linha</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {neighborSections?.previous && (
                  <>
                    <WeekBandRow
                      band={band(
                        'anterior',
                        neighborSections.previous.start,
                        neighborSections.previous.rows.length,
                        neighborSections.previous.total,
                      )}
                      span={visibleColumns.length}
                    />
                    {neighborSections.previous.rows.map((row, index) => (
                      <SheetRow key={row.id} {...rowProps(row, index, 'anterior')} showFollowUp={showFollowUp} showActions={showActions} />
                    ))}
                  </>
                )}
                {around && (
                  <WeekBandRow
                    band={band('analisada', week, rows.length, weekRows.length)}
                    span={visibleColumns.length}
                    tourId="curto-faixa-semana"
                  />
                )}
                {rows.map((row, index) => (
                  <Fragment key={row.id}>
                    {row.id === insertingAbove && (
                      <BlankRow
                        key="inserir"
                        week={week}
                        weekEnd={weekEnd}
                        weekNumber={weekNumber(week)}
                        companies={companies}
                        teamNames={teamNamesOf}
                        locals={localOptions}
                        localHint={localHint}
                        onCreate={draft => createRow(draft, row.id)}
                        insert={insertFor(row)}
                        trailingSpan={showFollowUp ? 10 : 9}
                      />
                    )}
                    <SheetRow key="linha" {...rowProps(row, index)} showFollowUp={showFollowUp} showActions={showActions} />
                  </Fragment>
                ))}
                {!readOnly && (
                  <BlankRow
                    week={week}
                    weekEnd={weekEnd}
                    weekNumber={weekNumber(week)}
                    companies={companies}
                    teamNames={teamNamesOf}
                    locals={localOptions}
                    localHint={localHint}
                    onCreate={createRow}
                    tourId="curto-linha-nova"
                    trailingSpan={showFollowUp ? 10 : 9}
                  />
                )}
                {neighborSections && (
                  <>
                    <WeekBandRow
                      band={band('proxima', neighborSections.next.start, neighborSections.next.rows.length, neighborSections.next.total)}
                      span={visibleColumns.length}
                    />
                    {neighborSections.next.rows.map((row, index) => (
                      <SheetRow key={row.id} {...rowProps(row, index, 'proxima')} showFollowUp={showFollowUp} showActions={showActions} />
                    ))}
                  </>
                )}
              </tbody>
            </table>
            {emptyState && !around && <div className="border-t border-slate-100 p-4">{emptyState}</div>}
          </div>
        ) : (
          /* No celular, uma linha é um cartão: a tabela larga só serviria para rolar de lado. A barra de
            seleção fica fixa no rodapé; o espaço embaixo evita que ela cubra o último cartão. */
          <div className={`space-y-3 ${selectedRows.length ? 'pb-40' : ''}`} role="region" aria-label={sheetLabel}>
            {neighborSections?.previous && (
              <>
                <WeekBandCard
                  band={band(
                    'anterior',
                    neighborSections.previous.start,
                    neighborSections.previous.rows.length,
                    neighborSections.previous.total,
                  )}
                />
                {neighborSections.previous.rows.map((row, index) => (
                  <SheetCard key={row.id} {...rowProps(row, index, 'anterior')} />
                ))}
              </>
            )}
            {around && <WeekBandCard band={band('analisada', week, rows.length, weekRows.length)} tourId="curto-faixa-semana" />}
            {rows.map((row, index) => (
              <Fragment key={row.id}>
                {row.id === insertingAbove && (
                  <BlankCard
                    key="inserir"
                    week={week}
                    weekEnd={weekEnd}
                    weekNumber={weekNumber(week)}
                    companies={companies}
                    teamNames={teamNamesOf}
                    locals={localOptions}
                    localHint={localHint}
                    onCreate={draft => createRow(draft, row.id)}
                    insert={insertFor(row)}
                  />
                )}
                <SheetCard key="linha" {...rowProps(row, index)} />
              </Fragment>
            ))}
            {!readOnly && (
              <BlankCard
                week={week}
                weekEnd={weekEnd}
                weekNumber={weekNumber(week)}
                companies={companies}
                teamNames={teamNamesOf}
                locals={localOptions}
                localHint={localHint}
                onCreate={createRow}
                tourId="curto-linha-nova"
              />
            )}
            {neighborSections && (
              <>
                <WeekBandCard
                  band={band('proxima', neighborSections.next.start, neighborSections.next.rows.length, neighborSections.next.total)}
                />
                {neighborSections.next.rows.map((row, index) => (
                  <SheetCard key={row.id} {...rowProps(row, index, 'proxima')} />
                ))}
              </>
            )}
            {emptyState && !around && <div className="rounded-xl border border-slate-200 bg-white p-4">{emptyState}</div>}
          </div>
        )}
      </div>

      {developer && pendencyRow && (
        <PendencyDialog
          row={pendencyRow}
          wagons={wagons}
          activities={activities}
          workId={workId}
          actorId={actor.id}
          weekLabel={weekNumber(pendencyRow.weekStart)}
          execute={execute}
          onClose={() => setPendencyFor('')}
        />
      )}
    </>
  );
}

/** Foca uma lista da linha e a abre, como o clique nela; o navegador que não abre por código deixa só o foco. */
function openList(select: HTMLSelectElement | null) {
  if (!select || select.disabled) return;
  select.focus();
  try {
    select.showPicker();
  } catch {
    // Sem `showPicker` (ou recusado pelo navegador): o foco já fica na lista.
  }
}

const marked = (row: WeeklyCommitment, day: number) => {
  const date = addDays(row.weekStart, day - 1);
  return row.startDate <= date && date <= row.endDate;
};

type RowProps = {
  row: WeeklyCommitment;
  /** Número da linha nos rótulos de acessibilidade; nas semanas vizinhas leva a semana junto. */
  line: string;
  /** A linha está gravando agora (filete âmbar). Nada trava: a célula já mostra o valor escolhido
   * (projeção adiantada do provedor) e a fila guarda a ordem das gravações. */
  saving: boolean;
  /** Marcada para o apontamento em lote. */
  selected: boolean;
  /** Justificativa escrita antes do Status, ainda não gravada. */
  draftJustification: string;
  /** '' | 'Sim' | 'Não', já contando o Não pendente de causa. */
  status: string;
  company: string;
  teamName: string;
  teamOptions: string[];
  /** Id do local da linha, se ainda está na lista da obra; '' sem local. */
  local: string;
  /** Linha ligada a uma NC da FVS: a marca ao lado do nome ("NC aberta na FVS", "NC resolvida na FVS em dd/mm"). */
  fvsNc: NcLink | null;
  /** Os locais da obra, de cima para baixo; vazio enquanto carregam ou quando a obra não tem nenhum. */
  locals: { id: string; name: string }[];
  /** Por que não há locais para escolher ('' quando há). */
  localHint: string;
  companies: string[];
  weekOptions: { value: string; label: string }[];
  /** A lista de semanas da célula só entra na primeira interação (tela de mouse); ver `PillSelect`. */
  deferWeeks: boolean;
  nextWeek: number;
  canCarry: boolean;
  /** Já existe a mesma linha na semana seguinte. */
  carried: boolean;
  /** Semanas vizinhas: qualquer linha pode ser levada, não só a do Não. */
  carryAny: boolean;
  /** Linha da semana anterior nas vizinhas, desenhada esmaecida. */
  muted: boolean;
  /** Pode inserir uma linha acima desta e mover esta linha (semana analisada, quem edita). */
  arrange: boolean;
  /** Primeira e última das linhas visíveis: as setas do cartão não vão além delas. */
  first: boolean;
  last: boolean;
  /** Onde a linha arrastada cairia em relação a esta: o filete azul em cima ou embaixo. */
  dropEdge: '' | 'before' | 'after';
  developer: boolean;
  viewer: boolean;
  readOnly: boolean;
  tour: RowTour;
  actions: RowActions;
};

type FollowUp = { carry: boolean; restriction: boolean; clear: boolean };
/** Os botões da coluna Apontamento de uma linha. A mesma regra desenha a linha e escolhe onde ficam as
 * marcas do tour. Apontamento é livre mesmo na semana encerrada, por isso o "Limpar" olha só o leitor. */
const followUpOf = (
  row: Pick<WeeklyCommitment, 'fulfilled'>,
  status: string,
  canCarry: boolean,
  carryAny: boolean,
  developer: boolean,
  viewer: boolean,
): FollowUp => ({
  carry: canCarry && (row.fulfilled === false || carryAny),
  restriction: row.fulfilled === false && canCarry && developer,
  clear: !viewer && status !== '',
});
/** Por que a linha marcada fica de fora do "Levar N" da barra (`undefined` = vai). As duas primeiras condições são
 * as do botão "Levar ›" da linha, pela mesma `followUpOf`; `carried` (a mesma linha já existe na semana seguinte)
 * só barra o lote, onde "Levar de novo" criaria a cópia repetida sem a pessoa ver. */
export const carryBlockOf = (
  row: Pick<WeeklyCommitment, 'fulfilled'>,
  canCarry: boolean,
  carryAny: boolean,
  carried: boolean,
): CarryBlock | undefined => {
  if (!canCarry) return 'trava';
  if (!followUpOf(row, '', canCarry, carryAny, false, false).carry) return 'estado';
  return carried ? 'levada' : undefined;
};
/** As marcas do tour "Como usar" (`data-tour`) que a linha leva: as das células e a do ✕ só na primeira
 * linha da semana analisada; a de cada botão de Apontamento, na primeira linha da tela que tem o botão. */
type RowTour = FollowUp & { cells: boolean };

/** Peças com marca do tour. O valor vai escrito por extenso em `tourId` (o teste dos alvos lê o código) e só
 * vira `data-tour` quando `tour` é verdadeiro, para não se repetir em cada linha da planilha. */
function Cell({
  tour,
  tourId,
  className = 'px-1 py-1',
  children,
}: {
  tour: boolean;
  tourId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <td data-tour={tour ? tourId : undefined} className={className}>
      {children}
    </td>
  );
}
function Mark({ tour, tourId, className, children }: { tour: boolean; tourId: string; className?: string; children: ReactNode }) {
  return (
    <div data-tour={tour ? tourId : undefined} className={className}>
      {children}
    </div>
  );
}
function RowButton({ tour, tourId, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tour: boolean; tourId: string }) {
  return <button type="button" {...props} data-tour={tour ? tourId : undefined} />;
}
/** A alça de arrastar a linha. É um `span` e não um `button` porque o Firefox não começa arrasto em botão. */
function RowGrip({ tour, tourId, ...props }: HTMLAttributes<HTMLSpanElement> & { tour: boolean; tourId: string }) {
  return <span role="button" tabIndex={0} draggable {...props} data-tour={tour ? tourId : undefined} />;
}

/** Os controles de uma linha são os mesmos na tabela (telas largas) e no cartão (celular): só a
 * disposição muda, a gravação é uma. Os campos de texto recebem a classe de quem os monta,
 * porque a célula sem borda da tabela não se sustenta sozinha dentro de um cartão. */
function rowControls({
  row,
  line,
  saving,
  selected,
  draftJustification,
  status,
  company,
  teamName,
  teamOptions,
  local,
  fvsNc,
  locals,
  localHint,
  companies,
  weekOptions,
  deferWeeks,
  nextWeek,
  canCarry,
  carried,
  carryAny,
  developer,
  viewer,
  readOnly,
  arrange,
  first,
  last,
  tour,
  actions,
}: RowProps) {
  const missingCause = status === 'Não' && !row.cause;
  const { carry: carryable, restriction, clear: clearable } = followUpOf(row, status, canCarry, carryAny, developer, viewer);
  // Enter desce e Shift+Enter sobe na mesma coluna, como no Sheets; as setas só nos campos de texto.
  const keys = (arrows: boolean) => (event: KeyboardEvent<HTMLElement>) => void handleRowKey(event, { arrows });
  return {
    saving,
    missingCause,
    select: viewer ? null : (
      <input
        type="checkbox"
        className="accent-primary"
        checked={selected}
        aria-label={`Marcar a linha ${line}`}
        onChange={() => actions.toggleSelect(row)}
      />
    ),
    /** A alça de arrastar do Sheets, nas células de apontamento e na do Local; a célula precisa ser `relative
     * group`. O apontamento é livre mesmo na semana encerrada; o local é célula de linha e segue a trava dela. */
    fillHandle: (column: FillColumn) =>
      viewer || (column === 'local' && (readOnly || !locals.length)) ? null : (
        <FillHandle rowId={row.id} column={column} onFill={actions.fill} />
      ),
    company: (
      <PillCombo
        value={company}
        options={companies}
        disabled={readOnly}
        ariaLabel={`Empresa da linha ${line}`}
        placeholder="Empresa"
        onCommit={value => actions.assignCompany(row, value)}
      />
    ),
    week: (
      <PillSelect
        value={row.weekStart}
        disabled={readOnly}
        ariaLabel={`Semana da linha ${line}`}
        title={`${dayMonth(row.weekStart)} a ${dayMonth(addDays(row.weekStart, 5))}`}
        options={weekOptions}
        deferOptions={deferWeeks}
        dataCol="semana"
        onKeyDown={keys(false)}
        onChange={value => actions.moveWeek(row, value)}
      />
    ),
    // Campos de texto não controlados, com a chave no próprio valor: quando a atualização silenciosa
    // muda a linha, o campo é remontado com o valor novo em vez de mostrar o antigo (o mesmo
    // padrão do editor de atividades do vagão). Só grava o que mudou de fato.
    start: (className = 'cell tabular-nums') => (
      <input
        key={row.startDate}
        className={className}
        type="date"
        defaultValue={row.startDate}
        disabled={readOnly}
        min={row.weekStart}
        max={row.weekEnd}
        data-col="inicio"
        aria-label={`Início da linha ${line}`}
        onKeyDown={keys(false)}
        onBlur={e => {
          if (e.target.value && e.target.value !== row.startDate) actions.saveStart(row, e.target.value);
        }}
      />
    ),
    end: (className = 'cell tabular-nums') => (
      <input
        key={row.endDate}
        className={className}
        type="date"
        defaultValue={row.endDate}
        disabled={readOnly}
        min={row.startDate}
        max={row.weekEnd}
        data-col="termino"
        aria-label={`Término da linha ${line}`}
        onKeyDown={keys(false)}
        onBlur={e => {
          if (e.target.value && e.target.value !== row.endDate) actions.saveEnd(row, e.target.value);
        }}
      />
    ),
    name: (className = 'cell') => (
      <>
        <input
          key={row.name}
          className={className}
          defaultValue={row.name}
          disabled={readOnly}
          data-col="atividade"
          aria-label={`Atividade da linha ${line}`}
          onBlur={e => {
            const name = e.target.value.trim();
            // Linha sem atividade não existe: apagar o nome só devolve o que estava.
            if (!name) e.target.value = row.name;
            else if (name !== row.name) actions.saveName(row, name);
          }}
          onKeyDown={keys(true)}
        />
        {/* Linha que veio do painel NCs da FVS (09/12/2026): a situação lida da FVS. Resolvida ou por concessão
         * sugere o Sim, mas quem aponta é a obra; a FVS é quem encerra a NC. */}
        {fvsNc && (
          <span
            className={`mt-0.5 inline-flex max-w-full items-center truncate rounded-full border px-1.5 py-px text-[10px] font-semibold ${NC_LINK_TONE[fvsNc.tone]}`}
            title={fvsNc.suggestDone && status !== 'Sim' ? `${fvsNc.label}. Confira na obra e marque Sim.` : fvsNc.label}
          >
            {fvsNc.label}
          </span>
        )}
      </>
    ),
    team: (
      <PillCombo
        value={teamName}
        options={teamOptions}
        disabled={readOnly}
        allowCreate={!!company}
        emptyHint={company ? 'Nenhuma equipe cadastrada. Digite para criar.' : 'Escolha a empresa primeiro.'}
        createHint={TEAM_CREATE_HINT}
        createLabel={text => `Criar equipe “${text}” em ${company}`}
        ariaLabel={`Equipe da linha ${line}`}
        placeholder="Equipe"
        onCommit={value => actions.assignTeam(row, value)}
      />
    ),
    /** Lista dos locais da obra; sem local, a célula fica vazia, e "(sem local)" só aparece para tirar um local.
     * Sem locais na obra, a lista fica travada e o `title` diz onde cadastrá-los. */
    local: (
      <PillSelect
        value={local}
        disabled={readOnly || !locals.length}
        ariaLabel={`Local da linha ${line}`}
        title={localHint || undefined}
        options={localChoices(locals, local)}
        dataCol="local"
        onKeyDown={keys(false)}
        onChange={value => actions.saveLocal(row, value)}
      />
    ),
    statusPill: (
      <PillSelect
        value={status}
        tone={status === 'Sim' ? 'success' : status === 'Não' ? 'danger' : 'neutral'}
        // Realizado, causa e justificativa ficam abertos mesmo na semana encerrada (09/10/2026).
        disabled={viewer}
        ariaLabel={`Status da linha ${line}`}
        title={status ? 'Para deixar sem Status, escolha a opção em branco ou tecle Delete.' : undefined}
        // `placeholder` vazio deixa a opção em branco sempre na lista, e não só na linha ainda sem Status.
        placeholder=""
        options={[
          { value: 'Sim', label: 'Sim' },
          { value: 'Não', label: 'Não' },
        ]}
        dataCol="status"
        onKeyDown={event => {
          // Delete ou Backspace na célula esvazia o Status, como apagar a célula no Sheets.
          if ((event.key === 'Delete' || event.key === 'Backspace') && clearable) {
            event.preventDefault();
            actions.clearFulfillment(row);
            return;
          }
          keys(false)(event);
        }}
        onChange={value => actions.setStatus(row, value)}
      />
    ),
    causePill: (
      <PillSelect
        value={row.cause ?? ''}
        tone={missingCause ? 'required' : 'neutral'}
        disabled={viewer || status !== 'Não'}
        ariaLabel={`Causa da linha ${line}`}
        placeholder={missingCause ? 'Escolha a causa' : ''}
        title={status !== 'Não' ? 'A causa só é pedida quando o Status é Não.' : undefined}
        options={NON_FULFILLMENT_CAUSES.map(cause => ({ value: cause, label: cause }))}
        dataCol="causas"
        onKeyDown={keys(false)}
        onChange={value => actions.setCause(row, value)}
      />
    ),
    // Aberta mesmo sem Status: o texto fica na linha (rascunho) e sobe junto com o Sim ou a causa.
    justification: (className = 'cell') => (
      <input
        key={row.justification ?? draftJustification}
        className={className}
        defaultValue={row.justification ?? draftJustification}
        disabled={viewer}
        data-col="justificativa"
        aria-label={`Justificativa da linha ${line}`}
        title={row.fulfilled === undefined && draftJustification ? 'Será gravada junto com o Status.' : undefined}
        onKeyDown={keys(true)}
        onBlur={e => actions.saveJustification(row, e.target.value)}
      />
    ),
    followUp:
      carryable || clearable ? (
        <>
          {carryable && (
            <RowButton
              tour={tour.carry}
              tourId="curto-levar"
              className="button-ghost justify-start whitespace-nowrap px-2 py-1 text-xs"
              aria-label={`Levar ${row.name} para a próxima semana`}
              title={
                carried
                  ? `Já existe uma linha com esta atividade e este fornecedor na semana ${nextWeek}. Levar de novo cria outra.`
                  : `Levar para a próxima: cria a mesma linha na semana ${nextWeek}, sem apontamento`
              }
              onClick={() => actions.carry(row)}
            >
              {carried ? 'Levar de novo' : 'Levar ›'}
            </RowButton>
          )}
          {restriction && (
            <RowButton
              tour={tour.restriction}
              tourId="curto-gerar-restricao"
              className="button-ghost justify-start whitespace-nowrap px-2 py-1 text-xs"
              aria-haspopup="dialog"
              aria-label={`Gerar restrição a partir de ${row.name}`}
              title="Gerar restrição do vagão a partir desta falha"
              onClick={() => actions.openPendency(row)}
            >
              Restrição
            </RowButton>
          )}
          {clearable && (
            <RowButton
              tour={tour.clear}
              tourId="curto-limpar-apontamento"
              className="button-ghost justify-start whitespace-nowrap px-2 py-1 text-xs text-slate-500"
              aria-label={`Limpar o apontamento de ${row.name}`}
              title={
                row.fulfilled === undefined
                  ? 'Limpar apontamento: desfaz o Não que ainda aguarda a causa'
                  : 'Limpar apontamento: tira o Sim/Não, a causa e a justificativa; a linha continua'
              }
              onClick={() => actions.clearFulfillment(row)}
            >
              Limpar
            </RowButton>
          )}
        </>
      ) : null,
    /** Arrastar muda a linha de lugar; com a alça em foco, as setas para cima e para baixo também. */
    grip: arrange ? (
      <RowGrip
        tour={tour.cells}
        tourId="curto-linha-mover"
        data-row-grip=""
        aria-label={`Mover a linha ${line}: arraste, ou use as setas para cima e para baixo`}
        aria-keyshortcuts="ArrowUp ArrowDown"
        title="Arraste para mudar a linha de lugar (ou, com a alça selecionada, as setas ↑ e ↓)"
        className="flex h-6 w-4 cursor-grab items-center justify-center rounded text-slate-300 hover:bg-slate-100 hover:text-slate-600 focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
        onDragStart={event => actions.dragStart(row, event)}
        onDragEnd={() => actions.dragEnd()}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          actions.moveBy(row, event.key === 'ArrowUp' ? -1 : 1);
        }}
      >
        <GripVertical size={14} aria-hidden />
      </RowGrip>
    ) : null,
    /** No celular não há arrasto: o cartão sobe e desce uma posição por toque. */
    moveButtons: arrange ? (
      <>
        <button
          type="button"
          disabled={first}
          aria-label={`Subir a linha ${line}`}
          title="Subir uma posição"
          className="rounded px-1 py-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
          onClick={() => actions.moveBy(row, -1)}
        >
          <ChevronUp size={16} aria-hidden />
        </button>
        <button
          type="button"
          disabled={last}
          aria-label={`Descer a linha ${line}`}
          title="Descer uma posição"
          className="rounded px-1 py-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
          onClick={() => actions.moveBy(row, 1)}
        >
          <ChevronDown size={16} aria-hidden />
        </button>
      </>
    ) : null,
    insertButton: arrange ? (
      <RowButton
        tour={tour.cells}
        tourId="curto-linha-inserir"
        onClick={() => actions.insertAbove(row)}
        aria-label={`Inserir uma linha acima da linha ${line}`}
        title="Inserir linha acima"
        className="rounded px-1 py-0.5 text-slate-500 transition-colors hover:bg-primary-soft hover:text-primary"
      >
        <BetweenHorizontalStart size={14} aria-hidden />
      </RowButton>
    ) : null,
    deleteButton: readOnly ? null : (
      <RowButton
        tour={tour.cells}
        tourId="curto-linha-excluir"
        onClick={() => actions.remove(row)}
        aria-label={`Excluir a linha ${row.name}`}
        title="Excluir linha"
        className="rounded px-1.5 font-semibold text-slate-500 transition-colors hover:bg-danger-soft hover:text-danger"
      >
        ✕
      </RowButton>
    ),
  };
}

/** Uma linha da tabela. Memorizada por valor (`sameProps`): o Status de uma linha não redesenha as
 * outras 119 com seus combos, e a recarga que troca os objetos também não. */
const SheetRow = memo(function SheetRow(props: RowProps & { showFollowUp: boolean; showActions: boolean }) {
  const { row, showFollowUp, showActions, muted, tour, arrange, dropEdge, actions } = props;
  const c = rowControls(props);
  // O filete azul diz onde a linha arrastada vai cair: em cima ou embaixo desta.
  const drop =
    dropEdge === 'before'
      ? ' shadow-[inset_0_2px_0_0_var(--color-primary)]'
      : dropEdge === 'after'
        ? ' shadow-[inset_0_-2px_0_0_var(--color-primary)]'
        : '';
  return (
    <tr
      data-row-id={row.id}
      aria-busy={c.saving || undefined}
      onContextMenu={event => actions.contextMenu(row, event)}
      onDragOver={arrange ? event => actions.dragOver(row, event) : undefined}
      onDrop={arrange ? event => actions.drop(row, event) : undefined}
      className={`group/linha border-t border-slate-100 ${c.saving ? 'bg-amber-50/40 shadow-[inset_3px_0_0_#f59e0b]' : c.missingCause ? 'bg-rose-50/40' : muted ? 'bg-slate-50 hover:bg-slate-100/60' : 'hover:bg-slate-50/60'}${drop}`}
    >
      {c.select && (
        <td className="px-0.5 py-1">
          <div className="flex items-center justify-center gap-0.5">
            {c.grip}
            {c.select}
          </div>
        </td>
      )}
      <Cell tour={tour.cells} tourId="curto-linha-empresa">
        {c.company}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-semana">
        {c.week}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-inicio">
        {c.start()}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-termino">
        {c.end()}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-atividade">
        {c.name()}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-local" className="group relative px-1 py-1">
        {c.local}
        {c.fillHandle('local')}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-equipe">
        {c.team}
      </Cell>
      {WEEKDAYS.map(day => (
        <Cell
          key={day}
          tour={tour.cells && day === 1}
          tourId="curto-linha-dias"
          className={`border-l border-slate-100 px-1 py-1 text-center font-bold ${marked(row, day) ? 'bg-primary-soft text-primary-ink' : 'text-slate-200'}`}
        >
          {marked(row, day) ? 'x' : ''}
        </Cell>
      ))}
      <Cell tour={tour.cells} tourId="curto-linha-status" className="group relative px-1 py-1">
        {c.statusPill}
        {c.fillHandle('status')}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-causa" className="group relative px-1 py-1">
        {c.causePill}
        {c.fillHandle('causas')}
      </Cell>
      <Cell tour={tour.cells} tourId="curto-linha-justificativa" className="group relative px-1 py-1">
        {c.justification()}
        {c.fillHandle('justificativa')}
      </Cell>
      {/* Os botões quebram de linha quando não cabem (23/11/2026): com a coluna de ações presa à direita, o que
        passava da célula ficava escondido atrás dela ("Restrição" cortado) e vazava do outro lado ("Limpar"). */}
      {showFollowUp && <td className="px-1 py-1">{c.followUp && <div className="flex flex-wrap gap-1">{c.followUp}</div>}</td>}
      {/* Presa à direita: o fundo opaco repete o tom da linha (gravando, sem causa, semana anterior, mouse em cima). */}
      {showActions && (
        <td
          className={`${ACTIONS_STICKY} px-1 py-1 ${c.saving ? 'bg-amber-50' : c.missingCause ? 'bg-rose-50' : muted ? 'bg-slate-50 group-hover/linha:bg-slate-100' : 'bg-white group-hover/linha:bg-slate-50'}`}
        >
          <div className="flex items-center justify-end gap-0.5">
            {c.insertButton}
            {c.deleteButton}
          </div>
        </td>
      )}
    </tr>
  );
}, sameProps);

/** A mesma linha como cartão do celular, memorizada do mesmo jeito. */
const SheetCard = memo(function SheetCard(props: RowProps) {
  const { row, line, muted, tour, locals, actions } = props;
  const c = rowControls(props);
  return (
    <article
      aria-label={`Linha ${line}: ${row.name}`}
      // O mesmo menu da linha da tabela, na janela estreita com mouse; no toque o provedor deixa o do sistema.
      onContextMenu={event => actions.contextMenu(row, event)}
      className={`rounded-xl border p-3 shadow-sm ${c.saving ? 'border-amber-200 bg-amber-50/60' : c.missingCause ? 'border-rose-200 bg-rose-50/40' : muted ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-white'}`}
    >
      <div className="flex items-start gap-2">
        {c.select && <span className="flex h-9 items-center">{c.select}</span>}
        <Mark tour={tour.cells} tourId="curto-linha-atividade" className="min-w-0 flex-1">
          {c.name('field py-1.5 font-semibold')}
        </Mark>
        <span className="flex h-9 shrink-0 items-center">
          {c.moveButtons}
          {c.insertButton}
          {c.deleteButton}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <CardField label="Empresa" tour={tour.cells} tourId="curto-linha-empresa">
          {c.company}
        </CardField>
        <CardField label="Equipe" tour={tour.cells} tourId="curto-linha-equipe">
          {c.team}
        </CardField>
      </div>
      {/* Local (05/11/2026): só na obra que tem locais. Sem eles, a dica repetida em cada cartão seria ruído; ela
        fica no "Como preencher", que o celular também tem. */}
      {locals.length > 0 && (
        <CardField label="Local" className="mt-2" tour={tour.cells} tourId="curto-linha-local">
          {c.local}
        </CardField>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2">
        <CardField label="Semana" tour={tour.cells} tourId="curto-linha-semana">
          {c.week}
        </CardField>
        <CardField label="Início" tour={tour.cells} tourId="curto-linha-inicio">
          {c.start('field py-1.5 text-xs tabular-nums')}
        </CardField>
        <CardField label="Término" tour={tour.cells} tourId="curto-linha-termino">
          {c.end('field py-1.5 text-xs tabular-nums')}
        </CardField>
      </div>
      <Mark tour={tour.cells} tourId="curto-linha-dias" className="mt-2">
        <ul className="flex flex-wrap gap-1" aria-label={`Dias da linha ${line}`}>
          {WEEKDAYS.map(day => {
            const on = marked(row, day);
            return (
              <li
                key={day}
                className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${on ? 'border-primary-ring bg-primary-soft text-primary-ink' : 'border-slate-200 text-slate-400'}`}
              >
                {NAMES[day]}
                <span className="sr-only">{on ? ', marcado' : ', não marcado'}</span>
              </li>
            );
          })}
        </ul>
      </Mark>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <CardField label="Status" tour={tour.cells} tourId="curto-linha-status">
          {c.statusPill}
        </CardField>
        <CardField label="Causa" tour={tour.cells} tourId="curto-linha-causa">
          {c.causePill}
        </CardField>
      </div>
      <CardField label="Justificativa" className="mt-2" tour={tour.cells} tourId="curto-linha-justificativa">
        {c.justification('field py-1.5 text-xs')}
      </CardField>
      {c.followUp && <div className="mt-2 flex flex-wrap gap-1">{c.followUp}</div>}
    </article>
  );
}, sameProps);

type WeekScope = 'anterior' | 'analisada' | 'proxima';
const SCOPE_TITLES: Record<WeekScope, string> = { anterior: 'Semana anterior', analisada: 'Semana analisada', proxima: 'Próxima semana' };
type WeekBand = { scope: WeekScope; label: string; stats: ReturnType<typeof ppc>; shown: number; total: number; note?: string };

/** Cabeçalho de cada semana nas vizinhas: qual é, o período, as linhas (quantas passam no filtro) e o PPC. */
function WeekBandContent({ band }: { band: WeekBand }) {
  const count =
    band.total === 0
      ? 'sem linhas'
      : band.shown === band.total
        ? `${band.total} ${band.total === 1 ? 'linha' : 'linhas'}`
        : `${band.shown} de ${band.total} linhas com esses filtros`;
  return (
    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <span className="font-bold text-slate-800">{SCOPE_TITLES[band.scope]}</span>
      <span className="tabular-nums">{band.label}</span>
      <span>{count}</span>
      {band.stats.planned > 0 && (
        <span className="tabular-nums">
          PPC {Math.round(band.stats.percent)}%{band.stats.pending > 0 ? ` (${band.stats.pending} sem status)` : ''}
        </span>
      )}
      {band.note && <span className="text-slate-500">{band.note}</span>}
    </span>
  );
}

/** `tourId`: a marca do tour vai só na faixa da semana analisada, que é uma só e existe com qualquer semana 1. */
function WeekBandRow({ band, span, tourId }: { band: WeekBand; span: number; tourId?: string }) {
  return (
    <tr data-tour={tourId} className="border-t border-slate-200 bg-slate-100">
      <th scope="rowgroup" colSpan={span} className="px-2 py-1.5 text-left text-xs font-normal text-slate-600">
        <WeekBandContent band={band} />
      </th>
    </tr>
  );
}

function WeekBandCard({ band, tourId }: { band: WeekBand; tourId?: string }) {
  return (
    <h3 data-tour={tourId} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-normal text-slate-600">
      <WeekBandContent band={band} />
    </h3>
  );
}

/** Liga/desliga guardado no navegador. Carrega depois da montagem, como as larguras das colunas: no
 * servidor não há localStorage. Sem armazenamento (janela anônima), começa desligado e só não lembra. */
function useStoredFlag(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(key) === '1') setOn(true);
    } catch {}
  }, [key]);
  const set = (next: boolean) => {
    setOn(next);
    try {
      if (next) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {}
  };
  return [on, set];
}

/** Rótulo curto sobre um controle do cartão: no celular não há cabeçalho de coluna dizendo o que é. */
function CardField({
  label,
  children,
  className = '',
  tour = false,
  tourId,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  tour?: boolean;
  tourId?: string;
}) {
  return (
    <div data-tour={tour ? tourId : undefined} className={`min-w-0 ${className}`}>
      <span className="mb-0.5 block text-xs font-semibold text-slate-500">{label}</span>
      {children}
    </div>
  );
}

/** A série do PPC em barras, SVG inline e sem biblioteca. O desenho é decorativo de propósito
 * (`aria-hidden`): quem lê por leitor de tela lê a tabela oculta, com os mesmos números — a tela
 * não pode depender do gráfico. Doze semanas cabem sem espremer a barra e já mostram tendência. */
function PendencyDialog({
  row,
  wagons,
  activities,
  workId,
  actorId,
  weekLabel,
  execute,
  onClose,
}: {
  row: WeeklyCommitment;
  wagons: Wagon[];
  activities: Activity[];
  workId: string;
  actorId: string;
  weekLabel: number;
  execute: (command: Command) => Promise<string>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    closeButton.current?.focus();
  }, []);
  const linked = activities.find(a => a.id === row.activityId);
  const [wagonId, setWagonId] = useState(linked?.wagonId ?? wagons[0]?.id ?? '');
  const [activityId, setActivityId] = useState(linked?.id ?? '');
  const [lead, setLead] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState([row.name, row.cause, row.justification].filter(Boolean).join(' — '));
  const [blocksExecution, setBlocksExecution] = useState(true);
  const [blocksTerminality, setBlocksTerminality] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState('');

  const options = activities.filter(a => a.wagonId === wagonId).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const activity = options.find(a => a.id === activityId);
  const leadDays = /^\d+$/.test(lead) ? Number(lead) : undefined;
  const deadline = leadDays !== undefined && activity ? leadTimeDeadline(activity.plannedStart, leadDays) : dueDate;
  const blocked = !wagonId || !description.trim() || (leadDays !== undefined ? !activity : !dueDate);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || blocked) return;
    setBusy(true);
    setError('');
    setSavedId('');
    try {
      setSavedId(
        await execute({
          type: 'create_restriction',
          wagonId,
          activityId: activity?.id,
          description: description.trim(),
          responsibleId: actorId,
          dueDate: deadline,
          blocksExecution,
          blocksTerminality,
          leadTimeDays: activity ? leadDays : undefined,
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível criar a restrição.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="pendencia-da-falha"
      className="m-auto max-h-[85vh] w-[min(38rem,92vw)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-xl custom-scrollbar backdrop:bg-slate-900/55"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Semana {weekLabel} · não cumprido</p>
            <h3 id="pendencia-da-falha" className="mt-1 text-base font-bold text-slate-900">
              Gerar restrição
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {row.name}
              {row.supplier && ` · ${row.supplier}`}
              <br />
              {row.cause}
            </p>
          </div>
          <button ref={closeButton} type="button" className="button-ghost" onClick={() => dialog.current?.close()}>
            Fechar
          </button>
        </div>

        {wagons.length === 0 ? (
          <div className="mt-5 space-y-3">
            <Callout tone="warning" role="status">
              A restrição é pendurada em um vagão, e esta obra ainda não tem nenhum. Enquanto a sequência de vagões não existir, não há onde
              registrar o problema no longo prazo — a causa continua guardada na linha da planilha.
            </Callout>
            <Link className="text-link text-sm" href={workPath(workId)}>
              Abrir os vagões da obra
            </Link>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={submit}>
            <Field label="Vagão">
              <select
                className="field"
                value={wagonId}
                required
                onChange={e => {
                  setWagonId(e.target.value);
                  setActivityId('');
                }}
              >
                {wagons.map(wagon => (
                  <option key={wagon.id} value={wagon.id}>
                    {wagonLabel(wagon.number)} · {formatDate(wagon.plannedStart)} a {formatDate(wagon.plannedEnd)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Atividade do vagão (opcional; obrigatória para usar lead time)">
              <select className="field" value={activityId} disabled={options.length === 0} onChange={e => setActivityId(e.target.value)}>
                <option value="">{options.length === 0 ? 'O vagão não tem atividade cadastrada' : 'Sem atividade vinculada'}</option>
                {options.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} · início {formatDate(a.plannedStart)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Descrição da restrição">
              <textarea className="field" rows={3} required value={description} onChange={e => setDescription(e.target.value)} />
            </Field>
            <Field label="Lead time (dias para obter)">
              <input
                className="field"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={lead}
                placeholder="Deixe vazio para digitar o prazo"
                onChange={e => setLead(e.target.value)}
              />
            </Field>
            {leadDays !== undefined ? (
              activity ? (
                <Callout tone="info" role="status">
                  Data limite: <strong>{formatDate(leadTimeDeadline(activity.plannedStart, leadDays))}</strong> — início previsto da
                  atividade ({formatDate(activity.plannedStart)}) menos {leadDays} dias. O servidor recalcula esse limite.
                </Callout>
              ) : (
                <Callout tone="warning" role="status">
                  O lead time é contado a partir do início previsto de uma atividade: escolha a atividade do vagão ou apague o lead time e
                  digite o prazo.
                </Callout>
              )
            ) : (
              <Field label="Prazo para resolver">
                <input className="field" type="date" required value={dueDate} onChange={e => setDueDate(e.target.value)} />
              </Field>
            )}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={blocksExecution}
                  onChange={e => setBlocksExecution(e.target.checked)}
                />
                Bloqueia execução
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={blocksTerminality}
                  onChange={e => setBlocksTerminality(e.target.checked)}
                />
                Bloqueia terminalidade
              </label>
            </div>
            <p className="text-xs leading-5 text-slate-500">
              A restrição entra com você como responsável e a linha da planilha não muda: ela continua com o Não e a causa, que são o
              registro do que aconteceu.
            </p>
            <button className="button" type="submit" disabled={busy || blocked}>
              {busy ? 'Criando…' : savedId ? 'Criar outra restrição' : 'Criar restrição'}
            </button>
            {error && (
              <Callout tone="danger" role="alert">
                {error}
              </Callout>
            )}
            {savedId && (
              <Callout tone="success" role="status">
                Restrição criada. Ela aparece no detalhe do vagão, em{' '}
                <Link className="text-link" href={workPath(workId, 'vagoes')}>
                  Planejamento de vagão
                </Link>
                .
              </Callout>
            )}
          </form>
        )}
      </div>
    </dialog>
  );
}

type BlankProps = {
  week: string;
  weekEnd: string;
  weekNumber: number;
  companies: string[];
  teamNames: (company: string) => string[];
  /** Os locais da obra e, sem eles, o porquê (como na célula Local das linhas). */
  locals: { id: string; name: string }[];
  localHint: string;
  /** Resolve com o id da linha criada; `false` é erro já avisado, e o rascunho fica. */
  onCreate: (draft: Draft) => Promise<string | false>;
  /** Linha em branco aberta no meio da semana ("Inserir linha acima"): a atividade de baixo e o fechar.
   * Sem isto, é a linha em branco do fim. */
  insert?: { above: string; onClose: () => void };
  /** Marca do tour: só a linha em branco do fim a leva. */
  tourId?: string;
};

/** O rascunho da linha nova, o mesmo na tabela e no cartão. Trocar a empresa derruba a equipe que
 * não é dela, porque a equipe pertence a uma empresa só. */
function useDraft(
  onCreate: (draft: Draft) => Promise<string | false>,
  teamNames: (company: string) => string[],
  /** Depois de criar: `refocus` diz se a pessoa segue escrevendo (Enter) ou saiu da linha. */
  onCreated?: (refocus: boolean) => void,
) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [creating, setCreating] = useState(false);
  // Ref, e não só estado: dois Enter seguidos chegam antes de a tela mostrar "Criando…".
  const pending = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const change = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }));
  const setCompany = (supplier: string) =>
    change({ supplier, teamName: teamNames(supplier).some(name => textKey(name) === textKey(draft.teamName)) ? draft.teamName : '' });
  /** O rascunho só é limpo depois que a linha existe: antes era apagado antes de gravar, e se a
   * gravação não acontecia (outra linha gravando, erro do servidor) a atividade escrita sumia.
   * `refocus` devolve o foco à atividade para escrever a linha seguinte sem clicar; não vale quando
   * a criação veio de sair da linha, senão roubaria o foco da célula que a pessoa clicou. */
  const create = async (next: Draft, refocus = false) => {
    if (!next.name.trim() || pending.current) return;
    pending.current = true;
    setCreating(true);
    try {
      if (await onCreate(next)) {
        setDraft(EMPTY_DRAFT);
        if (refocus) nameInput.current?.focus();
        onCreated?.(refocus);
      }
    } finally {
      pending.current = false;
      setCreating(false);
    }
  };
  /** Há algo escrito ou escolhido na linha em branco: é quando "Limpar" aparece. */
  const dirty = !draftIsEmpty(draft);
  /** Descarta o que foi preenchido e devolve o foco à atividade; durante a criação não faz nada. */
  const clear = () => {
    if (pending.current) return;
    setDraft(EMPTY_DRAFT);
    nameInput.current?.focus();
  };
  return { draft, creating, nameInput, change, setCompany, create, dirty, clear };
}

/** Linha em branco no fim: escreveu a atividade, a linha existe. Empresa, equipe e datas podem
 * ficar em branco — sem período, a linha nasce no primeiro dia da semana e se ajusta na planilha. */
function BlankRow({
  week,
  weekEnd,
  weekNumber,
  companies,
  teamNames,
  locals,
  localHint,
  onCreate,
  insert,
  tourId,
  trailingSpan,
}: BlankProps & { trailingSpan: number }) {
  // A inserida segue aberta enquanto se escreve com Enter (a próxima entra logo abaixo da criada, ainda
  // acima da mesma linha); sair dela depois de criar a fecha.
  const { draft, creating, nameInput, change, setCompany, create, dirty, clear } = useDraft(onCreate, teamNames, refocus => {
    if (!refocus) insert?.onClose();
  });
  const of = insert ? 'da linha inserida' : 'da nova linha';
  /** Só cria quando o foco deixa a linha em branco: andar de célula em célula — inclusive abrir a
   * lista suspensa de empresa ou equipe — é continuar preenchendo a mesma linha. A inserida que fica
   * sem nada escrito se fecha. */
  const leave = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as HTMLElement | null;
    if (event.currentTarget.closest('tr')?.contains(next) || next?.closest('[data-sheet-popover]')) return;
    if (draft.name.trim()) create(draft);
    else if (insert && !dirty) insert.onClose();
  };
  /** Desistir da linha: a inserida fecha; a do fim descarta o que foi preenchido (23/11/2026: antes só a
   * inserida tinha saída, e quem começava a linha do fim não achava como voltar atrás). */
  const discard = insert ? insert.onClose : clear;
  const canDiscard = !!insert || (dirty && !creating);
  return (
    <tr
      data-tour={tourId}
      className={`border-t border-slate-100 bg-primary-soft/40 ${insert ? 'shadow-[inset_3px_0_0_var(--color-primary)]' : ''}`}
      onBlur={leave}
      onKeyDown={event => {
        // Esc fecha a inserida e limpa a do fim; o das listas suspensas só fecha a lista (elas marcam o evento).
        if (event.key === 'Escape' && !event.defaultPrevented && canDiscard) discard();
      }}
    >
      {/* A coluna da caixa de marcar: a linha em branco só existe para quem edita, que sempre a tem. */}
      <td className="px-1 py-1" />
      <td className="px-1 py-1">
        <PillCombo
          value={draft.supplier}
          options={companies}
          disabled={creating}
          ariaLabel={`Empresa ${of}`}
          placeholder="Empresa"
          onCommit={setCompany}
        />
      </td>
      <td className="px-2 py-1 tabular-nums text-slate-400">{weekNumber}</td>
      <td className="px-1 py-1">
        <input
          className="cell tabular-nums"
          type="date"
          value={draft.startDate}
          disabled={creating}
          min={week}
          max={weekEnd}
          aria-label={`Início ${of}`}
          onChange={e => change({ startDate: e.target.value })}
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="cell tabular-nums"
          type="date"
          value={draft.endDate}
          disabled={creating}
          min={draft.startDate || week}
          max={weekEnd}
          aria-label={`Término ${of}`}
          onChange={e => change({ endDate: e.target.value })}
        />
      </td>
      <td className="px-1 py-1">
        {/* `readOnly`, não `disabled`, enquanto cria: o campo desabilitado perde o foco, e a pessoa
          quer emendar a linha seguinte. */}
        <input
          ref={nameInput}
          className="cell"
          value={draft.name}
          readOnly={creating}
          // A inserida abre já no campo da atividade: quem clicou em "Inserir linha acima" quer escrever.
          autoFocus={!!insert}
          aria-label={`Atividade ${of}`}
          placeholder={creating ? 'Criando…' : 'Escreva a atividade e tecle Enter'}
          onChange={e => change({ name: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              create(draft, true);
            }
          }}
        />
      </td>
      <td className="px-1 py-1">
        <PillSelect
          value={draft.localId}
          disabled={creating || !locals.length}
          ariaLabel={`Local ${of}`}
          title={localHint || undefined}
          options={localChoices(locals, draft.localId)}
          onChange={value => change({ localId: value })}
        />
      </td>
      <td className="px-1 py-1">
        <PillCombo
          value={draft.teamName}
          options={teamNames(draft.supplier)}
          disabled={creating}
          allowCreate={!!draft.supplier.trim()}
          emptyHint={draft.supplier.trim() ? 'Nenhuma equipe cadastrada. Digite para criar.' : 'Escolha a empresa primeiro.'}
          createHint={TEAM_CREATE_HINT}
          createLabel={text => `Criar equipe “${text}” em ${draft.supplier}`}
          ariaLabel={`Equipe ${of}`}
          placeholder="Equipe"
          onCommit={value => change({ teamName: value })}
        />
      </td>
      {/* `trailingSpan` acompanha a coluna "Do não cumprido", que só aparece com apontamento na semana. */}
      <td colSpan={trailingSpan} className="px-2 py-1 text-slate-400">
        {insert ? (
          <>
            entra acima de {quote(insert.above)} ·{' '}
            {/* Sem tirar o foco da linha: no Safari o clique não foca o botão, e a saída criaria a linha. */}
            <button type="button" className="text-link" onMouseDown={event => event.preventDefault()} onClick={insert.onClose}>
              Cancelar
            </button>{' '}
            (Esc)
          </>
        ) : dirty ? (
          <>
            {draft.name.trim() ? 'Enter na atividade cria a linha' : 'falta escrever a atividade'} ·{' '}
            <button type="button" className="text-link" disabled={creating} onMouseDown={event => event.preventDefault()} onClick={clear}>
              Limpar
            </button>{' '}
            (Esc)
          </>
        ) : (
          'os dias se marcam a partir do período depois de criar a linha'
        )}
      </td>
      {/* A coluna de ações, presa à direita como nas linhas: o ✕ desiste da linha (fecha a inserida, limpa a do fim). */}
      <td className={`${ACTIONS_STICKY} bg-primary-soft px-1 py-1`}>
        {canDiscard && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              aria-label={insert ? 'Cancelar a linha inserida' : 'Limpar a linha em branco'}
              title={insert ? 'Cancelar (Esc)' : 'Limpar o que foi preenchido (Esc)'}
              className="rounded px-1.5 font-semibold text-slate-500 transition-colors hover:bg-danger-soft hover:text-danger"
              onMouseDown={event => event.preventDefault()}
              onClick={discard}
            >
              ✕
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

/** A linha em branco no celular: sem a tabela, é um cartão com botão explícito — no toque, sair
 * do campo não é gesto claro o bastante para criar a linha. */
function BlankCard({ week, weekEnd, weekNumber, companies, teamNames, locals, onCreate, insert, tourId }: BlankProps) {
  // No celular a inserida fecha depois de criar: para outra, toca-se de novo em "Inserir linha acima".
  const { draft, creating, nameInput, change, setCompany, create, dirty, clear } = useDraft(onCreate, teamNames, () => insert?.onClose());
  const of = insert ? 'da linha inserida' : 'da nova linha';
  return (
    <form
      data-tour={tourId}
      className="rounded-xl border border-dashed border-primary-ring bg-primary-soft/40 p-3"
      aria-label={insert ? `Nova linha acima de ${insert.above}` : 'Nova linha'}
      onSubmit={event => {
        event.preventDefault();
        create(draft, true);
      }}
      onKeyDown={event => {
        // Esc limpa o cartão do fim; o das listas suspensas só fecha a lista (elas marcam o evento).
        if (!insert && event.key === 'Escape' && !event.defaultPrevented && dirty && !creating) clear();
      }}
    >
      <p className="text-xs font-semibold text-slate-600">
        {insert ? `Nova linha acima de ${quote(insert.above)}` : `Nova linha · semana ${weekNumber}`}
      </p>
      <input
        ref={nameInput}
        className="field mt-2 py-1.5"
        value={draft.name}
        readOnly={creating}
        autoFocus={!!insert}
        aria-label={`Atividade ${of}`}
        placeholder={creating ? 'Criando…' : 'Atividade'}
        onChange={e => change({ name: e.target.value })}
      />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <CardField label="Empresa">
          <PillCombo
            value={draft.supplier}
            options={companies}
            disabled={creating}
            ariaLabel={`Empresa ${of}`}
            placeholder="Empresa"
            onCommit={setCompany}
          />
        </CardField>
        <CardField label="Equipe">
          <PillCombo
            value={draft.teamName}
            options={teamNames(draft.supplier)}
            disabled={creating}
            allowCreate={!!draft.supplier.trim()}
            emptyHint={draft.supplier.trim() ? 'Nenhuma equipe cadastrada. Digite para criar.' : 'Escolha a empresa primeiro.'}
            createHint={TEAM_CREATE_HINT}
            createLabel={text => `Criar equipe “${text}” em ${draft.supplier}`}
            ariaLabel={`Equipe ${of}`}
            placeholder="Equipe"
            onCommit={value => change({ teamName: value })}
          />
        </CardField>
      </div>
      {locals.length > 0 && (
        <CardField label="Local" className="mt-2">
          <PillSelect
            value={draft.localId}
            disabled={creating}
            ariaLabel={`Local ${of}`}
            options={localChoices(locals, draft.localId)}
            onChange={value => change({ localId: value })}
          />
        </CardField>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <CardField label="Início">
          <input
            className="field py-1.5 text-xs tabular-nums"
            type="date"
            value={draft.startDate}
            disabled={creating}
            min={week}
            max={weekEnd}
            aria-label={`Início ${of}`}
            onChange={e => change({ startDate: e.target.value })}
          />
        </CardField>
        <CardField label="Término">
          <input
            className="field py-1.5 text-xs tabular-nums"
            type="date"
            value={draft.endDate}
            disabled={creating}
            min={draft.startDate || week}
            max={weekEnd}
            aria-label={`Término ${of}`}
            onChange={e => change({ endDate: e.target.value })}
          />
        </CardField>
      </div>
      <div className="mt-3 flex gap-2">
        {insert && (
          <button type="button" className="button-secondary flex-1" onClick={insert.onClose}>
            Cancelar
          </button>
        )}
        {/* O cartão do fim: com algo preenchido, "Limpar" descarta o rascunho. */}
        {!insert && dirty && (
          <button type="button" className="button-secondary flex-1" disabled={creating} onClick={clear}>
            Limpar
          </button>
        )}
        <button type="submit" className="button flex-1" disabled={creating || !draft.name.trim()}>
          {creating ? 'Criando…' : insert ? 'Inserir' : 'Adicionar'}
        </button>
      </div>
    </form>
  );
}
