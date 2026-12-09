import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePendingCommand,
  pendingCommandTarget,
  pendingSourceOptions,
  planPendingCommand,
  resolvePendingSources,
  type PendingContext,
  type PendingMutation,
  type PendingSourceRows,
  type PendingSourceTask,
} from '../src/application/use-cases/pending-commands';
import {
  PENDING_LIMITS,
  PENDING_ORIGIN_LABELS,
  type PendingCard,
  type PendingCommand,
  type PendingData,
} from '../src/domain/pending-board';
import { pendingCardLink, pendingEmail } from '../src/infrastructure/email/takt-outbox';

const WORK = 'obra-1';
const ANA = 'u-ana';
const RAFA = 'u-rafa';
const BIA = 'u-bia';
const NOW = '2026-11-10T12:00:00.000Z';
const people = [
  { id: ANA, name: 'Ana Lima' },
  { id: BIA, name: 'Bia Souza' },
  { id: RAFA, name: 'Rafael Costa' },
];

// Um contador só para o arquivo: ids de contextos diferentes nunca se repetem.
let n = 0;
function context(over: Partial<PendingContext> = {}): PendingContext {
  return { actorId: ANA, now: NOW, today: '2026-11-10', newId: () => `new-${++n}`, admin: false, people, ...over };
}
const card = (id: string, over: Partial<PendingCard> = {}): PendingCard => ({
  id,
  workId: WORK,
  title: `Card ${id}`,
  status: 'todo',
  origin: 'manual',
  dueDate: '2026-11-20',
  leadTimeDays: 2,
  responsibleId: ANA,
  orderIndex: 1,
  createdBy: ANA,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...over,
});
const data = (over: Partial<PendingData> = {}): PendingData => ({ cards: [], checklists: [], items: [], messages: [], ...over });
const create = (over: Partial<Extract<PendingCommand, { type: 'create_card' }>> = {}): PendingCommand => ({
  type: 'create_card',
  workId: WORK,
  title: '  Comprar   esquadrias ',
  tag: 'mat',
  origin: 'manual',
  dueDate: '2026-11-27',
  leadTimeDays: 5,
  responsibleId: RAFA,
  ...over,
});
const refuses = (run: () => unknown, message: RegExp) => assert.throws(run, { message });
const touched = (m: PendingMutation) => [
  ...Object.values(m.insert).flat(),
  ...Object.values(m.update).flat(),
  ...Object.values(m.delete).flat(),
];

test('parse e alvo: tipo conhecido, obra no create e registro nos demais', () => {
  refuses(() => parsePendingCommand(null), /Comando inválido/);
  refuses(() => parsePendingCommand([]), /Comando inválido/);
  refuses(() => parsePendingCommand({ type: 'drop_table' }), /Comando desconhecido/);
  assert.deepEqual(pendingCommandTarget(create()), { workId: WORK });
  assert.deepEqual(pendingCommandTarget({ type: 'move_card', cardId: 'c1', status: 'doing' }), { table: 'cards', id: 'c1' });
  assert.deepEqual(pendingCommandTarget({ type: 'add_item', checklistId: 'k1', text: 'x' }), { table: 'checklists', id: 'k1' });
  assert.deepEqual(pendingCommandTarget({ type: 'update_item', itemId: 'i1', done: true }), { table: 'items', id: 'i1' });
  refuses(() => pendingCommandTarget({ type: 'delete_card', cardId: '' }), /Card não informado/);
});

test('create_card avulso: entra no fim de A fazer, registra a criação e avisa o responsável', () => {
  const current = data({ cards: [card('a', { orderIndex: 4 }), card('b', { status: 'doing', orderIndex: 9 })] });
  const m = planPendingCommand(current, create({ description: ' linha 1\nlinha 2 ' }), context());
  const [created] = m.insert.cards;
  assert.equal(m.workId, WORK);
  assert.equal(created.title, 'Comprar esquadrias');
  assert.equal(created.description, 'linha 1\nlinha 2');
  assert.equal(created.status, 'todo');
  assert.equal(created.orderIndex, 5);
  assert.equal(created.dueDate, '2026-11-27');
  assert.equal(created.createdBy, ANA);
  assert.equal(created.sourceId, undefined);
  assert.deepEqual(
    m.insert.messages.map(x => [x.kind, x.authorId, x.body, x.cardId]),
    [['system', ANA, 'criou a pendência', created.id]],
  );
  assert.deepEqual(
    m.notifications.map(n => [n.reason, n.userId, n.userName, n.authorName, n.responsibleName, n.dueDate, n.status]),
    [['atribuicao', RAFA, 'Rafael Costa', 'Ana Lima', 'Rafael Costa', '2026-11-27', 'todo']],
  );
  // Quem atribui a si mesmo não recebe e-mail.
  assert.deepEqual(planPendingCommand(current, create({ responsibleId: ANA }), context()).notifications, []);
});

test('etiqueta: obrigatória no create_card, uma das cinco; ligada a tarefa ou serviço também', () => {
  assert.equal(planPendingCommand(data(), create(), context()).insert.cards[0].tag, 'mat');
  for (const tag of ['mo', 'sst', 'metodo'] as const)
    assert.equal(planPendingCommand(data(), create({ tag }), context()).insert.cards[0].tag, tag);
  for (const tag of [undefined, '', 'MAT', 'material', null])
    refuses(() => planPendingCommand(data(), create({ tag: tag as never }), context()), /Escolha a etiqueta: MAT, EQP, MO, SST ou Método/);
  const linked = planPendingCommand(
    data(),
    create({ origin: 'medio_prazo', sourceId: 't1', tag: 'sst' }),
    context({ source: { start: '2026-11-30', label: 'Forro' } }),
  );
  assert.equal(linked.insert.cards[0].tag, 'sst');
});

test('etiqueta: update_card troca com histórico, coloca no card antigo e nunca tira', () => {
  const current = data({ cards: [card('a', { tag: 'mat' }), card('velho')] });
  const m = planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'metodo' }, context());
  assert.equal(m.update.cards[0].tag, 'metodo');
  assert.deepEqual(
    m.insert.messages.map(x => x.body),
    ['mudou a etiqueta de MAT para Método'],
  );
  const first = planPendingCommand(current, { type: 'update_card', cardId: 'velho', tag: 'mo' }, context());
  assert.equal(first.update.cards[0].tag, 'mo');
  assert.deepEqual(
    first.insert.messages.map(x => x.body),
    ['colocou a etiqueta MO'],
  );
  // A mesma etiqueta não grava nada.
  assert.deepEqual(touched(planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'mat' }, context())), []);
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: null as never }, context()), /Escolha a etiqueta/);
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'x' as never }, context()), /Escolha a etiqueta/);
  // Editar outro campo de um card antigo não exige etiqueta.
  assert.equal(
    planPendingCommand(current, { type: 'update_card', cardId: 'velho', title: 'Novo' }, context()).update.cards[0].tag,
    undefined,
  );
});

