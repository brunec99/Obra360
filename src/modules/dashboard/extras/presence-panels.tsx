'use client';
import type { ReactNode } from 'react';
import { MARK_EMOJI, SHIFT_LABEL } from '@/domain/presence';
import { formatDate } from '@/shared/format';
import { CHART, STATUS } from '@/shared/palette';
import { HBars, StackBar } from '../charts';
import { dayMonth, plural } from '../model';
import {
  postCodeText,
  presenceDayMonth,
  presenceWhen,
  PRESENCE_MARK_KEYS,
  PRESENCE_MARK_SHORT,
  shiftsShort,
  daysText,
  FLAG_KIND_LABEL,
  type PresenceBlock,
  type PresenceMarkCounts,
  type PresenceMarkKey,
} from '../presence-panel';
import { crewLabel, DETAIL_FLOW, type FlowOptions } from './extras-summary';
import {
  Block,
  CoverageMini,
  Frame,
  Mini,
  MissingDays,
  NAME,
  ScreenTable,
  type DetailItem,
  type ExtrasPanelContext,
  type GridColumn,
  type GridTable,
  type Variant,
} from './panels';

/** Lista de presença (Histograma 2.2, 03/12/2026) na aba 0 e no PDF dela, pela premissa do usuário de 01/12/2026
 * (todo dado que existe aparece nos dashboards). O bloco chega pronto de `GET /api/dashboard/extras` (célula
 * `presence`, só para quem tem o histograma); as contas e as regras estão em `../presence-panel.ts`.
 *
 * Na tela: três blocos de resumo (listas, presentes e marcas, controle da SST) e, abaixo, TODAS as tabelas com 5
 * linhas e "Ver todas (N)": presentes por dia, marcas por empresa, quem trabalhou bloqueado, marcas trocadas à mão
 * (uma a uma e por almoxarife), listas vistas no grupo, pessoas a conferir e rascunhos não copiados. No PDF: a folha
 * "Lista de presença" (o resumo, os últimos dias e as maiores empresas) e as folhas "Lista de presença · listas
 * completas", em uma coluna larga por folha (`PRESENCE_DETAIL_FLOW`), com as tabelas inteiras. Como as linhas dessas
 * folhas têm altura fixa (17 px, a conta de `flowColumns`), o texto longo (nome, empresa, motivo) quebra em linhas de
 * continuação da própria tabela (`wrapText`), sem reticências: nada se corta no papel. */

export const PRESENCE_MARK_COLORS: Record<PresenceMarkKey, string> = {
  liberado: STATUS.good,
  ressalva: CHART.planned,
  bloqueado: STATUS.danger,
  falta_integracao: '#eda100',
};
const markHead = (key: PresenceMarkKey) => MARK_EMOJI[key];
const markColumns = (): GridColumn[] => PRESENCE_MARK_KEYS.map(key => ({ label: markHead(key), width: '34px', kind: 'plain' as const }));
const markCells = (counts: PresenceMarkCounts) => PRESENCE_MARK_KEYS.map(key => (counts[key] ? counts[key] : '—'));
/** As marcas como barra empilhada, com o emoji e o nome na legenda (a cor sozinha não carrega informação). */
export const presenceMarkSegments = (counts: PresenceMarkCounts) =>
  PRESENCE_MARK_KEYS.map(key => ({
    label: `${MARK_EMOJI[key]} ${PRESENCE_MARK_SHORT[key]}`,
    value: counts[key],
    color: PRESENCE_MARK_COLORS[key],
  }));

/** Quebra o texto em linhas de até `width` caracteres, nas palavras (a palavra maior que a linha é partida). */
export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (word.length > width) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

type Row = GridTable['rows'][number];
/** No papel, as colunas de texto com `budget` (caracteres por linha) quebram em linhas de continuação, com as outras
 * células vazias: cada linha continua com 17 px e a conta das folhas segue certa. Na tela (`budgets` ausente) nada muda. */
