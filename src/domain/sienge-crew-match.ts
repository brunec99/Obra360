import type { DailyCompanyLink, SiengeOption } from './daily-report';
import { headcountKey } from './headcount';
import type { SiengeDailyMode } from './sienge-account';
import { crewOptionKey, resolveCrewLink, wildcardCrewTypeId } from './sienge-daily-report';

/** Empresa sem ligação com o Sienge (14/12/2026, modelo aprovado pelo usuário: "sugerir, avisar e confirmar"). Aqui
 * ficam as duas partes puras que não são o envio:
 * - a SUGESTÃO de tipo de equipe (ou insumo) para a empresa (ou função) cujo nome não bate com nenhum do Sienge;
 * - o RESUMO das empresas sem ligação de uma obra, para o aviso ao administrador e o selo do 3.4.
 * Caso que motivou (Blentt, 02 a 14/12/2026): a lista de presença passou a trazer os nomes do portal ("GMO", "ESS
 * Pinturas LTDA", "L. L. S. CONSTRUCAO CIVIL LTDA (LLS)") e os diários saíram com 18 a 25 pessoas a menos. */

/** Palavras de razão social que não dizem nada do nome (ESS Pinturas LTDA = ESS PINTURAS). */
const LEGAL_WORDS = new Set(['ltda', 'me', 'epp', 'eireli', 'sa', 's/a', 'mei', 'cia', 'limitada']);

/** As palavras do nome, sem acento, caixa, pontuação, parênteses e razão social. */
function words(text: string): string[] {
  return crewOptionKey(text)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bs\s*\/\s*a\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(word => word && !LEGAL_WORDS.has(word));
}
/** A sigla entre parênteses do fim do nome ("… (LLS)" → "lls"), sem pontos nem espaços. */
function acronym(text: string): string {
  const match = headcountKey(text).match(/\(([^)]+)\)\s*$/);
  return match ? match[1].replace(/[^a-z0-9]/g, '') : '';
}
const startsWith = (long: readonly string[], short: readonly string[]) =>
  short.length > 0 && short.length <= long.length && short.every((word, at) => long[at] === word);

export type CrewSuggestionReason = 'sigla' | 'sem-razao-social' | 'comeco' | 'primeira-palavra';
export const CREW_SUGGESTION_REASON: Record<CrewSuggestionReason, string> = {
  sigla: 'sigla entre parênteses',
  'sem-razao-social': 'nome igual sem LTDA',
  comeco: 'começo igual',
  'primeira-palavra': 'primeira palavra igual',
};
export interface CrewSuggestion {
  id: number;
  label: string;
  reason: CrewSuggestionReason;
}
const SCORE: Record<CrewSuggestionReason, number> = { sigla: 4, 'sem-razao-social': 3, comeco: 2, 'primeira-palavra': 1 };

/** Os tipos de equipe (ou insumos) do Sienge parecidos com o nome, o mais provável primeiro, no máximo 3. Regras 1 a 3
 * do modelo de 14/12/2026:
 * - parecido = a sigla entre parênteses é o nome do tipo (… (LLS) → LLS); ou o nome é igual tirando a razão social
 *   (ESS Pinturas LTDA → ESS PINTURAS); ou um começa com o outro, palavra a palavra (GMO → GMO CONSTRUÇÃO; ROSA
 *   CONSTRUTORA → ROSA); ou a primeira palavra, de duas letras ou mais, é a mesma (LF Furação → LF FURAÇÕES);
 * - nunca liga sozinha: é só sugestão, o administrador confirma; com mais de um parecido no mesmo grau, vêm todos e a
 *   tela não marca nenhum;
 * - o coringa da conta nunca é sugerido (ele é o último caso, não um parecido).
 * Puro. */
