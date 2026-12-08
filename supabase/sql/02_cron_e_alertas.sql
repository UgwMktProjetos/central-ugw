-- =====================================================================
-- Central de Contingência — agendamentos (cron) e disparo de alertas
-- Rode DEPOIS de publicar as Edge Functions (veja README).
-- Troque o endereço do projeto na linha marcada com <<< >>> antes de rodar.
-- O segredo do cron é gerado aqui dentro do banco: ninguém precisa digitá-lo.
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Endereço do projeto + segredo do cron (só o servidor lê: RLS ligado, sem políticas)
create table if not exists public.cron_config (
  id          int primary key default 1 check (id = 1),
  project_url text not null,
  secret      text not null default encode(gen_random_bytes(24), 'hex')
);
alter table public.cron_config enable row level security;
insert into public.cron_config (id, project_url)
values (1, 'https://<<<SEU_PROJECT_REF>>>.supabase.co')
on conflict (id) do update set project_url = excluded.project_url;

create or replace function public.call_function(fn text, body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select project_url, secret into c from public.cron_config where id = 1;
  perform net.http_post(
    url := c.project_url || '/functions/v1/' || fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret),
    body := body,
    timeout_milliseconds := 60000
  );
end $$;
revoke execute on function public.call_function(text, jsonb) from public, anon, authenticated;

-- Monitor de conexão: roda a cada minuto; a função respeita o intervalo
-- configurado no app (settings.check_interval_min) e sai cedo se não for hora.
select cron.unschedule('check-connections') where exists (select 1 from cron.job where jobname = 'check-connections');
select cron.schedule('check-connections', '* * * * *', $$ select public.call_function('check-connections'); $$);

-- ---------------------------------------------------------------------
-- Opcional (só depois de publicar as funções "notify" e "daily-summary"):
-- push nos celulares a cada queda + resumo diário.
-- ---------------------------------------------------------------------
-- create or replace function public.events_notify() returns trigger
-- language plpgsql security definer set search_path = public as $$
-- begin
--   if new.type in ('disconnected', 'banned') then
--     perform public.call_function('notify', jsonb_build_object('event_id', new.id));
--   end if;
--   return new;
-- end $$;
-- drop trigger if exists events_notify_trg on public.events;
-- create trigger events_notify_trg after insert on public.events
--   for each row execute function public.events_notify();
-- select cron.schedule('daily-summary', '0 * * * *', $$ select public.call_function('daily-summary'); $$);

-- cron_config: só o servidor
grant all on public.cron_config to service_role;
