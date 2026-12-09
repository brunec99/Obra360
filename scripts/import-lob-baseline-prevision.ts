/**
 * Grava, na Linha de Balanço de uma obra JÁ carregada, uma linha de base manual com a linha de base
 * ATIVA do Prevision (09/12/2026). A carga pela API GraphQL (23/11/2026) gravou como linha de base as
 * datas atuais do Prevision no dia da carga, então o IDP saía contra o próprio cronograma. As regras
 * ficam em `src/domain/lob-prevision-baseline.ts`; aqui só a leitura, o relatório e a gravação.
 *
 * Uso:
 *   node --import tsx scripts/import-lob-baseline-prevision.ts --prevision <id da obra no Prevision> --obra <código>
 *     --actor <profileId> [--nome "<nome da linha de base>"] [--env-file .env.local] [--apply]
 *
 * Lê as atividades pela API REST do Prevision (`PREVISION_API_TOKEN`, a mesma da tela Integrações) e casa
 * cada bloco da obra com a atividade de mesmo serviço e lote. Bloco sem linha de base no Prevision fica
 * fora da foto (o IDP o conta pelas datas atuais). A linha de base nova vira a referência do IDP (manual
 * mais recente), a menos que outra esteja escolhida no seletor da tela.
 *
 * Sem --apply é SIMULAÇÃO: mostra quantos blocos casam, quantos entram na foto, os sem par, e o IDP da obra
 * hoje e com a linha de base nova. Com --apply grava a linha de base (uma linha em `lob_baselines`,
 * reversível pela gaveta "Linhas de base" da tela).
 *
 * Ambiente: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e PREVISION_API_TOKEN, do processo ou de
 * --env-file. Nenhum segredo é impresso.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { LOB_LIMITS, normalizeName } from '../src/domain/lob';
import { buildPrevisionBaseline } from '../src/domain/lob-prevision-baseline';
import { formatIdp, lobPerformance, weightingLabel, type LobPerformance } from '../src/domain/lob-performance';
import type { LobMutation, LobTable } from '../src/application/use-cases/lob-commands';
import { applyLobMutation, loadLobWithCosts } from '../src/infrastructure/repositories/supabase/lob-repository';
import { getServiceClient } from '../src/infrastructure/repositories/supabase/client';
import { listActivities } from '../src/infrastructure/integrations/prevision/client';

const USAGE =
  'Uso: node --import tsx scripts/import-lob-baseline-prevision.ts --prevision <id> --obra <código> --actor <profileId> [--nome <nome>] [--env-file .env.local] [--apply]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values } = (() => {
  try {
    return parseArgs({
      options: {
        prevision: { type: 'string' },
        obra: { type: 'string' },
        actor: { type: 'string' },
        nome: { type: 'string' },
        'env-file': { type: 'string' },
        apply: { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    return fail(`${(error as Error).message}\n${USAGE}`);
  }
})();

const envFile = values['env-file'] ?? '.env.local';
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
else if (values['env-file']) fail(`Arquivo de ambiente não encontrado: ${envFile}`);
if (!values.prevision || !/^\d+$/.test(values.prevision) || !values.obra || !values.actor) fail(USAGE);
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)
  fail('Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (no ambiente ou em --env-file).');
if (!process.env.PREVISION_API_TOKEN) fail('Defina PREVISION_API_TOKEN (a chave da API REST do Prevision, a mesma da tela Integrações).');

const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const EMPTY = (): Record<LobTable, never[]> => ({
  locals: [],
  services: [],
  activities: [],
  dependencies: [],
  baselines: [],
  launches: [],
  measurements: [],
  items: [],
  photos: [],
  costs: [],
});
const describe = (p: LobPerformance) =>
  p.point
    ? `${p.point.real.toFixed(1)}% ÷ ${p.point.planned.toFixed(1)}% = IDP ${p.point.idp === undefined ? '—' : formatIdp(p.point.idp)} em ${br(p.point.date)} (medição nº ${p.point.number}, contra “${p.baseline?.name ?? 'cronograma atual'}”, ${weightingLabel(p.weights.mode)})`
    : `sem IDP (${p.status})`;

async function main() {
  const client = getServiceClient();
  const works = await client.from('works').select('id, name, code');
  if (works.error) fail(`Não foi possível ler as obras: ${works.error.message}`);
  const work = works.data.find(w => w.code === values.obra) ?? fail(`Obra ${values.obra} não encontrada.`);
  const actor = await client.from('profiles').select('id, name, role').eq('id', values.actor!).maybeSingle();
  if (actor.error || !actor.data) fail(`Perfil ${values.actor} não encontrado.`);
  console.log(`Obra: ${work.name} (${work.code}) · Ator: ${actor.data.name} (${actor.data.role})`);

  const { data } = await loadLobWithCosts(work.id);
  if (!data.activities.length) fail(`${work.name} não tem blocos na Linha de Balanço. Nada a fazer.`);
  if (data.baselines.length >= LOB_LIMITS.baselines)
    fail(`${work.name} já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma na tela antes.`);

  const now = new Date();
  const name = values.nome ?? `Prevision — linha de base ativa (${br(now.toISOString())})`;
  if (data.baselines.some(b => normalizeName(b.name) === normalizeName(name)))
    fail(`Já existe a linha de base “${name}”. Informe outro nome em --nome.`);

  const { rows, skipped } = await listActivities(values.prevision!);
  console.log(
    `Prevision (REST): ${rows.length} atividades lidas${skipped ? `, ${skipped} inválidas ignoradas` : ''}; ${rows.filter(r => r.baselineStart && r.baselineEnd).length} com linha de base.`,
  );

  const built = buildPrevisionBaseline(data, rows, {
    id: randomUUID(),
    workId: work.id,
    name,
    actorId: actor.data.id,
    now: now.toISOString(),
  });
  console.log(
    `Blocos da obra: ${data.activities.length} · com atividade no Prevision: ${built.matched} · na foto: ${built.withBase} · sem linha de base lá: ${built.matched - built.withBase} · sem par: ${built.unmatched.length}`,
  );
  for (const u of built.unmatched.slice(0, 20)) console.log(`  sem par: ${u}`);
  if (built.unmatched.length > 20) console.log(`  … e mais ${built.unmatched.length - 20}`);
  if (!built.withBase) fail('Nenhum bloco com linha de base no Prevision. Nada foi gravado.');
  const changed = built.baseline.snapshot.filter(e => {
    const a = data.activities.find(x => x.id === e.activityId)!;
    return a.start !== e.start || a.durationDays !== e.durationDays;
  }).length;
  console.log(`Blocos cuja linha de base difere das datas atuais: ${changed} de ${built.withBase}.`);
  console.log(`IDP hoje:                 ${describe(lobPerformance(data))}`);
  console.log(`IDP com “${name}”: ${describe(lobPerformance({ ...data, baselines: [...data.baselines, built.baseline] }))}`);

  if (!values.apply) {
    console.log('\nSimulação. Rode de novo com --apply para gravar a linha de base.');
    return;
  }
  const mutation: LobMutation = {
    workId: work.id,
    insert: { ...EMPTY(), baselines: [built.baseline] },
    update: EMPTY(),
    delete: EMPTY(),
    removeFiles: [],
  };
  await applyLobMutation(mutation);
  console.log(`\nGravada a linha de base “${name}” (${built.withBase} blocos, id ${built.baseline.id}).`);
}

main().catch(error => fail(`Falha: ${(error as Error).message}`));
