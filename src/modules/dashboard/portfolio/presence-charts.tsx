'use client';
import type { LocalDate } from '@/domain/entities';
import { MARK_EMOJI, SHIFT_LABEL } from '@/domain/presence';
import { StackBar } from '../charts';
import { presenceMarkSegments } from '../extras/presence-panels';
import {
  daysText,
  FLAG_KIND_LABEL,
  postCodeText,
  presenceDate,
  presenceDayMonth,
  presenceWhen,
  PRESENCE_MARK_KEYS,
  PRESENCE_MARK_SHORT,
  shiftsShort,
  type PortfolioPresence,
  type PresenceMarkCounts,
} from '../presence-panel';
import { coverageText, coverageTone } from './extras';
import { ListTable, type ListColumn } from './extras-charts';
import type { PortfolioData, PortfolioWork } from './types';

/** Lista de presença (Histograma 2.2, 03/12/2026) no Dashboard geral, na tela e no PDF, pela premissa do usuário de
 * 01/12/2026 (todo dado que existe aparece aqui). Só desenha o que `presencePortfolioOf` (`../presence-panel.ts`) já
 * somou: o resumo das obras, uma linha por obra, os presentes por dia com as obras lado a lado, as empresas somando
 * as obras e, com a obra, TODAS as pessoas que trabalharam bloqueadas, as marcas trocadas à mão (uma a uma e por
 * almoxarife), as listas vistas no grupo, as pessoas a conferir e os rascunhos não copiados. As tabelas usam
 * `ListTable`: na tela, as primeiras linhas e "Ver todas (N)"; no PDF, todas, em pedaços pela altura estimada
 * (`paperRowHeights` com as colunas exportadas daqui). Os nomes só chegam a quem tem o histograma (a célula da rota
 * segue a seção) e só das obras liberadas para a pessoa. */

const int = (value: number) => Math.round(value).toLocaleString('pt-BR');
const decimal = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const codeOf = (work: PortfolioWork) => work.code || work.name;
const toneText = (tone: string) => (tone === 'good' ? 't-good' : tone === 'warn' ? 't-warn' : tone === 'bad' ? 't-bad' : '');
const dash = (value: number) => (value ? int(value) : '—');

function WorkCell({ work }: { work: PortfolioWork }) {
  return <span title={work.name}>{codeOf(work)}</span>;
}
const markColumns = <T,>(marks: (item: T) => PresenceMarkCounts, width: number): ListColumn<T>[] =>
  PRESENCE_MARK_KEYS.map(key => ({
    label: MARK_EMOJI[key],
    hint: `${PRESENCE_MARK_SHORT[key]} (pessoas-dia)`,
    width,
    cell: item => <span className={key === 'bloqueado' && marks(item)[key] ? 't-bad' : undefined}>{dash(marks(item)[key])}</span>,
  }));

// ─── Resumo das obras ───────────────────────────────────────────────────────────────────────────────

