import type { PlanningData, Team } from '../domain/entities';
import type { SnapshotScope } from './ports/planning-repository';
import { baseScope, planningReadScope } from './use-cases/command-scope';
import type { Planning } from './use-cases/get-planning';
import { scopePlanning, slimForModules } from './use-cases/scope-planning';

/** Sinal barato de mudança do planejamento: `planning_meta.version` sobe a cada `commit_planning`.
 * Antes, cada aba aberta baixava o planejamento inteiro (3,9 MB; ~350 KB comprimidos) a cada 2 min,
 * ao voltar para a aba e depois de cada comando, e com poucos usuários isso estourava a cota grátis
 * de tráfego da Vercel e do Supabase (12/10/2026). Agora a tela confere a versão (uns bytes) e só
 * baixa tudo quando ela mudou. Funções puras: o provedor e os testes usam as mesmas. */

/** Decide se vale baixar o planejamento inteiro. Sem versão conhecida (nunca carregou, ou a leitura
 * que antecedeu a carga falhou) ou sem versão atual (a conferência falhou) a resposta é recarregar:
 * a carga completa é quem sabe marcar os dados como desatualizados e restabelecer a base. */
export function shouldReload(lastVersion: number | undefined, currentVersion: number | undefined): boolean {
  if (lastVersion === undefined || currentVersion === undefined) return true;
  return lastVersion !== currentVersion;
}

/** Lê a versão da resposta de `/api/planning/version`; qualquer outra coisa é "desconhecida". */
export function parseVersion(body: unknown): number | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { version } = body as { version?: unknown };
  return typeof version === 'number' && Number.isFinite(version) ? version : undefined;
}

/** Depois de um comando, a resposta traz a versão gravada. Se ela é exatamente a conhecida + 1, a única
 * gravação desde a última carga foi a nossa, e a projeção local (`applyCommandLocally`) já é o que o
 * banco tem: não vale baixar os 3,9 MB nem redesenhar a planilha. Qualquer outra situação (versão
 * desconhecida, resposta sem versão, salto maior porque alguém gravou no meio) pede a recarga. */
export function confirmsOwnWrite(lastVersion: number | undefined, committedVersion: unknown): boolean {
  if (lastVersion === undefined) return false;
  return typeof committedVersion === 'number' && Number.isFinite(committedVersion) && committedVersion === lastVersion + 1;
}

/** Recarga adiada (22/12/2026). A versão é uma só para todas as obras: com dezenas de pessoas gravando,
 * a resposta de um comando quase nunca é "a conhecida + 1", e cada apontamento projetado na tela ainda
 * baixava o planejamento inteiro logo em seguida. Quando o comando já está projetado, a recarga espera
 * a pessoa parar de gravar: este tempo depois do último comando. */
export const DEFERRED_RELOAD_AFTER = 15_000;
/** Teto do adiamento, contado do primeiro comando adiado: quem aponta sem parar ainda recebe o que os
 * outros gravaram a cada minuto. */
export const DEFERRED_RELOAD_MAX = 60_000;
/** Chegou a hora com uma gravação em curso: nova tentativa depois disto, para a resposta dela não
 * competir com a recarga. */
export const DEFERRED_RELOAD_RETRY = 1_000;

/** Em quantos milissegundos a recarga adiada deve tentar de novo; 0 quer dizer "recarregue agora".
 * Tempos em milissegundos do mesmo relógio (`Date.now()`). `firstDeferredAt` é o primeiro adiamento
 * ainda sem recarga; `lastCommandAt`, o comando adiado mais recente. */
export function deferredReloadDelay(input: { firstDeferredAt: number; lastCommandAt: number; now: number; writing: boolean }): number {
  const due = Math.min(input.lastCommandAt + DEFERRED_RELOAD_AFTER, input.firstDeferredAt + DEFERRED_RELOAD_MAX);
  const wait = Math.max(0, due - input.now);
  return wait === 0 && input.writing ? DEFERRED_RELOAD_RETRY : wait;
}

/** `If-None-Match` contra o ETag da resposta, pela comparação fraca (RFC 9110): o prefixo `W/` não
 * conta, e o cabeçalho pode trazer vários, separados por vírgula. O ETag de `/api/planning` é fraco de
 * propósito: quem comprime no caminho (o Next, a Cloudflare) mantém o fraco e pode trocar ou tirar o
 * forte. `*` não é atendido: a tela sempre manda o ETag que recebeu, e na dúvida vai o corpo inteiro. */
