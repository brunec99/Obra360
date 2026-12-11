'use client';
import Link from 'next/link';
import { formatStockMoney } from '@/domain/stock';
import { STOCK_ENTRY_STATUS_LABEL, type StockEntryStatus } from '@/domain/stock-entry';
import type { StockEntryBlock, StockEntryListItem } from '@/domain/stock-entry-report';
import { workPath } from '@/shared/format';
import { dayMonth, plural, type PanelState, type Tone } from '../model';
import { oneDecimal } from './extras-summary';
import {
  Block,
  Frame,
  Grid,
  Mini,
  NAME,
  ScreenTable,
  type DetailItem,
  type ExtrasPanelContext,
  type GridTable,
  type Variant,
} from './panels';

/** Quadro "2.5 · Entradas de nota" da aba 0 (07/12/2026, regra 15 do modelo da entrada de nota): os números da obra
 * no período escolhido, nas duas saídas dos quadros de 12/11 (`screen` é o corpo do módulo na tela, `paper` o painel
 * da folha "Entradas de nota" do PDF). O bloco chega pronto de `GET /api/dashboard/extras?entradas=1`
 * (`buildStockEntryBlock`): nada é contado aqui.
 *
 * - Números do período: notas lançadas no Sienge (com o valor), divergentes (avisadas ao Suprimentos; a mesma nota
 *   avisada de novo conta uma vez), falhas no lançamento (com as recusadas pelo Sienge à parte) e os dias da emissão
 *   da nota ao registro da entrada (média e máximo das lançadas).
 * - Divergências por fornecedor, do que mais diverge para o que menos.
 * - Entradas do período, da mais nova para a mais antiga.
 *
 * Na tela as duas listas mostram 5 linhas e "Ver todas (N)"; no papel, as primeiras `STOCK_ENTRY_PAPER_ROWS` e, se
 * passarem disso, a lista inteira nas folhas "Entradas de nota · listas completas" (`stockEntryDetailItems`). O
 * quadro não segue o recorte de empreiteiro nem de pavimento (a nota não tem um nem outro).
 *
 * 11/12/2026 (primeiro lançamento real): o número "Excluídas" (a nota de compra foi excluída no Sienge e a exclusão
 * conferida; não conta como lançada nem soma valor) e, na dica das lançadas, as com insumo fora do estoque do Sienge.
 * Na lista, embaixo do fornecedor, a excluída diz quando, por quem e o motivo (resumido) e a lançada com insumo fora
 * do estoque diz quais; a linha quebra para caber, na tela e no papel. */

/** Linhas de cada lista na folha do quadro; passando disso, a lista inteira vai para as listas completas. */
export const STOCK_ENTRY_PAPER_ROWS = 8;

const daysText = (value: number) => `${oneDecimal(value)} ${value === 1 ? 'dia' : 'dias'}`;
const DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});
/** "07/12 14:32", no horário de Brasília. */
const dateTime = (iso: string) => DATE_TIME.format(new Date(iso)).replace(', ', ' ');
const STATUS_TONE: Record<StockEntryStatus, string> = {
  launched: 'good',
  divergent: 'warn',
  failed: 'bad',
  refused: 'bad',
  sending: 'neutral',
  excluded: 'neutral',
};
/** O motivo da exclusão e os insumos fora do estoque embaixo do fornecedor: resumidos (o inteiro vai no `title`). */
const NOTE_CHARS = 110;
const brief = (text: string) => (text.length > NOTE_CHARS ? `${text.slice(0, NOTE_CHARS - 1).trimEnd()}…` : text);
/** A linha embaixo do fornecedor quebra (a célula da grade não quebra). */
const NOTE_STYLE = { display: 'block', whiteSpace: 'normal', fontSize: '0.9em', lineHeight: 1.3, marginTop: 1 } as const;

/** O que a entrada pede a mais na lista (11/12/2026): a excluída, quando, por quem e o motivo; a lançada com insumo
 * fora do estoque do Sienge, quais. Vazio nas demais. */
function entryNote(entry: StockEntryListItem): { text: string; tone: 'warn' | 'muted' } | null {
  if (entry.status === 'excluded') {
    const who = [entry.excludedAt ? `em ${dateTime(entry.excludedAt)}` : '', entry.excludedByName ? `por ${entry.excludedByName}` : '']
      .filter(Boolean)
      .join(' ');
    return { text: `Excluída${who ? ` ${who}` : ''}${entry.exclusionReason ? `: ${entry.exclusionReason}` : ''}`, tone: 'muted' };
  }
  if (entry.unmoved.length) return { text: `Sem entrada no estoque do Sienge: ${entry.unmoved.join('; ')}`, tone: 'warn' };
  return null;
}

