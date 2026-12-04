import test from 'node:test';
import assert from 'node:assert/strict';
import {
  avulsoEntry,
  checkGroupList,
  entryFromWorker,
  headcountLinesFromList,
  histogramCompany,
  looksLikePresenceList,
  manualFlags,
  manualSignature,
  matchGroupLine,
  parseGroupList,
  parsePresenceCode,
  portalMark,
  portalReason,
  presenceCode,
  presenceMessage,
  presenceTotals,
  referenceFromEntry,
  referenceFromWorker,
  refreshFromPortal,
  sameCompany,
  sameName,
  toPortalWorker,
  type PresenceEntry,
  type SstWorkerRow,
} from '../src/domain/presence';

// Nomes fictícios, com as mesmas manias de grafia das listas reais dos grupos (03/12/2026).
const row = (over: Partial<SstWorkerRow>): SstWorkerRow => ({
  colaborador_id: 'c1',
  nome: 'FULANO DE TAL',
  empreiteiro_id: 'e1',
  razao_social: 'GMO CONSTRUCAO CIVIL EIRELI',
  cnpj: null,
  funcao: 'PEDREIRO',
  pior_status_fora_integracao: 'em_dia',
  reprovado: 0,
  ressalva_vencida: 0,
  com_ressalva: 0,
  integrado_na_obra: true,
  pendencias: [],
  ...over,
});

test('marca do portal segue a regra conferida com a responsável de SST', () => {
  assert.equal(portalMark(row({})), 'liberado');
  assert.equal(portalMark(row({ pior_status_fora_integracao: 'vencido' })), 'bloqueado');
  assert.equal(portalMark(row({ pior_status_fora_integracao: 'ausente' })), 'bloqueado');
  assert.equal(portalMark(row({ pior_status_fora_integracao: 'indeterminado' })), 'bloqueado');
  assert.equal(portalMark(row({ reprovado: 1 })), 'bloqueado');
  assert.equal(portalMark(row({ ressalva_vencida: 1 })), 'bloqueado');
  // Bloqueio vence a falta de integração.
  assert.equal(portalMark(row({ ressalva_vencida: 1, integrado_na_obra: false })), 'bloqueado');
  assert.equal(portalMark(row({ integrado_na_obra: false })), 'falta_integracao');
  assert.equal(portalMark(row({ integrado_na_obra: false, com_ressalva: 1 })), 'falta_integracao');
  assert.equal(portalMark(row({ com_ressalva: 1 })), 'ressalva');
});

test('motivo escrito como a responsável de SST escreve', () => {
  const blocked = row({
    pior_status_fora_integracao: 'ausente',
    ressalva_vencida: 1,
    integrado_na_obra: false,
    pendencias: [
      {
        documento: 'CARTEIRA DE VACINA (ANTITÊTANICA)',
        codigo: 'VACINA_ANTITETANICA',
        status: 'ausente',
        avaliacao: null,
        vencimento: null,
        prazo_correcao: null,
      },
      {
        documento: 'NR 35 - TRABALHO EM ALTURA',
        codigo: 'NR35',
        status: 'em_dia',
        avaliacao: 'ressalva_vencida',
        vencimento: '2027-01-01',
        prazo_correcao: '2026-10-08',
      },
      { documento: 'INTEGRAÇÃO DE OBRA', codigo: 'INTEGRACAO', status: 'ausente', avaliacao: null, vencimento: null, prazo_correcao: null },
    ],
  });
  assert.equal(portalReason(blocked), 'Vacina pendente; NR 35 com ressalva vencida em 08/10/2026; integração pendente');
  const ressalva = row({
    com_ressalva: 1,
    pendencias: [
      {
        documento: 'ASO',
        codigo: 'ASO',
        status: 'em_dia',
        avaliacao: 'aprovado_com_ressalva',
        vencimento: null,
        prazo_correcao: '2026-12-05',
      },
    ],
  });
  assert.equal(portalReason(ressalva), 'ASO com ressalva até 05/12');
  assert.equal(portalReason(row({ integrado_na_obra: false })), 'integração pendente');
  assert.equal(portalReason(row({})), '');
});

