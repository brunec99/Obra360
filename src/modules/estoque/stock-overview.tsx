'use client';
import { useState } from 'react';
import Link from 'next/link';
import { RefreshCw, ScanLine, Tags } from 'lucide-react';
import { STOCK_MOVEMENT_WINDOW_DAYS, STOCK_SCAN_ENABLED, stockSiengeMessage, type StockSiengeState } from '@/domain/stock';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, LoadState, Missing } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { workPath } from '@/shared/format';
import { useStock } from './api';
import { AnalysisView } from './analysis-view';
import { ItemsView } from './items-view';
import { MovementsView } from './movements-view';
import { PositionView } from './position-view';
import { ScanView } from './scan-view';
import { Segmented, stockReadWhen, stockTime, type StockViewProps } from './stock-ui';

/** Casca da aba 2.5, Estoque (30/11/2026, modelo aprovado): cabeçalho, alternador das visões e o botão do
 * cadastro. A visão ativa fica na URL (`?ver=`) sem recarregar a página. As contas são do domínio
 * (`@/domain/stock`); as visões só as desenham.
 *
 * A posição vem SEMPRE do Sienge. Logo abaixo do alternador fica a linha "Lido do Sienge às HH:MM"; quando
 * a leitura não veio (`sienge` fora do `ok`), Posição, Movimentações e Análises dão lugar ao motivo e a
 * "Tentar de novo": a tela nunca mostra um saldo próprio. "Insumos e etiquetas" continua aberta, porque o
 * cadastro, os códigos de barras e o mínimo são do Obra 360. O botão "Bipar entrada ou saída" só aparece
 * com `STOCK_SCAN_ENABLED` (hoje desligado). */

const VIEWS = ['posicao', 'movimentacoes', 'analises', 'bipar', 'insumos'] as const;
type ViewId = (typeof VIEWS)[number];
const TABS: { id: ViewId; label: string }[] = [
  { id: 'posicao', label: 'Posição' },
  { id: 'movimentacoes', label: 'Movimentações' },
  { id: 'analises', label: 'Análises' },
];
const isView = (value: string | undefined): value is ViewId => VIEWS.some(view => view === value);

/** O motivo de o Sienge não ter sido lido, no lugar do saldo. */
function SiengeNotice({
  workId,
  sienge,
  retrying,
  onRetry,
}: {
  workId: string;
  sienge: StockSiengeState;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="panel space-y-4 p-6" data-tour="stock-source">
      <Callout tone={sienge.status === 'error' ? 'danger' : 'warning'} role="alert">
        {stockSiengeMessage(sienge)}
      </Callout>
      <p className="text-sm text-slate-600">
        A posição do estoque vem sempre do Sienge. Enquanto a leitura não voltar, não há saldo a mostrar aqui: o Obra 360 não guarda um
        saldo próprio. O cadastro de insumos, os códigos de barras e o mínimo continuam em “Insumos e etiquetas”.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="button-ghost" disabled={retrying} onClick={onRetry}>
          <RefreshCw size={15} aria-hidden />
          {retrying ? 'Tentando…' : 'Tentar de novo'}
        </button>
        {sienge.status === 'unlinked' && (
          <Link className="text-link text-sm" href={workPath(workId, 'configuracoes')}>
            Abrir Configurações da obra
          </Link>
        )}
      </div>
    </div>
  );
}

