import type { SupplyRow } from '@/domain/supply';
import { KindTag, WorkChip } from './supply-parts';
import { FALLBACK_WORK_COLOR } from './supply-view';

/** Seção "Sem data" embaixo do cronograma (regra 12 e D6): as contratações cujo insumo é de uma atividade que a obra
 * não tem na Linha de Balanço (ou tem sem bloco lançado), com as atividades que faltam. Não entram no cronograma,
 * porque não há de onde tirar a necessidade em obra. O nome do insumo abre a contratação, como no cronograma: a etapa
 * pode ser registrada mesmo sem data. */
export function SupplyNoDate({
  rows,
  colors,
  onOpen,
}: {
  rows: readonly SupplyRow[];
  colors: ReadonlyMap<string, string>;
  onOpen: (key: string) => void;
}) {
  if (!rows.length) return null;
  return (
    <section data-tour="suprimentos-sem-data" aria-labelledby="suprimentos-sem-data-titulo" className="panel mt-4">
      <div className="border-b border-slate-100 px-4 py-3.5">
        <h2 id="suprimentos-sem-data-titulo" className="text-[15px] font-semibold text-slate-900">
          Sem data <span className="text-xs font-normal text-slate-500">· {rows.length}</span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          O insumo é de uma atividade que falta na Linha de Balanço da obra (ou está lá sem bloco lançado). A data aparece quando a
          atividade entrar na Linha de Balanço.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th scope="col" className="py-2.5 pl-4 pr-3 font-semibold">
                Obra
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Insumo
              </th>
              <th scope="col" className="py-2.5 pl-3 pr-4 font-semibold">
                Falta na Linha de Balanço
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr
                key={row.key}
                className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50"
                onClick={() => onOpen(row.key)}
              >
                <td className="py-2 pl-4 pr-3">
                  <WorkChip code={row.workCode} name={row.workName} color={colors.get(row.workId) ?? FALLBACK_WORK_COLOR} />
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="text-left font-semibold text-slate-900 hover:text-primary-ink hover:underline"
                      onClick={event => {
                        event.stopPropagation();
                        onOpen(row.key);
                      }}
                    >
                      {row.itemName}
                    </button>
                    <KindTag kind={row.kind} />
                  </span>
                  {row.front && <small className="block text-xs text-slate-500">{row.front}</small>}
                </td>
                <td className="py-2 pl-3 pr-4 text-slate-700">
                  {row.missingActivities.length ? row.missingActivities.map(a => a.activityName).join(', ') : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
