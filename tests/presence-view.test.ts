import test from 'node:test';
import assert from 'node:assert/strict';
import { avulsoEntry, entryFromWorker, type PortalWorker, type PresenceCopy, type PresenceGroupPost } from '../src/domain/presence';
import {
  addAvulso,
  changedAfterCopy,
  clampDay,
  clearManualMark,
  copyLine,
  duplicateEntry,
  filterWorkers,
  flagLine,
  marksSummary,
  optionList,
  portalNamesakes,
  postLine,
  presenceTimeline,
  repeatEntries,
  repeatLabel,
  setEntryRole,
  setManualMark,
  toggleWorker,
  workerCompanies,
  workerCounts,
} from '../src/modules/histograma/presence-logic';

/** Gestos da tela da lista de presença (03/12/2026): busca, chips, marcar, repetir, avulso, troca à mão e histórico.
 * Nomes fictícios. */

const worker = (over: Partial<PortalWorker>): PortalWorker => ({
  id: 'w1',
  name: 'Fulano de Tal',
  companyId: 'e1',
  company: 'GMO',
  portalCompany: 'GMO Construcao Civil Eireli',
  role: 'Pedreiro',
  mark: 'liberado',
  reason: '',
  ...over,
});

const workers = [
  worker({ id: 'w1', name: 'João Conceição', company: 'GMO', role: 'Pedreiro' }),
  worker({ id: 'w2', name: 'Silvio Souza', company: 'ATR', portalCompany: 'ATR Mozine', role: 'Almoxarife' }),
  worker({
    id: 'w3',
    name: 'Rafael Rodrigues',
    company: 'HIDROTEC',
    portalCompany: 'Hidrotec Instalacoes',
    role: 'Aux. encanador',
    mark: 'bloqueado',
    reason: 'NR 35 com ressalva vencida em 08/10/2026',
  }),
  worker({
    id: 'w4',
    name: 'Ana Ávila',
    company: 'Águia Pinturas',
    role: 'Pintora',
    mark: 'falta_integracao',
    reason: 'integração pendente',
  }),
  worker({ id: 'w5', name: 'Bruno Lima', company: 'GMO', role: 'Servente', mark: 'ressalva', reason: 'ASO com ressalva até 05/12' }),
];

test('busca sem acento nem caixa, por nome, empresa (inclusive a razão social) ou função', () => {
  assert.deepEqual(
    filterWorkers(workers, 'joao conceicao', null).map(w => w.id),
    ['w1'],
  );
  assert.deepEqual(
    filterWorkers(workers, 'ENCANADOR', null).map(w => w.id),
    ['w3'],
  );
  assert.deepEqual(
    filterWorkers(workers, 'mozine', null).map(w => w.id),
    ['w2'],
  );
  assert.deepEqual(
    filterWorkers(workers, 'avila pint', null).map(w => w.id),
    ['w4'],
  );
  // Chip de empresa e ordem: ATR primeiro, depois as empresas em ordem alfabética, e o nome dentro da empresa.
  assert.deepEqual(
    filterWorkers(workers, '', 'gmo').map(w => w.id),
    ['w5', 'w1'],
  );
  assert.deepEqual(
    filterWorkers(workers, '', null).map(w => w.id),
    ['w2', 'w4', 'w5', 'w1', 'w3'],
  );
});

test('chips de empresa e contagem de marcas do portal', () => {
  assert.deepEqual(workerCompanies(workers), [
    { company: 'ATR', count: 1 },
    { company: 'Águia Pinturas', count: 1 },
    { company: 'GMO', count: 2 },
    { company: 'HIDROTEC', count: 1 },
  ]);
  const counts = workerCounts([...workers, { mark: 'sem_cadastro' as const }]);
  assert.deepEqual(counts, { liberado: 2, ressalva: 1, bloqueado: 2, falta_integracao: 1 });
  assert.equal(marksSummary(counts), '✅ 2 · ⭕ 1 · ❌ 2 · 🟡 1');
  assert.equal(marksSummary({ liberado: 4, ressalva: 0, bloqueado: 0, falta_integracao: 0, manual: 1 }, false), '✅ 4 · ✋ 1');
});

test('marcar e desmarcar põe e tira da lista, com a última função da pessoa', () => {
  const one = toggleWorker([], workers[0], { w1: 'Mestre de obras' });
  assert.equal(one.length, 1);
  assert.equal(one[0].key, 'p:w1');
  assert.equal(one[0].role, 'Mestre de obras');
  assert.deepEqual(toggleWorker(one, workers[0], {}), []);
  assert.equal(toggleWorker([], workers[1], {})[0].role, 'Almoxarife');
});

test('repetir a lista anterior: relê o portal, mantém avulso, não traz marca à mão nem duplica', () => {
  const avulso = avulsoEntry({ id: 'x1', name: 'wandeley', company: 'W.A', role: 'Serralheiro' });
  const handCleared = {
    ...entryFromWorker(workers[2]),
    manual: { mark: 'liberado' as const, reason: 'entregou ontem', by: 'u', byName: 'Silvio', at: 'x' },
  };
  const gone = entryFromWorker(worker({ id: 'w9', name: 'Saiu da Obra' }));
  const previous = [entryFromWorker({ ...workers[0], mark: 'bloqueado', reason: 'ASO vencido' }), handCleared, avulso, gone];
  const current = [entryFromWorker(workers[0])];
  const { entries, added } = repeatEntries(current, previous, workers);
  assert.equal(added, 3);
  assert.deepEqual(
    entries.map(e => e.key),
    ['p:w1', 'p:w3', 'a:x1', 'p:w9'],
  );
  assert.equal(entries[1].manual, null);
  assert.equal(entries[1].portalMark, 'bloqueado');
  assert.deepEqual(entries[2], avulso);
  assert.equal(entries[3].portalMark, 'sem_cadastro');
  // Portal fora do ar: repete com as marcas que a lista anterior tinha.
  assert.equal(repeatEntries([], previous, null).entries[0].portalMark, 'bloqueado');
  assert.equal(repeatEntries(entries, previous, workers).added, 0);
});

