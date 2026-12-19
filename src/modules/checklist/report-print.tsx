'use client';
import { useEffect, useRef, useState } from 'react';
import {
  ANSWER_LABEL,
  FREQUENCY_LABEL,
  formatChecklistDay,
  isSkippedRun,
  nonConformities,
  openNonConformities,
  type ChecklistRun,
  type ChecklistRunAnswer,
} from '@/domain/equipment-checklist';
import {
  CHECKLIST_REPORT_MAX_RUNS,
  reportRuns,
  reportSearchParams,
  type ChecklistReportFiles,
  type ChecklistReportOptions,
  type ChecklistReportResponse,
} from '@/domain/checklist-report';

/** Relatório em PDF do checklist de equipamentos (aba 4.2, 01/12/2026, pedido da equipe de SST para apresentar em
 * fiscalização). A4 retrato, no desenho do PDF da vistoria de segurança: a faixa com os logos, o período e os
 * filtros, os cartões de totais e, por equipamento, cada inspeção num bloco que não se parte entre folhas, com as
 * respostas, a tratativa do TST de cada não conformidade, as fotos e a assinatura do operador. As marcas "não se
 * aplica" entram como uma linha. Abre numa aba própria, fora do layout do sistema, e chama a impressão do navegador
 * ("Salvar como PDF") quando as fotos e as assinaturas terminam de carregar. Os dados vêm de
 * /api/checklist/relatorio, que confere o acesso e traz os arquivos em URLs assinadas. */

type Ready = Extract<ChecklistReportResponse, { available: true }>;
type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'unavailable' } | { status: 'ready'; data: Ready };

/** Fotos por inspeção (o limite da gravação também é 4). */
const MAX_PHOTOS = 4;
/** Tempo máximo esperando as fotos antes de abrir a impressão assim mesmo (o relatório pode ter centenas). */
const IMAGES_TIMEOUT_MS = 30000;
const NO_FILES: ChecklistReportFiles = { signatureUrl: null, photos: [] };

const nounCount = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const momentFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
/** "01/12/2026 14:03", no fuso da obra. */
function formatMoment(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : momentFormat.format(date).replace(',', '');
}

