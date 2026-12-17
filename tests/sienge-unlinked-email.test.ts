import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MODULES } from '../src/application/module-access';
import { SIENGE_UNLINKED_NOTICE_PERMISSION } from '../src/domain/sienge-crew-match';
import { outboundEmailProblem } from '../src/infrastructure/email/outbound-email';
import {
  SIENGE_UNLINKED_EMAIL_KIND,
  SIENGE_UNLINKED_NOTICE_LABEL,
  SIENGE_UNLINKED_RULE,
  enqueueSiengeUnlinkedEmail,
  fitsSiengeUnlinkedLimits,
  siengeUnlinkedEmail,
  siengeUnlinkedEmailKey,
  siengeUnlinkedLink,
  type UnlinkedNoticeWork,
} from '../src/infrastructure/email/sienge-unlinked-email';

const ORIGIN = 'https://obra360.example.com';
const blentt = (over: Partial<UnlinkedNoticeWork> = {}): UnlinkedNoticeWork => ({
  workId: 'blentt',
  workName: 'Blentt',
  mode: 'type',
  wildcard: 'OUTRAS EMPRESAS',
  companies: [{ company: 'GMO', since: '2026-12-02', personDays: 125 }],
  older: 0,
  ...over,
});

test('aviso de empresa sem ligação: uma empresa, uma obra, com coringa (regra 9)', () => {
  const email = siengeUnlinkedEmail({ works: [blentt({ older: 2 })], siteOrigin: ORIGIN, firstName: 'Bruno' });
  assert.equal(email.subject, 'Empresa sem ligação com o Sienge: Blentt');
  assert.ok(email.text.startsWith('Olá, Bruno.'));
  assert.ok(
    email.text.includes(
      'A lista de presença trouxe uma empresa que não tem tipo de equipe no Sienge. A mão de obra dela vai no coringa OUTRAS EMPRESAS até alguém ligar.',
    ),
  );
  assert.ok(email.text.includes('- GMO — na lista desde 02/12, 125 pessoas·dia'));
  assert.ok(email.text.includes('E mais 2 empresas já avisadas continuam sem ligação.'));
  assert.ok(
    email.text.includes(
      'Um administrador liga em Diário de Obra → Ligações com o Sienge. Se a empresa não existe no Sienge, cadastre o tipo de equipe lá primeiro.',
    ),
  );
  assert.ok(email.text.includes(`Abrir o Diário de Obra: ${ORIGIN}/obras/blentt/diario`));
  assert.ok(email.text.includes(SIENGE_UNLINKED_RULE));
  assert.equal(
    SIENGE_UNLINKED_RULE,
    'Você recebe este aviso porque tem a permissão “Aviso de empresa sem ligação com o Sienge”. No máximo um por dia.',
  );
  // O mesmo quadro do e-mail da lista de presença, com o cabeçalho do Diário de Obra e o traço âmbar.
  assert.ok(email.html.startsWith('<!doctype html'));
  assert.ok(email.html.includes('&nbsp;· Diário de Obra'));
  assert.ok(email.html.includes('#e0a100'));
  assert.ok(email.html.includes(`href="${ORIGIN}/obras/blentt/diario"`));
  assert.ok(email.html.includes('>Abrir o Diário de Obra</a>'));
  // Obra única: um botão só, no fim.
  assert.equal(email.html.split('Abrir o Diário de Obra').length - 1, 1);
  assert.ok(fitsSiengeUnlinkedLimits(email));
});

test('aviso de empresa sem ligação: várias empresas sem coringa válido não vão ao Sienge', () => {
  const email = siengeUnlinkedEmail({
    works: [
      blentt({
        wildcard: null,
        companies: [
          { company: 'GMO', since: '2026-12-02', personDays: 125 },
          { company: 'ESS Pinturas LTDA', since: '2026-12-03', personDays: 40 },
          { company: 'Elétrica Silva', since: '2026-12-10', personDays: 1 },
        ],
      }),
    ],
    siteOrigin: ORIGIN,
  });
  assert.equal(email.subject, '3 empresas sem ligação com o Sienge: Blentt');
  assert.ok(email.text.startsWith('Olá.'));
  assert.ok(
    email.text.includes(
      'A lista de presença trouxe empresas que não têm tipo de equipe no Sienge. A mão de obra delas não vai ao Sienge até alguém ligar.',
    ),
  );
  assert.ok(email.text.includes('- Elétrica Silva — na lista desde 10/12, 1 pessoa·dia'));
  assert.ok(!email.text.includes('já avisada'));
});

test('aviso de empresa sem ligação: obras de contas diferentes num e-mail só, com o coringa de cada uma', () => {
  const taua: UnlinkedNoticeWork = {
    workId: 'taua',
    workName: 'Tauá',
    mode: 'resource',
    wildcard: null,
    companies: [{ company: 'Operador de grua', since: '2026-12-08', personDays: 6 }],
    older: 1,
  };
  const email = siengeUnlinkedEmail({ works: [blentt(), taua], siteOrigin: ORIGIN, firstName: 'Gabriel' });
  assert.equal(email.subject, '2 empresas e funções sem ligação com o Sienge');
  assert.ok(email.text.includes('vai no coringa da conta, quando há um válido, ou não vai ao Sienge: veja em cada obra.'));
  assert.ok(email.text.includes('Até alguém ligar: vai no coringa OUTRAS EMPRESAS.'));
  assert.ok(email.text.includes('Até alguém ligar: não vai ao Sienge.'));
  assert.ok(email.text.includes('E mais 1 função já avisada continua sem ligação.'));
  // Um botão por obra, e o que fazer fala das duas listas do Sienge.
  assert.ok(email.html.includes('>Abrir o Diário de Obra · Blentt</a>'));
  assert.ok(email.html.includes('>Abrir o Diário de Obra · Tauá</a>'));
  assert.ok(email.text.includes(`Abrir o Diário de Obra: ${ORIGIN}/obras/taua/diario`));
  assert.ok(email.text.includes('cadastre o tipo de equipe lá primeiro.'));
  assert.ok(email.text.includes('cadastre o insumo de mão de obra lá primeiro.'));
  assert.ok(fitsSiengeUnlinkedLimits(email));

  // Obra por função sozinha: "função" no assunto e na frase.
  const only = siengeUnlinkedEmail({ works: [taua], siteOrigin: ORIGIN });
  assert.equal(only.subject, 'Função sem ligação com o Sienge: Tauá');
  assert.ok(only.text.includes('uma função que não tem insumo de mão de obra no orçamento da obra no Sienge'));
  assert.ok(!only.text.includes('tipo de equipe'));
});