test('create_card avulso: qualquer pessoa do quadro cria, admin ou não', () => {
  for (const admin of [false, true])
    assert.equal(planPendingCommand(data(), create(), context({ admin })).insert.cards[0].origin, 'manual');
});

test('create_card do médio prazo sem descrição herda as anotações da tarefa, cortadas no limite', () => {
  const linked = (over: Parameters<typeof create>[0] = {}) => create({ origin: 'medio_prazo', sourceId: 't-1', ...over });
  const source = { start: '2026-11-16', label: 'Alvenaria', notes: '  Conferir projeto rev. 3\nLiberar com a estrutura  ' };
  const made = (command: PendingCommand, src: PendingContext['source'] = source) =>
    planPendingCommand(data(), command, context({ source: src })).insert.cards[0];
  assert.equal(made(linked()).description, 'Conferir projeto rev. 3\nLiberar com a estrutura');
  assert.equal(made(linked({ description: '   ' })).description, 'Conferir projeto rev. 3\nLiberar com a estrutura');
  // Descrição digitada vence as anotações.
  assert.equal(made(linked({ description: 'Minha descrição' })).description, 'Minha descrição');
  // Anotação maior que o campo é cortada, não recusada.
  const long = made(linked(), { ...source, notes: 'x'.repeat(PENDING_LIMITS.description + 50) });
  assert.equal(long.description?.length, PENDING_LIMITS.description);
  // Tarefa sem anotações, ou só com espaços: o card nasce sem descrição.
  assert.equal('description' in made(linked(), { start: source.start, label: source.label }), false);
  assert.equal('description' in made(linked(), { ...source, notes: '  \n ' }), false);
  // Serviço do longo prazo não tem anotações de tarefa: nada é copiado, mesmo que o contexto traga.
  assert.equal('description' in made(create({ origin: 'longo_prazo', sourceId: 's-1' })), false);
});

test('create_card valida título, data, tempo de execução, responsável e origem', () => {
  const run = (over: Parameters<typeof create>[0]) => () => planPendingCommand(data(), create(over), context());
  refuses(run({ title: '   ' }), /Informe o título/);
  refuses(run({ title: 'x'.repeat(PENDING_LIMITS.title + 1) }), /passa de 160/);
  refuses(run({ description: 'x'.repeat(PENDING_LIMITS.description + 1) }), /passa de 4000/);
  refuses(run({ dueDate: '2026-02-30' }), /Data de entrega inválida/);
  refuses(run({ dueDate: '27/11/2026' }), /Data de entrega inválida/);
  for (const leadTimeDays of [-1, 1.5, 1000, '3' as unknown as number]) refuses(run({ leadTimeDays }), /0 a 999/);
  refuses(run({ responsibleId: 'u-de-fora' }), /acesso a esta obra/);
  refuses(run({ responsibleId: '' }), /Informe o responsável/);
  refuses(run({ origin: 'restricao' as 'manual' }), /Origem do card inválida/);
});

test('create_card ligado ao médio ou ao longo prazo: a entrega sai do início da origem, nunca do que foi digitado', () => {
  const linked = create({ origin: 'medio_prazo', sourceId: 't-1', dueDate: '2030-01-01' });
  // Início numa segunda: a entrega é a sexta anterior.
  const m = planPendingCommand(data(), linked, context({ source: { start: '2026-11-16', label: 'Alvenaria 3º pav.' } }));
  const [created] = m.insert.cards;
  assert.equal(created.dueDate, '2026-11-13');
  assert.equal(created.sourceId, 't-1');
  assert.equal(created.sourceLabel, 'Alvenaria 3º pav.');
  assert.equal(created.sourceStart, '2026-11-16');
  // Origem inexistente ou de outra obra: a rota não acha e o planejador recusa.
  refuses(() => planPendingCommand(data(), linked, context()), /tarefa do médio prazo não foi encontrada/);
  refuses(
    () => planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's-1' }), context()),
    /serviço da Linha de Balanço não foi encontrado/,
  );
  refuses(() => planPendingCommand(data(), create({ origin: 'longo_prazo' }), context()), /Informe o serviço/);
});

test('update_card: histórico da data e do responsável, e-mail só para o novo responsável que não é quem mudou', () => {
  const current = data({ cards: [card('a')] });
  const m = planPendingCommand(
    current,
    {
      type: 'update_card',
      cardId: 'a',
      title: 'Novo título',
      dueDate: '2026-11-27',
      responsibleId: RAFA,
      leadTimeDays: 0,
      description: '',
    },
    context(),
  );
  const [next] = m.update.cards;
  assert.deepEqual(
    [next.title, next.dueDate, next.responsibleId, next.leadTimeDays, next.updatedAt],
    ['Novo título', '2026-11-27', RAFA, 0, NOW],
  );
  assert.deepEqual(
    m.insert.messages.map(x => x.body),
    ['mudou a entrega de 20/11/2026 para 27/11/2026', 'passou a responsabilidade de Ana Lima para Rafael Costa'],
  );
  assert.ok(m.insert.messages.every(x => x.kind === 'system' && x.authorId === ANA));
  assert.deepEqual(
    m.notifications.map(n => [n.reason, n.userId, n.dueDate, n.cardTitle]),
    [['atribuicao', RAFA, '2026-11-27', 'Novo título']],
  );
  // Título e tempo de execução não geram histórico; pegar para si não gera e-mail.
  const own = planPendingCommand(
    data({ cards: [card('a', { responsibleId: RAFA })] }),
    { type: 'update_card', cardId: 'a', responsibleId: ANA },
    context(),
  );
  assert.equal(own.insert.messages.length, 1);
  assert.deepEqual(own.notifications, []);
  const quiet = planPendingCommand(current, { type: 'update_card', cardId: 'a', title: 'Outro', leadTimeDays: 7 }, context());
  assert.deepEqual(quiet.insert.messages, []);
  // Nada mudou: nada a gravar.
  assert.deepEqual(
    touched(planPendingCommand(current, { type: 'update_card', cardId: 'a', dueDate: '2026-11-20', responsibleId: ANA }, context())),
    [],
  );
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'x', title: 'a' }, context()), /Card não encontrado/);
  refuses(
    () => planPendingCommand(current, { type: 'update_card', cardId: 'a', responsibleId: 'u-de-fora' }, context()),
    /acesso a esta obra/,
  );
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'a', dueDate: '2026-13-01' }, context()), /inválida/);
});

