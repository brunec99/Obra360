'use client';
import { useEffect, useRef, useState } from 'react';
import type { WeeklyCommitment } from '@/domain/entities';
import type { ClosingRankingResponse } from '@/domain/closing-ranking';
import { addDays, startOfWeek } from '@/domain/validation';
import type { WeatherResponse } from '@/domain/weather';
import { weekNumberFrom } from '@/domain/week-numbering';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { useWorkSettings } from '@/modules/configuracoes/work-settings';
import { compareText } from '@/modules/curto-prazo/sheet-view';
import { WeatherStrip } from '@/modules/curto-prazo/weather-strip';
import { PrintDashboard } from '@/modules/curto-prazo/print-dashboard';
import { useWorkLocals } from '@/modules/curto-prazo/use-work-locals';
import { NO_LOCAL, localKeyOf } from '@/modules/curto-prazo/commitment-local';
import { localCutLabel, printableRows, type PrintKind, type PrintOrder } from '@/modules/curto-prazo/print-options';
import { formatDate } from '@/shared/format';
import { FVS_NC_TAG, fromFvsNc } from '@/domain/fvs-ncs-week';

/** Os dois PDFs da semana no formato da planilha "Planejamento de curto prazo" da obra (exemplos do
 * usuário, 08/10/2026: "PCP-BLT - Semana 115" e "PCP-BLT - Resultados Semana 114"). A página abre numa
 * aba própria, fora do layout do sistema, e chama a impressão do navegador ("Salvar como PDF"); o
 * título da página vira o nome do arquivo. O cabeçalho fica no <thead> para repetir em cada folha. */
export type { PrintKind, PrintOrder };

const DAYS = [
  { day: 1, label: 'Seg.' },
  { day: 2, label: 'Ter.' },
  { day: 3, label: 'Qua.' },
  { day: 4, label: 'Qui.' },
  { day: 5, label: 'Sex.' },
  { day: 6, label: 'Sáb' },
] as const;
const dayMonth = (date: string) => formatDate(date).slice(0, 5);
/** Tempo de espera pela rota do clima; passou disso, o PDF sai com "indisponível" e imprime assim mesmo. */
const WEATHER_TIMEOUT_MS = 4000;
const WEATHER_UNAVAILABLE: WeatherResponse = { available: false, reason: 'indisponivel', message: 'Tempo indisponível no momento.' };
const isWeatherResponse = (value: unknown): value is WeatherResponse =>
  typeof value === 'object' && value !== null && typeof (value as { available?: unknown }).available === 'boolean';
/** O ranking lê as linhas de todas as obras; passou disso, o painel sai com o ranking indisponível. */
const RANKING_TIMEOUT_MS = 8000;
const RANKING_UNAVAILABLE: ClosingRankingResponse = { available: false, message: 'Ranking das obras indisponível no momento.' };
const isRankingResponse = (value: unknown): value is ClosingRankingResponse =>
  typeof value === 'object' &&
  value !== null &&
  ((value as { available?: unknown }).available === false || Array.isArray((value as { entries?: unknown }).entries));

