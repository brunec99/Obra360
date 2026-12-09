import type { LocalDate } from '@/domain/long-term-plan';
import type { LobCalendar } from '@/domain/lob-calendar';
import {
  purchaseDates,
  type PackageSuggestion,
  type PurchasePackage,
  type PurchaseTag,
  type ServicePackagesCommand,
  type ServicePackagesEntry,
} from '@/domain/purchases';

/** Regras de tela da seção "Pacotes de compra" do painel do bloco da Linha de Balanço (09/12/2026, central de
 * compras, regra 3 do modelo), sem React: as linhas de cada pacote ligado com as datas, o texto da sugestão,
 * o que ainda dá para ligar e os comandos que a seção grava (a lista inteira do serviço a cada gravação, como
 * a rota /api/compras/servicos pede). */

export interface ServicePackageLine {
  packageId: string;
  name: string;
  tag: PurchaseTag;
  /** Lead time em vigor, em dias úteis: o da ligação, senão o padrão do pacote. */
  leadTimeDays: number;
  /** A ligação tem lead time próprio, diferente do padrão do pacote. */
  overridden: boolean;
  /** Entrega (véspera útil do início do primeiro bloco) e "começar até"; ausentes sem bloco lançado. */
  dueDate?: LocalDate;
  startBy?: LocalDate;
  /** "Começar até" já passou e o serviço ainda não começou. */
  late: boolean;
  /** O pacote saiu do cadastro: a ligação continua valendo, sem nome. */
  missing: boolean;
}

export const PACKAGE_MISSING_NAME = 'pacote excluído';

/** As linhas dos pacotes ligados ao serviço, na ordem das ligações, com a conta da regra 6 (a mesma do Quadro
 * de Restrições, no calendário da obra). */
export function servicePackageLines(
  entry: Pick<ServicePackagesEntry, 'start' | 'started' | 'links'>,
  packages: readonly PurchasePackage[],
  calendar: LobCalendar | undefined,
  today: LocalDate,
): ServicePackageLine[] {
  return entry.links.map(link => {
    const pkg = packages.find(p => p.id === link.packageId);
    const leadTimeDays = link.leadTimeDays ?? pkg?.leadTimeDays ?? 0;
    const dates = entry.start ? purchaseDates(entry.start, leadTimeDays, calendar) : undefined;
    return {
      packageId: link.packageId,
      name: pkg?.name ?? PACKAGE_MISSING_NAME,
      tag: pkg?.tag ?? 'mat',
      leadTimeDays,
      overridden: link.leadTimeDays !== undefined && pkg !== undefined && link.leadTimeDays !== pkg.leadTimeDays,
      ...(dates ?? {}),
      late: !!dates && !entry.started && dates.startBy < today,
      missing: !pkg,
    };
  });
}

/** Texto da sugestão (regra 4): pelo nome do serviço, ou por um serviço de mesmo nome já ligado em outra obra. */
export const suggestionLabel = (suggestion: PackageSuggestion) =>
  suggestion.reason === 'name' ? 'Sugerido pelo nome' : `Sugerido: igual na ${suggestion.workLabel || 'outra obra'}`;

/** Pacotes ativos que ainda não estão ligados ao serviço, pelo nome: as opções de "Ligar outro pacote". */
export function addablePackages(packages: readonly PurchasePackage[], entry: Pick<ServicePackagesEntry, 'links'>): PurchasePackage[] {
  const linked = new Set(entry.links.map(l => l.packageId));
  return packages
    .filter(p => p.active && !linked.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}

/** As ligações atuais no formato do comando (lead time próprio só quando existe). */
const current = (entry: Pick<ServicePackagesEntry, 'links'>): ServicePackagesCommand['packages'] =>
  entry.links.map(l => ({ packageId: l.packageId, ...(l.leadTimeDays === undefined ? {} : { leadTimeDays: l.leadTimeDays }) }));

/** Liga mais um pacote (confirmar a sugestão ou escolher na lista). Ligar tira a marca "não precisa de compra". */
export function linkCommand(
  entry: Pick<ServicePackagesEntry, 'id' | 'links'>,
  packageId: string,
  leadTimeDays?: number,
): ServicePackagesCommand {
  const packages = current(entry).filter(p => p.packageId !== packageId);
  packages.push({ packageId, ...(leadTimeDays === undefined ? {} : { leadTimeDays }) });
  return { serviceId: entry.id, packages, noPurchase: false };
}
/** Desliga um pacote; os demais ficam. */
export const unlinkCommand = (entry: Pick<ServicePackagesEntry, 'id' | 'links'>, packageId: string): ServicePackagesCommand => ({
  serviceId: entry.id,
  packages: current(entry).filter(p => p.packageId !== packageId),
  noPurchase: false,
});
/** Lead time próprio de uma ligação; `null` volta ao padrão do pacote. */
export const leadTimeCommand = (
  entry: Pick<ServicePackagesEntry, 'id' | 'links'>,
  packageId: string,
  leadTimeDays: number | null,
): ServicePackagesCommand => ({
  serviceId: entry.id,
  packages: current(entry).map(p => (p.packageId === packageId ? { packageId, ...(leadTimeDays === null ? {} : { leadTimeDays }) } : p)),
  noPurchase: false,
});
/** Marca ou desmarca "não precisa de compra" (só vale sem pacote ligado; a rota zera a marca quando há). */
export const noPurchaseCommand = (entry: Pick<ServicePackagesEntry, 'id'>, noPurchase: boolean): ServicePackagesCommand => ({
  serviceId: entry.id,
  packages: [],
  noPurchase,
});
