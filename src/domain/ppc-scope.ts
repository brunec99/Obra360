import type { Id, Team, WeeklyCommitment } from './entities';

/** Quem fica fora do PPC (12/12/2026, pedido do usuário): "em todos os dados de PPC (Dashboards e e-mails) o
 * planejamento deve desconsiderar ATR ENG (equipes de escritório)". As linhas da ATR ENG continuam na planilha do
 * curto prazo, nos PDFs do planejamento e do fechamento (a lista de linhas) e no apontamento, como qualquer outra; só
 * não entram em nenhuma conta do PPC: o PPC da semana, a série, o PPC geral, o ranking das obras, as causas e o
 * Pareto, o PPC por empreiteiro, os dashboards (aba 0 e Dashboard geral), o resumo e o relatório semanal por e-mail
 * e o que a Claudia diz do PPC. Uma linha da ATR ENG sem Status também não deixa a semana em aberto.
 *
 * A empresa da linha é a da coluna Empresa (`supplier`); vazia, a empresa da equipe alocada, a mesma regra da
 * planilha (`commitmentCompany`). A comparação ignora caixa, acento, pontuação e espaços, e aceita "ATR ENG",
 * "ATR Eng.", "ATR-ENG" e "ATR ENGENHARIA". "ATR" sozinho NÃO sai: é a mão de obra própria no campo (o nome do
 * histograma). */
export const PPC_EXCLUDED_COMPANY = 'ATR ENG';

const key = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A empresa fica fora do PPC? */
export function isPpcExcludedCompany(company: string | undefined): boolean {
  return /^atr ?eng(enharia)?( |$)/.test(key(company ?? ''));
}

type TeamCompany = Pick<Team, 'id' | 'company'>;
type LineCompany = Pick<WeeklyCommitment, 'supplier'> & { teamId?: Id };

/** A empresa da linha: a escrita nela ou, sem ela, a da equipe alocada (igual a `commitmentCompany` da planilha). */
export function lineCompany(line: LineCompany, teams: readonly TeamCompany[]): string {
  const written = (line.supplier ?? '').trim();
  if (written) return written;
  return (line.teamId ? teams.find(team => team.id === line.teamId)?.company : undefined) ?? '';
}

/** A linha conta no PPC? */
export function countsInPpc(line: LineCompany, teams: readonly TeamCompany[]): boolean {
  return !isPpcExcludedCompany(lineCompany(line, teams));
}

/** As linhas que contam no PPC, na mesma ordem. Sem linha da ATR ENG, devolve a própria lista. */
export function ppcLines<T extends LineCompany>(lines: readonly T[], teams: readonly TeamCompany[]): T[] {
  const kept = lines.filter(line => countsInPpc(line, teams));
  return kept.length === lines.length ? (lines as T[]) : kept;
}
