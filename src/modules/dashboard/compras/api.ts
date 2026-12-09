'use client';
import type { PurchasesPortfolioResponse, ServicePackagesCommand, ServicePackagesResponse } from '@/domain/purchases';

/** Acesso da aba "Compras" do Dashboard geral às rotas /api/compras (central de compras, fase 1, 09/12/2026).
 * Mesmo desenho de `estoque/api.ts`: o erro da API vira `Error` com a mensagem pronta para a tela. O cadastro
 * de pacotes (/api/compras/pacotes) é de Configurações › Pacotes de compra e não passa por aqui. */

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Falha na comunicação com o servidor.');
  return body;
}

/** As compras previstas de todas as obras liberadas, numa leitura só (regra 15). */
export async function fetchPurchasesPortfolio(): Promise<PurchasesPortfolioResponse> {
  return readJson(await fetch('/api/compras/geral', { cache: 'no-store' }));
}

/** Os serviços da Linha de Balanço de uma obra com os pacotes ligados e as sugestões (Tela 3). */
export async function fetchServicePackages(workId: string): Promise<ServicePackagesResponse> {
  return readJson(await fetch(`/api/compras/servicos?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' }));
}

/** Grava os pacotes de UM serviço (lista inteira, lead time próprio e "não precisa de compra") e devolve a obra
 * como o GET. */
export async function saveServicePackages(workId: string, command: ServicePackagesCommand): Promise<ServicePackagesResponse> {
  return readJson(
    await fetch(`/api/compras/servicos?workId=${encodeURIComponent(workId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  );
}

export const errorText = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);
