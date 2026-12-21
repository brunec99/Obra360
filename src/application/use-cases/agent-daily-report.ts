import {
  DAILY_REMINDER_LOOKBACK_DAYS,
  DAILY_RESPONSIBLE_BLOCK_TEXT,
  dailyDayView,
  dailyPendingDays,
  dayMonthOf,
  isDailyReminderDay,
  type DailyDayView,
  type DailyReportBrief,
  type DailyResponsibleBlock,
} from '../../domain/daily-reminder';
import { nationalHolidayName } from '../../domain/holidays';
import { isWorkingDay, lobCalendarLabel, type LobCalendar } from '../../domain/lob-calendar';
import { brasiliaTime } from '../../domain/presence';
import type { AgentToolSpec } from './agent-tools';
import type { ModuleReportEntry } from './agent-module-reports';

/** `consultar_diario` (20/12/2026, regra 10 do modelo "Responsáveis pelo Diário de Obra" aprovado pelo usuário: "A
 * Claudia sabe responder quem é responsável e se o diário de hoje saiu"). A Claudia geral lê, de uma obra ou de todas, o
 * que o lembrete das 10h e das 15h diz: quem é responsável (e quem está marcado e não recebe, com o motivo), se a obra
 * está ligada ao Sienge, se hoje é dia de lembrete, a situação do diário de hoje nas quatro situações do lembrete
 * (enviado, rascunho, recusado pelo Sienge, não começado) e os dias de trabalho dos últimos 7 sem diário enviado. As
 * regras são as do lembrete (`domain/daily-reminder.ts`), para a resposta bater com o e-mail. Funções puras: a
 * despachante (`agent-global-tools.ts`) resolve a obra e o carregador (`infrastructure/agent/global-data.ts`) lê. Os
 * diários em si (clima, atividades, ocorrências) seguem no panorama_obras. */

// ─── Spec ───────────────────────────────────────────────────────────────────────

export const DAILY_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_diario',
  description:
    'Diário de Obra (aba 3.4) de uma obra ou de todas, como o lembrete por e-mail das 10h e das 15h o vê (desde 20/12/2026): os responsáveis pelo diário (quem está marcado em Configurações da obra › "Responsáveis pelo Diário de Obra" e recebe o lembrete; quem está marcado e não recebe, com o motivo: perdeu a obra, é Consulta ou não tem o Diário de Obra liberado), se a obra está ligada ao Sienge (sem ligação não há envio nem lembrete), se hoje é dia de lembrete pelo calendário da obra (aba 1.1, padrão segunda a sexta, menos os dias sem trabalho dele e os feriados nacionais), a situação do diário de HOJE — enviado ao Sienge (hora, quem enviou e número no Sienge), rascunho salvo e não enviado, envio recusado pelo Sienge (com a mensagem) ou não começado — e os dias de trabalho dos últimos 7 dias sem diário enviado. Use para "quem é responsável pelo diário da obra X?", "o diário de hoje saiu?", "quais obras ainda não enviaram o diário hoje?" e "quem recebe o lembrete do diário?". Com "todas" sai uma linha por obra. Só lê: marcar ou desmarcar responsável e enviar o diário são feitos na tela. Para os números do diário num período (diários, clima, ocorrências, equipamentos, fotos, mão de obra no Sienge), use panorama_obras.',
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description: 'Nome, sigla ou id da obra, ou "todas" para todas as obras. Sem ela, vale a obra da tela em que a pessoa está.',
      },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

/** Uma pessoa marcada como responsável pelo diário da obra, com o motivo de não receber o lembrete (`null` = recebe). */
export interface DailyReadResponsible {
  name: string;
  block: DailyResponsibleBlock | null;
}

