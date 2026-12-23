import type { Command } from './use-cases/commands';
import { SAFETY_RESOLVE_PERMISSION } from '../domain/safety';
import { CHECKLIST_EMBARGO_PERMISSION } from '../domain/checklist-streak';
import { PRESENCE_NOTICE_PERMISSION } from '../domain/presence';
import { STOCK_ENTRY_NOTICE_PERMISSION } from '../domain/stock-entry';
import { SIENGE_UNLINKED_NOTICE_PERMISSION } from '../domain/sienge-crew-match';

/** Acesso aos módulos da obra. Abertos a todos que têm a obra: a lista de obras, o dashboard (aba 0) e as
 * configurações da obra. Os demais — inclusive o curto prazo e a terminalidade desde 08/11/2026 e, desde
 * 12/11/2026, a segurança do trabalho, o checklist de equipamentos e o Quadro de Restrições (migração 0049,
 * que manteve quem já usava) — ficam com quem desenvolve, com os admins e com quem tem o módulo liberado
 * pelo admin. Ser desenvolvedor não é um papel: soma-se ao papel (consulta, planejador, gestor, admin) e às
 * obras liberadas, que continuam valendo. Funções puras: o proxy, as rotas e os testes usam as mesmas. */

/** Primeiro admin, provisionado no primeiro login; também o desenvolvedor quando `DEVELOPER_EMAILS` falta. */
export const BOOTSTRAP_ADMIN_EMAIL = 'bruno.engenharia@atrincorporadora.com.br';

export const RESTRICTED_MODULE_MESSAGE = 'Módulo não liberado para você. Peça a liberação a um administrador.';

/** Seções da obra liberadas por pessoa. Ficam abertas `dashboard` e `configuracoes`. `restricoes` (o Kanban, antes
 * dentro de `vagoes`), `seguranca` e `checklist` entraram em 12/11/2026, a pedido do usuário. Curto prazo e
 * terminalidade entraram aqui em 08/11/2026, a pedido do usuário; quem já os usava foi mantido (migração 0042).
 * O histograma (aba 7) e o controle de produtividade (aba 8) nasceram aqui em 11/11/2026, e o Diário de Obra
 * (3.4), em 24/11/2026. O Estoque (3.5) nasceu aqui em 30/11/2026, e o Controle de custos (2.1), em 19/12/2026. */
export const RESTRICTED_SECTIONS = [
  'longo-prazo',
  'vagoes',
  'medio-prazo',
  'curto-prazo',
  'restricoes',
  'custos',
  'terminalidade',
  'histograma',
  'produtividade',
  'diario',
  'estoque',
  // 09/12/2026: a central de compras; desde 15/12/2026 o cronograma de suprimentos (aba "Suprimentos" do Dashboard
  // geral). Não é tela da obra, mas a liberação é a mesma. A chave continua `compras` para não mexer nas liberações.
  'compras',
  'seguranca',
  'checklist',
  'federacao',
  'ifc',
  'dividas',
  'importar',
] as const;

/** APIs que só servem às seções restritas. `/api/history` é lido pelo vagão e pelo médio prazo. A terminalidade
 * inclui `/api/terminalidade/campo`, de onde o modo de campo (`/campo/terminalidade`, fora do proxy) lê os dados. */
export const RESTRICTED_API_PREFIXES = [
  '/api/long-term-plan',
  '/api/lob',
  '/api/prevision',
  '/api/ifc',
  '/api/history',
  '/api/pendencias',
  '/api/curto-prazo',
  // 19/12/2026. O Controle de custos (2.1): orçado, realizado e tendência lidos do Sienge.
  '/api/custos',
  '/api/terminalidade',
  '/api/histograma',
  '/api/produtividade',
  // 24/11/2026. O modo de campo (`/campo/diario`, fora do proxy) lê e grava por estas mesmas rotas.
  '/api/diario',
  // 30/11/2026. A folha de etiquetas (`/imprimir/estoque/<obra>`) segue a mesma liberação, pela regra das folhas.
  '/api/estoque',
  // 15/12/2026. O cronograma de suprimentos (aba Suprimentos do Dashboard geral, Configurações › Suprimentos e Macrofluxo
  // padrão); `/api/suprimentos/obra` também é de quem tem o longo prazo (aviso e painel do bloco da Linha de Balanço).
  '/api/suprimentos',
  // 12/11/2026. `/api/seguranca/campo` (modo de campo, fora do proxy) e `/api/checklist/arquivos` vão junto.
  // O link do operador do checklist fica em `/api/publico/`, fora do proxy, e não depende de módulo.
  '/api/seguranca',
  '/api/checklist',
] as const;

