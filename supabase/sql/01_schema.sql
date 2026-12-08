-- =====================================================================
-- Central de Contingência — schema Supabase
-- Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Sócios (membros da equipe)
-- ---------------------------------------------------------------------
create table if not exists public.team_members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null default '',
  email      text not null,
  role       text not null default 'socio',   -- 'dono' | 'socio'
  joined_at  timestamptz not null default now()
);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Configurações (linha única id = 1)
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id                    int primary key default 1 check (id = 1),
  invite_code           text not null default encode(gen_random_bytes(9), 'hex'),
  analysis_alert_days   int  not null default 3,
  analysis_alert_hours  int  not null default 30,   -- em análise há mais que isso sem reconectar → aviso no Telegram
  stuck_reminded_at     timestamptz,                -- último aviso de números parados    -- destacar em vermelho após X dias em análise
  warmup_ready_days     int  not null default 14,   -- aquecimento: "pronto" após X dias
  min_reserve           int  not null default 3,    -- estoque mínimo de reserva pronta
  recharge_warn_days    int  not null default 5,    -- avisar X dias antes do vencimento
  recharge_cycle_days   int  not null default 30,   -- validade padrão de uma recarga
  check_interval_min    int  not null default 3,    -- monitor de conexão: a cada X minutos
  last_check_at         timestamptz,
  daily_summary_hour    int  not null default 7,    -- relatório diário no Telegram (hora de Brasília)
  last_summary_on       date,                       -- último dia em que o relatório foi enviado
  alert_email           boolean not null default false,
  alert_email_to        text default '',
  alert_telegram        boolean not null default false,
  telegram_chat_id      text default '',
  alert_whatsapp        boolean not null default false,
  whatsapp_group_id     text default '',            -- grupo de alerta (número NÃO de contingência)
  leona_monitor         boolean not null default true,
  chipflow_monitor      boolean not null default false,
  updated_at            timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------------
