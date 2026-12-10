import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlanningData, WeeklyCommitment } from '../src/domain/entities';
import type { ContractorLink } from '../src/domain/hub-contractors';
import type { FvsNc, FvsRead } from '../src/domain/fvs';
import { ncScheduleOf } from '../src/domain/fvs-ncs';
import {
  EMPTY_FVS_NC_TALLY,
  fvsNcPending,
  fvsNcPpc,
  fvsNcPpcText,
  fvsNcTally,
  fvsNcTallyText,
  hubLinkCount,
  hubLinkText,
  ncScheduleText,
  sumFvsNcTallies,
  sumHubLinkCounts,
  workWeekOne,
} from '../src/domain/fvs-ncs-week';
import { addDays } from '../src/domain/validation';
import { weekNumberFrom } from '../src/domain/week-numbering';
import { closingDashboard } from '../src/modules/curto-prazo/closing-dashboard';
import { referenceOf } from '../src/modules/dashboard/model';
import { resolvePeriod, type PeriodContext } from '../src/modules/dashboard/period';
import { buildShortTermPanel, fvsNcsLine } from '../src/modules/dashboard/short-term-panel';
import { aggregatePortfolio } from '../src/modules/dashboard/portfolio/aggregate';
import { extractRow } from '../src/modules/dashboard/portfolio/extract';
import { portfolioText } from '../src/modules/dashboard/portfolio/portfolio-text';
import { assemblePortfolioSources, HUB_LINKS_ERROR } from '../src/infrastructure/repositories/supabase/portfolio-sources';
import { fvsReport, type FvsNcPlanning } from '../src/application/use-cases/agent-fvs-report';
import { runGlobalTool, type AgentDataLoader, type GlobalToolContext } from '../src/application/use-cases/agent-global-tools';
import type { ToolContext } from '../src/application/use-cases/agent-tools';

/** Pendências C1 a C5 da etapa 1 das NCs da FVS (10/12/2026): as contas de NCs programadas a partir das linhas do curto
 * prazo, o PPC das NCs no fechamento, a linha da aba 0 e do Dashboard geral, a conta dos empreiteiros ligados ao Hub e
 * a marca "programada na semana N" da `consultar_fvs`. */

let seq = 0;
const line = (over: Partial<WeeklyCommitment> & { weekStart: string }): WeeklyCommitment => ({
  id: `c${++seq}`,
  workId: 'blt',
  name: 'Alvenaria',
  supplier: '',
  weekEnd: addDays(over.weekStart, 5),
  responsibleId: 'u',
  startDate: over.weekStart,
  endDate: over.weekStart,
  createdAt: '',
  updatedAt: '',
  ...over,
});

const W1 = '2026-11-23';
const W2 = '2026-11-30';
const W3 = '2026-12-07';
const rows: WeeklyCommitment[] = [
  // Semana W1: duas linhas comuns e uma NC com Não.
  line({ weekStart: W1, fulfilled: true }),
  line({ weekStart: W1, fulfilled: false, cause: 'Falta de Mão de Obra' }),
  line({ weekStart: W1, fulfilled: false, cause: 'Retrabalho', fvsNcId: 'nc-1' }),
  // Semana W2: a mesma NC levada de novo (Sim), outra NC com Sim e uma sem Status.
  line({ weekStart: W2, fulfilled: true, fvsNcId: 'nc-1' }),
  line({ weekStart: W2, fulfilled: true, fvsNcId: 'nc-2' }),
  line({ weekStart: W2, fvsNcId: 'nc-3' }),
  line({ weekStart: W2, fulfilled: true }),
  // Semana W3: uma NC ainda sem Status.
  line({ weekStart: W3, fvsNcId: 'nc-4' }),
];

