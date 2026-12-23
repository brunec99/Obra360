import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findManualSections,
  isManualScreen,
  MANUAL_MAX_CHARS,
  MANUAL_SECTIONS,
  manualIndex,
  manualSectionById,
  renderManual,
  SCREEN_LABEL,
} from '../src/modules/agente/manual';
import { MODULES } from '../src/application/module-access';
import { NON_FULFILLMENT_CAUSES } from '../src/domain/entities';
import { STOCK_ENTRY_NOTICE_PERMISSION, STOCK_ENTRY_STATUS_LABEL } from '../src/domain/stock-entry';
import { SUPPLY_SITUATION_LABELS } from '../src/domain/supply';
import { AGENT_TOOL_SPECS, runAgentTool, type ToolContext } from '../src/application/use-cases/agent-tools';
import { AGENT } from '../src/modules/agente/agent-identity';
import { screenBlock } from '../src/infrastructure/agent/chat';
import { TODAY, WEEK_ONE, WORK, fixture, longTermPlan } from './fixtures/agent-planning';

/** Manual do sistema para o agente (29/10/2026): o conteúdo é texto, então os testes conferem a forma
 * (ids, tamanhos, cobertura das telas, nada de nome de arquivo), a busca (id, acento, sinônimo) e a
 * ferramenta `consultar_manual`. */

const ctx = (): ToolContext => ({
  data: fixture(),
  workId: WORK,
  today: TODAY,
  actor: { id: 'u-planner', role: 'planner' },
  levels: ['longo', 'medio', 'curto'],
  weekOne: WEEK_ONE,
  longTermPlan,
  newId: () => 'prop-1',
});
const ids = MANUAL_SECTIONS.map(s => s.id);

test('toda seção tem id único em kebab-case, título, resumo curto, palavras-chave e texto de manual', () => {
  assert.ok(MANUAL_SECTIONS.length >= 30, `poucas seções: ${MANUAL_SECTIONS.length}`);
  assert.equal(new Set(ids).size, ids.length, 'ids repetidos');
  for (const section of MANUAL_SECTIONS) {
    assert.match(section.id, /^[a-z0-9]+(-[a-z0-9]+)+$/, `id fora do padrão: ${section.id}`);
    assert.ok(section.title.trim().length >= 8, `título curto: ${section.id}`);
    assert.ok(section.summary.trim().length >= 20 && section.summary.length <= 170, `resumo fora do tamanho: ${section.id}`);
    assert.ok(section.keywords.length >= 5, `poucas palavras-chave: ${section.id}`);
    for (const keyword of section.keywords)
      assert.equal(keyword, keyword.toLowerCase().trim(), `palavra-chave: ${section.id} "${keyword}"`);
    assert.ok(section.body.trim().length >= 400, `texto curto: ${section.id}`);
    assert.ok(section.body.trim().length <= 9000, `texto longo demais para uma consulta: ${section.id}`);
    assert.ok(isManualScreen(section.screen), `tela desconhecida: ${section.id} → ${section.screen}`);
  }
});

test('o texto é para quem usa a tela: sem caminhos de código, rotas de API nem nomes de tabela', () => {
  const leaks = MANUAL_SECTIONS.filter(s => /\bsrc\/|\.tsx?\b|\/api\/|supabase|\bcommit_planning\b|\bpage\.tsx\b/i.test(s.body));
  assert.deepEqual(
    leaks.map(s => s.id),
    [],
  );
});

