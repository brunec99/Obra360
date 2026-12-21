'use client';
import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { COST_TREND_RULE_LABEL } from '@/domain/cost-control';
import type { CostControlReport, CostPackageRow } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { formatDate, workPath } from '@/shared/format';
import {
  alertReasons,
  balanceThousands,
  cpiText,
  cpiTone,
  directTotals,
  percent,
  plural,
  showOpenMeasured,
  signedThousands,
  thousands,
  trendBasis,
  trendExplanation,
  TREND_BASIS_LABEL,
  varianceTone,
} from './cost-format';
import {
  AlertChip,
  COMMITTED_BALANCE_HINT,
  DocumentsTable,
  FOOT,
  FOOT_NUM,
  ItemsTable,
  ROW_TH,
  SUB,
  TableBox,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
  TONE_TEXT,
} from './cost-ui';

/** Tabela principal da aba 2.1 (19/12/2026, modelo aprovado): uma linha por pacote de serviço da Linha de Balanço, na
 * ordem dela, em R$ mil. O clique na linha (ou Enter no nome) abre, logo abaixo dela, os itens do orçamento e os
 * documentos do Sienge que somam o realizado e o comprometido, com a conta da tendência e o porquê de cada aviso
 * (regra 8). Uma linha aberta por vez: a tabela continua legível com 50+ pacotes. */

/** Pacote, orçado, medido, agregado, realizado até o corte, até hoje, comprometido, saldo do comprometido (20/12/2026),
 * IDC, tendência, desvio, avisos. A coluna nova saiu do pacote e dos avisos, e a tabela ganhou 100 px de largura mínima. */
const COLUMN_WIDTHS = ['17%', '7%', '7.5%', '7%', '7.5%', '7%', '7.5%', '7.5%', '5%', '8.5%', '6%', '12.5%'];
const COLUMNS = COLUMN_WIDTHS.length;

