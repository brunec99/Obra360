/** Chamado pelo Next uma vez, quando o servidor sobe. Inicia o agendador do resumo semanal por e-mail
 * (12/11/2026), a conferência das listas de presença do grupo (03/12/2026), o aviso de empresa sem ligação com o
 * Sienge (14/12/2026), a leitura semanal do Controle de custos (19/12/2026) e o lembrete do Diário de Obra às 10h e às
 * 15h (20/12/2026): no runtime Node, em produção, fora do build (`weeklySchedulerEnabled`). O módulo é importado aqui
 * dentro, e não no topo, para o runtime Edge não carregar código de Node. Falhar aqui não pode impedir o servidor de
 * subir. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const { startWeeklySummaryScheduler } = await import('./infrastructure/weekly-summary-scheduler');
    startWeeklySummaryScheduler();
  } catch (cause) {
    console.error(
      JSON.stringify({ level: 'error', route: 'instrumentation', message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }
  // 03/12/2026: conferência das listas de presença que a VM do WhatsApp vê nos grupos das obras.
  try {
    const { startPresenceGroupScheduler } = await import('./infrastructure/presence-group-scheduler');
    startPresenceGroupScheduler();
  } catch (cause) {
    console.error(
      JSON.stringify({ level: 'error', route: 'instrumentation', message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }
  // 14/12/2026: empresas da lista de presença sem ligação com o Sienge (número no item 3.4 e e-mail do dia ao admin).
  try {
    const { startSiengeUnlinkedScheduler } = await import('./infrastructure/sienge-unlinked-scheduler');
    startSiengeUnlinkedScheduler();
  } catch (cause) {
    console.error(
      JSON.stringify({ level: 'error', route: 'instrumentation', message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }
  // 19/12/2026: leitura semanal do Controle de custos (aba 2.1): segunda-feira às 7h, foto da semana e e-mail por obra.
  try {
    const { startCostControlScheduler } = await import('./infrastructure/cost-control-scheduler');
    startCostControlScheduler();
  } catch (cause) {
    console.error(
      JSON.stringify({ level: 'error', route: 'instrumentation', message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }
  // 20/12/2026: lembrete do Diário de Obra às 10h e às 15h para os responsáveis marcados em Configurações da obra.
  try {
    const { startDailyReminderScheduler } = await import('./infrastructure/daily-reminder-scheduler');
    startDailyReminderScheduler();
  } catch (cause) {
    console.error(
      JSON.stringify({ level: 'error', route: 'instrumentation', message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }
}
