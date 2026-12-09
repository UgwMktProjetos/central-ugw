-- 33: corrige chips_strong_flag — quando old.stage é NULL a expressão dava NULL
-- e violava was_strong NOT NULL, derrubando a sincronização do Leona (check-connections).
create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare desde timestamptz;
begin
  if new.status is distinct from old.status then
    if new.status in ('desconectado', 'restricao', 'em_analise') then
      if old.status in ('desconectado', 'restricao', 'em_analise') then
        new.was_strong := coalesce(old.was_strong, false);
      else
        desde := case when old.status_changed_at is not null and old.created_at is not null
                           and old.status_changed_at - old.created_at > interval '1 minute'
                      then old.status_changed_at
                      else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
        new.was_strong := coalesce(
          (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and old.stage = 'pronto')
          or (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
          or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto'), false);
      end if;
    else
      new.was_strong := false;
    end if;
  end if;
  return new;
end $f$;
