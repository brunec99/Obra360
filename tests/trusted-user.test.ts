import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  profileFromRow,
  stripTrustedHeaders,
  trustedHeaderSecret,
  trustedProfileFrom,
  trustedProfileHeaders,
  trustedUserFrom,
  trustedUserHeaders,
  TRUSTED_PROFILE_AT_HEADER,
  TRUSTED_PROFILE_HEADER,
  TRUSTED_PROFILE_MAX_AGE_MS,
  TRUSTED_PROFILE_MAX_LENGTH,
  TRUSTED_PROFILE_SIGNATURE_HEADER,
  TRUSTED_USER_EMAIL_HEADER,
  TRUSTED_USER_ID_HEADER,
  TRUSTED_USER_SIGNATURE_HEADER,
} from '../src/infrastructure/auth/trusted-user';
import { MODULES, RESTRICTED_MODULE_MESSAGE } from '../src/application/module-access';
import { proxy } from '../src/proxy';
import { serverTimingHeader } from '../src/infrastructure/log';

const SECRET = 'segredo-de-teste';
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const EMAIL = 'ana@atrincorporadora.com.br';

test('o proxy assina id e e-mail e a rota os lê de volta sem ir ao Supabase Auth', () => {
  const signed = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET);
  assert.ok(signed);
  assert.equal(signed[TRUSTED_USER_ID_HEADER], ID);
  assert.equal(signed[TRUSTED_USER_EMAIL_HEADER], EMAIL);
  assert.match(signed[TRUSTED_USER_SIGNATURE_HEADER], /^[0-9a-f]{64}$/, 'HMAC-SHA256 em hexadecimal');
  assert.deepEqual(trustedUserFrom(new Headers(signed), SECRET), { id: ID, email: EMAIL });
});

test('sem e-mail na conta, a identidade vale só com o id', () => {
  const signed = trustedUserHeaders({ id: ID }, SECRET);
  assert.ok(signed);
  assert.equal(TRUSTED_USER_EMAIL_HEADER in signed, false, 'não escreve cabeçalho vazio');
  assert.deepEqual(trustedUserFrom(new Headers(signed), SECRET), { id: ID, email: undefined });
  assert.deepEqual(trustedUserFrom(new Headers(trustedUserHeaders({ id: ID, email: null }, SECRET)!), SECRET), {
    id: ID,
    email: undefined,
  });
});

test('aceita qualquer leitor com get(nome), como o headers() do Next', () => {
  const signed = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!;
  const reader = { get: (name: string) => signed[name.toLowerCase()] ?? null };
  assert.deepEqual(trustedUserFrom(reader, SECRET), { id: ID, email: EMAIL });
});

test('cabeçalho forjado ou adulterado é ignorado: a rota volta ao Supabase Auth', () => {
  const signed = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!;
  const outroId = '11111111-2222-4333-8444-555555555555';
  // Sem assinatura (o que um navegador conseguiria mandar).
  assert.equal(trustedUserFrom(new Headers({ [TRUSTED_USER_ID_HEADER]: ID, [TRUSTED_USER_EMAIL_HEADER]: EMAIL }), SECRET), null);
  // Id trocado mantendo a assinatura de outra pessoa.
  assert.equal(trustedUserFrom(new Headers({ ...signed, [TRUSTED_USER_ID_HEADER]: outroId }), SECRET), null);
  // E-mail trocado (é ele que dá acesso de desenvolvedor por DEVELOPER_EMAILS).
  assert.equal(trustedUserFrom(new Headers({ ...signed, [TRUSTED_USER_EMAIL_HEADER]: 'dev@atrincorporadora.com.br' }), SECRET), null);
  // E-mail apagado depois de assinado.
  const semEmail = new Headers(signed);
  semEmail.delete(TRUSTED_USER_EMAIL_HEADER);
  assert.equal(trustedUserFrom(semEmail, SECRET), null);
  // Assinatura de outro segredo, ou com tamanho diferente.
  assert.equal(trustedUserFrom(new Headers(signed), 'outro-segredo'), null);
  assert.equal(trustedUserFrom(new Headers({ ...signed, [TRUSTED_USER_SIGNATURE_HEADER]: 'abc' }), SECRET), null);
});

test('sem segredo no servidor nada é confiado, nem na escrita nem na leitura', () => {
  assert.equal(trustedUserHeaders({ id: ID, email: EMAIL }, undefined), null);
  assert.equal(trustedUserHeaders({ id: ID, email: EMAIL }, ''), null);
  const signed = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!;
  assert.equal(trustedUserFrom(new Headers(signed), undefined), null);
  assert.equal(trustedUserFrom(new Headers(signed), ''), null);
});

test('o id precisa ser UUID, mesmo com assinatura válida', () => {
  assert.equal(trustedUserHeaders({ id: 'user-1', email: EMAIL }, SECRET), null, 'o proxy nem escreve');
  const forjado = createHmac('sha256', SECRET).update(`user-1\n${EMAIL}`).digest('hex');
  const headers = new Headers({
    [TRUSTED_USER_ID_HEADER]: 'user-1',
    [TRUSTED_USER_EMAIL_HEADER]: EMAIL,
    [TRUSTED_USER_SIGNATURE_HEADER]: forjado,
  });
  assert.equal(trustedUserFrom(headers, SECRET), null, 'a rota rejeita');
  assert.equal(trustedUserFrom(new Headers({ [TRUSTED_USER_SIGNATURE_HEADER]: forjado }), SECRET), null, 'sem id não há identidade');
});

