import { histogramCompany, isAtr, sameCompany } from './presence';
import { isOwnCompany, isRegisteredCompany } from './headcount';

/** Empreiteiros da obra ligados ao cadastro único do Hub de Engenharia (10/12/2026, etapa 2 da proposta "NCs da FVS
 * na semana do curto prazo", modelo "Empreiteiros ligados ao portal" aprovado pelo usuário em 10/12/2026).
 *
 * A FVS, o portal do SST e o Auditor usam a mesma tabela de empreiteiros do Hub, com CNPJ obrigatório; a ficha e a NC
 * da FVS guardam o id dessa tabela (o "id do Hub"). O cadastro "Empreiteiros e equipes" do Obra 360 é texto livre por
 * equipe (`Team.company`). A ligação guarda, por obra, qual empreiteiro do Hub é cada empresa do cadastro
 * (`work_contractors`, migração 0074): um para um (decisão E1), sugerida pelo nome e confirmada com um clique (E2).
 *
 * Aqui ficam os tipos que a rota `/api/work-contractors` devolve e as regras puras: a chave da empresa, a situação de
 * cada empresa (ligada, sugestão, não ligada, própria), quem está no Hub sem cadastro na obra, a validação de uma
 * ligação nova e a empresa que o painel de NCs usa para um empreiteiro do Hub. */

// ─── Tipos ──────────────────────────────────────────────────────────────────────

/** Uma empresa do cadastro da obra ligada a um empreiteiro do Hub. */
export interface ContractorLink {
  workId: string;
  /** `contractorKey(company)`: a ligação segue a empresa mesmo quando a grafia muda só em acento, caixa ou espaço. */
  companyKey: string;
  /** A grafia do cadastro no momento da ligação. */
  company: string;
  hubId: string;
  /** Só dígitos, 14. Nulo quando o Hub não devolveu. */
  cnpj: string | null;
  /** Razão social no Hub. */
  hubName: string;
  linkedBy: string | null;
  linkedAt: string;
}

/** Um empreiteiro do Hub ligado à obra, como a leitura do servidor monta (consulta `empreiteiros` da FVS e
 * `sst_empresas` do portal do SST, juntas pelo id do Hub). */
export interface HubContractor {
  hubId: string;
  name: string;
  cnpj: string | null;
  /** NCs pendentes na FVS em que ele é quem corrige (aberta e em correção); nulo quando a consulta não informou. */
  openNcs: number | null;
  /** Colaboradores ativos no portal do SST; nulo quando a consulta não informou. */
  activeWorkers: number | null;
  /** O Hub marca o empreiteiro como inativo, mas ele continua vinculado à obra (`ativo = false`). */
  inactive?: boolean;
  /** Tem NC na obra sem estar vinculado a ela no Hub (`vinculado_a_obra = false`) nem ter gente no portal do SST. */
  unlinked?: boolean;
}

export type HubContractorsRead =
  { status: 'ok'; readAt: string; contractors: HubContractor[] } | { status: 'unavailable'; message: string };

/** O que `GET /api/work-contractors?workId=` devolve. `available: false` = a migração 0074 não foi aplicada: a seção
 * avisa e o painel de NCs continua casando só pelo nome. */
export interface WorkContractorsResponse {
  available: boolean;
  links: ContractorLink[];
  hub: HubContractorsRead;
}

/** Os comandos de `POST /api/work-contractors`. O servidor completa CNPJ e razão social pela leitura do Hub (não
 * confia no navegador) e recusa empresa fora do cadastro da obra ou empreiteiro fora do Hub da obra. */
export type WorkContractorCommand =
  | { type: 'link_contractor'; workId: string; company: string; hubId: string }
  | { type: 'link_contractors'; workId: string; links: { company: string; hubId: string }[] }
  | { type: 'unlink_contractor'; workId: string; company: string };

export const WORK_CONTRACTORS_MESSAGES = {
  migration: 'Aplique a migração 0074_work_contractors.sql no Supabase para ligar os empreiteiros ao portal do Hub.',
  unconfigured: 'A leitura do portal do Hub não está configurada neste servidor (falta a chave da consulta).',
  unmatched: 'Esta obra não foi encontrada no Hub de Engenharia (FVS e portal do SST).',
} as const;

// ─── Chave e CNPJ ───────────────────────────────────────────────────────────────

/** A chave da empresa: sem acento, sem caixa e sem espaço repetido. É a mesma regra do cadastro de empreiteiros e do
 * fornecedor do curto prazo (`textKey`), repetida aqui porque o domínio não depende dos módulos de tela. */
export const contractorKey = (company: string) => company.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Só os dígitos do CNPJ, ou nulo se não tiver 14. */
export function cnpjDigits(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const digits = String(value).replace(/\D/g, '');
  return digits.length === 14 ? digits : null;
}

