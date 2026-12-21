import {
  DAILY_REMINDER_SLOTS,
  DAILY_RESPONSIBLE_BLOCK_TEXT,
  dailyResponsibleBlock,
  type DailyReminderSlot,
  type DailyResponsibleBlock,
} from '../../domain/daily-reminder';
import type { LocalDate } from '../../domain/long-term-plan';

/** A seção "Responsáveis pelo Diário de Obra" das Configurações da obra (20/12/2026, regras 1, 2, 8 e 10 do modelo):
 * a resposta de `GET/POST /api/work-settings/diario-responsaveis` e a conferência do comando. Puro: a rota junta os
 * dados e chama estas funções. */

export interface DailyResponsiblePersonInput {
  id: string;
  name: string;
  role: string;
  workIds: readonly string[];
  modules: readonly string[];
}

export interface DailyResponsibleMarkInput {
  profileId: string;
  createdBy: string | null;
  createdAt: string;
}

export interface DailyResponsiblePersonView {
  profileId: string;
  name: string;
  /** O papel no banco (`viewer`, `planner`, `manager`, `admin`): a tela mostra o rótulo da grade de usuários. */
  role: string;
  responsible: boolean;
  /** Quem marcou (nome), vazio se não é responsável ou se o perfil de quem marcou foi apagado. */
  markedByName: string;
  markedAt: string | null;
  /** Por que não pode ser marcada (regra 2), ou `null`. Quem já é responsável e deixou de poder aparece com o motivo e
   * o botão ligado, para alguém desmarcar. */
  block: DailyResponsibleBlock | null;
  blockText: string;
}

export interface DailyReminderSlotStatus {
  slot: DailyReminderSlot;
  /** E-mails desse horário de hoje na fila para os responsáveis da obra, e quantos a caixa já entregou. */
  queued: number;
  delivered: number;
}

export type DailyResponsiblesResponse =
  | { available: false; message: string }
  | {
      available: true;
      /** A obra está ligada a um empreendimento do Sienge (regra 8): sem isso não há lembrete e não se marca ninguém. */
      siengeLinked: boolean;
      /** Quem lê pode marcar e desmarcar (tem a obra e não é Consulta; regra 1). */
      canEdit: boolean;
      people: DailyResponsiblePersonView[];
      /** Quantos responsáveis recebem o lembrete (sem os que perderam o direito). */
      count: number;
      today: LocalDate;
      /** Hoje é dia de lembrete na obra (regra 4). */
      reminderDay: boolean;
      /** "segunda a sexta, sem feriados marcados": o calendário da obra, como a aba 1.1 o descreve. */
      calendarLabel: string;
      /** Os dois horários de hoje; nulo quando a fila não respondeu ou hoje não é dia de lembrete. */
      slots: DailyReminderSlotStatus[] | null;
    };

/** Monta a resposta: todas as pessoas com a obra, quem pode primeiro (em nome) e as que não podem embaixo; quem é
 * responsável e perdeu a obra entra também, para poder ser desmarcado. */
export function dailyResponsiblesView(input: {
  workId: string;
  people: readonly DailyResponsiblePersonInput[];
  /** Perfis de quem está marcado e não tem mais a obra (não vêm em `people`). */
  formerPeople?: readonly DailyResponsiblePersonInput[];
  marks: readonly DailyResponsibleMarkInput[];
  /** Nome de quem marcou, por id. */
  names: ReadonlyMap<string, string>;
  siengeLinked: boolean;
  canEdit: boolean;
  today: LocalDate;
  reminderDay: boolean;
  calendarLabel: string;
  slots: DailyReminderSlotStatus[] | null;
}): DailyResponsiblesResponse {
  const marks = new Map(input.marks.map(mark => [mark.profileId, mark]));
  const seen = new Set<string>();
  const views: DailyResponsiblePersonView[] = [];
  for (const person of [...input.people, ...(input.formerPeople ?? [])]) {
    if (seen.has(person.id)) continue;
    const mark = marks.get(person.id);
    // Quem perdeu a obra só aparece se ainda estiver marcado.
    if (!person.workIds.includes(input.workId) && !mark) continue;
    seen.add(person.id);
    const block = dailyResponsibleBlock(person, input.workId);
    views.push({
      profileId: person.id,
      name: person.name,
      role: person.role,
      responsible: !!mark,
      markedByName: mark?.createdBy ? (input.names.get(mark.createdBy) ?? '') : '',
      markedAt: mark?.createdAt ?? null,
      block,
      blockText: block ? DAILY_RESPONSIBLE_BLOCK_TEXT[block] : '',
    });
  }
  views.sort(
    (a, b) => Number(!!a.block) - Number(!!b.block) || a.name.localeCompare(b.name, 'pt-BR') || a.profileId.localeCompare(b.profileId),
  );
  return {
    available: true,
    siengeLinked: input.siengeLinked,
    canEdit: input.canEdit,
    people: views,
    count: views.filter(view => view.responsible && !view.block).length,
    today: input.today,
    reminderDay: input.reminderDay,
    calendarLabel: input.calendarLabel,
    slots: input.reminderDay ? input.slots : null,
  };
}

export const emptyReminderSlots = (): DailyReminderSlotStatus[] => DAILY_REMINDER_SLOTS.map(slot => ({ slot, queued: 0, delivered: 0 }));

export interface DailyResponsibleCommand {
  workId: string;
  profileId: string;
  responsible: boolean;
}

/** Lê o corpo do POST. Lança com a mensagem da tela. */
export function parseDailyResponsibleCommand(body: unknown): DailyResponsibleCommand {
  const value = (body ?? {}) as Record<string, unknown>;
  const workId = typeof value.workId === 'string' ? value.workId.trim() : '';
  const profileId = typeof value.profileId === 'string' ? value.profileId.trim() : '';
  if (!workId) throw new Error('Obra não informada.');
  if (!profileId) throw new Error('Pessoa não informada.');
  if (typeof value.responsible !== 'boolean') throw new Error('Diga se a pessoa é ou não responsável.');
  return { workId, profileId, responsible: value.responsible };
}

/** O motivo de recusar marcar a pessoa, ou `null` (regras 2 e 8). Desmarcar sempre pode. */
export function dailyResponsibleRefusal(
  command: DailyResponsibleCommand,
  target: DailyResponsiblePersonInput | null,
  siengeLinked: boolean,
): string | null {
  if (!command.responsible) return null;
  if (!siengeLinked) return 'Esta obra não está ligada ao Sienge: o diário não é enviado e não há lembrete. Ligue a obra antes.';
  if (!target) return 'Pessoa não encontrada. Recarregue a página.';
  const block = dailyResponsibleBlock(target, command.workId);
  return block ? `${target.name || 'Esta pessoa'} não pode ser responsável pelo diário. ${DAILY_RESPONSIBLE_BLOCK_TEXT[block]}.` : null;
}