/** O que o carregador devolve de uma obra. */
export interface DailyRead {
  /** A obra está ligada a um empreendimento do Sienge (regra 8): sem isso o envio fica bloqueado e não há lembrete. */
  siengeLinked: boolean;
  /** Os marcados, na ordem em que foram marcados; `null` = banco sem a migração 0082 (a lista ainda não existe). */
  responsibles: DailyReadResponsible[] | null;
  /** O calendário de dias úteis da obra (aba 1.1); ausente = segunda a sexta. */
  calendar?: LobCalendar;
  /** Os diários de hoje e dos 7 dias antes (no máximo um por dia), com os nomes de quem gravou e de quem enviou. */
  reports: DailyReportBrief[];
  /** Obra inativa fica fora do lembrete (regra 7). A despachante preenche pela lista de obras; ausente = ativa. */
  active?: boolean;
}

// ─── Textos ─────────────────────────────────────────────────────────────────────

const REMINDER = 'lembrete das 10h e das 15h';
/** "A", "A e B", "A, B e C". */
const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
const at = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? ` às ${brasiliaTime(iso)}` : '');
const by = (name: string) => (name.trim() ? ` por ${name.trim()}` : '');
const ddmmyyyy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

/** A situação de um dia, como o e-mail do lembrete diz. */
export function dailyDayText(view: DailyDayView): string {
  switch (view.state) {
    case 'sent':
      return `enviado ao Sienge${at(view.at)}${by(view.by)}${view.siengeId ? ` (nº ${view.siengeId} no Sienge)` : ''}`;
    case 'draft':
      return `rascunho salvo e ainda não enviado ao Sienge (última gravação${at(view.at)}${by(view.by)})`;
    case 'refused':
      return `envio recusado pelo Sienge (última gravação${at(view.at)}${by(view.by)}): "${view.error}"`;
    default:
      return 'não começado (nenhum diário de hoje no Obra 360)';
  }
}
const SHORT_STATE: Record<DailyDayView['state'], string> = {
  sent: 'enviado',
  draft: 'rascunho não enviado',
  refused: 'recusado pelo Sienge',
  missing: 'não começado',
};

/** Por que hoje não é dia de lembrete: feriado nacional ou dia sem trabalho no calendário da obra. */
function noReminderReason(today: string, calendar: LobCalendar | undefined): string {
  const holiday = nationalHolidayName(today);
  if (holiday) return `feriado nacional (${holiday})`;
  return isWorkingDay(today, calendar) ? '' : 'dia sem trabalho no calendário da obra';
}

interface DailyFacts {
  receiving: string[];
  blocked: DailyReadResponsible[];
  reminderDay: boolean;
  today: DailyDayView;
  pending: DailyDayView[];
}
function factsOf(read: DailyRead, today: string): DailyFacts {
  const reports = new Map(read.reports.map(report => [report.date, report]));
  const responsibles = read.responsibles ?? [];
  return {
    receiving: responsibles.filter(person => !person.block).map(person => person.name.trim() || 'Pessoa sem nome'),
    blocked: responsibles.filter(person => person.block),
    reminderDay: isDailyReminderDay(today, read.calendar),
    today: dailyDayView(today, reports.get(today)),
    pending: dailyPendingDays(today, reports, read.calendar),
  };
}

