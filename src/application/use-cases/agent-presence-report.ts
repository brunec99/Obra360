import { addDays, startOfWeek } from '../../domain/validation';
import {
  presenceDate,
  presenceDetailText,
  presencePortfolioOf,
  presencePortfolioText,
  presenceSummaryText,
  type PresenceBlock,
} from '../../modules/dashboard/presence-panel';
import type { AgentToolSpec } from './agent-tools';
import type { ModuleReportEntry } from './agent-module-reports';

/** `consultar_lista_presenca` (03/12/2026): a Claudia geral lê a lista de presença do Histograma (2.2), pela premissa
 * do usuário de 01/12/2026 (todo dado que existe vai aos dashboards, ao PDF e à Claudia). As contas são as dos
 * dashboards (`buildPresenceBlock` e os textos de `src/modules/dashboard/presence-panel.ts`), então a resposta sai com
 * os mesmos números da aba 0 e do Dashboard geral. Funções puras: a despachante (`agent-global-tools.ts`) resolve a
 * obra, confere o período com `parsePresenceInput` antes de ler, e o carregador lê o bloco da obra no período. Uma
 * obra = tudo (dias, empresas, quem trabalhou bloqueado com o motivo, marcas à mão, listas do grupo e pessoas a
 * conferir, rascunhos); "todas" = a linha de resumo de cada obra e a soma, sem nomes. Nenhum CPF (os dados não têm). */

// ─── Limites ────────────────────────────────────────────────────────────────────

const MAX_CHARS = 11_500;
/** Sem período: da segunda-feira de 3 semanas atrás até hoje (as 4 últimas semanas, como o panorama). */
const DEFAULT_WEEKS = 4;
const PERIOD_MAX_DAYS = 366;
/** Linhas de cada lista, da mais completa à mais curta, até o texto caber em `MAX_CHARS`. */
const LIST_LIMITS = [Number.POSITIVE_INFINITY, 80, 40, 20, 10, 5];

// ─── Spec ───────────────────────────────────────────────────────────────────────

export const PRESENCE_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_lista_presenca',
  description:
    'Lista de presença do Histograma (aba 2.2, visão "Lista de presença"), de uma obra ou de todas, num período: listas copiadas para o grupo por dia e turno (vale a última cópia de cada lista; rascunho nunca copiado fica fora das contas e é listado à parte), dias úteis sem lista, presentes por dia (a lista da manhã ou, sem ela, a da tarde), marcas ✅ liberado, ⭕ com ressalva, ❌ bloqueado ou sem cadastro e 🟡 falta integração por dia e por empresa (em pessoas-dia), quem trabalhou bloqueado (❌ ou 🟡 em qualquer lista copiada, com os dias e o motivo), as marcas trocadas à mão pelo almoxarife (de qual marca para qual, motivo e quem marcou; "liberou" = de ❌/🟡 para ✅/⭕, o caso que manda e-mail à SST), as listas vistas nos grupos do WhatsApp (com código = geradas pelo módulo, sem código = digitadas à mão, e as pessoas a conferir) e os e-mails à SST. São os mesmos números do quadro 2.2 · Lista de presença da aba 0 e do Dashboard geral. Com "todas" as obras sai a linha de resumo de cada uma e a soma, sem nomes; os nomes e as listas inteiras são de uma obra por vez. Só lê: a lista se monta, se marca e se copia na própria aba 2.2. Sem período, valem as 4 últimas semanas (da segunda-feira de 3 semanas atrás até hoje).',
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description: 'Nome, sigla ou id da obra, ou "todas" para todas as obras. Sem ela, vale a obra da tela em que a pessoa está.',
      },
      de: { type: 'string', description: 'Primeiro dia do período, AAAA-MM-DD (padrão: a segunda-feira de 3 semanas atrás).' },
      ate: { type: 'string', description: 'Último dia do período, AAAA-MM-DD (padrão: hoje). No máximo 366 dias.' },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

export interface PresenceInput {
  start: string;
  end: string;
}
/** O que o carregador devolve de uma obra: o bloco (ausente = nenhuma lista nem lista do grupo no período e nenhuma
 * lista copiada antes) e o período lido. */
