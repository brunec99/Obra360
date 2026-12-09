export const wagonLabel = (number: number) => `Vagão ${String(number).padStart(2, '0')}`;
export function formatDate(value: string) {
  return value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4);
}
export function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(
    new Date(value),
  );
}
export const statusLabels = {
  terminal: 'Terminal',
  in_production: 'Em produção',
  restricted: 'Com restrição',
  not_started: 'Não iniciado',
};
export const activityLabels = { not_started: 'Não iniciada', in_progress: 'Em andamento', completed: 'Concluída' };
export const releaseLabels = { initial: 'Inicial', normal: 'Normal', exceptional: 'Excepcional' };
export const roleLabels = { manager: 'Gestor', planner: 'Planejador', viewer: 'Consulta', admin: 'Admin' };
export const boardStatusLabels = { identificada: 'Identificada', em_tratativa: 'Em tratativa', resolvida: 'Resolvida' };
export const workPath = (workId: string, section = 'vagoes') => `/obras/${encodeURIComponent(workId)}/${section}`;
export const planningPath = (workId: string) => workPath(workId);
/** Aba 3.2 da obra abrindo o preenchimento de um checklist (09/12/2026, pedido da equipe de SST: clicar no vencido
 * do dashboard leva ao preenchimento). A tela lê `preencher` (equipamento) e `checklist` (modelo). */
export const checklistFillPath = (workId: string, equipmentId: string, modelId: string) =>
  `${workPath(workId, 'checklist')}?preencher=${encodeURIComponent(equipmentId)}&checklist=${encodeURIComponent(modelId)}`;
export const wagonPath = (workId: string, wagonId: string) => `/obras/${encodeURIComponent(workId)}/vagoes/${encodeURIComponent(wagonId)}`;
