'use client';
import { useState, type ReactNode } from 'react';
import { COST_ALERT_HINT, COST_ALERT_LABEL } from '@/domain/cost-control';
import type { CostDocumentShare, CostItemShare, CostPackageAlert } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { formatDate } from '@/shared/format';
import { balanceThousands, documentTag, itemLabel, thousands, type CostTone } from './cost-format';

/** Peças comuns da aba 2.1, Controle de custos (19/12/2026): a caixa de tabela que rola de lado no celular, as classes
 * das células, o selo do aviso e as duas tabelas do detalhe (itens do orçamento e documentos do Sienge), usadas no
 * pacote, nos indiretos e nos blocos de fora. */

export const TONE_TEXT: Record<CostTone, string> = {
  good: 'text-emerald-700',
  warn: 'text-amber-700',
  bad: 'text-rose-700',
  neutral: '',
};

/** Cabeçalho e células das tabelas da aba, no desenho compacto do modelo. */
export const TH = 'border-b border-slate-200 bg-slate-50 px-2.5 py-2 text-left align-bottom text-xs font-semibold text-slate-600';
export const TH_NUM = `${TH} text-right`;
export const TD = 'border-b border-slate-100 px-2.5 py-2 align-top';
export const TD_NUM = `${TD} text-right whitespace-nowrap tabular-nums`;
export const ROW_TH = `${TD} text-left font-medium text-slate-800`;
export const FOOT = 'bg-slate-50 px-2.5 py-2 align-top font-bold';
export const FOOT_NUM = `${FOOT} text-right whitespace-nowrap tabular-nums`;
/** Linha de apoio embaixo do número ("÷ medido", "aberta 82,1%"). */
export const SUB = 'block text-[11px] font-normal text-slate-500';

/** Dica do cabeçalho "Saldo do comprometido" (20/12/2026), igual em todas as tabelas da aba. */
export const COMMITTED_BALANCE_HINT = 'Comprometido − realizado até hoje; zero ou menos aparece como —';

/** Cabeçalho curto da coluna nas tabelas estreitas (itens, fora dos pacotes, sem pacote), ao lado do "Compr.". */
export function CommittedBalanceAbbr() {
  return (
    <abbr title="Saldo do comprometido: comprometido − realizado até hoje; zero ou menos aparece como —" className="no-underline">
      Saldo compr.
    </abbr>
  );
}

/** Caixa da tabela: borda arredondada e rolagem lateral própria (no celular a tabela rola dentro dela, não a página).
 * Focável, para quem navega pelo teclado conseguir rolar. */
export function TableBox({ label, children, tour }: { label: string; children: ReactNode; tour?: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      data-tour={tour}
      className="overflow-x-auto rounded-xl border border-slate-200 bg-white outline-none focus-visible:ring-2 focus-visible:ring-primary-ring"
    >
      {children}
    </div>
  );
}

const ALERT_CHIP: Record<CostPackageAlert, string> = {
  'saldo-maior-que-falta': 'bg-amber-50 text-amber-800 ring-amber-200',
  'contratado-acima-do-orcado': 'bg-rose-50 text-rose-800 ring-rose-200',
  'gasto-sem-medicao': 'bg-amber-50 text-amber-800 ring-amber-200',
};
export function AlertChip({ alert }: { alert: CostPackageAlert }) {
  return (
    <span
      title={COST_ALERT_HINT[alert]}
      className={`mb-1 mr-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${ALERT_CHIP[alert]}`}
    >
      {COST_ALERT_LABEL[alert]}
    </span>
  );
}

/** Quantas linhas as tabelas do detalhe mostram antes de "Mostrar todos". */
const PAGE = 10;

function MoreButton({ total, all, onToggle }: { total: number; all: boolean; onToggle: () => void }) {
  if (total <= PAGE) return null;
  return (
    <button type="button" className="text-link px-2.5 py-2 text-xs" aria-expanded={all} onClick={onToggle}>
      {all ? 'Mostrar menos' : `Mostrar todos (${total.toLocaleString('pt-BR')})`}
    </button>
  );
}

/** Itens mostrados antes da linha "Outros N itens" (modelo revisto em 19/12/2026: cinco itens e o resto somado). */
const ITEMS_SHOWN = 5;

/** Itens do orçamento do Sienge que caem no bloco (regra 8), em R$ mil: os maiores e uma linha "Outros N itens" com a
 * soma do resto, que abre a lista inteira. O saldo do comprometido (20/12/2026) de cada linha sai dos números dela: o da
 * linha "Outros" é o da soma do resto. */