function wrapRows(rows: Row[], budgets?: readonly (number | undefined)[]): Row[] {
  if (!budgets) return rows;
  return rows.flatMap(row => {
    const columns = row.cells.map((cell, index) => {
      const budget = budgets[index];
      return budget && typeof cell === 'string' ? wrapText(cell, budget) : [cell];
    });
    const height = Math.max(1, ...columns.map(lines => lines.length));
    return Array.from({ length: height }, (_, line) => ({
      key: line ? `${row.key}~${line}` : row.key,
      ...(line === 0 && row.title ? { title: row.title } : {}),
      cells: columns.map(lines => lines[line] ?? ''),
    }));
  });
}

/** Tela ou papel: no papel as larguras são fixas para a quebra por caracteres valer. */
interface TableOptions {
  paper?: boolean;
}
/** Uma coluna de texto: na tela ocupa o resto e corta com reticências (o nome inteiro fica no `title`); no papel tem
 * largura fixa e quebra. `wide` é a coluna que pode ter texto longo (motivo, observação), que na tela também quebra. */
const textColumn = (label: string, paperWidth: number, options: TableOptions, wide = false): GridColumn =>
  options.paper
    ? { label, width: `${paperWidth}px`, kind: 'txt' }
    : wide
      ? { label, width: 'minmax(0, 1.4fr)', kind: 'muted' }
      : NAME(label);
/** Caracteres por linha numa coluna de papel: a fonte das folhas (10,5 px) tem em média menos de 6 px por caractere. */
const budgetOf = (paperWidth: number) => Math.floor(paperWidth / 6.2);

// ─── As tabelas (tela e papel) ──────────────────────────────────────────────────────────────────────

export function presenceDaysTable(data: PresenceBlock): GridTable {
  return {
    label: 'Presentes por dia',
    columns: [
      { label: 'Dia', width: '44px', kind: 'txt' },
      { label: 'Listas', width: '48px', kind: 'muted' },
      { label: 'Vale', width: '58px', kind: 'muted' },
      { label: 'Presentes', width: '66px', kind: 'num' },
      ...markColumns(),
      { label: 'À mão', width: '44px', kind: 'plain' },
    ],
    rows: data.days.map(day => ({
      key: day.day,
      title: formatDate(day.day),
      cells: [
        presenceDayMonth(day.day),
        shiftsShort(day.shifts),
        SHIFT_LABEL[day.shift].toLowerCase(),
        day.present,
        ...markCells(day.marks),
        day.manual || '—',
      ],
    })),
  };
}

export function presenceCompaniesTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const name = 300;
  return {
    label: 'Marcas por empresa',
    columns: [
      textColumn('Empresa', name, options),
      { label: 'Tipo', width: '72px', kind: 'muted' },
      { label: 'Pessoas-dia', width: '76px', kind: 'num' },
      { label: 'Dias', width: '36px', kind: 'plain' },
      ...markColumns(),
    ],
    rows: wrapRows(
      data.companies.map(company => ({
        key: company.key,
        title: company.name,
        cells: [company.name, company.own ? 'próprio' : 'empreiteiro', company.personDays, company.days, ...markCells(company.marks)],
      })),
      options.paper ? [budgetOf(name)] : undefined,
    ),
  };
}

export function presenceBlockedTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const [name, company, reason] = [210, 170, 330];
  return {
    label: 'Quem trabalhou bloqueado',
    columns: [
      textColumn('Pessoa', name, options),
      textColumn('Empresa', company, options),
      { label: 'Marca', width: '50px', kind: 'plain' },
      { label: 'Dias', width: options.paper ? '150px' : '36px', kind: options.paper ? 'muted' : 'plain' },
      { label: 'Listas', width: '42px', kind: 'plain' },
      textColumn('Motivo', reason, options, true),
    ],
    rows: wrapRows(
      data.blocked.map(person => ({
        key: person.key,
        title: `${person.name}${person.role ? ` (${person.role})` : ''}: ${daysText(person.days, person.days.length)}`,
        cells: [
          `${person.name}${person.role ? ` (${person.role})` : ''}`,
          person.company,
          person.marks.map(mark => MARK_EMOJI[mark]).join(' '),
          options.paper ? daysText(person.days, person.days.length) : person.days.length,
          person.lists,
          person.reasons.join('; ') || '—',
        ],
      })),
      options.paper ? [budgetOf(name), budgetOf(company), undefined, budgetOf(150), undefined, budgetOf(reason)] : undefined,
    ),
  };
}

