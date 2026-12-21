'use client';
import { useState, type ReactNode } from 'react';
import type { CostBucket } from '@/domain/cost-control-types';
import { balanceThousands, hasUnlinked, itemForecast, itemLabel, itemsByForecast, plural, thousands } from './cost-format';
import { CommittedBalanceAbbr, FOOT, FOOT_NUM, ROW_TH, TableBox, TD, TD_NUM, TH, TH_NUM } from './cost-ui';

/** "Fora dos pacotes" e "Sem pacote" da aba 2.1 (19/12/2026, regra 9), lado a lado. Os dois não têm medição nem tempo:
 * a tendência de cada item é o maior entre o orçado e o realizado + comprometido. Em relação ao modelo, as duas tabelas
 * ganharam as colunas Orçado e Compr. (o "Sem pacote" também recebe o orçamento que a ligação não alcança, e sem essas
 * colunas a tendência não fecha com a linha). "Sem pacote" vazio vira o estado verde "Nada sem pacote" (modelo revisto em
 * 19/12/2026); com orçamento ou gasto ali, o topo da tela mostra o aviso vermelho de ligação desatualizada. Em 20/12/2026,
 * a coluna "Saldo compr." (saldo do comprometido): cada linha, a de "Outros" e o total fazem a conta com os próprios
 * números. */

/** Itens mostrados antes da linha "Outros N itens". */
const SHOWN = 8;

function BucketTable({
  id,
  title,
  description,
  bucket,
  note,
  empty,
}: {
  id: string;
  title: string;
  description: string;
  bucket: CostBucket;
  note?: string;
  /** No lugar da tabela quando o bloco está vazio. */
  empty?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const items = itemsByForecast(bucket.items);
  // "Outros 1 item" não vale a linha: com um só sobrando, ele aparece.
  const folded = items.length > SHOWN + 1;
  const shown = all || !folded ? items : items.slice(0, SHOWN);
  const rest = folded ? items.slice(SHOWN) : [];
  const restSum = (pick: (i: (typeof items)[number]) => number) => rest.reduce((total, i) => total + pick(i), 0);
  return (
    <section data-tour={`custos-${id}`} aria-labelledby={`custos-${id}-titulo`} className="flex min-w-0 flex-col gap-2">
      <h2 id={`custos-${id}-titulo`} className="text-base font-bold text-slate-900">
        {title}
      </h2>
      <p className="text-xs text-slate-500">{description} · R$ mil</p>
      {empty ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-[13px] leading-relaxed text-slate-700">{empty}</div>
      ) : (
        <TableBox label={`${title}, valores em R$ mil`}>
          <table className="w-full min-w-[540px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th scope="col" className={`${TH} w-[38%]`}>
                  Item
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
                <th scope="col" className={TH_NUM}>
                  Tendência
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
                  <td className={TD_NUM}>{thousands(itemForecast(item))}</td>
                </tr>
              ))}
              {!all && rest.length > 0 && (
                <tr>
                  <th scope="row" className={`${ROW_TH} text-slate-600`}>
                    <button type="button" className="text-link text-left" aria-expanded={false} onClick={() => setAll(true)}>
                      Outros {plural(rest.length, 'item', 'itens')}
                    </button>
                  </th>
                  <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.budget))}</td>
                  <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.actual))}</td>
                  <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(i => i.committed))}</td>
                  <td className={`${TD_NUM} text-slate-600`}>
                    {balanceThousands({ actual: restSum(i => i.actual), committed: restSum(i => i.committed) })}
                  </td>
                  <td className={`${TD_NUM} text-slate-600`}>{thousands(restSum(itemForecast))}</td>
                </tr>
              )}
              {!items.length && (
                <tr>
                  <td colSpan={6} className={`${TD} text-slate-500`}>
                    Nenhum item.
                  </td>
                </tr>
              )}
            </tbody>
            {items.length > 0 && (
              <tfoot>
                <tr>
                  <th scope="row" className={`${FOOT} text-left`}>
                    Total
                  </th>
                  <td className={FOOT_NUM}>{thousands(bucket.budget)}</td>
                  <td className={FOOT_NUM}>{thousands(bucket.actual)}</td>
                  <td className={FOOT_NUM}>{thousands(bucket.committed)}</td>
                  <td className={FOOT_NUM}>{balanceThousands(bucket)}</td>
                  <td className={FOOT_NUM}>{thousands(bucket.forecast)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </TableBox>
      )}
      {all && rest.length > 0 && (
        <button type="button" className="text-link self-start text-xs" aria-expanded onClick={() => setAll(false)}>
          Mostrar só os {SHOWN} maiores
        </button>
      )}
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </section>
  );
}

export function BucketTables({ outside, unlinked }: { outside: CostBucket; unlinked: CostBucket }) {
  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr))]">
      <BucketTable id="fora" title="Fora dos pacotes" description="Itens que a ligação deixou sem pacote de propósito" bucket={outside} />
      <BucketTable
        id="sem-pacote"
        title="Sem pacote"
        description="Orçamento ou gasto em item que a ligação não alcança (item novo ou renumerado)"
        bucket={unlinked}
        note={hasUnlinked(unlinked) ? 'Com a ligação em dia, este bloco fica vazio.' : undefined}
        empty={
          hasUnlinked(unlinked) ? undefined : (
            <>
              <strong className="text-emerald-700">Nada sem pacote.</strong> Todo item do orçamento e todo gasto do Sienge caem num pacote,
              nos indiretos ou fora dos pacotes.
            </>
          )
        }
      />
    </div>
  );
}
