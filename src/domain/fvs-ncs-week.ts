import type { WeeklyCommitment } from './entities';
import { contractorKey, contractorLinksView, type ContractorLink } from './hub-contractors';
import type { NcSchedule } from './fvs-ncs';
import { startOfWeek } from './validation';

/** As NCs da FVS programadas no curto prazo, contadas pelas linhas da planilha (10/12/2026, pendências C1 a C5 da
 * etapa 1 da proposta "NCs da FVS na semana do curto prazo", aprovadas pelo usuário com o modelo "Empreiteiros ligados
 * ao portal").
 *
 * Uma linha "veio de uma NC" quando tem `fvsNcId` (o painel "NCs da FVS" a criou). Nada aqui lê a FVS: as contas saem
 * das linhas, como o PPC. Programadas = linhas ligadas a uma NC; Sim e Não = o Status delas (`fulfilled`); a linha sem
 * Status conta só em programadas. Uma NC levada para duas semanas conta uma vez em cada semana, como qualquer linha.
 * Quem usa: o selo "NC FVS" do PDF da semana (C1), a linha "NCs da FVS" da aba 0, do Dashboard geral, do PDF dos dois
 * e do relatório semanal (C2), o "PPC das NCs da FVS" do fechamento (C3), a marca "programada na semana N" da
 * `consultar_fvs` (C4) e a conta "Empreiteiros ligados ao Hub: N de M" do Dashboard geral (C5). Tudo puro. */

/** O selo da linha que veio de uma NC no PDF da semana. */
export const FVS_NC_TAG = 'NC FVS';

/** A linha veio do painel "NCs da FVS". */
export const fromFvsNc = (row: Pick<WeeklyCommitment, 'fvsNcId'>) => !!row.fvsNcId;

// ─── Programadas, Sim e Não ─────────────────────────────────────────────────────

export interface FvsNcTally {
  /** Linhas ligadas a uma NC nas semanas contadas. */
  planned: number;
  /** Com Status Sim. */
  done: number;
  /** Com Status Não. */
  missed: number;
}
export const EMPTY_FVS_NC_TALLY: FvsNcTally = { planned: 0, done: 0, missed: 0 };

/** Programadas, Sim e Não das linhas ligadas a uma NC, só nas semanas pedidas (sem `weeks`, em todas). */
export function fvsNcTally(
  rows: readonly Pick<WeeklyCommitment, 'fvsNcId' | 'weekStart' | 'fulfilled'>[],
  weeks?: Iterable<string>,
): FvsNcTally {
  const wanted = weeks ? new Set(weeks) : undefined;
  let planned = 0,
    done = 0,
    missed = 0;
  for (const row of rows) {
    if (!row.fvsNcId || (wanted && !wanted.has(row.weekStart))) continue;
    planned += 1;
    if (row.fulfilled === true) done += 1;
    else if (row.fulfilled === false) missed += 1;
  }
  return { planned, done, missed };
}

/** A soma de várias contas (as obras do Dashboard geral). */
export const sumFvsNcTallies = (list: readonly FvsNcTally[]): FvsNcTally =>
  list.reduce(
    (total, item) => ({ planned: total.planned + item.planned, done: total.done + item.done, missed: total.missed + item.missed }),
    EMPTY_FVS_NC_TALLY,
  );

/** Sem Status (programadas que ainda não têm Sim nem Não). */
export const fvsNcPending = (tally: FvsNcTally) => tally.planned - tally.done - tally.missed;

/** "3 programadas · 2 Sim · 1 Não"; sem nenhuma, "nenhuma programada". */
export function fvsNcTallyText(tally: FvsNcTally): string {
  if (!tally.planned) return 'nenhuma programada';
  return `${tally.planned} ${tally.planned === 1 ? 'programada' : 'programadas'} · ${tally.done} Sim · ${tally.missed} Não`;
}

/** O PPC das NCs: Sim ÷ programadas, a mesma conta do PPC (a linha sem Status fica no denominador, como no PPC
 * provisório da semana em aberto). Sem NC programada, ausente. Não mexe no PPC geral: as linhas continuam nele. */
export const fvsNcPpc = (tally: FvsNcTally): number | undefined => (tally.planned ? (tally.done / tally.planned) * 100 : undefined);

/** "67% (2 de 3)"; sem NC programada, "—". */
export function fvsNcPpcText(tally: FvsNcTally): string {
  const percent = fvsNcPpc(tally);
  return percent === undefined ? '—' : `${Math.round(percent)}% (${tally.done} de ${tally.planned})`;
}

// ─── Onde a NC está, em texto (Claudia) ─────────────────────────────────────────

/** A semana 1 da obra pela regra da planilha do curto prazo: a das configurações da obra; sem ela, a primeira semana
 * com linha (ou a de hoje, sem nenhuma linha). */
export function workWeekOne(
  rows: readonly Pick<WeeklyCommitment, 'weekStart'>[],
  weekOne: string | null | undefined,
  today: string,
): string {
  if (weekOne) return startOfWeek(weekOne);
  const earliest = rows.reduce<string | undefined>((min, row) => (!min || row.weekStart < min ? row.weekStart : min), undefined);
  return startOfWeek(earliest ?? today);
}

const statusText = (fulfilled: boolean | undefined) => (fulfilled === true ? 'Sim' : fulfilled === false ? 'Não' : 'sem apontamento');

/** "programada na semana 49 (sem apontamento)"; em mais de uma semana, da mais antiga para a mais nova, "programada nas
 * semanas 48 (Não) e 49 (Sim)". Sem linha, vazio. */
export function ncScheduleText(entries: readonly NcSchedule[] | undefined, weekNumber: (weekStart: string) => number): string {
  if (!entries?.length) return '';
  const items = entries.map(entry => `${weekNumber(entry.weekStart)} (${statusText(entry.fulfilled)})`);
  if (items.length === 1) return `programada na semana ${items[0]}`;
  return `programada nas semanas ${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

// ─── Empreiteiros ligados ao Hub (C5) ───────────────────────────────────────────

export interface HubLinkCount {
  /** Empresas do cadastro "Empreiteiros e equipes" da obra, uma por chave, sem a mão de obra própria. */
  companies: number;
  /** Delas, as ligadas a um empreiteiro do Hub (`work_contractors`). */
  linked: number;
}

/** "Empreiteiros ligados ao Hub: N de M" de uma obra: as grafias do cadastro (uma por equipe) viram uma empresa por
 * chave (`contractorKey`), a mão de obra própria sai da conta e a ligação cuja empresa saiu do cadastro não vale (a
 * regra de `contractorLinksView`, a mesma da seção de Configurações). */
export function hubLinkCount(companies: readonly string[], links: readonly ContractorLink[]): HubLinkCount {
  const unique = new Map<string, string>();
  for (const company of companies) {
    const key = contractorKey(company);
    if (key && !unique.has(key)) unique.set(key, company.trim());
  }
  const view = contractorLinksView(
    [...unique].map(([key, company]) => ({ key, company })),
    links,
    [],
  );
  return { companies: view.counts.companies, linked: view.counts.linked };
}

/** A soma das obras: só as que têm a conta. */
export const sumHubLinkCounts = (list: readonly HubLinkCount[]): HubLinkCount =>
  list.reduce((total, item) => ({ companies: total.companies + item.companies, linked: total.linked + item.linked }), {
    companies: 0,
    linked: 0,
  });

/** "4 de 7"; sem empresa no cadastro, "nenhuma empresa no cadastro". */
export const hubLinkText = (count: HubLinkCount) =>
  count.companies ? `${count.linked} de ${count.companies}` : 'nenhuma empresa no cadastro';