export function StockOverview({ workId, initialView }: { workId: string; initialView?: string }) {
  const context = usePlanning();
  const { state, reload, execute } = useStock(workId);
  const [picked, setPicked] = useState<ViewId>(isView(initialView) ? initialView : 'posicao');
  const [retrying, setRetrying] = useState(false);

  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const work = planning.data.works.find(w => w.id === workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!work || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;

  const ready = state.status === 'ready' ? state.data : undefined;
  // Com a bipagem desligada, ou para quem só consulta, o endereço com ?ver=bipar cai na Posição.
  const view: ViewId = picked === 'bipar' && (!STOCK_SCAN_ENABLED || (ready && !ready.canEdit)) ? 'posicao' : picked;
  const retry = () => {
    setRetrying(true);
    reload().finally(() => setRetrying(false));
  };
  const open = (next: ViewId) => {
    setPicked(next);
    const { pathname } = window.location;
    window.history.replaceState(null, '', next === 'posicao' ? pathname : `${pathname}?ver=${next}`);
  };

  // No celular, bipando, os botões do cabeçalho saem: a tela de bipar já tem "Voltar à posição" e o
  // almoxarife chega ao campo do leitor sem rolar.
  const compact = view === 'bipar' ? 'max-sm:hidden' : '';
  const header = (
    <TabHeader
      workId={workId}
      section="estoque"
      helpTitle="Como funciona: estoque"
      description="Posição do almoxarifado · Lida do Sienge"
      help={
        <>
          <p>
            A posição do estoque vem sempre do Sienge: o saldo e o custo médio de cada insumo são os do centro de custo da obra (o mesmo
            código do empreendimento ligado em Configurações da obra). O Obra 360 não guarda saldo próprio. A linha “Lido do Sienge às…” diz
            de quando é a leitura; ela vale 15 minutos, e “Atualizar” dentro desse tempo devolve a mesma.
          </p>
          <p>
            Entradas, saídas e acertos de contagem são lançados no Sienge: a entrada nasce da nota fiscal e a saída é um movimento de
            consumo. As Movimentações e as Análises mostram os movimentos dos últimos {STOCK_MOVEMENT_WINDOW_DAYS} dias, com o valor que o
            Sienge informa.
          </p>
          <p>
            O valor em estoque é saldo × custo médio do Sienge. Insumo que o Sienge traz sem custo médio fica fora do valor e aparece como
            “sem preço” nas Análises.
          </p>
          <p>
            O que é do Obra 360: o mínimo de cada insumo, por obra (abaixo dele, a Posição avisa para pedir reposição), os códigos de barras
            e as etiquetas com QR, em “Insumos e etiquetas”. A bipagem de entrada e saída está desligada e volta quando a saída bipada for
            gravada no Sienge.
          </p>
          <p>
            Se o Sienge não puder ser lido (obra sem empreendimento ligado, estoque não liberado para o usuário de API, falha de
            comunicação), a tela mostra o motivo no lugar do saldo.
          </p>
        </>
      }
    >
      {ready && (
        <>
          <button
            type="button"
            className={`button-ghost ${compact}`}
            data-tour="stock-items"
            aria-pressed={view === 'insumos'}
            onClick={() => open('insumos')}
          >
            <Tags size={15} aria-hidden />
            Insumos e etiquetas
          </button>
          {STOCK_SCAN_ENABLED && ready.canEdit && (
            <button
              type="button"
              className={`button ${compact}`}
              data-tour="stock-scan"
              aria-pressed={view === 'bipar'}
              onClick={() => open('bipar')}
            >
              <ScanLine size={15} aria-hidden />
              Bipar entrada ou saída
            </button>
          )}
        </>
      )}
    </TabHeader>
  );

  if (state.status === 'loading') return <LoadState rows={8} />;
  if (state.status === 'error')
    return (
      <>
        {header}
        <div className="panel space-y-4 p-6">
          <Callout tone="danger" role="alert">
            Não foi possível carregar o estoque. {state.message}
          </Callout>
          <button type="button" className="button-ghost" disabled={retrying} onClick={retry}>
            <RefreshCw size={15} aria-hidden />
            {retrying ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </div>
      </>
    );
  if (state.status === 'unavailable')
    return (
      <>
        {header}
        <Callout tone="warning" role="status">
          O estoque está indisponível: aplique a migração 0062 no banco (e a 0061, se ainda faltar).
        </Callout>
      </>
    );

  const data = state.data;
  const { sienge } = data;
  const names = new Map(planning.data.users.map(user => [user.id, user.name]));
  const props: StockViewProps = {
    workId,
    data,
    execute,
    today: planning.today,
    userName: id => names.get(id) ?? 'Pessoa fora do cadastro',
  };

  return (
    <>
      {header}
      {view === 'bipar' ? (
        <ScanView workId={workId} data={data} execute={execute} onClose={() => open('posicao')} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <Segmented
              label="Visões do estoque"
              tourId="stock-views"
              value={view === 'insumos' ? null : view}
              options={TABS}
              onChange={open}
            />
            {sienge.status === 'ok' && (
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500" data-tour="stock-source" role="status">
                <span>
                  Lido do Sienge {stockReadWhen(sienge.readAt, planning.today)} · centro de custo {sienge.costCenterId} · nova leitura a
                  partir das {stockTime(sienge.nextReadAt)}
                </span>
                <button type="button" className="text-link inline-flex items-center gap-1" disabled={retrying} onClick={retry}>
                  <RefreshCw size={12} aria-hidden />
                  {retrying ? 'Atualizando…' : 'Atualizar'}
                </button>
              </p>
            )}
          </div>
          {!STOCK_SCAN_ENABLED && sienge.status === 'ok' && view !== 'insumos' && (
            <p className="mb-5 text-xs text-slate-500">
              Entradas, saídas e acertos de contagem são lançados no Sienge. A bipagem do Obra 360 volta quando a saída bipada for gravada
              no Sienge.
            </p>
          )}
          {sienge.status === 'ok' && sienge.movementsError && view !== 'insumos' && (
            <div className="mb-5">
              <Callout tone="warning" role="status">
                A posição foi lida, mas os movimentos não: {sienge.movementsError} Movimentações, cobertura e parados ficam sem dado até a
                leitura voltar.
              </Callout>
            </div>
          )}
          {view === 'insumos' ? (
            <ItemsView {...props} />
          ) : sienge.status !== 'ok' ? (
            <SiengeNotice workId={workId} sienge={sienge} retrying={retrying} onRetry={retry} />
          ) : (
            <>
              {view === 'posicao' && <PositionView {...props} onScan={() => open('bipar')} onOpenMovements={() => open('movimentacoes')} />}
              {view === 'movimentacoes' && <MovementsView {...props} />}
              {view === 'analises' && <AnalysisView {...props} />}
            </>
          )}
        </>
      )}
    </>
  );
}
