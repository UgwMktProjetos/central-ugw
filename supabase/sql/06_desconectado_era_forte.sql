-- Desconectados: o botão "Reconectou" só aparece para chip que estava em Chips Fortes quando caiu.
-- Ao virar 'desconectado', grava was_strong = true se o chip era forte naquele momento:
--   • Leona: 15+ dias seguidos ativo (desde a última mudança de situação; se nunca mudou, desde a ativação)
--   • Chip Flow: pronto (etapa 'pronto' no Aquecimento)
-- Ao sair de Desconectados, volta a false.
alter table public.chips add column if not exists was_strong boolean not null default false;

create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare desde timestamptz;
begin
  if new.status is distinct from old.status then
    if new.status = 'desconectado' then
      desde := case when old.status_changed_at is not null and old.created_at is not null
                         and old.status_changed_at - old.created_at > interval '1 minute'
                    then old.status_changed_at
                    else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
      new.was_strong :=
        (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
        or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto');
    else
      new.was_strong := false;
    end if;
  end if;
  return new;
end $f$;

drop trigger if exists chips_strong_flag on public.chips;
create trigger chips_strong_flag before update on public.chips for each row execute function public.chips_strong_flag();

select count(*) as coluna_ok from information_schema.columns where table_name = 'chips' and column_name = 'was_strong';
