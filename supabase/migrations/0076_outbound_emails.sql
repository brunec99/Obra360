-- Fila de e-mail do próprio Obra 360, entregue pela caixa aplicativo@atrincorporadora.com.br (11/12/2026, pedido do
-- usuário: "quero colocar o email do app para enviar os emails ao invés do nao-responda@taktengenharia").
--
-- Até a 0074 todo e-mail do Obra 360 entrava na fila do Takt Hub (takt.email_enqueue) e saía pelo SMTP do Takt, como
-- nao-responda@taktengenharia.com.br. A ATR passou a ter um n8n (https://atr-n8n.aironlab.com.br, administrado pelo
-- Thiago, AIRON Labs) com um subfluxo que envia pela caixa aplicativo@ ("ATR · Obra 360 (não responda)"). Esse
-- subfluxo só é chamado de dentro do n8n. Por isso:
--
--   1. o servidor do Obra 360 grava cada e-mail PRONTO (assunto, HTML e texto) nesta tabela, com chave de
--      idempotência (repetir o pedido não duplica o e-mail);
--   2. o fluxo "Obra 360 · fila de e-mail" do n8n, a cada minuto, pega até 20 linhas por outbound_email_claim,
--      chama o subfluxo do Thiago para cada uma e devolve o resultado por outbound_email_mark;
--   3. o n8n entra no banco com o papel obra360_mailer, que só executa essas duas funções: não lê nenhuma tabela.
--
-- Nada fica aberto na internet (o n8n busca; o Obra 360 não chama o n8n) e o servidor não precisa de variável nova.
--
-- Situação (status), no mesmo vocabulário de takt.email_outbox para o relatório semanal ler as duas filas igual:
--   pending    esperando o n8n (available_at diz a partir de quando);
--   sending    pega pelo n8n (claimed_at); se ficar assim 15 minutos, o n8n caiu no meio e a linha volta à fila;
--   sent       o subfluxo respondeu "enviado" (sent_at);
--   failed     "recusado" (endereço inválido, sem volta) ou "falhou" na 5ª tentativa;
--   cancelled  "retido_teste": o subfluxo está em modo de teste e reteve o e-mail.
-- result guarda a resposta crua do subfluxo; last_error, o motivo (até 500 caracteres, sem o corpo do e-mail).
--
-- Só ACRESCENTA tabela, funções e papel: vale com a versão no ar (que ainda usa a fila do Takt) e com a nova. Pode ser
-- rodada de novo. A senha do obra360_mailer NÃO está aqui: é definida à parte (docs/email.md) e fica só no n8n.

create table if not exists outbound_emails (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind ~ '^obra360\.[a-z0-9_]+$'),
  idempotency_key text not null unique check (length(idempotency_key) between 1 and 300),
  to_user_id uuid,
  to_email text not null check (to_email = lower(trim(to_email)) and to_email ~ '^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$'),
  subject text not null check (length(subject) between 1 and 200 and subject !~ '[\r\n]'),
  html text not null check (length(html) <= 65000 and html ~* '^\s*<!doctype html'),
  text_body text not null check (length(text_body) between 1 and 20000),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  result text check (result is null or result in ('enviado', 'retido_teste', 'recusado', 'falhou')),
  last_error text check (last_error is null or length(last_error) <= 500),
  available_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists outbound_emails_queue_idx on outbound_emails (available_at) where status in ('pending', 'sending');
create index if not exists outbound_emails_user_idx on outbound_emails (to_user_id, created_at desc);

-- Mesmo contrato das demais tabelas: RLS ligada sem política e acesso só pelo servidor. O grant é explícito porque
-- no projeto takt-hub a exposição automática de tabelas novas está desligada.
alter table outbound_emails enable row level security;
grant select, insert, update on outbound_emails to service_role;

comment on table outbound_emails is 'Fila de e-mail do Obra 360 (0076): o servidor grava o e-mail pronto; o fluxo do n8n da ATR entrega pela caixa aplicativo@ e devolve o resultado.';