/** Comandos das equipes (configurações da obra) e da administração; o resto é dos módulos liberados por pessoa
 * (os do curto prazo saíram daqui em 08/11/2026). Os papéis continuam conferidos em `applyCommand`. */
export const NON_DEVELOPER_COMMANDS: ReadonlySet<Command['type']> = new Set<Command['type']>([
  'create_team',
  'update_team',
  'delete_team',
  'set_role',
  'set_module_access',
  'grant_access',
  'revoke_access',
  'set_access_batch',
  'create_work',
]);

/** Catálogo de módulos que a tela de usuários mostra (14/10/2026): os abertos não viram coluna na grade; os
 * demais o admin libera por pessoa (`User.modules`), sem torná-la admin nem desenvolvedora. Admin e
 * `DEVELOPER_EMAILS` veem todos. */
export interface ModuleInfo {
  section: string;
  label: string;
  hint: string;
  group: 'Planejamento' | 'Apoio';
  /** Aberto a todos que têm a obra; não depende de liberação. */
  open?: boolean;
  /** Não é uma tela: é uma permissão dentro de um módulo (15/11/2026), liberada por pessoa na mesma grade e
   * guardada na mesma lista (`User.modules`). Não entra em `RESTRICTED_SECTIONS`, no menu nem no manual. */
  permission?: boolean;
  /** A permissão é uma lista de quem recebe um aviso, e não um acesso (01/12/2026, "Aviso de embargo"): o admin não a
   * tem só por ser admin. Na grade, a célula do admin mostra o que está gravado e aceita o clique. */
  notice?: boolean;
}
export const MODULES: readonly ModuleInfo[] = [
  // 04/11/2026: a aba 0 é aberta a todos; dentro dela, cada quadro segue o acesso ao módulo de origem.
  { section: 'dashboard', label: 'Dashboard', hint: 'Os cinco níveis numa página, com filtros e PDF', group: 'Planejamento', open: true },
  { section: 'longo-prazo', label: 'Longo prazo', hint: 'Linha de balanço, fluxos e medições', group: 'Planejamento' },
  { section: 'vagoes', label: 'Vagões', hint: 'Períodos de takt, atividades e liberações (abre pelo longo prazo)', group: 'Planejamento' },
  { section: 'medio-prazo', label: 'Médio prazo', hint: 'Cronograma do mês no padrão do Project', group: 'Planejamento' },
  // 08/11/2026: curto prazo e terminalidade deixaram de ser abertos a todos e passaram a ser liberados por pessoa.
  { section: 'curto-prazo', label: 'Curto prazo', hint: 'Planilha semanal, PPC e causas', group: 'Planejamento' },
  // 12/11/2026: o Kanban (antes "Lista de pendência", dentro de Vagões) com item e liberação próprios.
  {
    section: 'restricoes',
    label: 'Quadro de Restrições',
    hint: 'Kanban de pendências com prazo, conversa e checklist',
    group: 'Planejamento',
  },
  // 19/12/2026: aba 2.1, liberada por pessoa; o orçado, o realizado e a tendência de cada pacote da Linha de Balanço, com o Sienge.
  {
    section: 'custos',
    label: 'Controle de custos',
    hint: 'Orçado, realizado e tendência de cada pacote da Linha de Balanço, com o Sienge',
    group: 'Planejamento',
  },
  { section: 'terminalidade', label: 'Terminalidade', hint: 'Pendências por apartamento, com fotos', group: 'Planejamento' },
  // Liberada por pessoa desde 12/11/2026 (antes, aberta a todos); dentro dela só o tipo TST (`User.tst`) e os admins gravam.
  { section: 'seguranca', label: 'Segurança do trabalho', hint: 'Vistorias dos TSTs, com fotos', group: 'Planejamento' },
  // 15/11/2026: obra sem TST o tempo todo. Quem tem esta permissão (e o módulo acima) finaliza apontamentos em
  // aberto com a foto da correção, sem virar TST: não lança, não edita, não reabre e não exclui.
  {
    section: SAFETY_RESOLVE_PERMISSION,
    label: 'Concluir apontamentos',
    hint: 'Segurança do trabalho: finaliza apontamentos com a foto da correção, sem ser TST',
    group: 'Planejamento',
    permission: true,
  },
  // 11/11/2026: aba 7, liberada por pessoa; quem tem o módulo lança, o papel consulta só visualiza.
  { section: 'histograma', label: 'Histograma', hint: 'Efetivo diário por empresa e função', group: 'Planejamento' },
  // 03/12/2026: quem recebe, com a obra, o e-mail da lista de presença quando alguém que não está liberado aparece como
  // liberado (marca trocada à mão ou texto mexido no grupo). Não abre tela: só entra na lista do e-mail.
  {
    section: PRESENCE_NOTICE_PERMISSION,
    label: 'Aviso da lista de presença',
    hint: 'Histograma: recebe o e-mail quando alguém não liberado aparece como liberado na lista de presença',
    group: 'Planejamento',
    permission: true,
    notice: true,
  },
  // 11/11/2026: aba 8, liberada por pessoa; quem tem o módulo lança, o papel consulta só visualiza.
  { section: 'produtividade', label: 'Produtividade', hint: 'Serviço, equipe e produção por homem-dia', group: 'Planejamento' },
  // 24/11/2026: aba 3.4, liberada por pessoa; quem tem o módulo preenche e envia ao Sienge, o papel consulta só
  // visualiza, e só o admin exclui do Sienge e reabre.
  { section: 'diario', label: 'Diário de Obra', hint: 'Diário do dia, com fotos e envio ao Sienge', group: 'Planejamento' },
  // 14/12/2026: quem recebe, com a obra, o e-mail (no máximo um por dia) quando a lista de presença de uma obra que envia o
  // diário ao Sienge traz uma empresa sem tipo de equipe no Sienge. Ligar é do administrador, no Diário de Obra. Não abre
  // tela: só entra na lista do e-mail.
  {
    section: SIENGE_UNLINKED_NOTICE_PERMISSION,
    label: 'Aviso de empresa sem ligação com o Sienge',
    hint: 'Diário de Obra: recebe o e-mail quando a lista de presença traz uma empresa sem tipo de equipe no Sienge (quem liga é o administrador)',
    group: 'Planejamento',
    permission: true,
    notice: true,
  },
  // 30/11/2026: aba 3.5, liberada por pessoa; quem tem o módulo bipa a saída (lançada no Sienge) e define mínimo, o papel consulta só
  // visualiza, e só o admin altera o cadastro de insumos e importa do Sienge.
  { section: 'estoque', label: 'Estoque', hint: 'Almoxarifado: posição do Sienge, saída bipada e entrada de nota', group: 'Planejamento' },
  // 07/12/2026: quem recebe, com a obra, o e-mail de "Avisar o Suprimentos" quando o confronto da nota com o pedido não
  // bate na entrada de nota do Estoque (o Suprimentos e o engenheiro da obra). Não abre tela: só entra na lista do e-mail.
  {
    section: STOCK_ENTRY_NOTICE_PERMISSION,
    label: 'Aviso de divergência de nota',
    hint: 'Estoque: recebe o e-mail quando a nota bipada não bate com o pedido de compra (Suprimentos e engenheiro da obra)',
    group: 'Planejamento',
    permission: true,
    notice: true,
  },
  // 15/12/2026: o cronograma de suprimentos (aba "Suprimentos" do Dashboard geral), que substituiu a central de compras de
  // 09/12: contratações de todas as obras liberadas à pessoa pela Linha de Balanço, insumos e lead times, insumos por
  // atividade e macrofluxo padrão. Não é tela da obra. A chave `compras` ficou para não mexer nas liberações.
  {
    section: 'compras',
    label: 'Suprimentos',
    hint: 'Cronograma de suprimentos no Dashboard geral: contratações pela Linha de Balanço, insumos, lead times e macrofluxo padrão',
    group: 'Planejamento',
  },
  // Liberado por pessoa desde 12/11/2026; TST e admins registram, o cadastro é do admin. O QR do operador não passa por aqui.
  { section: 'checklist', label: 'Checklist de equipamentos', hint: 'Inspeção diária, semanal e mensal', group: 'Planejamento' },
  // 01/12/2026: o engenheiro da obra que recebe, junto com os TSTs, o e-mail de embargo quando um item do checklist é
  // apontado como não conforme em 3 inspeções seguidas. Não abre tela nem dá gravação: só entra na lista do e-mail.
  {
    section: CHECKLIST_EMBARGO_PERMISSION,
    label: 'Aviso de embargo',
    hint: 'Checklist de equipamentos: recebe o e-mail da 3ª não conformidade seguida (engenheiro da obra)',
    group: 'Planejamento',
    permission: true,
    notice: true,
  },
  { section: 'federacao', label: 'Modelo federado', hint: 'Modelos IFC combinados', group: 'Apoio' },
  { section: 'ifc', label: 'Arquivos IFC', hint: 'Repositório e versões dos modelos', group: 'Apoio' },
  { section: 'dividas', label: 'Dívidas', hint: 'Pendências que passam de um vagão para outro', group: 'Apoio' },
  { section: 'importar', label: 'Integrações', hint: 'Importação do Prevision', group: 'Apoio' },
  { section: 'configuracoes', label: 'Configurações da obra', hint: 'Semana 1, local e equipes', group: 'Apoio', open: true },
];
const RESTRICTED = new Set<string>(RESTRICTED_SECTIONS);
const isRestrictedSection = (section: string) => RESTRICTED.has(section);
/** Permissões dentro de módulo (não são telas): "Concluir apontamentos" da segurança do trabalho, "Aviso de embargo"
 * do checklist de equipamentos (01/12/2026), "Aviso da lista de presença" do histograma (03/12/2026), "Aviso de
 * divergência de nota" do estoque (07/12/2026) e "Aviso de empresa sem ligação com o Sienge" do Diário de Obra
 * (14/12/2026). */
