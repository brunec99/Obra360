/** Entrada pelo Portal Inteligência da ATR (login único). Desde 01/12/2026 é a única entrada do Obra 360.
 *
 * O Portal abre `/portal-login?token=<JWT ES256 de 5 min, de uso único>`. Este módulo troca o token por
 * uma sessão do Supabase usando o pacote padrão dos sistemas da ATR (`../portal-kit`, cópia conferida por
 * hash; nunca editar lá dentro). O kit faz a verificação do token, o uso único, a conferência da conta e
 * gera o magic link; aqui fica só o que é do Obra 360:
 *
 * - **Quem entra é decidido pelo Portal; o que a pessoa vê, pelo Obra 360** (padrão de 01/12/2026, caminho B
 *   escolhido pelo usuário). Quem o Portal libera e ainda não tem perfil ganha, no primeiro acesso, um perfil
 *   de consulta **sem obra e sem módulo**: entra e não vê nada até o admin liberar em Configurações.
 * - **A conta pode nascer aqui.** Sem conta no Auth, o kit cria uma (com a marca `app_metadata.portal_kit`).
 *   O projeto do Supabase é dividido com o Takt Hub, então essa conta passa a existir lá também; o Takt
 *   continua decidindo sozinho o que ela vê. O usuário aceitou esse efeito ao escolher o caminho B.
 * - **Perfil existente não é tocado.** Papel, obras e módulos continuam sendo do admin do Obra 360; o
 *   Portal não manda papel, e o nome dado pelo admin não é sobrescrito.
 * - **Conta existente precisa ter origem comprovada** (regra do kit contra o pré-sequestro). Além das do kit,
 *   vale a marca `app_metadata.origem = 'obra360-admin'` que o cadastro em Configurações grava
 *   (`ORIGEM_CADASTRO_ADMIN`): sem ela, quem o admin cadastrou depois do corte era recusado como "sem origem".
 * - A sessão é criada no servidor (`verifyOtp` com o `token_hash`, em `app/portal-login/route.ts`); o
 *   navegador nunca segue o link do Supabase.
 *
 * Funções sem estado global: quem chama passa o ambiente e o cliente do Supabase, para os testes rodarem
 * sem rede. */
import { createClient } from '@supabase/supabase-js';
import { criarReceptorPortal, motivoContaConfiavel } from '../portal-kit/server/receptor.mjs';
import type { AdaptadorPerfil, ConfigReceptor, UsuarioAuth } from '../portal-kit/server/receptor.d.mts';
import { ErroTokenPortal, lerChavesPublicas, verificarTokenPortal } from '../portal-kit/core/ssoV2.mjs';

/** Identificador do Obra 360 no Portal (`portal.apps.slug`); o token só vale com `aud` igual a ele. */
export const PORTAL_APP_SLUG = 'obra360';

/** Endereços do Portal (só CORS; nunca viram destino de redirecionamento). */
const ORIGENS_PORTAL = ['https://inteligencia.atrincorporadora.com.br', 'https://portal.atrincorporadora.com.br'];

/** Contas criadas antes deste instante podem entrar pelo Portal mesmo sem marca de origem (ver
 * `motivoContaConfiavel` no kit). O cadastro aberto está desligado no projeto dividido, e as contas do
 * Obra 360 nascem pelo Google ou por convite (aceitas pelo kit em qualquer data). ATUALIZAR para o
 * instante logo antes da publicação em produção. */
export const CORTE_CONTA_EXISTENTE = '2026-11-21T00:00:00Z';

/** Marca gravada em `app_metadata.origem` pela conta que o admin cadastra em Configurações
 * (`/api/admin/invite`). Só o servidor escreve `app_metadata`; o kit a aceita como origem comprovada. */
export const ORIGEM_CADASTRO_ADMIN = 'obra360-admin';

/** A conta (objeto `user` do Auth) entra pelo Portal? Mesma regra e mesma configuração que o kit aplica na
 * entrada (`motivoContaConfiavel`, corte e origens de `configDoReceptor`). Usada pelo cadastro em
 * Configurações para avisar o admin quando reaproveita uma conta que o kit vai recusar (revisão do Thiago,
 * 01/12/2026): a conta criada fora do Obra 360 depois do corte (no Takt, por exemplo) não leva a marca, e
 * gravá-la aqui seria o próprio sistema se dando a prova de origem. Esse caso fica com o Thiago. */
