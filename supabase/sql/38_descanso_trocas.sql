-- 38: Descanso na Leona (até o "Usar"), trocas de instância novas no histórico e confirmar / retirar troca.
--
-- 1) "USAR" / "LIBERAR JÁ" na aba Descanso da Leona agora vira evento 'liberado_uso' no histórico
--    (de 'leona_descanso' para 'ativo'). Assim o tempo na Leona esperando o "Usar" conta como descanso.
--    Se o chip cai enquanto ainda está no descanso da Leona, o evento da queda sai "de leona_descanso".
-- 2) TROCAS DE INSTÂNCIA NOVAS: quando o chip volta em menos de 3 min, a queda segurada vira um evento
--    'troca_instancia' (sem mudar a situação do chip) — para dar para confirmar ou retirar.
-- 3) reclassificar_troca(evento, ação): confirmar a troca, ou retirar (vira queda, restrição, análise ou ban).

-- ------------------------------------------------------------------ 1) Usar
create or replace function public.chips_descanso_flag() returns trigger
language plpgsql as $f$
begin
  if old.status = 'ativo' and old.descanso_ate is not null and new.status is distinct from 'ativo' then
    perform set_config('ugw.ld_' || replace(new.id::text, '-', ''), '1', true);
  end if;
  return new;
end $f$;
drop trigger if exists chips_1_descanso_flag on public.chips;
create trigger chips_1_descanso_flag before update on public.chips
  for each row execute function public.chips_descanso_flag();

-- saiu da Leona ainda no descanso: o evento sai "de leona_descanso" (não de "em uso")
create or replace function public.events_de_descanso() returns trigger
language plpgsql as $f$
begin
  if new.chip_id is not null and new.from_status = 'ativo'
     and current_setting('ugw.ld_' || replace(new.chip_id::text, '-', ''), true) = '1' then
    new.from_status := 'leona_descanso';
    perform set_config('ugw.ld_' || replace(new.chip_id::text, '-', ''), '', true);
  end if;
  return new;
end $f$;
drop trigger if exists events_de_descanso on public.events;
create trigger events_de_descanso before insert on public.events
  for each row execute function public.events_de_descanso();

create or replace function public.chips_liberado_uso() returns trigger
language plpgsql security definer set search_path = public as $f$
declare
  actor uuid := auth.uid();
  aname text := 'Sistema';
begin
  if old.status = 'ativo' and new.status = 'ativo' and old.descanso_ate is not null and new.descanso_ate is null then
    if actor is not null then
      select coalesce(nullif(name, ''), email) into aname from team_members where user_id = actor;
      aname := coalesce(aname, 'Sócio');
    end if;
    insert into events (chip_id, type, from_status, to_status, number, platform, offer, payload, actor_id, actor_name)
    values (new.id, 'liberado_uso', 'leona_descanso', 'ativo', new.number, new.platform, new.offer,
            jsonb_build_object('descanso_desde', old.descanso_desde, 'origem', old.descanso_origem,
                               'antes_do_prazo', old.descanso_ate > now(),
                               'minutos', floor(extract(epoch from now() - old.descanso_desde) / 60)),
            actor, aname);
  end if;
  return new;
exception when others then
  return new;
end $f$;
drop trigger if exists chips_z_liberado_uso on public.chips;
create trigger chips_z_liberado_uso after update on public.chips
  for each row execute function public.chips_liberado_uso();