export interface PresenceRead {
  block?: PresenceBlock;
  start: string;
  end: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const validDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const dayNumber = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;

/** Confere o período (AAAA-MM-DD, `de` ≤ `ate`, até 366 dias); sem ele, as 4 últimas semanas até hoje. */
export function parsePresenceInput(
  input: Record<string, unknown>,
  today: string,
): { ok: true; value: PresenceInput } | { ok: false; error: string } {
  const de = str(input.de);
  const ate = str(input.ate);
  if (de && !validDay(de)) return { ok: false, error: `"de" precisa ser uma data AAAA-MM-DD (recebi "${de}").` };
  if (ate && !validDay(ate)) return { ok: false, error: `"ate" precisa ser uma data AAAA-MM-DD (recebi "${ate}").` };
  const end = ate || today;
  const start = de || (ate ? startOfWeek(addDays(ate, -7 * (DEFAULT_WEEKS - 1))) : startOfWeek(addDays(today, -7 * (DEFAULT_WEEKS - 1))));
  if (start > end) return { ok: false, error: `O período começa (${presenceDate(start)}) depois de terminar (${presenceDate(end)}).` };
  if (dayNumber(end) - dayNumber(start) + 1 > PERIOD_MAX_DAYS)
    return { ok: false, error: `Período longo demais: no máximo ${PERIOD_MAX_DAYS} dias. Peça um intervalo menor.` };
  return { ok: true, value: { start, end } };
}

// ─── Relatório ──────────────────────────────────────────────────────────────────

const period = (read: Pick<PresenceRead, 'start' | 'end'>) => `de ${presenceDate(read.start)} a ${presenceDate(read.end)}`;
const NO_LIST = 'nenhuma lista de presença (nem copiada, nem vista no grupo) até o fim do período: a obra não usa a lista.';

/** Uma obra: tudo, com as listas cortadas só se o texto passar de `MAX_CHARS`. */
function oneWork(entry: ModuleReportEntry<PresenceRead>): string {
  const read = entry.data;
  const head = `Lista de presença ${period(read)}.`;
  if (!read.block) return `${head} ${NO_LIST[0].toUpperCase()}${NO_LIST.slice(1)}`;
  let text = '';
  for (const listLimit of LIST_LIMITS) {
    text = [head, presenceDetailText(read.block, { listLimit })].join('\n');
    if (text.length <= MAX_CHARS) return text;
  }
  // Nem com 5 linhas por lista coube: só o resumo, e o pedido de um período menor.
  return [head, presenceDetailText(read.block, { compact: true }), 'As listas não couberam nesta resposta: peça um período menor.'].join(
    '\n',
  );
}

/** "Todas": a linha de resumo de cada obra e a soma das obras, sem nomes. */
function allWorks(entries: ModuleReportEntry<PresenceRead>[]): string {
  const first = entries[0].data;
  const lines = [`Lista de presença ${period(first)}, ${entries.length === 1 ? 'uma obra' : `${entries.length} obras`}:`];
  for (const entry of entries) lines.push(`- ${entry.workName}: ${entry.data.block ? presenceSummaryText(entry.data.block) : NO_LIST}`);
  const total = presencePortfolioOf(
    entries.map(entry => ({ work: { id: entry.workId, name: entry.workName, code: '' }, presence: entry.data.block })),
  );
  if (total.works > 1) lines.push('', `Somando as obras: ${presencePortfolioText(total)}.`);
  lines.push('', 'Os nomes (quem trabalhou bloqueado, marcas à mão, pessoas a conferir) saem com uma obra por vez.');
  const text = lines.join('\n');
  return text.length <= MAX_CHARS ? text : `${text.slice(0, MAX_CHARS - 60)}\n… (texto cortado: peça menos obras.)`;
}

/** O relatório de `runModuleTool`: uma obra = tudo; mais de uma = os resumos e a soma. */
export function presenceReport(entries: ModuleReportEntry<PresenceRead>[]): string {
  if (!entries.length) return 'Nenhuma obra com a lista de presença.';
  return entries.length === 1 ? oneWork(entries[0]) : allWorks(entries);
}