export function contaEntraPeloPortal(usuario: { id: string; email?: string } | null | undefined): boolean {
  return motivoContaConfiavel(usuario as UsuarioAuth | null | undefined, {
    corteMs: Date.parse(CORTE_CONTA_EXISTENTE),
    origensConfiaveis: [ORIGEM_CADASTRO_ADMIN],
  }).aceita;
}

/** Aviso ao admin quando o cadastro reaproveita uma conta que o Portal vai recusar. */
export const AVISO_CONTA_SEM_ORIGEM =
  'A conta deste e-mail já existia (criada fora do Obra 360) e o Portal vai recusar a entrada dela como "conta não verificada". O perfil foi criado, mas a pessoa só consegue entrar depois que o Thiago (AIRON Labs) liberar a conta: avise-o com o e-mail.';

/** Função de uso único do token no banco (migração 0055), com nome próprio: o projeto é dividido. */
export const RPC_USO_UNICO = { schema: 'public', nome: 'obra360_consumir_token_sso' } as const;

export const MENSAGENS_PORTAL = {
  semToken: 'Link de acesso sem token. Volte ao Portal Inteligência e entre de novo.',
  tokenInvalido: 'O link do Portal expirou ou não é válido. Volte ao Portal Inteligência e entre de novo.',
  tokenJaUsado: 'Este link do Portal já foi usado. Volte ao Portal Inteligência e entre de novo.',
  semCadastro: 'Seu acesso ao Obra 360 não está liberado. Peça a liberação a um administrador do Obra 360.',
  contaNaoVerificada: 'Não foi possível confirmar a sua conta. Peça ajuda a um administrador do Obra 360.',
  indisponivel: 'Não foi possível entrar pelo Portal agora. Tente de novo em instantes.',
  config: 'A entrada pelo Portal ainda não está configurada neste endereço.',
  outraSessao: 'Este navegador já está com outra conta no Obra 360. Saia dela e entre de novo pelo Portal.',
} as const;

/** Papel do perfil que nasce pelo Portal: consulta, sem obra e sem módulo. */
export const PAPEL_PRIMEIRO_ACESSO = 'viewer';

/** Nome do perfil novo: o do Portal, ou o começo do e-mail (como no cadastro em Configurações). */
export function nomeDoPrimeiroAcesso(nome: string, email: string): string {
  return nome.trim() || email.split('@')[0].replace(/[._]/g, ' ');
}

/** Perfil do Obra 360 (`public.profiles`: id, name, role, work_ids, module_access). Sem e-mail na tabela,
 * então a conta é achada pela lista do Auth (`tabelaPerfil: null`). Sem perfil, o primeiro acesso cria um
 * de consulta sem obra (caminho B, 01/12/2026). */
export function perfilObra360(): AdaptadorPerfil {
  return {
    tipo: 'obra360Profiles',
    tabela: 'profiles',
    schema: 'public',
    busca: { tabelaPerfil: null },
    esperarGatilhoMs: 0,
    semPerfilEmContaExistente: 'criar',
    campoPapelResposta: 'role',
    papelInicial: () => PAPEL_PRIMEIRO_ACESSO,
    // Conta nova criada pelo kit: leva o nome do Portal, como as contas que nascem pelo Google.
    contaNova: ctx => (ctx.nome ? { user_metadata: { full_name: ctx.nome } } : {}),
    async ler(admin, usuario) {
      const { data, error } = await admin.from('profiles').select('id, role').eq('id', usuario.id).maybeSingle();
      if (error) throw error;
      // Não há bloqueio no Obra 360: quem não deve entrar é revogado no Portal. Sem obra, não vê nada.
      return { existe: Boolean(data), bloqueado: false, papelLocal: (data?.role as string | undefined) ?? null };
    },
    async primeiroAcesso(admin, usuario, ctx) {
      // `ignoreDuplicates`: se outra aba criou o perfil no mesmo instante (ou o admin cadastrou), o que já
      // existe fica como está; nunca sobrescreve papel, obras nem módulos.
      const { error } = await admin
        .from('profiles')
        .upsert(
          { id: usuario.id, name: nomeDoPrimeiroAcesso(ctx.nome, ctx.email), role: PAPEL_PRIMEIRO_ACESSO, work_ids: [] },
          { onConflict: 'id', ignoreDuplicates: true },
        );
      if (error) throw error;
      ctx.log.log(JSON.stringify({ fn: PORTAL_APP_SLUG, evento: 'perfil_criado_pelo_portal' }));
      return ctx.existe ? (ctx.papelLocal ?? PAPEL_PRIMEIRO_ACESSO) : PAPEL_PRIMEIRO_ACESSO;
    },
    async atualizarIdentidade() {
      // O nome no Obra 360 é do admin; o Portal não sobrescreve.
    },
  };
}