test('toda tela do sistema tem ao menos uma seção do manual, e o índice lista todas', () => {
  // Permissão dentro de módulo (ex.: "Concluir apontamentos") não é tela: o manual a explica na tela do módulo.
  const screens = [...MODULES.filter(m => !m.permission).map(m => m.section), 'obras', 'configuracoes-gerais', 'geral', 'agente'];
  for (const screen of screens)
    assert.ok(
      MANUAL_SECTIONS.some(s => s.screen === screen),
      `tela sem manual: ${screen}`,
    );
  for (const screen of Object.keys(SCREEN_LABEL))
    assert.ok(
      MANUAL_SECTIONS.some(s => s.screen === screen),
      `rótulo sem seção: ${screen}`,
    );
  const index = manualIndex();
  for (const section of MANUAL_SECTIONS) assert.ok(index.includes(`- ${section.id}: `), `fora do índice: ${section.id}`);
  for (const label of Object.values(SCREEN_LABEL)) assert.ok(index.includes(label), `rótulo fora do índice: ${label}`);
  // O índice vai no prompt do sistema a cada pergunta (em cache): tem de continuar pequeno. O teto subiu de
  // 14000 para 14500 em 11/11/2026, com as abas 7 (Histograma) e 8 (Produtividade).
  // 14500 para 15000 em 12/11/2026: a tela do Quadro de Restrições (1.4) e o número antigo de cada aba nos resumos.
  // 15000 para 15500 em 12/11/2026 (tarde): a seção do resumo semanal por e-mail e os quadros novos dos dashboards.
  // 15500 para 16000 em 17/11/2026: a seção do local, da liberação e do aviso ao TST no checklist de equipamentos.
  // 16000 para 16500 em 23/11/2026: a seção da tratativa do TST e do "não se aplica" no checklist de equipamentos.
  // 16500 para 17000 em 24/11/2026: a tela do Diário de Obra (3.4), com cinco seções.
  // 17000 para 17500 em 25/11/2026: as seções do pacote (mover e editar) e do histórico da Linha de Balanço.
  // 17500 para 19000 em 30/11/2026: a tela do Estoque (3.5), com nove seções.
  // 19000 para 19500 em 01/12/2026: a seção dos pilares, do custo, do Diário e das listas completas do Dashboard geral.
  // 19500 para 20000 em 01/12/2026 (noite): a seção da tela do dia, do mensal de 30 dias, do embargo e do PDF no checklist.
  // 20000 para 20500 em 02/12/2026: a seção das Informações do projeto (data de início) no médio prazo.
  // 20500 para 21000 em 03/12/2026: as seções de atualizar pelo fluxo e de imprimir a Linha de Balanço.
  // 21000 para 21500 em 07/12/2026: as seções da entrada de nota e da visão Entradas do Estoque (3.5).
  // 21500 para 22000 em 09/12/2026: a tela da central de compras (aba Compras do Dashboard geral), com três seções.
  // 22000 para 22500 em 09/12/2026 (noite): a seção das NCs da FVS no curto prazo (1.3).
  // 22500 para 23000 em 11/12/2026: a seção do local das tarefas no médio prazo (1.2).
  // 23000 para 23500 em 12/12/2026: a seção do IDP sobre o previsto na Linha de Balanço.
  // 15/12/2026: a central de compras virou o cronograma de suprimentos (quatro seções, tela "compras") e entrou a seção
  // do quadro "Suprimentos da obra" da aba 0; coube nos 23500.
  // 23500 para 24000 em 16/12/2026: as seções de desfazer e refazer e de marcos e tipos de ligação da Linha de Balanço.
  // 24000 para 24500 em 19/12/2026: a tela do Controle de custos (2.1), no grupo novo 2 · Custo do menu.
  // 24500 para 25000 em 19/12/2026 (V1.40.1): a seção da visão "Por linha do orçamento" do Controle de custos.
  // 25000 para 25500 em 22/12/2026: a seção do menu do botão direito (V2.3.1), junto com as classes de usuário.
  assert.ok(index.length <= 25500, `índice grande demais: ${index.length} caracteres`);
});

test('busca pelo id exato e pelo id dentro da frase devolve só aquela seção', () => {
  for (const section of MANUAL_SECTIONS) {
    assert.deepEqual(findManualSections(section.id), [section], section.id);
    assert.equal(manualSectionById(section.id), section);
  }
  assert.deepEqual(findManualSections('me explica a seção geral-glossario por favor'), [manualSectionById('geral-glossario')]);
  assert.equal(manualSectionById('nao-existe'), undefined);
});

test('busca por palavras: cada seção é achada pela maioria das próprias palavras-chave', () => {
  // Palavras-chave genéricas ("o que é") podem levar a outra seção; a maioria tem de trazer a própria.
  for (const section of MANUAL_SECTIONS) {
    const hits = section.keywords.filter(keyword => findManualSections(`Como faço ${keyword}?`).includes(section));
    assert.ok(
      hits.length >= Math.ceil(section.keywords.length / 2),
      `${section.id}: só ${hits.length} de ${section.keywords.length} palavras-chave acham a seção`,
    );
  }
});

test('busca ignora acentos e maiúsculas e aceita variações da palavra', () => {
  assert.equal(findManualSections('GLOSSÁRIO')[0]?.id, 'geral-glossario');
  assert.equal(findManualSections('glossario')[0]?.id, 'geral-glossario');
  assert.ok(findManualSections('níveis de planejamento').some(s => s.id === 'geral-niveis-de-planejamento'));
  assert.ok(findManualSections('propostas aplicadas').some(s => s.id === 'agente-conversa-e-propostas'));
});