-- a ficha dos testes passa a contar o descanso na Leona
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
    if new.conectado_em is not distinct from old.conectado_em and new.chip_id is not distinct from old.chip_id then
      if new.descanso_min is not null then return new; end if; -- nada mudou (sem descanso calculado: calcula)
    else
      -- editou a hora ou o chip: refaz a foto do histórico (a queda / motivo anotados continuam)
      new.dias_aquecimento := null; new.quedas_antes := null; new.ultima_queda_em := null;
      new.teve_analise := null; new.teve_restricao := null; new.teve_perdido := null;
      new.descanso_min := null; new.bloqueado_min := null;
      if new.chip_id is distinct from old.chip_id then
        new.etiqueta := null; new.numero := null; new.conta_chipflow := null; new.celular := null; new.plataforma := null;
      end if;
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

  -- descanso e bloqueio desde a última conexão (cada mudança de situação vale até a seguinte)
  if new.descanso_min is null then
    -- a situação de cada trecho vem do "de onde saiu" do evento seguinte (mais confiável que o "para onde foi",
    -- ex.: o Cadastro diz Leona mas o chip estava no ChipFlow); o último trecho usa o "para onde foi"
    with st as (
      select coalesce(lead(from_status) over w, to_status) s,
             coalesce(lead(platform) over w, platform) p,
             created_at a,
             lead(created_at, 1, new.conectado_em) over w b
        from events where chip_id = c.id and to_status is not null and created_at < ini
      window w as (order by created_at, id)
    ), desde as (
      select coalesce(max(a), '-infinity'::timestamptz) a0 from st where s = 'ativo' or (s = 'estoque' and p = 'Chip Flow')
    )
    select floor(coalesce(sum(extract(epoch from (b - a))) filter (where s in ('desconectado', 'reserva', 'recuperado', 'leona_descanso') or (s = 'estoque' and p is distinct from 'Chip Flow')), 0) / 60)::int,
           floor(coalesce(sum(extract(epoch from (b - a))) filter (where s in ('restricao', 'em_analise')), 0) / 60)::int
      into new.descanso_min, new.bloqueado_min
      from st, desde where st.a >= desde.a0;
  end if;

  if new.total_chipflow_momento is null and new.conectado_em > now() - interval '2 hours' then
    select jsonb_object_agg(conta, n) into new.total_chipflow_momento
      from (select coalesce(nullif(chipflow_account, ''), 'sem conta') conta, count(*) n
              from chips where platform = 'Chip Flow' and status = 'estoque' group by 1) t;
  end if;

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

-- os pendentes não devem nascer do "Usar"
create or replace function public.testes_conexao_evento() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.chip_id is null then return new; end if;

  -- conectou (Leona, ou ChipFlow) → teste a preencher, se ainda não tem um desta conexão
  if new.type <> 'liberado_uso' and (new.to_status = 'ativo' or (new.to_status = 'estoque' and new.platform = 'Chip Flow')) then
    if not exists (select 1 from testes_conexao where chip_id = new.chip_id
                    and conectado_em between new.created_at - interval '15 minutes' and new.created_at + interval '15 minutes') then
      insert into testes_conexao (chip_id, conectado_em, pendente, criado_por) values (new.chip_id, new.created_at, true, null);
    end if;
    return new;
  end if;

  if new.type not in ('disconnected', 'restricted', 'analysis_submitted') then return new; end if;
  select id, conectado_em into t from testes_conexao
   where chip_id = new.chip_id and conectado_em <= new.created_at + interval '2 minutes'
   order by conectado_em desc limit 1;
  if t.id is null then return new; end if;
  if exists (select 1 from events where chip_id = new.chip_id and type in ('to_stock', 'reconnected', 'activated', 'approved')
              and to_status in ('ativo', 'estoque')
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

-- ------------------------------------------------------------------ 2) trocas de instância novas
create or replace function public.chips_queda_tolerancia() returns trigger
language plpgsql as $f$
declare pend timestamptz;
begin
  if auth.uid() is not null then return new; end if; -- ação de alguém no app: na hora
  if new.status = 'desconectado' and old.status in ('ativo', 'estoque')
     and new.ban_note is not distinct from old.ban_note then
    pend := old.queda_pendente_em;
    if pend is null or now() - pend > interval '5 minutes' then
      new := old;                       -- primeira vez que viu cair: segura sem mudar nada
      new.queda_pendente_em := now();
      return new;
    elsif now() - pend < interval '3 minutes' then
      new := old;                       -- ainda dentro dos 3 min
      return new;
    end if;
    -- caído há 3+ min: registra a queda com a hora real (gatilho chips_z_queda_hora corrige o histórico)
    perform set_config('ugw.queda_' || replace(new.id::text, '-', ''), pend::text, true);
    new.queda_pendente_em := null;
    return new;
  end if;
  -- voltou / mudou de situação por outro caminho: descarta a queda pendente
  if new.status is distinct from old.status and new.queda_pendente_em is not null then
    new.queda_pendente_em := null;
  end if;
  return new;
