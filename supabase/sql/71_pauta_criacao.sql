-- =====================================================================
-- 71 · Pauta de Criação dentro da Central
-- A página é a mesma Pauta que morava no claude.ai (public/pauta/index.html), num iframe.
-- Cada pedido é um documento: path 'pedidos/<id>'; recados ficam em 'pedidos/<id>/itens/<id>'.
--
-- Quem acessa:
--   * dono/sócios (team_members, is_member()): tudo, como no resto da Central.
--   * equipe de criação (criacao_equipe, is_criacao()): SÓ a Pauta. Não lê nenhuma outra tabela,
--     porque todas as outras usam is_member(). Pode marcar copy/vídeo, concluir e mandar recado;
--     não cria, não edita o briefing e não apaga pedido.
-- A equipe entra pelo link de convite da criação (?criacao=<código>&papel=copy|edicao).
-- =====================================================================

-- 1) equipe de criação --------------------------------------------------
create table if not exists public.criacao_equipe (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  nome     text not null,
  email    text,
  papel    text not null default 'copy' check (papel in ('copy', 'edicao')),
  ativo    boolean not null default true,
  entrou_em timestamptz not null default now()
);
alter table public.criacao_equipe enable row level security;

create or replace function public.is_criacao() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from criacao_equipe where user_id = auth.uid() and ativo)
$$;

drop policy if exists criacao_equipe_ler on public.criacao_equipe;
create policy criacao_equipe_ler on public.criacao_equipe for select
  using (public.is_member() or user_id = auth.uid());
drop policy if exists criacao_equipe_dono on public.criacao_equipe;
create policy criacao_equipe_dono on public.criacao_equipe for all
  using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.criacao_equipe to authenticated;
grant all on public.criacao_equipe to service_role;

-- código do convite da criação (separado do convite de sócio)
alter table public.settings add column if not exists criacao_convite text;

create or replace function public.rotate_criacao_convite() returns text
language plpgsql security definer set search_path = public as $$
declare c text := encode(gen_random_bytes(9), 'hex');
begin
  if not is_member() then raise exception 'forbidden'; end if;
  update settings set criacao_convite = c where id = 1;
  return c;
end $$;

create or replace function public.criacao_convite_atual() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'forbidden'; end if;
  return (select criacao_convite from settings where id = 1);
end $$;

-- entra na equipe de criação com o código do link. Sócio nunca vira "criação".
create or replace function public.join_criacao(code text, display_name text default '', papel_ text default 'copy')
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean; em text;
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from criacao_equipe where user_id = auth.uid()) then
    return exists (select 1 from criacao_equipe where user_id = auth.uid() and ativo);
  end if;
  if exists (select 1 from team_members where user_id = auth.uid()) then return false; end if;
  select (s.criacao_convite is not null and s.criacao_convite = code) into ok from settings s where id = 1;
  if not coalesce(ok, false) then return false; end if;
  select email into em from auth.users where id = auth.uid();
  insert into criacao_equipe (user_id, nome, email, papel)
  values (auth.uid(), coalesce(nullif(trim(display_name), ''), split_part(em, '@', 1)), em,
          case when papel_ = 'edicao' then 'edicao' else 'copy' end);
  return true;
end $$;

-- nomes de quem marcou/escreveu (a criação não lê team_members, então vem por aqui)
create or replace function public.criacao_nomes(ids uuid[]) returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select t.user_id, t.name from team_members t where t.user_id = any(ids) and (is_member() or is_criacao())
  union all
  select c.user_id, c.nome from criacao_equipe c where c.user_id = any(ids) and (is_member() or is_criacao())
$$;

-- 2) documentos da Pauta ------------------------------------------------
create table if not exists public.criacao_docs (
  path text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.criacao_docs enable row level security;

drop policy if exists criacao_docs_ler on public.criacao_docs;
create policy criacao_docs_ler on public.criacao_docs for select
  using (public.is_member() or public.is_criacao());
drop policy if exists criacao_docs_dono on public.criacao_docs;
create policy criacao_docs_dono on public.criacao_docs for all
  using (public.is_member()) with check (public.is_member());
-- a criação só cria recado assinado por ela mesma
drop policy if exists criacao_docs_recado on public.criacao_docs;
create policy criacao_docs_recado on public.criacao_docs for insert
  with check (public.is_criacao() and path ~ '^pedidos/[^/]+/itens/[^/]+$' and data->>'por' = auth.uid()::text);

grant select, insert, update, delete on public.criacao_docs to authenticated;
grant all on public.criacao_docs to service_role;
alter table public.criacao_docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.criacao_docs;
exception when duplicate_object then null; end $$;

-- muda só os campos enviados, no banco (duas pessoas marcando criativos ao mesmo tempo não se atropelam).
-- {"__delete__": true} apaga o campo. A criação só pode mexer nos criativos (c01…c30), em concluir e no contador de recados.
create or replace function public.criacao_merge(p text, patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare atual jsonb; k text; v jsonb; novo jsonb;
begin
  if not (is_member() or is_criacao()) then raise exception 'forbidden'; end if;
  if not is_member() then
    if p !~ '^pedidos/[^/]+$' then raise exception 'forbidden'; end if;
    for k in select jsonb_object_keys(patch) loop
      if k !~ '^c[0-9]{2}$' and k not in ('concluidaEm', 'concluidaPor', 'nComent', 'atualizadoEm') then
        raise exception 'sem permissão para mudar %', k;
      end if;
    end loop;
  end if;
  select data into atual from criacao_docs where path = p for update;
  if atual is null then raise exception 'documento não existe'; end if;
  novo := atual;
  for k, v in select * from jsonb_each(patch) loop
    if v = '{"__delete__": true}'::jsonb then novo := novo - k; else novo := jsonb_set(novo, array[k], v, true); end if;
  end loop;
  update criacao_docs set data = novo, updated_at = now(), updated_by = auth.uid() where path = p;
  return novo;
end $$;

grant execute on function public.is_criacao(), public.join_criacao(text, text, text), public.rotate_criacao_convite(),
  public.criacao_convite_atual(), public.criacao_nomes(uuid[]), public.criacao_merge(text, jsonb) to authenticated;

-- 3) cria o código do convite se ainda não existir
update public.settings set criacao_convite = encode(gen_random_bytes(9), 'hex') where id = 1 and criacao_convite is null;