type Env = Record<string, string | undefined>;

/** Endereços do próprio Obra 360 aceitos pelo kit: o oficial (`PUBLIC_SITE_URL`) e os de
 * `PORTAL_ORIGENS_APP` (lista separada por vírgula, ex.: o endereço de teste). */
export function origensDoApp(env: Env): string[] {
  const lista = [env.PUBLIC_SITE_URL, ...(env.PORTAL_ORIGENS_APP ?? '').split(',')]
    .map(v => v?.trim())
    .filter((v): v is string => Boolean(v))
    .map(v => {
      try {
        return new URL(v).origin;
      } catch {
        return '';
      }
    })
    .filter(v => v.startsWith('https://'));
  return [...new Set(lista)];
}

export function configDoReceptor(env: Env, criarCliente: ConfigReceptor['criarCliente'] = createClient): ConfigReceptor {
  const origensApp = origensDoApp(env);
  return {
    appSlug: PORTAL_APP_SLUG,
    origensApp,
    origemPadrao: origensApp[0],
    origensExtras: ORIGENS_PORTAL,
    exigirOrigem: true,
    env: { get: (nome: string) => (nome === 'SUPABASE_URL' ? env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL : env[nome]) },
    criarCliente,
    rpcUsoUnico: RPC_USO_UNICO,
    perfil: perfilObra360(),
    corteContaExistente: CORTE_CONTA_EXISTENTE,
    // Provam o e-mail: a marca do kit, convite, conta só-Google, anterior ao corte e, desde 01/12/2026, o
    // cadastro feito pelo admin do Obra 360 (`ORIGEM_CADASTRO_ADMIN`).
    // Mesma lista de `contaEntraPeloPortal`.
    origensConfiaveis: [ORIGEM_CADASTRO_ADMIN],
    mensagens: {
      bloqueado: MENSAGENS_PORTAL.semCadastro,
      perfilAusente: MENSAGENS_PORTAL.semCadastro,
    },
  };
}

export type ResultadoTroca = { ok: true; email: string; tokenHash: string } | { ok: false; status: number; code: string; mensagem: string };

const falha = (status: number, code: string, mensagem: string): ResultadoTroca => ({ ok: false, status, code, mensagem });

/** Ambiente do servidor para a troca. A `NEXT_PUBLIC_SUPABASE_URL` vem escrita por extenso de propósito: o
 * Next grava o valor dela no código durante o build (como em `repositories/supabase/client.ts`), e no
 * container ela não existe como variável. Lida por `env[nome]`, chegava vazia e o /portal-login respondia
 * "ainda não está configurada" (achado na 1ª subida de produção, 21/11/2026). */
export function ambienteDoServidor(): Env {
  return { ...process.env, NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL };
}

/** Troca o token do Portal pelo `token_hash` do magic link (para `verifyOtp`). Nunca lança: qualquer
 * erro inesperado vira `indisponivel` (503). `origem` é o endereço público pelo qual o navegador chegou. */