test('aviso de empresa sem ligação: escapa o nome, corta listas longas e cabe na fila', () => {
  const many = Array.from({ length: 100 }, (_, at) => ({ company: `Empresa ${at} <b>`, since: '2026-11-20', personDays: 100 - at }));
  const email = siengeUnlinkedEmail({ works: [blentt({ companies: many })], siteOrigin: ORIGIN });
  assert.equal(email.subject, '100 empresas sem ligação com o Sienge: Blentt');
  assert.ok(!email.html.includes('Empresa 0 <b>'));
  assert.ok(email.html.includes('Empresa 0 &lt;b&gt;'));
  assert.ok(email.text.includes('E mais 60 empresas novas: o Diário de Obra mostra todas.'));
  assert.ok(!email.text.includes('Empresa 40 '));
  assert.ok(fitsSiengeUnlinkedLimits(email));
  // Sem endereço público configurado, sem botão (o resto do e-mail sai igual).
  const offline = siengeUnlinkedEmail({ works: [blentt()], siteOrigin: undefined });
  assert.ok(!offline.html.includes('href='));
  assert.equal(siengeUnlinkedLink(undefined, 'blentt'), undefined);
  assert.equal(siengeUnlinkedLink(`${ORIGIN}/`, 'obra 1'), `${ORIGIN}/obras/obra%201/diario`);
  // Assunto nunca quebra linha.
  assert.ok(!/[\r\n]/.test(siengeUnlinkedEmail({ works: [blentt({ workName: 'Obra\nNova' })], siteOrigin: ORIGIN }).subject));
});

test('aviso de empresa sem ligação: um por pessoa e por dia, pela chave da fila, e a permissão da grade', () => {
  assert.equal(siengeUnlinkedEmailKey('2026-12-14', 'user-1'), 'obra360.sienge_sem_ligacao:2026-12-14:user-1');
  assert.notEqual(siengeUnlinkedEmailKey('2026-12-14', 'user-1'), siengeUnlinkedEmailKey('2026-12-15', 'user-1'));
  const notice = MODULES.find(m => m.section === SIENGE_UNLINKED_NOTICE_PERMISSION);
  assert.ok(notice?.permission);
  assert.equal(notice.notice, true);
  assert.equal(notice.label, SIENGE_UNLINKED_NOTICE_LABEL);
});

test('aviso de empresa sem ligação: grava na fila do Obra 360 (outbound_emails), não mais na do Takt Hub (V1.37.2)', async () => {
  const email = siengeUnlinkedEmail({ works: [blentt()], siteOrigin: ORIGIN, firstName: 'Bruno' });
  const key = siengeUnlinkedEmailKey('2026-12-16', 'user-1');
  // Tipo no padrão da tabela (só letras, números e `_`): o hífen do tipo antigo seria recusado.
  assert.equal(SIENGE_UNLINKED_EMAIL_KIND, 'obra360.sienge_sem_ligacao');
  assert.equal(outboundEmailProblem({ kind: SIENGE_UNLINKED_EMAIL_KIND, toUserId: 'user-1', idempotencyKey: key, ...email }), null);

  const writes: { table: string; row: Record<string, unknown>; options: unknown }[] = [];
  let rpc = 0;
  const client = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: ' Bruno@ATR.com.br ' } }, error: null }) } },
    from: (table: string) => ({
      upsert: (row: Record<string, unknown>, options: unknown) => {
        writes.push({ table, row, options });
        return { select: async () => ({ data: writes.length === 1 ? [{ id: 'e-1' }] : [], error: null }) };
      },
    }),
    schema: () => ({ rpc: () => (rpc++, Promise.resolve({ data: null, error: null })) }),
  } as unknown as SupabaseClient;

  assert.deepEqual(await enqueueSiengeUnlinkedEmail(client, email, '2026-12-16', 'user-1'), { created: true });
  // A mesma pessoa no mesmo dia: a chave repetida não grava de novo.
  assert.deepEqual(await enqueueSiengeUnlinkedEmail(client, email, '2026-12-16', 'user-1'), { created: false });
  assert.equal(rpc, 0);
  assert.equal(writes[0].table, 'outbound_emails');
  assert.deepEqual(writes[0].options, { onConflict: 'idempotency_key', ignoreDuplicates: true });
  assert.equal(writes[0].row.kind, 'obra360.sienge_sem_ligacao');
  assert.equal(writes[0].row.idempotency_key, 'obra360.sienge_sem_ligacao:2026-12-16:user-1');
  assert.equal(writes[0].row.to_email, 'bruno@atr.com.br');
  assert.equal(writes[0].row.to_user_id, 'user-1');
  assert.equal(writes[0].row.subject, email.subject);
  assert.equal(writes[0].row.html, email.html);
  assert.equal(writes[0].row.text_body, email.text);
});
