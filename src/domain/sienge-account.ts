/** Contas do Sienge (05/12/2026). Até aqui o Obra 360 falava com um Sienge só, o da ATR. O Tauá é da Dreamis
 * (obra tocada pela Takt) e vive em outra base do Sienge, com outro subdomínio, outro usuário de API, outra
 * cota e outros códigos: o empreendimento 1 da Dreamis não tem nada a ver com um empreendimento 1 da ATR.
 * Por isso cada obra diz de qual conta é (`work_settings.sienge_account`), e tudo que guarda código do Sienge
 * fora da obra (memórias de leitura, cadastro de insumos do estoque, ligações do diário, login de cada
 * pessoa) leva a conta junto. Puro: sem servidor nem banco. */

export const SIENGE_ACCOUNTS = ['atr', 'dreamis'] as const;
export type SiengeAccount = (typeof SIENGE_ACCOUNTS)[number];

/** A conta de toda obra que não escolheu outra (e de tudo que existia antes de 05/12/2026). */
export const DEFAULT_SIENGE_ACCOUNT: SiengeAccount = 'atr';

export const SIENGE_ACCOUNT_LABEL: Record<SiengeAccount, string> = {
  atr: 'ATR',
  dreamis: 'Dreamis (Tauá)',
};

/** O nome da conta numa frase: "no Sienge da Dreamis", "do Sienge da ATR". */
export const SIENGE_ACCOUNT_NAME: Record<SiengeAccount, string> = {
  atr: 'ATR',
  dreamis: 'Dreamis',
};

export const isSiengeAccount = (value: unknown): value is SiengeAccount =>
  typeof value === 'string' && (SIENGE_ACCOUNTS as readonly string[]).includes(value);

/** O valor do banco ou do corpo da requisição como conta; qualquer outra coisa (nulo, coluna ausente antes da
 * migração 0067) é a ATR. */
export const toSiengeAccount = (value: unknown): SiengeAccount => (isSiengeAccount(value) ? value : DEFAULT_SIENGE_ACCOUNT);

/** Como o Diário de Obra de cada base do Sienge recebe mão de obra e equipamento.
 * - `type` (ATR): equipe por TIPO DE EQUIPE, um por empresa (`crewTypeId`), e equipamento por TIPO DE
 *   EQUIPAMENTO (`equipmentTypeId`), as duas listas de `GET /construction-daily-report/types`.
 * - `resource` (Dreamis): a base não tem tipos de equipe nem de equipamento (só os 6 tipos de ocorrência).
 *   Mão de obra vai por INSUMO de mão de obra do orçamento da obra, um por FUNÇÃO (`resourceId`, categoria
 *   LABOR: "Pedreiro", "Carpinteiro"), e equipamento por insumo de equipamento (categoria EQUIPMENT).
 *   Confirmado com um diário de teste no Tauá em 05/12/2026 (nº 151, criado e excluído): o Sienge aceitou
 *   `crews[].resourceId` com `assignment` e `equipments[].resourceId` e gravou `origin: "resource"`. */
export type SiengeDailyMode = 'type' | 'resource';
export const SIENGE_DAILY_MODE: Record<SiengeAccount, SiengeDailyMode> = {
  atr: 'type',
  dreamis: 'resource',
};
export const SIENGE_DAILY_MODES = ['type', 'resource'] as const satisfies readonly SiengeDailyMode[];
export const isSiengeDailyMode = (value: unknown): value is SiengeDailyMode => value === 'type' || value === 'resource';

/** O modo em uma frase curta, para a tela de Configurações e para os avisos. */
export const SIENGE_DAILY_MODE_LABEL: Record<SiengeDailyMode, string> = {
  type: 'por empresa, com os tipos de equipe do Sienge',
  resource: 'por função, com os insumos de mão de obra do orçamento da obra',
};

/** Modo da MÃO DE OBRA de uma obra (08/12/2026): o escolhido pelo administrador em Configurações da obra
 * (`work_settings.sienge_daily_mode`, migração 0070) ou, sem escolha (nulo, coluna ausente), o padrão da conta.
 * Nasceu do Brizz, obra da ATR cujos diários feitos à mão no Sienge vão por insumo ("Pessoal / Carpinteiro",
 * "Pessoal / Servente I"): as empreiteiras dele não têm tipo de equipe, e o diário saía só com "ATR".
 *
 * Vale só para a mão de obra. O EQUIPAMENTO segue o padrão da conta (`siengeEquipmentMode`): o orçamento das
 * obras da ATR não tem insumo de equipamento (o Brizz tem 415 de mão de obra e nenhum de equipamento) e o Sienge
 * da Dreamis não tem tipos. O Sienge aceita `crews[].resourceId` com `equipments[].equipmentTypeId` no mesmo
 * diário: são listas independentes. */
export const siengeCrewMode = (account: SiengeAccount, chosen: unknown): SiengeDailyMode =>
  isSiengeDailyMode(chosen) ? chosen : SIENGE_DAILY_MODE[account];
export const siengeEquipmentMode = (account: SiengeAccount): SiengeDailyMode => SIENGE_DAILY_MODE[account];

/** Chave das memórias de leitura (orçamento, estoque, locais): o mesmo número de empreendimento ou de centro
 * de custo existe nas duas bases. */
export const siengeScopedKey = (account: SiengeAccount, id: number | string) => `${account}:${id}`;

/** A ligação de uma obra com o Sienge: a conta e o empreendimento (que é também o centro de custo do
 * estoque), ou nulo se a obra ainda não foi ligada; e, desde 08/12/2026, como a mão de obra do diário vai ao
 * Sienge nessa obra (`crewMode`, já resolvido: o escolhido ou o padrão da conta). */
export interface SiengeLink {
  account: SiengeAccount;
  buildingId: number | null;
  crewMode: SiengeDailyMode;
}

/** O empreendimento que vale para casar a obra com os sistemas da ATR que guardam o código do Sienge da ATR
 * (portal de documentação, FVS): só quando a obra é da conta ATR. O código 1 da Dreamis casaria com a obra 1
 * da ATR. */
export const atrSiengeBuildingId = (link: SiengeLink): number | null => (link.account === 'atr' ? link.buildingId : null);
