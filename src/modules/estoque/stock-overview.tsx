'use client';
import { useState } from 'react';
import { RefreshCw, ScanLine, Tags } from 'lucide-react';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, LoadState, Missing } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { useStock } from './api';
import { AnalysisView } from './analysis-view';
import { ItemsView } from './items-view';
import { MovementsView } from './movements-view';
import { PositionView } from './position-view';
import { ScanView } from './scan-view';
import { Segmented, type StockViewProps } from './stock-ui';

/** Casca da aba 2.5, Estoque (30/11/2026, modelo aprovado): cabeçalho, alternador das visões e os botões de
 * bipar e do cadastro. A visão ativa fica na URL (`?ver=`) sem recarregar a página. As contas de saldo,
 * custo médio e análises são do domínio (`@/domain/stock`); as visões só as desenham. */

const VIEWS = ['posicao', 'movimentacoes', 'analises', 'bipar', 'insumos'] as const;
type ViewId = (typeof VIEWS)[number];
const TABS: { id: ViewId; label: string }[] = [
  { id: 'posicao', label: 'Posição' },
  { id: 'movimentacoes', label: 'Movimentações' },
  { id: 'analises', label: 'Análises' },
];
const isView = (value: string | undefined): value is ViewId => VIEWS.some(view => view === value);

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
  // Quem só consulta não bipa: o endereço com ?ver=bipar cai na Posição.
  const view: ViewId = picked === 'bipar' && ready && !ready.canEdit ? 'posicao' : picked;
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
      description="Posição do almoxarifado · Entradas e saídas bipadas"
      help={
        <>
          <p>
            O almoxarife bipa cada insumo quando ele chega e quando sai: pela câmera do celular ou por um leitor de código de barras. Em
            “Bipar entrada ou saída” você lê os códigos, confere as quantidades e registra tudo de uma vez.
          </p>
          <p>
            O saldo não é digitado: é a soma das movimentações. Uma movimentação nunca é alterada nem apagada; quando a prateleira não bate
            com o sistema, use “Ajustar contagem” na Posição e informe o que há de fato. O ajuste fica no extrato, com data e autor.
          </p>
          <p>
            O valor segue o custo médio: cada entrada com preço recalcula a média do insumo, e a saída sai por essa média. Insumo que nunca
            recebeu preço fica fora do valor em estoque e aparece como “sem preço” nas Análises.
          </p>
          <p>
            Insumo sem código de barras ganha uma etiqueta com QR do próprio sistema, em “Insumos e etiquetas”. O mínimo de cada insumo é
            por obra: abaixo dele, a Posição avisa para pedir reposição.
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
          {ready.canEdit && (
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
          <button
            type="button"
            className="button-ghost"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              reload().finally(() => setRetrying(false));
            }}
          >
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
          O estoque ainda não foi ativado no banco: aplique a migração 0061.
        </Callout>
      </>
    );

  const data = state.data;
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
          <div className="mb-5">
            <Segmented
              label="Visões do estoque"
              tourId="stock-views"
              value={view === 'insumos' ? null : view}
              options={TABS}
              onChange={open}
            />
          </div>
          {view === 'posicao' && <PositionView {...props} onScan={() => open('bipar')} onOpenMovements={() => open('movimentacoes')} />}
          {view === 'movimentacoes' && <MovementsView {...props} />}
          {view === 'analises' && <AnalysisView {...props} />}
          {view === 'insumos' && <ItemsView {...props} />}
        </>
      )}
    </>
  );
}