-- Pega até p_limit e-mails para o n8n e os marca como "sending". As colunas devolvidas já têm os nomes do pedido do
-- subfluxo "Enviar e-mail ATR (Obra 360 e SGI)" (setor, para, cc, assunto, html, referencia, origem): o nó Execute
-- Workflow repassa o item como veio. Vai só o HTML, porque o subfluxo aceita html OU texto. Linha em "sending" há mais
-- de 15 minutos volta a ser entregue (o n8n caiu no meio); passada a 5ª tentativa, vira "failed" sem sair.
create or replace function outbound_email_claim(p_limit integer default 20)
returns table (referencia text, setor text, para text, cc text, assunto text, html text, origem text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.outbound_emails as o
     set status = 'failed',
         result = coalesce(o.result, 'falhou'),
         last_error = coalesce(o.last_error, 'Ficou sem resposta do n8n em 5 tentativas.')
   where o.status = 'sending'
     and o.claimed_at < now() - interval '15 minutes'
     and o.attempts >= 5;

  return query
  with picked as (
    select q.id
      from public.outbound_emails q
     where (q.status = 'pending' and q.available_at <= now())
        or (q.status = 'sending' and q.claimed_at < now() - interval '15 minutes')
     order by q.available_at, q.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), taken as (
    update public.outbound_emails as o
       set status = 'sending',
           claimed_at = now(),
           attempts = o.attempts + 1
      from picked
     where o.id = picked.id
    returning o.id, o.to_email, o.subject, o.html, o.kind, o.available_at, o.created_at
  )
  select t.id::text, 'obra360'::text, t.to_email, ''::text, t.subject, t.html, ('obra360-fila:' || t.kind)::text
    from taken t
   order by t.available_at, t.created_at;
end;
$$;

-- Grava a resposta do subfluxo para uma linha pega. "enviado" → sent; "retido_teste" → cancelled; "recusado" →
-- failed; "falhou" (ou resposta desconhecida) → volta à fila daqui a 5, 10, 15 e 20 minutos e vira failed na 5ª
-- tentativa. Linha que não está em "sending" (já marcada, ou id desconhecido) não muda: devolve false.
create or replace function outbound_email_mark(p_id text, p_result text, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result text := case when p_result in ('enviado', 'retido_teste', 'recusado', 'falhou') then p_result else 'falhou' end;
  v_error text := nullif(left(trim(coalesce(p_error, '')), 500), '');
  v_id uuid;
begin
  if p_id is null or p_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if v_result = 'falhou' and v_error is null and p_result is distinct from 'falhou' then
    v_error := left('Resposta inesperada do subfluxo: ' || coalesce(p_result, '(vazia)'), 500);
  end if;

  update public.outbound_emails as o
     set result = v_result,
         last_error = case when v_result = 'enviado' then null else v_error end,
         status = case
           when v_result = 'enviado' then 'sent'
           when v_result = 'retido_teste' then 'cancelled'
           when v_result = 'recusado' then 'failed'
           when o.attempts >= 5 then 'failed'
           else 'pending'
         end,
         sent_at = case when v_result = 'enviado' then now() else o.sent_at end,
         available_at = case
           when v_result = 'falhou' and o.attempts < 5 then now() + make_interval(mins => 5 * o.attempts)
           else o.available_at
         end
   where o.id = p_id::uuid
     and o.status = 'sending'
  returning o.id into v_id;

  return v_id is not null;
end;
$$;

-- As duas funções são SECURITY DEFINER e devolvem endereço e corpo de e-mail: ninguém além do n8n (obra360_mailer) e
-- do servidor (service_role) pode chamá-las. No Supabase os privilégios padrão do schema public dão EXECUTE a anon e
-- authenticated; por isso o revoke explícito (o mesmo cuidado da 0023 com o commit_planning).
revoke all on function outbound_email_claim(integer) from public, anon, authenticated;
revoke all on function outbound_email_mark(text, text, text) from public, anon, authenticated;
grant execute on function outbound_email_claim(integer) to service_role;
grant execute on function outbound_email_mark(text, text, text) to service_role;

-- Papel do n8n: entra no banco (pelo pooler) e só executa as duas funções acima. Nasce sem login; a senha e o LOGIN
-- são dados à parte, fora do repositório (docs/email.md, "Papel do n8n").
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'obra360_mailer') then
    create role obra360_mailer nologin noinherit connection limit 3;
  end if;
end;
$$;
grant usage on schema public to obra360_mailer;
grant execute on function outbound_email_claim(integer) to obra360_mailer;
grant execute on function outbound_email_mark(text, text, text) to obra360_mailer;

notify pgrst, 'reload schema';