export function presenceManualTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const [name, company, reason, by] = [190, 150, 300, 130];
  return {
    label: 'Marcas trocadas à mão',
    columns: [
      { label: 'Dia', width: '44px', kind: 'txt' },
      { label: 'Turno', width: '44px', kind: 'muted' },
      textColumn('Pessoa', name, options),
      textColumn('Empresa', company, options),
      { label: 'Portal → mão', width: '84px', kind: 'plain' },
      textColumn('Motivo', reason, options, true),
      textColumn('Por', by, options),
    ],
    rows: wrapRows(
      data.manual.map((row, index) => ({
        key: `${row.day}-${index}`,
        title: `${row.name}, ${row.company}`,
        cells: [
          presenceDayMonth(row.day),
          shiftsShort(row.shifts),
          row.name,
          row.company,
          `${MARK_EMOJI[row.from]} → ${MARK_EMOJI[row.to]}${row.cleared ? ' liberou' : ''}`,
          row.reason || '—',
          row.byName,
        ],
      })),
      options.paper ? [undefined, undefined, budgetOf(name), budgetOf(company), undefined, budgetOf(reason), budgetOf(by)] : undefined,
    ),
  };
}

export function presenceAuthorsTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const name = 300;
  return {
    label: 'Marcas à mão por almoxarife',
    columns: [
      textColumn('Quem marcou', name, options),
      { label: 'Marcas', width: '52px', kind: 'num' },
      { label: 'Liberou', width: '52px', kind: 'plain' },
      { label: 'Dias', width: '36px', kind: 'plain' },
    ],
    rows: wrapRows(
      data.authors.map((author, index) => ({
        key: `${author.name}-${index}`,
        title: author.name,
        cells: [author.name, author.marks, author.cleared || '—', author.days],
      })),
      options.paper ? [budgetOf(name)] : undefined,
    ),
  };
}

export function presencePostsTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const [author, code, note] = [190, 190, 300];
  return {
    label: 'Listas vistas no grupo',
    columns: [
      { label: 'Quando', width: '80px', kind: 'txt' },
      textColumn('Quem postou', author, options),
      textColumn('Código', code, options),
      { label: 'A conferir', width: '62px', kind: 'num' },
      { label: 'E-mails', width: '50px', kind: 'plain' },
      textColumn('Observação', note, options, true),
    ],
    rows: wrapRows(
      data.posts.map((post, index) => ({
        key: `${post.postedAt}-${index}`,
        title: post.author,
        cells: [
          presenceWhen(post.postedAt),
          post.author || '—',
          postCodeText(post),
          post.checked ? post.flags.length : '—',
          post.emailed || '—',
          post.note || '—',
        ],
      })),
      options.paper ? [undefined, budgetOf(author), budgetOf(code), undefined, undefined, budgetOf(note)] : undefined,
    ),
  };
}

export function presenceFlagsTable(data: PresenceBlock, options: TableOptions = {}): GridTable {
  const [name, company, note] = [210, 160, 330];
  const flags = data.posts.flatMap((post, postIndex) => post.flags.map((flag, index) => ({ post, flag, key: `${postIndex}-${index}` })));
  return {
    label: 'Pessoas a conferir nas listas do grupo',
    columns: [
      { label: 'Lista de', width: '80px', kind: 'txt' },
      textColumn('Pessoa', name, options),
      textColumn('Empresa', company, options),
      { label: 'Portal', width: '48px', kind: 'plain' },
      { label: 'No grupo', width: '58px', kind: 'plain' },
      textColumn('Por quê', note, options, true),
    ],
    rows: wrapRows(
      flags.map(({ post, flag, key }) => ({
        key,
        title: flag.name,
        cells: [
          presenceWhen(post.postedAt),
          flag.name,
          flag.company || '—',
          flag.expectedMark ? MARK_EMOJI[flag.expectedMark] : '—',
          MARK_EMOJI[flag.shownMark],
          flag.note || FLAG_KIND_LABEL[flag.kind],
        ],
      })),
      options.paper ? [undefined, budgetOf(name), budgetOf(company), undefined, undefined, budgetOf(note)] : undefined,
    ),
  };
}