export function stockEntrySuppliersTable(data: StockEntryBlock): GridTable {
  return {
    label: 'Divergências por fornecedor',
    columns: [NAME('Fornecedor'), { label: 'Diverg.', width: '52px', kind: 'num' }, { label: 'Lanç.', width: '44px', kind: 'plain' }],
    rows: data.suppliers.map(row => ({ key: row.supplier, title: row.supplier, cells: [row.supplier, row.divergent, row.launched] })),
  };
}

const entryTitle = (entry: StockEntryListItem) =>
  [
    `NF ${entry.nfeNumber}/${entry.nfeSeries} · ${entry.supplier}`,
    entry.purchaseOrderIds.length ? `pedido ${entry.purchaseOrderIds.join(', ')}` : '',
    entry.invoiceSequential ? `nota de compra ${entry.invoiceSequential} no Sienge` : '',
    entry.createdByName ? `por ${entry.createdByName}` : '',
    entry.error,
    entryNote(entry)?.text ?? '',
  ]
    .filter(Boolean)
    .join('\n');

export function stockEntriesTable(data: StockEntryBlock): GridTable {
  return {
    label: 'Entradas de nota do período',
    columns: [
      { label: 'Registrada', width: '78px', kind: 'muted' },
      { label: 'Nota', width: '66px', kind: 'plain' },
      NAME('Fornecedor'),
      { label: 'Valor', width: '86px', kind: 'num' },
      { label: 'Situação', width: '120px', kind: 'txt' },
      { label: 'Dias', width: '40px', kind: 'plain' },
    ],
    rows: data.entries.map(entry => {
      const note = entryNote(entry);
      return {
        key: entry.id,
        title: entryTitle(entry),
        cells: [
          dateTime(entry.createdAt),
          `${entry.nfeNumber}/${entry.nfeSeries}`,
          note ? (
            <span key="fornecedor" title={note.text}>
              {entry.supplier || '—'}
              <span className={note.tone === 'warn' ? 't-warn' : 'muted'} style={NOTE_STYLE}>
                {brief(note.text)}
              </span>
            </span>
          ) : (
            entry.supplier || '—'
          ),
          formatStockMoney(entry.total),
          <span key="situacao" className={`dsh-tag ${STATUS_TONE[entry.status]}`}>
            {STOCK_ENTRY_STATUS_LABEL[entry.status]}
          </span>,
          entry.days === null ? '—' : entry.days,
        ],
      };
    }),
  };
}

