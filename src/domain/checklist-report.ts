import {
  isIsoDay,
  isSkippedRun,
  nonConformities,
  shiftDay,
  type ChecklistData,
  type ChecklistEquipment,
  type ChecklistModel,
  type ChecklistRun,
} from './equipment-checklist';

/** Relatório em PDF do checklist de equipamentos (aba 3.2, 01/12/2026, pedido da equipe de SST: "Relatório em PDF
 * do checklist preenchido: ter opção de importar o preenchimento diário com foto e assinatura bem como as
 * tratativas quando solicitado para apresentar em fiscalização"). As inspeções de um período, agrupadas por
 * equipamento, cada uma com as respostas, as fotos, a assinatura do operador e a tratativa do TST de cada não
 * conformidade. Aqui ficam as opções (o que vai na URL da folha de impressão), a validação do período e a
 * seleção e ordem das inspeções. Puro, sem banco. */

export interface ChecklistReportOptions {
  /** Período pela data da inspeção, as duas pontas incluídas (AAAA-MM-DD). */
  from: string;
  to: string;
  /** Só um equipamento ou só um checklist (modelo); ausente = todos. */
  equipmentId?: string;
  modelId?: string;
  /** Só as inspeções com ao menos um item não conforme (tira também as marcas "não se aplica"). */
  onlyNc: boolean;
  /** Leva as fotos das inspeções. A assinatura vai sempre. */
  photos: boolean;
}

/** O período vai até um ano (366 dias, para caber o ano bissexto): mais que isso pesa demais na impressão. */
export const CHECKLIST_REPORT_MAX_DAYS = 366;
/** Teto de registros (inspeções e marcas) que o relatório lê; acima dele, o PDF avisa e mostra os primeiros. */
export const CHECKLIST_REPORT_MAX_RUNS = 1500;

/** Os arquivos de uma inspeção em URLs assinadas: a assinatura sempre, as fotos só quando o relatório leva fotos. */
export interface ChecklistReportFiles {
  signatureUrl: string | null;
  photos: { id: string; url: string }[];
}
/** O que `/api/checklist/relatorio` devolve. `authors`: o nome de quem registrou pela tela ou escreveu tratativa
 * (só o nome, pelo id). O segredo do link do operador nunca vai (`publicToken` vazio). */
export type ChecklistReportResponse =
  | { available: false }
  | {
      available: true;
      work?: { code: string; name: string };
      today: string;
      models: ChecklistModel[];
      equipment: ChecklistEquipment[];
      runs: ChecklistRun[];
      files: Record<string, ChecklistReportFiles>;
      /** O período tinha mais de `CHECKLIST_REPORT_MAX_RUNS` registros: só os primeiros vieram. */
      truncated: boolean;
      authors: Record<string, string>;
    };

const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Quantos dias o período tem, contando as duas pontas (01/11 a 30/11 = 30). */
export const reportRangeDays = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

/** O período padrão: do dia 1º do mês de hoje até hoje. */
export function defaultReportOptions(today: string): ChecklistReportOptions {
  return { from: firstOfMonth(today), to: today, onlyNc: false, photos: true };
}

/** Os atalhos de período da janela: este mês (até hoje), o mês passado inteiro e os últimos 30 dias (hoje incluído). */
export function reportPresets(today: string): { label: string; from: string; to: string }[] {
  const lastMonthEnd = shiftDay(firstOfMonth(today), -1);
  return [
    { label: 'Este mês', from: firstOfMonth(today), to: today },
    { label: 'Mês passado', from: firstOfMonth(lastMonthEnd), to: lastMonthEnd },
    { label: 'Últimos 30 dias', from: shiftDay(today, -29), to: today },
  ];
}

/** O que há de errado no período, em texto pronto para a tela, ou null. */
export function reportRangeError(from: string, to: string): string | null {
  if (!from || !to) return 'Informe as duas datas do período.';
  if (!isIsoDay(from)) return 'A data inicial do período é inválida.';
  if (!isIsoDay(to)) return 'A data final do período é inválida.';
  if (from > to) return 'A data inicial do período é depois da final.';
  if (reportRangeDays(from, to) > CHECKLIST_REPORT_MAX_DAYS)
    return `O período vai até ${CHECKLIST_REPORT_MAX_DAYS} dias. Escolha um intervalo menor.`;
  return null;
}

/** As opções na URL: `de` e `ate` sempre; `equipamento` e `checklist` só quando escolhidos; `nc=1` só com não
 * conformidade; `fotos=0` sem fotos (o padrão é levar). */
export function reportSearchParams(options: ChecklistReportOptions): URLSearchParams {
  const params = new URLSearchParams({ de: options.from, ate: options.to });
  if (options.equipmentId) params.set('equipamento', options.equipmentId);
  if (options.modelId) params.set('checklist', options.modelId);
  if (options.onlyNc) params.set('nc', '1');
  if (!options.photos) params.set('fotos', '0');
  return params;
}

/** O endereço da folha de impressão do relatório: `/imprimir/checklist/<obra>/relatorio?de=…&ate=…`. */
export const reportPrintPath = (workId: string, options: ChecklistReportOptions) =>
  `/imprimir/checklist/${encodeURIComponent(workId)}/relatorio?${reportSearchParams(options)}`;

type RawReportParams = URLSearchParams | Record<string, string | string[] | undefined>;
const readParam = (raw: RawReportParams, name: string): string => {
  const value =
    typeof (raw as URLSearchParams).get === 'function'
      ? (raw as URLSearchParams).get(name)
      : ([] as (string | undefined)[]).concat((raw as Record<string, string | string[] | undefined>)[name])[0];
  return (value ?? '').trim();
};
/** Os ids do banco são texto (UUID ou parecido): nada de espaço, barra ou caractere de controle. */
const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Lê as opções da URL (da página, `searchParams`, ou da rota, `URLSearchParams`). Sem `de`, o dia 1º do mês de
 * `ate` (ou de hoje); sem `ate`, hoje. Data inválida, período invertido ou maior que um ano viram erro, com a
 * mensagem para mostrar (a rota responde 400). */