test('e-mail que não cabe num cabeçalho HTTP faz o proxy desistir de repassar (a rota lê a sessão)', () => {
  assert.equal(trustedUserHeaders({ id: ID, email: 'joão@exemplo.com' }, SECRET), null);
  assert.equal(trustedUserHeaders({ id: ID, email: 'a b@exemplo.com' }, SECRET), null);
  assert.equal(trustedUserHeaders({ id: ID, email: 'x@y\r\nz' }, SECRET), null);
});

test('stripTrustedHeaders apaga todo x-obra360-* vindo do navegador e preserva o resto', () => {
  const headers = new Headers({
    cookie: 'sb-token=abc',
    'content-type': 'application/json',
    'X-Obra360-User-Id': ID,
    'x-obra360-user-email': EMAIL,
    'x-obra360-user-sig': 'qualquer',
    'x-obra360-profile': 'eyJyb2xlIjoiYWRtaW4ifQ',
    'X-Obra360-Profile-At': '1766500000000',
    'x-obra360-profile-sig': 'qualquer',
    'x-obra360-futuro': '1',
  });
  const same = stripTrustedHeaders(headers);
  assert.equal(same, headers, 'altera o próprio objeto');
  assert.deepEqual([...headers.keys()].sort(), ['content-type', 'cookie']);
  assert.equal(headers.get('cookie'), 'sb-token=abc');
});

test('trustedHeaderSecret prefere o segredo dedicado e cai na chave de serviço, que já é só do servidor', () => {
  const dedicado = 'd'.repeat(32);
  assert.equal(trustedHeaderSecret({ OBRA360_TRUSTED_HEADER_SECRET: dedicado, SUPABASE_SERVICE_ROLE_KEY: 'servico' }), dedicado);
  // Segredo dedicado curto é ignorado: vale a chave de serviço, ou nada.
  assert.equal(trustedHeaderSecret({ OBRA360_TRUSTED_HEADER_SECRET: 'd'.repeat(31), SUPABASE_SERVICE_ROLE_KEY: 'servico' }), 'servico');
  assert.equal(trustedHeaderSecret({ OBRA360_TRUSTED_HEADER_SECRET: 'curto' }), undefined);
  assert.equal(trustedHeaderSecret({ SUPABASE_SERVICE_ROLE_KEY: 'servico' }), 'servico');
  assert.equal(trustedHeaderSecret({ OBRA360_TRUSTED_HEADER_SECRET: '', SUPABASE_SERVICE_ROLE_KEY: '' }), undefined);
  assert.equal(trustedHeaderSecret({}), undefined);
});

test('serverTimingHeader escreve uma fase por entrada, com uma casa decimal', () => {
  assert.equal(serverTimingHeader({ auth: 12.345, commit: 401, total: 420.06 }), 'auth;dur=12.3, commit;dur=401.0, total;dur=420.1');
  assert.equal(serverTimingHeader({}), '');
});

// ---------------------------------------------------------------------------------------------------------
// Perfil repassado pelo proxy (23/12/2026): a rota usa a linha de `profiles` que o proxy leu na mesma requisição.
// ---------------------------------------------------------------------------------------------------------

const OUTRO_ID = '11111111-2222-4333-8444-555555555555';
const AGORA = 1_766_500_000_000;
const OBRA_A = '2b7d3c2e-6f0a-4d43-9a55-0c1f3f7a9b01';
const OBRA_B = '2b7d3c2e-6f0a-4d43-9a55-0c1f3f7a9b02';

/** Linha de `profiles` como o banco devolve (`select('*')`), com colunas que as rotas não usam. */
const linha = (over: Record<string, unknown> = {}) => ({
  id: ID,
  created_at: '2026-10-07T12:00:00.123456+00:00',
  updated_at: '2026-12-22T18:30:00+00:00',
  name: 'Ana Conceição "Engenharia"',
  role: 'planner',
  work_ids: [OBRA_A, OBRA_B],
  module_access: ['curto-prazo', 'terminalidade', 'seguranca-concluir'],
  class_ids: ['c1'],
  tst: true,
  weekly_summary: false,
  sienge_user_code: 'ana.c',
  ...over,
});

/** O que a rota recebe quando o proxy repassa identidade e perfil. */
function repassado(row = linha(), now = AGORA, user: { id: string; email?: string } = { id: ID, email: EMAIL }) {
  const identidade = trustedUserHeaders(user, SECRET);
  const perfil = trustedProfileHeaders(profileFromRow(row), user.id, SECRET, now);
  assert.ok(identidade);
  assert.ok(perfil);
  return { ...identidade, ...perfil };
}

const assinaPerfil = (id: string, at: string, payload: string, secret = SECRET) =>
  createHmac('sha256', secret).update(`obra360-profile-v1\n${id}\n${at}\n${payload}`).digest('hex');
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

