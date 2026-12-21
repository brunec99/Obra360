'use client';
import Link from 'next/link';
import { COST_TREND_RULE_LABEL } from '@/domain/cost-control';
import { formatDate, workPath } from '@/shared/format';
import { dayMonth, plural, type Tone } from '../model';
import {
  COST_SOURCE_NOTE,
  costAlertsText,
  costCommittedBalanceShort,
  costCpiText,
  costCpiTone,
  costMoneyShort,
  costPercent,
  costReadText,
  costSignedMoney,
  costStaleText,
  costVarianceShare,
  costVarianceTone,
} from '../cost-control-block';
import { Block, Frame, Grid, Mini, NAME, type ExtrasPanelContext, type GridTable, type Variant } from './panels';
import type { CostControlBlock } from './types';

/** Quadro 2.1 · Controle de custos na aba 0 e no PDF (19/12/2026, premissa de 01/12/2026: todo campo do sistema vai
 * aos dashboards). Os números chegam prontos do servidor (`CostControlBlock`, `GET /api/dashboard/extras`), e só para
 * quem tem o módulo `custos`: o quadro nem existe para os outros. Dois blocos: os totais da obra na data de corte
 * (orçado, realizado até o corte e até hoje, comprometido, tendência e desvio, IDC, corte e avisos) e os 5 pacotes de
 * maior estouro. As cores são as da tela 2.1 (desvio positivo em vermelho; IDC nas faixas do IDP), sempre com o texto
 * junto. Não segue o recorte de empreiteiro nem de pavimento (é a obra inteira). V1.40.1: o cartão "Itens acima do
 * orçado" (visão "Por linha do orçamento" da 2.1), com "—" na foto de antes da V1.40.1. 20/12/2026: o cartão "Saldo do
 * comprometido" ao lado do Comprometido (comprometido − realizado até hoje, ou até a leitura na foto; "—" quando dá
 * zero ou menos), com a conta feita na hora pelos totais do bloco, o que vale também para a foto antiga. */

const TONE_CLASS: Partial<Record<Tone, string>> = { good: 't-good', warn: 't-warn', bad: 't-bad' };
const toneClass = (tone: Tone) => TONE_CLASS[tone] ?? '';

function overrunTable(data: CostControlBlock): GridTable | undefined {
  if (!data.topOverruns?.length) return undefined;
  return {
    label: 'Pacotes com maior estouro',
    columns: [
      NAME('Pacote'),
      { label: 'Orçado', width: '84px', kind: 'num' },
      { label: 'Tendência', width: '84px', kind: 'num' },
      { label: 'Desvio', width: '84px', kind: 'num' },
      { label: 'Medido', width: '64px', kind: 'num' },
    ],
    rows: data.topOverruns.map(p => ({
      key: p.serviceId,
      title: [p.rule ? `Tendência: ${COST_TREND_RULE_LABEL[p.rule]}` : '', p.alerts?.length ? `${p.alerts.length} aviso(s)` : '']
        .filter(Boolean)
        .join('\n'),
      cells: [
        p.name,
        costMoneyShort(p.budget),
        costMoneyShort(p.forecast),
        <span key="v" className={toneClass(costVarianceTone(p.variance))}>
          {costSignedMoney(p.variance)}
        </span>,
        costPercent(p.measured),
      ],
    })),
  };
}

