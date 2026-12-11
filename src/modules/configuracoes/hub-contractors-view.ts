import {
  contractorKey,
  contractorLinksView,
  hubChoicesFor,
  isOwnContractor,
  WORK_CONTRACTORS_MESSAGES,
  type CompanyLinkRow,
  type ContractorLinksView,
  type HubChoice,
  type HubContractor,
  type WorkContractorsResponse,
} from '@/domain/hub-contractors';

/** Regras de tela da ligação dos empreiteiros ao portal do Hub em "Empreiteiros e equipes" (10/12/2026, modelo
 * "Empreiteiros ligados ao portal"). A situação de cada empresa vem de `contractorLinksView`, no domínio; aqui fica o
 * que a tela precisa por cima dela: se dá para ligar, o aviso da faixa, as sugestões do lote, o filtro "Só não
 * ligados", os textos de contagem e o plano do "Cadastrar na obra". */

/** A âncora da faixa "Portal do Hub": o painel de NCs do curto prazo leva para `configuracoes#portal-hub`. */
export const PORTAL_ANCHOR = 'portal-hub';

/** "Cadastrar na obra" cria o empreiteiro do portal com uma equipe só, que a obra ajusta depois na lista. */
export const REGISTER_TEAM = { name: 'Geral', weeklyCapacity: 1 } as const;

export interface HubPortalView extends ContractorLinksView {
  /** Migração aplicada e portal lido: a coluna mostra a situação de cada empresa e as ações. Sem isso, só as
   * ligações já gravadas aparecem, sem ações. */
  linkable: boolean;
  /** O aviso da faixa quando não dá para ligar (migração faltando ou portal fora do ar). */
  notice?: string;
  /** O portal foi lido, mas não tem nenhum empreiteiro nesta obra. */
  emptyHub: boolean;
  byKey: Map<string, CompanyLinkRow>;
  /** As sugestões pelo nome, no formato do comando `link_contractors`. */
  suggestions: { company: string; hubId: string }[];
  /** As chaves das empresas no cadastro: ligação de empresa que saiu não prende o empreiteiro na janela. */
  liveKeys: Set<string>;
  /** Ligadas sobre as empresas que se ligam (sem a mão de obra própria), de 0 a 100. */
  percent: number;
}

/** A situação das empresas do cadastro (a `key` de `groupTeamsByCompany` é igual a `contractorKey`). */
export function hubPortalView(response: WorkContractorsResponse, companies: readonly { key: string; company: string }[]): HubPortalView {
  const hubRead = response.hub;
  const linkable = response.available && hubRead.status === 'ok';
  const contractors = hubRead.status === 'ok' ? hubRead.contractors : [];
  const base = contractorLinksView(companies, response.links, linkable ? contractors : []);
  const notice = !response.available ? WORK_CONTRACTORS_MESSAGES.migration : hubRead.status !== 'ok' ? hubRead.message : undefined;
  const { linked, companies: total } = base.counts;
  return {
    ...base,
    linkable,
    notice,
    emptyHub: linkable && contractors.length === 0,
    byKey: new Map(base.rows.map(row => [row.companyKey, row])),
    suggestions: base.rows
      .filter(row => row.state === 'suggested' && row.hub)
      .map(row => ({ company: row.company, hubId: row.hub!.hubId })),
    liveKeys: new Set(companies.map(c => c.key).filter(Boolean)),
    percent: total ? Math.round((linked / total) * 100) : 0,
  };
}

/** O filtro "Só não ligados": fica a empresa que ainda pode ser ligada (sem ligação ou com sugestão). Própria e
 * "Empresa não informada" saem. */
export function needsLink(view: HubPortalView, companyKey: string) {
  const state = view.byKey.get(companyKey)?.state;
  return state === 'unlinked' || state === 'suggested';
}

/** A janela "Ligar ao portal…" de uma empresa: os empreiteiros do portal, os parecidos primeiro. */
export function pickerChoices(view: HubPortalView, response: WorkContractorsResponse, company: string, search: string): HubChoice[] {
  if (response.hub.status !== 'ok') return [];
  return hubChoicesFor(company, response.links, response.hub.contractors, search, view.liveKeys);
}

/** A escolha que a janela já traz marcada: na empresa sem ligação, o único parecido livre (a sugestão); ao trocar,
 * nenhuma, para a troca ser uma escolha. */
export function preselectedChoice(choices: readonly HubChoice[], currentHubId?: string): string | undefined {
  if (currentHubId) return undefined;
  const similar = choices.filter(choice => choice.similar && !choice.takenBy);
  return similar.length === 1 ? similar[0].contractor.hubId : undefined;
}

/** O "Cadastrar na obra" de um empreiteiro que está no portal e não no cadastro: o empreiteiro nasce com a razão
 * social do portal. Recusa quando já há empresa com essa chave (ligar a ela trocaria a ligação dela sem aviso) e a
 * mão de obra própria. */
export function registerPlan(
  contractor: HubContractor,
  companies: readonly { key: string; company: string }[],
): { company: string } | { error: string } {
  const company = contractor.name.replace(/\s+/g, ' ').trim();
  if (!company) return { error: 'O portal não informou a razão social deste empreiteiro.' };
  if (isOwnContractor(company)) return { error: 'Mão de obra própria não se liga ao portal.' };
  const key = contractorKey(company);
  const existing = companies.find(c => c.key === key);
  if (existing) return { error: `${existing.company} já está no cadastro da obra. Use "Ligar ao portal…" na linha dele.` };
  return { company };
}

// ─── Textos ────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const linkedLabel = (counts: { linked: number; companies: number }) =>
  `${counts.linked} de ${counts.companies} ${counts.companies === 1 ? 'ligado' : 'ligados'}`;

export const suggestionsLabel = (n: number) => plural(n, 'sugestão pelo nome', 'sugestões pelo nome');

export const linkSuggestionsLabel = (n: number) => (n === 1 ? 'Ligar a sugestão' : `Ligar as ${n} sugestões`);

/** NCs abertas na FVS; vazio quando a consulta não informou. */
export function openNcsLabel(openNcs: number | null | undefined) {
  if (openNcs === null || openNcs === undefined) return '';
  return openNcs === 0 ? 'nenhuma NC aberta' : plural(openNcs, 'NC aberta', 'NCs abertas');
}

/** As marcas do Hub: "inativo no Hub" (continua vinculado à obra) e "sem vínculo com a obra no Hub" (tem NC na obra
 * sem estar vinculado a ela). Vazio sem marca. */
export function hubFlagsLabel(contractor: Pick<HubContractor, 'inactive' | 'unlinked'> | null | undefined) {
  return [contractor?.inactive ? 'inativo no Hub' : '', contractor?.unlinked ? 'sem vínculo com a obra no Hub' : '']
    .filter(Boolean)
    .join(' · ');
}

/** Colaboradores ativos no portal do SST; vazio quando a consulta não informou. */
export function activeWorkersLabel(activeWorkers: number | null | undefined) {
  if (activeWorkers === null || activeWorkers === undefined) return '';
  return activeWorkers === 0 ? 'nenhum colaborador ativo' : plural(activeWorkers, 'colaborador ativo', 'colaboradores ativos');
}

export const linkedManyLabel = (n: number) =>
  n === 1 ? '1 empreiteiro ligado ao portal pelo nome.' : `${n} empreiteiros ligados ao portal pelo nome.`;
