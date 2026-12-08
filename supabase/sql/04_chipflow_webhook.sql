-- Eventos recebidos do webhook do Chip Flow (teste: ver se chip.updated chega quando um chip cai).
-- Só o servidor grava; a equipe pode ler.
create table if not exists public.chipflow_events (
  id           bigserial primary key,
  received_at  timestamptz not null default now(),
  event        text,
  signature_ok boolean,
  headers      jsonb,
  body         jsonb
);
alter table public.chipflow_events enable row level security;
drop policy if exists chipflow_events_read on public.chipflow_events;
create policy chipflow_events_read on public.chipflow_events for select using (public.is_member());
grant select on public.chipflow_events to authenticated;
grant all on public.chipflow_events to service_role;
grant usage, select on sequence public.chipflow_events_id_seq to service_role;
select count(*) as tabela_ok from public.chipflow_events;

alter table public.chipflow_events add column if not exists acao text;
