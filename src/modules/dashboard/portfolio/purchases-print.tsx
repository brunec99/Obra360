'use client';
import type { LocalDate } from '@/domain/entities';
import { PENDING_STATUS_LABELS } from '@/domain/pending-board';
import {
  horizonEnd,
  isHiddenPurchaseStatus,
  PURCHASE_HORIZON_MONTHS,
  PURCHASE_STATUS_LABELS,
  PURCHASE_TAG_LABELS,
  PURCHASE_TAG_NAMES,
  PURCHASE_URGENT_DAYS,
  purchasesByPackage,
  summarizePurchases,
  type PackageSummary,
  type PurchaseRow,
  type PurchasesPortfolioResponse,
  type PurchaseStatus,
  type PurchaseSummary,
} from '@/domain/purchases';
import { formatDate } from '@/shared/format';
import { dayMonth, plural } from '../model';
import { ListTable, type ListColumn } from './extras-charts';

/** Folha "Compras previstas" do PDF do Dashboard geral (central de compras, fase 1, 09/12/2026, regra 14 do modelo
 * aprovado "Central de compras · fase 1"). Só sai para quem tem o módulo Compras: o PDF lê `GET /api/compras/geral`
 * junto com as outras leituras (`usePurchasesForPrint`); 403 ou `available: false` (sem a migração 0071) deixam o PDF
 * sem a folha, e o resto sai normal. Conteúdo: os quatro números dos cartões da aba (`summarizePurchases`), a lista
 * das compras visíveis (fora concluídas e serviços já iniciados) por "começar até", limitada a `PRINT_PURCHASE_ROWS`
 * linhas com "E mais N", e o bloco "Por pacote" (regra 13). É um retrato de hoje: a compra nasce da Linha de Balanço na
 * hora, não do período do PDF. */

/** Linhas da lista e do bloco "Por pacote" que cabem numa folha A4 paisagem com os quatro cartões em cima (medidas
 * sobre `portfolio-styles.ts`: 18 px por linha sem quebra, 12 px a mais por quebra do serviço). */
export const PRINT_PURCHASE_ROWS = 12;
export const PRINT_PACKAGE_ROWS = 5;

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const int = (value: number) => integer.format(Math.round(value));

export interface PurchasesPrintView {
  today: LocalDate;
  /** Fim da janela dos cartões: hoje + 12 meses. */
  horizon: LocalDate;
  summary: PurchaseSummary;
  /** As compras visíveis por "começar até", até o limite; `more` é o que ficou de fora. */
  rows: PurchaseRow[];
  more: number;
  visibleTotal: number;
  packages: PackageSummary[];
  packagesMore: number;
  /** Obras com alguma compra visível, de quantas a rota trouxe. */
  worksWithPurchases: number;
  worksTotal: number;
  /** Obras sem Linha de Balanço (não têm de onde nascer compra) e obras cuja leitura falhou. */
  withoutLob: string[];
  failed: string[];
}

/** O que a folha mostra, a partir da resposta da rota. `undefined` sem a migração (`available: false`). Puro. */
export function purchasesPrintView(
  response: PurchasesPortfolioResponse,
  limits: { rows: number; packages: number } = { rows: PRINT_PURCHASE_ROWS, packages: PRINT_PACKAGE_ROWS },
): PurchasesPrintView | undefined {
  if (!response.available) return undefined;
  // A rota já ordena por "começar até" (`byStartBy`); aqui só saem as escondidas (regra 8).
  const visible = response.rows.filter(row => !isHiddenPurchaseStatus(row.status));
  const packages = purchasesByPackage(response.rows, response.today);
  const failed = new Set(response.failedWorks);
  return {
    today: response.today,
    horizon: horizonEnd(response.today),
    summary: summarizePurchases(response.rows, response.today),
    rows: visible.slice(0, limits.rows),
    more: Math.max(0, visible.length - limits.rows),
    visibleTotal: visible.length,
    packages: packages.slice(0, limits.packages),
    packagesMore: Math.max(0, packages.length - limits.packages),
    worksWithPurchases: new Set(visible.map(row => row.workId)).size,
    worksTotal: response.works.length,
    withoutLob: response.works.filter(work => !work.lobAvailable && !failed.has(work.workId)).map(work => work.name),
    failed: response.works.filter(work => failed.has(work.workId)).map(work => work.name),
  };
}

