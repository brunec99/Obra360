import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  enqueueOutboundEmail,
  loadOutboundRows,
  outboundEmailProblem,
  outboundSubject,
  type OutboundEmail,
} from '../src/infrastructure/email/outbound-email';

const HTML = '<!doctype html><html><body><p>Oi</p></body></html>';
const email = (over: Partial<OutboundEmail> = {}): OutboundEmail => ({
  kind: 'obra360.teste',
  toUserId: 'u-1',
  subject: 'Assunto',
  html: HTML,
  text: 'Oi',
  idempotencyKey: 'obra360.teste:1:u-1',
  ...over,
});

test('outboundSubject: uma linha, sem quebra, até 200 caracteres', () => {
  assert.equal(outboundSubject('  Linha 1\r\nLinha 2\tfim  '), 'Linha 1 Linha 2 fim');
  assert.equal(outboundSubject('x'.repeat(250)).length, 200);
});

test('outboundEmailProblem: as mesmas regras das checagens da tabela (0076)', () => {
  assert.equal(outboundEmailProblem(email()), null);
  assert.equal(outboundEmailProblem(email({ html: '  <!DOCTYPE html><p>x</p>' })), null);
  assert.match(outboundEmailProblem(email({ kind: 'obra360.html-pronto' })) ?? '', /tipo/);
  assert.match(outboundEmailProblem(email({ kind: 'takt.aviso' })) ?? '', /tipo/);
  assert.match(outboundEmailProblem(email({ idempotencyKey: '' })) ?? '', /chave/);
  assert.match(outboundEmailProblem(email({ subject: ' \n ' })) ?? '', /assunto/);
  assert.match(outboundEmailProblem(email({ html: '<p>sem doctype</p>' })) ?? '', /doctype/);
  assert.match(outboundEmailProblem(email({ html: HTML + 'x'.repeat(65_000) })) ?? '', /65000/);
  assert.match(outboundEmailProblem(email({ text: '  ' })) ?? '', /texto vazio/);
  assert.match(outboundEmailProblem(email({ text: 'x'.repeat(20_001) })) ?? '', /20000/);
});

interface Call {
  table: string;
  schema?: string;
  op: string;
  args: unknown[];
}