test('perfil repassado com assinatura válida é aceito e é igual ao que a rota leria do banco', () => {
  const headers = repassado();
  assert.match(headers[TRUSTED_PROFILE_HEADER], /^[A-Za-z0-9_-]+$/, 'base64url: cabe num cabeçalho HTTP mesmo com acento no nome');
  assert.equal(headers[TRUSTED_PROFILE_AT_HEADER], String(AGORA));
  assert.match(headers[TRUSTED_PROFILE_SIGNATURE_HEADER], /^[0-9a-f]{64}$/);
  const lido = trustedProfileFrom(new Headers(headers), ID, SECRET, AGORA + 5);
  assert.deepEqual(lido, profileFromRow(linha()));
  assert.deepEqual(lido, {
    id: ID,
    createdAt: '2026-10-07T12:00:00.123456+00:00',
    updatedAt: '2026-12-22T18:30:00+00:00',
    name: 'Ana Conceição "Engenharia"',
    role: 'planner',
    workIds: [OBRA_A, OBRA_B],
    modules: ['curto-prazo', 'terminalidade', 'seguranca-concluir'],
    tst: true,
  });
  // Sem `tst` e sem `module_access` (banco antes da 0031): mesma conversão de sempre.
  const semTst = linha({ tst: false, module_access: null });
  assert.deepEqual(trustedProfileFrom(new Headers(repassado(semTst)), ID, SECRET, AGORA), profileFromRow(semTst));
  assert.equal('tst' in profileFromRow(semTst)!, false);
  assert.deepEqual(profileFromRow(semTst)!.modules, []);
  assert.equal(profileFromRow(null), null, 'sem linha, sem perfil');
});

test('perfil adulterado é recusado: a rota lê o banco', () => {
  const headers = repassado();
  const admin = base64url({ ...profileFromRow(linha()), role: 'admin' });
  // Conteúdo trocado (virar admin, ganhar obra ou módulo) mantendo a assinatura do proxy.
  assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_HEADER]: admin }), ID, SECRET, AGORA), null);
  const maisObra = base64url({ ...profileFromRow(linha()), workIds: [OBRA_A, OBRA_B, 'obra-de-outro'] });
  assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_HEADER]: maisObra }), ID, SECRET, AGORA), null);
  const maisModulo = base64url({ ...profileFromRow(linha()), modules: ['custos'] });
  assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_HEADER]: maisModulo }), ID, SECRET, AGORA), null);
  // Um caractere a mais, a menos ou trocado.
  const payload = headers[TRUSTED_PROFILE_HEADER];
  for (const mexido of [payload + 'A', payload.slice(0, -1), (payload[0] === 'A' ? 'B' : 'A') + payload.slice(1)])
    assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_HEADER]: mexido }), ID, SECRET, AGORA), null);
  // Hora trocada para esticar a validade.
  const depois = AGORA + 10 * 60_000;
  assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_AT_HEADER]: String(depois) }), ID, SECRET, depois), null);
  // Assinatura trocada, cortada ou de outro segredo.
  assert.equal(trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_SIGNATURE_HEADER]: 'abc' }), ID, SECRET, AGORA), null);
  assert.equal(
    trustedProfileFrom(new Headers({ ...headers, [TRUSTED_PROFILE_SIGNATURE_HEADER]: '0'.repeat(64) }), ID, SECRET, AGORA),
    null,
  );
  const outroSegredo = assinaPerfil(ID, String(AGORA), admin, 'outro-segredo');
  assert.equal(
    trustedProfileFrom(
      new Headers({ ...headers, [TRUSTED_PROFILE_HEADER]: admin, [TRUSTED_PROFILE_SIGNATURE_HEADER]: outroSegredo }),
      ID,
      SECRET,
      AGORA,
    ),
    null,
  );
  // A assinatura de identidade não vale como assinatura de perfil (nem o contrário).
  assert.equal(
    trustedProfileFrom(
      new Headers({ ...headers, [TRUSTED_PROFILE_SIGNATURE_HEADER]: headers[TRUSTED_USER_SIGNATURE_HEADER] }),
      ID,
      SECRET,
      AGORA,
    ),
    null,
  );
  assert.equal(
    trustedUserFrom(new Headers({ ...headers, [TRUSTED_USER_SIGNATURE_HEADER]: headers[TRUSTED_PROFILE_SIGNATURE_HEADER] }), SECRET),
    null,
  );
});

test('perfil de outro usuário é recusado, em qualquer combinação com a identidade', () => {
  const daAna = repassado();
  const doOutro = repassado(linha({ id: OUTRO_ID, role: 'admin' }), AGORA, { id: OUTRO_ID, email: 'admin@atrincorporadora.com.br' });
  const soPerfil = (headers: Record<string, string>) => ({
    [TRUSTED_PROFILE_HEADER]: headers[TRUSTED_PROFILE_HEADER],
    [TRUSTED_PROFILE_AT_HEADER]: headers[TRUSTED_PROFILE_AT_HEADER],
    [TRUSTED_PROFILE_SIGNATURE_HEADER]: headers[TRUSTED_PROFILE_SIGNATURE_HEADER],
  });
  const soIdentidade = (headers: Record<string, string>) => ({
    [TRUSTED_USER_ID_HEADER]: headers[TRUSTED_USER_ID_HEADER],
    [TRUSTED_USER_EMAIL_HEADER]: headers[TRUSTED_USER_EMAIL_HEADER],
    [TRUSTED_USER_SIGNATURE_HEADER]: headers[TRUSTED_USER_SIGNATURE_HEADER],
  });
  // Identidade da Ana com o perfil (assinado de verdade) do admin: não vale para ela nem para ele.
  const misturado = new Headers({ ...soIdentidade(daAna), ...soPerfil(doOutro) });
  assert.equal(trustedProfileFrom(misturado, ID, SECRET, AGORA), null);
  assert.equal(trustedProfileFrom(misturado, OUTRO_ID, SECRET, AGORA), null);
  // Cabeçalhos inteiros do admin, mas a rota identificou a Ana (pela sessão): não vale.
  assert.equal(trustedProfileFrom(new Headers(doOutro), ID, SECRET, AGORA), null);
  // O proxy nem escreve um perfil que não seja de quem a sessão identificou.
  assert.equal(trustedProfileHeaders(profileFromRow(linha({ id: OUTRO_ID })), ID, SECRET, AGORA), null);
  // Assinado para a Ana (com o segredo) mas com outro id dentro do conteúdo: a conferência de dentro recusa.
  const conteudo = base64url(profileFromRow(linha({ id: OUTRO_ID, role: 'admin' })));
  const forjado = new Headers({
    ...soIdentidade(daAna),
    [TRUSTED_PROFILE_HEADER]: conteudo,
    [TRUSTED_PROFILE_AT_HEADER]: String(AGORA),
    [TRUSTED_PROFILE_SIGNATURE_HEADER]: assinaPerfil(ID, String(AGORA), conteudo),
  });
  assert.equal(trustedProfileFrom(forjado, ID, SECRET, AGORA), null);
});

