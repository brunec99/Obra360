import { fvsNcPending, hubLinkText, type FvsNcTally, type HubLinkCount } from '@/domain/fvs-ncs-week';
import type { PortfolioData, PortfolioRow } from './types';

/** Dashboard geral, quadro do curto prazo (10/12/2026, pendências C2 e C5 da etapa 1 das NCs da FVS): por obra e
 * somando as obras, as NCs da FVS programadas no período (linhas do curto prazo que vieram do painel "NCs da FVS",
 * com Sim e Não; a linha sem Status conta só em programadas) e os empreiteiros ligados ao Hub (empresas do cadastro de
 * equipes sem mão de obra própria, e quantas estão ligadas ao empreiteiro do portal). A mesma tabela na tela e no PDF.
 * "—" quando a obra não tem o dado: sem linha no curto prazo no período ou sem a conta do Hub (migração 0074 não
 * aplicada ou leitura com falha). */

const HUB_ABSENT = 'Sem a conta: migração 0074 não aplicada ou leitura dos empreiteiros ligados ao Hub indisponível.';

function NcCells({ tally }: { tally: FvsNcTally | undefined }) {
  if (!tally)
    return (
      <>
        <td title="Sem linha no curto prazo no período.">—</td>
        <td />
        <td />
      </>
    );
  const pending = fvsNcPending(tally);
  return (
    <>
      <td className="v" title={pending ? `${pending} sem Status` : undefined}>
        {tally.planned}
      </td>
      <td className={tally.done ? 't-good' : undefined}>{tally.done}</td>
      <td className={tally.missed ? 't-bad' : undefined}>{tally.missed}</td>
    </>
  );
}

function HubCell({ count, title }: { count: HubLinkCount | undefined; title?: string }) {
  if (!count)
    return (
      <td className="sep" title={title ?? HUB_ABSENT}>
        —
      </td>
    );
  const missing = count.companies - count.linked;
  return (
    <td
      className={count.companies && missing ? 'sep t-warn' : 'sep'}
      title={
        count.companies
          ? `${count.linked} de ${count.companies} empresas do cadastro ligadas ao empreiteiro do portal${missing ? `; ${missing} sem ligação` : ''}`
          : 'Nenhuma empresa de empreiteiro no cadastro "Empreiteiros e equipes" da obra.'
      }
    >
      {count.companies ? hubLinkText(count) : '0 de 0'}
    </td>
  );
}

export function FvsNcsTable({ data }: { data: Pick<PortfolioData, 'rows' | 'totals' | 'period'> }) {
  const rows: readonly PortfolioRow[] = data.rows;
  if (!rows.length) return <p className="dsh-empty">Nenhuma obra no período.</p>;
  const total = data.totals;
  return (
    <div className="pf-sstt-scroll">
      <table className="pf-cmp pf-sstt">
        <thead>
          <tr>
            <th scope="col">Obra</th>
            <th scope="col" title={'Linhas do curto prazo que vieram do painel "NCs da FVS", em todas as semanas do período'}>
              <span className="grp">NCs da FVS {data.period.of}</span>Programadas
            </th>
            <th scope="col">
              <span className="grp">&nbsp;</span>Sim
            </th>
            <th scope="col">
              <span className="grp">&nbsp;</span>Não
            </th>
            <th
              scope="col"
              className="sep"
              title={'Empresas do cadastro "Empreiteiros e equipes" (sem mão de obra própria) ligadas ao empreiteiro do portal do Hub'}
            >
              <span className="grp">Hoje</span>Empreiteiros ligados ao Hub
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.work.id}>
              <td className="ob">
                <b>{row.work.name}</b>
                {row.work.code ? <small>{row.work.code}</small> : null}
              </td>
              <NcCells tally={row.short ? (row.short.fvsNcs ?? { planned: 0, done: 0, missed: 0 }) : undefined} />
              <HubCell count={row.hubLinks} />
            </tr>
          ))}
          <tr className="total">
            <td className="ob">
              <b>Todas as obras</b>
            </td>
            <NcCells tally={total.short.fvsNcs} />
            <HubCell
              count={total.hubLinks.works ? total.hubLinks : undefined}
              title={total.hubLinks.works ? undefined : 'Nenhuma obra com a conta dos empreiteiros ligados ao Hub.'}
            />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
