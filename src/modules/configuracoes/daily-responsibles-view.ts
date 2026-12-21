import type {
  DailyReminderSlotStatus,
  DailyResponsiblePersonView,
  DailyResponsiblesResponse,
} from '@/application/use-cases/daily-responsibles';
import { USER_TYPE_LABELS, type UserType } from './user-list';

/** Textos da seção "Responsáveis pelo Diário de Obra" das Configurações da obra e da linha do alto do Diário de Obra
 * (3.4), 20/12/2026, modelo aprovado (https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r, regras 1, 2, 8 e 10). Puros,
 * para os testes de tests/daily-responsibles.test.ts: a tela só põe em negrito e liga os botões. */

export type DailyResponsiblesReady = Extract<DailyResponsiblesResponse, { available: true }>;

/** O campo `responsibles` de `GET /api/diario` (regra 10): quem recebe o lembrete do diário desta obra, só os que
 * podem receber (sem bloqueio), em ordem de nome. `available` é falso sem a migração 0082 ou com falha na leitura: aí a
 * tela não mostra nada, para não dizer "ninguém recebe" quando não se sabe. `siengeLinked` vem junto porque obra sem
 * ligação com o Sienge não tem lembrete (regra 8), e o alto da aba 3.4 não tem o diário carregado para saber. */
export interface DiaryResponsibles {
  available: boolean;
  siengeLinked: boolean;
  names: string[];
}

/** O Perfil da tabela: o rótulo da grade de usuários ("Consulta", "Planejador", "Gestor", "Admin"). A seção só tem o
 * papel, sem a marca de TST: o TST aparece como Consulta, que é o que ele é para o diário. */
export const profileLabel = (role: string): string => USER_TYPE_LABELS[role as UserType] ?? role;

/** "Nenhum responsável", "1 responsável", "3 responsáveis" (o rodapé completa com "nesta obra"). */
export function responsibleCountLabel(count: number): string {
  if (count <= 0) return 'Nenhum responsável';
  return `${count} ${count === 1 ? 'responsável' : 'responsáveis'}`;
}

const people = (count: number) => `${count} ${count === 1 ? 'pessoa' : 'pessoas'}`;

/** A hora no relógio de Brasília, com a data: o horário do lembrete é o de Brasília, e o navegador pode estar em outro
 * fuso. */
export function brasiliaNow(now: Date): { date: string; year: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map(part => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, year: parts.year, hour: Number(parts.hour) };
}

/** "20/12, 10:14" em Brasília; de outro ano, "20/12/2025, 10:14". */
export function markStamp(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map(part => [part.type, part.value]),
  );
  const year = parts.year === brasiliaNow(now).year ? '' : `/${parts.year}`;
  return `${parts.day}/${parts.month}${year}, ${parts.hour}:${parts.minute}`;
}

/** A coluna "Marcado por": "Bruno · 20/12, 10:14"; sem o nome de quem marcou (perfil apagado), só a data; quem não é
 * responsável, "—". */
