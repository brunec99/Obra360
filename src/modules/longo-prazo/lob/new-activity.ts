import {
  LOB_COLORS,
  LOB_LIMITS,
  linkMinimumStart,
  nextWorkday,
  normalizeName,
  type LobActivity,
  type LobCommand,
  type LobData,
  type LobLinkType,
  type LobResponse,
  type LobService,
  type LocalDate,
} from '@/domain/lob';

/** Regras da janela "Nova tarefa" da Linha de Balanço (02/12/2026, pedido do usuário: "quero conseguir criar
 * tarefas direto na tela do planejamento para não precisar toda vez mexer no fluxo; isso é muito útil nos
 * pavimentos que não se repetem"). Puras, para testar sem navegador.
 *
 * Marco e tipo da ligação (16/12/2026, pedido da Giovanna, regras 17 a 19 e 22 do modelo): a janela escolhe o
 * Tipo, Bloco ou Marco. O marco tem nome (um serviço de marco da obra ou um novo, criado com `milestone`), um ou
 * vários locais ou a "Obra inteira" (sozinha: o marco da obra inteira não tem local), a data, o prazo opcional e,
 * se quiser, a predecessora com o tipo da ligação. Ligado por TI, o marco cai no último dia da predecessora
 * (regra 18): com predecessora, a data dele sai da ligação; sem ela, fica na digitada. Num local só (ou na obra
 * inteira), a predecessora é um bloco, como no Bloco; em vários locais, é um serviço, ligado no mesmo local de
 * cada marco. O Bloco também escolhe o tipo da ligação; sem escolher, TI, como sempre. */

export type NewActivityKind = 'block' | 'milestone';
/** O que a pessoa preencheu. `serviceId` vazio = nenhum; `'new'` = serviço novo, com `newName` e `newColor`. Os
 * campos de 16/12/2026 são opcionais: ausentes, a janela é a do bloco, com ligação TI. */
export interface NewActivityDraft {
  /** Bloco (o de sempre) ou marco. Ausente = bloco. */
  kind?: NewActivityKind;
  serviceId: string;
  newName: string;
  newColor: string;
  /** Local do bloco. */
  localId: string;
  /** Locais do marco; `WHOLE_WORK` = obra inteira, sozinha. */
  localIds?: string[];
  start: string;
  durationDays: number;
  /** Prazo do marco (regra 19), AAAA-MM-DD ou vazio. */
  deadline?: string;
  /** Bloco da predecessora (o bloco e o marco num local só). */
  predecessorId: string;
  /** Marco em vários locais: o serviço da predecessora, ligado no mesmo local de cada marco. */
  predecessorServiceId?: string;
  lagDays: number;
  /** Tipo da ligação com a predecessora; ausente = TI. */
  linkType?: LobLinkType;
}
export const NEW_SERVICE = 'new';
/** O valor da "Obra inteira" na lista de locais do marco (no banco, local nulo). */
export const WHOLE_WORK = '__obra-inteira';

const isMilestoneDraft = (draft: Pick<NewActivityDraft, 'kind'>) => draft.kind === 'milestone';

/** A primeira cor da paleta que nenhum serviço da obra usa; todas usadas, gira pela quantidade. */
export function nextFreeColor(services: Pick<LobService, 'color'>[]): string {
  const used = new Set(services.map(s => s.color.toLowerCase()));
  return LOB_COLORS.find(c => !used.has(c.toLowerCase())) ?? LOB_COLORS[services.length % LOB_COLORS.length];
}

/** Os serviços que a lista oferece: os comuns no Bloco, os de marco no Marco (o serviço de marco só tem blocos de
 * duração zero, e o comum, de um dia útil para cima). */
export function serviceChoices<S extends Pick<LobService, 'milestone'>>(services: S[], kind: NewActivityKind = 'block'): S[] {
  return services.filter(s => !!s.milestone === (kind === 'milestone'));
}

/** A duração mais comum dos blocos do serviço (no empate, a menor); serviço sem bloco ou novo, 5 dias úteis. */
export function suggestedDuration(activities: Pick<LobActivity, 'serviceId' | 'durationDays'>[], serviceId?: string): number {
  if (!serviceId || serviceId === NEW_SERVICE) return 5;
  const count = new Map<number, number>();
  for (const a of activities) if (a.serviceId === serviceId) count.set(a.durationDays, (count.get(a.durationDays) ?? 0) + 1);
  let best: number | undefined;
  for (const [days, n] of count) if (best === undefined || n > count.get(best)! || (n === count.get(best)! && days < best)) best = days;
  return best ?? 5;
}

