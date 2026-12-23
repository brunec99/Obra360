'use client';
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { FileText, RefreshCw } from 'lucide-react';
import { usePlanningBase } from '@/modules/planejamento/planning-provider';
import { Callout, LoadState, Missing, StatCard } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { useToast } from '@/modules/layout/toast';
import { workPath } from '@/shared/format';
import { CostRefreshError, useCostControl, type CostControlData } from './api';
import { BucketTables } from './bucket-tables';
import { COST_VIEW_LABEL, COST_VIEW_STORAGE_KEY, parseCostView, type CostTableView } from './budget-format';
import { BudgetTable } from './budget-table';
import { CostHelp } from './cost-help';
import { COST_PRINT_LOGOS, CostControlPrint } from './cost-print';
import {
  costNotices,
  indirectVarianceNote,
  readLabel,
  refreshReleaseLabel,
  summaryCards,
  weeklyReadingLabel,
  type CostTone,
} from './cost-format';
import { HistorySection } from './history-section';
import { IndirectSection } from './indirect-section';
import { PackageTable } from './package-table';

/** Aba 2.1, Controle de custos (19/12/2026, modelo aprovado "2.1 Controle de custos · Tauá"). Por pacote de serviço da
 * Linha de Balanço: orçado, medido, agregado, realizado até o corte e até hoje, comprometido, IDC, tendência e desvio,
 * com os avisos. O dinheiro vem da última leitura do Sienge gravada (GET /api/custos); "Atualizar do Sienge" lê de novo
 * (no máximo uma vez por hora) e grava a foto do dia. As contas são do domínio (`@/domain/cost-control`); as regras
 * numeradas do modelo estão no "Como funciona" do cabeçalho.
 *
 * Estados: obra sem ligação com o Sienge (aponta para Configurações da obra), sem leitura ainda (só o botão e o que ele
 * faz), migração ausente, erro de carga e a tela cheia. "Gerar PDF" segue o PDF das Medições: monta a folha
 * (`cost-print.tsx`) no <body> e abre a impressão do navegador.
 *
 * V1.40.1 (19/12/2026): o botão "Por pacote | Por linha do orçamento" troca só a tabela principal (regra 1 da visão por
 * orçamento): na visão por orçamento entra a árvore da EAP (`budget-table.tsx`) no lugar dos pacotes, dos indiretos e
 * dos blocos de fora; cartões, avisos e "Semana a semana" ficam. A escolha fica guardada no navegador e o PDF imprime a
 * visão aberta. */

/** Espera máxima pelos logos antes de abrir a impressão. */
const PDF_IMAGES_TIMEOUT_MS = 3000;
const CARD_TONE: Record<CostTone, 'default' | 'success' | 'warning' | 'danger'> = {
  neutral: 'default',
  good: 'success',
  warn: 'warning',
  bad: 'danger',
};
const HINT_TONE: Record<CostTone, string> = { neutral: '', good: 'text-emerald-700', warn: 'text-amber-700', bad: 'text-rose-700' };

const DAY = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' });
const stamp = (date: Date) => `Gerado em ${DAY.format(date)} às ${TIME.format(date)}`;

const VIEWS: CostTableView[] = ['pacote', 'orcamento'];