export function markedByText(person: Pick<DailyResponsiblePersonView, 'responsible' | 'markedByName' | 'markedAt'>, now: Date): string {
  if (!person.responsible) return '—';
  const stamp = person.markedAt ? markStamp(person.markedAt, now) : '';
  const parts = [person.markedByName.trim(), stamp].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

/** Um horário de hoje (o rodapé): o que a fila diz e, sem nada na fila, se a hora ainda não chegou ou já passou. O
 * servidor tenta durante a hora inteira (regra 9), então às 10h30 sem e-mail ainda é "ainda não saiu":
 * - "10h entregue a 2 pessoas"; com parte esperando, "10h entregue a 1 pessoa, 1 na fila";
 * - "10h na fila" (nenhum entregue ainda);
 * - "15h ainda não saiu" (antes das 16h) ou "10h não saiu" (passou a hora sem e-mail). */
export function slotStatusText(status: DailyReminderSlotStatus, hour: number): string {
  const label = `${status.slot}h`;
  const delivered = Math.max(0, status.delivered);
  const waiting = Math.max(0, status.queued - delivered);
  if (delivered > 0)
    return waiting > 0 ? `${label} entregue a ${people(delivered)}, ${waiting} na fila` : `${label} entregue a ${people(delivered)}`;
  if (waiting > 0) return `${label} na fila`;
  return hour <= status.slot ? `${label} ainda não saiu` : `${label} não saiu`;
}

/** A linha "Hoje" do rodapé, ou `null` quando não há o que dizer: obra sem Sienge (o aviso do alto já explica),
 * ninguém marcado, a fila não respondeu (`slots` nulo) ou a tela foi carregada em outro dia (`now` é a hora da leitura;
 * a resposta é de `view.today`). */
export function todayReminderText(
  view: Pick<DailyResponsiblesReady, 'siengeLinked' | 'reminderDay' | 'slots' | 'count' | 'today'>,
  now: Date,
): string | null {
  if (!view.siengeLinked) return null;
  const clock = brasiliaNow(now);
  if (clock.date !== view.today) return null;
  if (!view.reminderDay) return 'Hoje não tem lembrete: dia sem trabalho na obra';
  if (!view.slots || view.count <= 0) return null;
  return `Hoje: ${view.slots.map(slot => slotStatusText(slot, clock.hour)).join(' · ')}`;
}

/** Pode haver toggle na linha: quem pode ser marcado e quem, mesmo bloqueado, ainda está marcado (para desmarcar). */
export const hasToggle = (person: Pick<DailyResponsiblePersonView, 'block' | 'responsible'>) => !person.block || person.responsible;

/** O toggle está desligado: perfil de consulta, outra gravação no ar ou, para marcar, obra sem ligação com o Sienge
 * (regra 8). Desmarcar sempre pode. */
export function toggleDisabled(
  person: Pick<DailyResponsiblePersonView, 'block' | 'responsible'>,
  view: Pick<DailyResponsiblesReady, 'canEdit' | 'siengeLinked'>,
  saving: boolean,
): boolean {
  if (!view.canEdit || saving) return true;
  if (person.responsible) return false;
  return !view.siengeLinked || !!person.block;
}

/** O separador antes do nome de posição `index` numa lista de `length`: "A, B e C". */
export function nameSeparator(index: number, length: number): string {
  if (index <= 0) return '';
  return index === length - 1 ? ' e ' : ', ';
}

/** "A", "A e B", "A, B e C". */
export const joinNames = (names: readonly string[]) => names.map((name, index) => nameSeparator(index, names.length) + name).join('');

export const DIARY_NOBODY_TEXT = 'Ninguém recebe o lembrete do diário.';
/** O meio da linha do alto do Diário: os horários, ou por que não há lembrete (obra fora do Sienge, regra 8). */
export const diaryReminderPhrase = (siengeLinked: boolean) =>
  siengeLinked ? 'lembrete às 10h e às 15h' : 'sem lembrete: a obra não está ligada ao Sienge';

/** O que o alto do Diário de Obra (3.4) mostra (regra 10):
 * - `names`: "Responsáveis: A e B · lembrete às 10h e às 15h · mudar em Configurações". Com a obra fora do Sienge, o
 *   lembrete não sai (regra 8), e a linha diz isso no lugar dos horários;
 * - `nobody`: o aviso "Ninguém recebe o lembrete do diário. Marque um responsável em Configurações da obra.", só com a
 *   obra ligada ao Sienge (sem a ligação o diário já avisa que o envio está bloqueado);
 * - `null`: nada (sem a leitura, sem a 0082 ou obra sem Sienge e sem ninguém). */
export type DiaryResponsiblesNote = { kind: 'names'; names: string[]; reminder: boolean; text: string } | { kind: 'nobody'; text: string };

export function diaryResponsiblesNote(value: DiaryResponsibles | null | undefined): DiaryResponsiblesNote | null {
  if (!value?.available) return null;
  const names = value.names.map(name => name.trim()).filter(Boolean);
  if (names.length) {
    const text = `Responsáveis: ${joinNames(names)} · ${diaryReminderPhrase(value.siengeLinked)} · mudar em Configurações`;
    return { kind: 'names', names, reminder: value.siengeLinked, text };
  }
  if (!value.siengeLinked) return null;
  return { kind: 'nobody', text: `${DIARY_NOBODY_TEXT} Marque um responsável em Configurações da obra.` };
}

/** O endereço da seção nas Configurações da obra. */
export const DAILY_RESPONSIBLES_ANCHOR = 'diario-responsaveis';