test('empresa do portal vira a do cadastro da obra', () => {
  const registered = ['A F Andrade', 'CALHAS PAROLIN', 'GESSO MINAS', 'GMO', 'HIDROTEC', 'METALTEMPER', 'SM MARTINS', 'WA SERRALHERIA'];
  assert.equal(histogramCompany('GMO CONSTRUCAO CIVIL EIRELI', registered), 'GMO');
  assert.equal(histogramCompany('Hidrotec Instalacoes Eletricas e Hidraulicas Ltda', registered), 'HIDROTEC');
  assert.equal(histogramCompany('S M MARTINS LTDA', registered), 'SM MARTINS');
  assert.equal(histogramCompany('AF DE ANDRADE & CIA LTDA', registered), 'A F Andrade');
  assert.equal(histogramCompany('Comercio e Aplicação de Gesso Minas Ltda', registered), 'GESSO MINAS');
  assert.equal(histogramCompany('CALHAS PAROLIM', registered), 'CALHAS PAROLIN');
  assert.equal(histogramCompany('Metaltemper - Esquadrias de Alumínio Ltda', registered), 'METALTEMPER');
  assert.equal(histogramCompany('ATR MOZINE', registered), 'ATR');
  assert.equal(histogramCompany('ATR INCORPORADORA', registered), 'ATR');
  assert.equal(histogramCompany('BUENOTERR LTDA', registered), 'BUENOTERR LTDA');
  assert.equal(sameCompany('GMO', 'HIDROTEC'), false);
});

test('nome do grupo bate com o nome completo do portal', () => {
  assert.equal(sameName('Ariel Cabote', 'ARIEL CAPOTE MALAGON'), true);
  assert.equal(sameName('Gustavo', 'GUSTAVO VINICIUS CACHATORI'), true);
  assert.equal(sameName('Yerinson D mendoza', 'YERINSON DAVID MENDOZA FLORES'), true);
  assert.equal(sameName('Yonny Sulbarán', 'YONNY DE LOS SANTO SULBARAN ZARAGOZA'), true);
  assert.equal(sameName('Rafael rodrigues', 'RAFAEL ALVES'), false);
  assert.equal(sameName('Samuel', 'ARIEL CAPOTE MALAGON'), false);
});

const tito = `Segue Lista de Presença: 03/12/2026
Presente :  6

*ATR*
1 - Silvio (Almoxarife) ✅
2 -  Cirineu   ( pedreiro )  ✅

*G.M.O*
1- Ariel Cabote ( pedreiro )  ✅
4  - Adriel  Torres  ( servente )  ✅

*Hidrotec*
1-- Claudinei Rosa (Encanador )  ✅
3  - Rafael ( eletrecista  ) ✅
4 -  Rafael  rodrigues  ( aux/ encanador )  ✅
- Treinamento com ressalva vencida

*S.M Martins*
1 Jose Adailson   (meio oficial  ) ✅

*Gesso Minas*
1 - Charles pinheiro da silva  ( gesseiro )

✅ Documentação do funcionário em dia
❌ Documentação do funcionário  pendente`;

test('lê a lista digitada como hoje nos grupos', () => {
  const parsed = parseGroupList(tito);
  assert.equal(parsed.code, null);
  assert.deepEqual(
    parsed.lines.map(line => [line.company, line.name, line.role, line.mark]),
    [
      ['ATR', 'Silvio', 'Almoxarife', 'liberado'],
      ['ATR', 'Cirineu', 'pedreiro', 'liberado'],
      ['G.M.O', 'Ariel Cabote', 'pedreiro', 'liberado'],
      ['G.M.O', 'Adriel Torres', 'servente', 'liberado'],
      ['Hidrotec', 'Claudinei Rosa', 'Encanador', 'liberado'],
      ['Hidrotec', 'Rafael', 'eletrecista', 'liberado'],
      ['Hidrotec', 'Rafael rodrigues', 'aux/ encanador', 'liberado'],
      ['S.M Martins', 'Jose Adailson', 'meio oficial', 'liberado'],
      ['Gesso Minas', 'Charles pinheiro da silva', 'gesseiro', null],
    ],
  );
  assert.equal(looksLikePresenceList(tito), true);
  assert.equal(looksLikePresenceList('Bom dia, pessoal. Amanhã tem concretagem.'), false);
});

