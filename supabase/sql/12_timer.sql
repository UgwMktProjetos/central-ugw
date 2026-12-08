-- Timer por chip (Desconectados / Restrição): até quando esperar antes de tentar de novo.
-- Editável por chip no app. Zera sozinho quando o chip muda de situação.
alter table public.chips add column if not exists timer_until timestamptz;

create or replace function public.chips_clear_timer() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and new.timer_until is not distinct from old.timer_until then
    new.timer_until := null;
  end if;
  return new;
end $$;

drop trigger if exists chips_clear_timer on public.chips;
create trigger chips_clear_timer before update on public.chips
  for each row execute function public.chips_clear_timer();