/** Os números do período somando as obras, em cartões, e as marcas em barra com legenda. */
export function PresenceSummary({ total }: { total: PortfolioPresence }) {
  const coverage = { launched: total.launched, expected: total.expected };
  return (
    <>
      <div className="dsh-mini">
        <div>
          <div className="l">Listas copiadas</div>
          <div className="v">{int(total.lists)}</div>
          <div className="h">
            {int(total.byShift.manha)} de manhã · {int(total.byShift.tarde)} à tarde · em {total.works}{' '}
            {total.works === 1 ? 'obra' : 'obras'}
          </div>
        </div>
        <div>
          <div className="l">Dias com lista</div>
          <div className={`v ${toneText(coverageTone(coverage))}`}>{total.expected ? coverageText(coverage) : '—'}</div>
          <div className="h">dias úteis, somando as obras · {total.worksComplete} sem dia faltando</div>
        </div>
        <div>
          <div className="l">Presentes por dia</div>
          <div className="v">{total.personDays ? decimal(total.dailyAverage) : '—'}</div>
          <div className="h">soma das médias das obras · {int(total.personDays)} pessoas-dia</div>
        </div>
        <div>
          <div className="l">Trabalharam bloqueados</div>
          <div className={`v ${total.blocked ? 't-bad' : 't-good'}`}>{int(total.blocked)}</div>
          <div className="h">❌ ou 🟡 em lista copiada</div>
        </div>
        <div>
          <div className="l">Marcas à mão</div>
          <div className={`v ${total.cleared ? 't-warn' : ''}`}>{int(total.manual)}</div>
          <div className="h">{int(total.cleared)} liberando quem o portal não libera</div>
        </div>
        <div>
          <div className="l">Listas no grupo</div>
          <div className="v">{int(total.posts.total)}</div>
          <div className="h">
            {int(total.posts.withCode)} com código · {int(total.posts.withoutCode)} sem
            {total.posts.pending ? ` · ${int(total.posts.pending)} aguardando` : ''}
          </div>
        </div>
        <div>
          <div className="l">Pessoas a conferir</div>
          <div className={`v ${total.posts.flags ? 't-warn' : ''}`}>{int(total.posts.flags)}</div>
          <div className="h">em {int(total.posts.withFlags)} listas do grupo</div>
        </div>
        <div>
          <div className="l">E-mails à SST</div>
          <div className="v">{int(total.emails.total)}</div>
          <div className="h">
            {int(total.emails.copies)} das cópias · {int(total.emails.posts)} do grupo · {int(total.drafts)} rascunhos não copiados
          </div>
        </div>
      </div>
      {total.personDays > 0 ? (
        <StackBar segments={presenceMarkSegments(total.marks)} ariaLabel="Pessoas-dia por marca, somando as obras" />
      ) : (
        <p className="dsh-empty">Nenhuma pessoa nas listas copiadas do período.</p>
      )}
    </>
  );
}

// ─── Por obra ───────────────────────────────────────────────────────────────────────────────────────

export interface PresenceWorkLine {
  key: string;
  /** Ausente na linha "Todas". */
  work?: PortfolioWork;
  lists: number;
  manha: number;
  tarde: number;
  launched: number;
  expected: number;
  dailyAverage: number;
  peak?: number;
  marks: PresenceMarkCounts;
  blocked: number;
  manual: number;
  cleared: number;
  posts: number;
  withoutCode: number;
  flags: number;
  emails: number;
  drafts: number;
  lastDay?: LocalDate;
}
/** Uma linha por obra com lista no período e, por último, "Todas". */
export function presenceWorkLines(data: Pick<PortfolioData, 'rows' | 'presence'>): PresenceWorkLine[] {
  const lines: PresenceWorkLine[] = data.rows.flatMap(row => {
    const block = row.presence;
    if (!block) return [];
    return [
      {
        key: row.work.id,
        work: row.work,
        lists: block.lists,
        manha: block.byShift.manha,
        tarde: block.byShift.tarde,
        launched: block.coverage.launched,
        expected: block.coverage.expected,
        dailyAverage: block.dailyAverage,
        peak: block.peak,
        marks: block.marks,
        blocked: block.blocked.length,
        manual: block.manual.length,
        cleared: block.manual.filter(item => item.cleared).length,
        posts: block.postTotals.total,
        withoutCode: block.postTotals.withoutCode,
        flags: block.postTotals.flags,
        emails: block.emails.total,
        drafts: block.drafts.length,
        ...(block.lastDay ? { lastDay: block.lastDay } : {}),
      },
    ];
  });
  if (lines.length < 2) return lines;
  const t = data.presence;
  return [
    ...lines,
    {
      key: 'todas',
      lists: t.lists,
      manha: t.byShift.manha,
      tarde: t.byShift.tarde,
      launched: t.launched,
      expected: t.expected,
      dailyAverage: t.dailyAverage,
      marks: t.marks,
      blocked: t.blocked,
      manual: t.manual,
      cleared: t.cleared,
      posts: t.posts.total,
      withoutCode: t.posts.withoutCode,
      flags: t.posts.flags,
      emails: t.emails.total,
      drafts: t.drafts,
    },
  ];
}

