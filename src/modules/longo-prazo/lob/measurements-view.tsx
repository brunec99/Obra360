'use client';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Plus, RefreshCw } from 'lucide-react';
import { editableMeasurement, openMeasurement, type LobData, type LobMeasurement, type LocalDate } from '@/domain/lob';
import {
  formatIdp,
  IDP_CURRENT_HINT,
  IDP_CURRENT_LABEL,
  IDP_TONE_LABEL,
  idpTone,
  type IdpTone,
  lobPerformance,
  type LobPerformance,
  outsideIdpText,
  weightedProgress,
  weightingLabel,
} from '@/domain/lob-performance';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, LoadState } from '@/modules/planejamento/ui';
import { CHART } from '@/shared/palette';
import { formatDate, workPath } from '@/shared/format';
import { useLob } from './lob-api';
import { buildSheet, formatPercent, MeasurementSheet, Pill } from './measurement-sheet';
import type { LobExecute } from './measurement-photos';
import { idpReference, IdpWeightNote, noBaselineIdpText } from './lob-view';
import { LOB_PRINT_LOGOS } from './lob-print';
import { MeasurementPrint } from './measurement-print';
import { measurementReport } from './measurement-report';

/** Visão "Medições" da aba 1 (modelo de 04/11/2026, tela 4): à esquerda as rodadas da obra e o
 * avanço físico; à direita a medição selecionada (`MeasurementSheet`). Os dados vêm de `useLob`,
 * fora do snapshot do planejamento; o perfil e o "hoje" vêm do planejamento (`usePlanning`). */

/** Data civil de hoje no fuso do navegador, para quando o planejamento ainda não respondeu. */
const localToday = (): LocalDate => new Date().toLocaleDateString('en-CA');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Tempo máximo esperando as fotos do PDF antes de abrir a impressão assim mesmo. */
const PDF_IMAGES_TIMEOUT_MS = 20000;
const errorMessage = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);

/** Rodadas na ordem da lista: a aberta primeiro, depois as fechadas da mais nova à mais antiga. */
export function orderedRounds(measurements: LobMeasurement[]) {
  const open = measurements.filter(m => m.status === 'open');
  const closed = measurements.filter(m => m.status === 'closed').sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);
  return [...open, ...closed];
}

/** Linhas do CSV da medição: os blocos atuais na data mais os lançados em outras abas. O destino é a
 * planilha da obra: `;` como separador, vírgula decimal e BOM para o Excel em pt-BR ler os acentos. */
export function measurementCsv(data: LobData, measurement: LobMeasurement): (string | number)[][] {
  const sheet = buildSheet(data, measurement);
  const rows = [...sheet.current, ...sheet.future.filter(r => r.item), ...sheet.done.filter(r => r.item)];
  const header = [
    'Local',
    'Serviço',
    `Previsto até ${formatDate(measurement.date)} (%)`,
    'Anterior (%)',
    'Realizado acumulado (%)',
    'Desvio (pp)',
    'Motivo do atraso',
    'Observação',
    'Fotos',
  ];
  return [
    header,
    ...rows.map(r => [
      r.local.name,
      r.service.name,
      r.planned,
      r.previous,
      r.item ? r.item.value : '',
      r.item ? r.item.value - r.planned : '',
      r.item?.delayCause ?? '',
      r.item?.note ?? '',
      r.photos.length,
    ]),
  ];
}
function downloadCsv(fileName: string, rows: (string | number)[][]) {
  const text = rows
    .map(row =>
      row
        .map(cell =>
          typeof cell === 'number'
            ? cell.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 1 })
            : `"${cell.replace(/"/g, '""')}"`,
        )
        .join(';'),
    )
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

// ─── IDP por medição ────────────────────────────────────────────────────────────