export function suggestCrewTypes(
  name: string,
  crewTypes: readonly SiengeOption[],
  links: readonly DailyCompanyLink[] = [],
): CrewSuggestion[] {
  const own = words(name);
  if (!own.length) return [];
  const sigla = acronym(name);
  const wildcard = wildcardCrewTypeId(links);
  const found: (CrewSuggestion & { score: number })[] = [];
  for (const type of crewTypes) {
    if (type.id === wildcard) continue;
    const theirs = words(type.label);
    if (!theirs.length) continue;
    let reason: CrewSuggestionReason | null = null;
    if (sigla && sigla === theirs.join('')) reason = 'sigla';
    else if (own.join(' ') === theirs.join(' ')) reason = 'sem-razao-social';
    else if (startsWith(own, theirs) || startsWith(theirs, own)) reason = 'comeco';
    else if (own[0].length >= 2 && own[0] === theirs[0]) reason = 'primeira-palavra';
    if (reason) found.push({ id: type.id, label: type.label, reason, score: SCORE[reason] });
  }
  found.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'pt-BR') || a.id - b.id);
  return found.slice(0, 3).map(({ id, label, reason }) => ({ id, label, reason }));
}

/** Uma empresa (ou função) da lista de presença sem ligação com o Sienge numa obra. */
export interface UnlinkedCompany {
  key: string;
  name: string;
  /** Primeiro e último dia em que aparece no período lido (AAAA-MM-DD). */
  since: string;
  lastDay: string;
  /** Soma das pessoas de todos os dias do período ("pessoas·dia"). */
  personDays: number;
}

/** As empresas (modo `type`) ou funções (modo `resource`) do efetivo que não têm ligação feita à mão nem tipo de equipe
 * (ou insumo) com o mesmo nome no Sienge, as de mais pessoas·dia primeiro. O coringa NÃO conta como ligação (regra 6:
 * ele é provisório, e o aviso continua até alguém ligar). Ligação inválida (insumo fora da lista) também entra: a
 * empresa precisa de uma ligação nova. Sem a lista do Sienge (`crewTypes` vazia) não se sabe o que casa pelo nome:
 * devolve vazio, para não avisar à toa. Puro. */
export function unlinkedCompanies(
  entries: readonly { workedOn: string; company: string; role: string; quantity: number }[],
  links: readonly DailyCompanyLink[],
  crewTypes: readonly SiengeOption[],
  mode: SiengeDailyMode = 'type',
): UnlinkedCompany[] {
  if (!crewTypes.length) return [];
  const byKey = new Map<string, UnlinkedCompany>();
  const resolved = new Map<string, boolean>();
  for (const entry of entries) {
    if (!Number.isInteger(entry.quantity) || entry.quantity <= 0) continue;
    const name = mode === 'resource' ? entry.role : entry.company;
    const key = headcountKey(name);
    if (!key) continue;
    let ok = resolved.get(key);
    if (ok === undefined) {
      ok = resolveCrewLink(name, links, crewTypes, mode).id !== null;
      resolved.set(key, ok);
    }
    if (ok) continue;
    const current = byKey.get(key);
    if (!current) byKey.set(key, { key, name, since: entry.workedOn, lastDay: entry.workedOn, personDays: entry.quantity });
    else {
      current.personDays += entry.quantity;
      if (entry.workedOn < current.since) current.since = entry.workedOn;
      if (entry.workedOn > current.lastDay) current.lastDay = entry.workedOn;
    }
  }
  return [...byKey.values()].sort((a, b) => b.personDays - a.personDays || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Quantos dias para trás o aviso olha (regra 6): o bastante para pegar a empresa que trabalha uma vez por semana, e
 * pouco para não lembrar de empreiteiro que já saiu da obra. */
export const UNLINKED_LOOKBACK_DAYS = 30;

/** Permissão de aviso da grade de acessos (regra 9 do modelo): quem a tem recebe o e-mail "Aviso de empresa sem ligação
 * com o Sienge", no máximo um por dia, com as empresas novas das obras dele. Não abre tela. */
export const SIENGE_UNLINKED_NOTICE_PERMISSION = 'diario-sem-ligacao-aviso';