test('busca por perguntas reais acha a seção certa', () => {
  const first = (query: string) => findManualSections(query)[0]?.id;
  assert.equal(first('o que é takt?'), 'geral-glossario');
  assert.equal(first('O que significa PPC'), 'geral-glossario');
  assert.equal(first('como funciona o sistema'), 'geral-o-que-e-o-obra-360');
  assert.equal(first('quanto custa usar a Claudia? qual é o limite mensal de IA?'), 'agente-limites-e-custo');
  assert.equal(first('o que você sabe fazer?'), 'agente-o-que-faz');
  assert.equal(findManualSections('como aponto Não com causa na planilha da semana?')[0]?.screen, 'curto-prazo');
  assert.equal(findManualSections('como gero o PDF da terminalidade só de um pavimento')[0]?.screen, 'terminalidade');
  assert.equal(findManualSections('como entro no sistema com a conta Google')[0]?.screen, 'geral');
  assert.deepEqual(findManualSections('xyzzy plugh'), []);
  assert.deepEqual(findManualSections(''), []);
  assert.deepEqual(findManualSections('como faço isso?'), []);
  assert.ok(findManualSections('linha de base', 10).length <= 10);
});

test('renderManual junta as seções com título e id, e corta no limite com aviso', () => {
  const two = MANUAL_SECTIONS.slice(0, 2);
  const text = renderManual(two);
  for (const section of two) assert.ok(text.includes(`# ${section.title} (${section.id})`));
  const cut = renderManual(MANUAL_SECTIONS, 1200);
  assert.ok(cut.length <= 1200, `cortado em ${cut.length}`);
  assert.ok(cut.endsWith('Peça a seção específica pelo id para ler o resto.)'));
  // Três seções médias cabem no limite padrão sem corte na maioria dos casos; o limite existe para as grandes.
  assert.ok(MANUAL_MAX_CHARS >= 5000);
});

test('a ferramenta consultar_manual devolve a seção pelo id ou pelo tema e, sem casar, o índice como erro', () => {
  assert.ok(AGENT_TOOL_SPECS.some(spec => spec.name === 'consultar_manual'));
  const byId = runAgentTool('consultar_manual', { tema: 'geral-glossario' }, ctx());
  assert.equal(byId.error, undefined);
  assert.ok(byId.result.includes('(geral-glossario)') && byId.result.includes('Takt'));
  const byTopic = runAgentTool('consultar_manual', { tema: 'limite mensal de IA' }, ctx());
  assert.ok(byTopic.result.includes('agente-limites-e-custo'));
  const none = runAgentTool('consultar_manual', { tema: 'xyzzy' }, ctx());
  assert.equal(none.error, true);
  assert.ok(none.result.includes('- geral-glossario: '));
  const empty = runAgentTool('consultar_manual', {}, ctx());
  assert.equal(empty.error, true);
});

test('o manual do curto prazo lista todas as causas de não cumprimento, e o da assistente usa o nome dela', () => {
  const curto = MANUAL_SECTIONS.filter(s => s.screen === 'curto-prazo')
    .map(s => s.body)
    .join('\n');
  for (const cause of NON_FULFILLMENT_CAUSES) assert.ok(curto.includes(cause), `causa fora do manual: ${cause}`);
  const agente = MANUAL_SECTIONS.filter(s => s.screen === 'agente');
  assert.ok(agente.length >= 3);
  // O nome vem da constante: trocar `NEXT_PUBLIC_AGENT_NAME` troca o manual junto, sem "Claudia" escrito à mão.
  assert.ok(agente.some(s => s.body.includes(AGENT.name)));
  assert.ok(!agente.some(s => /Vagner/.test(s.body)));
});

test('o manual do estoque explica a entrada de nota: situações, aviso ao Suprimentos, permissão e o que fica fora', () => {
  const estoque = MANUAL_SECTIONS.filter(s => s.screen === 'estoque')
    .map(s => s.body)
    .join('\n');
  // As situações com o rótulo da tela (as que a visão "Entradas" mostra e a de recusa do Sienge).
  for (const status of ['launched', 'divergent', 'failed', 'refused'] as const)
    assert.ok(estoque.includes(STOCK_ENTRY_STATUS_LABEL[status]), `situação fora do manual: ${status}`);
  for (const piece of [
    '"Entrada de nota"',
    '"Salvar entrada"',
    '"Avisar o Suprimentos"',
    '44 números',
    'modelo 55',
    'R$ 0,01',
    'R$ 0,05',
    'Pipefy',
  ])
    assert.ok(estoque.includes(piece), `fora do manual do estoque: ${piece}`);
  // A permissão do e-mail, com o rótulo da grade de acessos, no estoque e nas Configurações.
  const notice = MODULES.find(m => m.section === STOCK_ENTRY_NOTICE_PERMISSION);
  assert.ok(notice?.permission);
  assert.ok(estoque.includes(notice.label));
  assert.ok(manualSectionById('configuracoes-usuarios-acessos')?.body.includes(notice.label));
  // O relatório semanal e a assistente sabem das entradas.
  assert.ok(manualSectionById('resumo-semanal-email')?.body.includes('"Entradas de nota"'));
  assert.ok(manualSectionById('agente-claudia-geral')?.body.includes('entradas de nota'));
  const first = (query: string) => findManualSections(query)[0]?.id;
  assert.equal(first('como dou entrada na nota fiscal pelo código de barras da DANFE?'), 'estoque-entrada-nota');
  assert.equal(first('o que significa falha no lançamento na visão entradas?'), 'estoque-entradas');
});

