/**
 * Apropria os custos da Linha de Balanço (visão Custos do longo prazo) pelos pesos de orçamento do
 * Prevision (02/12/2026). Cada item do Sienge já carregado na visão Custos é repartido entre os pacotes
 * de serviço na proporção em que o Prevision o liga às atividades de cada serviço; o que o Prevision
 * não distribui fica "não apropriado". As regras ficam em `src/domain/lob-prevision-costs.ts`.
 *
 * Uso:
 *   node --import tsx scripts/import-lob-costs-prevision.ts --prevision <id da obra no Prevision> --obra <código>
 *     --actor <profileId> [--json <arquivo>] [--salvar-json <arquivo>] [--backup <arquivo>]
 *     [--env-file .env.local] [--apply]
 *
 * Pré-requisitos: a obra já tem os itens do Sienge na visão Custos ("Buscar do Sienge" ou carga direta)
 * e os pacotes da Linha de Balanço têm os mesmos nomes dos serviços do Prevision (é assim quando a
 * Linha de Balanço veio do Prevision). Pode ser rodado de novo quando os pesos mudarem no Prevision:
 * as linhas de mesmo código são somadas e repartidas outra vez. A apropriação feita à mão nos itens
 * que o Prevision distribui é substituída; os demais itens não mudam.
 *
 * Sem --apply é SIMULAÇÃO. Com --apply, antes de gravar, guarda os itens de custo de hoje em
 * --backup (padrão: custos-<obra>-antes-<data e hora>.json na pasta atual) e grava pelo mesmo comando
 * `save_costs` da tela, em lotes. A chave do Prevision vem de PREVISION_GRAPHQL_TOKEN; o banco, de
 * NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY. Nenhum segredo é impresso.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { LOB_LIMITS } from '../src/domain/lob';
import {
  planPrevisionCosts,
  previsionCostChanges,
  previsionShares,
  PREVISION_ZERO_DESCRIPTION,
  zeroCostPackages,
  type PrevisionBudget,
} from '../src/domain/lob-prevision-costs';
import { fetchPrevisionGraphqlBudget } from '../src/infrastructure/integrations/prevision/graphql';
import { parseLobCommand, planLobCommand } from '../src/application/use-cases/lob-commands';
import { applyLobMutation, loadLobWithCosts } from '../src/infrastructure/repositories/supabase/lob-repository';
import { getServiceClient } from '../src/infrastructure/repositories/supabase/client';

const USAGE =
  'Uso: node --import tsx scripts/import-lob-costs-prevision.ts --prevision <id> --obra <código> --actor <profileId> [--json <arquivo>] [--salvar-json <arquivo>] [--backup <arquivo>] [--env-file .env.local] [--apply]';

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
        json: { type: 'string' },
        'salvar-json': { type: 'string' },
        backup: { type: 'string' },
        'env-file': { type: 'string' },
        apply: { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    fail(`${(error as Error).message}\n${USAGE}`);
  }
})();
const envFile = values['env-file'] ?? '.env.local';
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
else if (values['env-file']) fail(`Arquivo de ambiente não encontrado: ${envFile}`);
if (!values.prevision || !values.obra || !values.actor) fail(USAGE);
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)
  fail('Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (no ambiente ou em --env-file).');

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—';

async function main() {
  const client = getServiceClient();
  const works = await client.from('works').select('id, name, code');
  if (works.error) fail(`Falha ao ler as obras: ${works.error.message}`);
  const work = (works.data as { id: string; name: string; code: string }[]).find(w => w.code.toLowerCase() === values.obra!.toLowerCase());
  if (!work) fail(`Obra ${values.obra} não encontrada.`);
  const actor = await client.from('profiles').select('id, name, role').eq('id', values.actor!).maybeSingle();
  if (actor.error || !actor.data) fail(`Perfil ${values.actor} não encontrado.`);
  console.log(`Obra: ${work.name} (${work.code}) · Ator: ${actor.data.name} (${actor.data.role}) · Prevision ${values.prevision}`);

  const budget: PrevisionBudget = values.json
    ? (JSON.parse(fs.readFileSync(values.json, 'utf8')) as PrevisionBudget)
    : await fetchPrevisionGraphqlBudget(values.prevision!);
  if (values['salvar-json']) fs.writeFileSync(values['salvar-json'], JSON.stringify(budget));
  if (!budget.weights.length) fail('O Prevision não tem pesos de orçamento nesta obra: nada a apropriar.');

  const { data, costsAvailable } = await loadLobWithCosts(work.id);
  if (!costsAvailable) fail('A visão Custos não está disponível neste banco (migração 0044).');
  const shares = previsionShares(budget, data.services);
  const plan = planPrevisionCosts(data.costs, shares);
  const zero = zeroCostPackages(
    plan,
    data.activities.map(a => a.serviceId),
  );
  const changes = previsionCostChanges(plan, randomUUID, zero);

  const previsionTotal = budget.reports.reduce(
    (s, r) => s + r.items.reduce((t, i) => t + (/^\d+$/.test(i.code.trim()) ? i.totalCost : 0), 0),
    0,
  );
  const previsionApportioned = budget.activityCosts.reduce((s, c) => s + c, 0);
  const total = data.costs.reduce((s, c) => s + c.amount, 0);
  const finalCount = data.costs.length + changes.upsert.filter(u => !data.costs.some(c => c.id === u.id)).length - changes.remove.length;
  console.log(
    `\nPrevision: ${budget.reports.length} planilhas, ${money(previsionTotal)} no orçamento, ${money(previsionApportioned)} distribuídos nas atividades (${pct(previsionApportioned, previsionTotal)}).`,
  );
  if (shares.unknownReports.length)
    console.log(`  Planilhas sem número de unidade construtiva (fora): ${shares.unknownReports.join('; ')}`);
  if (shares.missingServices.length)
    console.log(`  Serviços do Prevision sem pacote de mesmo nome (peso fora): ${shares.missingServices.join('; ')}`);
  console.log(`Obra 360: ${data.costs.length} itens de custo, ${money(total)}.`);
  console.log(
    `  Repartidos pelo Prevision: ${plan.apportioned.length} itens → ${money(plan.toPackages)} em ${plan.byPackage.size} de ${data.services.length} pacotes.`,
  );
  console.log(`  Ficam como estão: ${plan.untouched.length} itens (${money(plan.untouched.reduce((s, c) => s + c.amount, 0))}).`);
  console.log(`  Não apropriado depois: ${money(total - plan.toPackages)}.`);
  console.log(
    `  Gravação: ${changes.upsert.length} linhas a gravar, ${changes.remove.length} a apagar; a obra fica com ${finalCount} itens (teto ${LOB_LIMITS.costItems}).`,
  );
  if (zero.length) {
    const names = zero.map(id => data.services.find(s => s.id === id)?.name ?? id);
    console.log(`  Pacotes que o Prevision deixa sem custo (ganham "${PREVISION_ZERO_DESCRIPTION}", R$ 0): ${names.join('; ')}`);
  }
  console.log('\nPacote · custo · peso');
  for (const service of [...data.services].sort((a, b) => (plan.byPackage.get(b.id) ?? 0) - (plan.byPackage.get(a.id) ?? 0))) {
    const amount = plan.byPackage.get(service.id) ?? 0;
    console.log(`  ${service.name} · ${money(amount)} · ${pct(amount, plan.toPackages)}`);
  }
  const unmatched = plan.untouched.filter(c => c.code && /^UC\d+ /.test(c.code));
  if (unmatched.length)
    console.log(`\nItens do Sienge que o Prevision não distribui (${unmatched.length}): ${unmatched.map(c => c.code).join(', ')}`);
  if (finalCount > LOB_LIMITS.costItems) fail(`A obra passaria do teto de ${LOB_LIMITS.costItems} itens de custo. Nada foi gravado.`);
  if (!values.apply) {
    console.log('\nSIMULAÇÃO: nada foi gravado. Rode de novo com --apply para gravar.');
    return;
  }
  if (!changes.upsert.length && !changes.remove.length) {
    console.log('\nNada a gravar: a visão Custos já está nos pesos do Prevision.');
    return;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = values.backup ?? `custos-${work.code}-antes-${stamp}.json`;
  fs.writeFileSync(backup, JSON.stringify({ workId: work.id, savedAt: new Date().toISOString(), costs: data.costs }, null, 1));
  console.log(`\nItens de hoje guardados em ${backup}.`);

  // Em lotes do tamanho que o `save_costs` aceita, recarregando a obra entre um e outro.
  const batch = LOB_LIMITS.costBatch;
  const rounds = Math.max(Math.ceil(changes.upsert.length / batch), Math.ceil(changes.remove.length / batch));
  for (let round = 0; round < rounds; round++) {
    const current = round ? (await loadLobWithCosts(work.id)).data : data;
    const command = parseLobCommand({
      type: 'save_costs',
      workId: work.id,
      upsert: changes.upsert.slice(round * batch, (round + 1) * batch),
      remove: changes.remove.slice(round * batch, (round + 1) * batch),
    });
    const mutation = planLobCommand(current, command, { actorId: actor.data.id, now: new Date().toISOString(), newId: randomUUID });
    await applyLobMutation(mutation);
    console.log(`Lote ${round + 1} de ${rounds}: ${mutation.summary?.saved ?? 0} gravados, ${mutation.summary?.removed ?? 0} apagados.`);
  }
  const after = (await loadLobWithCosts(work.id)).data.costs;
  const apportioned = after.filter(c => c.serviceId).reduce((s, c) => s + c.amount, 0);
  console.log(
    `\nConferido no banco: ${after.length} itens, ${money(after.reduce((s, c) => s + c.amount, 0))} no total, ${money(apportioned)} apropriados.`,
  );
}

main().catch(error => fail(error instanceof Error ? (error.stack ?? error.message) : String(error)));