export function etagMatches(ifNoneMatch: string | null | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const opaque = (value: string) => value.trim().replace(/^W\//, '');
  const wanted = opaque(etag);
  return wanted.length > 2 && ifNoneMatch.split(',').some(candidate => opaque(candidate) === wanted);
}

// ——— Planejamento por obra (23/12/2026) ———
// `GET /api/planning` devolvia as coleções pesadas de TODAS as obras da pessoa: para o admin, 15,8 MB (as
// 25 mil linhas do curto prazo de dez obras), baixados e interpretados a cada recarga, quando dentro de
// uma obra a tela só usa a fatia dela (1 a 3,5 MB). Agora a tela de uma obra pede `?obra=<id>` e recebe
// as coleções pesadas só dela; obras, usuários e equipes continuam vindo de todas as obras da pessoa
// (menu, lista de obras, configurações). As telas de carteira (lista de obras, Dashboard geral)
// continuam pedindo tudo. A versão do planejamento segue uma só para todas as obras.
//
// Ficam aqui, e não num arquivo próprio, as duas metades: a leitura do servidor (`readPlanningData`, que a
// rota e os testes chamam) e as decisões puras do provedor (qual carga o endereço pede, se o que está em
// memória serve, o que fazer ao trocar de endereço), para os testes exercitarem o mesmo código da tela.

/** O que uma carga do planejamento traz nas coleções pesadas: as de todas as obras da pessoa, ou só as
 * de uma. Obras, usuários e equipes vêm iguais nas duas. */
export type PlanningScope = 'all' | { workId: string };
/** O que a tela de um endereço precisa. `any`: a tela só lê obras, usuários e equipes, e qualquer
 * carga serve (Configurações, abas Acessos/Estoque/Suprimentos do Dashboard geral). */
export type PlanningNeed = PlanningScope | 'any';

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** A carga que o endereço pede. `/obras/<id>/…`: a da obra (levantamento de 23/12/2026: toda tela de
 * dentro de uma obra filtra pelo id do endereço). Configurações e as abas do Dashboard geral que têm
 * API própria: qualquer uma, para sair de uma obra e abrir Configurações não baixar o planejamento
 * inteiro à toa. Todo o resto, a completa, como sempre foi: a lista de obras e o Dashboard geral
 * comparam obras, as páginas de impressão (`/imprimir/…`) ficam como estavam, e endereço novo que
 * ninguém classificou aqui recebe tudo, que é o lado seguro. */
export function planningNeedOf(pathname: string): PlanningNeed {
  const work = pathname.match(/^\/obras\/([^/]+)/)?.[1];
  if (work) return { workId: decoded(work) };
  if (pathname === '/configuracoes' || pathname.startsWith('/configuracoes/')) return 'any';
  if (pathname.startsWith('/dashboard/')) return 'any';
  return 'all';
}

export function sameScope(a: PlanningScope, b: PlanningScope): boolean {
  return a === 'all' || b === 'all' ? a === b : a.workId === b.workId;
}

/** O que está em memória (`memory`) atende a tela (`need`)? A carga completa atende qualquer tela: é
 * um superconjunto, e quem entra numa obra vindo da lista de obras vê a tela na hora, como antes. A
 * carga de uma obra só atende aquela obra (e as telas que não leem coleção pesada). É também a regra
 * de descarte de resposta atrasada: a resposta da obra A nunca é mostrada com a tela na obra B, nem
 * numa tela de carteira. */
export function serves(memory: PlanningScope, need: PlanningNeed): boolean {
  if (need === 'any' || memory === 'all') return true;
  return need !== 'all' && memory.workId === need.workId;
}

/** A carga a pedir agora. Tela de obra: a da obra, mesmo com a completa em memória (a recarga seguinte
 * já baixa só a fatia). Tela de carteira: a completa. Tela que aceita qualquer uma: a mesma que está em
 * memória (ou voando), e a completa se não há nenhuma, como sempre foi ao abrir Configurações direto.
 * `refused`: obras que o servidor recusou nesta sessão (excluída, acesso retirado, endereço errado);
 * para elas vale a completa, e a tela mostra "Obra não encontrada" como antes. */
export function scopeToLoad(need: PlanningNeed, held: PlanningScope | undefined, refused: ReadonlySet<string> = new Set()): PlanningScope {
  const wanted = need === 'any' ? (held ?? 'all') : need;
  return wanted !== 'all' && refused.has(wanted.workId) ? 'all' : wanted;
}

/** Endereço da carga. Sem parâmetro, a rota responde exatamente como antes desta mudança. */
export function planningUrl(scope: PlanningScope): string {
  return scope === 'all' ? '/api/planning' : `/api/planning?obra=${encodeURIComponent(scope.workId)}`;
}

/** O que o provedor faz quando o endereço passa a pedir outra carga (e na abertura, com tudo vazio).
 * - `drop`: o que está em memória não atende a tela nova e sai (a base, com obras, usuários e equipes,
 *   fica: cabeçalho e menu não piscam). A tela volta ao estado de "ainda não carregou", e é esse estado,
 *   já conhecido, que rege a versão dali em diante: versão conhecida indefinida, nenhum comando
 *   projetado nem confirmado pela versão, toda conferência recarrega.
 * - `supersede`: a carga que está voando é de outro recorte; a resposta dela é descartada.
 * - `load`: `loud` mostra o carregamento normal da tela (não há dado que sirva); `silent` recarrega por
 *   trás do que continua valendo na tela (a carga descartada podia ser a recarga de um comando: sem pedir
 *   outra, a tela ficaria sem ele até a próxima conferência). */
export function planNeedChange(input: {
  need: PlanningNeed;
  memory?: PlanningScope;
  flying?: PlanningScope;
  refused?: ReadonlySet<string>;
}): { drop: boolean; supersede: boolean; load: 'no' | 'silent' | 'loud' } {
  const { need, memory, flying, refused } = input;
  const drop = memory !== undefined && !serves(memory, need);
  const kept = drop ? undefined : memory;
  if (!flying) return { drop, supersede: false, load: kept ? 'no' : 'loud' };
  // Tela que aceita qualquer carga fica com a que já vem vindo, seja qual for.
  if (need === 'any' || sameScope(flying, scopeToLoad(need, undefined, refused))) return { drop, supersede: false, load: 'no' };
  return { drop, supersede: true, load: kept ? 'silent' : 'loud' };
}

/** O planejamento só com o que toda carga traz igual (obras, usuários e equipes) e o resto vazio, na
 * forma de `/api/planning/base`. É o que `usePlanningBase` entrega enquanto a carga da tela nova não
 * chega, tirado da carga que estava em memória. */
export function lightPlanning(planning: Planning): Planning {
  const { works, users, teams } = planning.data;
  const empty = Object.fromEntries(Object.keys(planning.data).map(key => [key, []])) as unknown as PlanningData;
  return { data: { ...empty, works, users, teams }, today: planning.today, wagons: [] };
}

/** As coleções pesadas só de uma obra, pela mesma cadeia de `scopePlanning` (vagão pela sequência,
 * atividade pelo vagão, vínculo com as duas pontas à vista…). Obras, usuários, equipes e histórico ficam
 * como vieram. O objeto é montado campo a campo de propósito: coleção nova em `PlanningData` sem linha
 * aqui não compila. */
export function heavyOfWork(data: PlanningData, workId: string): PlanningData {
  const sequences = data.sequences.filter(s => s.workId === workId);
  const sequenceIds = new Set(sequences.map(s => s.id));
  const wagons = data.wagons.filter(w => sequenceIds.has(w.sequenceId));
  const wagonIds = new Set(wagons.map(w => w.id));
  const activities = data.activities.filter(a => wagonIds.has(a.wagonId));
  const activityIds = new Set(activities.map(a => a.id));
  const pendingItems = data.pendingItems.filter(p => wagonIds.has(p.wagonId));
  const pendingIds = new Set(pendingItems.map(p => p.id));
  const plans = data.plans.filter(p => p.workId === workId);
  const planIds = new Set(plans.map(p => p.id));
  const planTasks = data.planTasks.filter(t => planIds.has(t.planId));
  const taskIds = new Set(planTasks.map(t => t.id));
  const ifcModels = data.ifcModels.filter(m => m.workId === workId);
  const modelIds = new Set(ifcModels.map(m => m.id));
  // Campo a campo, para que uma coleção nova no planejamento não compile sem a linha dela aqui.
  const cut: PlanningData = {
    works: data.works,
    users: data.users,
    teams: data.teams,
    history: data.history,
    locations: data.locations.filter(l => l.workId === workId),
    sequences,
    wagons,
    activities,
    criteria: data.criteria.filter(c => activityIds.has(c.activityId)),
    pendingItems,
    restrictions: data.restrictions.filter(r => wagonIds.has(r.wagonId)),
    releases: data.releases.filter(r => wagonIds.has(r.wagonId)),
    debts: data.debts.filter(d => pendingIds.has(d.pendingItemId)),
    progressEntries: data.progressEntries.filter(p => activityIds.has(p.activityId)),
    commitments: data.commitments.filter(c => c.workId === workId),
    baselines: data.baselines.filter(b => b.workId === workId),
    dependencies: data.dependencies.filter(d => activityIds.has(d.predecessorId) && activityIds.has(d.successorId)),
    plans,
    planTasks,
    planDependencies: data.planDependencies.filter(d => taskIds.has(d.predecessorId) && taskIds.has(d.successorId)),
    ifcModels,
    ifcVersions: data.ifcVersions.filter(v => modelIds.has(v.modelId)),
    linkRules: data.linkRules.filter(r => r.workId === workId),
  };
  // Na ordem dos campos de `data`: quem só tem esta obra recebe o mesmo corpo (e o mesmo ETag) da carga
  // completa, e a ordem dos campos entra no corpo.
  return { ...data, ...cut };
}

/** As equipes de todas as obras da pessoa (`all`, da leitura leve), na ordem em que vieram, com as da
 * obra trocadas pelas que chegaram junto com as linhas pesadas dela (`own`), que são as que essas linhas
 * citam. Equipe da obra criada entre as duas leituras entra no fim; a apagada entre elas sai. */
function teamsWithWork(own: Team[], all: Team[], workId: string): Team[] {
  const mine = new Map(own.filter(team => team.workId === workId).map(team => [team.id, team]));
  const merged: Team[] = [];
  for (const team of all) {
    const same = team.workId === workId ? mine.get(team.id) : team;
    if (same) merged.push(same);
    mine.delete(team.id);
  }
  return [...merged, ...mine.values()];
}

/** A obra pedida em `?obra=` não está entre as da pessoa: a rota responde 403, como as demais. */
export class PlanningWorkDenied extends Error {
  constructor() {
    super('Você não tem acesso a esta obra.');
    this.name = 'PlanningWorkDenied';
  }
}

/** Quem está lendo: o perfil da sessão e o que o acesso dele libera. */
export interface PlanningReader {
  actorId: string;
  workIds: string[];
  developer: boolean;
  modules: readonly string[];
}

/** Os dados que `GET /api/planning` devolve, antes de `getPlanning`. `read` é a leitura do repositório.
 *
 * Sem `workId`, exatamente o de antes: a leitura que `planningReadScope` escolhe, o recorte de acesso
 * (`scopePlanning`) e, fora do desenvolvimento, o recorte por módulo (`slimForModules`).
 *
 * Com `workId` (uma obra da pessoa; outra é recusada antes de qualquer leitura), as coleções pesadas são
 * lidas só daquela obra: a `planning_snapshot` recebe uma obra em vez de todas, e o banco deixa de montar
 * os megabytes das outras. Ela devolve as equipes só das obras pedidas, então as das demais obras da
 * pessoa vêm da leitura leve (`baseScope`), em paralelo; quem só tem aquela obra dispensa a segunda
 * leitura. Depois passam os mesmos recortes da carga completa, na mesma ordem, com `heavyOfWork` no
 * meio: no banco sem a função (`planning_snapshot` ausente, leitura por tabela) a leitura vem inteira, e
 * é ele que deixa só a obra. Quem só lê a base (`planningReadScope` devolve o recorte leve) recebe a
 * mesma resposta com ou sem obra: as coleções pesadas já saem vazias.
 *
 * As duas leituras não são um instantâneo só. Uma gravação entre elas pode deixar uma equipe de OUTRA
 * obra adiantada ou atrasada em relação ao resto; a versão que a tela leu ANTES de pedir a carga é
 * anterior às duas, então a conferência seguinte recarrega, como em qualquer gravação no meio de uma
 * carga. As equipes da própria obra vêm sempre da mesma leitura das linhas que as citam. */
export async function readPlanningData(
  read: (scope: SnapshotScope) => Promise<PlanningData>,
  reader: PlanningReader,
  workId?: string,
): Promise<PlanningData> {
  if (workId !== undefined && !reader.workIds.includes(workId)) throw new PlanningWorkDenied();
  const trim = reader.developer ? (data: PlanningData) => data : (data: PlanningData) => slimForModules(data, reader.modules);
  const whole = planningReadScope(reader.workIds, reader);
  if (workId === undefined || whole.commitments) return trim(scopePlanning(await read(whole), reader.actorId));
  const alone = reader.workIds.every(id => id === workId);
  const [own, light] = await Promise.all([read({ workIds: [workId] }), alone ? undefined : read(baseScope(reader.workIds))]);
  const merged = light ? { ...own, teams: teamsWithWork(own.teams, light.teams, workId) } : own;
  return trim(heavyOfWork(scopePlanning(merged, reader.actorId), workId));
}
