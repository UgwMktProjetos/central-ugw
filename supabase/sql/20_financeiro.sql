-- Central UGW — área Financeira (faturamento, custos, caixa, metas e distribuição de lucro)
-- Só quem tem acesso ao financeiro (dono, ou membro marcado em Ajustes) lê ou grava estas tabelas.
-- Rodado em produção em 01/12/2026.

-- ------------------------------------------------------------------ quem vê o financeiro
alter table public.team_members add column if not exists financeiro boolean not null default false;
update public.team_members set financeiro = true where role = 'dono';

create or replace function public.is_finance() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where user_id = auth.uid() and (role = 'dono' or financeiro));
$$;

-- só o dono libera / tira o acesso de alguém
create or replace function public.set_finance_access(target uuid, allow boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.team_members where user_id = auth.uid() and role = 'dono') then
    raise exception 'Só o dono pode liberar o financeiro';
  end if;
  update public.team_members set financeiro = allow where user_id = target;
end $$;

-- ------------------------------------------------------------------ tabelas
-- configuração única: caixa inicial, sócios (% do lucro) e categorias
create table if not exists public.fin_config (
  id               int primary key default 1 check (id = 1),
  caixa_inicial    numeric(14,2) not null default 0,
  caixa_desde      date not null default date_trunc('month', now())::date,
  socios           jsonb not null default '[{"nome":"Vinícius","pct":50},{"nome":"João","pct":25},{"nome":"Luís","pct":25}]',
  cat_entrada      jsonb not null default '["Saque XPAG","Vendas","Rendimentos","Comissão","Outras Entradas"]',
  cat_saida        jsonb not null default '["Tráfego / Anúncios","Chips e Contingência","Ferramentas","Equipe","Impostos","Taxas","Outros Custos"]',
  updated_at       timestamptz not null default now()
);
insert into public.fin_config (id) values (1) on conflict do nothing;

-- entradas (faturamento) e saídas (custos)
create table if not exists public.fin_lancamentos (
  id          uuid primary key default gen_random_uuid(),
  data        date not null default current_date,
  tipo        text not null check (tipo in ('entrada', 'saida')),
  categoria   text not null default '',
  descricao   text not null default '',
  valor       numeric(14,2) not null check (valor > 0),
  orig_valor  numeric(14,2),                       -- saque da XPAG: valor sacado na moeda de origem
  orig_moeda  text,                                -- 'MXN'
  cotacao     numeric(12,6),                       -- cotação do mercado no dia (para calcular as taxas)
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists fin_lanc_data on public.fin_lancamentos (data);

-- metas do mês (faturamento, lucro, teto de custos e % guardada no caixa)
create table if not exists public.fin_meses (
  id                uuid primary key default gen_random_uuid(),
  mes               date not null unique,          -- sempre o dia 1 do mês
  meta_faturamento  numeric(14,2),
  meta_lucro        numeric(14,2),
  teto_custos       numeric(14,2),
  reserva_pct       numeric(5,2) not null default 0, -- % do lucro que fica no caixa antes de dividir
  obs               text not null default '',
  created_at        timestamptz not null default now()
);

-- outras metas do mês, em texto (ex.: "Lançar oferta nova", "Bater 100 vendas/dia")
create table if not exists public.fin_metas (
  id          uuid primary key default gen_random_uuid(),
  mes         date not null,
  titulo      text not null,
  alvo        numeric(14,2),
  atual       numeric(14,2),
  concluida   boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

-- pagamentos de lucro feitos a cada sócio (saem do caixa)
create table if not exists public.fin_distribuicoes (
  id          uuid primary key default gen_random_uuid(),
  mes         date not null,                       -- mês do lucro
  socio       text not null,
  valor       numeric(14,2) not null check (valor > 0),
  pago_em     date not null default current_date,
  obs         text not null default '',
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

-- faturamento diário: gasto com anúncios em US$ e vendas em MX$, cada um com a cotação em R$ do momento
create table if not exists public.fin_dias (
  id          uuid primary key default gen_random_uuid(),
  dia         date not null unique,
  gasto_usd   numeric(14,2),
  cot_usd     numeric(12,6),
  fat_mxn     numeric(14,2),
  cot_mxn     numeric(12,6),
  cot_em      timestamptz,                         -- quando a cotação foi pega
  obs         text not null default '',
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- movimentos da Conta Simples (banco principal), puxados toda noite pela função conta-simples-sync
-- valor > 0 = entrou na conta; valor < 0 = saiu. natureza = o que aquilo é (null = ainda não classificado)
create table if not exists public.fin_banco (
  id           text primary key,                    -- 'cs-' + id da Conta Simples
  data         date not null,
  valor        numeric(14,2) not null,
  tipo         text not null default '',            -- PIX Enviado, Recebimento via PIX, Rentabilidade…
  contraparte  text not null default '',
  descricao    text not null default '',
  natureza     text check (natureza in ('saque_xpag','anuncios','distribuicao','entrada','saida','transferencia')),
  categoria    text,
  socio        text,
  mes_ref      date,                                -- distribuição: lucro de qual mês
  obs          text not null default '',
  raw          jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists fin_banco_data on public.fin_banco (data);

-- regras: "movimento de FULANO (entrada/saída) é sempre X"
create table if not exists public.fin_regras (
  id          uuid primary key default gen_random_uuid(),
  chave       text not null,                        -- contraparte normalizada (maiúsculas, sem acento)
  sentido     text not null check (sentido in ('entrada','saida')),
  natureza    text not null,
  categoria   text,
  socio       text,
  created_at  timestamptz not null default now(),
  unique (chave, sentido)
);

-- o que já foi combinado com o Vinícius
insert into public.fin_regras (chave, sentido, natureza, categoria, socio) values
  ('NETWISE INOVACAO E NEGOCIOS LTDA', 'entrada', 'saque_xpag', null, null),
  ('ZYVAH TECNOLOGIA E NEGOCIOS LTDA', 'entrada', 'saque_xpag', null, null),
  ('BLIND PAY SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA', 'saida', 'anuncios', null, null),
  ('EVM NEGOCIOS LTDA', 'saida', 'distribuicao', null, 'Vinícius'),
  ('JOAO VITOR DE MELO', 'saida', 'distribuicao', null, 'João'),
  ('LUIS FELLIPE DE MELO', 'saida', 'distribuicao', null, 'Luís'),
  ('TIM S A', 'saida', 'saida', 'Chips e Contingência', null),
  ('RENTABILIDADE CDI', 'entrada', 'entrada', 'Rendimentos', null)
on conflict (chave, sentido) do nothing;

-- ------------------------------------------------------------------ segurança: só financeiro
do $$
declare t text;
begin
  foreach t in array array['fin_config','fin_lancamentos','fin_meses','fin_metas','fin_distribuicoes','fin_dias','fin_banco','fin_regras'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists fin_all on public.%I', t);
    execute format('create policy fin_all on public.%I for all using (public.is_finance()) with check (public.is_finance())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

grant execute on function public.is_finance(), public.set_finance_access(uuid, boolean) to authenticated;

-- tempo real (as telas de todos se atualizam sozinhas)
alter publication supabase_realtime add table public.fin_config, public.fin_lancamentos, public.fin_meses, public.fin_metas, public.fin_distribuicoes, public.fin_dias, public.fin_banco, public.fin_regras;

-- a função conta-simples-sync grava com a service_role
grant all on public.fin_config, public.fin_lancamentos, public.fin_meses, public.fin_metas, public.fin_distribuicoes, public.fin_dias, public.fin_banco, public.fin_regras to service_role;