// Formato do Tauá (forma conferida na VM em 03/12/2026, nomes fictícios): sem número, ☑️ no lugar do ✅.
test('lê a lista sem número com ☑️ quando a mensagem se diz lista de presença', () => {
  const taua = [
    'Lista de Presença',
    '03/12/2026',
    '',
    'Presentes: 4',
    '',
    '*ATR*',
    'Marcos (mestre de obra) ☑️',
    'Bianca (engenheira)☑️',
    '',
    '*Gesso Sul*',
    'Ronaldo (gesseiro) ❌ sem ASO',
    'Bom dia ✅',
  ].join('\n');
  assert.deepEqual(
    parseGroupList(taua).lines.map(line => [line.company, line.name, line.role, line.mark]),
    [
      ['ATR', 'Marcos', 'mestre de obra', 'liberado'],
      ['ATR', 'Bianca', 'engenheira', 'liberado'],
      ['Gesso Sul', 'Ronaldo', 'gesseiro', 'bloqueado'],
    ],
  );
  // Fora de uma "lista de presença", linha sem número não conta: recado com ✅ não vira lista.
  const recado = ['Concreto ✅', 'Aço ✅', 'Forma ✅', 'Bomba ✅', 'Laje ✅'].join('\n');
  assert.equal(looksLikePresenceList(recado), false);
  assert.deepEqual(parseGroupList(recado).lines, []);
});

const registered = ['GMO', 'HIDROTEC', 'SM MARTINS', 'GESSO MINAS'];
const workers = [
  row({ colaborador_id: 'w1', nome: 'SILVIO SOUZA', razao_social: 'ATR MOZINE', funcao: 'ALMOXARIFE' }),
  row({ colaborador_id: 'w2', nome: 'ARIEL CAPOTE MALAGON' }),
  row({ colaborador_id: 'w3', nome: 'ADRIEL TORRES MAILANES', integrado_na_obra: false }),
  row({ colaborador_id: 'w4', nome: 'CLAUDINEI ROSA DE SOUZA', razao_social: 'Hidrotec Instalacoes Eletricas e Hidraulicas Ltda' }),
  row({ colaborador_id: 'w5', nome: 'RAFAEL ALVES', razao_social: 'Hidrotec Instalacoes Eletricas e Hidraulicas Ltda' }),
  row({
    colaborador_id: 'w6',
    nome: 'RAFAEL RODRIGUES',
    razao_social: 'Hidrotec Instalacoes Eletricas e Hidraulicas Ltda',
    ressalva_vencida: 1,
  }),
  row({ colaborador_id: 'w7', nome: 'JOSE ADAILSON LOPES TEIXEIRA', razao_social: 'S M MARTINS LTDA' }),
].map(r => toPortalWorker(r, registered));

test('lista sem código: avisa só quem aparece liberado sem estar', () => {
  const flags = checkGroupList(parseGroupList(tito), workers.map(referenceFromWorker));
  assert.deepEqual(
    flags.map(flag => [flag.name, flag.kind, flag.expectedMark]),
    [
      ['Cirineu', 'nao_encontrado', null],
      ['Adriel Torres Mailanes', 'liberado_indevido', 'falta_integracao'],
      ['Rafael', 'ambiguo', null],
      ['Rafael Rodrigues', 'liberado_indevido', 'bloqueado'],
    ],
  );
  // Charles está sem marca: não se diz liberado, não avisa.
});