test('perfil vencido, ou com hora no futuro, é recusado', () => {
  const headers = new Headers(repassado());
  assert.ok(trustedProfileFrom(headers, ID, SECRET, AGORA), 'na hora da leitura');
  assert.ok(trustedProfileFrom(headers, ID, SECRET, AGORA + TRUSTED_PROFILE_MAX_AGE_MS), 'no limite da validade');
  assert.equal(trustedProfileFrom(headers, ID, SECRET, AGORA + TRUSTED_PROFILE_MAX_AGE_MS + 1), null, 'um milissegundo depois');
  assert.equal(trustedProfileFrom(headers, ID, SECRET, AGORA + 24 * 3_600_000), null, 'no dia seguinte');
  assert.equal(trustedProfileFrom(headers, ID, SECRET, AGORA - 1), null, 'hora no futuro');
  assert.equal(TRUSTED_PROFILE_MAX_AGE_MS, 30_000, 'validade curta: proxy e rota rodam em seguida, no mesmo processo');
  // Hora fora do formato não passa nem assinada com o segredo certo.
  const identidade = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!;
  const conteudo = base64url(profileFromRow(linha()));
  for (const hora of ['1e3', ' 1766500000000', '-5', '0123', '1766500000000.5', '0x10', '12345678901234567890', 'NaN'])
    assert.equal(
      trustedProfileFrom(
        {
          get: (name: string) =>
            ({
              ...identidade,
              [TRUSTED_PROFILE_HEADER]: conteudo,
              [TRUSTED_PROFILE_AT_HEADER]: hora,
              [TRUSTED_PROFILE_SIGNATURE_HEADER]: assinaPerfil(ID, hora, conteudo),
            })[name] ?? null,
        },
        ID,
        SECRET,
        Number(hora) || AGORA,
      ),
      null,
      `hora "${hora}"`,
    );
  // O proxy não assina hora inválida.
  for (const hora of [0, -1, Number.NaN, 1.5, Number.POSITIVE_INFINITY])
    assert.equal(trustedProfileHeaders(profileFromRow(linha()), ID, SECRET, hora), null);
});

test('perfil vindo só do cliente é recusado: sem a identidade assinada pelo proxy nada vale', () => {
  const headers = repassado();
  const perfil = {
    [TRUSTED_PROFILE_HEADER]: headers[TRUSTED_PROFILE_HEADER],
    [TRUSTED_PROFILE_AT_HEADER]: headers[TRUSTED_PROFILE_AT_HEADER],
    [TRUSTED_PROFILE_SIGNATURE_HEADER]: headers[TRUSTED_PROFILE_SIGNATURE_HEADER],
  };
  // O que um navegador consegue escrever: conteúdo sem assinatura, ou com assinatura inventada.
  const admin = base64url({ ...profileFromRow(linha()), role: 'admin' });
  assert.equal(
    trustedProfileFrom(new Headers({ [TRUSTED_PROFILE_HEADER]: admin, [TRUSTED_PROFILE_AT_HEADER]: String(AGORA) }), ID, SECRET, AGORA),
    null,
  );
  assert.equal(
    trustedProfileFrom(
      new Headers({
        [TRUSTED_USER_ID_HEADER]: ID,
        [TRUSTED_USER_EMAIL_HEADER]: EMAIL,
        [TRUSTED_USER_SIGNATURE_HEADER]: 'f'.repeat(64),
        [TRUSTED_PROFILE_HEADER]: admin,
        [TRUSTED_PROFILE_AT_HEADER]: String(AGORA),
        [TRUSTED_PROFILE_SIGNATURE_HEADER]: 'f'.repeat(64),
      }),
      ID,
      SECRET,
      AGORA,
    ),
    null,
  );
  // Perfil assinado de verdade, mas sem a identidade assinada (endereço fora do proxy, sessão lida dos cookies).
  assert.equal(trustedProfileFrom(new Headers(perfil), ID, SECRET, AGORA), null);
  assert.equal(trustedProfileFrom(new Headers({ ...perfil, [TRUSTED_USER_ID_HEADER]: ID }), ID, SECRET, AGORA), null);
  // Faltando qualquer um dos três cabeçalhos do perfil.
  for (const falta of [TRUSTED_PROFILE_HEADER, TRUSTED_PROFILE_AT_HEADER, TRUSTED_PROFILE_SIGNATURE_HEADER]) {
    const incompleto = new Headers(headers);
    incompleto.delete(falta);
    assert.equal(trustedProfileFrom(incompleto, ID, SECRET, AGORA), null, `sem ${falta}`);
  }
  // Só a identidade (endereço em que o proxy não leu o perfil): a rota lê o banco.
  assert.equal(trustedProfileFrom(new Headers(trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!), ID, SECRET, AGORA), null);
  // Sem segredo no servidor nada é escrito nem lido.
  assert.equal(trustedProfileHeaders(profileFromRow(linha()), ID, undefined, AGORA), null);
  assert.equal(trustedProfileHeaders(profileFromRow(linha()), ID, '', AGORA), null);
  assert.equal(trustedProfileFrom(new Headers(headers), ID, undefined, AGORA), null);
  assert.equal(trustedProfileFrom(new Headers(headers), ID, '', AGORA), null);
});