export function StockEntryPanel({ data, variant, ctx }: { data: StockEntryBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const s = data.summary;
  const suppliers = stockEntrySuppliersTable(data);
  const entries = stockEntriesTable(data);
  const cut = (table: GridTable, gender: 'f' | 'm') =>
    paper ? (
      <>
        <Grid table={table} rows={table.rows.slice(0, STOCK_ENTRY_PAPER_ROWS)} />
        {table.rows.length > STOCK_ENTRY_PAPER_ROWS && (
          <p className="dsh-empty">E mais {table.rows.length - STOCK_ENTRY_PAPER_ROWS} nas listas completas, no fim do PDF.</p>
        )}
      </>
    ) : (
      <ScreenTable table={table} gender={gender} />
    );
  const failTone: Tone | undefined = s.failed > 0 ? 'bad' : undefined;
  return (
    <Frame
      variant={variant}
      title="Aba 2.5 · Entradas de nota"
      desc={`Notas bipadas na aba 2.5 e registradas de ${dayMonth(data.from)} a ${dayMonth(data.to)}: lançadas no Sienge, divergentes (avisadas ao Suprimentos), falhas no lançamento e excluídas (nota de compra excluída no Sienge e exclusão conferida aqui). Dias = da emissão da nota ao registro da entrada.`}
      columns="wide"
      more={
        // A lista ocupa a largura toda, na tela e no papel.
        <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <Block
            title={`Entradas ${ctx.periodOf} · ${plural(data.entries.length, 'registro', 'registros')}`}
            desc="Da mais nova para a mais antiga. Cada aviso de divergência é um registro; a mesma nota avisada de novo conta uma vez nos números."
          >
            {cut(entries, 'f')}
          </Block>
        </div>
      }
      moreColumns="wide"
      paperColumns={2}
      ctx={ctx}
    >
      <Block
        title={`Notas ${ctx.periodOf}`}
        desc="Divergente = o confronto com o pedido não bateu e nada foi lançado no Sienge. Insumo fora do estoque = o Sienge lançou a nota e baixou o pedido sem dar entrada do insumo (regra do cadastro do insumo lá)."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini
            label="Lançadas no Sienge"
            value={s.launched}
            tone={s.launched > 0 ? 'good' : undefined}
            hint={
              s.unstocked ? (
                <>
                  {formatStockMoney(s.launchedValue)} · <span className="t-warn">{s.unstocked} com insumo fora do estoque</span>
                </>
              ) : (
                formatStockMoney(s.launchedValue)
              )
            }
          />
          <Mini label="Divergentes" value={s.divergent} tone={s.divergent > 0 ? 'warn' : undefined} hint="avisadas ao Suprimentos" />
          <Mini
            label="Falhas no lançamento"
            value={s.failed}
            tone={failTone}
            hint={s.refused ? `${plural(s.refused, 'recusada', 'recusadas')} pelo Sienge` : 'nenhuma recusa do Sienge'}
          />
          <Mini label="Excluídas" value={s.excluded} hint="nota de compra excluída no Sienge" />
          <Mini
            label="Emissão → entrada"
            value={s.averageDays === null ? '—' : daysText(s.averageDays)}
            hint={s.maxDays === null ? 'sem nota lançada com data de emissão' : `média · máximo ${daysText(s.maxDays)}`}
          />
        </div>
        {s.lastAt && <p className="dsh-empty">Última entrada em {dateTime(s.lastAt)}.</p>}
      </Block>
      <Block
        title="Divergências por fornecedor"
        desc={`Fornecedores com nota divergente ${ctx.periodIn}, do que mais diverge para o que menos.`}
      >
        {suppliers.rows.length ? cut(suppliers, 'm') : <p className="dsh-empty">Nenhuma nota divergente {ctx.periodIn}.</p>}
      </Block>
    </Frame>
  );
}

/** As listas inteiras para as folhas "Entradas de nota · listas completas" do PDF: só as que passam do que a folha do
 * quadro mostra (`STOCK_ENTRY_PAPER_ROWS`). */
export function stockEntryDetailItems(data: StockEntryBlock, ctx: Pick<ExtrasPanelContext, 'periodIn'>): DetailItem[] {
  const items: DetailItem[] = [];
  const suppliers = stockEntrySuppliersTable(data);
  const entries = stockEntriesTable(data);
  if (suppliers.rows.length > STOCK_ENTRY_PAPER_ROWS)
    items.push({
      kind: 'table',
      key: 'entradas-fornecedores',
      title: `2.5 Entradas de nota · ${plural(suppliers.rows.length, 'fornecedor com divergência', 'fornecedores com divergência')}`,
      desc: `Todos os fornecedores com nota divergente ${ctx.periodIn}: divergentes (a mesma nota avisada de novo conta uma vez) e lançadas.`,
      table: suppliers,
    });
  if (entries.rows.length > STOCK_ENTRY_PAPER_ROWS)
    items.push({
      kind: 'table',
      key: 'entradas-registros',
      title: `2.5 Entradas de nota · ${plural(entries.rows.length, 'registro', 'registros')}`,
      desc: `Todas as entradas registradas ${ctx.periodIn}, da mais nova para a mais antiga. Dias = da emissão da nota ao registro.`,
      table: entries,
    });
  return items;
}

/** O quadro inteiro na tela da aba 0, com o mesmo cabeçalho dos outros (`ModuleCard`): número, nome, a linha de
 * resumo e "Abrir aba 2.5 →", que vai direto à visão "Entradas" do estoque. Sem quadro para quem não tem o módulo ou
 * sem entrada no período. */
export function StockEntryModule({ workId, state, ctx }: { workId: string; state: PanelState<StockEntryBlock>; ctx: ExtrasPanelContext }) {
  if (state.status === 'absent') return null;
  const data = state.status === 'ready' ? state.data : undefined;
  const subtitle = data
    ? [
        `${dayMonth(data.from)} a ${dayMonth(data.to)}`,
        plural(data.summary.launched, 'nota lançada', 'notas lançadas'),
        plural(data.summary.divergent, 'divergente', 'divergentes'),
        ...(data.summary.excluded ? [plural(data.summary.excluded, 'excluída', 'excluídas')] : []),
      ].join(' · ')
    : '';
  return (
    <section className="dsh-mod" aria-labelledby="dash-entradas-de-nota">
      <div className="dsh-mod-h">
        <h3 id="dash-entradas-de-nota">
          <span className="n" aria-hidden>
            2.5
          </span>
          Entradas de nota
          {subtitle && <span className="sub">{subtitle}</span>}
        </h3>
        <Link href={`${workPath(workId, 'estoque')}?ver=entradas`}>Abrir aba 2.5 →</Link>
      </div>
      {state.status === 'loading' && (
        <div className="dsh-mod-b unavailable" role="status">
          Carregando…
        </div>
      )}
      {state.status === 'error' && (
        <div className="dsh-mod-b unavailable" role="alert">
          Quadro indisponível no momento: {state.message}
        </div>
      )}
      {data && <StockEntryPanel data={data} variant="screen" ctx={ctx} />}
    </section>
  );
}