test('update_card: qualquer pessoa do quadro troca o responsável, mesmo sem ter criado o card nem ser a responsável', () => {
  // Card criado pela Bia e sob responsabilidade do Rafael; quem pede é a Ana, que não é admin.
  const current = data({ cards: [card('a', { createdBy: BIA, responsibleId: RAFA })] });
  const m = planPendingCommand(current, { type: 'update_card', cardId: 'a', responsibleId: BIA }, context());
  assert.equal(m.update.cards[0].responsibleId, BIA);
  assert.deepEqual(
    m.insert.messages.map(x => x.body),
    ['passou a responsabilidade de Rafael Costa para Bia Souza'],
  );
  assert.deepEqual(
    m.notifications.map(n => [n.reason, n.userId]),
    [['atribuicao', BIA]],
  );
});

test('rótulos de origem: avulsa e restrição de vagão antiga', () => {
  assert.deepEqual(PENDING_ORIGIN_LABELS, {
    manual: 'Avulsa (sem ligação)',
    medio_prazo: 'Médio prazo',
    longo_prazo: 'Longo prazo',
    restricao: 'Restrição de vagão (antiga)',
  });
});

test('update_card recusa data digitada em card ligado a tarefa ou serviço; restrição aceita', () => {
  for (const origin of ['medio_prazo', 'longo_prazo'] as const) {
    const current = data({ cards: [card('a', { origin, sourceId: 's' })] });
    refuses(
      () => planPendingCommand(current, { type: 'update_card', cardId: 'a', dueDate: '2026-12-01' }, context()),
      /não pode ser digitada/,
    );
    // A mesma data que a tela já mostra não é uma tentativa de editar; o resto do card segue editável.
    const m = planPendingCommand(current, { type: 'update_card', cardId: 'a', dueDate: '2026-11-20', title: 'Outro' }, context());
    assert.equal(m.update.cards[0].title, 'Outro');
  }
  const restriction = data({ cards: [card('restricao-1', { origin: 'restricao', responsibleId: 'u-antigo' })] });
  const m = planPendingCommand(
    restriction,
    { type: 'update_card', cardId: 'restricao-1', dueDate: '2026-12-01', responsibleId: BIA },
    context(),
  );
  assert.equal(m.update.cards[0].dueDate, '2026-12-01');
  // Responsável antigo sem acesso à obra: o histórico não inventa nome.
  assert.equal(m.insert.messages[1].body, 'passou a responsabilidade de outra pessoa para Bia Souza');
});

test('move_card: motivo ao pausar e cancelar, closedAt ao fechar, histórico de cada mudança', () => {
  const current = data({ cards: [card('a')] });
  refuses(() => planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'paused' }, context()), /motivo da pausa/);
  refuses(
    () => planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'cancelled', reason: '  ' }, context()),
    /motivo do cancelamento/,
  );
  refuses(
    () =>
      planPendingCommand(
        current,
        { type: 'move_card', cardId: 'a', status: 'paused', reason: 'x'.repeat(PENDING_LIMITS.reason + 1) },
        context(),
      ),
    /passa de 500/,
  );
  refuses(
    () => planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'arquivado' as 'done' }, context()),
    /Coluna inválida/,
  );

  const doing = planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'doing' }, context());
  assert.deepEqual(
    [doing.update.cards[0].status, doing.update.cards[0].orderIndex, doing.update.cards[0].closedAt],
    ['doing', 1, undefined],
  );
  assert.deepEqual(
    doing.insert.messages.map(x => x.body),
    ['moveu de A fazer para Fazendo'],
  );
  assert.deepEqual(doing.notifications, []);

  const paused = planPendingCommand(
    current,
    { type: 'move_card', cardId: 'a', status: 'paused', reason: ' aguardando projeto ' },
    context(),
  );
  assert.equal(paused.update.cards[0].statusReason, 'aguardando projeto');
  assert.equal(paused.update.cards[0].closedAt, undefined);
  assert.deepEqual(
    paused.insert.messages.map(x => x.body),
    ['pausou: aguardando projeto'],
  );

  const cancelled = planPendingCommand(
    current,
    { type: 'move_card', cardId: 'a', status: 'cancelled', reason: 'escopo retirado' },
    context(),
  );
  assert.deepEqual([cancelled.update.cards[0].statusReason, cancelled.update.cards[0].closedAt], ['escopo retirado', NOW]);
  assert.deepEqual(
    cancelled.insert.messages.map(x => x.body),
    ['cancelou: escopo retirado'],
  );

  const done = planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'done' }, context());
  assert.equal(done.update.cards[0].closedAt, NOW);
  assert.deepEqual(
    done.insert.messages.map(x => x.body),
    ['moveu de A fazer para Concluído'],
  );

  // Sair de Pausado limpa o motivo; reabrir limpa o closedAt.
  const wasPaused = data({ cards: [card('a', { status: 'paused', statusReason: 'chuva' })] });
  const back = planPendingCommand(wasPaused, { type: 'move_card', cardId: 'a', status: 'doing' }, context());
  assert.equal('statusReason' in back.update.cards[0], false);
  const wasDone = data({ cards: [card('a', { status: 'done', closedAt: '2026-11-05T10:00:00.000Z' })] });
  const reopened = planPendingCommand(wasDone, { type: 'move_card', cardId: 'a', status: 'todo' }, context());
  assert.equal('closedAt' in reopened.update.cards[0], false);
  assert.deepEqual(
    reopened.insert.messages.map(x => x.body),
    ['moveu de Concluído para A fazer'],
  );
});