export const presenceWorkColumns: ListColumn<PresenceWorkLine>[] = [
  {
    label: 'Obra',
    text: true,
    width: 13,
    measure: line => line.work?.name ?? 'Todas',
    cell: line => (line.work ? <span title={line.work.name}>{line.work.name}</span> : <b>Todas</b>),
  },
  {
    label: 'Listas',
    width: 9,
    hint: 'Listas copiadas: manhã (M) e tarde (T)',
    cell: line => (
      <span title={`${line.manha} de manhã, ${line.tarde} à tarde`}>
        <b>{int(line.lists)}</b> <span className="t-mut">{`${line.manha}M ${line.tarde}T`}</span>
      </span>
    ),
  },
  {
    label: 'Dias c/ lista',
    width: 8,
    hint: 'Dias úteis com lista copiada sobre os esperados (até ontem)',
    cell: line => {
      const coverage = { launched: line.launched, expected: line.expected };
      return <span className={toneText(coverageTone(coverage))}>{line.expected ? coverageText(coverage) : '—'}</span>;
    },
  },
  {
    label: 'Pres./dia',
    width: 6,
    hint: 'Presentes por dia com lista (manhã, ou a tarde sem a manhã); em Todas, a soma das médias',
    cell: line => (line.lists ? decimal(line.dailyAverage) : '—'),
  },
  { label: 'Pico', width: 5, cell: line => (line.peak === undefined ? '' : dash(line.peak)) },
  ...markColumns<PresenceWorkLine>(line => line.marks, 4.5),
  {
    label: 'Bloq.',
    width: 5,
    hint: 'Pessoas que trabalharam com ❌ ou 🟡 numa lista copiada',
    cell: line => <span className={line.blocked ? 't-bad' : undefined}>{dash(line.blocked)}</span>,
  },
  {
    label: 'À mão',
    width: 6,
    hint: 'Marcas trocadas à mão (entre parênteses, as que liberaram quem o portal não libera)',
    cell: line => (line.manual ? `${int(line.manual)}${line.cleared ? ` (${int(line.cleared)})` : ''}` : '—'),
  },
  { label: 'Grupo', width: 6, hint: 'Listas vistas no grupo do WhatsApp', cell: line => dash(line.posts) },
  { label: 'Sem cód.', width: 6, hint: 'Listas do grupo digitadas à mão (sem o código do módulo)', cell: line => dash(line.withoutCode) },
  {
    label: 'Conferir',
    width: 6,
    hint: 'Pessoas a conferir nas listas do grupo',
    cell: line => <span className={line.flags ? 't-warn' : undefined}>{dash(line.flags)}</span>,
  },
  { label: 'E-mails', width: 6, hint: 'E-mails à SST (cópias e listas do grupo)', cell: line => dash(line.emails) },
  { label: 'Rasc.', width: 5, hint: 'Rascunhos não copiados (fora das contas)', cell: line => dash(line.drafts) },
  {
    label: 'Última',
    width: 6,
    hint: 'Última lista copiada',
    cell: line => (line.lastDay ? presenceDayMonth(line.lastDay) : line.work ? '—' : ''),
  },
];