end $f$;


create or replace function public.registrar_trocas() returns int
language plpgsql security definer set search_path = public as $f$
declare
  r record;
  n int := 0;
begin
  for r in select id, number, platform, offer, queda_pendente_em em from chips
            where queda_pendente_em is not null and queda_pendente_em < now() - interval '5 minutes'
            for update skip locked loop
    update chips set queda_pendente_em = null where id = r.id;
    if (select status from chips where id = r.id) in ('ativo', 'estoque') then
      insert into events (chip_id, type, number, platform, offer, payload, actor_name, created_at)
      values (r.id, 'troca_instancia', r.number, r.platform, r.offer,
              jsonb_build_object('tipo_original', 'disconnected', 'voltou_em_menos_de_3min', true), 'Sistema', r.em);
      n := n + 1;
    end if;
  end loop;
  return n;
end $f$;
revoke execute on function public.registrar_trocas() from public, anon, authenticated;
select cron.unschedule('registrar-trocas') where exists (select 1 from cron.job where jobname = 'registrar-trocas');
select cron.schedule('registrar-trocas', '* * * * *', $$ select public.registrar_trocas(); $$);

-- ------------------------------------------------------------------ 3) confirmar / retirar troca
create or replace function public.reclassificar_troca(p_evento bigint, p_acao text) returns text
language plpgsql security definer set search_path = public as $f$
declare
  e record;
  novo text;
  aname text;
  tid uuid;
begin
  if not public.is_member() then raise exception 'sem permissão'; end if;
  select * into e from events where id = p_evento for update;
  if e.id is null then raise exception 'evento não encontrado'; end if;
  if e.type <> 'troca_instancia' and coalesce(e.payload->>'tipo_original', '') = '' then raise exception 'não é uma troca de instância'; end if;
  select coalesce(nullif(name, ''), email) into aname from team_members where user_id = auth.uid();
  aname := coalesce(aname, 'Sócio');

  if p_acao = 'confirmar' then
    update events set type = 'troca_instancia',
      payload = payload || jsonb_build_object('confirmada', true, 'por', aname, 'em', now()) - 'retirada'
     where id = e.id;
    update testes_conexao set caiu_em = null, motivo_queda = null
     where chip_id = e.chip_id and caiu_em = e.created_at;
    return 'troca_instancia';
  end if;

  novo := case p_acao when 'queda' then 'disconnected' when 'restricao' then 'restricted'
                      when 'analise' then 'analysis_submitted' when 'ban' then 'banned' end;
  if novo is null then raise exception 'ação inválida: %', p_acao; end if;
  update events set type = novo,
    payload = payload || jsonb_build_object('retirada', true, 'por', aname, 'em', now(), 'tipo_original', coalesce(payload->>'tipo_original', 'disconnected')) - 'confirmada'
   where id = e.id;

  -- teste de conexão daquela conexão
  select id into tid from testes_conexao where chip_id = e.chip_id and conectado_em <= e.created_at
   order by conectado_em desc limit 1;
  if tid is not null then
    if novo = 'disconnected' then update testes_conexao set caiu_em = coalesce(caiu_em, e.created_at) where id = tid;
    elsif novo = 'restricted' then update testes_conexao set caiu_em = coalesce(caiu_em, e.created_at), pegou_restricao = true where id = tid;
    elsif novo = 'analysis_submitted' then update testes_conexao set caiu_em = coalesce(caiu_em, e.created_at), pediu_analise = true where id = tid;
    else update testes_conexao set caiu_em = coalesce(caiu_em, e.created_at) where id = tid;
    end if;
  end if;
  return novo;
end $f$;
grant execute on function public.reclassificar_troca(bigint, text) to authenticated;

-- descanso dos testes recalculado com a regra nova
update public.testes_conexao set descanso_min = null, bloqueado_min = null;

select (select count(*) from cron.job where jobname = 'registrar-trocas') cron_trocas,
       (select count(*) from pg_trigger where tgname in ('chips_1_descanso_flag', 'chips_z_liberado_uso', 'events_de_descanso')) gatilhos;