test('move_card: posição na coluna de destino, renumerando só o necessário', () => {
  const column = [card('a', { orderIndex: 1 }), card('b', { orderIndex: 2 }), card('c', { orderIndex: 3 }), card('d', { orderIndex: 10 })];
  const moved = card('m', { status: 'doing', orderIndex: 1 });
  const current = data({ cards: [...column, moved] });
  const order = (m: PendingMutation) => {
    const next = new Map(m.update.cards.map(c => [c.id, c]));
    return current.cards
      .map(c => next.get(c.id) ?? c)
      .filter(c => c.status === 'todo')
      .sort((x, y) => x.orderIndex - y.orderIndex)
      .map(c => c.id);
  };
  const ids = (m: PendingMutation) => m.update.cards.map(c => c.id);
  const move = (over: Partial<Extract<PendingCommand, { type: 'move_card' }>>, id = 'm') =>
    planPendingCommand(current, { type: 'move_card', cardId: id, status: 'todo', ...over }, context());

  // Sem `beforeCardId`: fim da coluna, só o card muda.
  const end = move({});
  assert.deepEqual(order(end), ['a', 'b', 'c', 'd', 'm']);
  assert.deepEqual(ids(end), ['m']);
  // Antes do primeiro: número abaixo dele, ninguém mais muda.
  const top = move({ beforeCardId: 'a' });
  assert.deepEqual(order(top), ['m', 'a', 'b', 'c', 'd']);
  assert.deepEqual(ids(top), ['m']);
  // No meio de números colados: empurra só até achar folga (o `d`, em 10, fica como está).
  const middle = move({ beforeCardId: 'b' });
  assert.deepEqual(order(middle), ['a', 'm', 'b', 'c', 'd']);
  assert.deepEqual(ids(middle), ['m', 'b', 'c']);
  assert.equal(middle.update.cards.find(c => c.id === 'b')!.updatedAt, column[1].updatedAt);
  // Com folga entre os vizinhos, só o card muda.
  const gap = move({ beforeCardId: 'd' });
  assert.deepEqual(order(gap), ['a', 'b', 'c', 'm', 'd']);
  assert.deepEqual(ids(gap), ['m']);
  // `beforeCardId` que já saiu da coluna: vai para o fim em vez de recusar.
  assert.deepEqual(order(move({ beforeCardId: 'sumiu' })), ['a', 'b', 'c', 'd', 'm']);

  // Reordenar dentro da coluna: sem histórico, e parado no lugar não grava nada.
  const within = move({ beforeCardId: 'a' }, 'c');
  assert.deepEqual(
    order(within),
    ['c', 'a', 'b', 'd', 'm'].filter(id => id !== 'm'),
  );
  assert.deepEqual(within.insert.messages, []);
  assert.deepEqual(touched(move({ beforeCardId: 'c' }, 'b')), []);
  assert.deepEqual(touched(move({}, 'd')), []);
  assert.deepEqual(touched(move({ beforeCardId: 'b' }, 'a')), []);
  assert.deepEqual(order(move({}, 'a')), ['b', 'c', 'd', 'a']);
  // Pausado que só muda de posição mantém o motivo e não pede outro.
  const paused = data({
    cards: [
      card('p1', { status: 'paused', statusReason: 'chuva', orderIndex: 1 }),
      card('p2', { status: 'paused', statusReason: 'falta material', orderIndex: 2 }),
    ],
  });
  const swap = planPendingCommand(paused, { type: 'move_card', cardId: 'p2', status: 'paused', beforeCardId: 'p1' }, context());
  assert.deepEqual(
    [swap.update.cards[0].id, swap.update.cards[0].statusReason, swap.update.cards[0].orderIndex],
    ['p2', 'falta material', 0],
  );
});

test('delete_card: só quem criou ou admin; leva checklists, itens e mensagens', () => {
  const current = data({
    cards: [card('a', { createdBy: RAFA }), card('b')],
    checklists: [{ id: 'k1', cardId: 'a', workId: WORK, title: 'Lista', orderIndex: 1, createdAt: NOW }],
    items: [
      { id: 'i1', checklistId: 'k1', cardId: 'a', workId: WORK, text: 'x', done: false, orderIndex: 1, createdAt: NOW },
      { id: 'i2', checklistId: 'k9', cardId: 'b', workId: WORK, text: 'y', done: false, orderIndex: 1, createdAt: NOW },
    ],
    messages: [
      { id: 'm1', cardId: 'a', workId: WORK, kind: 'system', authorId: RAFA, body: 'criou a pendência', mentions: [], createdAt: NOW },
    ],
  });
  refuses(() => planPendingCommand(current, { type: 'delete_card', cardId: 'a' }, context()), /Só quem criou o card ou um administrador/);
  for (const ctx of [context({ actorId: RAFA }), context({ admin: true })]) {
    const m = planPendingCommand(current, { type: 'delete_card', cardId: 'a' }, ctx);
    assert.deepEqual(m.delete, { cards: ['a'], checklists: ['k1'], items: ['i1'], messages: ['m1'] });
  }
});

test('add_message: texto obrigatório, menções só de quem tem a obra, sem repetir e sem o autor', () => {
  const current = data({ cards: [card('a', { responsibleId: BIA })] });
  const say = (body: string, mentions: string[]) =>
    planPendingCommand(current, { type: 'add_message', cardId: 'a', body, mentions }, context());
  refuses(() => say('   ', []), /Escreva a mensagem/);
  refuses(() => say('x'.repeat(PENDING_LIMITS.message + 1), []), /passa de 4000/);
  refuses(() => say('oi', ['u-de-fora']), /acesso a esta obra/);
  refuses(
    () =>
      planPendingCommand(current, { type: 'add_message', cardId: 'a', body: 'oi', mentions: 'u-rafa' as unknown as string[] }, context()),
    /inválida/,
  );

  const m = say('  @Rafael Costa veja isto\ncom a @Bia Souza ', [RAFA, ANA, RAFA, BIA]);
  const [message] = m.insert.messages;
  assert.equal(message.kind, 'message');
  assert.equal(message.body, '@Rafael Costa veja isto\ncom a @Bia Souza');
  assert.deepEqual(message.mentions, [RAFA, BIA]);
  assert.deepEqual(
    m.notifications.map(n => [n.reason, n.userId, n.messageId, n.text, n.responsibleName]),
    [
      ['mencao', RAFA, message.id, message.body, 'Bia Souza'],
      ['mencao', BIA, message.id, message.body, 'Bia Souza'],
    ],
  );
  assert.deepEqual(say('sem marcar ninguém', []).notifications, []);
});

