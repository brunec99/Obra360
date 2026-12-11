'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ReceiptText, RefreshCw, ScanLine, Tags } from 'lucide-react';
import {
  STOCK_ENTRY_NOTE,
  STOCK_EXIT_VIA_SIENGE,
  STOCK_MOVEMENT_WINDOW_DAYS,
  stockSiengeMessage,
  type StockSiengeState,
} from '@/domain/stock';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, LoadState, Missing } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { workPath } from '@/shared/format';
import { useStock } from './api';
import { AnalysisView } from './analysis-view';
import { EntriesView } from './entries-view';
import { EntryView } from './entry-view';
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
 * cadastro, os códigos de barras e o mínimo são do Obra 360. O botão "Bipar saída" aparece para quem pode
 * movimentar, com a leitura do Sienge feita e `STOCK_EXIT_VIA_SIENGE` ligado: a saída bipada é lançada no
 * Sienge (a tela de bipar diz o motivo quando a obra ainda não pode, por exemplo sem nenhuma saída lá).
 *
 * Desde 07/12/2026, "Entrada de nota" (mesma liberação da saída, obra ligada ao Sienge) abre a conferência da
 * NF-e com o pedido de compra e o lançamento da nota de compra no Sienge, e a visão "Entradas" lista as notas que
 * passaram por ali. As duas não dependem da leitura da posição: a entrada lê a nota e os pedidos por conta própria,
 * e as entradas vêm do banco do Obra 360. */

const VIEWS = ['posicao', 'movimentacoes', 'analises', 'entradas', 'bipar', 'entrada', 'insumos'] as const;
type ViewId = (typeof VIEWS)[number];
const TABS: { id: ViewId; label: string; tour?: string }[] = [
  { id: 'posicao', label: 'Posição' },
  { id: 'movimentacoes', label: 'Movimentações' },
  { id: 'analises', label: 'Análises' },
  // 07/12/2026: as notas que passaram pela "Entrada de nota", com a situação de cada uma. Vem do banco do Obra 360,
  // não do Sienge: abre mesmo quando a leitura do Sienge falhou.
  { id: 'entradas', label: 'Entradas', tour: 'stock-entries' },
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
  // A saída bipada precisa da leitura do Sienge. Sem ela, com a chave desligada ou para quem só consulta, o
  // endereço com ?ver=bipar cai na Posição.
  const canScan = STOCK_EXIT_VIA_SIENGE && !!ready?.canEdit && !!ready.exit;
  // A entrada de nota precisa só da obra ligada ao Sienge e de quem movimenta (a rota confere de novo).
  const canEnter = !!ready?.canEdit && ready.siengeLinked;
  const view: ViewId = ready && ((picked === 'bipar' && !canScan) || (picked === 'entrada' && !canEnter)) ? 'posicao' : picked;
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
  const compact = view === 'bipar' || view === 'entrada' ? 'max-sm:hidden' : '';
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
            A entrada nasce da nota fiscal de compra. Em “Entrada de nota”, o almoxarife bipa a chave de acesso da DANFE: o Obra 360 traz a
            nota do Sienge, liga cada item ao pedido de compra da obra e confere quantidade, custo unitário, custo total e frete. Se bater,
            “Salvar entrada” lança a nota de compra no Sienge, ligada ao pedido, e os insumos entram no estoque; o financeiro completa
            parcelas e vencimento no Sienge. Se não bater, nada é lançado e “Avisar o Suprimentos” manda o e-mail com os erros. A visão
            “Entradas” mostra as notas e a situação de cada uma.
          </p>
          <p>
            O acerto de contagem é lançado no Sienge. A saída pode ser bipada aqui, em “Bipar saída”: ao registrar, o Obra 360 lança um
            movimento de saída no Sienge (tipo “Consumo” por padrão), com a apropriação de cada insumo no item do orçamento. Esse lançamento
            não pode ser desfeito pelo Obra 360. As Movimentações e as Análises mostram os movimentos dos últimos{' '}
            {STOCK_MOVEMENT_WINDOW_DAYS} dias, com o valor que o Sienge informa.
          </p>
          <p>
            O valor em estoque é saldo × custo médio do Sienge. Insumo que o Sienge traz sem custo médio fica fora do valor e aparece como
            “sem preço” nas Análises.
          </p>
          <p>
            O que é do Obra 360: o mínimo de cada insumo, por obra (abaixo dele, a Posição avisa para pedir reposição), os códigos de barras
            e as etiquetas com QR, em “Insumos e etiquetas”. A bipagem de saída aparece para quem movimenta o estoque e precisa que a obra
            já tenha alguma saída no Sienge nos últimos {STOCK_MOVEMENT_WINDOW_DAYS} dias (é de lá que vêm o tipo de movimento e o
            documento).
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
          {canEnter && (
            <button
              type="button"
              className={`button-ghost ${compact}`}
              data-tour="stock-entry"
              aria-pressed={view === 'entrada'}
              onClick={() => open('entrada')}
            >
              <ReceiptText size={15} aria-hidden />
              Entrada de nota
            </button>
          )}
          {canScan && (
            <button
              type="button"
              className={`button ${compact}`}
              data-tour="stock-scan"
              aria-pressed={view === 'bipar'}
              onClick={() => open('bipar')}
            >
              <ScanLine size={15} aria-hidden />
              Bipar saída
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
        <ScanView workId={workId} data={data} execute={execute} onClose={() => open('posicao')} onRegistered={() => void reload()} />
      ) : view === 'entrada' ? (
        <EntryView
          workId={workId}
          data={data}
          onClose={() => open('posicao')}
          onLaunched={() => void reload()}
          onOpenEntries={() => open('entradas')}
        />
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
          {sienge.status === 'ok' && view !== 'insumos' && view !== 'entradas' && (
            <p className="mb-5 text-xs text-slate-500">
              {canEnter
                ? 'A entrada chega ao estoque pela nota de compra do Sienge, que “Entrada de nota” lança depois de conferir com o pedido.'
                : STOCK_ENTRY_NOTE}{' '}
              {canScan ? 'A saída bipada em “Bipar saída” é lançada no Sienge.' : 'As saídas são lançadas no Sienge.'} O acerto de contagem
              é feito lá.
            </p>
          )}
          {sienge.status === 'ok' && sienge.movementsError && view !== 'insumos' && view !== 'entradas' && (
            <div className="mb-5">
              <Callout tone="warning" role="status">
                A posição foi lida, mas os movimentos não: {sienge.movementsError} Movimentações, cobertura e parados ficam sem dado até a
                leitura voltar.
              </Callout>
            </div>
          )}
          {view === 'insumos' ? (
            <ItemsView {...props} />
          ) : view === 'entradas' ? (
            <EntriesView workId={workId} today={planning.today} userName={props.userName} canMove={data.canEdit} />
          ) : sienge.status !== 'ok' ? (
            <SiengeNotice workId={workId} sienge={sienge} retrying={retrying} onRetry={retry} />
          ) : (
            <>
              {view === 'posicao' && <PositionView {...props} onOpenMovements={() => open('movimentacoes')} />}
              {view === 'movimentacoes' && <MovementsView {...props} />}
              {view === 'analises' && <AnalysisView {...props} />}
            </>
          )}
        </>
      )}
    </>
  );
}
