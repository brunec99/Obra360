import test from 'node:test';
import assert from 'node:assert/strict';
import { renderedBytes, renderWeeklyReport } from '../src/domain/weekly-report-render';
import {
  WEEKLY_REPORT_BUDGET,
  type ReportCell,
  type ReportRoutineRow,
  type ReportSection,
  type WeeklyReport,
} from '../src/domain/weekly-report-types';
import { WEEKLY_SUMMARY_KIND, weeklyIdempotencyKey, type WeeklyCell, type WeeklyVerdict } from '../src/domain/weekly-summary';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';

// Relatório semanal por e-mail (01/12/2026): o desenho do modelo aprovado "Relatório semanal do Obra 360" (regra 13).

const DASHBOARD = 'https://planejamento-teste.aironlab.com.br/dashboard?escala=semana&periodo=2026-11-23';
const PDF = 'https://planejamento-teste.aironlab.com.br/dashboard/pdf?escala=semana&periodo=2026-11-23';

const v = (verdict: WeeklyVerdict, detail = ''): WeeklyCell => ({ verdict, detail });
const routine = (
  work: string,
  planning: WeeklyCell,
  headcount: WeeklyCell,
  production: WeeklyCell,
  diary: WeeklyCell,
): ReportRoutineRow => ({
  work,
  planning,
  headcount,
  production,
  diary,
  all: [planning, headcount, production, diary].every(cell => cell.verdict === 'c' || cell.verdict === 'u') && planning.verdict === 'c',
});
const c = (main: string, detail?: string, tone?: ReportCell['tone'], detailTone?: ReportCell['detailTone']): ReportCell => ({
  main,
  ...(detail ? { detail } : {}),
  ...(tone ? { tone } : {}),
  ...(detailTone ? { detailTone } : {}),
});
const D = '5 de 5 dias';
const E = '5 de 5 enviados';