test('texto do botão de repetir', () => {
  assert.equal(repeatLabel({ day: '2026-12-03', shift: 'manha' }, '2026-12-03'), 'Repetir a lista da manhã');
  assert.equal(repeatLabel({ day: '2026-12-02', shift: 'tarde' }, '2026-12-03'), 'Repetir a lista de ontem');
  assert.equal(repeatLabel({ day: '2026-11-28', shift: 'manha' }, '2026-12-01'), 'Repetir a lista de 28/11');
});

test('troca à mão: autor e hora ficam para o servidor; a própria marca do portal desfaz a troca', () => {
  const list = [entryFromWorker(workers[2]), entryFromWorker(workers[0])];
  const changed = setManualMark(list, 'p:w3', 'liberado', '  certificado   entregue hoje à TST ');
  assert.deepEqual(changed[0].manual, { mark: 'liberado', reason: 'certificado entregue hoje à TST', by: '', byName: '', at: '' });
  assert.equal(changed[1], list[1]);
  assert.equal(setManualMark(changed, 'p:w3', 'bloqueado', 'tanto faz')[0].manual, null);
  assert.equal(clearManualMark(changed, 'p:w3')[0].manual, null);
  assert.equal(setEntryRole(changed, 'p:w1', 'Mestre')[1].role, 'Mestre');
});

test('avulso: entra sem cadastro, acusa repetido e sugere a pessoa do portal com o mesmo nome', () => {
  const entries = addAvulso([], { name: 'wandeley', company: 'W.A', role: 'Serralheiro' }, 'x1');
  assert.equal(entries[0].portalMark, 'sem_cadastro');
  assert.equal(entries[0].name, 'Wandeley');
  assert.equal(duplicateEntry(entries, { name: 'WANDELEY', company: 'w.a' })?.key, 'a:x1');
  assert.equal(duplicateEntry(entries, { name: 'Wandeley', company: 'Outra' }), undefined);
  assert.deepEqual(
    portalNamesakes(workers, 'joao  conceição').map(w => w.id),
    ['w1'],
  );
  assert.deepEqual(portalNamesakes(workers, 'Jo'), []);
});

test('listas sugeridas: uma grafia por nome, em ordem alfabética', () => {
  assert.deepEqual(optionList(['Pedreiro', 'servente'], ['pedreiro ', 'Ajudante', ''], ['Servente']), ['Ajudante', 'Pedreiro', 'servente']);
});

test('dia sem futuro', () => {
  assert.equal(clampDay('2026-12-04', '2026-12-03'), '2026-12-03');
  assert.equal(clampDay('2026-11-30', '2026-12-03'), '2026-11-30');
  assert.equal(clampDay('31/12', '2026-12-03'), '2026-12-03');
});

test('histórico: cópias e listas vistas no grupo em ordem de hora, com o que conferir', () => {
  const copy = (over: Partial<PresenceCopy>): PresenceCopy => ({
    id: 'c1',
    at: '2026-12-03T10:53:00Z',
    by: 'u1',
    byName: 'Silvio Souza',
    code: 'MZN-0312-M',
    message: '…',
    corrected: false,
    emailed: 0,
    ...over,
  });
  const post: PresenceGroupPost = {
    id: 'g1',
    postedAt: '2026-12-03T11:05:00Z',
    author: 'Tito',
    withCode: false,
    emailed: 1,
    flags: [
      {
        key: 'p:w3',
        name: 'Rafael Rodrigues',
        company: 'HIDROTEC',
        role: 'Aux. encanador',
        expectedMark: 'bloqueado',
        expectedReason: 'NR 35 com ressalva vencida em 08/10/2026',
        shownMark: 'liberado',
        note: '',
        origin: 'grupo',
        kind: 'liberado_indevido',
      },
    ],
  };
  const list = {
    copies: [copy({}), copy({ id: 'c2', at: '2026-12-03T11:20:00Z', corrected: true, emailed: 2 })],
    groupPosts: [post],
  };
  assert.deepEqual(
    presenceTimeline(list).map(e => e.kind),
    ['copy', 'post', 'copy'],
  );
  assert.equal(copyLine(list.copies[0]), 'Copiada às 07:53 por Silvio');
  assert.equal(copyLine(list.copies[1]), 'Copiada às 08:20 por Silvio · corrigida · e-mail enviado');
  assert.equal(postLine(post), 'Vista no grupo às 08:05 (Tito) · sem código · 1 a conferir · e-mail enviado');
  assert.deepEqual(flagLine(post.flags[0]), {
    who: 'Rafael Rodrigues · HIDROTEC',
    shown: 'no grupo ✅',
    expected: '❌ NR 35 com ressalva vencida em 08/10/2026',
    note: '',
  });
  assert.equal(flagLine({ ...post.flags[0], expectedMark: null, kind: 'nao_encontrado' }).expected, 'não achado no portal');
  assert.deepEqual(presenceTimeline(null), []);
  // Mudou depois da cópia: a cópia também grava a lista, então só conta o que veio uns segundos depois.
  assert.equal(changedAfterCopy({ updatedAt: '2026-12-03T11:20:01Z', copies: list.copies }), false);
  assert.equal(changedAfterCopy({ updatedAt: '2026-12-03T11:30:00Z', copies: list.copies }), true);
  assert.equal(changedAfterCopy({ updatedAt: '2026-12-03T11:30:00Z', copies: [] }), false);
});