test('checklists: várias por card, itens com quem marcou e quando', () => {
  let current = data({ cards: [card('a')] });
  const apply = (command: PendingCommand, ctx = context()) => {
    const m = planPendingCommand(current, command, ctx);
    const merge = <T extends { id: string }>(list: T[], table: 'checklists' | 'items') => [
      ...list.filter(r => !m.delete[table].includes(r.id)).map(r => (m.update[table] as unknown as T[]).find(u => u.id === r.id) ?? r),
      ...(m.insert[table] as unknown as T[]),
    ];
    current = { ...current, checklists: merge(current.checklists, 'checklists'), items: merge(current.items, 'items') };
    return m;
  };
  refuses(() => apply({ type: 'create_checklist', cardId: 'a', title: ' ' }), /Informe o título da checklist/);
  refuses(() => apply({ type: 'create_checklist', cardId: 'a', title: 'x'.repeat(121) }), /passa de 120/);
  const first = apply({ type: 'create_checklist', cardId: 'a', title: 'Documentos' }).insert.checklists[0];
  const second = apply({ type: 'create_checklist', cardId: 'a', title: 'Compras' }).insert.checklists[0];
  assert.deepEqual([first.orderIndex, second.orderIndex, second.cardId, second.workId], [1, 2, 'a', WORK]);
  apply({ type: 'rename_checklist', checklistId: first.id, title: 'Projetos' });
  assert.equal(current.checklists[0].title, 'Projetos');

  refuses(() => apply({ type: 'add_item', checklistId: first.id, text: 'x'.repeat(301) }), /passa de 300/);
  const one = apply({ type: 'add_item', checklistId: first.id, text: 'ART' }).insert.items[0];
  const two = apply({ type: 'add_item', checklistId: first.id, text: 'Alvará' }).insert.items[0];
  assert.deepEqual([one.done, one.orderIndex, two.orderIndex, two.cardId], [false, 1, 2, 'a']);

  const ticked = apply({ type: 'update_item', itemId: one.id, done: true }, context({ actorId: RAFA })).update.items[0];
  assert.deepEqual([ticked.done, ticked.doneBy, ticked.doneAt], [true, RAFA, NOW]);
  // Marcar de novo o que já está marcado não troca quem marcou; renomear também não.
  assert.deepEqual(touched(planPendingCommand(current, { type: 'update_item', itemId: one.id, done: true }, context())), []);
  const renamed = apply({ type: 'update_item', itemId: one.id, text: 'ART de execução' }).update.items[0];
  assert.deepEqual([renamed.text, renamed.doneBy], ['ART de execução', RAFA]);
  const cleared = apply({ type: 'update_item', itemId: one.id, done: false }).update.items[0];
  assert.deepEqual([cleared.done, 'doneBy' in cleared, 'doneAt' in cleared], [false, false, false]);

  assert.deepEqual(apply({ type: 'delete_item', itemId: two.id }).delete.items, [two.id]);
  const gone = apply({ type: 'delete_checklist', checklistId: first.id });
  assert.deepEqual([gone.delete.checklists, gone.delete.items], [[first.id], [one.id]]);
  refuses(() => apply({ type: 'add_item', checklistId: first.id, text: 'x' }), /Checklist não encontrada/);
  refuses(() => apply({ type: 'delete_item', itemId: one.id }), /Item não encontrado/);
  // Concluir com itens abertos é permitido (a tela é que confirma).
  apply({ type: 'add_item', checklistId: second.id, text: 'Cotar' });
  assert.equal(planPendingCommand(current, { type: 'move_card', cardId: 'a', status: 'done' }, context()).update.cards[0].status, 'done');
});

// ─── Data viva (regras 4 e 5) ───────────────────────────────────────────────────────────────────

const plan = (id: string, month: string, over: Partial<PendingSourceRows['plans'][number]> = {}) => ({
  id,
  month,
  baseline: false,
  legalization: false,
  ...over,
});
const task = (
  id: string,
  planId: string,
  name: string,
  plannedStart: string,
  order: number,
  level = 0,
  sourceTaskId?: string,
): PendingSourceTask => ({
  id,
  planId,
  name,
  plannedStart,
  order,
  level,
  ...(sourceTaskId ? { sourceTaskId } : {}),
});
const sources = (over: Partial<PendingSourceRows>): PendingSourceRows => ({
  plans: [],
  tasks: [],
  services: [],
  serviceStarts: [],
  ...over,
});
const linkedCard = (sourceId: string, over: Partial<PendingCard> = {}) =>
  card('a', { origin: 'medio_prazo', sourceId, sourceLabel: 'Nome antigo', dueDate: '2026-10-01', ...over });

test('data viva: a tarefa do próprio plano dá a véspera útil do início e o nome atual', () => {
  const rows = sources({ plans: [plan('p11', '2026-11')], tasks: [task('t1', 'p11', 'Alvenaria', '2026-11-16', 1)] });
  const [resolved] = resolvePendingSources([linkedCard('t1')], rows);
  assert.deepEqual(
    [resolved.dueDate, resolved.sourceStart, resolved.sourceLabel, resolved.sourceMissing],
    ['2026-11-13', '2026-11-16', 'Alvenaria', undefined],
  );
  // Card manual e de restrição passam intactos.
  const manual = card('m');
  assert.equal(resolvePendingSources([manual], rows)[0], manual);
});

test('data viva: segue o elo sourceTaskId até o mês mais recente e ignora a linha de base', () => {
  const rows = sources({
    plans: [plan('p10', '2026-10'), plan('p11', '2026-11'), plan('p12', '2026-12'), plan('base', '2026-12', { baseline: true })],
    tasks: [
      task('t10', 'p10', 'Alvenaria', '2026-11-16', 1),
      task('t11', 'p11', 'Alvenaria', '2026-11-23', 1, 0, 't10'),
      task('t12', 'p12', 'Alvenaria 3º pav.', '2026-12-07', 4, 0, 't11'),
      // A linha de base também aponta para a tarefa viva, mas é retrato congelado.
      task('tb', 'base', 'Alvenaria (base)', '2026-11-02', 1, 0, 't12'),
    ],
  });
  const [resolved] = resolvePendingSources([linkedCard('t10')], rows);
  assert.deepEqual([resolved.dueDate, resolved.sourceStart, resolved.sourceLabel], ['2026-12-04', '2026-12-07', 'Alvenaria 3º pav.']);
  // Card criado no mês do meio segue só para a frente.
  assert.equal(resolvePendingSources([linkedCard('t11')], rows)[0].sourceStart, '2026-12-07');
  // Card apontando para a tarefa da linha de base: não é tarefa viva.
  assert.equal(resolvePendingSources([linkedCard('tb')], rows)[0].sourceMissing, true);
});

