import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_TOOL_SPEC, dailyDayText, dailyReport, type DailyRead } from '../src/application/use-cases/agent-daily-report';
import { dailyDayView, type DailyReportBrief } from '../src/domain/daily-reminder';
import type { ModuleReportEntry } from '../src/application/use-cases/agent-module-reports';

/** `consultar_diario` (20/12/2026, regra 10 do modelo "Responsáveis pelo Diário de Obra"): a Claudia geral diz quem é
 * responsável pelo diário e se o diário de hoje saiu, com as mesmas regras do lembrete das 10h e das 15h. Hoje =
 * terça-feira 27/10/2026; os 7 dias antes vão de terça 20/10 a segunda 26/10 (cinco dias de trabalho). Nomes fictícios. */

const TODAY = '2026-10-27';

const brief = (over: Partial<DailyReportBrief> & { date: string }): DailyReportBrief => ({
  status: 'draft',
  lastError: '',
  updatedAt: `${over.date}T12:00:00.000Z`,
  updatedByName: 'Ana Lima',
  sentAt: null,
  sentByName: '',
  siengeId: null,
  ...over,
});
const sent = (date: string, siengeId = 100): DailyReportBrief =>
  brief({ date, status: 'sent', sentAt: `${date}T13:05:00.000Z`, sentByName: 'Ana Lima', siengeId });

/** Os cinco dias de trabalho antes de hoje enviados: nada pendente. */
const pastWeekSent = () => ['2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-26'].map(date => sent(date));

const read = (over: Partial<DailyRead> = {}): DailyRead => ({
  siengeLinked: true,
  responsibles: [
    { name: 'Caio Souza', block: null },
    { name: 'Ana Lima', block: null },
  ],
  reports: pastWeekSent(),
  ...over,
});
const entry = (data: DailyRead, workName = 'Residencial Horizonte', workId = 'w1'): ModuleReportEntry<DailyRead> => ({
  workId,
  workName,
  data,
});
const lines = (text: string) => text.split('\n');

test('DAILY_TOOL_SPEC: consultar_diario só com `obra` (obra da tela ou "todas"), e diz que só lê', () => {
  assert.equal(DAILY_TOOL_SPEC.name, 'consultar_diario');
  assert.deepEqual(Object.keys(DAILY_TOOL_SPEC.input_schema.properties as object), ['obra']);
  assert.equal(DAILY_TOOL_SPEC.input_schema.additionalProperties, false);
  const description = DAILY_TOOL_SPEC.description;
  for (const piece of ['responsáveis', '10h e das 15h', 'Configurações da obra', 'HOJE', 'últimos 7 dias', 'Só lê', 'panorama_obras'])
    assert.ok(description.includes(piece), piece);
});

test('dailyDayText: as quatro situações do lembrete, com hora de Brasília, quem e o número no Sienge', () => {
  assert.equal(dailyDayText(dailyDayView(TODAY, sent(TODAY, 4321))), 'enviado ao Sienge às 10:05 por Ana Lima (nº 4321 no Sienge)');
  assert.equal(
    dailyDayText(dailyDayView(TODAY, brief({ date: TODAY, updatedByName: 'Caio Souza' }))),
    'rascunho salvo e ainda não enviado ao Sienge (última gravação às 09:00 por Caio Souza)',
  );
  assert.equal(
    dailyDayText(dailyDayView(TODAY, brief({ date: TODAY, lastError: 'Local inválido', updatedByName: '' }))),
    'envio recusado pelo Sienge (última gravação às 09:00): "Local inválido"',
  );
  assert.equal(dailyDayText(dailyDayView(TODAY, undefined)), 'não começado (nenhum diário de hoje no Obra 360)');
});

test('dailyReport de uma obra: hoje, responsáveis que recebem, calendário e nenhum dia pendente', () => {
  const out = dailyReport([entry(read({ reports: [...pastWeekSent(), sent(TODAY, 77)] }))], {}, TODAY);
  assert.deepEqual(lines(out), [
    'Diário de Obra (aba 3.4) em 27/10/2026:',
    '- Diário de hoje: enviado ao Sienge às 10:05 por Ana Lima (nº 77 no Sienge).',
    '- Responsáveis que recebem o lembrete das 10h e das 15h: Caio Souza e Ana Lima.',
    '- Dias do lembrete na obra: segunda a sexta, sem feriados marcados, pelo calendário da aba 1.1, menos os feriados nacionais. Hoje é dia de lembrete.',
    '- Nenhum dia de trabalho dos últimos 7 dias sem diário enviado.',
  ]);
});