test('fvsNcTally: só as linhas com fvsNcId, nas semanas pedidas; sem Status conta só em programadas', () => {
  assert.deepEqual(fvsNcTally(rows), { planned: 5, done: 2, missed: 1 });
  assert.deepEqual(fvsNcTally(rows, [W2]), { planned: 3, done: 2, missed: 0 });
  assert.deepEqual(fvsNcTally(rows, [W1, W3]), { planned: 2, done: 0, missed: 1 });
  assert.deepEqual(fvsNcTally(rows, []), EMPTY_FVS_NC_TALLY);
  assert.equal(fvsNcPending(fvsNcTally(rows, [W2])), 1);
  assert.deepEqual(
    sumFvsNcTallies([
      { planned: 3, done: 2, missed: 0 },
      { planned: 2, done: 0, missed: 1 },
    ]),
    { planned: 5, done: 2, missed: 1 },
  );
});

test('textos e PPC das NCs: "3 programadas · 2 Sim · 0 Não", "67% (2 de 3)", nada programado', () => {
  const week2 = fvsNcTally(rows, [W2]);
  assert.equal(fvsNcTallyText(week2), '3 programadas · 2 Sim · 0 Não');
  assert.equal(fvsNcTallyText({ planned: 1, done: 0, missed: 1 }), '1 programada · 0 Sim · 1 Não');
  assert.equal(fvsNcTallyText(EMPTY_FVS_NC_TALLY), 'nenhuma programada');
  assert.equal(Math.round(fvsNcPpc(week2)!), 67);
  assert.equal(fvsNcPpcText(week2), '67% (2 de 3)');
  assert.equal(fvsNcPpc(EMPTY_FVS_NC_TALLY), undefined);
  assert.equal(fvsNcPpcText(EMPTY_FVS_NC_TALLY), '—');
});

test('fechamento: a conta das NCs é da semana analisada e não muda o PPC da semana', () => {
  const work = { id: 'blt', name: 'Blentt', code: 'BLT' };
  const d = closingDashboard(rows, work, W2, undefined);
  assert.deepEqual(d.fvsNcs, { planned: 3, done: 2, missed: 0 });
  // PPC da semana W2 com as quatro linhas: 3 Sim de 4 (a NC sem Status fica no denominador).
  assert.deepEqual(d.current && [d.current.planned, d.current.fulfilled, d.current.pending], [4, 3, 1]);
  assert.deepEqual(closingDashboard(rows, work, W1, undefined).fvsNcs, { planned: 1, done: 0, missed: 1 });
});

test('aba 0: NCs da semana analisada na escala semanal e de todas as semanas do mês fora dela, no recorte', () => {
  const firstWeek = W1;
  const weekly = buildShortTermPanel(
    { commitments: rows, teams: [], work: { id: 'blt', name: 'Blentt', code: 'BLT' } },
    referenceOf(W2, W3, firstWeek),
    {
      week: W2,
    },
  )!;
  assert.deepEqual(weekly.fvsNcs, { planned: 3, done: 2, missed: 0 });
  assert.equal(fvsNcsLine(weekly), `NCs da FVS na semana ${weeklyNumber(W2)}: 3 programadas · 2 Sim · 0 Não`);

  const ctx: PeriodContext = { currentWeek: W3, since: W1, anchorWeek: W3 };
  const november = resolvePeriod({ scale: 'mes', key: '2026-11' }, ctx);
  const monthly = buildShortTermPanel(
    { commitments: rows, teams: [], work: { id: 'blt', name: 'Blentt', code: 'BLT' } },
    referenceOf(november.lastWeek, W3, firstWeek, november),
    { week: november.lastWeek },
  )!;
  // Novembro tem W1 e W2 (a semana pertence ao mês da segunda-feira).
  assert.deepEqual(monthly.fvsNcs, { planned: 4, done: 2, missed: 1 });
  assert.equal(fvsNcsLine(monthly), 'NCs da FVS do mês: 4 programadas · 2 Sim · 1 Não');

  // Recorte de empreiteiro: só as linhas da empresa escolhida.
  const cut = buildShortTermPanel(
    {
      commitments: [...rows, line({ weekStart: W2, supplier: 'Hidrotec', fulfilled: false, fvsNcId: 'nc-9' })],
      teams: [],
      work: { id: 'blt', name: 'Blentt', code: 'BLT' },
    },
    referenceOf(W2, W3, firstWeek),
    { week: W2, companies: new Set(['Hidrotec']) },
  )!;
  assert.deepEqual(cut.fvsNcs, { planned: 1, done: 0, missed: 1 });
});
const weeklyNumber = (weekStart: string) => weekNumberFrom(W1, weekStart);