export function CostControlPanel({
  data,
  variant,
  ctx,
  workId,
}: {
  data: CostControlBlock;
  variant: Variant;
  ctx: ExtrasPanelContext;
  workId: string;
}) {
  const paper = variant === 'paper';
  const t = data.totals;
  const share = costVarianceShare(t.variance, t.budget);
  const stale = costStaleText(data);
  const alerts = costAlertsText(data);
  const table = overrunTable(data);
  const varianceTone = costVarianceTone(t.variance);
  const balance = costCommittedBalanceShort(t);
  const sinceLast = data.previous ? t.forecast - data.previous.forecast : undefined;
  const readText = costReadText(data);
  const photoNote =
    data.basis === 'foto'
      ? `Números da ${readText}, a última até ${dayMonth(ctx.end)}: o retrato no fim do período. A tela 2.1 monta os de hoje.`
      : `Montado agora, como a tela 2.1: Linha de Balanço atual e ${readText.charAt(0).toLowerCase()}${readText.slice(1)}.`;
  return (
    <Frame
      variant={variant}
      title="Aba 2.1 · Controle de custos"
      desc={`Orçado, realizado, comprometido e tendência da obra, lidos do Sienge e ligados aos pacotes da Linha de Balanço. Valores nominais, sem INCC.`}
      ctx={ctx}
    >
      <Block
        title={data.cutDate ? `Na data de corte, ${formatDate(data.cutDate)}` : 'Sem data de corte'}
        desc={
          data.cutDate
            ? `A tendência e o IDC usam o realizado emitido até a última medição fechada da Linha de Balanço${
                data.measurementNumber !== null ? ` (nº ${data.measurementNumber})` : ''
              }.`
            : 'Nenhuma medição fechada na Linha de Balanço: o realizado é o de hoje e a tendência fica no orçado ou no contratado.'
        }
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Orçado" value={costMoneyShort(t.budget)} hint="orçamento atual do Sienge" />
          <Mini
            label={data.cutDate ? 'Realizado até o corte' : 'Realizado até hoje'}
            value={costMoneyShort(data.cutDate ? t.actualAtCut : t.actual)}
            hint={data.cutDate ? `até hoje: ${costMoneyShort(t.actual)}` : 'títulos emitidos'}
          />
          <Mini label="Comprometido" value={costMoneyShort(t.committed)} hint="contratos e pedidos a faturar" />
          <Mini
            label="Saldo do comprometido"
            value={balance}
            hint={`comprometido − realizado até ${data.basis === 'foto' ? 'a leitura' : 'hoje'}${balance === '—' ? ': zero ou menos' : ''}`}
          />
          <Mini
            label="Tendência"
            value={costMoneyShort(t.forecast)}
            hint={
              <span className={toneClass(varianceTone)}>
                desvio {costSignedMoney(t.variance)}
                {share ? ` (${share})` : ''}
              </span>
            }
            tone={varianceTone === 'bad' ? 'bad' : undefined}
          />
          <Mini
            label="IDC dos diretos"
            value={costCpiText(t.cpi)}
            hint={t.cpi === null ? 'sem medição ou sem realizado nos pacotes' : `agregado ${costMoneyShort(t.earned)}`}
            tone={costCpiTone(t.cpi)}
          />
          {data.alertCount !== undefined && (
            <Mini
              label="Avisos"
              value={data.alertCount ? plural(data.alertCount, 'pacote', 'pacotes') : 'Nenhum'}
              hint={alerts || 'nenhum pacote com aviso'}
              tone={data.alertCount ? 'warn' : undefined}
            />
          )}
          <Mini
            label="Itens acima do orçado"
            value={data.overBudgetItems === null ? '—' : data.overBudgetItems.toLocaleString('pt-BR')}
            hint={
              data.overBudgetItems === null
                ? 'foto de antes da visão por linha do orçamento'
                : 'linhas do orçamento com realizado + comprometido acima do orçado'
            }
            tone={data.overBudgetItems ? 'warn' : undefined}
          />
        </div>
        {stale && <p className="dsh-callout warn">A {stale}. Feche a medição na aba 1.1 para atualizar o corte.</p>}
        {data.indirectLowBurn && (
          <p className="dsh-callout warn">
            Indiretos com gasto baixo: a média mensal está abaixo da metade do orçado por mês (indireto talvez apropriado em outro lugar).
          </p>
        )}
        {data.unlinked && data.unlinked.budget + data.unlinked.spent > 0 && (
          <p className="dsh-callout">
            Sem pacote: {costMoneyShort(data.unlinked.budget)} de orçado e {costMoneyShort(data.unlinked.spent)} de realizado + comprometido
            em itens que a ligação não alcança. Confira a ligação na visão Custos da aba 1.1.
          </p>
        )}
      </Block>
      <Block
        title="Pacotes com maior estouro"
        desc={`Até 5 pacotes com a tendência acima do orçado, do maior desvio para o menor. ${plural(data.packages, 'pacote', 'pacotes')} com dinheiro na obra.`}
      >
        {table ? (
          <Grid table={table} />
        ) : (
          <p className="dsh-empty">
            {data.topOverruns
              ? 'Nenhum pacote com a tendência acima do orçado.'
              : 'A lista dos pacotes sai na tela 2.1 (a foto guarda só os números).'}
          </p>
        )}
        <p className="dsh-callout">
          {photoNote}
          {sinceLast !== undefined && data.previous
            ? ` Tendência ${costSignedMoney(sinceLast)} desde a foto de ${dayMonth(data.previous.takenOn)}.`
            : ''}
        </p>
        {!paper && (
          <p className="dsh-legend">
            <span>{COST_SOURCE_NOTE}</span> <Link href={workPath(workId, 'custos')}>Abrir a aba 2.1 →</Link>
          </p>
        )}
      </Block>
    </Frame>
  );
}

/** A linha abaixo do título do quadro na aba 0. */
export function costControlSubtitle(data: CostControlBlock): string {
  const parts = [
    data.cutDate ? `corte em ${dayMonth(data.cutDate)}` : 'sem medição fechada',
    costReadText(data),
    data.measurementStale ? 'medição velha' : '',
  ].filter(Boolean);
  return parts.join(' · ');
}
