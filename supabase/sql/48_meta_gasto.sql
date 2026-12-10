-- 48: Gasto da Meta automático (função "meta-gasto", supabase/painel/meta-gasto.ts).
-- A função lê o gasto de todas as contas de anúncio do META_TOKEN (o mesmo do robô de quedas) e grava aqui,
-- por conta, campanha, anúncio e dia. Depois soma as Contas Dólar e escreve o "Gasto US$" do Faturamento (fin_dias).
-- Só lê a Meta: nunca muda campanha.

-- contas de anúncio que o token enxerga. entra_faturamento: o gasto dela soma no "Gasto US$" do Faturamento
-- (começa ligado para as contas em dólar; dá para mudar na tela ROI por Campanha e Chip).
create table if not exists public.meta_contas (
  id                 text primary key,             -- id da conta, sem o "act_"
  nome               text not null default '',
  moeda              text not null default 'USD',
  fuso               text,
  status             int,
  entra_faturamento  boolean,                      -- null = ainda não decidido (a função liga se for USD)
  atualizado_em      timestamptz not null default now()
);

-- gasto por anúncio e dia (o dia é o do fuso da conta de anúncio, igual ao Gerenciador)
create table if not exists public.meta_gasto (
  dia            date not null,
  anuncio_id     text not null,
  anuncio_nome   text not null default '',
  conjunto_id    text,
  conjunto_nome  text not null default '',
  campanha_id    text not null,
  campanha_nome  text not null default '',
  conta_id       text not null,
  moeda          text not null default 'USD',
  gasto          numeric(14,2) not null default 0,   -- na moeda da conta
  impressoes     bigint not null default 0,
  cliques        bigint not null default 0,          -- cliques no link
  atualizado_em  timestamptz not null default now(),
  primary key (dia, anuncio_id)
);
create index if not exists meta_gasto_campanha on public.meta_gasto (campanha_id, dia);
create index if not exists meta_gasto_anuncio on public.meta_gasto (anuncio_id);

-- de onde veio o "Gasto US$" de cada dia do Faturamento: 'meta' (automático) ou 'manual' (alguém digitou; a função não mexe mais)
alter table public.fin_dias add column if not exists gasto_fonte text check (gasto_fonte in ('meta', 'manual'));
alter table public.fin_dias add column if not exists gasto_meta_em timestamptz;   -- última leitura da Meta

-- quem vê o financeiro lê; só a função (service_role) grava. A exceção é ligar/desligar entra_faturamento.
alter table public.meta_contas enable row level security;
alter table public.meta_gasto enable row level security;
drop policy if exists fin_le on public.meta_contas;
create policy fin_le on public.meta_contas for select using (public.is_finance());
drop policy if exists fin_muda on public.meta_contas;
create policy fin_muda on public.meta_contas for update using (public.is_finance()) with check (public.is_finance());
drop policy if exists fin_le on public.meta_gasto;
create policy fin_le on public.meta_gasto for select using (public.is_finance());
grant select, update (entra_faturamento) on public.meta_contas to authenticated;
grant select on public.meta_gasto to authenticated;
grant all on public.meta_contas, public.meta_gasto to service_role;

-- total do dia das contas que entram no Faturamento (só as em dólar), para a tela mostrar o valor da Meta
create or replace view public.meta_gasto_dia with (security_invoker = true) as
  select g.dia, round(sum(g.gasto), 2) as gasto_usd, max(g.atualizado_em) as atualizado_em
  from public.meta_gasto g join public.meta_contas c on c.id = g.conta_id
  where c.entra_faturamento and c.moeda = 'USD'
  group by g.dia;
grant select on public.meta_gasto_dia to authenticated, service_role;

select 'ok' as tabelas_do_gasto_da_meta;
