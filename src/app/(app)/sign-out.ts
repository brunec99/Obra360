'use server';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/infrastructure/auth/supabase-server';
import { PORTAL_URL } from '@/infrastructure/auth/portal-entry';

/** "Sair do sistema": encerra só a sessão do Obra 360 e volta ao Portal Inteligência (padrão de login único,
 * 01/12/2026). Só este navegador: o Auth é dividido com o Takt Hub, e o escopo padrão (global) encerraria
 * também as sessões da mesma pessoa no Takt. A sessão do Portal continua aberta. */
export async function signOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: 'local' });
  redirect(PORTAL_URL);
}