/** "12.345.678/0001-90"; vazio sem CNPJ. */
export function formatCnpj(cnpj: string | null | undefined): string {
  const digits = cnpjDigits(cnpj ?? '');
  if (!digits) return '';
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

/** Mão de obra própria ("ATR", "ATR MOZINE", "Própria") não se liga ao portal. */
export const isOwnContractor = (company: string) => isOwnCompany(company) || isAtr(company);

// ─── A situação de cada empresa ─────────────────────────────────────────────────

export type ContractorState = 'linked' | 'suggested' | 'unlinked' | 'own';

export interface CompanyLinkRow {
  companyKey: string;
  company: string;
  state: ContractorState;
  link?: ContractorLink;
  /** O empreiteiro do Hub da ligação (quando a leitura do Hub o trouxe) ou o da sugestão. */
  hub?: HubContractor;
  /** Mais de um empreiteiro do Hub com nome parecido: sem sugestão, a escolha é na janela. */
  ambiguous?: boolean;
}

export interface ContractorLinksView {
  rows: CompanyLinkRow[];
  /** Empreiteiros do Hub ligados à obra que não estão ligados nem sugeridos a nenhuma empresa do cadastro (os
   * inativos no Hub por último). */
  hubOnly: HubContractor[];
  counts: { companies: number; linked: number; suggested: number };
}

/** A situação de cada empresa do cadastro diante das ligações e da lista do Hub da obra.
 *
 * - Ligada: há ligação para a chave da empresa.
 * - Sugestão: um único empreiteiro do Hub, ainda não ligado, tem nome parecido (`sameCompany`, a regra da lista de
 *   presença), e ele não parece com nenhuma outra empresa sem ligação. Parecido com mais de um, ou mais de um
 *   parecido: sem sugestão (`ambiguous`), para ninguém ligar errado em lote.
 * - Própria: ATR e mão de obra própria; não entram na conta.
 * - Ligações cuja empresa saiu do cadastro são ignoradas (o servidor as apaga na próxima gravação). */
export function contractorLinksView(
  companies: readonly { key: string; company: string }[],
  links: readonly ContractorLink[],
  hub: readonly HubContractor[],
): ContractorLinksView {
  const present = companies.filter(c => c.key);
  const keys = new Set(present.map(c => c.key));
  const linkByKey = new Map(links.filter(l => keys.has(l.companyKey)).map(l => [l.companyKey, l]));
  const linkedHub = new Set([...linkByKey.values()].map(l => l.hubId));
  const hubById = new Map(hub.map(h => [h.hubId, h]));
  const free = hub.filter(h => !linkedHub.has(h.hubId));
  const open = present.filter(c => !linkByKey.has(c.key) && !isOwnContractor(c.company));
  const candidates = new Map(open.map(c => [c.key, free.filter(h => sameCompany(h.name, c.company))]));
  const suitors = new Map<string, number>();
  for (const list of candidates.values()) for (const h of list) suitors.set(h.hubId, (suitors.get(h.hubId) ?? 0) + 1);

  const suggested = new Set<string>();
  const rows: CompanyLinkRow[] = present.map(c => {
    const link = linkByKey.get(c.key);
    if (link) return { companyKey: c.key, company: c.company, state: 'linked', link, hub: hubById.get(link.hubId) };
    if (isOwnContractor(c.company)) return { companyKey: c.key, company: c.company, state: 'own' };
    const list = candidates.get(c.key) ?? [];
    if (list.length === 1 && suitors.get(list[0].hubId) === 1) {
      suggested.add(list[0].hubId);
      return { companyKey: c.key, company: c.company, state: 'suggested', hub: list[0] };
    }
    return { companyKey: c.key, company: c.company, state: 'unlinked', ...(list.length ? { ambiguous: true } : {}) };
  });
  const nameOf = new Map(open.map(c => [c.key, c.company]));
  const resembles = (h: HubContractor) => [...nameOf.values()].some(company => sameCompany(h.name, company));
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  const hubOnly = free
    .filter(h => !suggested.has(h.hubId) && !resembles(h))
    .sort((a, b) => Number(!!a.inactive) - Number(!!b.inactive) || (b.openNcs ?? 0) - (a.openNcs ?? 0) || collator.compare(a.name, b.name));
  const counted = rows.filter(r => r.state !== 'own');
  return {
    rows,
    hubOnly,
    counts: {
      companies: counted.length,
      linked: counted.filter(r => r.state === 'linked').length,
      suggested: counted.filter(r => r.state === 'suggested').length,
    },
  };
}

/** A janela "Ligar ao portal…": os empreiteiros do Hub da obra, os parecidos com a empresa primeiro, depois os
 * livres e por último os já ligados a outra empresa (que aparecem, mas não podem ser escolhidos). */
export interface HubChoice {
  contractor: HubContractor;
  similar: boolean;
  /** A empresa da obra que já usa este empreiteiro, se for outra. */
  takenBy?: string;
}
export function hubChoicesFor(
  company: string,
  links: readonly ContractorLink[],
  hub: readonly HubContractor[],
  search = '',
  liveKeys?: ReadonlySet<string>,
): HubChoice[] {
  const key = contractorKey(company);
  const takenBy = new Map(
    links.filter(l => l.companyKey !== key && (!liveKeys || liveKeys.has(l.companyKey))).map(l => [l.hubId, l.company]),
  );
  const term = contractorKey(search);
  const digits = search.replace(/\D/g, '');
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return hub
    .filter(h => !term || contractorKey(h.name).includes(term) || (digits.length >= 3 && (h.cnpj ?? '').includes(digits)))
    .map(h => ({ contractor: h, similar: sameCompany(h.name, company), takenBy: takenBy.get(h.hubId) }))
    .sort(
      (a, b) =>
        Number(!!a.takenBy) - Number(!!b.takenBy) ||
        Number(b.similar) - Number(a.similar) ||
        collator.compare(a.contractor.name, b.contractor.name),
    );
}

// ─── Validação de uma ligação nova ──────────────────────────────────────────────

/** As ligações que ficam depois de ligar `pairs` (cada par substitui a ligação anterior da mesma empresa: "Trocar").
 * Recusa, com a mensagem em português: empresa fora do cadastro, mão de obra própria, empreiteiro fora do Hub da
 * obra, o mesmo empreiteiro em duas empresas (no lote ou já ligado a outra). */
export function planContractorLinks(
  current: readonly ContractorLink[],
  pairs: readonly { company: string; hubId: string }[],
  context: { workId: string; companies: readonly string[]; hub: readonly HubContractor[]; actorId: string; now: string },
): { upserts: ContractorLink[] } {
  if (!pairs.length) throw new Error('Nenhuma ligação informada.');
  const spelling = new Map<string, string>();
  for (const company of context.companies) {
    const key = contractorKey(company);
    if (key && !spelling.has(key)) spelling.set(key, company.trim());
  }
  const hubById = new Map(context.hub.map(h => [h.hubId, h]));
  const owner = new Map(current.filter(l => spelling.has(l.companyKey)).map(l => [l.hubId, l.companyKey]));
  const seenKeys = new Set<string>();
  const upserts: ContractorLink[] = [];
  for (const pair of pairs) {
    const key = contractorKey(pair.company);
    const company = spelling.get(key);
    if (!company) throw new Error(`"${pair.company}" não está no cadastro de empreiteiros da obra.`);
    if (isOwnContractor(company)) throw new Error('Mão de obra própria não se liga ao portal.');
    if (seenKeys.has(key)) throw new Error(`"${company}" aparece duas vezes no lote.`);
    seenKeys.add(key);
    const hub = hubById.get(pair.hubId);
    if (!hub) throw new Error('Este empreiteiro não está no Hub para esta obra. Recarregue a lista.');
    const holder = owner.get(pair.hubId);
    if (holder && holder !== key) {
      const other = spelling.get(holder) ?? holder;
      throw new Error(`${hub.name} já está ligado a ${other}. Desligue lá antes, ou unifique as duas empresas.`);
    }
    owner.set(pair.hubId, key);
    upserts.push({
      workId: context.workId,
      companyKey: key,
      company,
      hubId: hub.hubId,
      cnpj: hub.cnpj,
      hubName: hub.name,
      linkedBy: context.actorId,
      linkedAt: context.now,
    });
  }
  return { upserts };
}

// ─── A empresa de um empreiteiro do Hub (painel de NCs, lista de presença) ─────

export type ContractorVia = 'portal' | 'name' | 'outside';

/** A empresa da planilha para um empreiteiro do Hub, nesta ordem (regra B2): a empresa ligada a esse id ("pelo
 * portal"); senão a do cadastro que casa pelo nome ("pelo nome", a regra de `histogramCompany`); senão o próprio nome
 * do Hub ("fora do cadastro"). Ligação cuja empresa saiu do cadastro não vale. */
export function companyForHub(
  hubId: string | null,
  hubName: string,
  links: readonly ContractorLink[],
  registeredCompanies: readonly string[],
): { company: string; via: ContractorVia; link?: ContractorLink } {
  if (hubId) {
    const keys = new Set(registeredCompanies.map(contractorKey));
    const link = links.find(l => l.hubId === hubId && keys.has(l.companyKey));
    if (link) {
      const current = registeredCompanies.find(name => contractorKey(name) === link.companyKey) ?? link.company;
      return { company: current.trim(), via: 'portal', link };
    }
  }
  const company = histogramCompany(hubName, registeredCompanies);
  return { company, via: isRegisteredCompany(company, registeredCompanies) ? 'name' : 'outside' };
}
