-- 34: Testes de Conexão (Anotações → Testes de Conexão).
-- Cada linha = uma reconexão de chip com as variáveis do teste, para descobrir o que derruba os chips.
--
-- O que é preenchido sozinho (ninguém precisa digitar):
--   • Ao criar o teste (gatilho testes_conexao_ficha): foto do chip naquele momento — etiqueta, número,
--     conta do ChipFlow, celular, dias de aquecimento, quantas vezes já caiu, última queda, se já teve
--     análise / restrição / perdido, total de chips no ChipFlow por conta. Se o teste for anotado depois
--     (retroativo), também já busca a queda, o motivo, a restrição e a análise no histórico.
--   • Depois (gatilhos testes_conexao_evento e testes_conexao_chipflow): quando o chip cai (Leona ou
--     ChipFlow), pega restrição ou sobe para análise, o teste mais recente daquele chip é atualizado.
--     O motivo (disconnected / logged_out) vem do webhook do ChipFlow (chipflow_events).
--   • horas_parado e minutos_ate_cair são colunas calculadas.
-- Os gatilhos nunca travam a gravação do evento: qualquer erro neles é ignorado (exception when others).

create table if not exists public.testes_conexao (
  id                     uuid primary key default gen_random_uuid(),
  chip_id                uuid references public.chips(id) on delete set null,

  -- foto do chip no momento do teste (automático)
  etiqueta               text,
  numero                 text,
  conta_chipflow         text,
  celular                text,
  plataforma             text,
  dias_aquecimento       int,
  quedas_antes           int,
  ultima_queda_em        timestamptz,
  teve_analise           boolean,
  teve_restricao         boolean,
  teve_perdido           boolean,
  total_chipflow_momento jsonb,          -- {"Vinícius": 40, "UGW": 35} chips no ChipFlow por conta

  -- aparelho e app
  aparelho_modelo        text,
  versao_app             text,
  trocou_aparelho        boolean,

  -- rede
  rede_conexao           text check (rede_conexao in ('4g', 'wifi')),
  rede_uso               text check (rede_uso in ('4g', 'wifi', 'trocou_wifi')),
  wifi_nome              text,

  -- como conectou
  metodo                 text check (metodo in ('qr', 'codigo')),
  problema_conexao       text check (problema_conexao in ('nenhum', 'qr_nao_carregou', 'codigo_nao_chegou', 'caiu_na_hora', 'nao_funciona')),
  lote_id                uuid,             -- testes feitos juntos (mesmo lote)
  lote_qtd               int,
  intervalo_min          int,

  -- comportamento do app
  app_segundo_plano      text check (app_segundo_plano in ('aberto', 'fechado')),
  economia_bateria       boolean,
  na_tomada              boolean,
  dados_segundo_plano    boolean,          -- true = permitidos

  -- contexto
  instabilidade_aviso    boolean,
  instabilidade_texto    text,
  dados_incertos         boolean not null default false, -- alguma variável foi anotada "de memória" (ex.: rede provável)

  -- resultado
  conectado_em           timestamptz not null default now(),
  caiu_em                timestamptz,
  motivo_queda           text,
  pediu_analise          boolean not null default false,
  pediu_nova_analise_antes boolean,
  pegou_restricao        boolean not null default false,
  conectado_sem_funcionar boolean not null default false,
  observacoes            text,

  horas_parado           numeric generated always as (round(extract(epoch from (conectado_em - ultima_queda_em)) / 3600.0, 1)) stored,
  minutos_ate_cair       int generated always as (floor(extract(epoch from (caiu_em - conectado_em)) / 60)::int) stored,

  criado_por             uuid default auth.uid() references auth.users(id),
  criado_por_nome        text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists testes_conexao_chip_idx on public.testes_conexao (chip_id, conectado_em desc);
create index if not exists testes_conexao_em_idx on public.testes_conexao (conectado_em desc);

alter table public.testes_conexao enable row level security;
drop policy if exists testes_conexao_all on public.testes_conexao;
create policy testes_conexao_all on public.testes_conexao for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.testes_conexao to authenticated;
grant all on public.testes_conexao to service_role;
do $$ begin
  alter publication supabase_realtime add table public.testes_conexao;
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------------ ficha automática ao criar
create or replace function public.testes_conexao_ficha() returns trigger
language plpgsql security definer set search_path = public as $f$
declare
  c   record;
  ini timestamptz;
  fim timestamptz;
  q   int;
  u   timestamptz;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and new.criado_por is not null and new.criado_por_nome is null then
    select name into new.criado_por_nome from team_members where user_id = new.criado_por;
  end if;
  if new.chip_id is null then return new; end if;
  if tg_op = 'UPDATE' then
    -- editou a hora ou o chip: refaz a foto do histórico (a queda / motivo anotados continuam)
    if new.conectado_em is not distinct from old.conectado_em and new.chip_id is not distinct from old.chip_id then return new; end if;
    new.dias_aquecimento := null; new.quedas_antes := null; new.ultima_queda_em := null;
    new.teve_analise := null; new.teve_restricao := null; new.teve_perdido := null;
    if new.chip_id is distinct from old.chip_id then
      new.etiqueta := null; new.numero := null; new.conta_chipflow := null; new.celular := null; new.plataforma := null;
    end if;
  end if;
  select * into c from chips where id = new.chip_id;
  if not found then return new; end if;

  ini := new.conectado_em - interval '2 minutes';
  new.etiqueta         := coalesce(new.etiqueta, nullif(c.nickname, ''));
  new.numero           := coalesce(new.numero, c.number);
  new.conta_chipflow   := coalesce(new.conta_chipflow, c.chipflow_account);
  new.celular          := coalesce(new.celular, c.celular);
  new.plataforma       := coalesce(new.plataforma, c.platform);
  new.dias_aquecimento := coalesce(new.dias_aquecimento, case when c.warmup_started_at is not null then greatest(0, (new.conectado_em at time zone 'America/Sao_Paulo')::date - c.warmup_started_at) end);

  select count(*), max(created_at) into q, u from events
   where chip_id = c.id and type = 'disconnected' and created_at < ini;
  new.quedas_antes    := coalesce(new.quedas_antes, q);
  new.ultima_queda_em := coalesce(new.ultima_queda_em, u);
  new.teve_analise    := coalesce(new.teve_analise, exists (select 1 from events where chip_id = c.id and type = 'analysis_submitted' and created_at < ini));
  new.teve_restricao  := coalesce(new.teve_restricao, exists (select 1 from events where chip_id = c.id and type = 'restricted' and created_at < ini));
  new.teve_perdido    := coalesce(new.teve_perdido, c.lost_at is not null and c.lost_at < new.conectado_em);

  -- total no ChipFlow só faz sentido se o teste é de agora (não dá para saber o passado)
  if new.total_chipflow_momento is null and new.conectado_em > now() - interval '2 hours' then
    select jsonb_object_agg(conta, n) into new.total_chipflow_momento
      from (select coalesce(nullif(chipflow_account, ''), 'sem conta') conta, count(*) n
              from chips where platform = 'Chip Flow' and status = 'estoque' group by 1) t;
  end if;

  -- teste anotado depois: o resultado já pode estar no histórico (até a próxima reconexão do chip)
  select min(created_at) into fim from events
   where chip_id = c.id and type in ('to_stock', 'reconnected') and created_at > new.conectado_em + interval '2 minutes';
  if new.caiu_em is null then
    select min(created_at) into new.caiu_em from events
     where chip_id = c.id and type = 'disconnected' and created_at >= ini and created_at < coalesce(fim, 'infinity');
  end if;
  if not new.pegou_restricao then
    new.pegou_restricao := exists (select 1 from events where chip_id = c.id and type = 'restricted' and created_at >= ini and created_at < coalesce(fim, 'infinity'));
  end if;
  if not new.pediu_analise then
    new.pediu_analise := exists (select 1 from events where chip_id = c.id and type = 'analysis_submitted' and created_at >= ini and created_at < coalesce(fim, 'infinity'));
  end if;
  if new.motivo_queda is null and new.caiu_em is not null then
    select body->'data'->>'reason' into new.motivo_queda from chipflow_events
     where event in ('chip.disconnected', 'chip.banned') and body->'data'->>'name' = c.nickname
       and received_at between new.caiu_em - interval '10 minutes' and new.caiu_em + interval '10 minutes'
     order by received_at limit 1;
  end if;
  return new;
exception when others then
  return new; -- nunca impede salvar o teste
end $f$;

drop trigger if exists testes_conexao_ficha on public.testes_conexao;
create trigger testes_conexao_ficha before insert or update on public.testes_conexao
  for each row execute function public.testes_conexao_ficha();

-- ------------------------------------------------------------------ queda / restrição / análise depois do teste
create or replace function public.testes_conexao_evento() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.chip_id is null or new.type not in ('disconnected', 'restricted', 'analysis_submitted') then return new; end if;
  select id, conectado_em into t from testes_conexao
   where chip_id = new.chip_id and conectado_em <= new.created_at + interval '2 minutes'
   order by conectado_em desc limit 1;
  if t.id is null then return new; end if;
  -- o chip reconectou de novo sem teste anotado → esse evento não é deste teste
  if exists (select 1 from events where chip_id = new.chip_id and type in ('to_stock', 'reconnected')
              and created_at > t.conectado_em + interval '2 minutes' and created_at < new.created_at) then
    return new;
  end if;
  if new.type = 'disconnected' then
    update testes_conexao set caiu_em = new.created_at where id = t.id and caiu_em is null;
  elsif new.type = 'restricted' then
    update testes_conexao set pegou_restricao = true where id = t.id;
  else
    update testes_conexao set pediu_analise = true where id = t.id;
  end if;
  return new;
exception when others then
  return new; -- nunca impede gravar o evento
end $f$;

drop trigger if exists testes_conexao_evento on public.events;
create trigger testes_conexao_evento after insert on public.events
  for each row execute function public.testes_conexao_evento();

-- ------------------------------------------------------------------ motivo da queda (webhook do ChipFlow)
create or replace function public.testes_conexao_chipflow() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.event not in ('chip.disconnected', 'chip.banned') then return new; end if;
  select x.id, x.caiu_em into t from testes_conexao x join chips c on c.id = x.chip_id
   where c.nickname = new.body->'data'->>'name' and x.conectado_em <= new.received_at + interval '2 minutes'
   order by x.conectado_em desc limit 1;
  if t.id is null then return new; end if;
  if t.caiu_em is not null and abs(extract(epoch from (t.caiu_em - new.received_at))) > 900 then return new; end if;
  update testes_conexao
     set motivo_queda = coalesce(motivo_queda, coalesce(new.body->'data'->>'reason', replace(new.event, 'chip.', ''))),
         caiu_em = coalesce(caiu_em, new.received_at)
   where id = t.id;
  return new;
exception when others then
  return new; -- nunca impede gravar o aviso do ChipFlow
end $f$;

drop trigger if exists testes_conexao_chipflow on public.chipflow_events;
create trigger testes_conexao_chipflow after insert on public.chipflow_events
  for each row execute function public.testes_conexao_chipflow();

select count(*) as testes_conexao from public.testes_conexao;