const PERMISSIONS = new Set<string>(MODULES.filter(m => m.permission).map(m => m.section));
const NOTICE_SET = new Set<string>(MODULES.filter(m => m.notice).map(m => m.section));
/** O que o admin libera por pessoa: as seções restritas e as permissões. */
export const grantableSection = (section: string) => isRestrictedSection(section) || PERMISSIONS.has(section);

/** APIs de cada módulo: quem tem o módulo liberado usa a API dele. */
const SECTION_APIS: Record<string, readonly string[]> = {
  // 15/12/2026: o aviso "Faltam atividades do macrofluxo padrão", o de-para da obra e o painel do bloco da Linha de Balanço.
  // `catalogo` serve à coluna "Atividade padrão" do editor de fluxo; `historico` com obra, ao painel do bloco.
  'longo-prazo': [
    '/api/long-term-plan',
    '/api/lob',
    '/api/prevision',
    '/api/suprimentos/obra',
    '/api/suprimentos/catalogo',
    '/api/suprimentos/historico',
  ],
  vagoes: ['/api/history'],
  // 12/11/2026: o Kanban tem módulo próprio; até então ia com `vagoes`.
  restricoes: ['/api/pendencias'],
  // 11/12/2026: a coluna Local do cronograma do mês lê os "Locais da obra" pela mesma rota leve do curto prazo.
  'medio-prazo': ['/api/history', '/api/curto-prazo/locais'],
  'curto-prazo': ['/api/curto-prazo'],
  custos: ['/api/custos'],
  terminalidade: ['/api/terminalidade'],
  histograma: ['/api/histograma'],
  produtividade: ['/api/produtividade'],
  diario: ['/api/diario'],
  estoque: ['/api/estoque'],
  compras: ['/api/suprimentos'],
  seguranca: ['/api/seguranca'],
  checklist: ['/api/checklist'],
  federacao: ['/api/ifc'],
  ifc: ['/api/ifc'],
  importar: ['/api/prevision'],
};
/** Comandos de cada módulo liberado por pessoa. Comando sem módulo aqui fica só com quem desenvolve;
 * os papéis e as obras continuam conferidos em `applyCommand`. */