function PackageDetail({ row, cutDate, id }: { row: CostPackageRow; cutDate: LocalDate | null; id: string }) {
  const reasons = alertReasons(row, cutDate);
  return (
    <div id={id} data-tour="custos-pacote-detalhe" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-slate-900">{row.name}: itens e documentos</h3>
        <p className="text-xs text-slate-500">R$ mil · o item repartido entre pacotes entra pela fração deste</p>
      </div>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))]">
        <ItemsTable items={row.items} label={`Itens do orçamento de ${row.name}`} />
        <DocumentsTable documents={row.documents} cutDate={cutDate} label={`Documentos do Sienge de ${row.name}`} />
      </div>
      <p className="text-[13px] leading-relaxed text-slate-700">{trendExplanation(row)}</p>
      {reasons.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] leading-relaxed text-slate-800">
          <p className="font-bold text-amber-800">{reasons.length === 1 ? 'Por que o aviso' : 'Por que os avisos'}</p>
          <ul className="mt-1 space-y-1">
            {reasons.map(reason => (
              <li key={reason.alert}>
                <strong className="font-semibold">{reason.label}:</strong> {reason.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PackageRows({
  row,
  open,
  onToggle,
  cutDate,
  tour,
}: {
  row: CostPackageRow;
  open: boolean;
  onToggle: () => void;
  cutDate: LocalDate | null;
  tour: boolean;
}) {
  const detailId = `custos-pacote-${row.serviceId}`;
  const basis = trendBasis(row);
  const tone = varianceTone(row.variance);
  return (
    <Fragment>
      <tr className={`cursor-pointer ${open ? 'bg-brand-50' : 'hover:bg-slate-50'}`} onClick={onToggle}>
        <th scope="row" className={`${ROW_TH} ${open ? 'font-semibold' : ''}`}>
          <button
            type="button"
            data-tour={tour ? 'custos-pacote-linha' : undefined}
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            className="flex w-full items-start gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-primary-ring"
            onClick={event => {
              event.stopPropagation();
              onToggle();
            }}
          >
            {open ? (
              <ChevronDown size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
            ) : (
              <ChevronRight size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
            )}
            <span className="mt-1 size-2 shrink-0 rounded-sm" style={{ background: row.color }} aria-hidden />
            <span>{row.name}</span>
            <span className="sr-only">{open ? ': fechar itens e documentos' : ': abrir itens e documentos'}</span>
          </button>
        </th>
        <td className={TD_NUM}>{thousands(row.budget)}</td>
        <td className={TD_NUM}>
          {percent(row.measured)}
          {showOpenMeasured(row) && <span className={SUB}>aberta {percent(row.measuredOpen!)}</span>}
        </td>
        <td className={TD_NUM}>{thousands(row.earned)}</td>
        <td className={TD_NUM}>{thousands(row.actualAtCut)}</td>
        <td className={TD_NUM}>{thousands(row.actual)}</td>
        <td className={TD_NUM}>{thousands(row.committed)}</td>
        <td className={TD_NUM}>{balanceThousands(row)}</td>
        <td className={`${TD_NUM} ${TONE_TEXT[cpiTone(row.cpi)]}`}>{cpiText(row.cpi)}</td>
        <td className={TD_NUM} title={COST_TREND_RULE_LABEL[row.rule]}>
          {thousands(row.forecast)}
          <span className={SUB}>
            {/* O "÷" a 11 px vira "+" numa tela comum: o sinal vai um pouco maior que o texto. */}
            {basis === 'medido' ? (
              <>
                <span className="text-[14px] leading-none">÷</span> medido
              </>
            ) : (
              TREND_BASIS_LABEL[basis]
            )}
          </span>
        </td>
        <td className={`${TD_NUM} ${TONE_TEXT[tone]} ${tone === 'bad' ? 'font-semibold' : ''}`}>{signedThousands(row.variance)}</td>
        <td className={TD}>
          {row.alerts.map(alert => (
            <AlertChip key={alert} alert={alert} />
          ))}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={COLUMNS} className="border-b border-brand-200 bg-brand-50/50 p-4">
            <PackageDetail row={row} cutDate={cutDate} id={detailId} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export function PackageTable({ workId, report }: { workId: string; report: CostControlReport }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const totals = useMemo(() => directTotals(report.packages), [report.packages]);
  const cutText = report.cutDate
    ? `na ${report.measurementNumber ? `Medição ${report.measurementNumber}` : 'medição'} de ${formatDate(report.cutDate)}`
    : 'sem medição fechada';
  return (
    <section data-tour="custos-pacotes" aria-labelledby="custos-pacotes-titulo" className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="custos-pacotes-titulo" className="text-lg font-bold text-slate-900">
          Pacotes de serviço (diretos)
        </h2>
        <p className="text-xs text-slate-500">
          Valores em R$ mil · clique na linha para abrir itens e documentos · ordem da Linha de Balanço
        </p>
      </div>
      {report.packages.length ? (
        <TableBox label="Pacotes de serviço, valores em R$ mil">
          <table className="w-full min-w-[1100px] table-fixed border-separate border-spacing-0 text-[13px]">
            {/* Larguras do modelo: fixas, para a linha aberta (que ocupa todas as colunas) não mexer nas colunas. */}
            <colgroup>
              {COLUMN_WIDTHS.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  Pacote
                </th>
                <th scope="col" className={TH_NUM}>
                  Orçado
                </th>
                <th scope="col" className={TH_NUM} title={`% medido ${cutText}`}>
                  Medido
                </th>
                <th scope="col" className={TH_NUM} title="Orçado × % medido">
                  Agregado
                </th>
                <th scope="col" className={TH_NUM}>
                  Realizado até o corte
                </th>
                <th scope="col" className={TH_NUM}>
                  Realizado até hoje
                </th>
                <th scope="col" className={TH_NUM}>
                  Compro&shy;metido
                </th>
                <th scope="col" className={TH_NUM} title={COMMITTED_BALANCE_HINT}>
                  Saldo do compro&shy;metido
                </th>
                <th scope="col" className={TH_NUM} title="Agregado ÷ realizado até o corte">
                  IDC
                </th>
                <th scope="col" className={TH_NUM}>
                  Tendência
                </th>
                <th scope="col" className={TH_NUM} title="Tendência − orçado (positivo = estouro)">
                  Desvio
                </th>
                <th scope="col" className={TH}>
                  Avisos
                </th>
              </tr>
            </thead>
            <tbody>
              {report.packages.map((row, index) => (
                <PackageRows
                  key={row.serviceId}
                  row={row}
                  open={openId === row.serviceId}
                  onToggle={() => setOpenId(current => (current === row.serviceId ? null : row.serviceId))}
                  cutDate={report.cutDate}
                  tour={index === 0}
                />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className={`${FOOT} text-left`}>
                  Diretos ({plural(totals.count, 'pacote', 'pacotes')})
                </th>
                <td className={FOOT_NUM}>{thousands(totals.budget)}</td>
                <td className={FOOT_NUM}>{percent(totals.measured)}</td>
                <td className={FOOT_NUM}>{thousands(totals.earned)}</td>
                <td className={FOOT_NUM}>{thousands(totals.actualAtCut)}</td>
                <td className={FOOT_NUM}>{thousands(totals.actual)}</td>
                <td className={FOOT_NUM}>{thousands(totals.committed)}</td>
                <td className={FOOT_NUM}>{balanceThousands(totals)}</td>
                <td className={`${FOOT_NUM} ${TONE_TEXT[cpiTone(totals.cpi)]}`}>{cpiText(totals.cpi)}</td>
                <td className={FOOT_NUM}>{thousands(totals.forecast)}</td>
                <td className={FOOT_NUM}>{signedThousands(totals.variance)}</td>
                <td className={FOOT} />
              </tr>
            </tfoot>
          </table>
        </TableBox>
      ) : (
        <p className="panel p-5 text-sm leading-6 text-slate-600">
          Nenhum pacote da Linha de Balanço recebeu dinheiro do Sienge. O dinheiro chega ao pacote pela ligação com o orçamento:{' '}
          <Link className="text-link" href={`${workPath(workId, 'longo-prazo')}?visao=custos`}>
            abrir a visão Custos da Linha de Balanço
          </Link>
          .
        </p>
      )}
      <p className="text-xs leading-5 text-slate-500">
        Medido {cutText}, pesado pela duração dos blocos; a medição aberta aparece embaixo, só para ver. Medido total = agregado ÷ orçado.
        Passe o mouse na tendência para ver a regra que a calculou.
      </p>
    </section>
  );
}
