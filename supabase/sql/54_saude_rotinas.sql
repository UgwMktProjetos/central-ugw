-- 54: Saúde das Rotinas (parte 1: tabelas e registro automático).
-- Cada rotina, robô ou função grava "rodei às tal hora, deu certo ou errado, em tal máquina".
-- A tela "Saúde das Rotinas" da Central lê daqui, e a função "rotinas-vigia" (SQL 55) avisa no Telegram
-- quando algo deu erro ou não rodou no horário esperado.
--
-- Como as execuções chegam aqui:
--  • Funções do Supabase chamadas pelo cron (public.call_function): automático. Esta versão de call_function
--    anota cada chamada, e o job "rotinas-conferir" lê a resposta (deu 200? veio {"ok": false}? veio "erro: …"?).
--    Vale para as que já existem e para as novas (meta-gasto, vendas da Leona etc.), sem mexer no código delas.
--  • Jobs do pg_cron que rodam SQL direto (ex.: registrar-trocas): automático, pelo histórico do próprio pg_cron.
--  • Rotinas do PC, do Mac e robôs fora do Supabase: chamam a função "rotina-ping" (supabase/painel/rotina-ping.ts)
--    com o segredo de rotinas_config. A tela mostra o trecho pronto, com o segredo, para colar em cada rotina.
--  • Dentro do banco, qualquer função pode chamar: select public.rotina_registrar('minha-rotina', true, 'resumo');
--
-- Pode rodar de novo sem problema. Não precisa trocar nada antes de rodar.

-- ------------------------------------------------------------------ catálogo das rotinas
create table if not exists public.rotinas (
  chave             text primary key,          -- identificador usado no registro (ex.: cambio-do-dia)
  nome              text,                      -- nome que aparece na tela
  descricao         text,
  onde              text,                      -- Supabase, PC, Mac…
  maquina           text,                      -- máquina onde deveria rodar
  a_cada_min        int,                       -- roda a cada X minutos…
  horarios          text[],                    -- …ou nestes horários de São Paulo ('07:40')
  dias              int[],                     -- dias da semana (0 = domingo … 6 = sábado); vazio = todos
  tolerancia_min    int not null default 15,   -- quanto atraso aceitar antes de avisar
  vigiar            boolean not null default true,
  silenciar_ate     timestamptz,               -- não avisar no Telegram até esta hora
  ultima_em         timestamptz,
  ultima_ok         boolean,
  ultima_msg        text,
  ultima_maquina    text,
  ultima_duracao_ms int,
  alerta_situacao   text,                      -- última situação avisada no Telegram (ok, erro, atrasada)
  alerta_em         timestamptz,
  created_at        timestamptz not null default now()
);

