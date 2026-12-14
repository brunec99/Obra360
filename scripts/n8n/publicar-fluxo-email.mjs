// Publica no n8n da ATR o fluxo "Obra 360 · fila de e-mail" (n8n/obra360-fila-email.json). Detalhes em docs/email.md.
//
//   node scripts/n8n/publicar-fluxo-email.mjs credencial
//       cria no n8n a credencial Postgres do papel obra360_mailer e mostra o id dela (guarde em N8N_EMAIL_CREDENCIAL_ID)
//   node scripts/n8n/publicar-fluxo-email.mjs fluxo [--ativar]
//       cria o fluxo (ou atualiza o que tem o mesmo nome) com a credencial N8N_EMAIL_CREDENCIAL_ID; --ativar liga o agendamento
//   node scripts/n8n/publicar-fluxo-email.mjs ver
//       mostra o id, se está ativo e as últimas execuções do fluxo
//
// Lê do ambiente ou do .env.local: N8N_API_KEY (chave pessoal, gerada em Settings › n8n API), N8N_BASE_URL (padrão
// https://atr-n8n.aironlab.com.br), OBRA360_MAILER_DB_PASSWORD (só para "credencial") e N8N_EMAIL_CREDENCIAL_ID.
// Nunca imprime chave nem senha.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FLUXO = path.join(root, 'n8n/obra360-fila-email.json');
const CREDENCIAL_NOME = 'Obra 360 · banco (obra360_mailer)';
// Pooler do Supabase do projeto takt-hub, modo sessão (a conexão direta só tem IPv6).
const BANCO = {
  host: 'aws-0-sa-east-1.pooler.supabase.com',
  port: 5432,
  database: 'postgres',
  user: 'obra360_mailer.guoipstyngcylfyfzoup',
};

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(root, '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .find(l => l.startsWith(`${name}=`));
  return line
    ? line
        .slice(name.length + 1)
        .trim()
        .replace(/^"|"$/g, '')
    : undefined;
}

const base = (env('N8N_BASE_URL') ?? 'https://atr-n8n.aironlab.com.br').replace(/\/+$/, '');
const key = env('N8N_API_KEY');
if (!key) {
  console.error('Falta N8N_API_KEY (no ambiente ou no .env.local).');
  process.exit(1);
}

async function api(method, route, body) {
  const res = await fetch(`${base}/api/v1${route}`, {
    method,
    headers: { 'X-N8N-API-KEY': key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route}: HTTP ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

async function acharFluxo(nome) {
  const lista = await api('GET', `/workflows?name=${encodeURIComponent(nome)}&limit=50`);
  return (lista.data ?? []).find(w => w.name === nome) ?? null;
}

const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'credencial') {
  const password = env('OBRA360_MAILER_DB_PASSWORD');
  if (!password) throw new Error('Falta OBRA360_MAILER_DB_PASSWORD no .env.local.');
  const criada = await api('POST', '/credentials', {
    name: CREDENCIAL_NOME,
    type: 'postgres',
    data: { ...BANCO, password, ssl: 'require', allowUnauthorizedCerts: true, maxConnections: 2, sshTunnel: false },
  });
  console.log(`Credencial criada: ${criada.id} (${criada.name}). Guarde no .env.local como N8N_EMAIL_CREDENCIAL_ID=${criada.id}`);
} else if (cmd === 'fluxo') {
  const credId = env('N8N_EMAIL_CREDENCIAL_ID');
  if (!credId) throw new Error('Falta N8N_EMAIL_CREDENCIAL_ID (rode antes o comando "credencial").');
  const fluxo = JSON.parse(
    fs.readFileSync(FLUXO, 'utf8').replaceAll('__CREDENCIAL_ID__', credId).replaceAll('__CREDENCIAL_NOME__', CREDENCIAL_NOME),
  );
  const corpo = { name: fluxo.name, nodes: fluxo.nodes, connections: fluxo.connections, settings: fluxo.settings };
  const existente = await acharFluxo(fluxo.name);
  const salvo = existente ? await api('PUT', `/workflows/${existente.id}`, corpo) : await api('POST', '/workflows', corpo);
  console.log(`${existente ? 'Atualizado' : 'Criado'}: ${salvo.id} (${salvo.name}), ativo: ${salvo.active}`);
  if (args.includes('--ativar') && !salvo.active) {
    const ativo = await api('POST', `/workflows/${salvo.id}/activate`);
    console.log(`Ativado: ${ativo.active}`);
  }
} else if (cmd === 'ver') {
  const fluxo = await acharFluxo('Obra 360 · fila de e-mail');
  if (!fluxo) {
    console.log('Fluxo não encontrado.');
  } else {
    console.log(`${fluxo.id} · ativo: ${fluxo.active} · atualizado em ${fluxo.updatedAt}`);
    const execs = await api('GET', `/executions?workflowId=${fluxo.id}&limit=10`);
    for (const e of execs.data ?? []) console.log(`${e.startedAt} · ${e.status ?? (e.finished ? 'success' : 'error')} · ${e.id}`);
  }
} else {
  console.error('Uso: node scripts/n8n/publicar-fluxo-email.mjs credencial | fluxo [--ativar] | ver');
  process.exit(1);
}