export function ChecklistReportPrint({ workId, options, invalid }: { workId: string; options?: ChecklistReportOptions; invalid?: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const root = useRef<HTMLDivElement>(null);
  const printed = useRef(false);
  const query = options ? reportSearchParams(options).toString() : null;

  useEffect(() => {
    if (query === null) return;
    let active = true;
    fetch(`/api/checklist/relatorio?workId=${encodeURIComponent(workId)}&${query}`, { cache: 'no-store' })
      .then(async res => {
        const body = (await res.json().catch(() => ({}))) as Partial<Ready> & { available?: boolean; error?: string };
        if (!active) return;
        if (!res.ok) setState({ status: 'error', message: body.error ?? 'Não foi possível carregar o relatório.' });
        else if (body.available !== true) setState({ status: 'unavailable' });
        else setState({ status: 'ready', data: body as Ready });
      })
      .catch(() => active && setState({ status: 'error', message: 'Falha na comunicação com o servidor.' }));
    return () => {
      active = false;
    };
  }, [workId, query]);

  const ready = state.status === 'ready' ? state.data : undefined;
  const period = options ? `${formatChecklistDay(options.from)} a ${formatChecklistDay(options.to)}` : '';
  const title = ready
    ? `Checklist de equipamentos ${ready.work?.code || ready.work?.name || ''} - ${period.replaceAll('/', '-')}`.replace(/\s+/g, ' ')
    : 'Checklist de equipamentos';

  // A impressão espera as fotos e as assinaturas (URLs assinadas, valem 1 h): imprimir antes sairia com quadros vazios.
  useEffect(() => {
    if (!ready || printed.current) return;
    printed.current = true;
    document.title = title;
    const images = [...(root.current?.querySelectorAll('img') ?? [])];
    const loaded = Promise.all(
      images.map(img =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>(resolve => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            }),
      ),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>(resolve => (timer = setTimeout(resolve, IMAGES_TIMEOUT_MS)));
    let cancelled = false;
    void Promise.race([loaded, limit]).then(() => {
      if (!cancelled) setTimeout(() => window.print(), 300);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, title]);

  if (invalid || !options) return <p className="p-6 text-sm text-danger">{invalid ?? 'Período do relatório não informado.'}</p>;
  if (state.status === 'loading') return <p className="p-6 text-sm text-slate-500">Preparando o relatório…</p>;
  if (state.status === 'error') return <p className="p-6 text-sm text-danger">{state.message}</p>;
  if (!ready) return <p className="p-6 text-sm text-slate-500">O checklist de equipamentos não está disponível nesta obra.</p>;

  const { groups, summary } = reportRuns(ready, options);
  const equipmentName = new Map(ready.equipment.map(e => [e.id, e.name]));
  const modelName = new Map(ready.models.map(m => [m.id, m.name]));
  const filters = [
    options.equipmentId && `equipamento ${equipmentName.get(options.equipmentId) ?? '(removido)'}`,
    options.modelId && `checklist ${modelName.get(options.modelId) ?? '(removido)'}`,
    options.onlyNc && 'só inspeções com não conformidade',
    !options.photos && 'sem fotos',
  ].filter(Boolean);
  const lastDay = groups.flatMap(g => g.runs).reduce((max, run) => (run.doneOn > max ? run.doneOn : max), '');
  const stats: { value: string; label: string }[] = [
    {
      value: summary.inspections.toLocaleString('pt-BR'),
      label: summary.inspections === 1 ? 'inspeção no período' : 'inspeções no período',
    },
    { value: summary.withNc.toLocaleString('pt-BR'), label: 'com não conformidade' },
    { value: summary.ncItems.toLocaleString('pt-BR'), label: summary.ncItems === 1 ? 'item não conforme' : 'itens não conformes' },
    {
      value: summary.ncItems ? `${summary.ncTreated.toLocaleString('pt-BR')} de ${summary.ncItems.toLocaleString('pt-BR')}` : '—',
      label: 'não conformidades com tratativa do TST',
    },
    ...(options.onlyNc ? [] : [{ value: summary.skipped.toLocaleString('pt-BR'), label: 'marcas “não se aplica”' }]),
    { value: summary.equipment.toLocaleString('pt-BR'), label: summary.equipment === 1 ? 'equipamento' : 'equipamentos' },
  ];
  const workName = ready.work?.name ?? '';

  return (
    <div className="ck-print" ref={root}>
      <style>{`
        @page { size: A4 portrait; margin: 10mm; }
        .ck-print { font-family: Arial, Helvetica, sans-serif; color: #0b0b0b; background: #fff; padding: 12px; max-width: 210mm; margin: 0 auto; }
        .ck-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
        .ck-toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; font-size: 13px; }
        .ck-band { display: flex; align-items: center; gap: 10px; background: #6d9eeb; padding: 6px 10px; }
        .ck-logos { display: inline-flex; align-items: center; gap: 8px; background: #fff; border-radius: 6px; padding: 3px 8px; }
        .ck-logos img { height: 20px; width: auto; display: block; }
        .ck-logos-sep { width: 1px; height: 18px; background: #cbd5e1; }
        .ck-title { flex: 1; margin: 0; text-align: center; font-size: 13px; font-weight: 700; }
        .ck-meta { text-align: right; font-size: 9px; line-height: 1.5; white-space: nowrap; }
        .ck-scope { margin: 8px 0 0; font-size: 9.5px; color: #52514e; }
        .ck-warning { margin: 8px 0 0; padding: 5px 8px; border: 1px solid #cc0000; border-radius: 4px; font-size: 9.5px; color: #cc0000; font-weight: 700; }
        .ck-stats { display: flex; gap: 6px; margin-top: 10px; }
        .ck-stat { flex: 1; min-width: 0; border: 1px solid #d6d5cf; border-radius: 6px; padding: 5px 8px; }
        .ck-stat b { display: block; font-size: 16px; font-variant-numeric: tabular-nums; }
        .ck-stat span { font-size: 8.5px; color: #52514e; }
        .ck-group { margin-top: 14px; }
        .ck-group-title { margin: 0 0 6px; background: #c9daf8; padding: 4px 6px; font-size: 11px; font-weight: 700; }
        .ck-group-title span { font-weight: 400; font-size: 9.5px; }
        .ck-keep, .ck-run, .ck-skip { break-inside: avoid; page-break-inside: avoid; }
        .ck-run { border: 1px solid #1f2937; border-radius: 4px; padding: 6px 7px; margin-bottom: 8px; }
        .ck-run-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 10px; }
        .ck-run-meta { margin: 3px 0 5px; font-size: 9px; color: #333; }
        .ck-muted { color: #52514e; }
        .ck-ok { color: #38761d; font-weight: 700; }
        .ck-nc { color: #cc0000; font-weight: 700; }
        .ck-treated { color: #1c4587; font-weight: 700; }
        .ck-status { font-size: 9px; white-space: nowrap; }
        .ck-print table.ck-items { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .ck-items thead { display: table-header-group; }
        .ck-items tr { break-inside: avoid; page-break-inside: avoid; }
        .ck-items th, .ck-items td { border: 1px solid #9ca3af; padding: 2px 4px; font-size: 8.5px; vertical-align: top; overflow-wrap: anywhere; text-align: left; }
        .ck-items th { background: #eef3fc; font-weight: 700; }
        .ck-center { text-align: center !important; }
        .ck-by { margin-top: 1px; font-size: 7.5px; color: #52514e; }
        .ck-note { margin: 4px 0 0; font-size: 9px; }
        .ck-photos { display: flex; flex-wrap: wrap; gap: 3mm; margin-top: 5px; }
        .ck-photos img { width: 42mm; height: 31.5mm; object-fit: contain; background: #f5f5f4; border: 1px solid #d6d5cf; border-radius: 2px; display: block; }
        .ck-sign { display: flex; align-items: center; gap: 8px; margin-top: 5px; font-size: 9px; }
        .ck-sign img { height: 16mm; width: auto; max-width: 60mm; border: 1px solid #d6d5cf; border-radius: 2px; background: #fff; display: block; }
        .ck-skip { margin-bottom: 6px; padding: 3px 7px; border: 1px dashed #9ca3af; border-radius: 4px; font-size: 9px; color: #333; }
        .ck-empty { margin-top: 12px; font-size: 12px; }
        @media print { .ck-toolbar { display: none; } .ck-print { padding: 0; max-width: none; } }
      `}</style>
      <div className="ck-toolbar">
        <button type="button" className="button" onClick={() => window.print()}>
          Imprimir / Salvar PDF
        </button>
        <span className="text-slate-500">
          No diálogo, escolha &quot;Salvar como PDF&quot; e o modo retrato. {nounCount(summary.inspections, 'inspeção', 'inspeções')}
          {summary.skipped ? `, ${nounCount(summary.skipped, 'marca', 'marcas')} de “não se aplica”` : ''}
          {options.photos ? ', com fotos' : ', sem fotos'}.
        </span>
      </div>

      <header className="ck-band">
        <span className="ck-logos">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-atr.png" alt="ATR Incorporadora" />
          <span className="ck-logos-sep" aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-takt.png" alt="Takt Engenharia" />
        </span>
        <h1 className="ck-title">CHECKLIST DE EQUIPAMENTOS{workName ? ` — ${workName.toUpperCase()}` : ''}</h1>
        <div className="ck-meta">
          Período: {period}
          <br />
          Gerado em {formatChecklistDay(ready.today)}
        </div>
      </header>
      <p className="ck-scope">Filtros: {filters.length ? filters.join(' · ') : 'todos os equipamentos e checklists'}</p>
      {ready.truncated && (
        <p className="ck-warning">
          Atenção: o período tem mais de {CHECKLIST_REPORT_MAX_RUNS.toLocaleString('pt-BR')} registros, e este PDF mostra só os{' '}
          {CHECKLIST_REPORT_MAX_RUNS.toLocaleString('pt-BR')} primeiros em ordem de data
          {lastDay ? ` (até ${formatChecklistDay(lastDay)})` : ''}. Diminua o período ou escolha um equipamento para ver o restante.
        </p>
      )}

      <div className="ck-stats">
        {stats.map(stat => (
          <div key={stat.label} className="ck-stat">
            <b>{stat.value}</b>
            <span>{stat.label}</span>
          </div>
        ))}
      </div>

      {groups.length === 0 && (
        <p className="ck-empty">
          {options.onlyNc
            ? 'Nenhuma inspeção com não conformidade no período, com esses filtros.'
            : 'Nenhuma inspeção no período, com esses filtros.'}
        </p>
      )}

      {groups.map(group => {
        const inspections = group.runs.filter(run => !isSkippedRun(run)).length;
        const skips = group.runs.length - inspections;
        const renderRun = (run: ChecklistRun) =>
          isSkippedRun(run) ? (
            <SkipRow key={run.id} run={run} authors={ready.authors} />
          ) : (
            <RunBlock key={run.id} run={run} files={ready.files[run.id] ?? NO_FILES} photos={options.photos} authors={ready.authors} />
          );
        const [first, ...rest] = group.runs;
        return (
          <section key={group.equipmentId} className="ck-group">
            {/* O título vai junto com o primeiro registro, para não ficar sozinho no pé da folha. */}
            <div className="ck-keep">
              <h2 className="ck-group-title">
                {group.equipment?.name ?? 'Equipamento removido'}{' '}
                <span>
                  {group.equipment?.equipmentType ? `· ${group.equipment.equipmentType} ` : ''}·{' '}
                  {nounCount(inspections, 'inspeção', 'inspeções')}
                  {skips ? ` · ${nounCount(skips, 'marca', 'marcas')} de “não se aplica”` : ''}
                  {group.equipment && !group.equipment.active ? ' · desativado' : ''}
                </span>
              </h2>
              {first && renderRun(first)}
            </div>
            {rest.map(renderRun)}
          </section>
        );
      })}
    </div>
  );
}

/** Situação da inspeção no cabeçalho do bloco: conforme, não conformidade sem tratativa ou já tratada. */
function RunStatus({ run }: { run: ChecklistRun }) {
  const nc = nonConformities(run);
  const untreated = openNonConformities(run);
  const plural = nc > 1 ? 's' : '';
  if (!nc) return <span className="ck-status ck-ok">Conforme</span>;
  if (untreated)
    return (
      <span className="ck-status ck-nc">
        {nc} não conforme{plural}, {untreated === nc ? 'sem tratativa' : `${untreated} sem tratativa`}
      </span>
    );
  return (
    <span className="ck-status ck-treated">
      {nc} não conforme{plural}, tratada{plural} pelo TST
    </span>
  );
}

function RunBlock({
  run,
  files,
  photos,
  authors,
}: {
  run: ChecklistRun;
  files: ChecklistReportFiles;
  photos: boolean;
  authors: Record<string, string>;
}) {
  const author = authors[run.createdBy];
  const shown = files.photos.slice(0, MAX_PHOTOS);
  const missingPhotos = run.photos.length - shown.length;
  return (
    <article className="ck-run">
      <header className="ck-run-head">
        <div>
          <b>{formatChecklistDay(run.doneOn)}</b> · <b>{run.modelName}</b>{' '}
          <span className="ck-muted">({FREQUENCY_LABEL[run.frequency]})</span>
          {run.location ? ` · Local: ${run.location}` : ''}
        </div>
        <RunStatus run={run} />
      </header>
      <p className="ck-run-meta">
        Preenchido {run.source === 'link' ? 'pelo QR, sem login' : author ? `pela tela, por ${author}` : 'pela tela'} · Responsável pelo
        preenchimento: <b>{run.operatorName || 'não informado'}</b> · Empresa: <b>{run.operatorCompany || 'não informada'}</b>
      </p>
      <table className="ck-items">
        <colgroup>
          <col style={{ width: '6%' }} />
          <col style={{ width: '33%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '20%' }} />
          <col style={{ width: '29%' }} />
        </colgroup>
        <thead>
          <tr>
            <th className="ck-center">Nº</th>
            <th>Item</th>
            <th>Resposta</th>
            <th>Observação</th>
            <th>Tratativa do TST</th>
          </tr>
        </thead>
        <tbody>
          {run.answers.map((answer, index) => (
            <tr key={answer.itemId}>
              <td className="ck-center">{index + 1}</td>
              <td>{answer.text}</td>
              <td className={answer.answer === 'nc' ? 'ck-nc' : answer.answer === 'na' ? 'ck-muted' : undefined}>
                {ANSWER_LABEL[answer.answer]}
              </td>
              <td>{answer.note}</td>
              <td>
                <Treatment answer={answer} authors={authors} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {run.note && (
        <p className="ck-note">
          <b>Observação geral:</b> {run.note}
        </p>
      )}
      {photos && run.photos.length > 0 && (
        <div className="ck-photos">
          {shown.map((photo, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket privado
            <img key={photo.id} src={photo.url} alt={`Foto ${i + 1} da inspeção de ${formatChecklistDay(run.doneOn)}`} />
          ))}
          {missingPhotos > 0 && (
            <span className="ck-muted" style={{ fontSize: '8.5px', alignSelf: 'center' }}>
              {missingPhotos === 1 ? '1 foto não pôde ser carregada' : `${missingPhotos} fotos não puderam ser carregadas`}
            </span>
          )}
        </div>
      )}
      <div className="ck-sign">
        {files.signatureUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket privado */}
            <img src={files.signatureUrl} alt={`Assinatura de ${run.operatorName || 'quem preencheu'}`} />
            <span>
              Assinado por <b>{run.operatorName || 'responsável não informado'}</b>
              {run.signedAt ? ` em ${formatMoment(run.signedAt)}` : ''}
            </span>
          </>
        ) : run.signaturePath ? (
          <span className="ck-muted">
            Assinatura registrada{run.signedAt ? ` em ${formatMoment(run.signedAt)}` : ''}, mas o arquivo não pôde ser carregado.
          </span>
        ) : (
          <span className="ck-muted">Sem assinatura.</span>
        )}
      </div>
    </article>
  );
}

/** A tratativa do TST de um item não conforme: o texto, quem escreveu e quando; sem ela, "sem tratativa" em vermelho. */
function Treatment({ answer, authors }: { answer: ChecklistRunAnswer; authors: Record<string, string> }) {
  if (answer.answer !== 'nc') return null;
  if (!answer.treatment) return <span className="ck-nc">sem tratativa</span>;
  const who = answer.treatment.byName || authors[answer.treatment.by] || 'TST';
  const when = formatMoment(answer.treatment.at);
  return (
    <>
      {answer.treatment.text}
      <div className="ck-by">
        por {who}
        {when ? ` em ${when}` : ''}
      </div>
    </>
  );
}

/** A marca "não se aplica" do período, numa linha: o dia, o checklist, o motivo e quem marcou. */
function SkipRow({ run, authors }: { run: ChecklistRun; authors: Record<string, string> }) {
  const who = run.source === 'app' ? authors[run.createdBy] : undefined;
  return (
    <div className="ck-skip">
      <b>{formatChecklistDay(run.doneOn)}</b> · {run.modelName} <span className="ck-muted">({FREQUENCY_LABEL[run.frequency]})</span> ·{' '}
      <b>Não se aplica:</b> {run.note || 'sem motivo informado'}
      {who ? <span className="ck-muted"> · marcado por {who}</span> : ''}
    </div>
  );
}