/** Cliente falso: registra as chamadas e devolve `result` no fim da cadeia (await). */
function fakeClient(opts: {
  address?: string | null;
  authError?: { code: string };
  upsert?: { data: unknown; error: { code: string } | null };
  own?: { data: unknown; error: { code: string } | null };
  takt?: { data: unknown; error: { code: string } | null };
}) {
  const calls: Call[] = [];
  const chain = (table: string, schema: string | undefined, result: unknown) => {
    const proxy: Record<string, unknown> = {};
    for (const op of ['upsert', 'select', 'in', 'like', 'gte', 'order', 'limit']) {
      proxy[op] = (...args: unknown[]) => {
        calls.push({ table, schema, op, args });
        return proxy;
      };
    }
    proxy.then = (resolve: (v: unknown) => void) => resolve(result);
    return proxy;
  };
  const from = (schema?: string) => (table: string) =>
    chain(
      table,
      schema,
      schema === 'takt' ? (opts.takt ?? { data: [], error: null }) : table === 'outbound_emails' ? (opts.upsert ?? opts.own) : null,
    );
  const client = {
    auth: {
      admin: {
        getUserById: async () =>
          opts.authError
            ? { data: { user: null }, error: opts.authError }
            : { data: { user: opts.address === null ? { email: null } : { email: opts.address ?? ' Fulano@ATR.com.br ' } }, error: null },
      },
    },
    from: from(undefined),
    schema: (name: string) => ({ from: from(name) }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test('enqueueOutboundEmail: grava o e-mail pronto, com o endereço do Auth em minúsculas, sem duplicar', async () => {
  const { client, calls } = fakeClient({ upsert: { data: [{ id: 'x' }], error: null } });
  assert.deepEqual(await enqueueOutboundEmail(email({ subject: 'Assunto\ncom quebra' }), client), { created: true });
  const upsert = calls.find(c => c.op === 'upsert');
  assert.ok(upsert);
  assert.equal(upsert.table, 'outbound_emails');
  assert.equal(upsert.schema, undefined, 'fila própria, no schema public (não a do Takt)');
  assert.deepEqual(upsert.args[0], {
    kind: 'obra360.teste',
    idempotency_key: 'obra360.teste:1:u-1',
    to_user_id: 'u-1',
    to_email: 'fulano@atr.com.br',
    subject: 'Assunto com quebra',
    html: HTML,
    text_body: 'Oi',
  });
  assert.deepEqual(upsert.args[1], { onConflict: 'idempotency_key', ignoreDuplicates: true });
});

test('enqueueOutboundEmail: chave repetida não grava de novo (created false)', async () => {
  const { client } = fakeClient({ upsert: { data: [], error: null } });
  assert.deepEqual(await enqueueOutboundEmail(email(), client), { created: false });
});

test('enqueueOutboundEmail: falhas lançam só com o código, nunca com o endereço', async () => {
  await assert.rejects(enqueueOutboundEmail(email({ html: '<p>x</p>' }), fakeClient({}).client), /fora do formato/);
  await assert.rejects(enqueueOutboundEmail(email(), fakeClient({ address: null }).client), /sem endereço/);
  await assert.rejects(enqueueOutboundEmail(email(), fakeClient({ authError: { code: 'user_not_found' } }).client), /user_not_found/);
  const failing = fakeClient({ upsert: { data: null, error: { code: '23514' } } });
  await assert.rejects(enqueueOutboundEmail(email(), failing.client), (err: Error) => {
    assert.match(err.message, /23514/);
    assert.doesNotMatch(err.message, /fulano/i);
    return true;
  });
});

test('loadOutboundRows: junta as duas filas, mais nova primeiro; a do Takt só se ler', async () => {
  const own = [
    {
      to_user_id: 'u-1',
      idempotency_key: 'k:2026-12-07:u-1',
      status: 'sent',
      sent_at: '2026-12-12T11:01:00Z',
      created_at: '2026-12-12T11:00:00Z',
    },
  ];
  const takt = [
    {
      to_user_id: 'u-1',
      idempotency_key: 'k:2026-11-30:u-1',
      status: 'sent',
      sent_at: '2026-12-05T11:05:00Z',
      created_at: '2026-12-05T11:00:00Z',
    },
  ];
  const both = fakeClient({ own: { data: own, error: null }, takt: { data: takt, error: null } });
  const rows = await loadOutboundRows(['u-1'], 'k:2', '2026-10-01T00:00:00Z', both.client);
  assert.deepEqual(
    rows.map(r => r.idempotency_key),
    ['k:2026-12-07:u-1', 'k:2026-11-30:u-1'],
  );
  assert.ok(both.calls.some(c => c.schema === 'takt' && c.table === 'email_outbox' && c.op === 'like' && c.args[1] === 'k:2%'));

  const taktDown = fakeClient({ own: { data: own, error: null }, takt: { data: null, error: { code: '42501' } } });
  assert.equal((await loadOutboundRows(['u-1'], 'k:2', '2026-10-01T00:00:00Z', taktDown.client)).length, 1);

  const ownDown = fakeClient({ own: { data: null, error: { code: '42P01' } } });
  await assert.rejects(loadOutboundRows(['u-1'], 'k:2', '2026-10-01T00:00:00Z', ownDown.client), /42P01/);
  assert.deepEqual(await loadOutboundRows([], 'k:2', '2026-10-01T00:00:00Z', ownDown.client), []);
});

test('0076: funções sem EXECUTE para anon/authenticated e papel do n8n sem leitura de tabela', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0076_outbound_emails.sql', import.meta.url), 'utf8');
  assert.match(sql, /revoke all on function outbound_email_claim\(integer\) from public, anon, authenticated;/);
  assert.match(sql, /revoke all on function outbound_email_mark\(text, text, text\) from public, anon, authenticated;/);
  assert.match(sql, /create role obra360_mailer nologin/);
  assert.doesNotMatch(sql, /grant [^;]* on (table )?outbound_emails to obra360_mailer/);
  assert.doesNotMatch(sql, /password/i);
});

test('fluxo do n8n: chama o subfluxo do Thiago e devolve o resultado pela função de marcar', () => {
  const flow = JSON.parse(readFileSync(new URL('../n8n/obra360-fila-email.json', import.meta.url), 'utf8')) as {
    nodes: { name: string; type: string; parameters: Record<string, unknown> }[];
    settings: Record<string, unknown>;
  };
  const byType = (type: string) => flow.nodes.filter(n => n.type === type);
  const sub = byType('n8n-nodes-base.executeWorkflow')[0];
  assert.deepEqual(sub.parameters.workflowId, { __rl: true, mode: 'id', value: 'kVMfgqoE4odhnNuD' });
  assert.equal(sub.parameters.mode, 'each');
  const queries = byType('n8n-nodes-base.postgres').map(n => String(n.parameters.query));
  assert.ok(queries.some(q => q.includes('outbound_email_claim(20)')));
  assert.ok(queries.some(q => q.includes('outbound_email_mark($1, $2,')));
  assert.equal(flow.settings.saveDataSuccessExecution, 'none');
});