/** Texto à direita da faixa da folha. */
export const purchasesAside = (view: PurchasesPrintView) =>
  `${view.worksWithPurchases} de ${plural(view.worksTotal, 'obra', 'obras')} com compra prevista · retrato de hoje, ${formatDate(view.today)}`;

/** Cor do status, sempre com o texto junto: atrasada vermelha, urgente âmbar, em andamento verde, o resto neutro. */
const STATUS_TONE: Record<PurchaseStatus, string> = {
  atrasada: 't-bad',
  urgente: 't-warn',
  proximos: '',
  programada: 't-mut',
  andamento: 't-good',
  concluida: 't-mut',
  iniciado: 't-mut',
};
const codeOf = (work: { workCode: string; workName: string }) => work.workCode || work.workName;

export const purchaseColumns: ListColumn<PurchaseRow>[] = [
  {
    label: 'Começar até',
    text: true,
    width: 9,
    cell: row => <b className={row.status === 'atrasada' ? 't-bad' : undefined}>{dayMonth(row.startBy)}</b>,
  },
  {
    label: 'Status',
    text: true,
    width: 11,
    measure: row => PURCHASE_STATUS_LABELS[row.status],
    cell: row => (
      <span className={STATUS_TONE[row.status] || undefined} title={row.card?.statusReason}>
        {PURCHASE_STATUS_LABELS[row.status]}
      </span>
    ),
  },
  { label: 'Obra', text: true, width: 6, cell: row => <span title={row.workName}>{codeOf(row)}</span> },
  {
    label: 'Pacote',
    text: true,
    width: 17,
    measure: row => `${PURCHASE_TAG_LABELS[row.tag]} ${row.packageName}`,
    cell: row => (
      <>
        <span className="t-mut" title={PURCHASE_TAG_NAMES[row.tag]}>
          {PURCHASE_TAG_LABELS[row.tag]}
        </span>{' '}
        {row.packageName}
      </>
    ),
  },
  {
    label: 'Serviço',
    text: true,
    width: 24,
    measure: row => `${row.serviceName} · início ${dayMonth(row.start)}`,
    cell: row => (
      <>
        {row.serviceName} <span className="t-mut">· início {dayMonth(row.start)}</span>
      </>
    ),
  },
  {
    label: 'Lead time',
    width: 8,
    hint: 'Dias úteis, no calendário da obra; * = lead time próprio da ligação, diferente do padrão do pacote',
    cell: row => `${int(row.leadTimeDays)} d.u.${row.leadTimeOverridden ? '*' : ''}`,
  },
  {
    label: 'Card',
    text: true,
    width: 12,
    measure: row =>
      row.card ? `${PENDING_STATUS_LABELS[row.card.status]}${row.card.matchedBy === 'tag' ? ' · sem pacote' : ''}` : 'sem card',
    cell: row =>
      row.card ? (
        <>
          {PENDING_STATUS_LABELS[row.card.status]}
          {row.card.matchedBy === 'tag' ? <span className="t-mut"> · sem pacote</span> : null}
        </>
      ) : (
        <span className="t-mut">sem card</span>
      ),
  },
  {
    label: 'Responsável',
    text: true,
    width: 13,
    measure: row => row.card?.responsibleName ?? '—',
    cell: row => (row.card ? row.card.responsibleName : <span className="t-mut">—</span>),
  },
];

export const packageColumns: ListColumn<PackageSummary>[] = [
  {
    label: 'Pacote',
    text: true,
    width: 28,
    measure: group => `${PURCHASE_TAG_LABELS[group.tag]} ${group.packageName}`,
    cell: group => (
      <>
        <span className="t-mut" title={PURCHASE_TAG_NAMES[group.tag]}>
          {PURCHASE_TAG_LABELS[group.tag]}
        </span>{' '}
        <b>{group.packageName}</b>
      </>
    ),
  },
  {
    label: 'Obras',
    text: true,
    width: 30,
    measure: group => group.works.map(codeOf).join(' · '),
    cell: group => <span title={group.works.map(work => work.workName).join(', ')}>{group.works.map(codeOf).join(' · ')}</span>,
  },
  { label: 'Próximo começar até', text: true, width: 12, cell: group => dayMonth(group.nextStartBy) },
  { label: 'Previstas', width: 10, hint: 'Compras cujo serviço começa nos próximos 12 meses', cell: group => int(group.planned) },
  { label: 'Atrasadas', width: 10, cell: group => <span className={group.late ? 't-bad' : 't-good'}>{int(group.late)}</span> },
  {
    label: 'Sem card',
    width: 10,
    cell: group => <span className={group.withoutCard ? 't-warn' : 't-good'}>{int(group.withoutCard)}</span>,
  },
];

