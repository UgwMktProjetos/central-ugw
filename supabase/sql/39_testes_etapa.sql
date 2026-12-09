-- 39: Etapa do teste — o que está sendo feito: logar o número no WhatsApp, conectar no ChipFlow ou conectar na Leona.
-- Parte das variáveis vale para as três; o formulário mostra só as que valem para a etapa escolhida.
-- Testes "a preencher" já nascem com a etapa (conexão no ChipFlow → chipflow; na Leona → leona).
-- Quedas e motivos automáticos (ChipFlow / Leona) não vão para testes de "logar no WhatsApp".

alter table public.testes_conexao add column if not exists etapa text check (etapa in ('whatsapp', 'chipflow', 'leona'));

-- já existentes: pela conexão que gerou o teste
update public.testes_conexao t set etapa = coalesce((
  select case when e.to_status = 'ativo' then 'leona' else 'chipflow' end from events e
   where e.chip_id = t.chip_id and e.type <> 'liberado_uso'
     and (e.to_status = 'ativo' or (e.to_status = 'estoque' and e.platform = 'Chip Flow'))
     and e.created_at between t.conectado_em - interval '15 minutes' and t.conectado_em + interval '15 minutes'
   order by abs(extract(epoch from e.created_at - t.conectado_em)) limit 1),
  case when t.pendente then null else 'chipflow' end) -- os importados eram todos conexões no ChipFlow
 where t.etapa is null;

create or replace function public.testes_conexao_evento() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.chip_id is null then return new; end if;

  -- conectou (Leona, ou ChipFlow) → teste a preencher, se ainda não tem um desta conexão
  if new.type <> 'liberado_uso' and (new.to_status = 'ativo' or (new.to_status = 'estoque' and new.platform = 'Chip Flow')) then
    if not exists (select 1 from testes_conexao where chip_id = new.chip_id
                    and conectado_em between new.created_at - interval '15 minutes' and new.created_at + interval '15 minutes') then
      insert into testes_conexao (chip_id, conectado_em, pendente, criado_por, etapa)
      values (new.chip_id, new.created_at, true, null, case when new.to_status = 'ativo' then 'leona' else 'chipflow' end);
    end if;
    return new;
  end if;

  if new.type not in ('disconnected', 'restricted', 'analysis_submitted') then return new; end if;
  select id, conectado_em into t from testes_conexao
   where chip_id = new.chip_id and conectado_em <= new.created_at + interval '2 minutes' and etapa is distinct from 'whatsapp'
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

create or replace function public.testes_conexao_chipflow() returns trigger
language plpgsql security definer set search_path = public as $f$
declare t record;
begin
  if new.event not in ('chip.disconnected', 'chip.banned') then return new; end if;
  select x.id, x.caiu_em into t from testes_conexao x join chips c on c.id = x.chip_id
   where c.nickname = new.body->'data'->>'name' and x.conectado_em <= new.received_at + interval '2 minutes' and x.etapa is distinct from 'whatsapp'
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

select etapa, count(*) from public.testes_conexao group by etapa order by etapa;