test('data viva: mês seguinte sem elo (cópia de hoje, plano importado) casa pelo caminho de nomes na mesma ocorrência', () => {
  const october = [
    task('o1', 'p10', 'Torre A', '2026-10-01', 1, 0),
    task('o2', 'p10', 'Alvenaria', '2026-10-05', 2, 1),
    task('o3', 'p10', 'Torre B', '2026-10-01', 3, 0),
    task('o4', 'p10', 'Alvenaria', '2026-10-19', 4, 1),
    task('o5', 'p10', 'Pintura', '2026-10-26', 5, 1),
  ];
  const november = [
    task('n1', 'p11', 'Torre A', '2026-11-02', 1, 0),
    task('n2', 'p11', ' alvenaria ', '2026-11-09', 2, 1),
    task('n3', 'p11', 'Torre B', '2026-11-02', 3, 0),
    task('n4', 'p11', 'ALVENARIA', '2026-11-23', 4, 1),
  ];
  const rows = sources({ plans: [plan('p11', '2026-11'), plan('p10', '2026-10')], tasks: [...october, ...november] });
  // Mesmo nome em duas torres: o caminho (resumo acima) separa.
  assert.equal(resolvePendingSources([linkedCard('o2')], rows)[0].sourceStart, '2026-11-09');
  assert.equal(resolvePendingSources([linkedCard('o4')], rows)[0].sourceStart, '2026-11-23');
  // Tarefa que não passou para o mês seguinte (terminou): vale a última achada, não vira "ausente".
  const kept = resolvePendingSources([linkedCard('o5')], rows)[0];
  assert.deepEqual([kept.sourceStart, kept.sourceMissing], ['2026-10-26', undefined]);

  // Quantidade diferente de linhas com o mesmo caminho: ambíguo, não arrisca; fica na última achada.
  const doubled = sources({
    plans: rows.plans,
    tasks: [...october, ...november, task('n5', 'p11', 'Alvenaria', '2026-11-30', 5, 1)],
  });
  assert.equal(resolvePendingSources([linkedCard('o4')], doubled)[0].sourceStart, '2026-10-19');

  // Mês seguinte que É cópia com elo: quem não tem cópia foi descartado de propósito; nome igual não conta.
  const linked = sources({
    plans: rows.plans,
    tasks: [
      task('o2', 'p10', 'Alvenaria', '2026-10-05', 1),
      task('o5', 'p10', 'Pintura', '2026-10-26', 2),
      task('n9', 'p11', 'Pintura', '2026-11-16', 1),
      task('n2', 'p11', 'Alvenaria', '2026-11-09', 2, 0, 'o2'),
    ],
  });
  assert.equal(resolvePendingSources([linkedCard('o5')], linked)[0].sourceStart, '2026-10-26');
});

test('data viva: resumo usa o menor início das folhas abaixo; o Gantt de legalização não entra na sucessão', () => {
  const rows = sources({
    plans: [plan('p11', '2026-11'), plan('leg', '2026-12', { legalization: true })],
    tasks: [
      task('s', 'p11', 'Fachada', '2026-01-01', 1, 0),
      task('s1', 'p11', 'Reboco', '2026-11-24', 2, 1),
      task('s2', 'p11', 'Pintura', '2026-11-18', 3, 1),
      task('x', 'p11', 'Outra', '2026-11-03', 4, 0),
      task('l1', 'leg', 'Fachada', '2026-12-10', 1, 0),
    ],
  });
  const [resolved] = resolvePendingSources([linkedCard('s')], rows);
  assert.deepEqual([resolved.sourceStart, resolved.dueDate], ['2026-11-18', '2026-11-17']);
  // Card criado de uma linha do Gantt de legalização acompanha a própria linha.
  const [legal] = resolvePendingSources([linkedCard('l1')], rows);
  assert.deepEqual([legal.sourceStart, legal.dueDate, legal.sourceLegalization], ['2026-12-10', '2026-12-09', true]);
  // A marca é só da linha do Gantt de legalização, e não fica presa ao card quando a origem deixa de ser ele.
  assert.equal(resolved.sourceLegalization, undefined);
  assert.equal(resolvePendingSources([{ ...linkedCard('s'), sourceLegalization: true }], rows)[0].sourceLegalization, undefined);
});

test('data viva: origem que sumiu marca sourceMissing e mantém a data gravada', () => {
  const [gone] = resolvePendingSources(
    [linkedCard('t-apagada', { sourceStart: '2026-10-02' })],
    sources({ plans: [plan('p11', '2026-11')] }),
  );
  assert.deepEqual([gone.sourceMissing, gone.dueDate, gone.sourceLabel, gone.sourceStart], [true, '2026-10-01', 'Nome antigo', undefined]);
});

test('data viva do longo prazo: menor início do serviço na obra e o nome atual', () => {
  const lob = (sourceId: string) => card('a', { origin: 'longo_prazo', sourceId, sourceLabel: 'Antigo', dueDate: '2026-10-01' });
  const rows = sources({
    services: [
      { id: 's1', name: 'Contrapiso' },
      { id: 's2', name: 'Sem bloco' },
    ],
    serviceStarts: [
      { serviceId: 's1', start: '2026-12-14' },
      { serviceId: 's1', start: '2026-12-01' },
      { serviceId: 's1', start: '2026-12-21' },
    ],
  });
  const [resolved] = resolvePendingSources([lob('s1')], rows);
  assert.deepEqual([resolved.dueDate, resolved.sourceStart, resolved.sourceLabel], ['2026-11-30', '2026-12-01', 'Contrapiso']);
  // Serviço sem bloco lançado não tem início; serviço apagado também.
  for (const id of ['s2', 's-apagado']) {
    const [missing] = resolvePendingSources([lob(id)], rows);
    assert.deepEqual([missing.sourceMissing, missing.dueDate], [true, '2026-10-01']);
  }
});

// ─── E-mail ─────────────────────────────────────────────────────────────────────────────────────

test('e-mail de menção: assunto, chave, payload do contrato e texto cortado em 1200', () => {
  const current = data({ cards: [card('c-1', { title: 'Liberar\r\nfachada', responsibleId: BIA, status: 'doing' })] });
  const body = 'a'.repeat(1500);
  const m = planPendingCommand(current, { type: 'add_message', cardId: 'c-1', body, mentions: [RAFA] }, context());
  const email = pendingEmail(m.notifications[0], { workId: 'obra 1/á', workName: 'Atmos', origin: 'https://obra360.exemplo', now: NOW });
  assert.equal(email.toUserId, RAFA);
  assert.equal(email.subject, 'Ana Lima marcou você em "Liberar fachada" (Atmos)');
  assert.equal(email.idempotencyKey, `obra360.pendencia:mencao:${m.insert.messages[0].id}:${RAFA}`);
  assert.deepEqual(email.payload, {
    motivo: 'mencao',
    autorNome: 'Ana Lima',
    primeiroNome: 'Rafael',
    obra: 'Atmos',
    // Só o assunto perde as quebras; o título novo já entra sem elas (o planejador as tira).
    cardTitulo: 'Liberar\r\nfachada',
    texto: 'a'.repeat(1200),
    truncado: true,
    entrega: '2026-11-20',
    status: 'Fazendo',
    responsavelNome: 'Bia Souza',
    link: 'https://obra360.exemplo/obras/obra%201%2F%C3%A1/restricoes?card=c-1',
  });
  // O pior caso (título, nomes e texto no limite, com acentos) fica bem abaixo dos 4096 bytes.
  const worst = pendingEmail(
    {
      ...m.notifications[0],
      cardTitle: 'ç'.repeat(160),
      text: 'ã'.repeat(4000),
      authorName: 'é'.repeat(80),
      responsibleName: 'é'.repeat(80),
      userName: 'é'.repeat(80),
    },
    { workId: WORK, workName: 'ó'.repeat(80), origin: 'https://obra360.exemplo', now: NOW },
  );
  assert.ok(Buffer.byteLength(JSON.stringify(worst.payload)) < 4096);
  assert.ok(worst.subject.length <= 200);
});