// ─── Empreiteiros ligados ao Hub ────────────────────────────────────────────────

const link = (companyKey: string, hubId: string): ContractorLink => ({
  workId: 'blt',
  companyKey,
  company: companyKey,
  hubId,
  cnpj: null,
  hubName: hubId,
  linkedBy: null,
  linkedAt: '2026-12-10T12:00:00Z',
});

test('hubLinkCount: uma empresa por chave, sem mão de obra própria, ligação de empresa fora do cadastro não vale', () => {
  const companies = ['Hidrotec', 'HIDROTEC', 'Elétrica São José', 'ATR', 'Takt Engenharia', 'GMO', ''];
  const count = hubLinkCount(companies, [link('hidrotec', 'h1'), link('gmo', 'h2'), link('saiu do cadastro', 'h3')]);
  assert.deepEqual(count, { companies: 3, linked: 2 });
  assert.equal(hubLinkText(count), '2 de 3');
  assert.deepEqual(hubLinkCount([], []), { companies: 0, linked: 0 });
  assert.equal(hubLinkText({ companies: 0, linked: 0 }), 'nenhuma empresa no cadastro');
  assert.deepEqual(
    sumHubLinkCounts([
      { companies: 3, linked: 2 },
      { companies: 4, linked: 1 },
    ]),
    { companies: 7, linked: 3 },
  );
});

test('assemblePortfolioSources: a conta do Hub por obra, a falha de uma obra e a migração ausente', () => {
  const ready = assemblePortfolioSources(['o1', 'o2'], { kind: 'denied' }, new Map(), undefined, {
    kind: 'ready',
    byWork: new Map<string, { companies: number; linked: number } | 'error'>([
      ['o1', { companies: 5, linked: 3 }],
      ['o2', 'error'],
    ]),
  });
  assert.equal(ready.hubLinksAvailable, true);
  assert.deepEqual(ready.works[0].hubLinks, { companies: 5, linked: 3 });
  assert.equal(ready.works[1].hubLinks, undefined);
  assert.equal(ready.works[1].hubLinksError, HUB_LINKS_ERROR);

  const missing = assemblePortfolioSources(['o1'], { kind: 'denied' }, new Map(), undefined, { kind: 'unavailable' });
  assert.equal(missing.hubLinksAvailable, false);
  assert.equal(missing.works[0].hubLinks, undefined);
  assert.equal(missing.works[0].hubLinksError, undefined);

  // Chamada antiga, sem a leitura: nada do Hub na resposta.
  const legacy = assemblePortfolioSources(['o1'], { kind: 'denied' }, new Map());
  assert.equal('hubLinksAvailable' in legacy, false);
});

// ─── Dashboard geral ────────────────────────────────────────────────────────────