test('cronograma de suprimentos (15/12/2026): tela "compras" com quatro seções, no lugar da central de compras, e as telas vizinhas sabem dele', () => {
  const supply = MANUAL_SECTIONS.filter(s => s.screen === 'compras');
  assert.deepEqual(
    supply.map(s => s.id),
    ['suprimentos-visao-geral', 'suprimentos-tela', 'suprimentos-cadastros', 'suprimentos-linha-de-balanco'],
  );
  assert.ok(SCREEN_LABEL.compras.includes('Suprimentos') && SCREEN_LABEL.compras.includes('Dashboard geral'));
  const all = supply.map(s => s.body).join('\n');
  for (const piece of [
    'começar até',
    'dias úteis',
    'EQP',
    'Cotar junto',
    '60 dias',
    '"Registro da contratação"',
    'Faltam atividades do macrofluxo padrão',
    '"Ver o que falta"',
    '"Não se aplica nesta obra"',
    '"Atividade padrão"',
    'Configurações › Suprimentos',
    'Configurações › Macrofluxo padrão',
    'módulo **"Suprimentos"**',
    'Pacote de compra',
  ])
    assert.ok(all.includes(piece), `tela Suprimentos sem "${piece}"`);
  // Toda situação da contratação está explicada com o rótulo da tela.
  for (const label of Object.values(SUPPLY_SITUATION_LABELS)) assert.ok(all.includes(`**${label}**`), `situação fora do manual: ${label}`);
  // O que saiu com a central de 09/12 está dito como saído.
  assert.ok(all.includes('**não existem mais**'));
  // As telas vizinhas.
  const etiqueta = manualSectionById('restricoes-etiqueta-filtro')!.body;
  assert.ok(etiqueta.includes('**EQP**') && !etiqueta.includes('filtro **"Pacote"**'));
  assert.ok(manualSectionById('longo-prazo-bloco-linhas-restricoes-detalhes')!.body.includes('## Suprimentos na janela da tarefa'));
  assert.ok(manualSectionById('dashboard-geral-visao-geral')!.body.includes('**"Suprimentos"**'));
  assert.ok(manualSectionById('dashboard-geral-pdf')!.body.includes('**Suprimentos**'));
  assert.ok(manualSectionById('resumo-semanal-email')!.body.includes('**Suprimentos**'));
  assert.ok(manualSectionById('agente-claudia-geral')!.body.includes('**cronograma de suprimentos**'));
  assert.ok(manualSectionById('acesso-perfis-modulos')!.body.includes('**"Suprimentos"**'));
  assert.ok(
    manualSectionById('configuracoes-usuarios-acessos')!.body.includes('Suprimentos (desde 09/12/2026, com o nome Compras até 15/12)'),
  );
  // O quadro da aba 0 e a folha dele no PDF.
  assert.ok(manualSectionById('dashboard-suprimentos-da-obra')!.body.includes('**"Suprimentos da obra"**'));
  assert.ok(manualSectionById('dashboard-pdf')!.body.includes('"Suprimentos da obra"'));
  // A busca pelo tema cai na tela Suprimentos (e o quadro da aba 0, na aba 0).
  const first = (query: string) => findManualSections(query)[0];
  assert.equal(first('o que o suprimentos precisa contratar e até quando começar?')?.screen, 'compras');
  assert.equal(first('onde foi parar a central de compras?')?.screen, 'compras');
  assert.equal(first('como cadastro o macrofluxo padrão e os insumos?')?.id, 'suprimentos-cadastros');
  assert.equal(first('como registro a contratação de um insumo?')?.id, 'suprimentos-tela');
  assert.equal(first('por que a linha de balanço diz que faltam atividades do macrofluxo padrão?')?.id, 'suprimentos-linha-de-balanco');
  assert.equal(first('o quadro suprimentos da obra no dashboard da obra')?.id, 'dashboard-suprimentos-da-obra');
});

test('screenBlock descreve a tela conhecida e ignora a desconhecida', () => {
  assert.ok(screenBlock('curto-prazo')?.text.includes('Aba 1.3 · Cronograma de curto prazo'));
  assert.ok(screenBlock('vagoes')?.text.includes('Planejamento de vagão'));
  assert.ok(screenBlock('restricoes')?.text.includes('Aba 1.4 · Quadro de Restrições'));
  assert.equal(screenBlock('nao-existe'), undefined);
  assert.equal(screenBlock(undefined), undefined);
  assert.equal(isManualScreen('ifc'), true);
  assert.equal(isManualScreen('toString'), false);
  assert.equal(isManualScreen(42), false);
});
