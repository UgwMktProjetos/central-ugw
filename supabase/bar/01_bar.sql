-- Bar do condomínio: pedidos na praia e na piscina.
-- Rode em um projeto Supabase SÓ do bar (não no da Central): SQL Editor > cole tudo > Run.
-- Pode rodar de novo sem perder dados.
--
-- Segurança: ninguém lê nem grava nas tabelas direto. Tudo passa pelas funções bar_*,
-- que conferem o token do morador ou se o usuário logado está em bar_equipe.

create table if not exists public.bar_config (
  id boolean primary key default true check (id),
  nome text not null default 'Bar do condomínio',
  codigo text not null default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  aviso text not null default '',
  praia_aberta boolean not null default false,
  piscina_aberta boolean not null default false,
  conta_unidade boolean not null default false
);
insert into public.bar_config default values on conflict do nothing;

create table if not exists public.bar_equipe (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.bar_itens (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 80),
  descricao text not null default '' check (length(descricao) <= 200),
  categoria text not null check (length(categoria) between 1 and 40),
  preco int not null check (preco between 0 and 1000000), -- centavos
  disponivel boolean not null default true,
  apagado boolean not null default false,
  criado_em timestamptz not null default now()
);

create table if not exists public.bar_moradores (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  nome text not null,
  unidade text not null,
  telefone text not null default '',
  criado_em timestamptz not null default now()
);

create table if not exists public.bar_pedidos (
  id uuid primary key default gen_random_uuid(),
  chave uuid not null,
  morador_id uuid not null references public.bar_moradores(id),
  dia date not null,
  numero int not null,
  nome text not null,
  unidade text not null,
  telefone text not null default '',
  area text not null check (area in ('praia','piscina')),
  ponto text not null,
  itens jsonb not null,           -- [{nome, preco, q}] como estava na hora do pedido
  total int not null,
  obs text not null default '',
  pagamento text not null check (pagamento in ('pix','cartao','dinheiro','conta')),
  status text not null default 'novo' check (status in ('novo','preparo','caminho','entregue','cancelado')),
  motivo text not null default '',
  criado_em timestamptz not null default now(),
  mudou_em timestamptz not null default now(),
  unique (morador_id, chave),     -- toque duplo ou reenvio não duplica o pedido
  unique (dia, numero)
);
create index if not exists bar_pedidos_abertos on public.bar_pedidos (status) where status in ('novo','preparo','caminho');

alter table public.bar_config enable row level security;
alter table public.bar_equipe enable row level security;
alter table public.bar_itens enable row level security;
alter table public.bar_moradores enable row level security;
alter table public.bar_pedidos enable row level security;
revoke all on public.bar_config, public.bar_equipe, public.bar_itens, public.bar_moradores, public.bar_pedidos from public, anon, authenticated;

-- ───────── apoio (não expostas) ─────────
create or replace function public.bar__pedido(p public.bar_pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(p) - 'chave' - 'morador_id'
$$;

create or replace function public.bar__cardapio() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(i) - 'apagado' - 'criado_em' order by i.criado_em, i.nome), '[]')
  from public.bar_itens i where not i.apagado
$$;

create or replace function public.bar__morador(p_token text) returns public.bar_moradores
language plpgsql stable security definer set search_path = '' as $$
declare m public.bar_moradores;
begin
  select * into m from public.bar_moradores where token_hash = sha256(convert_to(coalesce(p_token,''), 'UTF8'));
  if not found then raise exception 'Entre de novo com o código do condomínio.' using errcode = 'BAR01'; end if;
  return m;
end $$;

create or replace function public.bar__exige_equipe() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bar_equipe where user_id = auth.uid()) then
    raise exception 'Este usuário não faz parte da equipe do bar.' using errcode = 'BAR02';
  end if;
end $$;