test('conteúdo assinado mas fora do formato exato não vira perfil (nem o proxy o escreve)', () => {
  const identidade = trustedUserHeaders({ id: ID, email: EMAIL }, SECRET)!;
  const comConteudo = (payload: string) =>
    new Headers({
      ...identidade,
      [TRUSTED_PROFILE_HEADER]: payload,
      [TRUSTED_PROFILE_AT_HEADER]: String(AGORA),
      [TRUSTED_PROFILE_SIGNATURE_HEADER]: assinaPerfil(ID, String(AGORA), payload),
    });
  const bom = profileFromRow(linha())!;
  assert.deepEqual(trustedProfileFrom(comConteudo(base64url(bom)), ID, SECRET, AGORA), bom, 'o molde do teste vale');
  const ruins: unknown[] = [
    { ...bom, role: 'dono' },
    { ...bom, role: undefined },
    { ...bom, workIds: null },
    { ...bom, workIds: [OBRA_A, 7] },
    { ...bom, modules: 'custos' },
    { ...bom, name: null },
    { ...bom, tst: false },
    { ...bom, tst: 'sim' },
    { ...bom, developer: true },
    { ...bom, id: 'user-1' },
    [bom],
    'admin',
    null,
    42,
  ];
  for (const ruim of ruins) assert.equal(trustedProfileFrom(comConteudo(base64url(ruim)), ID, SECRET, AGORA), null, JSON.stringify(ruim));
  // Base64url que não é JSON, e texto que não é base64url.
  assert.equal(trustedProfileFrom(comConteudo(Buffer.from('{"id":', 'utf8').toString('base64url')), ID, SECRET, AGORA), null);
  assert.equal(trustedProfileFrom(comConteudo('não+é/base64url='), ID, SECRET, AGORA), null);
  // Linha fora do que o banco garante: o proxy desiste do repasse e a rota lê o banco, como sempre leu.
  for (const over of [{ role: 'dono' }, { work_ids: null }, { name: null }, { created_at: null }, { id: 'user-1' }])
    assert.equal(trustedProfileHeaders(profileFromRow(linha(over)), ID, SECRET, AGORA), null, JSON.stringify(over));
  assert.equal(trustedProfileHeaders(null, ID, SECRET, AGORA), null, 'sem perfil lido');
  assert.equal(trustedProfileHeaders(undefined, ID, SECRET, AGORA), null);
  assert.equal(trustedProfileHeaders(profileFromRow(linha()), 'user-1', SECRET, AGORA), null);
});

test('o perfil repassado fica longe dos limites de cabeçalho; grande demais, não é repassado', () => {
  const obra = (i: number) => `2b7d3c2e-6f0a-4d43-9a55-${String(i).padStart(12, '0')}`;
  const todosOsModulos = MODULES.map(module => module.section);
  // Admin com 40 obras (hoje são menos de 15) e todos os módulos e permissões do catálogo.
  const grande = linha({ role: 'admin', work_ids: Array.from({ length: 40 }, (_, i) => obra(i)), module_access: todosOsModulos });
  const headers = trustedProfileHeaders(profileFromRow(grande), ID, SECRET, AGORA);
  assert.ok(headers, 'cabe');
  const total = Object.entries(headers).reduce((sum, [name, value]) => sum + name.length + value.length + 4, 0);
  assert.ok(headers[TRUSTED_PROFILE_HEADER].length <= TRUSTED_PROFILE_MAX_LENGTH);
  assert.ok(total < 4600, `os três cabeçalhos somam ${total} bytes, bem abaixo de 8 KB`);
  assert.equal(TRUSTED_PROFILE_MAX_LENGTH, 4096);
  assert.deepEqual(
    trustedProfileFrom(new Headers({ ...trustedUserHeaders({ id: ID }, SECRET)!, ...headers }), ID, SECRET, AGORA),
    profileFromRow(grande),
  );
  // 200 obras passam do teto: sem repasse, a rota lê o banco.
  const enorme = linha({ work_ids: Array.from({ length: 200 }, (_, i) => obra(i)) });
  assert.equal(trustedProfileHeaders(profileFromRow(enorme), ID, SECRET, AGORA), null);
  // E a rota também não aceita conteúdo acima do teto, mesmo assinado.
  const conteudo = base64url(profileFromRow(enorme));
  assert.ok(conteudo.length > TRUSTED_PROFILE_MAX_LENGTH);
  const assinado = new Headers({
    ...trustedUserHeaders({ id: ID }, SECRET)!,
    [TRUSTED_PROFILE_HEADER]: conteudo,
    [TRUSTED_PROFILE_AT_HEADER]: String(AGORA),
    [TRUSTED_PROFILE_SIGNATURE_HEADER]: assinaPerfil(ID, String(AGORA), conteudo),
  });
  assert.equal(trustedProfileFrom(assinado, ID, SECRET, AGORA), null);
});

