-- 'Veio de Chips Fortes' (was_strong) vale também em Em análise: "Aprovado → Leona" só para esses.
-- (mesma função de 08_era_forte_restricao.sql, com 'em_analise' na lista)
create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare desde timestamptz;
begin
  if new.status is distinct from old.status then
    if new.status in ('desconectado', 'restricao', 'em_analise') then
      if old.status in ('desconectado', 'restricao', 'em_analise') then
        new.was_strong := old.was_strong;
      else
        desde := case when old.status_changed_at is not null and old.created_at is not null
                           and old.status_changed_at - old.created_at > interval '1 minute'
                      then old.status_changed_at
                      else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
        new.was_strong :=
          (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
          or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto');
      end if;
    else
      new.was_strong := false;
    end if;
  end if;
  return new;
end $f$;
select pg_get_functiondef('public.chips_strong_flag'::regproc) like '%em_analise%' as ok;