export function parseReportParams(
  raw: RawReportParams,
  today: string,
): { ok: true; options: ChecklistReportOptions } | { ok: false; error: string } {
  const to = readParam(raw, 'ate') || today;
  const from = readParam(raw, 'de') || (isIsoDay(to) ? firstOfMonth(to) : firstOfMonth(today));
  const error = reportRangeError(from, to);
  if (error) return { ok: false, error };
  const equipmentId = readParam(raw, 'equipamento');
  const modelId = readParam(raw, 'checklist');
  if (equipmentId && !ID.test(equipmentId)) return { ok: false, error: 'O equipamento escolhido é inválido.' };
  if (modelId && !ID.test(modelId)) return { ok: false, error: 'O checklist escolhido é inválido.' };
  return {
    ok: true,
    options: {
      from,
      to,
      ...(equipmentId ? { equipmentId } : {}),
      ...(modelId ? { modelId } : {}),
      onlyNc: readParam(raw, 'nc') === '1',
      photos: readParam(raw, 'fotos') !== '0',
    },
  };
}

export interface ChecklistReportGroup {
  equipmentId: string;
  /** O equipamento cadastrado; null se não está mais na obra (o PDF mostra "Equipamento removido"). */
  equipment: ChecklistEquipment | null;
  /** As inspeções e as marcas "não se aplica" do equipamento: por checklist (nome do modelo), depois pelo dia e
   * pela hora de gravação. */
  runs: ChecklistRun[];
}
export interface ChecklistReportSummary {
  /** Equipamentos com algum registro no relatório. */
  equipment: number;
  /** Inspeções de verdade (sem as marcas "não se aplica"). */
  inspections: number;
  /** Inspeções com ao menos um item não conforme. */
  withNc: number;
  /** Itens não conformes, somando as inspeções, e quantos deles já têm a tratativa do TST. */
  ncItems: number;
  ncTreated: number;
  /** Marcas "não se aplica" do período (zero com "só não conformidade"). */
  skipped: number;
}
export interface ChecklistReport {
  groups: ChecklistReportGroup[];
  summary: ChecklistReportSummary;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });

/** As inspeções do relatório: o período, o equipamento, o checklist e "só não conformidade" das opções. Agrupa por
 * equipamento (nome, com os números em ordem: "Betoneira 2" antes de "Betoneira 10") e, dentro dele, ordena pelo
 * nome atual do checklist (o do dia, se o modelo saiu da lista), pelo dia e pela hora de gravação. As marcas "não
 * se aplica" entram na mesma ordem, como linhas curtas, menos com "só não conformidade". */
export function reportRuns(data: ChecklistData, options: ChecklistReportOptions): ChecklistReport {
  const equipmentById = new Map(data.equipment.map(e => [e.id, e]));
  const modelName = new Map(data.models.map(m => [m.id, m.name]));
  const runs = data.runs.filter(
    run =>
      run.doneOn >= options.from &&
      run.doneOn <= options.to &&
      (!options.equipmentId || run.equipmentId === options.equipmentId) &&
      (!options.modelId || run.modelId === options.modelId) &&
      (!options.onlyNc || nonConformities(run) > 0),
  );
  const byEquipment = new Map<string, ChecklistRun[]>();
  for (const run of runs) {
    const list = byEquipment.get(run.equipmentId);
    if (list) list.push(run);
    else byEquipment.set(run.equipmentId, [run]);
  }
  const nameOfModel = (run: ChecklistRun) => modelName.get(run.modelId) ?? run.modelName;
  const groups: ChecklistReportGroup[] = [...byEquipment.entries()]
    .map(([equipmentId, list]) => ({
      equipmentId,
      equipment: equipmentById.get(equipmentId) ?? null,
      runs: list
        .slice()
        .sort(
          (a, b) =>
            byName(nameOfModel(a), nameOfModel(b)) ||
            a.modelId.localeCompare(b.modelId) ||
            a.doneOn.localeCompare(b.doneOn) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id),
        ),
    }))
    .sort(
      (a, b) =>
        // O equipamento removido vai para o fim.
        Number(!a.equipment) - Number(!b.equipment) ||
        byName(a.equipment?.name ?? '', b.equipment?.name ?? '') ||
        a.equipmentId.localeCompare(b.equipmentId),
    );
  const summary: ChecklistReportSummary = { equipment: groups.length, inspections: 0, withNc: 0, ncItems: 0, ncTreated: 0, skipped: 0 };
  for (const run of runs) {
    if (isSkippedRun(run)) {
      summary.skipped += 1;
      continue;
    }
    summary.inspections += 1;
    const nc = run.answers.filter(a => a.answer === 'nc');
    if (nc.length) summary.withNc += 1;
    summary.ncItems += nc.length;
    summary.ncTreated += nc.filter(a => a.treatment).length;
  }
  return { groups, summary };
}

/** Os ids de quem aparece por nome no relatório: quem registrou pela tela (o QR não tem login) e quem escreveu
 * tratativa. Sem repetição, na ordem em que aparecem. */
export function reportAuthorIds(runs: readonly ChecklistRun[]): string[] {
  const ids = new Set<string>();
  for (const run of runs) {
    if (run.source === 'app' && run.createdBy) ids.add(run.createdBy);
    for (const answer of run.answers) if (answer.answer === 'nc' && answer.treatment?.by) ids.add(answer.treatment.by);
  }
  return [...ids];
}