export async function trocarTokenDoPortal(
  token: unknown,
  {
    origem,
    env = ambienteDoServidor(),
    criarCliente = createClient,
    log = console,
  }: {
    origem: string;
    env?: Env;
    criarCliente?: ConfigReceptor['criarCliente'];
    log?: Pick<Console, 'log' | 'warn' | 'error'>;
  },
): Promise<ResultadoTroca> {
  try {
    if (typeof token !== 'string' || token === '') return falha(401, 'token_ausente', MENSAGENS_PORTAL.semToken);
    if (token.length > 4096) return falha(401, 'formato_invalido', MENSAGENS_PORTAL.tokenInvalido);
    const config = configDoReceptor(env, criarCliente);
    if (config.origensApp.length === 0 || !config.origensApp.includes(origem)) {
      log.error(`[${PORTAL_APP_SLUG}] portal-login: origem ${origem} fora de PUBLIC_SITE_URL/PORTAL_ORIGENS_APP`);
      return falha(500, 'config', MENSAGENS_PORTAL.config);
    }
    const supabaseUrl = config.env!.get('SUPABASE_URL');
    const chaveServico = env.SUPABASE_SERVICE_ROLE_KEY;
    let chaves: Map<string, CryptoKey>;
    try {
      chaves = await lerChavesPublicas(env.PORTAL_SSO_V2_JWKS ?? '');
    } catch (err) {
      log.error(`[${PORTAL_APP_SLUG}] portal-login: PORTAL_SSO_V2_JWKS inválido`, err);
      return falha(500, 'config', MENSAGENS_PORTAL.config);
    }
    if (!supabaseUrl || !chaveServico) {
      log.error(`[${PORTAL_APP_SLUG}] portal-login: falta ${!supabaseUrl ? 'SUPABASE_URL' : 'SUPABASE_SERVICE_ROLE_KEY'} no servidor`);
      return falha(500, 'config', MENSAGENS_PORTAL.config);
    }

    // 1. Conferência prévia, sem queimar o token: assinatura, prazo, app e e-mail.
    let email: string;
    try {
      const { payload } = await verificarTokenPortal(token, { chaves, audiencias: [PORTAL_APP_SLUG], escopo: 'sso' });
      if (payload.app_slug !== PORTAL_APP_SLUG) return falha(403, 'app_invalido', MENSAGENS_PORTAL.tokenInvalido);
      email = String(payload.email ?? '')
        .trim()
        .toLowerCase();
    } catch (err) {
      if (err instanceof ErroTokenPortal) return falha(401, err.codigo, MENSAGENS_PORTAL.tokenInvalido);
      throw err;
    }

    // 2. Troca pelo kit (uso único, conta confiável, conta e perfil do primeiro acesso, magic link).
    const receptor = criarReceptorPortal({ ...config, log });
    const resposta = await receptor(
      new Request(`${origem}/portal-login`, {
        method: 'POST',
        headers: { origin: origem, 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      }),
    );
    const corpo = (await resposta.json().catch(() => ({}))) as { verify_url?: string; code?: string };
    if (resposta.status !== 200) {
      const code = corpo.code ?? 'indisponivel';
      if (code === 'token_ja_usado') return falha(401, code, MENSAGENS_PORTAL.tokenJaUsado);
      if (code === 'perfil_ausente' || code === 'acesso_bloqueado') return falha(403, code, MENSAGENS_PORTAL.semCadastro);
      if (code === 'conta_nao_verificada' || code === 'conta_nao_confirmada') return falha(403, code, MENSAGENS_PORTAL.contaNaoVerificada);
      if (resposta.status === 401) return falha(401, code, MENSAGENS_PORTAL.tokenInvalido);
      return falha(resposta.status >= 500 ? 503 : resposta.status, code, MENSAGENS_PORTAL.indisponivel);
    }
    const tokenHash = corpo.verify_url ? new URL(corpo.verify_url).searchParams.get('token') : null;
    if (!tokenHash) {
      log.error(`[${PORTAL_APP_SLUG}] portal-login: resposta do kit sem token no verify_url`);
      return falha(503, 'indisponivel', MENSAGENS_PORTAL.indisponivel);
    }
    return { ok: true, email, tokenHash };
  } catch (err) {
    log.error(`[${PORTAL_APP_SLUG}] portal-login: erro inesperado`, err);
    return falha(503, 'indisponivel', MENSAGENS_PORTAL.indisponivel);
  }
}
