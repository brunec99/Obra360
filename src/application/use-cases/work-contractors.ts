import type { WorkContractorCommand } from '@/domain/hub-contractors';

/** Validação dos comandos de `POST /api/work-contractors` (10/12/2026, etapa 2: empreiteiros ligados ao Hub). */
const text = (value: unknown, field: string) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Campo obrigatório: ${field}.`);
  return value.trim();
};

export function parseWorkContractorCommand(input: unknown): WorkContractorCommand {
  const body = (input ?? {}) as Record<string, unknown>;
  const workId = text(body.workId, 'workId');
  switch (body.type) {
    case 'link_contractor':
      return { type: 'link_contractor', workId, company: text(body.company, 'company'), hubId: text(body.hubId, 'hubId') };
    case 'link_contractors': {
      if (!Array.isArray(body.links) || !body.links.length || body.links.length > 500) throw new Error('Lote de ligações inválido.');
      const links = body.links.map(item => {
        const pair = (item ?? {}) as Record<string, unknown>;
        return { company: text(pair.company, 'company'), hubId: text(pair.hubId, 'hubId') };
      });
      return { type: 'link_contractors', workId, links };
    }
    case 'unlink_contractor':
      return { type: 'unlink_contractor', workId, company: text(body.company, 'company') };
    default:
      throw new Error('Comando inválido.');
  }
}