const SECTION_COMMANDS: Record<string, readonly Command['type'][]> = {
  // 04/11/2026: o Gantt de legalização da aba 1 usa o cronograma do médio prazo (regra 4: quem vê a
  // aba 1 vê e edita o Gantt), então leva junto a gravação, a linha de base e a exclusão do cronograma.
  // Esses três comandos não sabem distinguir o tipo do plano antes de ler o banco: quem tem só a aba 1
  // poderia, por uma chamada feita à mão, gravar um plano do mês. Aceito por enquanto (mesma equipe).
  'longo-prazo': [
    'create_restriction',
    'resolve_restriction',
    'move_restriction',
    'create_baseline',
    'create_legalization_plan',
    'update_legalization_plan',
    'save_plan_revision',
    'freeze_plan_baseline',
    'delete_plan',
  ],
  vagoes: [
    'create_sequence',
    'create_wagon',
    'edit_wagon',
    'create_location',
    'create_activity',
    'update_activity',
    'create_criterion',
    'set_criterion',
    'create_pending',
    'resolve_pending',
    'release',
    'assign_team',
    'record_progress',
    'link_activities',
    'unlink_activities',
    'set_activity_note',
    'set_takt',
    'set_sequence_start',
    'regenerate_sequence',
    'create_restriction',
    'resolve_restriction',
    'move_restriction',
    'create_baseline',
  ],
  'medio-prazo': [
    'create_plan',
    'import_plan',
    'delete_plan',
    'freeze_plan_baseline',
    'save_plan_revision',
    'create_plan_task',
    'update_plan_task',
    'indent_plan_task',
    'outdent_plan_task',
    'delete_plan_task',
    'set_plan_task_note',
    'link_plan_tasks',
    'unlink_plan_tasks',
    'replace_plan_predecessors',
    'create_restriction',
    'resolve_restriction',
    'move_restriction',
  ],
  // 08/11/2026: a planilha semanal. A terminalidade grava pela rota própria (`/api/terminalidade/commands`).
  'curto-prazo': [
    'create_commitment',
    'update_commitment',
    'delete_commitment',
    'reorder_commitments',
    'record_fulfillment',
    'record_fulfillments',
    'clear_fulfillment',
  ],
  federacao: ['create_link_rule', 'delete_link_rule'],
  ifc: ['create_ifc_model', 'update_ifc_model', 'add_ifc_version'],
  dividas: ['create_pending', 'resolve_pending'],
  importar: ['import_activities'],
};