test('e-mail de atribuição: sem texto, chave com o instante, mensagem curta sem "truncado"', () => {
  const m = planPendingCommand(data(), create(), context());
  const email = pendingEmail(m.notifications[0], { workId: WORK, workName: 'Tauá', origin: 'http://localhost:3000', now: NOW });
  assert.equal(email.subject, 'Ana Lima atribuiu a você "Comprar esquadrias" (Tauá)');
  assert.equal(email.idempotencyKey, `obra360.pendencia:atribuicao:${m.insert.cards[0].id}:${RAFA}:${NOW}`);
  assert.deepEqual(email.payload, {
    motivo: 'atribuicao',
    autorNome: 'Ana Lima',
    primeiroNome: 'Rafael',
    obra: 'Tauá',
    cardTitulo: 'Comprar esquadrias',
    entrega: '2026-11-27',
    status: 'A fazer',
    responsavelNome: 'Rafael Costa',
    link: pendingCardLink('http://localhost:3000', WORK, m.insert.cards[0].id),
  });
  const short = planPendingCommand(
    data({ cards: [card('a')] }),
    { type: 'add_message', cardId: 'a', body: 'veja', mentions: [BIA] },
    context(),
  );
  const payload = pendingEmail(short.notifications[0], { workId: WORK, workName: 'Tauá', origin: 'http://x', now: NOW }).payload;
  assert.deepEqual([payload.texto, 'truncado' in payload], ['veja', false]);
});

test('origens para ligar à mão: tarefas do plano vivo mais recente, na ordem, e serviços com bloco lançado', () => {
  const rows = sources({
    plans: [plan('p10', '2026-10'), plan('p11', '2026-11'), plan('base', '2026-12', { baseline: true })],
    tasks: [
      task('o1', 'p10', 'Alvenaria (outubro)', '2026-10-05', 1),
      task('n2', 'p11', 'Alvenaria', '2026-11-23', 2, 1),
      task('n1', 'p11', 'Torre A', '2026-12-01', 1, 0),
      task('n3', 'p11', 'Pintura', '2026-11-16', 3, 1),
      task('b1', 'base', 'Alvenaria (base)', '2026-11-02', 1),
    ],
    services: [
      { id: 's1', name: 'Reboco' },
      { id: 's2', name: 'Contrapiso' },
      { id: 's3', name: 'Sem bloco' },
    ],
    serviceStarts: [
      { serviceId: 's1', start: '2026-12-14' },
      { serviceId: 's1', start: '2026-12-07' },
      { serviceId: 's2', start: '2026-11-30' },
    ],
  });
  const options = pendingSourceOptions(rows);
  assert.equal(options.planMonth, '2026-11');
  // O resumo "Torre A" vem marcado (não é escolhido) e mostra o menor início das folhas abaixo.
  assert.deepEqual(options.tasks, [
    { id: 'n1', label: 'Torre A', start: '2026-11-16', level: 0, summary: true },
    { id: 'n2', label: 'Alvenaria', start: '2026-11-23', level: 1 },
    { id: 'n3', label: 'Pintura', start: '2026-11-16', level: 1 },
  ]);
  assert.deepEqual(options.services, [
    { id: 's2', label: 'Contrapiso', start: '2026-11-30' },
    { id: 's1', label: 'Reboco', start: '2026-12-07' },
  ]);
  // A data oferecida é a mesma que o card recebe depois de criado.
  assert.equal(resolvePendingSources([linkedCard('n1')], rows)[0].sourceStart, '2026-11-16');
  // Obra sem plano vivo nem Linha de Balanço: listas vazias, sem mês.
  assert.deepEqual(pendingSourceOptions(sources({})), { tasks: [], services: [] });
});

// ─── Pacote de compra no card (central de compras, 09/12/2026, regra 12 do modelo) ───────────────

const PACKAGES = [
  { id: 'pk-aco', name: 'Aço CA-50', tag: 'mat' as const, leadTimeDays: 25, active: true },
  { id: 'pk-grua', name: 'Grua / cremalheira', tag: 'eqp' as const, leadTimeDays: 60, active: true },
  { id: 'pk-velho', name: 'Pacote inativo', tag: 'mat' as const, leadTimeDays: 10, active: false },
];
const lobSource = { source: { start: '2026-12-14', label: 'Estrutura: torre' } };

test('pacote: obrigatório no card MAT ou EQP ligado a serviço da Linha de Balanço quando há pacote cadastrado', () => {
  const ctx = context({ ...lobSource, packages: PACKAGES });
  refuses(
    () => planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'mat' }), ctx),
    /Escolha o pacote de compra/,
  );
  refuses(
    () => planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'eqp' }), ctx),
    /Escolha o pacote de compra/,
  );
  const created = planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'eqp', packageId: 'pk-grua' }), ctx);
  assert.equal(created.insert.cards[0].packageId, 'pk-grua');
  assert.equal(created.insert.cards[0].tag, 'eqp');
  // MO, SST e Método não têm pacote; o avulso de material também não precisa.
  assert.equal(
    planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'mo' }), ctx).insert.cards[0].packageId,
    undefined,
  );
  assert.equal(planPendingCommand(data(), create({ tag: 'mat' }), ctx).insert.cards[0].packageId, undefined);
  // Avulso pode levar pacote, se quiser.
  assert.equal(planPendingCommand(data(), create({ tag: 'mat', packageId: 'pk-aco' }), ctx).insert.cards[0].packageId, 'pk-aco');
});

