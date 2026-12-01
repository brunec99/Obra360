/** Domínios das contas do Obra 360: funções puras, usadas pelo cadastro em Configurações e pelos testes.
 *
 * Desde 01/12/2026 a entrada é só pelo Portal Inteligência: o pedido de acesso da antiga tela de login saiu
 * (quem não tem acesso pede pelo Portal, e o admin do Portal aprova em Solicitações). O que ficou aqui serve
 * ao cadastro feito pelo admin, que continua pedindo confirmação para conta de fora da ATR e da Takt. */

/** Domínios da empresa. A Takt entrou em 28/10/2026: a equipe dela usa e-mail próprio, também no Google
 * Workspace. */
export const ACCESS_DOMAINS = ['atrincorporadora.com.br', 'taktengenharia.com.br'] as const;
export const ACCESS_DOMAINS_LABEL = ACCESS_DOMAINS.map(d => `@${d}`).join(' ou ');

export function isAllowedEmail(email: string | null | undefined): boolean {
  const normalized = (email ?? '').trim().toLowerCase();
  return ACCESS_DOMAINS.some(domain => normalized.endsWith(`@${domain}`));
}

/** Conta de fora dos dois domínios (13/11/2026, pedido do usuário: empreiteiros com Gmail). O cadastro em
 * Configurações → Usuários pede a confirmação explícita do admin, para um erro de digitação no domínio não
 * virar acesso de terceiro. */
export function isExternalEmail(email: string | null | undefined): boolean {
  const normalized = (email ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && !isAllowedEmail(normalized);
}