/** O relatório do modelo aprovado: 10 obras e as quatro seções. */
export function sampleReport(): WeeklyReport {
  const sections: ReportSection[] = [
    {
      key: 'prazo',
      title: '1 · Prazo',
      note: 'fluxo na semana, retrato no sábado',
      columns: ['Curto prazo', 'Físico (Linha de Balanço)', 'Médio prazo', 'Restrições'],
      rows: [
        {
          work: 'Atmos',
          cells: [
            c('não apurou', '4 sem.: 63%'),
            c('−4,8 p.p.', '38,2% de 43,0% · IDP 0,89 · med. 27/11', 'warn'),
            c('6 atrasadas', '+5 d.u. contra a linha de base', 'bad'),
            c('3 vencidas', 'de 12 em aberto', 'bad'),
          ],
        },
        {
          work: 'Blentt',
          cells: [
            c('não apurou', '4 sem.: 84%'),
            c('+1,4 p.p.', '61,5% de 60,1% · IDP 1,02', 'ok'),
            c('1 atrasada', 'no prazo da linha de base'),
            c('0 vencidas', 'de 5'),
          ],
        },
        {
          work: 'Brizz',
          cells: [
            c('92%', '4 sem.: 88% · causa: Material'),
            c('−1,2 p.p.', '54,0% de 55,2% · IDP 0,97', 'warn'),
            c('0 atrasadas', '−1 d.u.'),
            c('1 vencida', 'de 4', 'bad'),
          ],
        },
        {
          work: 'Essenza',
          cells: [
            c('74%', '4 sem.: 77% · causa: Mão de obra', 'warn'),
            c('−2,6 p.p.', '72,3% de 74,9% · IDP 0,95', 'warn'),
            c('2 atrasadas', '+2 d.u.'),
            c('2 vencidas', 'de 9', 'bad'),
          ],
        },
        {
          work: 'Mozine',
          cells: [
            c('87%', '4 sem.: 85% · causa: Chuva'),
            c('+0,7 p.p.', '47,8% de 47,1% · IDP 1,01', 'ok'),
            c('—'),
            c('1 vencida', 'de 6', 'bad'),
          ],
        },
        {
          work: 'Nova Sede',
          cells: [c('79%', '4 sem.: 79% · causa: Clima', 'warn'), c('—', 'sem medição'), c('—'), c('0 vencidas', 'de 2')],
        },
        {
          work: 'SEPAT',
          cells: [
            c('64%', '4 sem.: 69% · causa: Projeto', 'bad'),
            c('—', 'sem medição'),
            c('3 atrasadas', '+4 d.u.', 'bad'),
            c('2 vencidas', 'de 7', 'bad'),
          ],
        },
        {
          work: 'Tauá',
          cells: [
            c('86%', '4 sem.: 82% · causa: Material'),
            c('+2,1 p.p.', '88,1% de 86,0% · IDP 1,04', 'ok'),
            c('0 atrasadas', 'no prazo'),
            c('0 vencidas', 'de 2'),
          ],
        },
      ],
      footnotes: [
        'Legalização: Atmos 7 de 12 marcos, previsão 3 d.u. depois da entrega; Brizz 10 de 11, no prazo.',
        'Sem dado de prazo: Bioma, Sonatta.',
      ],
    },
    {
      key: 'controles',
      title: '2 · Controles de obra',
      columns: ['Terminalidade', 'Histograma', 'Produtividade', 'Estoque'],
      rows: [
        {
          work: 'Atmos',
          cells: [
            c('58 em aberto', '12 resolvidas · 81% do total'),
            c('96 por dia', 'pico 104 · 71% empreiteiro'),
            c('64% medido', 'Alvenaria 9,4 m²/homem-dia'),
            c('14 saídas', '2 itens abaixo do mínimo', undefined, 'bad'),
          ],
        },
        {
          work: 'Blentt',
          cells: [
            c('121 em aberto', '30 resolvidas · 74%'),
            c('88 por dia', 'pico 93 · 80% empreiteiro'),
            c('58% medido', 'Reboco 21,0 m²/homem-dia'),
            c('—'),
          ],
        },
        {
          work: 'Brizz',
          cells: [
            c('22 em aberto', '8 resolvidas · 90%'),
            c('41 por dia', 'pico 45 · 66% empreiteiro'),
            c('71% medido', 'Contrapiso 18,2 m²/homem-dia'),
            c('6 saídas', 'nenhum abaixo do mínimo'),
          ],
        },
        {
          work: 'Essenza',
          cells: [
            c('64 em aberto', '9 resolvidas · 79%'),
            c('57 por dia', 'pico 61 · 75% empreiteiro'),
            c('49% medido', 'Pintura 32,5 m²/homem-dia', 'warn'),
            c('—'),
          ],
        },
        {
          work: 'Mozine',
          cells: [
            c('47 em aberto', '6 resolvidas · 88%'),
            c('62 por dia', 'pico 66 · 70% empreiteiro'),
            c('55% medido', '4 de 5 dias lançados'),
            c('3 saídas', 'nenhum abaixo do mínimo'),
          ],
        },
        { work: 'Nova Sede', cells: [c('—'), c('18 por dia', '4 de 5 dias lançados'), c('—'), c('—')] },
        { work: 'SEPAT', cells: [c('—'), c('21 por dia', 'pico 24 · 62% empreiteiro'), c('—'), c('—')] },
        {
          work: 'Tauá',
          cells: [
            c('4 em aberto', '2 resolvidas · 97%'),
            c('29 por dia', 'pico 31 · 58% empreiteiro'),
            c('62% medido', 'Revestimento 8,7 m²/homem-dia'),
            c('—'),
          ],
        },
      ],
      footnotes: ['Sem dado de controles: Bioma, Sonatta.'],
    },
    {
      key: 'sst',
      title: '3 · SST',
      columns: ['Segurança em aberto', 'Feitos / finalizados', 'Graves em aberto', 'Checklists'],
      rows: [
        {
          work: 'Atmos',
          cells: [
            c('9', '2 há mais de 7 dias', undefined, 'bad'),
            c('14 / 11'),
            c('1', 'Severa', 'bad'),
            c('18 inspeções', '1 com não conformidade', undefined, 'bad'),
          ],
        },
        {
          work: 'Blentt',
          cells: [c('11', '3 há mais de 7 dias', undefined, 'bad'), c('20 / 16'), c('0'), c('12 inspeções', 'sem não conformidade')],
        },
        { work: 'Brizz', cells: [c('4'), c('6 / 7'), c('0'), c('8 inspeções', '1 com não conformidade', undefined, 'bad')] },
        {
          work: 'Essenza',
          cells: [c('6', '1 há mais de 7 dias', undefined, 'bad'), c('9 / 5'), c('0'), c('10 inspeções', 'sem não conformidade')],
        },
        {
          work: 'Mozine',
          cells: [c('5'), c('8 / 8'), c('0'), c('9 inspeções', '1 com não conformidade · 1 pendente hoje', undefined, 'bad')],
        },
        { work: 'Tauá', cells: [c('3'), c('4 / 5'), c('0'), c('7 inspeções', 'sem não conformidade')] },
      ],
      footnotes: ['Sem apontamento nem checklist: Bioma, Nova Sede, SEPAT, Sonatta.'],
    },
    {
      key: 'uso',
      title: 'Uso do sistema',
      note: 'pessoas e horas na semana',
      columns: ['Pessoas', 'Horas', 'Mais usado'],
      rows: [
        { work: 'Atmos', cells: [c('9'), c('14 h'), c('Curto prazo, Linha de Balanço')] },
        { work: 'Blentt', cells: [c('7'), c('11 h'), c('Curto prazo, Terminalidade')] },
        { work: 'Mozine', cells: [c('6'), c('8 h'), c('Diário de obra, Histograma')] },
        { work: 'Essenza', cells: [c('5'), c('6 h'), c('Curto prazo, Histograma')] },
        { work: 'Brizz', cells: [c('4'), c('5 h'), c('Médio prazo, Curto prazo')] },
      ],
      footnotes: ['E mais 4 obras com menos de 5 h. Claudia: 42 perguntas, US$ 3,10 na semana (teto de US$ 20 por mês).'],
    },
  ];
  return {
    week: '2026-11-23',
    friday: '2026-11-27',
    saturday: '2026-11-28',
    subject: 'Relatório da semana 23/11 a 27/11: 2 de 10 obras cumpriram tudo · PPC 81%',
    sentence:
      'Na semana de 23/11 a 27/11, 2 de 10 obras cumpriram tudo. O PPC das 6 obras apuradas foi de 81%, acima dos 78% da semana anterior. Atmos e Blentt não apuraram a semana. O físico está atrás do planejado em 3 de 7 obras, e há 9 restrições vencidas e 6 apontamentos de segurança abertos há mais de 7 dias.',
    cards: [
      { label: 'Cumpriram tudo', value: '2 de 10', detail: 'planejamento e lançamentos', delta: { text: '▲ 1', good: true } },
      { label: 'PPC das obras', value: '81%', detail: '184 de 228 · 6 obras', delta: { text: '▲ 3 p.p.', good: true } },
      { label: 'Físico atrás', value: '3 de 7', detail: 'pior: Atmos, −4,8 p.p.' },
      { label: 'Restrições vencidas', value: '9', detail: 'de 47 em aberto', delta: { text: '▲ 2', good: false } },
      { label: 'Terminalidade', value: '312', detail: 'em aberto no sábado', delta: { text: '▼ 41', good: true } },
      { label: 'Segurança', value: '38', detail: 'em aberto · 6 há mais de 7 dias' },
      { label: 'Checklists', value: '3', detail: 'com não conformidade · de 64' },
      { label: 'Efetivo médio', value: '412', detail: 'pessoas por dia · pico 455 na qua' },
    ],
    routine: {
      rows: [
        routine('Brizz', v('c', 'PPC 92% · 22 de 24'), v('c', D), v('c', D), v('c', E)),
        routine('Tauá', v('c', 'PPC 86% · 12 de 14'), v('c', D), v('c', D), v('u')),
        routine('Mozine', v('c', 'PPC 87% · 78 de 90'), v('c', D), v('n', 'faltou sex'), v('c', E)),
        routine('Essenza', v('p', 'PPC 74% · 45 de 61'), v('c', D), v('c', D), v('n', 'faltou qua e qui')),
        routine('Nova Sede', v('p', 'PPC 79% · 11 de 14'), v('n', 'faltou seg'), v('u'), v('u')),
        routine('SEPAT', v('n', 'PPC 64% · 16 de 25'), v('c', D), v('z'), v('u')),
        routine('Atmos', v('a', '5 linhas sem Status'), v('c', D), v('c', D), v('c', E)),
        routine('Blentt', v('a', '3 linhas sem Status'), v('c', D), v('c', D), v('c', E)),
        routine('Bioma', v('s'), v('z'), v('u'), v('u')),
        routine('Sonatta', v('s'), v('u'), v('u'), v('u')),
      ],
      score: { ok: 2, of: 10 },
    },
    sections,
    attention: [
      'SEPAT: PPC de 64%; principal causa, Projeto (5 de 9 não cumpridos).',
      'Atmos e Blentt não apuraram a semana: 8 linhas sem Status no sábado às 08:00.',
      'Atmos: 4,8 p.p. atrás no físico (IDP 0,89) e 6 tarefas atrasadas no médio prazo.',
      '9 restrições vencidas; Atmos tem 3.',
      '6 apontamentos de segurança abertos há mais de 7 dias (Blentt 3, Atmos 2, Essenza 1); 1 grave em aberto no Atmos.',
      '3 checklists com não conformidade: Atmos, Brizz e Mozine.',
      'Diário de obra: Essenza não enviou na quarta e na quinta.',
      'Estoque: 2 itens do Atmos abaixo do mínimo.',
    ],
  };
}