/** Locais em que o serviço já tem bloco: cada serviço tem um bloco por local. O marco da obra inteira aparece como
 * `WHOLE_WORK` (um por serviço). */
export function takenLocals(activities: Pick<LobActivity, 'serviceId' | 'localId'>[], serviceId: string): Set<string> {
  if (!serviceId || serviceId === NEW_SERVICE) return new Set();
  return new Set(activities.filter(a => a.serviceId === serviceId).map(a => a.localId ?? WHOLE_WORK));
}

/** A duração do bloco que entra na conta da ligação (TT e IT dependem dela): 0 no marco; enquanto se digita uma
 * duração inválida, 1 (a conta de "término + espera" do TI). */
const ownDays = (draft: Pick<NewActivityDraft, 'kind' | 'durationDays'>) =>
  isMilestoneDraft(draft) ? 0 : Number.isInteger(draft.durationDays) && draft.durationDays >= 1 ? draft.durationDays : 1;

/** Início que a predecessora obriga (pelo tipo da ligação, `linkMinimumStart`), quando passa do digitado; senão,
 * nada. É a regra do bloco: a predecessora só empurra. */
export function forcedStart(
  data: Pick<LobData, 'activities' | 'calendar'>,
  draft: Pick<NewActivityDraft, 'start' | 'predecessorId' | 'lagDays'> &
    Partial<Pick<NewActivityDraft, 'kind' | 'durationDays' | 'linkType'>>,
) {
  if (!draft.predecessorId || !isDate(draft.start)) return undefined;
  const predecessor = data.activities.find(a => a.id === draft.predecessorId);
  if (!predecessor) return undefined;
  const minimum = linkMinimumStart(
    { type: draft.linkType ?? 'TI', lagDays: draft.lagDays },
    predecessor,
    ownDays({ kind: draft.kind, durationDays: draft.durationDays ?? 1 }),
    data.calendar,
  );
  return minimum > nextWorkday(draft.start, data.calendar) ? minimum : undefined;
}

