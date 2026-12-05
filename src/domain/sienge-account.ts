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

/** Chave das memórias de leitura (orçamento, estoque, locais): o mesmo número de empreendimento ou de centro
 * de custo existe nas duas bases. */
export const siengeScopedKey = (account: SiengeAccount, id: number | string) => `${account}:${id}`;

/** A ligação de uma obra com o Sienge: a conta e o empreendimento (que é também o centro de custo do
 * estoque), ou nulo se a obra ainda não foi ligada. */
export interface SiengeLink {
  account: SiengeAccount;
  buildingId: number | null;
}

/** O empreendimento que vale para casar a obra com os sistemas da ATR que guardam o código do Sienge da ATR
 * (portal de documentação, FVS): só quando a obra é da conta ATR. O código 1 da Dreamis casaria com a obra 1
 * da ATR. */
export const atrSiengeBuildingId = (link: SiengeLink): number | null => (link.account === 'atr' ? link.buildingId : null);
