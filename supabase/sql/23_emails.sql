-- RODADO em 03/12/2026 (+ insert do domínio mailugw.online, comprado na GoDaddy). Painel "E-mails": endereços num domínio próprio (catch-all) + caixa de entrada única.
-- Como funciona: o domínio fica na Cloudflare com Email Routing → "Catch-all" manda TODO e-mail para um Email Worker,
-- que posta a mensagem na função "email-entrada" (Supabase). A função grava em email_mensagens, acha o código
-- (Meta / WhatsApp) e liga à caixa pelo endereço. Endereço que ninguém gerou na Central também é guardado (caixa_id nulo).
-- Só o dono e quem ele liberar em Ajustes (team_members.emails) veem — quem vê os códigos consegue entrar nas contas.

alter table public.team_members add column if not exists emails boolean not null default false;
update public.team_members set emails = true where role = 'dono';

create or replace function public.is_emails() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where user_id = auth.uid() and (role = 'dono' or emails));
$$;

create or replace function public.set_emails_access(target uuid, allow boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.team_members where user_id = auth.uid() and role = 'dono') then
    raise exception 'Só o dono pode liberar os e-mails';
  end if;
  update public.team_members set emails = allow where user_id = target;
end $$;

-- domínios ligados (ex.: algumcoisa.com)
create table if not exists public.email_dominios (
  id         uuid primary key default gen_random_uuid(),
  dominio    text not null unique,
  ativo      boolean not null default true,
  created_at timestamptz not null default now()
);

-- endereços gerados na Central
create table if not exists public.email_caixas (
  id         uuid primary key default gen_random_uuid(),
  endereco   text not null unique,              -- sempre minúsculo
  dominio    text not null,
  chip_id    uuid references public.chips(id) on delete set null,
  obs        text,
  arquivado  boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- mensagens que chegaram (de qualquer endereço do domínio)
create table if not exists public.email_mensagens (
  id          uuid primary key default gen_random_uuid(),
  caixa_id    uuid references public.email_caixas(id) on delete set null,
  para        text not null,
  de          text,
  de_nome     text,
  assunto     text,
  texto       text,
  html        text,
  codigo      text,      -- código achado (ex.: 482913)
  plataforma  text,      -- meta | whatsapp | outro
  lido        boolean not null default false,
  recebido_em timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists email_mensagens_para_idx on public.email_mensagens (para, recebido_em desc);
create index if not exists email_mensagens_recebido_idx on public.email_mensagens (recebido_em desc);

do $$
declare t text;
begin
  foreach t in array array['email_dominios', 'email_caixas', 'email_mensagens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists emails_all on public.%I', t);
    execute format('create policy emails_all on public.%I for all using (public.is_emails()) with check (public.is_emails())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

grant execute on function public.is_emails(), public.set_emails_access(uuid, boolean) to authenticated;
alter publication supabase_realtime add table public.email_dominios, public.email_caixas, public.email_mensagens;
grant all on public.email_dominios, public.email_caixas, public.email_mensagens to service_role;