test('código da lista e mensagem do modelo', () => {
  assert.equal(presenceCode('MZN', '2026-12-03', 'manha'), 'MZN-0312-M');
  assert.deepEqual(parsePresenceCode('… Gerado pelo Obra 360 · MZN-0312-T'), {
    code: 'MZN-0312-T',
    workCode: 'MZN',
    day: 3,
    month: 12,
    shift: 'tarde',
  });

  const entries: PresenceEntry[] = [
    entryFromWorker(workers[1]),
    entryFromWorker(workers[0]),
    {
      ...entryFromWorker(workers[5], 'Aux. encanador'),
      manual: { mark: 'liberado', reason: 'certificado entregue hoje à TST', by: 'u1', byName: 'Silvio Souza', at: '2026-12-03T10:50:00Z' },
    },
    entryFromWorker(workers[2]),
    avulsoEntry({ id: 'x1', name: 'wandeley', company: 'W.A', role: 'Serralheiro' }),
  ];
  const message = presenceMessage({
    workName: 'Mozine',
    day: '2026-12-03',
    shift: 'manha',
    authorName: 'Silvio Souza',
    entries,
    readAt: '2026-12-03T10:52:00Z',
    code: 'MZN-0312-M',
  });
  assert.equal(
    message,
    [
      '📋 *Lista de presença · Mozine*',
      '*03/12/2026 · Manhã* (montada por Silvio)',
      'Presentes: 5 · ✅ 3 · ⭕ 0 · ❌ 1 · 🟡 1',
      '',
      '*ATR*',
      '1 - Silvio Souza (Almoxarife) ✅',
      '',
      '*GMO*',
      '1 - Ariel Capote Malagon (Pedreiro) ✅',
      '2 - Adriel Torres Mailanes (Pedreiro) 🟡 integração pendente',
      '',
      '*HIDROTEC*',
      '1 - Rafael Rodrigues (Aux. encanador) ✅ ✋ marcado à mão: certificado entregue hoje à TST',
      '',
      '*W.A*',
      '1 - Wandeley (Serralheiro) ❌ sem cadastro no portal',
      '',
      '✅ Liberado · ⭕ Liberado com ressalva · ❌ Bloqueado: aguardar no refeitório · 🟡 Falta integração · ✋ marcado à mão pelo almoxarife',
      'Marcas do portal de documentação às 07:52. Gerado pelo Obra 360 · MZN-0312-M',
    ].join('\n'),
  );

  // A mensagem gerada volta pelo grupo sem mudança: nada a avisar além da marca à mão (já avisada na cópia).
  const parsed = parseGroupList(message);
  assert.equal(parsed.code, 'MZN-0312-M');
  assert.equal(parsed.lines.length, 5);
  assert.deepEqual(checkGroupList(parsed, entries.map(referenceFromEntry)), []);

  // Mexida no WhatsApp: Adriel passou a ✅.
  const edited = message.replace('Adriel Torres Mailanes (Pedreiro) 🟡 integração pendente', 'Adriel Torres Mailanes (Pedreiro) ✅');
  const flags = checkGroupList(parseGroupList(edited), entries.map(referenceFromEntry));
  assert.deepEqual(
    flags.map(flag => [flag.name, flag.kind]),
    [['Adriel Torres Mailanes', 'liberado_indevido']],
  );

  // Corrigida: o que mudou vai no topo.
  const corrected = presenceMessage({
    workName: 'Mozine',
    day: '2026-12-03',
    shift: 'manha',
    authorName: 'Silvio',
    entries: entries.slice(0, 4),
    readAt: null,
    code: 'MZN-0312-M',
    previous: entries,
  });
  assert.match(corrected, /^📋 \*Lista de presença corrigida · Mozine\*/);
  assert.match(corrected, /Mudou: saiu: Wandeley/);
  assert.match(corrected, /Portal de documentação não lido/);
});

test('e-mail só para marca à mão que libera quem o portal não libera, uma vez', () => {
  const base = entryFromWorker(workers[5]);
  const cleared = { ...base, manual: { mark: 'liberado' as const, reason: 'entregou hoje', by: 'u', byName: 'S', at: 'x' } };
  const downgraded = {
    ...entryFromWorker(workers[1]),
    manual: { mark: 'bloqueado' as const, reason: 'sem EPI', by: 'u', byName: 'S', at: 'x' },
  };
  const first = manualFlags([cleared, downgraded], new Set());
  assert.deepEqual(
    first.flags.map(flag => flag.name),
    ['Rafael Rodrigues'],
  );
  assert.deepEqual(manualFlags([cleared], new Set(first.signatures)).flags, []);
  assert.equal(manualSignature(downgraded).length > 0, true);
  // Bloqueado à mão (✅ → ❌) não avisa: não é liberado indevido.
  assert.deepEqual(manualFlags([downgraded], new Set()).flags, []);
});

test('totais, histograma e releitura do portal', () => {
  const entries = [
    entryFromWorker(workers[1]),
    entryFromWorker(workers[2]),
    entryFromWorker(workers[5]),
    avulsoEntry({ id: 'a', name: 'Beto', company: 'GMO', role: 'Pedreiro' }),
  ];
  assert.deepEqual(presenceTotals(entries), { present: 4, liberado: 1, ressalva: 0, bloqueado: 2, falta_integracao: 1, manual: 0 });
  assert.deepEqual(headcountLinesFromList(entries), [
    { company: 'GMO', role: 'Pedreiro', quantity: 3 },
    { company: 'HIDROTEC', role: 'Pedreiro', quantity: 1 },
  ]);
  const refreshed = refreshFromPortal(
    entries,
    workers.filter(worker => worker.id !== 'w3'),
  );
  assert.equal(refreshed[1].portalMark, 'sem_cadastro');
  assert.equal(refreshed[3], entries[3]);
  assert.equal(
    matchGroupLine({ company: 'Hidrotec', name: 'Rafael', role: null, mark: 'liberado', hand: false }, workers.map(referenceFromWorker)),
    'ambiguo',
  );
});
