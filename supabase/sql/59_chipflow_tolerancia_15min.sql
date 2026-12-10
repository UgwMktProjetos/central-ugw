-- 59: Chip Flow espera 15 minutos antes de contar uma queda (10/12/2026).
-- O TIM 188 - 6412 sumiu do Chip Flow por uns 7 minutos (19:36 a 19:43) e voltou sozinho. Como a tolerância
-- era de 3 minutos, a Central registrou a queda e mandou o aviso no Telegram.
-- O Chip Flow reconecta sozinho com frequência, então ali a queda só conta se durar 15 minutos.
-- A Leona continua com 3 minutos.
-- Pode rodar de novo sem problema.

create or replace function public.queda_tolerancia_de(plataforma text) returns interval
language sql immutable as $$
  select case when plataforma = 'Chip Flow' then interval '15 minutes' else interval '3 minutes' end
$$;

create or replace function public.chips_queda_tolerancia() returns trigger
language plpgsql as $f$
declare
  pend timestamptz;
  tol  interval := public.queda_tolerancia_de(old.platform);
begin
  if auth.uid() is not null then return new; end if; -- ação de alguém no app: na hora
  if new.status = 'desconectado' and old.status in ('ativo', 'estoque')
     and new.ban_note is not distinct from old.ban_note then
    pend := old.queda_pendente_em;
    if pend is null or now() - pend > tol + interval '2 minutes' then
      new := old;                       -- primeira vez que viu cair: segura sem mudar nada
      new.queda_pendente_em := now();
      return new;
    elsif now() - pend < tol then
      new := old;                       -- ainda dentro da tolerância
      return new;
    end if;
    -- caído além da tolerância: registra a queda com a hora real (gatilho chips_z_queda_hora corrige o histórico)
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

-- queda pendente que não se confirmou (o chip voltou): vira "troca de instância" no histórico
create or replace function public.registrar_trocas() returns int
language plpgsql security definer set search_path = public as $f$
declare
  r record;
  n int := 0;
begin
  for r in select id, number, platform, offer, queda_pendente_em em from chips
            where queda_pendente_em is not null
              and queda_pendente_em < now() - (public.queda_tolerancia_de(platform) + interval '2 minutes')
            for update skip locked loop
    update chips set queda_pendente_em = null where id = r.id;
    if (select status from chips where id = r.id) in ('ativo', 'estoque') then
      insert into events (chip_id, type, number, platform, offer, payload, actor_name, created_at)
      values (r.id, 'troca_instancia', r.number, r.platform, r.offer,
              jsonb_build_object('tipo_original', 'disconnected', 'voltou_antes_da_tolerancia', true), 'Sistema', r.em);
      n := n + 1;
    end if;
  end loop;
  return n;
end $f$;
revoke execute on function public.registrar_trocas() from public, anon, authenticated;

-- conferência
select public.queda_tolerancia_de('Chip Flow') as chip_flow, public.queda_tolerancia_de('Leona') as leona;