test('pacote: sem cadastro (ou sem a migração 0071) o quadro segue como antes', () => {
  const sem = planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'mat' }), context(lobSource));
  assert.equal(sem.insert.cards[0].packageId, undefined);
  // Só pacote inativo da etiqueta também não obriga.
  const inativo = context({ ...lobSource, packages: [PACKAGES[2]] });
  assert.equal(
    planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'mat' }), inativo).insert.cards[0].packageId,
    undefined,
  );
  // Só pacote EQP cadastrado: o card MAT não é obrigado, o EQP é.
  const soEqp = context({ ...lobSource, packages: [PACKAGES[1]] });
  assert.equal(
    planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'mat' }), soEqp).insert.cards[0].packageId,
    undefined,
  );
  refuses(() => planPendingCommand(data(), create({ origin: 'longo_prazo', sourceId: 's1', tag: 'eqp' }), soEqp), /Escolha o pacote/);
});

test('pacote: precisa existir e ter a etiqueta do card', () => {
  const ctx = context({ packages: PACKAGES });
  refuses(() => planPendingCommand(data(), create({ tag: 'mat', packageId: 'pk-nao-existe' }), ctx), /Pacote de compra não encontrado/);
  refuses(
    () => planPendingCommand(data(), create({ tag: 'mat', packageId: 'pk-grua' }), ctx),
    /é EQP: a etiqueta do card precisa ser a mesma/,
  );
  refuses(
    () => planPendingCommand(data(), create({ tag: 'mo', packageId: 'pk-aco' }), ctx),
    /é MAT: a etiqueta do card precisa ser a mesma/,
  );
  refuses(() => planPendingCommand(data(), create({ tag: 'mat', packageId: 7 as never }), ctx), /Pacote de compra inválido/);
  // Pacote inativo ainda pode ser escolhido quando existe (o card antigo pode estar nele).
  assert.equal(planPendingCommand(data(), create({ tag: 'mat', packageId: 'pk-velho' }), ctx).insert.cards[0].packageId, 'pk-velho');
});

test('pacote: update_card liga, troca e tira, com histórico; null é recusado no card obrigatório', () => {
  const ctx = context({ packages: PACKAGES });
  const current = data({
    cards: [
      card('avulso', { tag: 'mat' }),
      card('lob', { tag: 'mat', origin: 'longo_prazo', sourceId: 's1', packageId: 'pk-aco' }),
      card('lob-sem', { tag: 'eqp', origin: 'longo_prazo', sourceId: 's1' }),
    ],
  });
  const liga = planPendingCommand(current, { type: 'update_card', cardId: 'avulso', packageId: 'pk-aco' }, ctx);
  assert.equal(liga.update.cards[0].packageId, 'pk-aco');
  assert.deepEqual(
    liga.insert.messages.map(x => x.body),
    ['ligou ao pacote de compra Aço CA-50'],
  );
  const troca = planPendingCommand(current, { type: 'update_card', cardId: 'lob', packageId: 'pk-velho' }, ctx);
  assert.equal(troca.update.cards[0].packageId, 'pk-velho');
  assert.deepEqual(
    troca.insert.messages.map(x => x.body),
    ['trocou o pacote de compra de Aço CA-50 para Pacote inativo'],
  );
  const tira = planPendingCommand(current, { type: 'update_card', cardId: 'avulso', packageId: null }, context({ packages: PACKAGES }));
  assert.deepEqual(touched(tira), [], 'tirar de quem não tem não grava nada');
  const comPacote = data({ cards: [card('a', { tag: 'mat', packageId: 'pk-aco' })] });
  const tirou = planPendingCommand(comPacote, { type: 'update_card', cardId: 'a', packageId: null }, ctx);
  assert.equal(tirou.update.cards[0].packageId, undefined);
  assert.deepEqual(
    tirou.insert.messages.map(x => x.body),
    ['tirou o pacote de compra Aço CA-50'],
  );
  // Card MAT ligado a serviço da Linha de Balanço não fica sem pacote enquanto houver pacote MAT ativo.
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'lob', packageId: null }, ctx), /Escolha o pacote de compra/);
  // O card antigo (sem pacote) recebe o pacote no card aberto.
  const antigo = planPendingCommand(current, { type: 'update_card', cardId: 'lob-sem', packageId: 'pk-grua' }, ctx);
  assert.equal(antigo.update.cards[0].packageId, 'pk-grua');
  // O mesmo pacote não grava nada.
  assert.deepEqual(touched(planPendingCommand(current, { type: 'update_card', cardId: 'lob', packageId: 'pk-aco' }, ctx)), []);
});

test('pacote: mudar a etiqueta de um card com pacote de outra etiqueta pede para trocar o pacote junto', () => {
  const ctx = context({ packages: PACKAGES });
  const current = data({ cards: [card('a', { tag: 'mat', packageId: 'pk-aco', origin: 'longo_prazo', sourceId: 's1' })] });
  refuses(
    () => planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'eqp' }, ctx),
    /troque ou tire o pacote junto com a etiqueta/,
  );
  // Junto, passa: etiqueta e pacote novos, duas linhas de histórico.
  const junto = planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'eqp', packageId: 'pk-grua' }, ctx);
  assert.equal(junto.update.cards[0].tag, 'eqp');
  assert.equal(junto.update.cards[0].packageId, 'pk-grua');
  assert.deepEqual(
    junto.insert.messages.map(x => x.body),
    ['mudou a etiqueta de MAT para EQP', 'trocou o pacote de compra de Aço CA-50 para Grua / cremalheira'],
  );
  // Virar MO tira a exigência, mas o pacote MAT não casa: também pede para trocar ou tirar.
  refuses(() => planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'mo' }, ctx), /troque ou tire o pacote/);
  const paraMo = planPendingCommand(current, { type: 'update_card', cardId: 'a', tag: 'mo', packageId: null }, ctx);
  assert.equal(paraMo.update.cards[0].tag, 'mo');
  assert.equal(paraMo.update.cards[0].packageId, undefined);
  // Card MO ligado a serviço virando MAT, com pacote MAT cadastrado, precisa escolher o pacote.
  const mo = data({ cards: [card('b', { tag: 'mo', origin: 'longo_prazo', sourceId: 's1' })] });
  refuses(() => planPendingCommand(mo, { type: 'update_card', cardId: 'b', tag: 'mat' }, ctx), /Escolha o pacote de compra/);
  assert.equal(
    planPendingCommand(mo, { type: 'update_card', cardId: 'b', tag: 'mat', packageId: 'pk-aco' }, ctx).update.cards[0].packageId,
    'pk-aco',
  );
});