/** 40 obras com nomes de 80 caracteres e detalhes longos em todas as células. */
function stressReport(): WeeklyReport {
  const base = sampleReport();
  const names = Array.from({ length: 40 }, (_, index) =>
    `Residencial ${String(index + 1).padStart(2, '0')} `.padEnd(80, 'Torre Alameda Jardim '),
  );
  const longDetail = (index: number) =>
    `detalhe comprido número ${index} com bastante texto para ocupar espaço na célula da tabela`.slice(0, 90);
  const verdicts: WeeklyVerdict[] = ['c', 'p', 'n', 'a', 's', 'z', 'u', 'i'];
  return {
    ...base,
    routine: {
      rows: names.map((work, index) => ({
        work,
        planning: v(verdicts[index % 8], longDetail(index)),
        headcount: v(verdicts[(index + 1) % 8], longDetail(index)),
        production: v(verdicts[(index + 2) % 8], longDetail(index)),
        diary: v(verdicts[(index + 3) % 8], longDetail(index)),
        all: false,
      })),
      score: { ok: 0, of: 40 },
    },
    sections: base.sections.map(section => ({
      ...section,
      rows: names.map((work, index) => ({
        work,
        cells: section.columns.map((_, column) =>
          c(`${index + column} atrasadas`, longDetail(index), 'bad', column % 2 ? 'warn' : undefined),
        ),
      })),
      footnotes: [`${section.title}: ${names.slice(0, 5).join(', ')}.`],
    })),
    attention: Array.from(
      { length: 8 },
      (_, index) => `${names[index]}: ponto de atenção ${index} com um texto longo que explica o problema da semana.`,
    ),
  };
}

