import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import { ACCESS_DOMAINS_LABEL, isAllowedEmail, isExternalEmail } from '@/application/access-request';
import { AVISO_CONTA_SEM_ORIGEM, ORIGEM_CADASTRO_ADMIN, contaEntraPeloPortal } from '@/infrastructure/auth/portal-login';
import {
  UserClassRuleError,
  UserClassesUnavailableError,
  classesForNewProfile,
  listUserClasses,
} from '@/infrastructure/repositories/supabase/user-class-repository';

export const runtime = 'nodejs';
const ROLES = ['viewer', 'planner', 'manager', 'admin'] as const;

/** Pré-cadastro, sem e-mail. O projeto Supabase é dividido com o Takt Hub, que tem o cadastro aberto
 * desligado e o modelo de e-mail de convite com a marca dele. A conta nasce confirmada e a pessoa entra pelo
 * Portal Inteligência (única entrada desde 01/12/2026), já com o papel e as obras daqui. A conta criada aqui
 * leva a marca `app_metadata.origem = 'obra360-admin'`: sem ela, o kit do Portal recusava como "sem origem"
 * quem fosse cadastrado depois do corte (dois casos achados em 01/12/2026). Se a conta já existe (no Takt, por
 * exemplo), reaproveita-se a mesma: o Obra 360 só cria o seu perfil. A marca não é gravada na conta
 * reaproveitada (seria o sistema se dando a prova de origem); se o kit for recusá-la, a resposta leva um
 * `aviso` para o admin chamar o Thiago (revisão de 01/12/2026). */
export async function POST(request: NextRequest) {
  const profile = await getRouteProfile();
  if (profile?.role !== 'admin') return NextResponse.json({ error: 'Somente administradores podem cadastrar usuários.' }, { status: 403 });

  let body: { email?: string; name?: string; role?: string; tst?: boolean; workIds?: string[]; classIds?: string[]; external?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const role = ROLES.includes(body.role as (typeof ROLES)[number]) ? (body.role as (typeof ROLES)[number]) : 'viewer';
  const workIds = Array.isArray(body.workIds) ? body.workIds.filter(id => typeof id === 'string') : [];
  // Conta de fora da ATR e da Takt (13/11/2026): só com a confirmação explícita do admin (`external`), para um
  // erro de digitação no domínio não virar acesso de terceiro.
  if (!isAllowedEmail(email)) {
    if (!isExternalEmail(email)) return NextResponse.json({ error: 'Informe um e-mail válido.' }, { status: 400 });
    if (body.external !== true)
      return NextResponse.json(
        { error: `Este e-mail não é ${ACCESS_DOMAINS_LABEL}. Para cadastrar uma conta externa, marque a confirmação.` },
        { status: 400 },
      );
  }

  // Classes de usuário (20/12/2026, regra 11): quem não é admin nasce com ao menos uma classe, e os módulos saem dela.
  // Sem a 0083 (ou sem classe cadastrada), o cadastro segue como antes, sem módulo.
  let classes: { class_ids: string[]; module_access: string[] } | null = null;
  try {
    classes = await classesForNewProfile(body.classIds);
    if (!classes && role !== 'admin' && (await listUserClasses()).length)
      return NextResponse.json({ error: 'Escolha ao menos uma classe para a pessoa.' }, { status: 400 });
  } catch (error) {
    if (error instanceof UserClassRuleError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!(error instanceof UserClassesUnavailableError)) throw error;
  }

  const service = getServiceClient();
  const created = await service.auth.admin.createUser({ email, email_confirm: true, app_metadata: { origem: ORIGEM_CADASTRO_ADMIN } });
  const userId = created.data.user?.id ?? (await findUserIdByEmail(email));
  if (!userId) return NextResponse.json({ error: created.error?.message ?? 'Não foi possível cadastrar.' }, { status: 400 });

  // Quem já tem perfil no Obra 360 se edita na lista: recadastrar sobrescreveria nome, papel e obras
  // (um gestor voltaria a consulta sem obra nenhuma). A conta só do Takt, sem perfil, segue adiante.
  const { data: existing, error: existingError } = await service.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (existingError) return NextResponse.json({ error: `Não foi possível conferir o cadastro: ${existingError.message}` }, { status: 500 });
  if (existing) return NextResponse.json({ error: 'Usuário já cadastrado. Altere o papel e as obras na lista abaixo.' }, { status: 409 });

  // O perfil já nasce com papel e obras definidos.
  const name = (body.name ?? '').trim() || email.split('@')[0].replace(/[._]/g, ' ');
  // TST (técnico de segurança, 0040): a marca só vai junto quando pedida, para o cadastro comum não depender
  // da coluna. Admin não precisa dela (já grava na aba 6).
  const tst = body.tst === true && role === 'viewer';
  const { error: profileError } = await service
    .from('profiles')
    .upsert({ id: userId, name, role, work_ids: workIds, ...(tst ? { tst: true } : {}), ...(classes ?? {}) });
  if (profileError) return NextResponse.json({ error: `Conta criada, mas o perfil falhou: ${profileError.message}` }, { status: 500 });

  // Conta reaproveitada: o Portal vai deixá-la entrar? Se a leitura falhar, não avisa (o kit decide na entrada).
  let aviso: string | undefined;
  if (!created.data.user) {
    const { data: reused } = await service.auth.admin.getUserById(userId);
    if (reused?.user && !contaEntraPeloPortal(reused.user)) aviso = AVISO_CONTA_SEM_ORIGEM;
  }

  return NextResponse.json({ email, role, tst, ...(aviso ? { aviso } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}

/** A conta já existente no Auth compartilhado; a lista é pequena, então paginar basta. */
async function findUserIdByEmail(email: string): Promise<string | null> {
  const service = getServiceClient();
  for (let page = 1; ; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return null;
    const user = data.users.find(u => u.email?.toLowerCase() === email);
    if (user) return user.id;
    if (data.users.length < 200) return null;
  }
}