export function ItemsTable({ items, label }: { items: readonly CostItemShare[]; label: string }) {
  const [all, setAll] = useState(false);
  // "Outros 1 item" não vale a linha: com um só sobrando, ele aparece.
  const folded = !all && items.length > ITEMS_SHOWN + 1;
  const shown = folded ? items.slice(0, ITEMS_SHOWN) : items;
  const rest = folded ? items.slice(ITEMS_SHOWN) : [];
  const restSum = (pick: (item: CostItemShare) => number) => rest.reduce((total, item) => total + pick(item), 0);
  return (
    <div>
      <TableBox label={label}>
        <table className="w-full min-w-[480px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th scope="col" className={`${TH} w-[44%]`}>
                Item do orçamento
              </th>
              <th scope="col" className={TH_NUM}>
                Orçado
              </th>
              <th scope="col" className={TH_NUM}>
                Realizado
              </th>
              <th scope="col" className={TH_NUM}>
                <abbr title="Comprometido" className="no-underline">
                  Compr.
                </abbr>
              </th>
              <th scope="col" className={TH_NUM}>
                <CommittedBalanceAbbr />
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(item => (
              <tr key={item.code}>
                <th scope="row" className={ROW_TH}>
                  {itemLabel(item)}
                </th>
                <td className={TD_NUM}>{thousands(item.budget)}</td>
                <td className={TD_NUM}>{thousands(item.actual)}</td>
                <td className={TD_NUM}>{thousands(item.committed)}</td>
                <td className={TD_NUM}>{balanceThousands(item)}</td>
              </tr>
            ))}
            {rest.length > 0 && (
              <tr>
                <th scope="row" className={`${ROW_TH} text-slate-600`}>
                  <button type="button" className="text-link text-left" aria-expanded={false} onClick={() => setAll(true)}>
                    Outros {rest.length.toLocaleString('pt-BR')} itens
                  </button>
                </th>
                <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.budget))}</td>
                <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.actual))}</td>
                <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.committed))}</td>
                <td className={`${TD_NUM} text-slate-600`}>
                  {balanceThousands({ actual: restSum(i => i.actual), committed: restSum(i => i.committed) })}
                </td>
              </tr>
            )}
            {!items.length && (
              <tr>
                <td colSpan={5} className={`${TD} text-slate-500`}>
                  Nenhum item do Sienge neste bloco.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </TableBox>
      {all && items.length > ITEMS_SHOWN + 1 && (
        <button type="button" className="text-link px-2.5 py-2 text-xs" aria-expanded onClick={() => setAll(false)}>
          Mostrar só os {ITEMS_SHOWN} maiores
        </button>
      )}
    </div>
  );
}

/** Documentos do Sienge que somam o realizado e o comprometido do bloco, do maior ao menor, em R$ mil. */
export function DocumentsTable({
  documents,
  cutDate,
  label,
}: {
  documents: readonly CostDocumentShare[];
  cutDate: LocalDate | null;
  label: string;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? documents : documents.slice(0, PAGE);
  return (
    <div>
      <TableBox label={label}>
        <table className="w-full min-w-[420px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th scope="col" className={`${TH} w-[24%]`}>
                Documento
              </th>
              <th scope="col" className={`${TH} w-[38%]`}>
                Credor
              </th>
              <th scope="col" className={TH}>
                Emissão
              </th>
              <th scope="col" className={TH_NUM}>
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(doc => {
              const tag = documentTag(doc, cutDate);
              return (
                <tr key={`${doc.kind}|${doc.document}|${doc.creditor}|${doc.date}`}>
                  <th scope="row" className={`${ROW_TH} whitespace-nowrap`} title={doc.documentName || undefined}>
                    {doc.document}
                    {tag && <span className={`${SUB} ${tag === 'depois do corte' ? '' : 'text-amber-700'}`}>{tag}</span>}
                  </th>
                  <td className={TD}>{doc.creditor}</td>
                  <td className={`${TD} whitespace-nowrap tabular-nums`}>{formatDate(doc.date)}</td>
                  <td className={TD_NUM}>{thousands(doc.amount)}</td>
                </tr>
              );
            })}
            {!documents.length && (
              <tr>
                <td colSpan={4} className={`${TD} text-slate-500`}>
                  Nenhum documento do Sienge neste bloco.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </TableBox>
      <MoreButton total={documents.length} all={all} onToggle={() => setAll(value => !value)} />
    </div>
  );
}