-- Chips
-- ---------------------------------------------------------------------
create table if not exists public.chips (
  id                     uuid primary key default gen_random_uuid(),
  number                 text not null,
  nickname               text default '',
  carrier                text default '',
  platform               text not null default 'Leona' check (platform in ('Leona','Chip Flow')),
  connection_ref         text default '',      -- conta/conexão vinculada (ID na plataforma)
  offer                  text default '',      -- oferta / funil / fluxo
  device                 text default '',
  slot                   text default '',
  activated_at           date,
  warmup_started_at      date,
  last_recharge_at       date,
  recharge_due_at        date,
  cost                   numeric(10,2) default 0,
  notes                  text default '',
  -- App usa 3 abas (ativo, desconectado, em_analise) + 'estoque' (novo/aquecendo/pronto)
  -- e 'perdido' (descartado) — esses dois aparecem só em "Todos os números".
  -- Os demais valores ficam permitidos só por compatibilidade.
  status                 text not null default 'ativo'
                         check (status in ('ativo','desconectado','em_analise','restricao','estoque','perdido','banido','recuperado','reserva')),
  stage                  text,                 -- etapa no estoque: novo | cadastrado | aquecendo | pronto
  running_on             text default '',      -- onde roda: Leona Vini, Leona UGW, Robô afiliado, API…
  wa_account             text default '',      -- conta WhatsApp Business (ex.: WB 32)
  operation              text default '',
  stuck_alerted_at       timestamptz,          -- já avisado como parado em análise (zera ao mudar de situação)      -- conta da Leona: Operação Vinícius | Operação UGW (gravada pela sincronização)
  status_changed_at      timestamptz not null default now(),
  ban_reason             text,
  ban_note               text,
  banned_at              timestamptz,
  lost_at                timestamptz,
  analysis_submitted_at  timestamptz,
  analysis_submitted_by  uuid references auth.users(id),
  analysis_attempts      int not null default 0,
  analysis_resent_at     timestamptz,
  assignee_id            uuid references auth.users(id),
  created_by             uuid references auth.users(id),
  updated_by             uuid references auth.users(id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create unique index if not exists chips_number_key on public.chips (number);
-- para bancos criados antes destas colunas existirem
alter table public.chips add column if not exists stage text;
alter table public.chips add column if not exists running_on text default '';
alter table public.chips add column if not exists wa_account text default '';
alter table public.chips add column if not exists operation text default '';
alter table public.chips add column if not exists stuck_alerted_at timestamptz;
alter table public.settings add column if not exists analysis_alert_hours int not null default 30;
alter table public.settings add column if not exists stuck_reminded_at timestamptz;
alter table public.settings add column if not exists last_summary_on date;
alter table public.chips drop constraint if exists chips_status_check;
alter table public.chips add constraint chips_status_check
  check (status in ('ativo','desconectado','em_analise','restricao','estoque','perdido','banido','recuperado','reserva'));
create index if not exists chips_status_idx on public.chips (status);

-- ---------------------------------------------------------------------
-- Histórico (linha do tempo de todos os eventos)
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id          bigint generated always as identity primary key,
  chip_id     uuid references public.chips(id) on delete set null,
  type        text not null,
  from_status text,
  to_status   text,
  -- snapshot para filtros mesmo se o chip mudar depois
  number      text,
  platform    text,
  offer       text,
  payload     jsonb not null default '{}'::jsonb,
  actor_id    uuid references auth.users(id),
  actor_name  text not null default 'Sistema',
  created_at  timestamptz not null default now()
);
create index if not exists events_created_idx on public.events (created_at desc);
create index if not exists events_chip_idx on public.events (chip_id);

-- ---------------------------------------------------------------------
-- Modelos de apelação, trocas (checklist), push
-- ---------------------------------------------------------------------
create table if not exists public.templates (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  body       text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.swaps (
  id                  uuid primary key default gen_random_uuid(),
  banned_chip_id      uuid references public.chips(id) on delete cascade,
  replacement_chip_id uuid references public.chips(id) on delete set null,
  checklist           jsonb not null default '[]'::jsonb,
  assignee_id         uuid references auth.users(id),
  created_by          uuid references auth.users(id),
  created_at          timestamptz not null default now(),
  completed_at        timestamptz
);

create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Entrar na equipe (link de convite). O 1º usuário vira "dono".
-- ---------------------------------------------------------------------
create or replace function public.join_team(code text, display_name text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare
  n int;
  ok boolean;
  em text;
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from team_members where user_id = auth.uid()) then return true; end if;
  select count(*) into n from team_members;
  select (s.invite_code = code) into ok from settings s where id = 1;
  if n > 0 and not coalesce(ok, false) then return false; end if;
  select email into em from auth.users where id = auth.uid();
  insert into team_members (user_id, name, email, role)
  values (auth.uid(), coalesce(nullif(display_name, ''), split_part(em, '@', 1)), em,
          case when n = 0 then 'dono' else 'socio' end);
  return true;
end $$;

create or replace function public.rotate_invite_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text := encode(gen_random_bytes(9), 'hex');
begin
  if not is_member() then raise exception 'forbidden'; end if;
  update settings set invite_code = c where id = 1;
  return c;
end $$;

-- ---------------------------------------------------------------------
-- Triggers: carimbos de status + histórico automático (QUEM e QUANDO)
-- ---------------------------------------------------------------------
create or replace function public.chips_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid();          -- null = Sistema (monitor / função)
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    new.status_changed_at := now();
    if new.status = 'banido' then new.banned_at := coalesce(new.banned_at, now()); end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    new.status_changed_at := now();
    new.stuck_alerted_at := null;
    if new.status = 'banido' then
      new.banned_at := now();
    elsif new.status = 'em_analise' then
      new.analysis_submitted_at := now();
      new.analysis_submitted_by := auth.uid();
      new.analysis_attempts := coalesce(old.analysis_attempts, 0) + 1;
      new.analysis_resent_at := null;
    elsif new.status = 'perdido' then
      new.lost_at := now();
    end if;
    if new.status in ('ativo', 'reserva') and old.status in ('recuperado', 'perdido') then
      new.ban_reason := null; new.ban_note := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.chips_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  aname text := 'Sistema';
  t text;
  p jsonb := '{}'::jsonb;
begin
  if actor is not null then
    select coalesce(nullif(name, ''), email) into aname from team_members where user_id = actor;
    aname := coalesce(aname, 'Sócio');
  end if;

  if tg_op = 'INSERT' then
    insert into events (chip_id, type, to_status, number, platform, offer, actor_id, actor_name)
    values (new.id, 'created', new.status, new.number, new.platform, new.offer, actor, aname);
    return new;
  end if;

  if new.status is distinct from old.status then
    t := case new.status
      when 'desconectado' then 'disconnected'
      when 'banido'       then 'banned'
      when 'em_analise'   then 'analysis_submitted'
      when 'recuperado'   then 'approved'
      when 'perdido'      then case when old.status = 'em_analise' then 'denied' else 'lost' end
      when 'ativo'        then case when old.status = 'em_analise' then 'approved'
                                    when old.status = 'desconectado' then 'reconnected' else 'activated' end
      when 'restricao'    then 'restricted'
      when 'reserva'      then 'to_reserve'
      when 'estoque'      then case when old.status = 'em_analise' then 'approved' else 'to_stock' end
      else 'status_change'
    end;
    if new.status = 'banido' then
      p := jsonb_build_object('reason', new.ban_reason, 'note', new.ban_note);
    elsif new.status = 'em_analise' then
      p := jsonb_build_object('attempt', new.analysis_attempts);
    elsif old.status = 'em_analise' and old.analysis_submitted_at is not null then
      p := jsonb_build_object('analysis_hours',
             round(extract(epoch from (now() - old.analysis_submitted_at)) / 3600.0, 1));
    end if;
    insert into events (chip_id, type, from_status, to_status, number, platform, offer, payload, actor_id, actor_name)
    values (new.id, t, old.status, new.status, new.number, new.platform, new.offer, p, actor, aname);
  end if;

  if new.offer is distinct from old.offer then
    insert into events (chip_id, type, number, platform, offer, payload, actor_id, actor_name)
    values (new.id, 'offer_change', new.number, new.platform, new.offer,
            jsonb_build_object('from', old.offer, 'to', new.offer), actor, aname);
  end if;

  if new.last_recharge_at is distinct from old.last_recharge_at then
    insert into events (chip_id, type, number, platform, offer, payload, actor_id, actor_name)
    values (new.id, 'recharge', new.number, new.platform, new.offer,
            jsonb_build_object('date', new.last_recharge_at, 'due', new.recharge_due_at), actor, aname);
  end if;

  if new.analysis_resent_at is distinct from old.analysis_resent_at and new.analysis_resent_at is not null then
    insert into events (chip_id, type, number, platform, offer, actor_id, actor_name)
    values (new.id, 'analysis_resent', new.number, new.platform, new.offer, actor, aname);
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    insert into events (chip_id, type, number, platform, offer, payload, actor_id, actor_name)
    values (new.id, 'assignee_change', new.number, new.platform, new.offer,
            jsonb_build_object('to', (select name from team_members where user_id = new.assignee_id)), actor, aname);
  end if;

  return new;
end $$;

drop trigger if exists chips_before_trg on public.chips;
create trigger chips_before_trg before insert or update on public.chips
  for each row execute function public.chips_before();

drop trigger if exists chips_after_trg on public.chips;
create trigger chips_after_trg after insert or update on public.chips
  for each row execute function public.chips_after();

-- ---------------------------------------------------------------------
-- RLS: só sócios veem/alteram dados
-- ---------------------------------------------------------------------
alter table public.team_members       enable row level security;
alter table public.settings           enable row level security;
alter table public.chips              enable row level security;
alter table public.events             enable row level security;
alter table public.templates          enable row level security;
alter table public.swaps              enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists tm_select on public.team_members;
create policy tm_select on public.team_members for select using (public.is_member());
drop policy if exists tm_update on public.team_members;
create policy tm_update on public.team_members for update using (user_id = auth.uid());

drop policy if exists st_all on public.settings;
create policy st_all on public.settings for all using (public.is_member()) with check (public.is_member());

drop policy if exists ch_all on public.chips;
create policy ch_all on public.chips for all using (public.is_member()) with check (public.is_member());

drop policy if exists ev_select on public.events;
create policy ev_select on public.events for select using (public.is_member());
drop policy if exists ev_insert on public.events;
create policy ev_insert on public.events for insert with check (public.is_member());

drop policy if exists tp_all on public.templates;
create policy tp_all on public.templates for all using (public.is_member()) with check (public.is_member());

drop policy if exists sw_all on public.swaps;
create policy sw_all on public.swaps for all using (public.is_member()) with check (public.is_member());

drop policy if exists ps_own on public.push_subscriptions;
create policy ps_own on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Tempo real
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['chips','events','templates','swaps','settings','team_members'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Modelos de apelação iniciais
-- ---------------------------------------------------------------------
insert into public.templates (title, body)
select * from (values
  ('Padrão — uso comercial', 'Olá, equipe do WhatsApp. Meu número foi banido por engano. Utilizo esta conta para atendimento a clientes que entram em contato comigo voluntariamente, respeitando os Termos de Serviço. Peço, por gentileza, a revisão e reativação da conta. Obrigado.'),
  ('Curto', 'Olá! Acredito que meu número foi suspenso por engano. Uso o WhatsApp apenas para conversar com clientes que me procuraram. Poderiam revisar, por favor?'),
  ('Chip novo', 'Olá, equipe do WhatsApp. Acabei de ativar este número e ele foi bloqueado logo no início do uso. Não enviei mensagens em massa nem spam. Solicito a revisão da conta. Obrigado.')
) v(title, body)
where not exists (select 1 from public.templates);

-- ---------------------------------------------------------------------
-- Permissões (projetos novos do Supabase não liberam tabelas sozinhos).
-- Servidor (service_role) acessa tudo; sócios logados acessam as tabelas
-- do app, sempre filtrados pelo RLS acima. Visitante sem login: nada.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select, insert, update, delete on
  public.team_members, public.settings, public.chips, public.events,
  public.templates, public.swaps, public.push_subscriptions
  to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on function public.is_member(), public.join_team(text, text), public.rotate_invite_code() to authenticated;