// ---------------------------------------------------------------------------------------------------------
// De ponta a ponta: o `proxy()` de verdade, com o Supabase (Auth e `profiles`) respondido aqui dentro, e os
// cabeçalhos que a rota recebe montados como o Next monta (só o que o proxy listou segue adiante).
// ---------------------------------------------------------------------------------------------------------

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'ci-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'ci-service-role-key';
process.env.DEVELOPER_EMAILS = 'dev@atrincorporadora.com.br';
const SEGREDO_DO_SERVIDOR = trustedHeaderSecret()!;

type Sessao = { id: string; email: string } | null;
/** O "Supabase" do teste: quem o Auth diz que está logado, a linha de `profiles` de cada id e as chamadas feitas. */
const supabaseFalso = {
  sessao: null as Sessao,
  perfis: new Map<string, Record<string, unknown>>(),
  falhaNoPerfil: false,
  chamadas: [] as string[],
};
const fetchDeVerdade = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === '/auth/v1/user') {
      supabaseFalso.chamadas.push('auth');
      const { sessao } = supabaseFalso;
      if (!sessao) return Response.json({ code: 401, msg: 'invalid JWT' }, { status: 401 });
      return Response.json({
        ...sessao,
        aud: 'authenticated',
        role: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      });
    }
    if (url.pathname === '/rest/v1/profiles') {
      supabaseFalso.chamadas.push('profiles');
      // 500 e não 503: o cliente do PostgREST repete sozinho o 503, e o teste esperaria as repetições.
      if (supabaseFalso.falhaNoPerfil) return Response.json({ message: 'fora do ar' }, { status: 500 });
      const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
      const row = supabaseFalso.perfis.get(id);
      // `maybeSingle()` pede a lista e fica com a primeira linha (ou, em versões antigas, o objeto).
      const accept = new Headers(input instanceof Request ? input.headers : init?.headers).get('accept') ?? '';
      if (accept.includes('vnd.pgrst.object'))
        return row
          ? Response.json(row)
          : Response.json({ code: 'PGRST116', message: 'no rows', details: 'The result contains 0 rows' }, { status: 406 });
      return Response.json(row ? [row] : []);
    }
    throw new Error(`Chamada de rede que o teste não esperava: ${url.href}`);
  }) as typeof fetch;
});
test.after(() => {
  globalThis.fetch = fetchDeVerdade;
});

/** Cookie de sessão no formato do `@supabase/ssr` (sessão em JSON, base64url, token ainda válido). */
function cookieDeSessao(sessao: { id: string; email: string }) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: sessao.id, exp, role: 'authenticated' })}.c2ln`;
  const session = {
    access_token: jwt,
    refresh_token: 'renova',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user: { ...sessao, aud: 'authenticated' },
  };
  const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0];
  return `sb-${ref}-auth-token=base64-${base64url(session)}`;
}

/** Roda o proxy e devolve a resposta dele e os cabeçalhos com que a rota roda (`null` se o proxy respondeu
 * sozinho: 401, 403 ou desvio). A montagem repete `next/dist/server/lib/router-utils/resolve-routes.js`: com
 * `x-middleware-override-headers`, todo cabeçalho da requisição fora da lista é apagado, e os da lista
 * recebem o valor de `x-middleware-request-<nome>`. */
async function pelaPorta(path: string, sessao: Sessao, doNavegador: Record<string, string> = {}) {
  supabaseFalso.sessao = sessao;
  supabaseFalso.chamadas = [];
  const request = new NextRequest(`https://obra360.exemplo.com.br${path}`, {
    headers: { accept: 'application/json', ...(sessao ? { cookie: cookieDeSessao(sessao) } : {}), ...doNavegador },
  });
  const response = await proxy(request);
  const override = response.headers.get('x-middleware-override-headers');
  let rota: Headers | null = null;
  if (response.headers.get('x-middleware-next') === '1') {
    assert.ok(override, 'o proxy sempre reescreve os cabeçalhos da requisição que segue adiante');
    rota = new Headers();
    for (const name of override.split(',').map(item => item.trim())) {
      const value = response.headers.get(`x-middleware-request-${name}`);
      if (value !== null) rota.set(name, value);
    }
  }
  return { response, rota, chamadas: [...supabaseFalso.chamadas] };
}

const ANA = { id: ID, email: EMAIL };
const ADMIN = { id: OUTRO_ID, email: 'chefe@atrincorporadora.com.br' };
const perfilDaAna = (over: Record<string, unknown> = {}) => linha({ module_access: ['terminalidade'], ...over });
const perfilDoAdmin = () => linha({ id: OUTRO_ID, name: 'Chefe', role: 'admin', module_access: [], tst: false });
const obra360 = (headers: Headers) => [...headers.keys()].filter(name => name.startsWith('x-obra360-')).sort();

