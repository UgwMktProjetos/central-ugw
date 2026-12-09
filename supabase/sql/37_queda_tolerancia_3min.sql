-- 37: Tolerância de 3 minutos para queda + teste "a preencher" em toda conexão.
--
-- 1) QUEDA SÓ CONTA SE DURAR 3 MINUTOS (vale para a Central inteira)
--    Quando alguém loga o número numa instância nova por engano, ele cai sozinho de onde estava e volta
--    em seguida. Isso não é queda. Agora, quando a sincronização (check-connections) ou o webhook do
--    ChipFlow tentam passar um chip de Leona/ChipFlow para Desconectado, o banco segura por 3 minutos:
--      • 1ª tentativa: nada muda; guarda chips.queda_pendente_em.
--      • A sincronização tenta de novo a cada minuto. Se o chip voltou nesse meio-tempo, ela para de tentar
--        e a queda nunca é registrada (sem aviso, sem histórico, sem descanso).
--      • Depois de 3 min ainda caído: a queda é registrada, com a hora em que caiu de verdade.
--    Só vale para mudanças automáticas (sem usuário logado). Marcar à mão no app continua na hora.
--    Banimento (ban_note) não espera.
--    Obs.: o aviso vermelho de queda da Leona no Telegram vem do Monitor do Google Apps Script, fora daqui.
--
-- 2) HISTÓRICO: as quedas que voltaram em menos de 3 min viram "troca_instancia" (não contam como queda).
--    O tipo original fica em payload.tipo_original (dá para desfazer).
--
-- 3) TODA CONEXÃO (Leona ou ChipFlow) cria um teste "a preencher" em Anotações → Testes de Conexão.

alter table public.chips add column if not exists queda_pendente_em timestamptz;
alter table public.testes_conexao add column if not exists pendente boolean not null default false;

-- ------------------------------------------------------------------ 1) tolerância (roda antes dos outros gatilhos: nome "chips_0…")
create or replace function public.chips_queda_tolerancia() returns trigger
language plpgsql as $f$
declare pend timestamptz;
begin
  if auth.uid() is not null then return new; end if; -- ação de alguém no app: na hora
  if new.status = 'desconectado' and old.status in ('ativo', 'estoque')
     and new.ban_note is not distinct from old.ban_note then
    pend := old.queda_pendente_em;
    if pend is null or now() - pend > interval '10 minutes' then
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

drop trigger if exists chips_0_queda_tolerancia on public.chips;
create trigger chips_0_queda_tolerancia before update on public.chips
  for each row execute function public.chips_queda_tolerancia();

-- depois de registrar a queda confirmada: o histórico fica com a hora em que caiu, não a da confirmação
create or replace function public.chips_queda_hora() returns trigger
language plpgsql security definer set search_path = public as $f$
declare
  em  timestamptz;
  eid bigint;
begin
  em := nullif(current_setting('ugw.queda_' || replace(new.id::text, '-', ''), true), '')::timestamptz;
  if em is null or new.status <> 'desconectado' then return new; end if;
  perform set_config('ugw.queda_' || replace(new.id::text, '-', ''), '', true);
  select max(id) into eid from events where chip_id = new.id and type = 'disconnected' and created_at = now();
  if eid is not null then
    update events set created_at = em where id = eid;
    update testes_conexao set caiu_em = em where chip_id = new.id and caiu_em = now();
  end if;
  return new;
exception when others then
  return new;
end $f$;

drop trigger if exists chips_z_queda_hora on public.chips;
create trigger chips_z_queda_hora after update on public.chips
  for each row execute function public.chips_queda_hora();

-- ------------------------------------------------------------------ 2) histórico: quedas de menos de 3 min
with d as (
  select e.id,
         (select x.created_at from events x where x.chip_id = e.chip_id and x.created_at > e.created_at and x.to_status is not null order by x.created_at, x.id limit 1) prox_em,
         (select x.to_status from events x where x.chip_id = e.chip_id and x.created_at > e.created_at and x.to_status is not null order by x.created_at, x.id limit 1) prox
    from events e where e.type = 'disconnected'
)
update events e set type = 'troca_instancia', payload = e.payload || jsonb_build_object('tipo_original', 'disconnected', 'voltou_em', d.prox_em)
  from d where d.id = e.id and d.prox in ('ativo', 'estoque') and d.prox_em - e.created_at < interval '3 minutes';

-- testes cuja "queda" era uma troca de instância: recalcula
update testes_conexao t set caiu_em = null, motivo_queda = null, descanso_min = null
 where exists (select 1 from events e where e.chip_id = t.chip_id and e.type = 'troca_instancia' and e.created_at = t.caiu_em);

-- ------------------------------------------------------------------ 3) teste a preencher em toda conexão
create or replace function public.testes_conexao_evento() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.chip_id is null then return new; end if;

  -- conectou (Leona, ou ChipFlow) → teste a preencher, se ainda não tem um desta conexão
  if new.to_status = 'ativo' or (new.to_status = 'estoque' and new.platform = 'Chip Flow') then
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

-- conexões das últimas 72h sem teste → a preencher
insert into testes_conexao (chip_id, conectado_em, pendente, criado_por)
select distinct on (e.chip_id, date_trunc('hour', e.created_at)) e.chip_id, e.created_at, true, null
  from events e
 where e.created_at > now() - interval '72 hours' and e.chip_id is not null
   and (e.to_status = 'ativo' or (e.to_status = 'estoque' and e.platform = 'Chip Flow'))
   and exists (select 1 from chips c where c.id = e.chip_id)
   and not exists (select 1 from events x where x.chip_id = e.chip_id and x.type = 'troca_instancia'
                    and x.created_at between e.created_at - interval '3 minutes' and e.created_at)
   and not exists (select 1 from testes_conexao t where t.chip_id = e.chip_id
                    and t.conectado_em between e.created_at - interval '15 minutes' and e.created_at + interval '15 minutes')
 order by e.chip_id, date_trunc('hour', e.created_at), e.created_at;

select (select count(*) from events where type = 'troca_instancia') trocas_instancia,
       (select count(*) from testes_conexao where pendente) testes_a_preencher,
       (select count(*) from testes_conexao) testes_total;
