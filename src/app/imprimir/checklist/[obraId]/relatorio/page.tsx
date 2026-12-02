import { parseReportParams } from '@/domain/checklist-report';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { ChecklistReportPrint } from '@/modules/checklist/report-print';

export const metadata = { title: 'Relatório do checklist de equipamentos' };

/** O relatório em PDF do checklist de equipamentos (01/12/2026), para apresentar em fiscalização. Fora do layout
 * do sistema (sem lateral nem cabeçalho) para imprimir só o relatório. O login e o módulo seguem exigidos pelo
 * proxy (a folha segue a regra da aba de origem), e os dados vêm de /api/checklist/relatorio, que confere o
 * acesso à obra. `?de=AAAA-MM-DD&ate=AAAA-MM-DD`, mais `equipamento`, `checklist`, `nc=1` e `fotos=0`. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ obraId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ obraId }, raw] = await Promise.all([params, searchParams]);
  const parsed = parseReportParams(raw, todayInSaoPaulo());
  return parsed.ok ? (
    <ChecklistReportPrint workId={obraId} options={parsed.options} />
  ) : (
    <ChecklistReportPrint workId={obraId} invalid={parsed.error} />
  );
}
