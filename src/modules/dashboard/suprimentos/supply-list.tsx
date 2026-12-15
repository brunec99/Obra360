import type { LocalDate } from '@/domain/long-term-plan';
import { CONTRACT_STEP_LABELS, type SupplyRow } from '@/domain/supply';
import { formatDate } from '@/shared/format';
import { KindTag, SituationChip, TogetherBadge, WorkChip } from './supply-parts';
import { daysText, FALLBACK_WORK_COLOR, leadDaysText } from './supply-view';

/** Visão "Lista" da aba Suprimentos (Tela 1 do modelo): uma linha por contratação, na ordem do domínio (situação,
 * "começar até", obra, insumo), com a etapa registrada, o responsável e a próxima ação (regra 11). Clicar na linha,
 * ou no nome do insumo pelo teclado, abre a contratação. No celular, a tabela rola de lado dentro do quadro. */

const TH = 'px-3 py-2.5 text-left text-xs font-semibold text-slate-500';

export function SupplyList({
  rows,
  today,
  colors,
  onOpen,
  emptyAction,
}: {
  rows: readonly SupplyRow[];
  today: LocalDate;
  colors: ReadonlyMap<string, string>;
  onOpen: (key: string) => void;
  /** "Limpar filtros", quando a lista vazia é culpa dos filtros. */
  emptyAction?: { label: string; onClick: () => void };
}) {
  return (
    <div
      data-tour="suprimentos-lista"
      role="region"
      aria-label="Lista de contratações"
      tabIndex={0}
      className="custom-scrollbar overflow-x-auto rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-primary"
    >
      <table className="w-full min-w-[1080px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200">
            <th scope="col" className={`${TH} pl-4`}>
              Situação
            </th>
            <th scope="col" className={TH}>
              Obra
            </th>
            <th scope="col" className={TH}>
              Insumo
            </th>
            <th scope="col" className={TH}>
              Começar até
            </th>
            <th scope="col" className={TH}>
              Necessidade
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Antecedência
            </th>
            <th scope="col" className={TH}>
              Etapa registrada
            </th>
            <th scope="col" className={TH}>
              Responsável
            </th>
            <th scope="col" className={`${TH} pr-4`}>
              Próxima ação
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="px-4 py-6 text-center text-sm text-slate-500">
                Nenhuma contratação com estes filtros.{' '}
                {emptyAction && (
                  <button type="button" className="text-link" onClick={emptyAction.onClick}>
                    {emptyAction.label}
                  </button>
                )}
              </td>
            </tr>
          )}
          {rows.map(row => {
            const contract = row.contract;
            const actionLate = Boolean(contract?.nextActionOn && contract.nextActionOn < today);
            return (
              <tr
                key={row.key}
                className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50"
                onClick={() => onOpen(row.key)}
              >
                <td className="py-2 pl-4 pr-3">
                  <SituationChip situation={row.situation} />
                </td>
                <td className="px-3 py-2">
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
                    {row.together.length > 0 && (
                      <TogetherBadge title={`Também em ${row.together.map(t => t.workCode || t.workName).join(', ')}`} />
                    )}
                  </span>
                  {row.front && <small className="block text-xs text-slate-500">{row.front}</small>}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {row.start ? (
                    <>
                      <span className="block font-bold tabular-nums text-slate-900">{formatDate(row.start)}</span>
                      {row.daysToStart !== undefined && (
                        <small className={`block text-xs ${row.daysToStart < 0 ? 'font-semibold text-rose-800' : 'text-slate-500'}`}>
                          {daysText(row.daysToStart)}
                        </small>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">
                  {row.need ? formatDate(row.need) : <span className="text-slate-400">—</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{leadDaysText(row.leadDays)}</td>
                <td className="px-3 py-2">
                  <span className={row.step === 'nao_iniciada' ? 'text-slate-400' : 'font-semibold text-slate-900'}>
                    {CONTRACT_STEP_LABELS[row.step]}
                  </span>
                  {row.stepDue && <small className="block text-xs text-slate-500">até {formatDate(row.stepDue)}</small>}
                </td>
                <td className="px-3 py-2 text-slate-700">{contract?.responsible || <span className="text-slate-400">—</span>}</td>
                <td className="py-2 pl-3 pr-4 text-slate-700">
                  {contract?.nextAction || (!contract?.nextActionOn && <span className="text-slate-400">—</span>)}
                  {contract?.nextActionOn && (
                    <small className={`block text-xs ${actionLate ? 'font-semibold text-rose-800' : 'text-slate-500'}`}>
                      até {formatDate(contract.nextActionOn)}
                    </small>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