export interface ModuleAccess {
  developer: boolean;
  /** Módulos liberados para a pessoa. */
  modules: readonly string[];
}

/** Quem pode abrir uma seção da obra: as abertas, todos; as demais, quem desenvolve e quem tem o módulo
 * liberado. */
export function hasSectionAccess(section: string, access: ModuleAccess): boolean {
  return !isRestrictedSection(section) || access.developer || access.modules.includes(section);
}

const matchesPrefix = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
/** Módulos que dão acesso a uma API restrita (vazio quando ela não é de módulo nenhum). */
export function sectionsForApi(pathname: string): string[] {
  return Object.entries(SECTION_APIS)
    .filter(([, prefixes]) => prefixes.some(prefix => matchesPrefix(pathname, prefix)))
    .map(([section]) => section);
}
export function hasApiAccess(pathname: string, access: ModuleAccess): boolean {
  return access.developer || sectionsForApi(pathname).some(section => access.modules.includes(section));
}

/** O comando pode ser aplicado por quem tem este acesso (os papéis continuam conferidos em `applyCommand`). */
export function isCommandAllowed(type: unknown, access: ModuleAccess): boolean {
  if (access.developer || isCommandAllowedForNonDeveloper(type)) return true;
  if (typeof type !== 'string') return false;
  return access.modules.some(section => SECTION_COMMANDS[section]?.includes(type as Command['type']));
}

/** Lista de módulos gravável: só seções e permissões liberáveis conhecidas, sem repetição, na ordem do catálogo. */
export function normalizeModules(list: unknown): string[] {
  const wanted = new Set(Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : []);
  return MODULES.map(m => m.section).filter(section => wanted.has(section) && grantableSection(section));
}

/** Acessos em lote (08/11/2026): o que muda numa pessoa quando o admin libera ou revoga as mesmas obras e
 * módulos para várias de uma vez. Admin vê todos os módulos (a grade trava as células dele), então o lote
 * não mexe nos módulos de admin, como o clique na célula. Devolve só os campos que mudam, ou `null` quando
 * a pessoa já está como o lote pede. Puro: o comando, a projeção local e a barra de seleção fazem a mesma conta. */