test('proxy: em endereço de módulo, a rota recebe o perfil que o proxy leu, e não lê profiles de novo', async () => {
  supabaseFalso.perfis = new Map([[ID, perfilDaAna()]]);
  const antes = Date.now();
  const { response, rota, chamadas } = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.equal(response.status, 200);
  assert.ok(rota);
  assert.deepEqual(chamadas, ['auth', 'profiles'], 'uma ida ao Auth e uma leitura de profiles, as duas no proxy');
  assert.deepEqual(trustedUserFrom(rota, SEGREDO_DO_SERVIDOR), ANA);
  // É o que `loadProfile` faz na rota: com o perfil repassado, não chama o banco.
  assert.deepEqual(trustedProfileFrom(rota, ID, SEGREDO_DO_SERVIDOR), profileFromRow(perfilDaAna()));
  const hora = Number(rota.get(TRUSTED_PROFILE_AT_HEADER));
  assert.ok(hora >= antes && hora <= Date.now(), 'a hora assinada é a desta requisição');
  // Página de módulo: o mesmo.
  const pagina = await pelaPorta(`/obras/${OBRA_A}/terminalidade`, ANA);
  assert.ok(pagina.rota);
  assert.deepEqual(trustedProfileFrom(pagina.rota, ID, SEGREDO_DO_SERVIDOR), profileFromRow(perfilDaAna()));
  // O perfil não vai para o navegador: só nos cabeçalhos internos que o Next consome antes de responder.
  for (const [name] of response.headers)
    assert.ok(!name.startsWith('x-obra360-'), `cabeçalho de resposta ${name} não pode expor identidade nem perfil`);
});

test('proxy: sem módulo, a rota nem roda; endereço aberto e quem desenvolve seguem sem perfil repassado', async () => {
  supabaseFalso.perfis = new Map([[ID, perfilDaAna({ module_access: ['curto-prazo'] })]]);
  const barrado = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.equal(barrado.response.status, 403);
  assert.deepEqual(await barrado.response.json(), { error: RESTRICTED_MODULE_MESSAGE });
  assert.equal(barrado.rota, null);
  const desviado = await pelaPorta(`/obras/${OBRA_A}/terminalidade`, ANA);
  assert.equal(desviado.response.status, 307);
  assert.equal(new URL(desviado.response.headers.get('location')!).pathname, `/obras/${OBRA_A}/dashboard`);
  assert.equal(desviado.rota, null);
  // Endereço aberto a todos: o proxy não lê profiles, então não há perfil a repassar; a rota lê o banco, como antes.
  const aberto = await pelaPorta('/api/planning', ANA);
  assert.ok(aberto.rota);
  assert.deepEqual(aberto.chamadas, ['auth']);
  assert.deepEqual(obra360(aberto.rota), [TRUSTED_USER_EMAIL_HEADER, TRUSTED_USER_ID_HEADER, TRUSTED_USER_SIGNATURE_HEADER]);
  assert.equal(trustedProfileFrom(aberto.rota, ID, SEGREDO_DO_SERVIDOR), null);
  // Quem desenvolve passa pelo e-mail, sem leitura de profiles no proxy: também sem repasse.
  const dev = { id: OUTRO_ID, email: 'dev@atrincorporadora.com.br' };
  const deQuemDesenvolve = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, dev);
  assert.ok(deQuemDesenvolve.rota);
  assert.deepEqual(deQuemDesenvolve.chamadas, ['auth']);
  assert.equal(trustedProfileFrom(deQuemDesenvolve.rota, OUTRO_ID, SEGREDO_DO_SERVIDOR), null);
  // Sem sessão: 401, e nada segue adiante.
  const semSessao = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, null);
  assert.equal(semSessao.response.status, 401);
  assert.equal(semSessao.rota, null);
  // Sem perfil no banco, ou com o banco fora do ar: endereço de módulo fechado.
  supabaseFalso.perfis = new Map();
  assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA)).response.status, 403);
  supabaseFalso.perfis = new Map([[ID, perfilDaAna()]]);
  supabaseFalso.falhaNoPerfil = true;
  try {
    assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA)).response.status, 403);
  } finally {
    supabaseFalso.falhaNoPerfil = false;
  }
});

test('proxy: cabeçalho forjado ou repetido pelo navegador nunca chega à rota', async () => {
  supabaseFalso.perfis = new Map([
    [ID, perfilDaAna()],
    [OUTRO_ID, perfilDoAdmin()],
  ]);
  // O pior caso: a Ana manda os cabeçalhos do admin, assinados de verdade com o segredo do servidor e na
  // validade (como se os tivesse copiado de dentro do servidor), em maiúsculas e minúsculas.
  const doAdmin = {
    ...trustedUserHeaders(ADMIN, SEGREDO_DO_SERVIDOR)!,
    ...trustedProfileHeaders(profileFromRow(perfilDoAdmin()), OUTRO_ID, SEGREDO_DO_SERVIDOR, Date.now())!,
  };
  assert.equal(
    trustedProfileFrom(new Headers(doAdmin), OUTRO_ID, SEGREDO_DO_SERVIDOR)?.role,
    'admin',
    'os cabeçalhos copiados valeriam fora do proxy',
  );
  const emMaiusculas = Object.fromEntries(Object.entries(doAdmin).map(([name, value]) => [name.toUpperCase(), value]));
  for (const doNavegador of [doAdmin, emMaiusculas, { ...doAdmin, 'x-obra360-qualquer-coisa': '1' }]) {
    // Endereço de módulo: os do admin somem e entram os da Ana, lidos agora.
    const modulo = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA, doNavegador);
    assert.ok(modulo.rota);
    assert.deepEqual(trustedUserFrom(modulo.rota, SEGREDO_DO_SERVIDOR), ANA);
    assert.deepEqual(trustedProfileFrom(modulo.rota, ID, SEGREDO_DO_SERVIDOR), profileFromRow(perfilDaAna()));
    assert.equal(trustedProfileFrom(modulo.rota, OUTRO_ID, SEGREDO_DO_SERVIDOR), null);
    assert.equal(modulo.rota.has('x-obra360-qualquer-coisa'), false);
    // Endereço aberto: o proxy não leu perfil nenhum, e o perfil que o navegador mandou não segue.
    const aberto = await pelaPorta('/api/planning', ANA, doNavegador);
    assert.ok(aberto.rota);
    assert.deepEqual(obra360(aberto.rota), [TRUSTED_USER_EMAIL_HEADER, TRUSTED_USER_ID_HEADER, TRUSTED_USER_SIGNATURE_HEADER]);
    assert.deepEqual(trustedUserFrom(aberto.rota, SEGREDO_DO_SERVIDOR), ANA);
    assert.equal(trustedProfileFrom(aberto.rota, ID, SEGREDO_DO_SERVIDOR), null);
    assert.equal(trustedProfileFrom(aberto.rota, OUTRO_ID, SEGREDO_DO_SERVIDOR), null);
  }
  // Sem módulo, os cabeçalhos do admin não abrem o endereço: quem decide é a leitura do proxy.
  supabaseFalso.perfis.set(ID, perfilDaAna({ module_access: [] }));
  assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA, doAdmin)).response.status, 403);
  // Sem sessão, também não.
  assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, null, doAdmin)).response.status, 401);
});