test('desenha o modelo aprovado: moldura, saudação, cartões, quem cumpriu, seções, atenção, botões e rodapé', () => {
  const report = sampleReport();
  const email = renderWeeklyReport(report, { firstName: 'Bruno', dashboardLink: DASHBOARD, pdfLink: PDF });
  assert.equal(email.subject, report.subject);
  assert.ok(email.html.startsWith('<!doctype html>'));
  assert.match(email.html, /<html lang="pt-BR">/);
  assert.match(email.html, /<meta charset="utf-8">/);
  assert.match(email.html, /<meta name="color-scheme" content="light">/);
  assert.match(email.html, /max-width:680px/);
  assert.match(email.html, /Obra 360<span[^>]*>&nbsp;· Relatório semanal<\/span>/);
  assert.match(email.html, />Bom dia, Bruno\.</);
  assert.ok(email.html.includes(report.sentence));
  // Cartões: os oito, 4 por linha, com a seta verde ou vermelha.
  for (const card of report.cards) assert.ok(email.html.includes(`>${card.label}<`), card.label);
  assert.equal((email.html.match(/<td width="25%" valign="top"/g) ?? []).length, 8);
  assert.match(email.html, /<span style="color:#17602f">▲&nbsp;1<\/span> · planejamento e lançamentos/);
  assert.match(email.html, /<span style="color:#9c2525">▲&nbsp;2<\/span> · de 47 em aberto/);
  // Quem cumpriu a semana: selos com rótulo e detalhe.
  assert.match(email.html, />Quem cumpriu a semana</);
  assert.match(email.html, />Não usa não reprova</);
  for (const column of ['Planejamento', 'Histograma', 'Produtividade', 'Diário de obra']) assert.ok(email.html.includes(`>${column}</th>`));
  assert.match(
    email.html,
    /background:#e2f3e7;border:1px solid #b7dfc3">Cumpriu<\/b><br><span style="font-size:11.5px;color:#59738a">PPC 92% · 22 de 24</,
  );
  assert.match(email.html, /background:#fde9e9;border:1px solid #f2bcbc">Não&nbsp;cumpriu</);
  assert.match(email.html, /background:#ffffff;border:1px solid #dde6ed;font-weight:600">Não&nbsp;usa</);
  assert.match(email.html, /background:#eef2f5;border:1px solid #d3dde5">Sem&nbsp;programação</);
  // Seções: título, nota, número com cor e detalhe, notas de rodapé.
  for (const title of ['1 · Prazo', '2 · Controles de obra', '3 · SST', 'Uso do sistema'])
    assert.ok(email.html.includes(`>${title}<`), title);
  assert.match(email.html, />fluxo na semana, retrato no sábado</);
  assert.match(
    email.html,
    /<b style="color:#9c2525">6&nbsp;atrasadas<\/b><br><span style="font-size:11.5px;color:#59738a">\+5 d\.u\. contra a linha de base</,
  );
  assert.match(email.html, /<b style="color:#7a5200">−4,8&nbsp;p\.p\.<\/b>/);
  assert.match(email.html, /<b style="color:#17602f">\+1,4&nbsp;p\.p\.<\/b>/);
  assert.match(email.html, /<span style="font-size:11.5px;color:#9c2525">2 itens abaixo do mínimo</);
  assert.ok(
    email.html.includes(
      'Legalização: Atmos 7 de 12 marcos, previsão 3 d.u. depois da entrega; Brizz 10 de 11, no prazo. Sem dado de prazo: Bioma, Sonatta.',
    ),
  );
  // Uso: sem negrito, como no modelo.
  assert.match(email.html, /<td>Curto prazo, Linha de Balanço<\/td>/);
  // Atenção, botões e rodapés.
  assert.match(email.html, />O que mais pede atenção</);
  assert.equal((email.html.match(/<li /g) ?? []).length, 8);
  assert.ok(email.html.includes(`href="${DASHBOARD.replace(/&/g, '&amp;')}"`));
  assert.ok(email.html.includes(`href="${PDF.replace(/&/g, '&amp;')}"`));
  assert.match(email.html, />Abrir o Dashboard geral nesta semana<\/a>/);
  assert.match(email.html, />Abrir o PDF da semana<\/a>/);
  assert.ok(
    email.html.includes(
      'Relatório automático de sábado, semana de segunda 23/11 a sexta 27/11, com o que estava lançado até sábado às 08:00. Feriado nacional não conta como dia útil. d.u. = dias úteis; p.p. = pontos percentuais.',
    ),
  );
  assert.ok(email.html.includes('Obra 360 · ATR Incorporadora — mensagem automática, não responda.'));
  assert.doesNotMatch(email.html, /Resumido para caber/);
  assert.ok(renderedBytes(email) <= WEEKLY_REPORT_BUDGET, `${renderedBytes(email)} bytes`);
});

test('sem links, sem botões; sem nome, "Bom dia."; pedido pelo botão muda o rodapé', () => {
  const email = renderWeeklyReport(sampleReport(), { manual: true });
  assert.match(email.html, />Bom dia\.</);
  assert.doesNotMatch(email.html, /<a /);
  assert.doesNotMatch(email.html, /Abrir o/);
  assert.doesNotMatch(email.text, /Abrir o/);
  assert.match(
    email.html,
    /Relatório pedido pelo botão do Dashboard geral, semana de segunda 23\/11 a sexta 27\/11, com o que estava lançado na hora do pedido\./,
  );
  // Só um dos links: só aquele botão; link que não é https não entra.
  const one = renderWeeklyReport(sampleReport(), { dashboardLink: DASHBOARD, pdfLink: 'javascript:alert(1)' });
  assert.match(one.html, /Abrir o Dashboard geral nesta semana/);
  assert.doesNotMatch(one.html, /Abrir o PDF da semana|javascript:/);
});

test('escapa todo texto: nome de obra, nome da pessoa, frase e notas', () => {
  const report = sampleReport();
  report.routine.rows[0] = { ...report.routine.rows[0], work: '<script>alert("x")</script> & Cia' };
  report.sections[0].rows[0] = { ...report.sections[0].rows[0], work: '<img src=x onerror=alert(1)>' };
  report.sections[0].footnotes = ['Obra "A" <b>'];
  report.sentence = 'Frase com <i>tag</i>.';
  const email = renderWeeklyReport(report, { firstName: '<Bruno>' });
  assert.doesNotMatch(email.html, /<script|<img|<i>|<Bruno>/);
  assert.ok(email.html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Cia'));
  assert.ok(email.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(email.html.includes('Obra &quot;A&quot; &lt;b&gt;'));
  assert.ok(email.html.includes('Bom dia, &lt;Bruno&gt;.'));
  // O texto puro leva o nome como veio.
  assert.ok(email.text.includes('- <script>alert("x")</script> & Cia (cumpriu tudo): '));
});

test('a versão em texto tem as mesmas seções, uma linha por obra', () => {
  const email = renderWeeklyReport(sampleReport(), { firstName: 'Bruno', dashboardLink: DASHBOARD, pdfLink: PDF });
  const lines = email.text.split('\n');
  assert.equal(lines[0], 'Bom dia, Bruno.');
  for (const heading of [
    'NÚMEROS DA SEMANA',
    'QUEM CUMPRIU A SEMANA (não usa não reprova)',
    '1 · PRAZO (fluxo na semana, retrato no sábado)',
    '2 · CONTROLES DE OBRA',
    '3 · SST',
    'USO DO SISTEMA (pessoas e horas na semana)',
    'O QUE MAIS PEDE ATENÇÃO',
  ]) {
    assert.ok(lines.includes(heading), heading);
  }
  assert.ok(lines.includes('- Cumpriram tudo: 2 de 10 · ▲ 1 · planejamento e lançamentos'));
  assert.ok(
    lines.includes(
      '- Brizz (cumpriu tudo): Planejamento: Cumpriu (PPC 92% · 22 de 24); Histograma: Cumpriu (5 de 5 dias); Produtividade: Cumpriu (5 de 5 dias); Diário de obra: Cumpriu (5 de 5 enviados)',
    ),
  );
  assert.ok(
    lines.includes('- Sonatta: Planejamento: Sem programação; Histograma: Não usa; Produtividade: Não usa; Diário de obra: Não usa'),
  );
  assert.ok(
    lines.includes(
      '- Atmos: Curto prazo: não apurou (4 sem.: 63%); Físico (Linha de Balanço): −4,8 p.p. (38,2% de 43,0% · IDP 0,89 · med. 27/11); Médio prazo: 6 atrasadas (+5 d.u. contra a linha de base); Restrições: 3 vencidas (de 12 em aberto)',
    ),
  );
  assert.ok(lines.includes('Sem dado de prazo: Bioma, Sonatta.'));
  assert.ok(lines.includes('- Estoque: 2 itens do Atmos abaixo do mínimo.'));
  assert.ok(lines.includes(`Abrir o Dashboard geral nesta semana: ${DASHBOARD}`));
  assert.ok(lines.includes(`Abrir o PDF da semana: ${PDF}`));
  assert.equal(lines[lines.length - 1], 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.');
  assert.doesNotMatch(email.text, /<|&nbsp;|&amp;/);
});

test('relatório grande encolhe na ordem e cabe no teto', () => {
  const report = stressReport();
  const email = renderWeeklyReport(report, { firstName: 'Bruno', dashboardLink: DASHBOARD, pdfLink: PDF });
  assert.ok(renderedBytes(email) <= WEEKLY_REPORT_BUDGET, `${renderedBytes(email)} bytes`);
  assert.ok(email.html.startsWith('<!doctype html>'));
  // O que cabe no teto cabe nas checagens da fila do Obra 360 (`outbound_emails`, 11/12/2026).
  assert.equal(
    outboundEmailProblem({
      kind: WEEKLY_SUMMARY_KIND,
      toUserId: 'u-1',
      idempotencyKey: weeklyIdempotencyKey(report.week, 'u-1'),
      ...email,
    }),
    null,
  );
  // 1) sem uso; 2) sem os detalhes; 3) atenção com 3 pontos.
  assert.doesNotMatch(email.html, />Uso do sistema</);
  assert.doesNotMatch(email.text, /USO DO SISTEMA/);
  assert.doesNotMatch(email.html, /detalhe comprido/);
  assert.equal((email.html.match(/<li /g) ?? []).length, 3);
  assert.match(
    email.html,
    /Resumido para caber no e-mail: sem a seção de uso do sistema, sem as linhas de detalhe das tabelas, com 3 dos 8 pontos de atenção/,
  );
  assert.match(email.text, /Resumido para caber no e-mail:/);
  // O resto continua: seções, botões e rodapé.
  for (const title of ['Quem cumpriu a semana', '1 · Prazo', '2 · Controles de obra', '3 · SST', 'O que mais pede atenção'])
    assert.ok(email.html.includes(`>${title}<`));
  assert.match(email.html, /Abrir o Dashboard geral nesta semana/);
  assert.match(email.html, /mensagem automática, não responda\./);
});

test('os passos param no primeiro que cabe: um relatório só um pouco grande perde só o uso', () => {
  const report = sampleReport();
  const full = renderWeeklyReport(report, { firstName: 'Bruno', dashboardLink: DASHBOARD, pdfLink: PDF });
  // Engorda a seção de uso (linhas de ~300 bytes no HTML e no texto) até passar do teto só por ela.
  const usage = report.sections[3];
  const extra = WEEKLY_REPORT_BUDGET - renderedBytes(full) + 2000;
  usage.rows = [
    ...usage.rows,
    ...Array.from({ length: Math.ceil(extra / 200) }, (_, index) => ({
      work: `Obra extra ${index}`,
      cells: [c('3'), c('2 h'), c('Curto prazo, Linha de Balanço, Terminalidade')],
    })),
  ];
  assert.ok(
    renderedBytes(renderWeeklyReport({ ...report, sections: report.sections.filter(s => s.key !== 'uso') })) < WEEKLY_REPORT_BUDGET,
  );
  const email = renderWeeklyReport(report, { firstName: 'Bruno', dashboardLink: DASHBOARD, pdfLink: PDF });
  assert.ok(renderedBytes(email) <= WEEKLY_REPORT_BUDGET);
  assert.doesNotMatch(email.html, />Uso do sistema</);
  assert.match(email.html, /PPC 92% · 22 de 24/);
  assert.match(email.html, /\+5 d\.u\. contra a linha de base/);
  assert.equal((email.html.match(/<li /g) ?? []).length, 8);
  assert.match(email.html, /Resumido para caber no e-mail: sem a seção de uso do sistema\. O Dashboard geral tem tudo\./);
});