export function accessBatchChange(
  user: { role: string; workIds: readonly string[]; modules?: readonly string[] },
  batch: { workIds?: readonly string[]; sections?: readonly string[]; enabled: boolean },
): { workIds?: string[]; modules?: string[] } | null {
  const change: { workIds?: string[]; modules?: string[] } = {};
  const works = [...new Set(batch.workIds ?? [])];
  // Administrador vê todas as obras (24/11/2026): a revogação em lote não tira obra de admin.
  if (works.length && (batch.enabled || user.role !== 'admin')) {
    const next = batch.enabled
      ? [...user.workIds, ...works.filter(id => !user.workIds.includes(id))]
      : user.workIds.filter(id => !works.includes(id));
    if (next.length !== user.workIds.length) change.workIds = next;
  }
  // Admin vê todos os módulos: no lote, para ele só contam os avisos por e-mail, que valem para o admin só se marcados
  // (20/12/2026; desde as classes de usuário, o lote de módulos por pessoa leva só avisos).
  const sections = (batch.sections ?? []).filter(s => user.role !== 'admin' || NOTICE_SET.has(s));
  if (sections.length) {
    const current = normalizeModules(user.modules ?? []);
    const next = normalizeModules(batch.enabled ? [...current, ...sections] : current.filter(s => !sections.includes(s)));
    if (next.join() !== current.join()) change.modules = next;
  }
  return change.workIds || change.modules ? change : null;
}

/** Lista de `DEVELOPER_EMAILS` (vírgulas, sem diferença de maiúsculas); vazia ou ausente, o admin inicial. */
export function developerEmails(envValue: string | undefined): string[] {
  const list = (envValue ?? '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
  return list.length ? list : [BOOTSTRAP_ADMIN_EMAIL];
}

export function isDeveloperEmail(email: string | null | undefined, envValue: string | undefined): boolean {
  if (!email) return false;
  return developerEmails(envValue).includes(email.trim().toLowerCase());
}

/** Quem vê os módulos em desenvolvimento: os e-mails de `DEVELOPER_EMAILS` e, desde 08/10/2026 a pedido
 * do usuário, todo perfil com papel admin. O proxy só conhece o e-mail da sessão e busca o papel apenas
 * quando o e-mail não basta e a página é restrita. */
export function hasDeveloperAccess(user: { email?: string | null; role?: string | null }, envValue: string | undefined): boolean {
  return isDeveloperEmail(user.email, envValue) || user.role === 'admin';
}

export function isCommandAllowedForNonDeveloper(type: unknown): boolean {
  return typeof type === 'string' && NON_DEVELOPER_COMMANDS.has(type as Command['type']);
}

const SECTION_PATTERN = RESTRICTED_SECTIONS.join('|');
const RESTRICTED_PAGE = new RegExp(`^/obras/([^/]+)/(${SECTION_PATTERN})(?:/|$)`);
/** Folhas de impressão fora do layout (`/imprimir/curto-prazo/obra-1`): seguem a regra da aba de origem. */
const RESTRICTED_PRINT = new RegExp(`^/imprimir/(${SECTION_PATTERN})/([^/]+)(?:/|$)`);

function restrictedPage(pathname: string): { workId: string; section: string } | null {
  const page = pathname.match(RESTRICTED_PAGE);
  if (page) return { workId: page[1], section: page[2] };
  const print = pathname.match(RESTRICTED_PRINT);
  return print ? { workId: print[2], section: print[1] } : null;
}

/** Para uma página restrita da obra, o dashboard da mesma obra (aba 0, aberta a todos); senão, null. Até
 * 08/11/2026 o destino era o curto prazo, que passou a ser liberado por pessoa. */
export function restrictedPageRedirect(pathname: string): string | null {
  const page = restrictedPage(pathname);
  return page ? `/obras/${page.workId}/dashboard` : null;
}

/** A seção restrita de um endereço de página da obra ("medio-prazo"), ou null. */
export function restrictedSectionOf(pathname: string): string | null {
  return restrictedPage(pathname)?.section ?? null;
}

export function isRestrictedApi(pathname: string): boolean {
  return RESTRICTED_API_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