-- ───────── morador ─────────
create or replace function public.bar_cadastrar(p_codigo text, p_nome text, p_unidade text, p_telefone text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if not exists (select 1 from public.bar_config where upper(codigo) = upper(trim(p_codigo))) then
    raise exception 'Código do condomínio incorreto. Confira no cartaz do bar.';
  end if;
  if length(trim(coalesce(p_nome,''))) not between 2 and 60 then raise exception 'Preencha seu nome.'; end if;
  if length(trim(coalesce(p_unidade,''))) not between 1 and 30 then raise exception 'Preencha seu apartamento.'; end if;
  insert into public.bar_moradores (token_hash, nome, unidade, telefone)
  values (sha256(convert_to(t,'UTF8')), trim(p_nome), trim(p_unidade), left(trim(coalesce(p_telefone,'')), 20));
  return t;
end $$;

create or replace function public.bar_inicio(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.bar_moradores := public.bar__morador(p_token);
begin
  return jsonb_build_object(
    'config', (select to_jsonb(c) - 'id' - 'codigo' from public.bar_config c),
    'eu', jsonb_build_object('nome', m.nome, 'unidade', m.unidade),
    'itens', public.bar__cardapio(),
    'pedidos', (select coalesce(jsonb_agg(public.bar__pedido(x) order by x.criado_em desc), '[]')
      from (select * from public.bar_pedidos where morador_id = m.id order by criado_em desc limit 20) x));
end $$;

create or replace function public.bar_pedir(
  p_token text, p_chave uuid, p_area text, p_ponto text, p_itens jsonb, p_total int, p_obs text, p_pagamento text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.bar_moradores := public.bar__morador(p_token);
  c public.bar_config; r public.bar_pedidos; v_itens jsonb; v_total bigint; v_n int; v_ok int;
  v_dia date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform pg_advisory_xact_lock(hashtext('bar_pedir')); -- um por vez: numeração sem repetir
  select * into r from public.bar_pedidos where morador_id = m.id and chave = p_chave;
  if found then return public.bar__pedido(r); end if;

  select * into c from public.bar_config;
  if p_area is null or p_area not in ('praia','piscina') then raise exception 'Escolha praia ou piscina.'; end if;
  if not (case p_area when 'praia' then c.praia_aberta else c.piscina_aberta end) then
    raise exception 'O atendimento na % está fechado agora.', p_area; end if;
  if length(trim(coalesce(p_ponto,''))) not between 1 and 60 then raise exception 'Diga onde você está (mesa, guarda-sol...).'; end if;
  if p_pagamento is null or p_pagamento not in ('pix','cartao','dinheiro','conta') or (p_pagamento = 'conta' and not c.conta_unidade) then
    raise exception 'Escolha a forma de pagamento.'; end if;
  if (select count(*) from public.bar_pedidos where morador_id = m.id and status in ('novo','preparo','caminho')) >= 5 then
    raise exception 'Você já tem 5 pedidos em andamento. Espere um chegar para pedir mais.'; end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then raise exception 'Seu pedido está vazio.'; end if;
  v_n := jsonb_array_length(p_itens);
  if v_n not between 1 and 40 then raise exception 'Seu pedido está vazio ou grande demais.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_itens) e(id uuid, q int) where e.q is null or e.q not between 1 and 30)
    or (select count(distinct e.id) from jsonb_to_recordset(p_itens) e(id uuid, q int)) <> v_n then
    raise exception 'Quantidade inválida.'; end if;
  select count(*), sum(i.preco::bigint * e.q),
         jsonb_agg(jsonb_build_object('nome', i.nome, 'preco', i.preco, 'q', e.q) order by i.criado_em, i.nome)
    into v_ok, v_total, v_itens
    from jsonb_to_recordset(p_itens) e(id uuid, q int)
    join public.bar_itens i on i.id = e.id and i.disponivel and not i.apagado;
  if v_ok <> v_n then raise exception 'Um dos itens acabou de esgotar. Confira o pedido.'; end if;
  if v_total is distinct from p_total then raise exception 'Um preço mudou. Confira o total e envie de novo.'; end if;

  insert into public.bar_pedidos (chave, morador_id, dia, numero, nome, unidade, telefone, area, ponto, itens, total, obs, pagamento)
  values (p_chave, m.id, v_dia, (select coalesce(max(numero),0) + 1 from public.bar_pedidos where dia = v_dia),
    m.nome, m.unidade, m.telefone, p_area, trim(p_ponto), v_itens, v_total, left(trim(coalesce(p_obs,'')), 300), p_pagamento)
  returning * into r;
  return public.bar__pedido(r);
end $$;

create or replace function public.bar_desistir(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.bar_moradores := public.bar__morador(p_token);
begin
  update public.bar_pedidos set status = 'cancelado', motivo = 'Cancelado pelo morador', mudou_em = now()
  where id = p_id and morador_id = m.id and status = 'novo';
  if not found then raise exception 'O bar já começou este pedido. Fale com a equipe para cancelar.'; end if;
end $$;

-- ───────── equipe do bar ─────────
create or replace function public.bar_painel() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.bar__exige_equipe();
  return jsonb_build_object(
    'config', (select to_jsonb(c) - 'id' from public.bar_config c),
    'itens', public.bar__cardapio(),
    'pedidos', (select coalesce(jsonb_agg(public.bar__pedido(p) order by p.criado_em), '[]')
      from public.bar_pedidos p where p.status in ('novo','preparo','caminho')));
end $$;

create or replace function public.bar_dia(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.bar__exige_equipe();
  return (select coalesce(jsonb_agg(public.bar__pedido(p) order by p.numero desc), '[]') from public.bar_pedidos p where p.dia = p_dia);
end $$;

create or replace function public.bar_mudar(p_id uuid, p_de text, p_para text, p_motivo text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bar__exige_equipe();
  update public.bar_pedidos set status = p_para, mudou_em = now(),
    motivo = case when p_para = 'cancelado' then left(trim(coalesce(p_motivo,'')), 200) else '' end
  where id = p_id and status = p_de;
  if not found then raise exception 'Outra pessoa da equipe já mudou este pedido.'; end if;
end $$;

create or replace function public.bar_salvar_item(p_id uuid, p_nome text, p_descricao text, p_categoria text, p_preco int, p_disponivel boolean, p_apagado boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bar__exige_equipe();
  if p_id is null then
    insert into public.bar_itens (nome, descricao, categoria, preco, disponivel)
    values (trim(p_nome), trim(p_descricao), trim(p_categoria), p_preco, p_disponivel);
  else
    update public.bar_itens set nome = trim(p_nome), descricao = trim(p_descricao), categoria = trim(p_categoria),
      preco = p_preco, disponivel = p_disponivel, apagado = p_apagado where id = p_id;
  end if;
end $$;

create or replace function public.bar_salvar_config(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bar__exige_equipe();
  if p ? 'codigo' and length(trim(p->>'codigo')) < 4 then raise exception 'O código precisa de pelo menos 4 letras ou números.'; end if;
  update public.bar_config set
    nome = coalesce(nullif(left(trim(p->>'nome'), 60), ''), nome),
    codigo = coalesce(left(trim(p->>'codigo'), 20), codigo),
    aviso = coalesce(left(trim(p->>'aviso'), 200), aviso),
    praia_aberta = coalesce((p->>'praia_aberta')::boolean, praia_aberta),
    piscina_aberta = coalesce((p->>'piscina_aberta')::boolean, piscina_aberta),
    conta_unidade = coalesce((p->>'conta_unidade')::boolean, conta_unidade)
  where id;
end $$;

-- Permissões: o Supabase libera funções novas para todos, então fecha tudo e abre só o necessário.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as s, p.proname as n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname like 'bar\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.n in ('bar_cadastrar','bar_inicio','bar_pedir','bar_desistir') then
      execute format('grant execute on function %s to anon, authenticated', f.s);
    elsif f.n in ('bar_painel','bar_dia','bar_mudar','bar_salvar_item','bar_salvar_config') then
      execute format('grant execute on function %s to authenticated', f.s);
    end if;
  end loop;
end $$;