/** O botão das duas visões (o mesmo desenho do Estoque). */
function ViewSwitch({ value, onChange }: { value: CostTableView; onChange: (view: CostTableView) => void }) {
  return (
    <div
      role="group"
      aria-label="Visão da tabela"
      data-tour="custos-visao"
      className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1"
    >
      {VIEWS.map(view => (
        <button
          key={view}
          type="button"
          aria-pressed={value === view}
          onClick={() => onChange(view)}
          className={`min-h-9 rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors ${value === view ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
        >
          {COST_VIEW_LABEL[view]}
        </button>
      ))}
    </div>
  );
}

/** A visão da tabela guardada no navegador (regra 8); a tela abre "Por pacote" até ler o que ficou guardado. */
function useCostView(): [CostTableView, (view: CostTableView) => void] {
  const [view, setView] = useState<CostTableView>('pacote');
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lido depois da montagem para o servidor e o navegador desenharem igual
      setView(parseCostView(window.localStorage.getItem(COST_VIEW_STORAGE_KEY)));
    } catch {
      // Navegador sem armazenamento (modo privado restrito): fica "Por pacote".
    }
  }, []);
  const choose = (next: CostTableView) => {
    setView(next);
    try {
      window.localStorage.setItem(COST_VIEW_STORAGE_KEY, next);
    } catch {
      // Sem armazenamento, a escolha vale só nesta visita.
    }
  };
  return [view, choose];
}

function Report({
  workId,
  data,
  today,
  weekly,
  view,
  onView,
}: {
  workId: string;
  data: CostControlData;
  today: string;
  weekly: string;
  view: CostTableView;
  onView: (view: CostTableView) => void;
}) {
  const { report } = data;
  const notices = costNotices(report);
  const note = indirectVarianceNote(report);
  return (
    <div className="space-y-5">
      {(notices.length > 0 || !data.siengeLinked) && (
        <div data-tour="custos-avisos" className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
          {!data.siengeLinked && (
            <Callout tone="warning" role="status">
              <strong>Obra sem ligação com o Sienge.</strong> A tela mostra a última leitura gravada; para ler de novo, o administrador liga
              a obra em{' '}
              <Link className="text-link" href={workPath(workId, 'configuracoes')}>
                Configurações da obra › Orçamento do Sienge
              </Link>
              .
            </Callout>
          )}
          {notices.map(notice => (
            <Callout key={notice.id} tone={notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}>
              <strong>{notice.title}</strong> {notice.text}{' '}
              <Link
                className="text-link"
                href={`${workPath(workId, 'longo-prazo')}?visao=${notice.id === 'ligacao' ? 'custos' : 'medicoes'}`}
              >
                {notice.id === 'ligacao' ? 'Abrir a visão Custos' : 'Abrir as Medições'}
              </Link>
            </Callout>
          ))}
        </div>
      )}

      <section
        aria-label="Resumo"
        data-tour="custos-resumo"
        className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr))]"
      >
        {summaryCards(report).map(card => (
          <StatCard
            key={card.label}
            label={card.label}
            // Valor numa linha só: no celular (dois cartões por linha) a fonte desce um passo em vez de quebrar "mi".
            value={<span className="whitespace-nowrap text-xl sm:text-2xl">{card.value}</span>}
            tone={CARD_TONE[card.valueTone]}
            hint={<span className={HINT_TONE[card.hintTone]}>{card.hint}</span>}
          />
        ))}
      </section>
      {note && <p className="-mt-2 text-xs leading-5 text-slate-500">{note}</p>}

      <ViewSwitch value={view} onChange={onView} />
      {view === 'orcamento' ? (
        <BudgetTable report={report} />
      ) : (
        <>
          <PackageTable workId={workId} report={report} />
          <IndirectSection report={report} today={today} />
          <BucketTables outside={report.outside} unlinked={report.unlinked} />
        </>
      )}
      <HistorySection history={data.history} nextReading={weekly} />
    </div>
  );
}

export function CostControlOverview({ workId }: { workId: string }) {
  // Do planejamento a tela só lê a obra, o perfil e o "hoje": abre pela base, sem esperar a carga completa
  // (22/12/2026). O relatório tem leitura própria (`useCostControl`).
  const context = usePlanningBase();
  const { state, reload, refresh } = useCostControl(workId);
  const { toast } = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // "printing" monta a folha no <body> e abre a impressão do navegador; volta a "idle" no afterprint.
  const [pdf, setPdf] = useState<'idle' | 'printing'>('idle');
  const [tableView, setTableView] = useCostView();
  // Relógio da tela: anda quando a hora da próxima leitura chega (o botão volta a valer sem recarregar) e a cada leitura.
  const [now, setNow] = useState(() => Date.now());

  const data = state.status === 'ready' ? state.data : undefined;
  const nextRefreshAt = data?.nextRefreshAt ?? null;
  useEffect(() => {
    if (!nextRefreshAt) return;
    const wait = Date.parse(nextRefreshAt) - Date.now();
    if (!(wait > 0)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(wait + 500, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [nextRefreshAt]);

  const ready = context.state === 'ready' ? context : undefined;
  const today = ready?.planning.today ?? new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
  const work = ready?.planning.data.works.find(w => w.id === workId);
  const actor = ready?.planning.data.users.find(u => u.id === ready.actorId);
  const fileName = `controle-de-custos-${work?.code ?? workId}-${today}`;

  useLayoutEffect(() => {
    if (pdf !== 'printing') return;
    const previous = document.title;
    // O título da aba vira o nome sugerido do PDF.
    document.title = fileName;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('.cc-print-root img'));
    const loaded = Promise.all(images.map(img => img.decode().catch(() => undefined)));
    const limit = new Promise<void>(resolve => (timer = setTimeout(resolve, PDF_IMAGES_TIMEOUT_MS)));
    void Promise.race([loaded, limit]).then(() => {
      if (!cancelled) window.print();
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.title = previous;
    };
  }, [pdf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Logos em cache desde a abertura; a folha sai do <body> quando a impressão termina.
    for (const src of COST_PRINT_LOGOS) new Image().src = src;
    const after = () => setPdf('idle');
    window.addEventListener('afterprint', after);
    return () => window.removeEventListener('afterprint', after);
  }, []);

  if (!ready) return <LoadState error={context.state === 'error'} />;
  if (!work || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;

  const release = refreshReleaseLabel(nextRefreshAt, now, today);
  const weekly = weeklyReadingLabel(new Date(now), today);
  const canRead = !!data?.siengeLinked && !!data.canRefresh;
  const hasReading = !!data?.report.hasReading;

  const runRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refresh();
      toast({ title: 'Sienge lido', description: 'Orçado, realizado e comprometido atualizados; a foto do dia foi gravada.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha na comunicação com o servidor.';
      const tooSoon = error instanceof CostRefreshError && !!error.nextRefreshAt;
      toast({
        title: tooSoon ? 'Leitura recente' : 'Não foi possível ler o Sienge',
        description: message,
        tone: tooSoon ? 'info' : 'danger',
      });
    } finally {
      setNow(Date.now());
      setRefreshing(false);
    }
  };
  const retry = () => {
    setRetrying(true);
    reload().finally(() => setRetrying(false));
  };
  const refreshTitle = !data?.siengeLinked
    ? 'Obra sem ligação com o Sienge'
    : !data.canRefresh
      ? 'Seu perfil permite apenas consulta.'
      : release
        ? `Nova leitura liberada ${release}`
        : 'Lê o orçamento e as parcelas do Sienge e grava a foto do dia (no máximo uma vez por hora)';
  const refreshButton = (
    <button
      type="button"
      className="button min-h-11"
      data-tour="custos-atualizar"
      disabled={refreshing || !canRead || !!release}
      title={refreshTitle}
      onClick={() => void runRefresh()}
    >
      <RefreshCw size={15} className={refreshing ? 'animate-spin' : undefined} aria-hidden />
      {refreshing ? 'Lendo o Sienge…' : 'Atualizar do Sienge'}
    </button>
  );

  const header = (
    <TabHeader
      workId={workId}
      section="custos"
      helpTitle="Como funciona: controle de custos"
      description="Orçado, realizado e tendência por pacote ou por linha do orçamento · dinheiro do Sienge, avanço das medições da Linha de Balanço"
      help={<CostHelp />}
    >
      {hasReading && (
        <>
          {refreshButton}
          <button
            type="button"
            className="button-ghost min-h-11"
            data-tour="custos-pdf"
            onClick={() => (pdf === 'printing' ? window.print() : setPdf('printing'))}
            title={
              tableView === 'orcamento'
                ? 'Resumo, linhas do orçamento (unidades, nível 1 e itens acima do orçado) e fotos semanais em PDF (A4 deitado)'
                : 'Resumo, pacotes, indiretos, blocos de fora e fotos semanais em PDF (A4 deitado)'
            }
          >
            <FileText size={15} aria-hidden />
            Gerar PDF
          </button>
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
            Não foi possível carregar o controle de custos. {state.message}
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
          O controle de custos está indisponível. {state.message}
        </Callout>
      </>
    );

  const view = state.data;

  if (!view.siengeLinked && !view.report.hasReading)
    return (
      <>
        {header}
        <div className="panel space-y-4 p-6" data-tour="custos-sem-ligacao">
          <Callout tone="warning" role="status">
            Esta obra ainda não está ligada a um empreendimento do Sienge. Sem a ligação não há orçado, realizado nem comprometido a
            mostrar.
          </Callout>
          <p className="text-sm leading-6 text-slate-600">
            O administrador liga a obra em <strong>Configurações da obra › Orçamento do Sienge</strong>. Depois disso, “Atualizar do Sienge”
            lê o orçamento e as parcelas do contas a pagar e monta esta tela.
          </p>
          <Link className="text-link text-sm" href={workPath(workId, 'configuracoes')}>
            Abrir Configurações da obra
          </Link>
        </div>
      </>
    );

  if (!view.report.hasReading)
    return (
      <>
        {header}
        <div className="panel space-y-4 p-6" data-tour="custos-sem-leitura">
          <p className="text-base font-semibold text-slate-900">Ainda não há leitura do Sienge nesta obra.</p>
          <p className="max-w-3xl text-sm leading-6 text-slate-600">
            “Atualizar do Sienge” lê o orçamento atual e as parcelas do contas a pagar da obra (o realizado e o comprometido), reparte o
            dinheiro pelos pacotes da Linha de Balanço pela ligação da visão Custos, compara com as medições e grava a foto do dia. A
            leitura leva alguns minutos e vale uma vez por hora; toda segunda às 7h o sistema lê sozinho (próxima: {weekly}).
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {refreshButton}
            {release && <span className="text-sm text-slate-500">Nova leitura liberada {release}.</span>}
            {!view.canRefresh && <span className="text-sm text-slate-500">Seu perfil permite apenas consulta.</span>}
          </div>
        </div>
      </>
    );

  const pdfSheet =
    pdf === 'printing' && typeof document !== 'undefined'
      ? createPortal(
          <CostControlPrint
            view={tableView}
            report={view.report}
            history={view.history}
            readAt={view.readAt}
            work={{ code: work.code, name: work.name }}
            today={today}
            printedAt={stamp(new Date())}
            printedBy={actor.name}
          />,
          document.body,
        )
      : null;

  return (
    <>
      {header}
      <p data-tour="custos-leitura" className="-mt-3 mb-5 text-[13px] leading-5 text-slate-500">
        {view.readAt ? `Lido do Sienge ${readLabel(view.readAt, today)}` : 'Sem leitura do Sienge'}
        {release ? ` · nova leitura liberada ${release}` : ''} · próxima leitura automática: {weekly}
        {!view.canRefresh ? ' · seu perfil só consulta' : ''}
      </p>
      <Report workId={workId} data={view} today={today} weekly={weekly} view={tableView} onView={setTableView} />
      {pdfSheet}
    </>
  );
}