/** Uma obra: tudo o que o lembrete diz, e por que ele sai ou não sai. */
function oneWork(entry: ModuleReportEntry<DailyRead>, today: string): string {
  const read = entry.data;
  const facts = factsOf(read, today);
  const lines = [`Diário de Obra (aba 3.4) em ${ddmmyyyy(today)}:`, `- Diário de hoje: ${dailyDayText(facts.today)}.`];
  if (!read.siengeLinked)
    lines.push(
      '- Obra sem ligação com o Sienge: o envio do diário fica bloqueado e ninguém recebe o lembrete. O empreendimento do Sienge se liga em Configurações da obra (só o administrador).',
    );
  if (read.active === false) lines.push('- Obra inativa: fica fora do lembrete.');
  if (read.responsibles === null)
    lines.push('- Responsáveis pelo diário: a lista ainda não está disponível no sistema (o banco não recebeu a atualização dela).');
  else {
    lines.push(
      facts.receiving.length
        ? `- Responsáveis que recebem o ${REMINDER}: ${joinNames(facts.receiving)}.`
        : read.siengeLinked
          ? '- Sem responsável: ninguém recebe o lembrete do diário. Marque um em Configurações da obra › "Responsáveis pelo Diário de Obra".'
          : '- Nenhum responsável marcado.',
    );
    if (facts.blocked.length)
      lines.push(
        `- Marcados que não recebem o lembrete: ${facts.blocked.map(person => `${person.name.trim() || 'Pessoa sem nome'} (${DAILY_RESPONSIBLE_BLOCK_TEXT[person.block!]})`).join('; ')}.`,
      );
  }
  const reason = facts.reminderDay ? '' : noReminderReason(today, read.calendar);
  lines.push(
    `- Dias do lembrete na obra: ${lobCalendarLabel(read.calendar)}, pelo calendário da aba 1.1, menos os feriados nacionais. Hoje ${
      facts.reminderDay ? 'é dia de lembrete' : `não é dia de lembrete${reason ? ` (${reason})` : ''}`
    }.`,
  );
  lines.push(
    facts.pending.length
      ? `- Dias de trabalho dos últimos ${DAILY_REMINDER_LOOKBACK_DAYS} dias sem diário enviado: ${facts.pending
          .map(day => `${dayMonthOf(day.date)} (${SHORT_STATE[day.state]})`)
          .join(', ')}.`
      : `- Nenhum dia de trabalho dos últimos ${DAILY_REMINDER_LOOKBACK_DAYS} dias sem diário enviado.`,
  );
  return lines.join('\n');
}

/** A linha de uma obra em "todas". */
function workLine(entry: ModuleReportEntry<DailyRead>, today: string): string {
  const read = entry.data;
  const facts = factsOf(read, today);
  const parts = [`hoje ${SHORT_STATE[facts.today.state]}${facts.today.state === 'sent' ? at(facts.today.at) : ''}`];
  if (!read.siengeLinked) parts.push('sem ligação com o Sienge (sem lembrete)');
  else if (read.active === false) parts.push('obra inativa (sem lembrete)');
  if (read.responsibles === null) parts.push('responsáveis indisponíveis');
  else if (facts.receiving.length) parts.push(`responsáveis: ${joinNames(facts.receiving)}`);
  else if (read.siengeLinked) parts.push('sem responsável');
  if (facts.blocked.length)
    parts.push(`${facts.blocked.length} ${facts.blocked.length === 1 ? 'marcado não recebe' : 'marcados não recebem'}`);
  if (facts.pending.length)
    parts.push(
      `${facts.pending.length} ${facts.pending.length === 1 ? 'dia de trabalho' : 'dias de trabalho'} sem envio nos últimos ${DAILY_REMINDER_LOOKBACK_DAYS} (${facts.pending
        .map(day => dayMonthOf(day.date))
        .join(', ')})`,
    );
  return `- ${entry.workName}: ${parts.join('; ')}.`;
}

/** "Todas": uma linha por obra e a conta de hoje entre as obras ligadas ao Sienge. */
function allWorks(entries: ModuleReportEntry<DailyRead>[], today: string): string {
  const lines = [`Diário de Obra em ${ddmmyyyy(today)}, ${entries.length} obras:`, ...entries.map(entry => workLine(entry, today))];
  const linked = entries.filter(entry => entry.data.siengeLinked && entry.data.active !== false);
  if (linked.length) {
    const sent = linked.filter(entry => factsOf(entry.data, today).today.state === 'sent').length;
    const without = linked.filter(entry => entry.data.responsibles !== null && !factsOf(entry.data, today).receiving.length);
    lines.push(
      '',
      `Obras ativas ligadas ao Sienge: ${linked.length}; diário de hoje enviado em ${sent}.${
        without.length ? ` Sem responsável pelo lembrete: ${without.map(entry => entry.workName).join(', ')}.` : ''
      }`,
    );
  }
  return lines.join('\n');
}

/** O relatório de `runModuleTool`: uma obra = tudo; mais de uma = uma linha por obra e a conta de hoje. */
export function dailyReport(entries: ModuleReportEntry<DailyRead>[], _input: Record<string, unknown>, today: string): string {
  if (!entries.length) return 'Nenhuma obra com o Diário de Obra.';
  return entries.length === 1 ? oneWork(entries[0], today) : allWorks(entries, today);
}