const IDP_PILL_TONE: Record<IdpTone, 'ok' | 'warn' | 'late'> = { good: 'ok', warn: 'warn', bad: 'late' };
/** "21,2%": uma casa fixa, como no cartão do IDP da Linha de Balanço. */
const oneDecimal = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** Quadro "IDP por medição" (11/11/2026, modelo "IDP na Linha de Balanço"): uma linha por medição fechada,
 * da mais nova para a mais antiga, com real ÷ planejado e o IDP na cor da faixa (regra 10). O planejado
 * segue a regra 4 sem escolha (a referência, a do cadeado, ou a linha de base manual mais recente): o seletor
 * de linha de base é da visão Linha de Balanço. Lista compacta, para caber na coluna de 17rem.
 *
 * IDP sobre o previsto (12/12/2026): cada medição ganha uma linha secundária com o real ÷ o previsto pelo
 * cronograma atual na mesma data (`idpCurrent`), sem cor de faixa: a cor, a faixa e o número principal seguem
 * só o IDP da linha de base. Desde 22/12/2026 (regra do usuário) a obra sem linha de base manual não tem IDP: o
 * quadro fica vazio, com o motivo e o caminho para salvar uma. */
export function IdpSeries({
  performance,
  costsHref,
  readOnly,
  costsUnavailable,
}: {
  performance: LobPerformance;
  costsHref: string;
  readOnly: boolean;
  costsUnavailable: boolean;
}) {
  const points = [...performance.series].reverse();
  // Com IDP há sempre linha de base (22/12/2026): o segundo índice aparece onde o cronograma atual previa algo.
  const withCurrent = points.some(point => point.idpCurrent !== undefined);
  return (
    <section data-tour="longo-medicoes-idp" aria-labelledby="lob-idp-series" className="panel p-4">
      <p id="lob-idp-series" className="text-xs font-bold text-slate-700">
        IDP por medição
      </p>
      <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
        Real ÷ planejado {idpReference(performance)} · {weightingLabel(performance.weights.mode)}. A medição aberta não entra.
        {outsideIdpText(performance) ? ` ${outsideIdpText(performance)}.` : ''}
        {withCurrent && ` Abaixo de cada medição, o ${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}.`}
      </p>
      {/* O aviso do peso (regra 6): duração na obra sem orçamento, ou pacotes sem orçamento próprio no peso por custo. */}
      {performance.status !== 'no-baseline' && (performance.weights.fallback || performance.weights.missingServiceIds.length > 0) && (
        <p className="text-[11px] leading-4 text-slate-500">
          <IdpWeightNote performance={performance} costsHref={costsHref} readOnly={readOnly} costsUnavailable={costsUnavailable} />
        </p>
      )}
      {!points.length ? (
        <p className="mt-2 text-xs text-slate-500" data-testid="medicoes-idp-motivo">
          <b className="text-slate-700">—</b>{' '}
          {performance.status === 'no-blocks'
            ? 'sem blocos ainda'
            : performance.status === 'no-baseline'
              ? noBaselineIdpText(readOnly, true)
              : 'sem medição'}
        </p>
      ) : (
        <ol className="custom-scrollbar mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {points.map(point => {
            const tone = point.idp !== undefined ? idpTone(point.idp) : undefined;
            return (
              <li key={point.measurementId} className="py-1.5">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">Medição nº {point.number}</span>
                  {tone && point.idp !== undefined ? (
                    <Pill tone={IDP_PILL_TONE[tone]}>
                      {formatIdp(point.idp)} · {IDP_TONE_LABEL[tone]}
                    </Pill>
                  ) : (
                    <b className="text-sm text-slate-500">—</b>
                  )}
                </span>
                <span className="block text-[11px] text-slate-500 tabular-nums">
                  {formatDate(point.date)} ·{' '}
                  {point.idp !== undefined
                    ? `real ${oneDecimal(point.real)} ÷ plan. ${oneDecimal(point.planned)}`
                    : 'nada previsto até a data'}
                </span>
                {point.idpCurrent !== undefined && (
                  <span
                    className="block text-[11px] text-slate-500 tabular-nums"
                    data-testid="medicoes-idp-previsto"
                    title={`${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}`}
                  >
                    {IDP_CURRENT_LABEL} <b className="text-slate-700">{formatIdp(point.idpCurrent)}</b> ·{' '}
                    {IDP_TONE_LABEL[idpTone(point.idpCurrent)]}{' '}
                    <span className="whitespace-nowrap">· prev. {oneDecimal(point.current)}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// ─── Nova medição ───────────────────────────────────────────────────────────────

/** Pequeno `<dialog>` pedindo a data (padrão hoje, máximo hoje). O id da medição nasce aqui para a
 * tela já selecionar a rodada quando a resposta chegar. */
function NewMeasurementDialog({
  workId,
  today,
  lastClosed,
  onExecute,
  onCreated,
  onClose,
}: {
  workId: string;
  today: LocalDate;
  lastClosed?: LobMeasurement;
  onExecute: LobExecute;
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const submit = async () => {
    if (!date) return setError('Informe a data da medição.');
    setBusy(true);
    setError(undefined);
    const measurementId = crypto.randomUUID();
    try {
      await onExecute({ type: 'open_measurement', workId, measurementId, date });
      onCreated(measurementId);
      dialog.current?.close();
    } catch (cause) {
      setError(errorMessage(cause, 'Não foi possível abrir a medição.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="lob-new-measurement"
      className="m-auto w-[min(26rem,92vw)] rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <form
        className="p-5"
        onSubmit={event => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="eyebrow">Medições</p>
        <h2 id="lob-new-measurement" className="mt-1 text-base font-bold text-slate-900">
          Nova medição
        </h2>
        <label className="mt-4 block text-sm font-semibold text-slate-700">
          Data da medição
          <input
            type="date"
            className="field mt-1 tabular-nums"
            value={date}
            max={today}
            min={lastClosed?.date}
            required
            autoFocus
            onChange={event => setDate(event.target.value)}
          />
        </label>
        <p className="mt-1.5 text-xs text-slate-500">
          Retroativa permitida, futura não
          {lastClosed ? `; nem anterior à medição #${lastClosed.number} (${formatDate(lastClosed.date)})` : ''}. A data trava ao salvar a
          medição.
        </p>
        {error && (
          <div className="mt-3">
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="button-ghost" onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Abrindo…' : 'Abrir medição'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

// ─── Visão ──────────────────────────────────────────────────────────────────────

export function MeasurementsView({ workId }: { workId: string }) {
  const { state, reload, refresh, execute } = useLob(workId);
  const planning = usePlanning();
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // PDF da medição (10/12/2026): "preparing" relê a obra para renovar as URLs das fotos (valem 1 h);
  // "printing" monta a folha no <body>, espera as fotos e abre a impressão do navegador.
  const [pdf, setPdf] = useState<'idle' | 'preparing' | 'printing'>('idle');

  const ready = planning.state === 'ready' ? planning : undefined;
  const today = ready?.planning.today ?? localToday();
  const users = ready?.planning.data.users;
  const me = users?.find(u => u.id === ready?.actorId);
  const work = ready?.planning.data.works.find(w => w.id === workId);
  // Regra 26: consulta vê e não mede. Sem perfil carregado, a tela fica só leitura até ele chegar.
  const readOnly = !me || me.role === 'viewer';
  const authorName = useCallback((id: string) => users?.find(u => u.id === id)?.name ?? 'autor desconhecido', [users]);

  const help = (
    <HelpNote title="Como medir">
      <p>
        Cada <strong>medição</strong> é uma rodada com data: retroativa permitida, futura não, e a data trava ao salvar. A lista traz os
        blocos <strong>atuais</strong> (começaram até a data e abaixo de 100%), os <strong>futuros</strong> (até 12 meses) e os{' '}
        <strong>concluídos</strong>, agrupados por local, com busca.
      </p>
      <p>
        Lance o <strong>realizado acumulado</strong> em %, com os atalhos "= previsto" e "100%". Acumulado menor que a medição anterior é
        recusado. Cada valor é gravado ao sair do campo: o rascunho fica guardado até salvar a medição.
      </p>
      <p>
        <strong>Avançou o %? Tire ao menos uma foto</strong> (até 6 por bloco por medição). Sem foto do avanço, a medição não salva. Início
        real recebe a data da medição no primeiro avanço e término real ao chegar a 100%; os dois podem ser corrigidos à mão.
      </p>
      <p>
        Bloco atrasado pede o <strong>motivo</strong>, da mesma lista de causas do curto prazo, e aceita observação. "Salvar medição" fecha
        a rodada. <strong>Só a última medição pode ser corrigida ou excluída</strong>; as anteriores ficam só para consulta. Consulta vê
        medições e fotos e não mede; planejador, gestor e admin medem, no computador ou no celular com a câmera.
      </p>
      <p>
        O quadro <strong>IDP por medição</strong> divide o avanço real pelo planejado na data de cada medição salva, contra a linha de base
        de referência (a do cadeado; sem ela, a manual mais recente; obra sem linha de base manual fica sem IDP), no mesmo peso do avanço
        físico: pelo custo quando a obra tem orçamento apropriado aos pacotes (o pacote sem orçamento próprio pesa só a parte do indireto),
        senão pela duração. Cada medição mostra também o <strong>{IDP_CURRENT_LABEL}</strong>: o real dividido pelo previsto pelo cronograma
        atual na mesma data. A cor e a faixa seguem só o IDP da linha de base.
      </p>
    </HelpNote>
  );

  const data = state.status === 'ready' ? state.data : undefined;
  const rounds = data ? orderedRounds(data.measurements) : [];
  const editable = data ? editableMeasurement(data.measurements) : undefined;
  const open = data ? openMeasurement(data.measurements) : undefined;
  const selected = rounds.find(m => m.id === selectedId) ?? open ?? rounds[0];
  const lastClosed = data
    ? [...data.measurements]
        .filter(m => m.status === 'closed')
        .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number)
        .pop()
    : undefined;
  const hasBlocks = !!data?.activities.length;
  // IDP e peso da aba (11/11/2026, regra 7): o quadro do avanço físico e o do IDP usam o mesmo peso.
  // Memorizados: o IDP refaz o acumulado de cada medição fechada.
  const performance = useMemo(() => (data ? lobPerformance(data) : undefined), [data]);
  const weights = performance?.weights;
  // Esperado até hoje pela linha de base do IDP (01/12/2026), a manual mais recente (regra 4).
  const idpBaseline = useMemo(
    () => (data && performance?.baseline ? data.baselines.find(b => b.id === performance.baseline!.id) : undefined),
    [data, performance],
  );
  const progress = useMemo(
    () => (data && weights ? weightedProgress(data, today, weights, idpBaseline) : undefined),
    [data, today, weights, idpBaseline],
  );
  const newBlocked = readOnly
    ? 'Perfil de consulta: não mede.'
    : !hasBlocks
      ? 'Lance um fluxo antes de medir.'
      : open
        ? `A medição #${open.number} está em aberto. Salve ou exclua antes de abrir outra.`
        : undefined;

  // Só montado enquanto imprime: a conta refaz o IDP de cada medição, e fora do PDF não precisa existir.
  const report =
    pdf === 'printing' && data && selected
      ? measurementReport({ data, measurement: selected, work: work ? { name: work.name, code: work.code } : undefined, authorName })
      : undefined;
  const generatePdf = async () => {
    if (!data || !selected || pdf !== 'idle') return;
    setPdf('preparing');
    // Releitura silenciosa: se falhar, o PDF sai com o que a tela tem.
    await refresh().catch(() => undefined);
    setPdf('printing');
  };
  useLayoutEffect(() => {
    if (pdf !== 'printing' || !report) return;
    const previous = document.title;
    // O título da aba vira o nome sugerido do PDF.
    document.title = report.fileName;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('.mp-print-root img'));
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
  }, [pdf, report?.fileName]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Logos em cache desde a abertura; a folha sai do <body> quando a impressão termina.
    for (const src of LOB_PRINT_LOGOS) new Image().src = src;
    const after = () => setPdf(current => (current === 'printing' ? 'idle' : current));
    window.addEventListener('afterprint', after);
    return () => window.removeEventListener('afterprint', after);
  }, []);
  const pdfSheet =
    report && typeof document !== 'undefined'
      ? createPortal(
          <MeasurementPrint
            report={report}
            printedAt={`Gerado em ${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date())} às ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())}`}
            printedBy={me?.name}
          />,
          document.body,
        )
      : null;

  const exportCsv = () => {
    if (!data || !selected) return;
    downloadCsv(`medicao-${String(selected.number).padStart(2, '0')}-${selected.date}.csv`, measurementCsv(data, selected));
    toast({ title: `CSV da medição #${selected.number} gerado`, tone: 'info' });
  };

  const header = (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1">
          <h2 className="text-lg font-bold text-slate-900">Medições</h2>
          {help}
        </div>
        <p className="text-sm text-slate-500">
          Cada medição é uma rodada com data: lança o acumulado realizado de cada serviço em cada local, com foto do que avançou.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="button-ghost" disabled={!data || !selected} onClick={exportCsv} title="CSV da medição selecionada">
          <Download size={15} aria-hidden />
          Exportar CSV
        </button>
        <button
          data-tour="longo-medicoes-pdf"
          type="button"
          className="button-ghost"
          disabled={!data || !selected || pdf === 'preparing'}
          onClick={() => (pdf === 'printing' ? window.print() : generatePdf())}
          title={selected ? `Relatório da medição #${selected.number} em PDF: avanço, IDP, serviços e fotos` : 'Selecione uma medição'}
        >
          <FileText size={15} aria-hidden />
          {pdf === 'preparing' ? 'Preparando PDF…' : 'Gerar PDF'}
        </button>
        <button
          data-tour="longo-medicoes-nova"
          type="button"
          className="button"
          disabled={!data || !!newBlocked}
          title={newBlocked}
          onClick={() => setCreating(true)}
        >
          <Plus size={15} aria-hidden />
          Nova medição
        </button>
      </div>
    </div>
  );

  if (state.status === 'loading')
    return (
      <>
        {header}
        <LoadState rows={8} />
      </>
    );
  if (state.status === 'error')
    return (
      <>
        {header}
        <div className="panel p-6">
          <p role="alert" className="text-sm font-semibold text-slate-800">
            Não foi possível carregar as medições.
          </p>
          <p className="mt-1 text-sm text-slate-500">{state.message}</p>
          <button
            type="button"
            className="button-ghost mt-4"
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
  if (state.status === 'unavailable' || !data || !performance)
    return (
      <>
        {header}
        <Callout tone="warning" role="status">
          A Linha de Balanço ainda não foi ativada no banco: aplique a migração 0038.
        </Callout>
      </>
    );

  // Avanço físico da obra (regra 18), só com medições fechadas; desde 11/11/2026 no peso da aba (custo
  // quando a obra tem orçamento apropriado aos pacotes, senão duração, 22/12/2026), o mesmo do IDP.
  const physical = progress?.physical;
  const planned = progress?.planned;
  const costsHref = `${workPath(workId, 'longo-prazo')}?visao=custos`;
  const deviation = physical !== undefined && planned !== undefined ? physical - planned : undefined;

  return (
    <>
      {header}
      {!hasBlocks && (
        <div className="mb-4">
          <Callout tone="info" role="status">
            Não há blocos para medir.{' '}
            <Link className="text-link" href={workPath(workId, 'longo-prazo')}>
              Lance um fluxo na Linha de Balanço
            </Link>{' '}
            para a primeira medição.
          </Callout>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="space-y-3">
          <nav data-tour="longo-medicoes-rodadas" aria-label="Medições da obra" className="panel p-2">
            <p className="px-3 pt-1 pb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase">Rodadas</p>
            {rounds.length === 0 && <p className="px-3 pb-2 text-sm text-slate-500">Nenhuma medição ainda.</p>}
            <ul className="space-y-0.5">
              {rounds.map(m => {
                const items = data.items.filter(i => i.measurementId === m.id);
                const itemIds = new Set(items.map(i => i.id));
                const photos = data.photos.filter(p => itemIds.has(p.itemId)).length;
                const on = m.id === selected?.id;
                const canEdit = editable?.id === m.id && !readOnly;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-current={on ? 'true' : undefined}
                      onClick={() => setSelectedId(m.id)}
                      className={`block w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                        on ? 'border-primary-ring bg-primary-soft' : 'border-transparent hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900">
                        Medição #{m.number}
                        {m.status === 'open' ? (
                          <Pill tone="warn">em aberto</Pill>
                        ) : (
                          <span className="text-xs text-slate-600 tabular-nums">{formatDate(m.date)}</span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {m.status === 'open' && `${formatDate(m.date)} · `}
                        {plural(items.length, 'bloco', 'blocos')} · {plural(photos, 'foto', 'fotos')} · {authorName(m.createdBy)}
                        {m.status === 'closed' && ` · ${canEdit ? 'pode editar' : 'só leitura'}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="panel bg-slate-50 p-4">
            <p className="text-xs font-bold text-slate-700">Avanço físico da obra</p>
            <p className="mt-0.5 text-2xl font-bold text-slate-900 tabular-nums">
              {physical === undefined ? '—' : formatPercent(Math.round(physical * 10) / 10)}
            </p>
            <div
              className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"
              role="progressbar"
              aria-label="Avanço físico medido"
              aria-valuenow={physical === undefined ? 0 : Math.round(physical)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i className="absolute inset-y-0 left-0 rounded-full bg-slate-300" style={{ width: `${planned ?? 0}%` }} aria-hidden />
              <i
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${physical ?? 0}%`, background: CHART.executed }}
                aria-hidden
              />
            </div>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              {planned === undefined ? (
                'Sem blocos para prever.'
              ) : (
                <>
                  Previsto até hoje <b className="text-slate-700">{formatPercent(Math.round(planned * 10) / 10)}</b>
                  {deviation !== undefined && (
                    <>
                      {' · desvio '}
                      <b className={deviation < -0.05 ? 'text-danger' : deviation > 0.05 ? 'text-success' : 'text-slate-700'}>
                        {deviation > 0 ? '+' : deviation < 0 ? '−' : ''}
                        {Math.abs(deviation).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} pp
                      </b>
                    </>
                  )}
                </>
              )}
            </p>
            {progress?.baselinePlanned !== undefined && performance.baseline && (
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums" data-testid="medicoes-linha-de-base">
                Linha de base até hoje <b className="text-slate-700">{formatPercent(Math.round(progress.baselinePlanned * 10) / 10)}</b> (“
                {performance.baseline.name}”)
              </p>
            )}
            <p className="mt-0.5 text-[11px] text-slate-500">{weightingLabel(performance.weights.mode)}</p>
          </div>
          <IdpSeries
            performance={performance}
            costsHref={costsHref}
            readOnly={readOnly}
            costsUnavailable={state.status === 'ready' && state.costAccess === 'unavailable'}
          />
        </aside>

        {selected ? (
          <MeasurementSheet
            key={selected.id}
            workId={workId}
            data={data}
            measurement={selected}
            today={today}
            readOnly={readOnly}
            editable={editable?.id === selected.id && !readOnly}
            onExecute={execute}
            authorName={authorName}
          />
        ) : (
          <div className="panel flex flex-col items-start gap-3 p-6">
            <p className="text-sm font-semibold text-slate-800">Nenhuma medição ainda.</p>
            <p className="text-sm text-slate-500">
              A primeira medição lista os blocos que já começaram até a data escolhida. Lance o acumulado realizado de cada um, com foto do
              que avançou, e salve a rodada.
            </p>
            <button type="button" className="button" disabled={!!newBlocked} title={newBlocked} onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden />
              Nova medição
            </button>
          </div>
        )}
      </div>

      {creating && (
        <NewMeasurementDialog
          workId={workId}
          today={today}
          lastClosed={lastClosed}
          onExecute={execute}
          onCreated={id => {
            setSelectedId(id);
            toast({ title: 'Medição aberta', description: 'Lance o realizado de cada bloco e salve a medição ao terminar.', tone: 'info' });
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {pdfSheet}
    </>
  );
}