test('Dashboard geral: NCs do período por obra e somadas, empreiteiros ligados ao Hub, e o texto da Claudia', () => {
  const ctx: PeriodContext = { currentWeek: W3, since: W1, anchorWeek: W2 };
  const period = resolvePeriod({ scale: 'semana', key: W2 }, ctx);
  const ref = referenceOf(period.lastWeek, W3, W1, period);
  const work = (id: string, name: string, code: string) => ({ id, name, code });
  const blt = work('blt', 'Blentt', 'BLT');
  const moz = work('moz', 'Mozine', 'MZN');
  const mozRows = [
    line({ workId: 'moz', weekStart: W2, fulfilled: false, fvsNcId: 'nc-m1' }),
    line({ workId: 'moz', weekStart: W2, fulfilled: true }),
  ];
  const shortOf = (w: typeof blt, commitments: WeeklyCommitment[]) => {
    const data = buildShortTermPanel({ commitments, teams: [], work: w }, ref, { week: ref.week });
    return data ? ({ status: 'ready', data } as const) : ({ status: 'absent' } as const);
  };
  const absent = { status: 'absent' } as const;
  const rowOf = (w: typeof blt, commitments: WeeklyCommitment[], hubLinks?: { companies: number; linked: number }) =>
    extractRow(
      {
        work: w,
        firstWeek: W1,
        commitments,
        teams: [],
        short: shortOf(w, commitments),
        longTerm: absent,
        wagons: absent,
        medium: absent,
        terminality: absent,
        ...(hubLinks ? { hubLinks } : {}),
      },
      period,
    );
  const data = aggregatePortfolio({
    period,
    rows: [rowOf(blt, rows, { companies: 6, linked: 4 }), rowOf(moz, mozRows)],
    shown: new Set(['curto-prazo']),
  });
  const byId = new Map(data.rows.map(row => [row.work.id, row]));
  assert.deepEqual(byId.get('blt')!.short!.fvsNcs, { planned: 3, done: 2, missed: 0 });
  assert.deepEqual(byId.get('moz')!.short!.fvsNcs, { planned: 1, done: 0, missed: 1 });
  assert.deepEqual(byId.get('blt')!.hubLinks, { companies: 6, linked: 4 });
  assert.equal(byId.get('moz')!.hubLinks, undefined);
  assert.deepEqual(data.totals.short.fvsNcs, { planned: 4, done: 2, missed: 1 });
  assert.deepEqual(data.totals.hubLinks, { works: 1, companies: 6, linked: 4 });

  const text = portfolioText({ ...data, shown: ['curto-prazo'] });
  assert.ok(text.includes('NCs da FVS 3 programadas · 2 Sim · 0 Não'), text);
  assert.ok(text.includes('somando as obras: 4 programadas · 2 Sim · 1 Não.'), text);
  assert.ok(text.includes('Empreiteiros ligados ao Hub hoje'), text);
  assert.ok(text.includes('4 de 6 em 1 obra; BLT 4 de 6.'), text);
});

// ─── Claudia: "programada na semana N" ──────────────────────────────────────────

test('ncScheduleText e workWeekOne: uma semana, várias semanas, sem linha; semana 1 das configurações ou a primeira com linha', () => {
  const schedule = ncScheduleOf(rows);
  const number = (weekStart: string) => weekNumberFrom('2024-08-05', weekStart);
  assert.equal(ncScheduleText(schedule.get('nc-3'), number), `programada na semana ${number(W2)} (sem apontamento)`);
  assert.equal(ncScheduleText(schedule.get('nc-1'), number), `programada nas semanas ${number(W1)} (Não) e ${number(W2)} (Sim)`);
  assert.equal(ncScheduleText(schedule.get('nada'), number), '');
  assert.equal(workWeekOne(rows, '2024-08-07', W3), '2024-08-05');
  assert.equal(workWeekOne(rows, null, W3), W1);
  assert.equal(workWeekOne([], undefined, '2026-12-10'), W3);
});

const fvsWork = { id: 'f1', nome: 'Blentt', sigla: 'BLT', sienge_building_id: null, fase: 'em_obra', ativo: true };
const nc = (id: string, numero: number): FvsNc =>
  ({
    id,
    numero,
    descricao: `Descrição ${numero}`,
    severidade: 'media',
    status: 'aberta',
    tipo_encerramento: null,
    data_abertura: '2026-11-20',
    data_prazo: '2026-12-20',
    data_encerramento: null,
    local_id: null,
    ficha_id: null,
    empreiteiro_resolucao_id: null,
    origem: null,
  }) as unknown as FvsNc;
