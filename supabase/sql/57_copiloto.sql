-- 57: Copiloto de Anúncios dentro da Central (fase 1: só leitura).
-- Traz para a Central o que o "Copiloto de Anúncios" do claude.ai fazia: gasto por anúncio e por dia na Meta,
-- vendas por anúncio na Leona (e na Leona2 do México), e o motor que recomenda pausar, ficar de olho, escalar e testar.
--
-- Quem grava: a função "copiloto-sync" (supabase/painel/copiloto-sync.ts), com a service_role, a cada 15 minutos.
-- Quem lê: só quem tem acesso ao financeiro (public.is_finance()), porque são números de gasto e faturamento.
-- As regras (metas por produto, ROAS mínimo etc.) ficam em cop_config e são editadas na Central (Anúncios → Regras).
--
-- Ordem para ligar:
--   1) rodar este arquivo no SQL Editor;
--   2) publicar a função copiloto-sync (Verify JWT DESLIGADO) e conferir os segredos META_TOKEN,
--      LEONA_TOKEN_VINICIUS e LEONA_TOKEN_UGW (ver o cabeçalho da função);
--   3) rodar o bloco do cron no fim deste arquivo.

-- contas de anúncio da Meta (usar = entra na leitura; por padrão as "CONTA DÓLAR 2 a 7" e as da BM do México)
create table if not exists public.cop_contas (
  id            text primary key,                 -- ID da conta, sem o "act_"
  nome          text not null default '',
  moeda         text not null default 'USD',
  status        text,
  business      text,
  usar          boolean not null default false,
  atualizado_em timestamptz not null default now()
);

-- campanhas e conjuntos: nome exato do Gerenciador, status e orçamento (na moeda da conta, já em unidades, não centavos)
create table if not exists public.cop_campanhas (
  id            text primary key,
  conta         text not null,
  nome          text not null default '',
  status        text,                             -- effective_status da Meta (ACTIVE, PAUSED…)
  orc_diario    numeric(14,2),
  orc_vitalicio numeric(14,2),
  atualizado_em timestamptz not null default now()
);
create index if not exists cop_campanhas_conta on public.cop_campanhas (conta);

create table if not exists public.cop_conjuntos (
  id            text primary key,
  conta         text not null,
  campanha      text,
  nome          text not null default '',
  orc_diario    numeric(14,2),
  orc_vitalicio numeric(14,2),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.cop_anuncios (
  id            text primary key,                 -- o mesmo source_id das vendas da Leona
  conta         text not null,
  conjunto      text,
  campanha      text,
  nome          text not null default '',
  atualizado_em timestamptz not null default now()
);

-- gasto por anúncio e por dia (só dias com gasto > 0). gasto = moeda da conta; gasto_brl = convertido no dia da leitura
create table if not exists public.cop_gasto (
  anuncio   text not null,
  dia       date not null,
  conta     text not null,
  gasto     numeric(14,2) not null,
  gasto_brl numeric(14,2) not null,
  primary key (anuncio, dia)
);
create index if not exists cop_gasto_dia on public.cop_gasto (dia);

-- vendas da Leona por anúncio e por dia (faturamento em reais). mx = veio da Leona 2 (operação UGW); false = Leona 1 (operação Vini)
create table if not exists public.cop_vendas (
  anuncio     text not null,
  dia         date not null,
  vendas      int not null default 0,
  faturamento numeric(14,2) not null default 0,
  mx          boolean not null default false,
  produtos    jsonb not null default '{}'::jsonb, -- { "nome do produto": nº de vendas }
  conexoes    jsonb not null default '{}'::jsonb, -- { "número de WhatsApp": nº de vendas }
  primary key (anuncio, dia)
);
create index if not exists cop_vendas_dia on public.cop_vendas (dia);

-- mudanças de orçamento lidas do histórico de atividades da Meta (qualquer origem: app, Gerenciador, Leona)
-- servem para "Mexido Hoje", para a espera depois de um aumento e para "Baixar o Orçamento"
create table if not exists public.cop_orcamentos_log (
  id       text primary key,                      -- entidade|quando|novo valor
  nivel    text not null check (nivel in ('campaign','adset')),
  entidade text not null,
  nome     text not null default '',
  conta    text not null,
  em       timestamptz not null,
  de       numeric(14,2),
  para     numeric(14,2),
  moeda    text,
  app      text,
  diario   boolean not null default true
);
create index if not exists cop_orcamentos_log_em on public.cop_orcamentos_log (em desc);

-- regras do motor (mesmo formato do artefato: { windowDays, minSpend, cpaProducts: [...], ... })
create table if not exists public.cop_config (
  id         int primary key default 1 check (id = 1),
  valores    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.cop_config (id) values (1) on conflict (id) do nothing;

-- situação da última leitura (a tela mostra "atualizado há X min" e os avisos de erro)
create table if not exists public.cop_sync (
  id         int primary key default 1 check (id = 1),
  em         timestamptz,
  ok         boolean,
  detalhes   jsonb not null default '{}'::jsonb,   -- câmbio, dias cobertos, contas lidas, vendas lidas, avisos
  erro       text
);
insert into public.cop_sync (id) values (1) on conflict (id) do nothing;

-- ------------------------------------------------------------------ segurança: só quem vê o financeiro
do $$
declare t text;
begin
  foreach t in array array['cop_contas','cop_campanhas','cop_conjuntos','cop_anuncios','cop_gasto','cop_vendas','cop_orcamentos_log','cop_config','cop_sync'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists cop_ler on public.%I', t);
    execute format('create policy cop_ler on public.%I for select using (public.is_finance())', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- a tela pode mudar as regras e escolher as contas; o resto só a função grava
drop policy if exists cop_config_editar on public.cop_config;
create policy cop_config_editar on public.cop_config for update using (public.is_finance()) with check (public.is_finance());
grant update on public.cop_config to authenticated;
drop policy if exists cop_contas_editar on public.cop_contas;
create policy cop_contas_editar on public.cop_contas for update using (public.is_finance()) with check (public.is_finance());
grant update (usar) on public.cop_contas to authenticated;

-- tempo real: a tela se atualiza sozinha quando a função termina uma leitura
alter publication supabase_realtime add table public.cop_sync, public.cop_config;

-- ------------------------------------------------------------------ cron (rodar depois de publicar a função)
-- A cada 15 minutos relê os últimos 3 dias; uma vez por dia (04:20 de Brasília) relê 30 dias inteiros.
select cron.unschedule('copiloto-sync') where exists (select 1 from cron.job where jobname = 'copiloto-sync');
select cron.schedule('copiloto-sync', '*/15 * * * *', $$ select public.call_function('copiloto-sync'); $$);
select cron.unschedule('copiloto-sync-30d') where exists (select 1 from cron.job where jobname = 'copiloto-sync-30d');
select cron.schedule('copiloto-sync-30d', '20 7 * * *', $$ select public.call_function('copiloto-sync?dias=30'); $$);