export function PresenceWorksTable({ lines, limit, paper }: { lines: readonly PresenceWorkLine[]; limit?: number; paper?: boolean }) {
  if (!lines.length) return <p className="dsh-empty">Nenhuma obra com lista de presença no período.</p>;
  return (
    <ListTable
      caption="Lista de presença por obra"
      columns={presenceWorkColumns}
      items={lines}
      rowKey={line => line.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Presentes por dia, as obras lado a lado ────────────────────────────────────────────────────────

type DayRow = PortfolioPresence['days'][number];
export function presenceDayColumns(works: readonly PortfolioWork[]): ListColumn<DayRow>[] {
  const each = Math.max(5, Math.floor((80 / Math.max(1, works.length)) * 10) / 10);
  return [
    { label: 'Dia', text: true, width: 10, cell: row => <span title={presenceDate(row.day)}>{presenceDayMonth(row.day)}</span> },
    ...works.map((work): ListColumn<DayRow> => ({
      label: codeOf(work),
      hint: `${work.name}: presentes na lista que vale (T = só a lista da tarde)`,
      width: each,
      cell: row => {
        const cell = row.byWork[work.id];
        if (!cell) return <span className="t-mut">—</span>;
        return (
          <span title={`${work.name}: listas de ${shiftsShort(cell.shifts)}; vale a ${SHIFT_LABEL[cell.shift].toLowerCase()}`}>
            {int(cell.present)}
            {cell.shift === 'tarde' ? <span className="t-mut"> T</span> : null}
          </span>
        );
      },
    })),
    { label: 'Total', width: 10, cell: row => <b>{int(row.total)}</b> },
  ];
}
export function PresenceDaysTable({ total, limit, paper }: { total: PortfolioPresence; limit?: number; paper?: boolean }) {
  if (!total.days.length) return <p className="dsh-empty">Nenhuma lista copiada no período.</p>;
  return (
    <ListTable
      caption="Presentes por dia, por obra"
      columns={presenceDayColumns(total.dayWorks)}
      items={total.days}
      rowKey={row => row.day}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Empresas somando as obras ──────────────────────────────────────────────────────────────────────

type CompanyRow = PortfolioPresence['companies'][number];
const companyWorks = (row: CompanyRow) => row.byWork.map(cell => `${codeOf(cell.work)} ${int(cell.personDays)}`).join(' · ');
export const presenceCompanyColumns: ListColumn<CompanyRow>[] = [
  { label: 'Empresa', text: true, width: 27, measure: row => row.name, cell: row => <span title={row.name}>{row.name}</span> },
  { label: 'Vínculo', text: true, width: 10, cell: row => (row.own ? 'Próprio' : 'Empreiteiro') },
  { label: 'Pessoas-dia', width: 9, cell: row => <b>{int(row.personDays)}</b> },
  ...markColumns<CompanyRow>(row => row.marks, 6),
  {
    label: 'Por obra',
    text: true,
    width: 30,
    measure: companyWorks,
    cell: row => (
      <span
        className="t-mut"
        title={row.byWork.map(cell => `${cell.work.name}: ${int(cell.personDays)} pessoas-dia em ${int(cell.days)} dias`).join('\n')}
      >
        {companyWorks(row)}
      </span>
    ),
  },
];
export function PresenceCompaniesTable({ rows, limit, paper }: { rows: PortfolioPresence['companies']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhuma empresa nas listas do período.</p>;
  return (
    <ListTable
      caption="Empresas da lista de presença, somando as obras"
      columns={presenceCompanyColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Quem trabalhou bloqueado ───────────────────────────────────────────────────────────────────────

type BlockedRow = PortfolioPresence['blockedPeople'][number];
const personLabel = (row: { name: string; role?: string }) => `${row.name}${row.role ? ` (${row.role})` : ''}`;
export const presenceBlockedColumns: ListColumn<BlockedRow>[] = [
  { label: 'Pessoa', text: true, width: 20, measure: personLabel, cell: row => personLabel(row) },
  { label: 'Obra', text: true, width: 8, cell: row => <WorkCell work={row.work} /> },
  { label: 'Empresa', text: true, width: 15, measure: row => row.company, cell: row => row.company },
  { label: 'Marca', width: 6, cell: row => row.marks.map(mark => MARK_EMOJI[mark]).join(' ') },
  {
    label: 'Dias',
    text: true,
    width: 18,
    measure: row => daysText(row.days, row.days.length),
    cell: row => (
      <span title={`${row.days.length} dias`}>
        <b>{row.days.length}</b> <span className="t-mut">{daysText(row.days, row.days.length)}</span>
      </span>
    ),
  },
  { label: 'Listas', width: 6, hint: 'Listas copiadas com a pessoa bloqueada (manhã e tarde contam à parte)', cell: row => int(row.lists) },
  { label: 'Motivo', text: true, width: 27, measure: row => row.reasons.join('; '), cell: row => row.reasons.join('; ') || '—' },
];
export function PresenceBlockedTable({
  rows,
  limit,
  paper,
}: {
  rows: PortfolioPresence['blockedPeople'];
  limit?: number;
  paper?: boolean;
}) {
  if (!rows.length) return <p className="dsh-empty">Ninguém trabalhou com ❌ ou 🟡 no período.</p>;
  return (
    <ListTable
      caption="Quem trabalhou bloqueado"
      columns={presenceBlockedColumns}
      items={rows}
      rowKey={row => `${row.work.id}-${row.key}`}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Marcas trocadas à mão ──────────────────────────────────────────────────────────────────────────

type ManualRow = PortfolioPresence['manualMarks'][number];
export const presenceManualColumns: ListColumn<ManualRow>[] = [
  { label: 'Pessoa', text: true, width: 17, measure: row => row.name, cell: row => row.name },
  { label: 'Obra', text: true, width: 8, cell: row => <WorkCell work={row.work} /> },
  { label: 'Dia', width: 6, cell: row => <span title={presenceDate(row.day)}>{presenceDayMonth(row.day)}</span> },
  { label: 'Turno', width: 6, cell: row => shiftsShort(row.shifts) },
  { label: 'Empresa', text: true, width: 13, measure: row => row.company, cell: row => row.company },
  {
    label: 'Portal → mão',
    width: 9,
    hint: '"liberou" = de ❌/🟡 para ✅/⭕ (manda e-mail à SST)',
    cell: row => (
      <span className={row.cleared ? 't-warn' : undefined}>
        {MARK_EMOJI[row.from]} → {MARK_EMOJI[row.to]}
        {row.cleared ? ' liberou' : ''}
      </span>
    ),
  },
  { label: 'Motivo', text: true, width: 27, measure: row => row.reason, cell: row => row.reason || '—' },
  { label: 'Por', text: true, width: 14, measure: row => row.byName, cell: row => row.byName },
];
export function PresenceManualTable({ rows, limit, paper }: { rows: PortfolioPresence['manualMarks']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhuma marca trocada à mão no período.</p>;
  return (
    <ListTable
      caption="Marcas trocadas à mão"
      columns={presenceManualColumns}
      items={rows}
      rowKey={row => `${row.work.id}-${row.day}-${row.name}-${row.from}-${row.to}-${row.reason}`}
      limit={limit}
      paper={paper}
    />
  );
}

type AuthorRow = PortfolioPresence['authors'][number];
export const presenceAuthorColumns: ListColumn<AuthorRow>[] = [
  { label: 'Quem marcou', text: true, width: 40, measure: row => row.name, cell: row => row.name },
  { label: 'Obra', text: true, width: 21, cell: row => <WorkCell work={row.work} /> },
  { label: 'Marcas', width: 13, cell: row => <b>{int(row.marks)}</b> },
  { label: 'Liberou', width: 13, cell: row => <span className={row.cleared ? 't-warn' : undefined}>{dash(row.cleared)}</span> },
  { label: 'Dias', width: 13, cell: row => int(row.days) },
];
export function PresenceAuthorsTable({ rows, limit, paper }: { rows: PortfolioPresence['authors']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Ninguém trocou marca à mão no período.</p>;
  return (
    <ListTable
      caption="Marcas à mão por almoxarife"
      columns={presenceAuthorColumns}
      items={rows}
      rowKey={row => `${row.work.id}-${row.name}`}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Listas vistas no grupo e pessoas a conferir ────────────────────────────────────────────────────

type PostRow = PortfolioPresence['postList'][number];
export const presencePostColumns: ListColumn<PostRow>[] = [
  { label: 'Quando', text: true, width: 11, cell: row => presenceWhen(row.postedAt) },
  { label: 'Obra', text: true, width: 9, cell: row => <WorkCell work={row.work} /> },
  { label: 'Quem postou', text: true, width: 19, measure: row => row.author, cell: row => row.author || '—' },
  { label: 'Código', text: true, width: 20, measure: postCodeText, cell: row => postCodeText(row) },
  {
    label: 'A conferir',
    width: 9,
    cell: row => (row.checked ? <span className={row.flags.length ? 't-warn' : undefined}>{dash(row.flags.length)}</span> : '—'),
  },
  { label: 'E-mails', width: 8, cell: row => dash(row.emailed) },
  { label: 'Observação', text: true, width: 24, measure: row => row.note ?? '', cell: row => row.note || '—' },
];
export function PresencePostsTable({ rows, limit, paper }: { rows: PortfolioPresence['postList']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhuma lista vista nos grupos no período.</p>;
  return (
    <ListTable
      caption="Listas vistas no grupo do WhatsApp"
      columns={presencePostColumns}
      items={rows}
      rowKey={row => `${row.work.id}-${row.postedAt}-${row.author}`}
      limit={limit}
      paper={paper}
    />
  );
}

export interface PresenceFlagLine {
  key: string;
  work: PortfolioWork;
  postedAt: string;
  name: string;
  company: string;
  expected: string;
  shown: string;
  why: string;
}
/** As pessoas a conferir de todas as listas do grupo, uma por linha, com a obra e a hora da lista. */
export const presenceFlagLines = (total: PortfolioPresence): PresenceFlagLine[] =>
  total.postList.flatMap((post, postIndex) =>
    post.flags.map((flag, index) => ({
      key: `${post.work.id}-${postIndex}-${index}`,
      work: post.work,
      postedAt: post.postedAt,
      name: flag.name,
      company: flag.company,
      expected: flag.expectedMark ? MARK_EMOJI[flag.expectedMark] : '—',
      shown: MARK_EMOJI[flag.shownMark],
      why: flag.note || FLAG_KIND_LABEL[flag.kind],
    })),
  );
export const presenceFlagColumns: ListColumn<PresenceFlagLine>[] = [
  { label: 'Pessoa', text: true, width: 20, measure: row => row.name, cell: row => row.name },
  { label: 'Obra', text: true, width: 9, cell: row => <WorkCell work={row.work} /> },
  { label: 'Lista de', text: true, width: 11, cell: row => presenceWhen(row.postedAt) },
  { label: 'Empresa', text: true, width: 15, measure: row => row.company, cell: row => row.company || '—' },
  { label: 'Portal', width: 8, cell: row => row.expected },
  { label: 'No grupo', width: 9, cell: row => row.shown },
  { label: 'Por quê', text: true, width: 28, measure: row => row.why, cell: row => row.why },
];
export function PresenceFlagsTable({ rows, limit, paper }: { rows: readonly PresenceFlagLine[]; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Ninguém a conferir nas listas do grupo no período.</p>;
  return (
    <ListTable
      caption="Pessoas a conferir nas listas do grupo"
      columns={presenceFlagColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Rascunhos não copiados ─────────────────────────────────────────────────────────────────────────

type DraftRow = PortfolioPresence['draftList'][number];
export const presenceDraftColumns: ListColumn<DraftRow>[] = [
  { label: 'Obra', text: true, width: 50, measure: row => row.work.name, cell: row => <span title={row.work.name}>{row.work.name}</span> },
  { label: 'Dia', width: 25, cell: row => presenceDate(row.day) },
  { label: 'Turno', text: true, width: 25, cell: row => SHIFT_LABEL[row.shift].toLowerCase() },
];
export function PresenceDraftsTable({ rows, limit, paper }: { rows: PortfolioPresence['draftList']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhum rascunho sem cópia no período.</p>;
  return (
    <ListTable
      caption="Rascunhos não copiados"
      columns={presenceDraftColumns}
      items={rows}
      rowKey={row => `${row.work.id}-${row.day}-${row.shift}`}
      limit={limit}
      paper={paper}
    />
  );
}