-- ------------------------------------------------------------------ histórico de execuções
-- Execuções certas seguidas (mesma máquina, menos de 1 hora entre a primeira e a nova) viram uma linha só,
-- com "vezes" e "ate": assim o monitor que roda a cada minuto não enche a tabela.
create table if not exists public.rotinas_execucoes (
  id          bigint generated always as identity primary key,
  rotina      text not null references public.rotinas (chave) on delete cascade on update cascade,
  ok          boolean not null,
  mensagem    text,
  maquina     text,
  duracao_ms  int,
  dados       jsonb,
  vezes       int not null default 1,
  ate         timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists rotinas_execucoes_rotina_idx on public.rotinas_execucoes (rotina, id desc);
create index if not exists rotinas_execucoes_created_idx on public.rotinas_execucoes (created_at desc);

-- ------------------------------------------------------------------ segredo do endereço de registro
-- Gerado aqui dentro: ninguém digita. Só o servidor lê a tabela; o time vê pela tela (função rotinas_segredo).
create table if not exists public.rotinas_config (
  id              int primary key default 1 check (id = 1),
  segredo         text not null default encode(gen_random_bytes(16), 'hex'),
  cron_visto_ate  timestamptz
);
insert into public.rotinas_config (id) values (1) on conflict (id) do nothing;
alter table public.rotinas_config enable row level security;

-- chamadas do cron às funções, esperando a resposta
create table if not exists public.rotinas_chamadas (
  request_id  bigint primary key,
  rotina      text not null,
  created_at  timestamptz not null default now()
);
alter table public.rotinas_chamadas enable row level security;

-- ------------------------------------------------------------------ registrar uma execução
create or replace function public.rotina_registrar(
  p_rotina text, p_ok boolean default true, p_mensagem text default null, p_maquina text default null,
  p_duracao_ms int default null, p_dados jsonb default null, p_quando timestamptz default now()
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_last record;
  v_chave text := left(lower(regexp_replace(trim(coalesce(p_rotina, '')), '\s+', '-', 'g')), 80);
  v_ok boolean := coalesce(p_ok, true);
  v_quando timestamptz := coalesce(p_quando, now());
begin
  if v_chave = '' then raise exception 'informe a rotina'; end if;
  insert into rotinas (chave, nome) values (v_chave, v_chave) on conflict (chave) do nothing;

  select id, ok, maquina, created_at into v_last from rotinas_execucoes where rotina = v_chave order by id desc limit 1;
  if v_ok and v_last.id is not null and v_last.ok and coalesce(v_last.maquina, '') = coalesce(p_maquina, '')
     and v_last.created_at > v_quando - interval '60 minutes' and v_last.created_at <= v_quando then
    update rotinas_execucoes
       set vezes = vezes + 1, ate = greatest(coalesce(ate, created_at), v_quando),
           mensagem = coalesce(left(p_mensagem, 1000), mensagem), duracao_ms = coalesce(p_duracao_ms, duracao_ms)
     where id = v_last.id;
  else
    insert into rotinas_execucoes (rotina, ok, mensagem, maquina, duracao_ms, dados, created_at)
    values (v_chave, v_ok, left(p_mensagem, 1000), left(p_maquina, 80), p_duracao_ms, p_dados, v_quando);
  end if;

  update rotinas
     set ultima_em = v_quando, ultima_ok = v_ok, ultima_msg = left(p_mensagem, 1000),
         ultima_maquina = left(p_maquina, 80), ultima_duracao_ms = p_duracao_ms
   where chave = v_chave and (ultima_em is null or ultima_em <= v_quando);
end $$;
revoke execute on function public.rotina_registrar(text, boolean, text, text, int, jsonb, timestamptz) from public, anon, authenticated;

-- segredo do endereço, só para quem é do time (a tela monta os trechos prontos com ele)
create or replace function public.rotinas_segredo() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'forbidden'; end if;
  return (select segredo from rotinas_config where id = 1);
end $$;
revoke execute on function public.rotinas_segredo() from public, anon;
grant execute on function public.rotinas_segredo() to authenticated;

-- ------------------------------------------------------------------ call_function que anota a chamada
-- Igual à de 02_cron_e_alertas.sql, mais uma linha que guarda o número da chamada para conferir a resposta.
create or replace function public.call_function(fn text, body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare c record; rid bigint;
begin
  select project_url, secret into c from public.cron_config where id = 1;
  rid := net.http_post(
    url := c.project_url || '/functions/v1/' || fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret),
    body := body,
    timeout_milliseconds := 60000
  );
  begin
    -- 'meta-gasto?dias=3' conta como 'meta-gasto'
    insert into public.rotinas_chamadas (request_id, rotina) values (rid, split_part(fn, '?', 1)) on conflict do nothing;
  exception when others then null;  -- a anotação nunca pode atrapalhar a chamada
  end;
end $$;
revoke execute on function public.call_function(text, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------ conferir respostas e jobs (roda a cada minuto)
create or replace function public.rotinas_conferir() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record; j jsonb; v_ok boolean; v_msg text; v_desde timestamptz; v_max timestamptz;
begin
  -- 1) funções chamadas pelo cron: lê a resposta guardada pelo pg_net
  for r in
    select c.request_id, c.rotina, c.created_at, h.id as resp_id, h.status_code, h.timed_out, h.error_msg, h.content, h.created as resp_em
      from rotinas_chamadas c
      left join net._http_response h on h.id = c.request_id
     where h.id is not null or c.created_at < now() - interval '15 minutes'
     order by c.created_at
  loop
    if r.resp_id is null then
      perform rotina_registrar(r.rotina, false, 'A função não respondeu em 15 minutos', 'Supabase', null, null, r.created_at);
    else
      j := null;
      begin j := r.content::jsonb; exception when others then j := null; end;
      if j is not null and jsonb_typeof(j) = 'object' and coalesce(j->>'skipped', '') = 'true' then
        null;  -- a função respondeu "não era hora" (ex.: monitor fora do intervalo): não conta como execução
      else
        v_ok := coalesce(r.status_code between 200 and 299, false) and not coalesce(r.timed_out, false) and r.error_msg is null;
        if v_ok and j is not null and jsonb_typeof(j) = 'object' then
          if coalesce(j->>'ok', '') = 'false' then v_ok := false; end if;
          if exists (select 1 from jsonb_each(j) e where jsonb_typeof(e.value) = 'string' and e.value #>> '{}' ~* '^\s*erro') then v_ok := false; end if;
        end if;
        if coalesce(r.timed_out, false) then v_msg := 'A função demorou demais e foi cortada';
        elsif r.error_msg is not null then v_msg := r.error_msg;
        elsif not v_ok and j is not null and jsonb_typeof(j) = 'object' and coalesce(j->>'erro', j->>'error') is not null then
          v_msg := 'HTTP ' || r.status_code || ': ' || coalesce(j->>'erro', j->>'error');
        elsif not v_ok then v_msg := 'HTTP ' || coalesce(r.status_code::text, '?') || ': ' || left(coalesce(r.content, ''), 300);
        else v_msg := left(coalesce(r.content, ''), 300);
        end if;
        perform rotina_registrar(r.rotina, v_ok, v_msg, 'Supabase',
          greatest(0, round(extract(epoch from (r.resp_em - r.created_at)) * 1000))::int,
          case when v_ok then null else jsonb_build_object('resposta', left(coalesce(r.content, ''), 2000)) end,
          r.created_at);
      end if;
    end if;
    delete from rotinas_chamadas where request_id = r.request_id;
  end loop;

  -- 2) jobs do pg_cron que rodam SQL direto (e falhas do próprio job, em qualquer um)
  select cron_visto_ate into v_desde from rotinas_config where id = 1;
  v_desde := coalesce(v_desde, now() - interval '10 minutes');
  v_max := v_desde;
  for r in
    select j2.jobname, d.status, d.return_message, d.start_time, d.end_time
      from cron.job_run_details d
      join cron.job j2 on j2.jobid = d.jobid
     where d.end_time > v_desde
       and d.status in ('succeeded', 'failed')
       and (j2.command not ilike '%call_function%' or d.status = 'failed')
     order by d.end_time
  loop
    perform rotina_registrar(r.jobname, r.status = 'succeeded',
      case when r.status = 'failed' then left(r.return_message, 1000) end, 'Supabase',
      greatest(0, round(extract(epoch from (r.end_time - r.start_time)) * 1000))::int, null, r.start_time);
    v_max := greatest(v_max, r.end_time);
  end loop;
  update rotinas_config set cron_visto_ate = v_max where id = 1;

  -- 3) limpeza: guarda 45 dias de histórico
  delete from rotinas_execucoes where created_at < now() - interval '45 days';
  delete from rotinas_chamadas where created_at < now() - interval '1 day';
end $$;
revoke execute on function public.rotinas_conferir() from public, anon, authenticated;

select cron.unschedule('rotinas-conferir') where exists (select 1 from cron.job where jobname = 'rotinas-conferir');
select cron.schedule('rotinas-conferir', '* * * * *', $$ select public.rotinas_conferir(); $$);

-- ------------------------------------------------------------------ acesso
alter table public.rotinas enable row level security;
alter table public.rotinas_execucoes enable row level security;
drop policy if exists rotinas_all on public.rotinas;
create policy rotinas_all on public.rotinas for all using (public.is_member()) with check (public.is_member());
drop policy if exists rotinas_execucoes_sel on public.rotinas_execucoes;
create policy rotinas_execucoes_sel on public.rotinas_execucoes for select using (public.is_member());
grant select, insert, update, delete on public.rotinas to authenticated;
grant select on public.rotinas_execucoes to authenticated;
grant all on public.rotinas, public.rotinas_execucoes, public.rotinas_config, public.rotinas_chamadas to service_role;
grant execute on function public.rotina_registrar(text, boolean, text, text, int, jsonb, timestamptz) to service_role;
do $$ begin
  alter publication supabase_realtime add table public.rotinas;
exception when duplicate_object then null; end $$;

select 'ok: tabelas da Saúde das Rotinas criadas e conferência ligada' as resultado;