export function PrintSheet({
  workId,
  week: requested,
  kind,
  order = 'empreiteiro',
  excluded = [],
  excludedLocals = [],
  dashboard = false,
}: {
  workId: string;
  week?: string;
  kind: PrintKind;
  order?: PrintOrder;
  /** Empreiteiros desmarcados na janela do PDF ('' = linhas sem empreiteiro). */
  excluded?: string[];
  /** Locais desmarcados na janela do PDF (05/11/2026): ids, e '' para as linhas sem local. */
  excludedLocals?: string[];
  /** Fechamento com o painel na primeira página (`print-dashboard.tsx`). */
  dashboard?: boolean;
}) {
  const context = usePlanning();
  const { state: settings, weekOneStart } = useWorkSettings(workId);
  const printed = useRef(false);
  // Os locais da obra (05/11/2026): os nomes da coluna Local e o recorte por local. A impressão espera por eles.
  const workLocals = useWorkLocals(workId);
  const ready = context.state === 'ready' && settings.status !== 'loading' && workLocals.status !== 'loading';
  const work = context.state === 'ready' ? context.planning.data.works.find(w => w.id === workId) : undefined;

  const today = context.state === 'ready' ? context.planning.today : '';
  const commitments = context.state === 'ready' ? context.planning.data.commitments.filter(c => c.workId === workId) : [];
  const teams = context.state === 'ready' ? context.planning.data.teams.filter(t => t.workId === workId) : [];
  const currentWeek = today ? startOfWeek(today) : '';
  const week = requested ? startOfWeek(requested) : currentWeek;
  // Mesma regra da planilha: a semana 1 vem das configurações; sem ela, a primeira semana com linha.
  const firstWeek =
    weekOneStart ?? startOfWeek(commitments.reduce((earliest, c) => (c.weekStart < earliest ? c.weekStart : earliest), today || week));
  const number = (start: string) => (start ? weekNumberFrom(firstWeek, start) : '');
  const teamOf = (row: WeeklyCommitment) => teams.find(t => t.id === row.teamId);
  const companyOf = (row: WeeklyCommitment) => row.supplier.trim() || teamOf(row)?.company || '';
  const marked = (row: WeeklyCommitment, day: number) => {
    const date = addDays(row.weekStart, day - 1);
    return row.startDate <= date && date <= row.endDate;
  };
  const locals = workLocals.locals.map(local => ({ id: local.id, name: local.name }));
  const knownLocals = new Set(locals.map(local => local.id));
  const localOf = (row: WeeklyCommitment) => localKeyOf(row.localId, knownLocals);
  // Sem a lista de locais, o recorte por local não tem como ser aplicado: a página avisa em vez de imprimir.
  const localsFailed = workLocals.status === 'error' && excludedLocals.length > 0;
  // Ordem da planilha de origem: as linhas de cada empresa juntas, e dentro dela pela data de início.
  const left = new Set(excluded);
  const byCompany = (a: WeeklyCommitment, b: WeeklyCommitment) => {
    const [x, y] = [companyOf(a), companyOf(b)];
    if ((x === '') !== (y === '')) return x === '' ? 1 : -1;
    return compareText(x, y);
  };
  const rows = printableRows(
    commitments.filter(c => c.weekStart === week),
    companyOf,
    localOf,
    excluded,
    excludedLocals,
  ).sort((a, b) =>
    order === 'inicio'
      ? a.startDate.localeCompare(b.startDate) ||
        byCompany(a, b) ||
        a.endDate.localeCompare(b.endDate) ||
        a.createdAt.localeCompare(b.createdAt)
      : byCompany(a, b) || a.startDate.localeCompare(b.startDate) || a.createdAt.localeCompare(b.createdAt),
  );
  const closing = kind === 'fechamento';
  const withPanel = closing && dashboard;
  // A coluna Local só entra quando alguma linha impressa tem local; o recorte vai no cabeçalho de cada folha.
  const printedLocals = rows.map(localOf);
  const showLocal = printedLocals.some(key => key !== NO_LOCAL);
  const localCut = localCutLabel(printedLocals, locals, excludedLocals);
  const title = work
    ? `PCP-${work.code || work.name} - ${closing ? 'Resultados ' : ''}Semana ${number(week)}`
    : 'Planejamento de curto prazo';

  // Tempo da semana (12/10/2026): buscado uma vez quando a semana é conhecida; a impressão espera a
  // resposta ou o limite de 4 s, nunca mais que isso. Qualquer falha vira "indisponível".
  const [weather, setWeather] = useState<WeatherResponse | 'pending'>('pending');
  const hasWork = Boolean(work);
  useEffect(() => {
    if (!ready || !hasWork || !week) return;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);
    let active = true;
    fetch(`/api/clima?workId=${encodeURIComponent(workId)}&semana=${week}`, { signal: controller.signal })
      .then((r): Promise<unknown> => (r.ok ? r.json() : Promise.resolve(WEATHER_UNAVAILABLE)))
      .then(r => (isWeatherResponse(r) ? r : WEATHER_UNAVAILABLE))
      .catch(() => WEATHER_UNAVAILABLE)
      .then(r => {
        clearTimeout(deadline);
        if (active) setWeather(r);
      });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(deadline);
    };
  }, [ready, hasWork, workId, week]);

  // Ranking das obras para o painel (30/10/2026): mesma espera do tempo, com limite próprio; qualquer
  // falha vira "indisponível" e o PDF sai assim mesmo.
  const [ranking, setRanking] = useState<ClosingRankingResponse | 'pending'>('pending');
  useEffect(() => {
    if (!withPanel || !ready || !hasWork || !week) return;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), RANKING_TIMEOUT_MS);
    let active = true;
    fetch(`/api/curto-prazo/ranking?semana=${week}&obra=${encodeURIComponent(workId)}`, { signal: controller.signal })
      .then((r): Promise<unknown> => (r.ok ? r.json() : Promise.resolve(RANKING_UNAVAILABLE)))
      .then(r => (isRankingResponse(r) ? r : RANKING_UNAVAILABLE))
      .catch(() => RANKING_UNAVAILABLE)
      .then(r => {
        clearTimeout(deadline);
        if (active) setRanking(r);
      });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(deadline);
    };
  }, [withPanel, ready, hasWork, workId, week]);

  useEffect(() => {
    if (!ready || !work || localsFailed || weather === 'pending' || (withPanel && ranking === 'pending') || printed.current) return;
    printed.current = true;
    document.title = title;
    // Um respiro para as fontes e o layout assentarem antes do diálogo de impressão.
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [ready, work, localsFailed, title, weather, withPanel, ranking]);

  if (context.state === 'error') return <p className="p-6 text-sm text-danger">{context.message}</p>;
  if (!ready) return <p className="p-6 text-sm text-slate-500">Preparando o PDF…</p>;
  if (!work) return <p className="p-6 text-sm text-slate-500">Obra não encontrada ou sem acesso.</p>;
  if (localsFailed)
    return (
      <p className="p-6 text-sm text-danger">
        Não foi possível carregar os locais da obra, e sem eles o recorte por local não pode ser aplicado. Feche esta aba e gere o PDF de
        novo.
      </p>
    );

  const columns = (closing ? 15 : 12) + (showLocal ? 1 : 0);
  // A coluna Local tira a largura da Atividade, que é a mais larga.
  const activityWidth = closing ? (showLocal ? 16 : 22) : showLocal ? 30 : 38;
  return (
    <div className="pcp-print">
      <style>{`
        @page { size: A4 landscape; margin: 7mm; }
        .pcp-print { font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff; padding: 12px; }
        .pcp-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .pcp-print table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .pcp-print thead { display: table-header-group; }
        .pcp-print tr { break-inside: avoid; page-break-inside: avoid; }
        .pcp-print td, .pcp-print th { border: 1px solid #1f2937; padding: 0 4px; font-size: ${closing ? '7.5px' : '9.5px'}; overflow: hidden; }
        .pcp-print tbody td { height: ${closing ? '19px' : '30px'}; }
        .pcp-band th { background: #6d9eeb; border-color: #6d9eeb; color: #111; }
        .pcp-sub th { background: #c9daf8; font-weight: 400; }
        .pcp-pill { display: inline-block; min-width: 70%; border-radius: 999px; background: #e5e7eb; padding: 1px 6px; text-align: center; }
        .pcp-x { background: #c9daf8; text-align: center; font-weight: 700; }
        .pcp-sim { background: #d9ead3; color: #38761d; }
        .pcp-nao { background: #f4cccc; color: #cc0000; }
        /* Selo da linha que veio de uma NC da FVS (10/12/2026): contorno preto e texto em negrito, legível em preto e branco. */
        .pcp-nc { display: inline-block; margin-right: 4px; padding: 0 3px; border: 1px solid #111; border-radius: 2px; font-size: 0.82em; font-weight: 700; line-height: 1.25; letter-spacing: .02em; white-space: nowrap; vertical-align: 1px; }
        .pcp-toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; font-size: 13px; }
        .pcp-logos { display: inline-flex; align-items: center; gap: 8px; background: #fff; border-radius: 6px; padding: 3px 8px; }
        .pcp-logos img { height: ${closing ? '16px' : '22px'}; width: auto; display: block; }
        .pcp-logos-sep { width: 1px; height: ${closing ? '14px' : '20px'}; background: #cbd5e1; }
        /* Faixa do tempo no fim do documento: mesma largura, bordas e corpo da tabela; não quebra entre folhas. */
        .pcp-weather { margin-top: 10px; break-inside: avoid; page-break-inside: avoid; }
        .pcp-weather-title { margin: 0 0 3px; font-size: ${closing ? '8px' : '9.5px'}; font-weight: 700; }
        .pcp-print .pcp-weather td { width: 16.666%; height: auto; padding: 3px 4px; vertical-align: top; line-height: 1.35; white-space: nowrap; }
        .pcp-weather-rain { background: #e8f0fe; }
        .pcp-weather-day { display: flex; justify-content: space-between; gap: 4px; }
        .pcp-weather-tag { font-size: 0.85em; color: #6b7280; }
        .pcp-weather-label { display: flex; align-items: center; gap: 3px; white-space: normal; }
        .pcp-weather-label svg { width: ${closing ? '11px' : '13px'}; height: ${closing ? '11px' : '13px'}; flex: none; }
        .pcp-weather-summary { margin: 4px 0 0; font-size: ${closing ? '8px' : '9.5px'}; font-weight: 600; }
        .pcp-weather-source, .pcp-weather-note { margin: 2px 0 0; font-size: ${closing ? '7.5px' : '9px'}; color: #6b7280; }
        .pcp-weather-note { margin-top: 10px; }
        @media print { .pcp-toolbar { display: none; } .pcp-print { padding: 0; } }
      `}</style>
      <div className="pcp-toolbar">
        <button type="button" className="button" onClick={() => window.print()}>
          Imprimir / Salvar PDF
        </button>
        <span className="text-slate-500">
          No diálogo, escolha &quot;Salvar como PDF&quot; e o modo paisagem. {rows.length} linha{rows.length === 1 ? '' : 's'},{' '}
          {order === 'inicio' ? 'por data de início' : 'por empreiteiro'}
          {left.size ? ` · fora do PDF: ${[...left].map(c => c || '(sem empreiteiro)').join(', ')}` : ''}
          {localCut ? ` · ${localCut}` : ''}
          {withPanel ? ' · com o painel na primeira página' : ''}.
        </span>
      </div>
      {withPanel && (
        <PrintDashboard
          work={work}
          week={week}
          currentWeek={currentWeek}
          label={start => weekNumberFrom(firstWeek, start)}
          commitments={commitments}
          teams={teams}
          ranking={ranking === 'pending' ? undefined : ranking}
          excluded={[...left]}
          localCut={localCut}
        />
      )}
      <table>
        <colgroup>
          <col style={{ width: '8%' }} />
          <col style={{ width: '4.5%' }} />
          <col style={{ width: '4.5%' }} />
          <col style={{ width: '4.5%' }} />
          <col style={{ width: `${activityWidth}%` }} />
          {showLocal && <col style={{ width: closing ? '6%' : '8%' }} />}
          <col style={{ width: closing ? '6.5%' : '9%' }} />
          {DAYS.map(d => (
            <col key={d.day} style={{ width: closing ? '2.5%' : '4%' }} />
          ))}
          {closing && (
            <>
              <col style={{ width: '5%' }} />
              <col style={{ width: '12.5%' }} />
              <col style={{ width: '17.5%' }} />
            </>
          )}
        </colgroup>
        <thead>
          <tr className="pcp-band">
            <th colSpan={4} style={{ textAlign: 'left', padding: '4px 8px' }}>
              {/* Os dois logos lado a lado no lugar do nome da obra (pedido da obra, 11/10/2026); o nome
                segue no título ao centro. Fundo branco porque a faixa é azul e os logos são escuros. */}
              <span className="pcp-logos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo-atr.png" alt="ATR Incorporadora" />
                <span className="pcp-logos-sep" aria-hidden />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo-takt.png" alt="Takt Engenharia" />
              </span>
            </th>
            <th colSpan={columns - 7} style={{ textAlign: 'center', fontSize: closing ? 12 : 15, padding: '6px 8px' }}>
              PLANEJAMENTO DE CURTO PRAZO {work.name.toUpperCase()}
              {/* O recorte por local (05/11/2026) repete em cada folha, com o cabeçalho. */}
              {localCut && <div style={{ fontSize: closing ? 8 : 10, fontWeight: 400, marginTop: 2 }}>{localCut}</div>}
            </th>
            <th colSpan={3} style={{ textAlign: 'right', fontSize: closing ? 8 : 10, padding: '4px 8px', lineHeight: 1.5 }}>
              Semana analisada:{' '}
              <span className="pcp-pill" style={{ minWidth: 0, background: '#fff' }}>
                {number(week)}
              </span>
              <br />
              Semana atual: {number(currentWeek)}
            </th>
          </tr>
          <tr className="pcp-sub">
            <th colSpan={showLocal ? 7 : 6} />
            {DAYS.map(d => (
              <th key={d.day} style={{ textAlign: 'center' }}>
                {dayMonth(addDays(week, d.day - 1))}
              </th>
            ))}
            {closing && <th colSpan={3} />}
          </tr>
          <tr>
            <th>Empreiteiro</th>
            <th>Semana</th>
            <th>Início</th>
            <th>Término</th>
            <th style={{ textAlign: 'left' }}>Atividade</th>
            {showLocal && <th>Local</th>}
            <th>Equipe</th>
            {DAYS.map(d => (
              <th key={d.day}>{d.label}</th>
            ))}
            {closing && (
              <>
                <th>Realizado</th>
                <th>Causas</th>
                <th>Justificativa</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id}>
              <td style={{ textAlign: 'center' }}>
                <span className="pcp-pill">{companyOf(row)}</span>
              </td>
              <td style={{ textAlign: 'center' }}>
                <span className="pcp-pill">{number(row.weekStart)}</span>
              </td>
              <td style={{ textAlign: 'center' }}>{dayMonth(row.startDate)}</td>
              <td style={{ textAlign: 'center' }}>{dayMonth(row.endDate)}</td>
              <td>
                {/* A linha que veio do painel "NCs da FVS" (`fvsNcId`) sai com o selo antes da atividade. */}
                {fromFvsNc(row) && <span className="pcp-nc">{FVS_NC_TAG}</span>}
                {row.name}
              </td>
              {showLocal && <td style={{ textAlign: 'center' }}>{workLocals.nameOf(row.localId)}</td>}
              <td style={{ textAlign: 'center' }}>{teamOf(row)?.name ?? ''}</td>
              {DAYS.map(d => (
                <td key={d.day} className={marked(row, d.day) ? 'pcp-x' : undefined}>
                  {marked(row, d.day) ? 'x' : ''}
                </td>
              ))}
              {closing && (
                <>
                  <td style={{ textAlign: 'center' }}>
                    {row.fulfilled !== undefined && (
                      <span className={`pcp-pill ${row.fulfilled ? 'pcp-sim' : 'pcp-nao'}`}>{row.fulfilled ? 'Sim' : 'Não'}</span>
                    )}
                  </td>
                  <td>
                    {row.cause && (
                      <span className="pcp-pill" style={{ textAlign: 'left' }}>
                        {row.cause}
                      </span>
                    )}
                  </td>
                  <td>{row.justification ?? ''}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p style={{ marginTop: 12, fontSize: 12 }}>Semana sem linhas no planejamento.</p>}
      {weather !== 'pending' && <WeatherStrip weather={weather} kind={kind} />}
    </div>
  );
}