test('dailyReport de uma obra: marcados que não recebem (com o motivo), sem responsável e dias pendentes', () => {
  const out = dailyReport(
    [
      entry(
        read({
          responsibles: [
            { name: 'Dora Melo', block: 'consulta' },
            { name: '  ', block: 'sem-obra' },
          ],
          // Sexta 23/10 só rascunho, quinta 22/10 recusado, segunda 26/10 sem diário; sábado e domingo não contam.
          reports: [
            sent('2026-10-20'),
            sent('2026-10-21'),
            brief({ date: '2026-10-22', lastError: 'Sem local' }),
            brief({ date: '2026-10-23' }),
            brief({ date: '2026-10-24' }),
          ],
        }),
      ),
    ],
    {},
    TODAY,
  );
  assert.deepEqual(lines(out), [
    'Diário de Obra (aba 3.4) em 27/10/2026:',
    '- Diário de hoje: não começado (nenhum diário de hoje no Obra 360).',
    '- Sem responsável: ninguém recebe o lembrete do diário. Marque um em Configurações da obra › "Responsáveis pelo Diário de Obra".',
    '- Marcados que não recebem o lembrete: Dora Melo (Não pode enviar o diário: perfil de consulta); Pessoa sem nome (Perdeu o acesso à obra: não recebe o lembrete).',
    '- Dias do lembrete na obra: segunda a sexta, sem feriados marcados, pelo calendário da aba 1.1, menos os feriados nacionais. Hoje é dia de lembrete.',
    '- Dias de trabalho dos últimos 7 dias sem diário enviado: 26/10 (não começado), 23/10 (rascunho não enviado), 22/10 (recusado pelo Sienge).',
  ]);
});

test('dailyReport de uma obra: sem ligação com o Sienge, inativa, lista indisponível e dia sem lembrete', () => {
  const unlinked = dailyReport([entry(read({ siengeLinked: false, responsibles: [], active: false }))], {}, TODAY);
  assert.ok(
    lines(unlinked).includes(
      '- Obra sem ligação com o Sienge: o envio do diário fica bloqueado e ninguém recebe o lembrete. O empreendimento do Sienge se liga em Configurações da obra (só o administrador).',
    ),
  );
  assert.ok(lines(unlinked).includes('- Obra inativa: fica fora do lembrete.'));
  assert.ok(lines(unlinked).includes('- Nenhum responsável marcado.'));

  // Banco sem a migração 0082: a lista não existe; o diário de hoje sai assim mesmo.
  const missingTable = dailyReport([entry(read({ responsibles: null }))], {}, TODAY);
  assert.ok(
    lines(missingTable).includes(
      '- Responsáveis pelo diário: a lista ainda não está disponível no sistema (o banco não recebeu a atualização dela).',
    ),
  );
  assert.ok(!missingTable.includes('Sem responsável'));

  // Segunda-feira 02/11/2026 é Finados; o sábado não é dia de trabalho no calendário padrão; a obra que trabalha de
  // segunda a sábado com 31/10 marcado sem trabalho também não tem lembrete.
  const holiday = dailyReport([entry(read())], {}, '2026-11-02');
  assert.ok(holiday.includes('Hoje não é dia de lembrete (feriado nacional (Finados)).'), holiday);
  const saturday = dailyReport([entry(read())], {}, '2026-10-31');
  assert.ok(saturday.includes('Hoje não é dia de lembrete (dia sem trabalho no calendário da obra).'), saturday);
  const marked = dailyReport([entry(read({ calendar: { weekdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-10-31'] } }))], {}, '2026-10-31');
  assert.ok(marked.includes('segunda a sábado, com 1 dia sem trabalho marcado'), marked);
  assert.ok(marked.includes('Hoje não é dia de lembrete (dia sem trabalho no calendário da obra).'), marked);
});

test('dailyReport de "todas": uma linha por obra e a conta de hoje entre as obras ativas ligadas ao Sienge', () => {
  const out = dailyReport(
    [
      entry(read({ reports: [...pastWeekSent(), sent(TODAY)] }), 'Residencial Horizonte', 'w1'),
      entry(read({ responsibles: [{ name: 'Dora Melo', block: 'sem-diario' }], reports: [sent('2026-10-26')] }), 'Mozine', 'w2'),
      entry(read({ siengeLinked: false, responsibles: [] }), 'Brizz Sul', 'w4'),
      entry(read({ responsibles: null }), 'Brizz Norte', 'w5'),
    ],
    {},
    TODAY,
  );
  assert.deepEqual(lines(out), [
    'Diário de Obra em 27/10/2026, 4 obras:',
    '- Residencial Horizonte: hoje enviado às 10:05; responsáveis: Caio Souza e Ana Lima.',
    '- Mozine: hoje não começado; sem responsável; 1 marcado não recebe; 4 dias de trabalho sem envio nos últimos 7 (23/10, 22/10, 21/10, 20/10).',
    '- Brizz Sul: hoje não começado; sem ligação com o Sienge (sem lembrete).',
    '- Brizz Norte: hoje não começado; responsáveis indisponíveis.',
    '',
    'Obras ativas ligadas ao Sienge: 3; diário de hoje enviado em 1. Sem responsável pelo lembrete: Mozine.',
  ]);
  assert.equal(dailyReport([], {}, TODAY), 'Nenhuma obra com o Diário de Obra.');
});
