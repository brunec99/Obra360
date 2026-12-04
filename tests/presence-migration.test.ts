import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

/** Migração 0066 (lista de presença, 03/12/2026) num PostgreSQL em memória com todas as migrações. A função
 * `presence_report_group_post` é a única porta aberta a `anon` (a VM do agente de WhatsApp chama com a chave
 * dela): sem a chave certa não grava nada, e `anon` não lê nem escreve nenhuma tabela da lista. Nenhum banco externo
 * é acessado. */

const KEY = 'chave-de-teste-da-vm-com-mais-de-32-caracteres';
const MZN_GROUP = '120363306663337128@g.us';

async function database() {
  const db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key,name text,public boolean);',
  );
  // A obra precisa existir antes da 0066 para o grupo dela entrar na lista, como no takt-hub.
  for (const file of fs
    .readdirSync('supabase/migrations')
    .filter(name => name.endsWith('.sql'))
    .sort()) {
    if (file.startsWith('0066'))
      await db.query("insert into works (id, name, code, created_at, updated_at) values ('mzn', 'Mozine', 'MZN', now(), now())");
    await db.exec(fs.readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  return db;
}

const report = (db: PGlite, key: string, messageId: string, group = MZN_GROUP, body = 'Lista de presença\n1 - Fulano ✅') =>
  db.query<{ r: string }>('select presence_report_group_post($1, $2, $3, $4, $5, $6) r', [
    key,
    messageId,
    group,
    'Almoxarife',
    '2026-12-03T10:00:00-03:00',
    body,
  ]);

test('0066: a VM só grava com a chave dela, e anon não toca as tabelas', async () => {
  const db = await database();
  try {
    const groups = (await db.query<{ group_jid: string; work_id: string }>('select group_jid, work_id from presence_groups')).rows;
    assert.deepEqual(groups, [{ group_jid: MZN_GROUP, work_id: 'mzn' }], 'só o grupo da obra que existe no banco');
    await db.query('insert into presence_vm_keys (key_hash, label) values ($1, $2)', [
      createHash('sha256').update(KEY, 'utf8').digest('hex'),
      'VM',
    ]);

    await db.exec('set role anon');
    await assert.rejects(report(db, 'chave-errada-mas-com-mais-de-32-caracteres!!', 'm1'), /nao_autorizado/);
    await assert.rejects(report(db, 'curta', 'm1'), /nao_autorizado/);
    assert.equal((await report(db, KEY, 'm1')).rows[0].r, 'ok');
    assert.equal((await report(db, KEY, 'm1')).rows[0].r, 'repetida');
    assert.equal((await report(db, KEY, 'm2', '999@g.us')).rows[0].r, 'grupo_fora_da_lista');
    assert.equal((await report(db, KEY, 'm3', MZN_GROUP, '')).rows[0].r, 'texto_invalido');
    for (const table of ['presence_lists', 'presence_copies', 'presence_groups', 'presence_group_posts', 'presence_vm_keys'])
      await assert.rejects(db.query(`select * from ${table}`), /permission denied/, `anon lê ${table}`);
    await assert.rejects(db.query("insert into presence_vm_keys (key_hash, label) values (repeat('a', 64), 'x')"), /permission denied/);
    await db.exec('reset role');

    await db.exec('set role authenticated');
    await assert.rejects(report(db, KEY, 'm4'), /permission denied/);
    await db.exec('reset role');

    const posts = (
      await db.query<{ work_id: string; author: string; processed_at: string | null }>(
        'select work_id, author, processed_at from presence_group_posts',
      )
    ).rows;
    assert.deepEqual(posts, [{ work_id: 'mzn', author: 'Almoxarife', processed_at: null }]);

    // A Folha do dia aceita as linhas da lista (e só as três origens).
    await db.query(
      "insert into headcount_entries (id, work_id, worked_on, company, role, quantity, origin, created_by) values ('h1', 'mzn', '2026-12-03', 'ATR', 'Almoxarife', 1, 'lista', 'u1')",
    );
    await assert.rejects(
      db.query(
        "insert into headcount_entries (id, work_id, worked_on, company, role, quantity, origin, created_by) values ('h2', 'mzn', '2026-12-03', 'ATR', 'Pedreiro', 1, 'outra', 'u1')",
      ),
      /check constraint/,
    );
  } finally {
    await db.close();
  }
});