const ncRead: FvsRead = {
  status: 'ok',
  work: fvsWork,
  request: { foco: 'ncs' },
  readAt: '2026-12-10T13:00:00.000Z',
  ncs: [nc('nc-1', 1), nc('nc-3', 3), nc('nc-7', 7)],
  fichas: [],
  locais: [],
} as unknown as FvsRead;

test('consultar_fvs, foco ncs: cada NC programada diz a semana e o Status; sem a planilha, avisa', () => {
  const number = (weekStart: string) => weekNumberFrom(W1, weekStart);
  const planning: FvsNcPlanning = { status: 'ok', schedule: ncScheduleOf(rows), weekNumber: number };
  const entry = [{ workId: 'blt', workName: 'Blentt', data: ncRead }];
  const text = fvsReport(entry, { foco: 'ncs' }, '2026-12-10', planning);
  assert.ok(text.includes('Programação no curto prazo (1.3): 2 NCs da seleção têm linha na planilha da obra'), text);
  assert.ok(text.includes('1 Sim, 0 Não e 1 sem apontamento'), text);
  assert.ok(text.includes('| curto prazo, só as programadas):'), text);
  const lines = text.split('\n');
  assert.ok(lines.find(l => l.startsWith('- NC nº 1 '))!.endsWith(' | programada nas semanas 1 (Não) e 2 (Sim)'));
  assert.ok(lines.find(l => l.startsWith('- NC nº 3 '))!.endsWith(' | programada na semana 2 (sem apontamento)'));
  assert.ok(!lines.find(l => l.startsWith('- NC nº 7 '))!.includes('programada'));

  const unavailable = fvsReport(entry, { foco: 'ncs' }, '2026-12-10', { status: 'unavailable' });
  assert.ok(unavailable.includes('Programação no curto prazo (1.3): indisponível agora'), unavailable);
  assert.ok(!unavailable.includes('programada na semana'));
  // Sem a leitura da planilha (chamada antiga), nada sobre programação.
  assert.ok(!fvsReport(entry, { foco: 'ncs' }, '2026-12-10').includes('Programação no curto prazo'));
});

test('consultar_fvs pela despachante: lê as linhas da obra com a semana 1 das configurações; falha vira "indisponível"', async () => {
  const data = { commitments: rows.map(r => ({ ...r, workId: 'w1' })) } as unknown as PlanningData;
  const toolCtx = (weekOne?: string) => ({ data, workId: 'w1', weekOne }) as unknown as ToolContext;
  const unused = async () => {
    throw new Error('não usado');
  };
  const loaderOf = (workContext: AgentDataLoader['workContext']): AgentDataLoader => ({
    workContext,
    briefing: unused,
    planning: unused,
    terminality: unused,
    safety: unused,
    lob: unused,
    workSettings: unused,
    portfolio: unused,
    fvs: async () => ncRead,
  });
  const ctx = (loader: AgentDataLoader): GlobalToolContext => ({
    works: [{ id: 'w1', name: 'Blentt', code: 'BLT', active: true }],
    contextWorkId: 'w1',
    today: '2026-12-10',
    actor: { id: 'u-admin', role: 'admin' },
    loader,
    newId: () => 'g-1',
  });
  // Semana 1 em 05/08/2024: W1 é a semana 121.
  const ok = await runGlobalTool('consultar_fvs', { obra: 'BLT', foco: 'ncs' }, ctx(loaderOf(async () => toolCtx('2024-08-05'))));
  const n = (weekStart: string) => weekNumberFrom('2024-08-05', weekStart);
  assert.ok(ok.result.includes(`programada nas semanas ${n(W1)} (Não) e ${n(W2)} (Sim)`), ok.result);

  const failed = await runGlobalTool('consultar_fvs', { obra: 'BLT', foco: 'ncs' }, ctx(loaderOf(unused)));
  assert.equal(failed.error, undefined);
  assert.ok(failed.result.includes('Programação no curto prazo (1.3): indisponível agora'), failed.result);
});