test('proxy: perfil alterado entre duas requisições vale na seguinte (nada fica guardado)', async () => {
  supabaseFalso.perfis = new Map([[ID, perfilDaAna({ role: 'manager' })]]);
  const primeira = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.equal(trustedProfileFrom(primeira.rota!, ID, SEGREDO_DO_SERVIDOR)?.role, 'manager');
  // O admin rebaixa a Ana e tira uma obra: a requisição seguinte já leva o perfil novo.
  supabaseFalso.perfis.set(ID, perfilDaAna({ role: 'viewer', work_ids: [OBRA_B] }));
  const segunda = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.deepEqual(segunda.chamadas, ['auth', 'profiles'], 'cada requisição lê profiles de novo');
  const perfil = trustedProfileFrom(segunda.rota!, ID, SEGREDO_DO_SERVIDOR);
  assert.equal(perfil?.role, 'viewer');
  assert.deepEqual(perfil?.workIds, [OBRA_B]);
  // O admin tira o módulo: a seguinte não passa do proxy.
  supabaseFalso.perfis.set(ID, perfilDaAna({ module_access: [] }));
  assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA)).response.status, 403);
  // E o cabeçalho da primeira requisição, guardado e reenviado, não devolve o papel antigo: é apagado.
  supabaseFalso.perfis.set(ID, perfilDaAna({ role: 'viewer' }));
  const antigos = Object.fromEntries([...primeira.rota!].filter(([name]) => name.startsWith('x-obra360-')));
  const repetida = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA, antigos);
  assert.equal(trustedProfileFrom(repetida.rota!, ID, SEGREDO_DO_SERVIDOR)?.role, 'viewer');
});

test('proxy: perfil que não cabe ou fora do formato não é repassado, e o acesso continua o mesmo', async () => {
  const muitas = Array.from({ length: 200 }, (_, i) => `2b7d3c2e-6f0a-4d43-9a55-${String(i).padStart(12, '0')}`);
  supabaseFalso.perfis = new Map([[ID, perfilDaAna({ work_ids: muitas })]]);
  const grande = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.ok(grande.rota, 'o módulo liberado continua valendo');
  assert.deepEqual(trustedUserFrom(grande.rota, SEGREDO_DO_SERVIDOR), ANA);
  assert.deepEqual(obra360(grande.rota), [TRUSTED_USER_EMAIL_HEADER, TRUSTED_USER_ID_HEADER, TRUSTED_USER_SIGNATURE_HEADER]);
  supabaseFalso.perfis = new Map([[ID, perfilDaAna({ role: 'dono' })]]);
  const estranho = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, ANA);
  assert.ok(estranho.rota);
  assert.equal(trustedProfileFrom(estranho.rota, ID, SEGREDO_DO_SERVIDOR), null);
});

test('proxy: no acesso local sem login nada é repassado nem lido dos cabeçalhos', async () => {
  const env = process.env as Record<string, string | undefined>;
  const antes = { NODE_ENV: env.NODE_ENV, VERCEL: env.VERCEL, DEV_AUTH_BYPASS_PROFILE_ID: env.DEV_AUTH_BYPASS_PROFILE_ID };
  supabaseFalso.perfis = new Map([[OUTRO_ID, perfilDoAdmin()]]);
  const doAdmin = {
    ...trustedUserHeaders(ADMIN, SEGREDO_DO_SERVIDOR)!,
    ...trustedProfileHeaders(profileFromRow(perfilDoAdmin()), OUTRO_ID, SEGREDO_DO_SERVIDOR, Date.now())!,
  };
  try {
    env.NODE_ENV = 'development';
    delete env.VERCEL;
    env.DEV_AUTH_BYPASS_PROFILE_ID = ID;
    const local = await pelaPorta('/api/terminalidade?workId=' + OBRA_A, null, doAdmin);
    assert.ok(local.rota);
    assert.deepEqual(local.chamadas, [], 'sem Auth e sem profiles no proxy');
    assert.deepEqual(obra360(local.rota), [], 'todo x-obra360-* do navegador é apagado e nenhum é escrito');
    // Em produção a variável é ignorada: sem sessão, 401.
    env.NODE_ENV = 'production';
    assert.equal((await pelaPorta('/api/terminalidade?workId=' + OBRA_A, null, doAdmin)).response.status, 401);
  } finally {
    for (const [name, value] of Object.entries(antes)) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
  }
});