/** O corpo da folha: os quatro números, a lista por "começar até" e o bloco "Por pacote". */
export function PurchasesSheet({ view }: { view: PurchasesPrintView }) {
  const { summary } = view;
  const kpis = [
    {
      label: `Compras previstas · ${PURCHASE_HORIZON_MONTHS} meses`,
      value: summary.planned,
      hint: `Serviços que começam até ${formatDate(view.horizon)}, em ${plural(view.worksWithPurchases, 'obra', 'obras')} · sem concluídas e serviços iniciados`,
      tone: '',
    },
    {
      label: 'Atrasadas',
      value: summary.late,
      hint: '"Começar até" já passou sem card ou com card em A fazer, ou entrega vencida com card aberto',
      tone: summary.late ? 't-bad' : 't-good',
    },
    {
      label: 'Urgentes',
      value: summary.urgent,
      hint: `"Começar até" em até ${PURCHASE_URGENT_DAYS} dias corridos`,
      tone: summary.urgent ? 't-warn' : 't-good',
    },
    {
      label: 'Sem card',
      value: summary.withoutCard,
      hint: 'Sem card no Quadro de Restrições (ou só com card cancelado)',
      tone: summary.withoutCard ? 't-warn' : 't-good',
    },
  ];
  const scope = [
    view.withoutLob.length ? `${view.withoutLob.join(', ')} sem Linha de Balanço` : '',
    view.failed.length ? `leitura falhou em ${view.failed.join(', ')}` : '',
  ].filter(Boolean);
  return (
    <>
      <div className="dsh-kpis k4">
        {kpis.map(kpi => (
          <div key={kpi.label} className="dsh-kpi">
            <div className="l">
              <span>{kpi.label}</span>
              <em title="Aba de origem">Compras</em>
            </div>
            <div className={`v ${kpi.tone}`.trim()}>{int(kpi.value)}</div>
            <div className="h">{kpi.hint}</div>
          </div>
        ))}
      </div>
      <div className="dsh-row" style={{ gridTemplateColumns: '1fr', gridTemplateRows: 'minmax(0, 1fr) auto' }}>
        <div className="dsh-panel">
          <h3>Compras previstas por “começar até”</h3>
          <p className="dsh-desc">
            Lido da Linha de Balanço agora: entrega = véspera útil do início do primeiro bloco do serviço; começar até = entrega menos o
            lead time, em dias úteis no calendário da obra (a conta do Quadro de Restrições). Fora da lista:{' '}
            {plural(summary.done, 'concluída', 'concluídas')} e {plural(summary.started, 'serviço já iniciado', 'serviços já iniciados')}.
          </p>
          {view.rows.length ? (
            <ListTable
              caption="Compras previstas, por começar até"
              columns={purchaseColumns}
              items={view.rows}
              rowKey={row => row.key}
              paper
            />
          ) : (
            <p className="dsh-empty">Nenhuma compra prevista: ligue os serviços da Linha de Balanço aos pacotes na aba Compras.</p>
          )}
          {view.more > 0 && (
            <p className="dsh-empty">
              E mais {plural(view.more, 'compra prevista', 'compras previstas')} ({int(view.visibleTotal)} no total) na aba Compras do
              Dashboard geral.
            </p>
          )}
          {scope.length > 0 && <p className="dsh-empty">{scope.join(' · ')}.</p>}
        </div>
        <div className="dsh-panel">
          <h3>Por pacote · com compra prevista em mais de uma obra nos próximos {PURCHASE_HORIZON_MONTHS} meses</h3>
          <p className="dsh-desc">As obras, o próximo “começar até”, previstas, atrasadas e sem card. É a base dos lotes de cotação.</p>
          {view.packages.length ? (
            <ListTable
              caption="Compras por pacote"
              columns={packageColumns}
              items={view.packages}
              rowKey={group => group.packageId}
              paper
            />
          ) : (
            <p className="dsh-empty">Nenhum pacote com compra prevista em mais de uma obra.</p>
          )}
          {view.packagesMore > 0 && <p className="dsh-empty">E mais {plural(view.packagesMore, 'pacote', 'pacotes')} na aba Compras.</p>}
        </div>
      </div>
    </>
  );
}