/** Início de fato do bloco: o digitado no dia útil, ou o que a predecessora obriga. */
export function effectiveStart(data: Pick<LobData, 'activities' | 'calendar'>, draft: NewActivityDraft): LocalDate | undefined {
  if (!isDate(draft.start)) return undefined;
  return forcedStart(data, draft) ?? nextWorkday(draft.start, data.calendar);
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** Os locais do marco como o banco guarda: `null` = obra inteira. */
export const milestoneLocalIds = (draft: Pick<NewActivityDraft, 'localIds'>): (string | null)[] =>
  (draft.localIds ?? []).map(id => (id === WHOLE_WORK ? null : id));
/** A predecessora do marco é um serviço (no mesmo local de cada marco) quando ele vai para mais de um local. */
export const milestoneByService = (draft: Pick<NewActivityDraft, 'localIds'>) => (draft.localIds ?? []).length > 1;

/** Um marco da janela: o local (nulo = obra inteira), a data que vai valer e a predecessora dele. */
export interface MilestonePlacement {
  localId: string | null;
  start: LocalDate;
  /** O bloco da predecessora; ausente = sem ligação, o marco fica na data digitada. */
  predecessorId?: string;
}
/** Onde cada marco vai e em que data (regra 18): com predecessora, a data sai da ligação (ligado por TI, o último
 * dia da predecessora; II, o início dela mais a espera...); sem ela, a digitada, no dia útil. Em vários locais, a
 * predecessora de cada marco é o bloco do serviço escolhido no mesmo local; local sem esse bloco fica sem ligação.
 * Indefinido enquanto a data digitada não vale. */
export function milestonePlacements(
  data: Pick<LobData, 'activities' | 'calendar'>,
  draft: NewActivityDraft,
): MilestonePlacement[] | undefined {
  if (!isDate(draft.start)) return undefined;
  const typed = nextWorkday(draft.start, data.calendar);
  const link = { type: draft.linkType ?? 'TI', lagDays: Number.isInteger(draft.lagDays) ? draft.lagDays : 0 };
  const byService = milestoneByService(draft);
  return milestoneLocalIds(draft).map(localId => {
    const predecessor = byService
      ? draft.predecessorServiceId
        ? data.activities
            .filter(a => a.serviceId === draft.predecessorServiceId && a.localId === localId)
            .sort((a, b) => a.start.localeCompare(b.start))[0]
        : undefined
      : draft.predecessorId
        ? data.activities.find(a => a.id === draft.predecessorId)
        : undefined;
    if (!predecessor) return { localId, start: typed };
    return { localId, start: linkMinimumStart(link, predecessor, 0, data.calendar), predecessorId: predecessor.id };
  });
}

/** O motivo de não poder criar ainda, ou `undefined` quando está tudo certo. */
export function newActivityProblem(data: Pick<LobData, 'services' | 'locals' | 'activities'>, draft: NewActivityDraft): string | undefined {
  const milestone = isMilestoneDraft(draft);
  const what = milestone ? 'marco' : 'serviço';
  if (!draft.serviceId) return milestone ? 'Escolha o marco ou crie um novo.' : 'Escolha o serviço.';
  if (draft.serviceId === NEW_SERVICE) {
    const name = draft.newName.trim();
    if (!name) return `Dê um nome ao ${what} novo.`;
    if (name.length > LOB_LIMITS.name) return `Nome do ${what} com até ${LOB_LIMITS.name} caracteres.`;
    const same = data.services.find(s => normalizeName(s.name) === normalizeName(name));
    if (same)
      return !!same.milestone === milestone
        ? `O ${what} ${same.name} já existe: escolha-o na lista.`
        : `Já existe ${same.milestone ? 'o marco' : 'o serviço'} ${same.name}: use outro nome.`;
  } else {
    const service = data.services.find(s => s.id === draft.serviceId);
    if (!service) return 'Serviço não encontrado. Recarregue a página.';
    // O serviço de marco só tem blocos de duração zero, e o comum, de um dia útil para cima (regra 17).
    if (!!service.milestone !== milestone)
      return milestone ? `${service.name} não é um marco: escolha um marco da lista.` : `${service.name} é um marco: escolha o Tipo Marco.`;
  }
  if (milestone) {
    const ids = draft.localIds ?? [];
    if (!ids.length) return 'Escolha o local ou a obra inteira.';
    if (ids.includes(WHOLE_WORK) && ids.length > 1) return 'A obra inteira vale sozinha: desmarque os locais ou a obra inteira.';
    if (ids.some(id => id !== WHOLE_WORK && !data.locals.some(l => l.id === id))) return 'Local não encontrado. Recarregue a página.';
    const taken = takenLocals(data.activities, draft.serviceId);
    const repeated = ids.find(id => taken.has(id));
    if (repeated)
      return repeated === WHOLE_WORK
        ? 'Este marco já está na obra inteira.'
        : `Este marco já está em ${data.locals.find(l => l.id === repeated)?.name ?? 'um dos locais'}.`;
    if (data.activities.length + ids.length > LOB_LIMITS.activities) return `A obra aceita no máximo ${LOB_LIMITS.activities} blocos.`;
    if (!isDate(draft.start)) return 'Informe a data do marco.';
    if (draft.deadline && !isDate(draft.deadline)) return 'Data do prazo inválida.';
  } else {
    if (!draft.localId) return 'Escolha o local.';
    if (!data.locals.some(l => l.id === draft.localId)) return 'Local não encontrado. Recarregue a página.';
    if (takenLocals(data.activities, draft.serviceId).has(draft.localId)) return 'Este serviço já tem um bloco neste local.';
    if (!isDate(draft.start)) return 'Informe a data de início.';
    if (!Number.isInteger(draft.durationDays) || draft.durationDays < 1 || draft.durationDays > LOB_LIMITS.durationDays)
      return `Duração de 1 a ${LOB_LIMITS.durationDays} dias úteis.`;
  }
  if (!Number.isInteger(draft.lagDays) || Math.abs(draft.lagDays) > LOB_LIMITS.lagDays)
    return `Espera de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`;
  if (milestone && milestoneByService(draft)) {
    if (draft.predecessorServiceId && !data.services.some(s => s.id === draft.predecessorServiceId)) return 'Predecessora não encontrada.';
  } else if (draft.predecessorId && !data.activities.some(a => a.id === draft.predecessorId)) return 'Predecessora não encontrada.';
  return undefined;
}

// ─── Gravação (16/12/2026) ───────────────────────────────────────────────────────

/** Uma ligação da tarefa nova com a predecessora. */
export interface NewActivityLink {
  activityId: string;
  lagDays: number;
  /** Ausente = TI. */
  linkType?: LobLinkType;
}
/** O que a janela entrega para gravar. */
export interface NewActivityInput {
  service: { id: string } | { name: string; color: string; milestone?: boolean };
  /** O local do bloco; no marco, o do primeiro (nulo = obra inteira). */
  localId: string | null;
  start: LocalDate;
  durationDays: number;
  predecessor?: NewActivityLink;
  /** Marco (16/12/2026): um por local, cada um com a data e a predecessora dele, todos com duração zero e o mesmo
   * prazo. Ausente = um bloco só, em `localId`. */
  milestones?: { localId: string | null; start: LocalDate; predecessor?: NewActivityLink }[];
  /** Prazo do marco (regra 19). */
  deadline?: LocalDate;
}
export interface NewActivityResult {
  /** Os blocos (ou marcos) criados, na ordem pedida. */
  blocks: LobActivity[];
  /** O aviso para a pessoa, pronto. */
  title: string;
  description: string;
  /** Algo ficou de fora (um marco ou uma ligação): o aviso sai em vermelho. */
  failed: boolean;
}
const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Falha na comunicação com o servidor.');

/** Grava a "Nova tarefa": o serviço novo (se for o caso, de marco, com `milestone`), um bloco por local (no marco,
 * duração zero, local nulo para a obra inteira e o prazo) e a ligação de cada um, nessa ordem. O tipo só vai quando
 * não é TI (ausente, o servidor grava TI). Se o primeiro bloco falhar, lança o erro (a janela continua aberta com o
 * motivo); o que falhar depois dele fica no aviso, e o que já foi gravado fica. Quem chama passa o `execute` da
 * Linha de Balanço (o mesmo dos outros comandos). */
export async function submitNewActivity(
  input: NewActivityInput,
  context: { workId: string; execute: (command: LobCommand) => Promise<LobResponse> },
): Promise<NewActivityResult> {
  const { workId, execute } = context;
  const milestone = !!input.milestones;
  let serviceId: string;
  if ('id' in input.service) serviceId = input.service.id;
  else {
    const name = input.service.name.trim();
    const response = await execute({
      type: 'create_service',
      workId,
      name,
      color: input.service.color,
      ...(input.service.milestone ? { milestone: true } : {}),
    });
    const created = response.available ? response.services.find(x => normalizeName(x.name) === normalizeName(name)) : undefined;
    if (!created) throw new Error('O serviço foi criado, mas não voltou do servidor. Recarregue a página.');
    serviceId = created.id;
  }
  const placements = input.milestones ?? [{ localId: input.localId, start: input.start, predecessor: input.predecessor }];
  const blocks: LobActivity[] = [];
  const problems: string[] = [];
  for (const place of placements) {
    let response: LobResponse;
    try {
      response = await execute({
        type: 'create_activity',
        workId,
        serviceId,
        localId: place.localId,
        start: place.start,
        durationDays: milestone ? 0 : input.durationDays,
        ...(milestone && input.deadline ? { deadline: input.deadline } : {}),
      });
    } catch (error) {
      if (!blocks.length) throw error;
      problems.push(`um marco não foi criado: ${errorText(error)}`);
      continue;
    }
    const block = response.available ? response.activities.find(a => a.serviceId === serviceId && a.localId === place.localId) : undefined;
    if (!block) continue;
    blocks.push(block);
    const link = place.predecessor;
    if (link)
      try {
        await execute({
          type: 'add_dependency',
          workId,
          predecessorId: link.activityId,
          successorId: block.id,
          lagDays: link.lagDays,
          kind: 'fs',
          ...(link.linkType && link.linkType !== 'TI' ? { linkType: link.linkType } : {}),
        });
      } catch (error) {
        problems.push(milestone ? `uma predecessora não foi ligada: ${errorText(error)}` : errorText(error));
      }
  }
  if (!milestone)
    return {
      blocks,
      title: 'Tarefa criada',
      description: problems.length
        ? `O bloco foi criado, mas a predecessora não: ${problems[0]}`
        : 'O bloco já está no gráfico. Duração, predecessoras e equipe se ajustam no painel dele.',
      failed: problems.length > 0,
    };
  return {
    blocks,
    title: blocks.length > 1 ? `${blocks.length} marcos criados` : 'Marco criado',
    description: problems.length
      ? `Criado, mas ${problems.join('; ')}.`
      : 'O marco já está no gráfico: losango no local, ou linha vertical na obra inteira. Data, prazo e ligações se ajustam na janela dele.',
    failed: problems.length > 0,
  };
}