export function presenceDraftsTable(data: PresenceBlock): GridTable {
  return {
    label: 'Rascunhos não copiados',
    columns: [
      { label: 'Dia', width: '90px', kind: 'txt' },
      { label: 'Turno', width: 'minmax(0, 1fr)', kind: 'muted' },
    ],
    rows: data.drafts.map(draft => ({
      key: `${draft.day}-${draft.shift}`,
      cells: [formatDate(draft.day), SHIFT_LABEL[draft.shift].toLowerCase()],
    })),
  };
}

const flagCount = (data: PresenceBlock) => data.posts.reduce((sum, post) => sum + post.flags.length, 0);

// ─── O quadro ───────────────────────────────────────────────────────────────────────────────────────

/** Últimos dias com lista e maiores empresas no papel: a folha tem altura fixa. */
const PAPER_DAYS = 12;
const PAPER_COMPANIES = 6;

export function PresencePanel({ data, variant, ctx }: { data: PresenceBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const none = data.lists === 0;
  const cleared = data.manual.filter(row => row.cleared).length;
  const flags = flagCount(data);
  const recent = data.days.slice(-PAPER_DAYS);
  return (
    <Frame
      variant={variant}
      title="Aba 2.2 · Lista de presença"
      desc={`Listas copiadas para o grupo ${ctx.periodIn}, até ${dayMonth(ctx.end)}. Vale a última cópia de cada lista; os presentes do dia são os da lista da manhã ou, sem ela, os da tarde. ❌ inclui quem não tem cadastro no portal.`}
      columns={3}
      paperColumns={paper ? 3 : undefined}
      ctx={ctx}
      more={paper ? undefined : <PresenceTables data={data} ctx={ctx} />}
    >
      <Block title={`Listas ${ctx.periodOf}`} desc="Listas copiadas para o grupo, dias úteis com lista e rascunhos que não foram copiados.">
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Listas copiadas" value={data.lists} hint={`${data.byShift.manha} de manhã · ${data.byShift.tarde} à tarde`} />
          <CoverageMini coverage={data.coverage} label="Dias com lista" />
          <Mini label="Corrigidas" value={data.corrected} hint="copiadas de novo" />
          <Mini
            label="Rascunhos"
            value={data.drafts.length}
            hint="não copiados, fora das contas"
            tone={data.drafts.length ? 'warn' : undefined}
          />
        </div>
        <MissingDays coverage={data.coverage} what="lista copiada" />
        {none && data.lastDay && <p className="dsh-empty">Última lista copiada: {formatDate(data.lastDay)}.</p>}
      </Block>
      <Block title="Presentes e marcas" desc="Pessoas por dia com lista e as marcas somadas em pessoas-dia (✅ ⭕ ❌ 🟡).">
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Presentes por dia" value={none ? '—' : crewLabel(data.dailyAverage)} hint="média nos dias com lista" />
          <Mini label="Pico" value={none ? '—' : data.peak} hint={data.peakDay ? `em ${dayMonth(data.peakDay)}` : undefined} />
        </div>
        {data.personDays > 0 ? (
          <StackBar segments={presenceMarkSegments(data.marks)} ariaLabel="Pessoas-dia por marca" />
        ) : (
          <p className="dsh-empty">Nenhuma pessoa nas listas copiadas {ctx.periodIn}.</p>
        )}
      </Block>
      <Block title="Controle da SST" desc="Quem trabalhou com ❌ ou 🟡, marcas trocadas à mão, listas vistas no grupo e e-mails à SST.">
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini
            label="Trabalharam bloqueados"
            value={data.blocked.length}
            hint="❌ ou 🟡 em lista copiada"
            tone={data.blocked.length ? 'bad' : 'good'}
          />
          <Mini
            label="Marcas à mão"
            value={data.manual.length}
            hint={`${cleared} liberando quem o portal não libera`}
            tone={cleared ? 'warn' : undefined}
          />
          <Mini
            label="Listas no grupo"
            value={data.postTotals.total}
            hint={`${data.postTotals.withCode} com código · ${data.postTotals.withoutCode} sem${data.postTotals.pending ? ` · ${data.postTotals.pending} a conferir` : ''}`}
          />
          <Mini
            label="Pessoas a conferir"
            value={flags}
            hint={`em ${plural(data.postTotals.withFlags, 'lista', 'listas')} do grupo`}
            tone={flags ? 'warn' : undefined}
          />
          <Mini label="E-mails à SST" value={data.emails.total} hint={`${data.emails.copies} das cópias · ${data.emails.posts} do grupo`} />
        </div>
      </Block>
      {paper && (
        <>
          <Block
            title={`Presentes por dia${data.days.length > PAPER_DAYS ? ` (os ${PAPER_DAYS} últimos)` : ''}`}
            desc="Todos os dias estão nas folhas das listas completas."
          >
            {recent.length ? (
              <HBars
                rows={recent.map(day => ({ label: `${presenceDayMonth(day.day)} ${shiftsShort([day.shift])}`, value: day.present }))}
              />
            ) : (
              <p className="dsh-empty">Nenhuma lista copiada {ctx.periodIn}.</p>
            )}
          </Block>
          <Block title="Maiores empresas" desc={`As ${PAPER_COMPANIES} empresas com mais pessoas-dia ${ctx.periodIn}.`}>
            {data.companies.length ? (
              <HBars
                rows={data.companies
                  .slice(0, PAPER_COMPANIES)
                  .map(company => ({ label: company.own ? `${company.name} (próprio)` : company.name, value: company.personDays }))}
              />
            ) : (
              <p className="dsh-empty">Nenhuma empresa nas listas {ctx.periodIn}.</p>
            )}
          </Block>
        </>
      )}
    </Frame>
  );
}

/** As tabelas inteiras na tela, com 5 linhas e "Ver todas (N)". */
function PresenceTables({ data, ctx }: { data: PresenceBlock; ctx: ExtrasPanelContext }) {
  const table = (title: string, desc: string, grid: GridTable, empty: string, gender: 'f' | 'm' = 'f'): ReactNode => (
    <Block key={grid.label} title={title} desc={desc}>
      {grid.rows.length ? <ScreenTable table={grid} gender={gender} /> : <p className="dsh-empty">{empty}</p>}
    </Block>
  );
  return (
    <>
      {table(
        'Presentes por dia',
        'Listas = turnos copiados (M manhã, T tarde); vale = a lista que conta no dia. As marcas são das pessoas dessa lista.',
        presenceDaysTable(data),
        `Nenhuma lista copiada ${ctx.periodIn}.`,
        'm',
      )}
      {table(
        'Marcas por empresa',
        `Todas as empresas das listas que valem ${ctx.periodIn}, por pessoas-dia, com as marcas de cada uma.`,
        presenceCompaniesTable(data),
        `Nenhuma empresa ${ctx.periodIn}.`,
      )}
      {table(
        'Quem trabalhou bloqueado',
        'Pessoas com ❌ (bloqueado ou sem cadastro) ou 🟡 (falta integração) em qualquer lista copiada, manhã ou tarde, com o motivo.',
        presenceBlockedTable(data),
        `Ninguém trabalhou bloqueado ${ctx.periodIn}.`,
      )}
      {table(
        'Marcas trocadas à mão',
        'Cada troca do almoxarife sobre a marca do portal, com o motivo; "liberou" = de ❌/🟡 para ✅/⭕ (manda e-mail à SST).',
        presenceManualTable(data),
        `Nenhuma marca trocada à mão ${ctx.periodIn}.`,
      )}
      {table(
        'Por almoxarife',
        'Quantas marcas cada pessoa trocou, quantas liberando e em quantos dias.',
        presenceAuthorsTable(data),
        'Nenhuma.',
        'm',
      )}
      {table(
        'Listas vistas no grupo',
        'Listas que apareceram no grupo do WhatsApp: com código = geradas pelo módulo; sem código = digitadas à mão.',
        presencePostsTable(data),
        `Nenhuma lista vista no grupo ${ctx.periodIn}.`,
      )}
      {table(
        'Pessoas a conferir',
        'Quem a conferência das listas do grupo apontou: marcado diferente do portal, não achado ou com nome repetido.',
        presenceFlagsTable(data),
        'Ninguém a conferir.',
        'm',
      )}
      {data.drafts.length > 0 &&
        table(
          'Rascunhos não copiados',
          'Listas abertas e nunca copiadas para o grupo: ficam fora de todas as contas.',
          presenceDraftsTable(data),
          'Nenhum.',
          'm',
        )}
    </>
  );
}

// ─── Folhas "Lista de presença · listas completas" do PDF ───────────────────────────────────────────

/** Uma coluna larga por folha: os motivos e as observações cabem com menos quebras. */
export const PRESENCE_DETAIL_FLOW: FlowOptions = { ...DETAIL_FLOW, columnsPerSheet: 1 };

/** As tabelas inteiras da lista de presença para as folhas do PDF, na ordem da tela; lista vazia não entra. */
export function presenceDetailItems(data: PresenceBlock, ctx: Pick<ExtrasPanelContext, 'periodIn'>): DetailItem[] {
  const items: DetailItem[] = [];
  const paper = { paper: true };
  const table = (key: string, title: string, desc: string, grid: GridTable) => {
    if (grid.rows.length) items.push({ kind: 'table', key, title, desc, table: grid });
  };
  table(
    'presenca-dias',
    `2.2 Lista de presença · ${plural(data.days.length, 'dia com lista', 'dias com lista')}`,
    `Listas = turnos copiados (M manhã, T tarde); vale = a lista que conta no dia (a da manhã ou, sem ela, a da tarde). Marcas ✅ liberado, ⭕ com ressalva, ❌ bloqueado ou sem cadastro, 🟡 falta integração.`,
    presenceDaysTable(data),
  );
  table(
    'presenca-empresas',
    `2.2 Lista de presença · ${plural(data.companies.length, 'empresa', 'empresas')}`,
    `Todas as empresas das listas que valem ${ctx.periodIn}, por pessoas-dia, com as marcas de cada uma.`,
    presenceCompaniesTable(data, paper),
  );
  table(
    'presenca-bloqueados',
    `2.2 Lista de presença · ${plural(data.blocked.length, 'pessoa trabalhou', 'pessoas trabalharam')} bloqueadas`,
    'Pessoas com ❌ ou 🟡 em qualquer lista copiada (manhã ou tarde), com os dias, em quantas listas e o motivo (o da marca à mão ou o do portal).',
    presenceBlockedTable(data, paper),
  );
  table(
    'presenca-manual',
    `2.2 Lista de presença · ${plural(data.manual.length, 'marca trocada à mão', 'marcas trocadas à mão')}`,
    'Cada troca do almoxarife sobre a marca do portal, com o motivo e quem marcou; "liberou" = de ❌/🟡 para ✅/⭕, o caso que manda e-mail à SST.',
    presenceManualTable(data, paper),
  );
  table(
    'presenca-almoxarifes',
    `2.2 Lista de presença · marcas à mão por ${plural(data.authors.length, 'pessoa', 'pessoas')}`,
    'Quantas marcas cada pessoa trocou, quantas liberando quem o portal não libera e em quantos dias.',
    presenceAuthorsTable(data, paper),
  );
  table(
    'presenca-grupo',
    `2.2 Lista de presença · ${plural(data.posts.length, 'lista vista', 'listas vistas')} no grupo`,
    'Listas que apareceram no grupo do WhatsApp: com código = geradas pelo módulo; sem código = digitadas à mão; a conferir = pessoas apontadas.',
    presencePostsTable(data, paper),
  );
  table(
    'presenca-conferir',
    `2.2 Lista de presença · ${plural(flagCount(data), 'pessoa a conferir', 'pessoas a conferir')}`,
    'Quem a conferência das listas do grupo apontou: marcado diferente do portal, não achado no portal ou com nome repetido.',
    presenceFlagsTable(data, paper),
  );
  table(
    'presenca-rascunhos',
    `2.2 Lista de presença · ${plural(data.drafts.length, 'rascunho não copiado', 'rascunhos não copiados')}`,
    'Listas abertas e nunca copiadas para o grupo: ficam fora de todas as contas.',
    presenceDraftsTable(data),
  );
  return items;
}
